// Local speech recognition for PCM WAVs written by Family Tapes.
const stamp=seconds=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':')
function report(progress){self.postMessage({progress})}
function trimWhisperLoops(text){
 const tokens=text.trim().split(/\s+/).filter(Boolean),result=[]
 const clean=token=>token.toLowerCase().replace(/[^a-z0-9']/g,'')
 for(let i=0;i<tokens.length;){
  let best=null
  for(let size=1;size<=Math.min(8,Math.floor((tokens.length-i)/6));size++){
   const phrase=tokens.slice(i,i+size).map(clean)
   if(phrase.some(word=>!word))continue
   let repeats=1
   while(i+(repeats+1)*size<=tokens.length){
    let same=true
    for(let j=0;j<size;j++)if(clean(tokens[i+repeats*size+j])!==phrase[j]){same=false;break}
    if(!same)break
    repeats++
   }
   const minimum=size===1?12:8
   if(repeats>=minimum&&(!best||size*repeats>best.size*best.repeats))best={size,repeats}
  }
  if(best){
   result.push(...tokens.slice(i,i+best.size),'[possible Whisper loop truncated]')
   i+=best.size*best.repeats
  }else result.push(tokens[i++])
 }
 return result.join(' ')
}
let modelPromise
// The larger models need a GPU with half-precision support. Without one, Tiny still works.
const GPU_MODELS={
 large:{id:'onnx-community/whisper-large-v3-turbo_timestamped',revision:'b3f77bf9a8c4d5ea3415827033d1ffea7955fd9a',
  dtype:{encoder_model:'q4f16',decoder_model_merged:'q4f16'},options:{return_timestamps:true,language:'en',task:'transcribe'}},
 small:{id:'onnx-community/whisper-small.en_timestamped',revision:'8085393831131554ad978a4e438295a734d3d2c0',
  dtype:{encoder_model:'fp16',decoder_model_merged:'q4'},options:{return_timestamps:true}}
}
let options={return_timestamps:true},used='tiny'
async function loadModel(name){
 const choice=GPU_MODELS[name]
 const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
 env.allowLocalModels=false
 env.backends.onnx.wasm.numThreads=1
 const adapter=choice&&await navigator.gpu?.requestAdapter().catch(()=>null)
 if(adapter?.features.has('shader-f16'))try{
  report('Loading the speech model…')
  const files={}
  const model=await pipeline('automatic-speech-recognition',choice.id,{
   revision:choice.revision,device:'webgpu',dtype:choice.dtype,
   progress_callback:p=>{
    if(p.status!=='progress'||!p.total)return
    files[p.file]=[p.loaded,p.total]
    const [done,total]=Object.values(files).reduce((a,b)=>[a[0]+b[0],a[1]+b[1]],[0,0])
    if(total>1e8)report('Downloading the speech model, first time only: '+Math.round(done/1e6)+' of '+Math.round(total/1e6)+' MB')
   }
  })
  options=choice.options;used=name
  return model
 }catch(error){console.warn('Chosen speech model unavailable, using Tiny:',error)}
 report('Loading the small speech model…')
 return pipeline('automatic-speech-recognition','Xenova/whisper-tiny.en',{
  revision:'79fb389fc764e7c395bd330e9531d9d32ada7049',device:'wasm',dtype:'q8'
 })
}
// End a window at its quietest moment so words are not cut in half.
async function quietEnd(file,from,to,rate){
 const x=new Int16Array(await file.slice(44+4*from,44+4*to).arrayBuffer()),step=Math.round(rate/5)*2
 let best=to,low=Infinity
 for(let i=0;i+step<=x.length;i+=step){
  let sum=0,square=0
  for(let j=i;j<i+step;j+=8){sum+=x[j];square+=x[j]*x[j]}
  const n=step/8,power=square/n-(sum/n)**2
  if(power<=low){low=power;best=from+(i+step/2)/2}
 }
 return Math.round(best)
}
async function recognize(file,offset=0,name='tiny'){
 const header=new DataView(await file.slice(0,44).arrayBuffer())
 const rate=header.getUint32(24,true)
 if(header.getUint32(0)!==0x52494646||header.getUint32(36)!==0x64617461||
    header.getUint16(20,true)!==1||header.getUint16(22,true)!==2||
    header.getUint16(34,true)!==16||rate!==44100)
  throw Error('Transcription currently supports WAVs recorded in this app.')
 modelPromise??=loadModel(name)
 const model=await modelPromise
 const length=Math.floor((file.size-44)/4)
 const lines=[]
 let attempted=false
 // Bound memory on long tapes. Downmix, remove DC offset and resample each window.
 for(let start=0,end;start<length;start=end){
  while(paused)await new Promise(resolve=>{wake=resolve})
  report('Transcribing '+stamp(start/rate)+' of '+stamp(length/rate)+'…')
  end=length-start<=rate*28?length:await quietEnd(file,start+rate*20,start+rate*28,rate)
  const stereo=new Int16Array(await file.slice(44+4*start,44+4*end).arrayBuffer())
  const samples=new Float32Array(Math.floor((end-start)*16000/rate))
  if(samples.length<1600)continue
  let sum=0,base=0
  for(let i=0;i<samples.length;i++){
   const limit=Math.floor((i+1)*rate/16000)
   let value=0
   for(let j=base;j<limit;j++)value+=stereo[2*j]+stereo[2*j+1]
   samples[i]=value/(65536*(limit-base))
   sum+=samples[i];base=limit
  }
  let energy=0,peak=0
  for(let i=0;i<samples.length;i++){
   samples[i]-=sum/samples.length
   energy+=samples[i]*samples[i]
   peak=Math.max(peak,Math.abs(samples[i]))
  }
  if(energy/samples.length<1e-6)continue
  attempted=true
  // Scale only the recognition buffer, never the recorded WAV.
  const gain=Math.min(20,0.85/peak)
  for(let i=0;i<samples.length;i++)samples[i]*=gain
  const result=await model(samples,options)
  let chunks=(result.chunks||[]).filter(part=>part.text?.trim())
  if(!chunks.length && result.text?.trim())chunks=[{timestamp:[0],text:result.text}]
  if(!chunks.length){
   report('Audio detected. Retrying without word timing…')
   const retry=await model(samples,{...options,return_timestamps:false})
   if(retry.text?.trim())chunks=[{timestamp:[0],text:retry.text}]
  }
  for(const part of chunks){
   const text=trimWhisperLoops(part.text.trim())
   if(text)lines.push('['+stamp(offset+start/rate+(part.timestamp?.[0]||0))+'] '+text)
  }
 }
 const reason=attempted
  ? 'Audio detected, but Whisper couldn’t make out words. Singing and music can be difficult. Try a passage with clearer vocals or spoken words.'
  : 'Too little audio to transcribe. Play the clip back and check the USB level during a louder passage.'
 self.postMessage({model:used,text:lines.join('\n'),reason:lines.length?'':reason})
}
let queue=Promise.resolve(),paused=false,wake
self.onmessage=({data})=>{
 if('paused' in data){paused=data.paused;if(!paused)wake?.();return}
 queue=queue.then(()=>recognize(data.file,data.offset||0,data.model))
  .catch(e=>self.postMessage({error:e.message}))
}
