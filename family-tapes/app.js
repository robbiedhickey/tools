'use strict'
const $=id=>document.getElementById(id)
const names=['Title','People','Date','Place','Tags','Notes']
for(const name of names){
 const label=document.createElement('label'),input=document.createElement('input')
 input.id=name;label.textContent=name;label.append(input);$('fields').append(label)
}
let root,context,stream,node,take,busy=false,historyPeaks=[],entries={},url,levelReady=false,clip=false
const say=text=>$('status').textContent=text
const key=()=> 'T'+String(Number($('number').value)).padStart(4,'0')+'-'+$('side').value
const details=()=>Object.fromEntries(names.map(n=>[n,$(n).value]))
function ui(){
 for(const id of ['number','side','folder','next','library'])$(id).disabled=!!take||busy
 $('save').disabled=!entries[key()]||!!take||busy
 $('test').disabled=!node||!levelReady||!!take||busy
 $('record').disabled=!node||!root||!levelReady||!!take||busy||!!entries[key()]
 $('stop').disabled=!take||take.stopping
 $('disconnect').disabled=!stream||!!take||busy
 $('connect').disabled=!!stream||busy
}
function on(id,fn){
 $(id).onclick=async()=>{
  busy=true;ui()
  try{await fn()}catch(e){say(e.message)}
  finally{busy=false;ui()}
 }
}
function header(bytes,rate){
 const buf=new ArrayBuffer(44),v=new DataView(buf)
 for(const [offset,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])
  for(let i=0;i<str.length;i++)v.setUint8(offset+i,str.charCodeAt(i))
 for(const [p,n] of [[4,bytes+36],[16,16],[24,rate],[28,rate*4],[40,bytes]])v.setUint32(p,n,true)
 for(const [p,n] of [[20,1],[22,2],[32,4],[34,16]])v.setUint16(p,n,true)
 return buf
}
function analyze(x){
 const peaks=[]
 for(let c=0;c<2;c++){
  let lo=32767,hi=-32768,sum=0
  for(let i=c;i<x.length;i+=2){let s=x[i];lo=Math.min(lo,s);hi=Math.max(hi,s);sum+=s}
  let avg=sum*2/x.length
  peaks.push(hi===32767||lo===-32768?0:20*Math.log10(Math.max(1,hi-avg,avg-lo)/32768))
 }
 return peaks
}
function advice(l,r){
 const p=Math.max(l,r)
 if(p>=-0.1)return ['Clipping risk','Turn down now. Check loud passages before recording.']
 if(p>-6)return ['Turn down slightly','Leave room for louder sounds. Wait 4 seconds after adjusting.']
 if(p< -45)return ['Check playback','Very quiet. Check for a blank section or a muted dial.']
 if(Math.abs(l-r)>12)return ['Check both channels','One side is much quieter. Check the tape and connection.']
 if(p< -12)return ['Turn up slightly','Adjust only during louder material. Wait 4 seconds after adjusting.']
 return ['Ready','Peaks are in range. Leave the dial here and rewind when ready.']
}
function meter(chunk){
 const current=analyze(chunk)
 historyPeaks.push(current)
 if(historyPeaks.length>Math.ceil(context.sampleRate*4/4096))historyPeaks.shift()
 const peak=[0,1].map(c=>Math.max(...historyPeaks.map(p=>p[c])))
 const pct=p=>Math.max(0,Math.min(99.6,100+p/0.6))+'%'
 document.querySelectorAll('.meter').forEach((row,c)=>{
  row.querySelector('b').style.width=pct(current[c])
  row.querySelector('b').style.background=peak[c]>-6?'#ff7552':peak[c]>=-12?'#7ae0a9':'#ffbf67'
  row.querySelector('i').style.left=pct(peak[c])
  row.querySelector('span').textContent=peak[c].toFixed(1)+' dB'
 })
 const [title,hint]=advice(...peak)
 $('guide').textContent=title
 $('hint').textContent=take&&Math.max(...peak)<=-6?'Recording • Leave the dial steady through quiet sections.':hint
 if(!levelReady){levelReady=true;ui()}
}
function disconnect(){
 if(stream)stream.getTracks().forEach(t=>t.stop())
 if(context)context.close()
 stream=node=context=null;levelReady=false;historyPeaks=[]
 $('source').textContent='NO INPUT';$('guide').textContent='Disconnected'
 $('hint').textContent='Press Play, then reconnect the USB input.'
 ui()
}
function interrupted(reason){
 if(take){take.warning=reason;finish(true)}
 else{disconnect();say(reason)}
}
on('connect',async()=>{
 if(!navigator.mediaDevices||!window.showDirectoryPicker)throw Error('Use desktop Chrome on HTTPS or localhost.')
 try{
  context=new AudioContext({sampleRate:44100})
  await context.resume()
  let find=async()=> (await navigator.mediaDevices.enumerateDevices()).find(d=>d.kind==='audioinput'&&d.deviceId!=='default'&&/USB PnP Audio Device/i.test(d.label))
  let device=await find()
  if(!device){
   const permission=await navigator.mediaDevices.getUserMedia({audio:true})
   permission.getTracks().forEach(t=>t.stop())
   device=await find()
  }
  if(!device)throw Error('USB PnP Audio Device missing. Press Play and reconnect. No fallback microphone selected.')
  stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:{exact:device.deviceId},channelCount:{exact:2},autoGainControl:false,echoCancellation:false,noiseSuppression:false}})
  const track=stream.getAudioTracks()[0]
  if(!/USB PnP Audio Device/i.test(track.label))throw Error('Unexpected input. Reconnect the converter.')
  await context.audioWorklet.addModule('meter.js')
  node=new AudioWorkletNode(context,'tape-input')
  node.port.onmessage=({data})=>{
   if(data==='end'){commit();return}
   if(!node)return
   if(data==='mono'){interrupted('Chrome returned mono. Check stereo settings.');return}
   meter(data.chunk)
   if(data.record&&take){
    const t=take
    if(data.chunk.some(s=>s===32767||s===-32768))clip=true
    t.bytes+=data.chunk.byteLength
    t.queue=t.queue.then(()=>t.writer.write(data.chunk)).catch(e=>{t.error=e;finish()})
    let sec=Math.floor(t.bytes/(4*t.rate))
    $('clock').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')
    if(t.test&&sec>=15)finish()
    if(t.bytes>4200000000){t.warning='WAV size limit reached.';finish()}
   }
  }
  track.onended=()=>interrupted('USB disconnected. Check the end of the recording.')
  track.onmute=()=>interrupted('USB audio interrupted. Check the recording.')
  context.createMediaStreamSource(stream).connect(node).connect(context.destination)
  node.onprocessorerror=()=>interrupted('Audio processing stopped. Reconnect the USB input.')
  $('source').textContent=track.label+' • '+context.sampleRate+' Hz'
  say('Listening for levels only. Play a loud passage and watch the meter.')
 }catch(e){disconnect();throw e}
})
async function load(){
 entries={}
 for await(const [dir,h] of root.entries()){
  if(h.kind!=='directory'||!/^T\d{4,6}$/.test(dir))continue
  for await(const [file,f] of h.entries()){
   if(f.kind!=='file'||!file.startsWith(dir+'-')||!/-[AB]\.(json|wav)$/.test(file))continue
   const k=file.split('.')[0]
   entries[k]??={}
   if(file.endsWith('.json'))try{entries[k]=JSON.parse(await (await f.getFile()).text())}catch{say('Unreadable details for '+k)}
  }
 }
 list();ui()
}
function list(){
 $('library').replaceChildren()
 for(const [k,d] of Object.entries(entries).sort().reverse()){
  if((k+' '+Object.values(d).join(' ')).toLowerCase().includes($('search').value.toLowerCase()))
   $('library').add(new Option(k+'   '+(d.Title||'Untitled')+'   '+(d.Tags||''),k))
 }
 $('library').selectedIndex=-1
}
function select(){
 const d=entries[key()]||{}
 names.forEach(n=>$(n).value=d[n]||'')
 $('player').pause();$('player').hidden=true
 if(url)URL.revokeObjectURL(url)
 if(entries[key()])say('Saved side selected. Choose another side to record.')
 ui()
}
function next(){
 $('number').value=1+Math.max(0,...Object.keys(entries).map(k=>Number(k.slice(1,-2))))
 $('side').value='A';select()
}
$('search').oninput=list
$('side').onchange=$('number').onchange=select
$('library').onchange=async()=>{
 const k=$('library').value
 if(!k)return
 $('number').value=Number(k.slice(1,-2));$('side').value=k.slice(-1);select()
 try{
  const dir=await root.getDirectoryHandle(k.slice(0,-2))
  const f=await (await dir.getFileHandle(k+'.wav')).getFile()
  if(key()!==k)return
  url=URL.createObjectURL(f);$('player').src=url;$('player').hidden=false
 }catch{say('No playable WAV found for '+k)}
}
on('next',next)
on('folder',async()=>{
 const dir=await window.showDirectoryPicker({mode:'readwrite'})
 root=dir;$('locationLabel').textContent='Archive folder • '+root.name
 await load();next();say('Folder ready. Choose your tape number and side.')
})
async function metadata(dir,k){
 const out=await (await dir.getFileHandle(k+'.json',{create:true})).createWritable()
 await out.write(JSON.stringify(details(),null,2));await out.close()
 entries[k]=details();list()
}
on('save',async()=>{
 await metadata(await root.getDirectoryHandle(key().slice(0,-2)),key())
 say('Details saved for '+key())
})
let previewURL
function silence(){
 $('preview').pause();$('player').pause()
 $('clock').textContent='00:00'
}
on('test',async()=>{
 silence()
 if(previewURL)URL.revokeObjectURL(previewURL)
 $('preview').hidden=true
 const parts=[]
 take={test:true,parts,writer:{write:chunk=>parts.push(chunk)},rate:context.sampleRate,bytes:0,queue:Promise.resolve()}
 clip=false;node.port.postMessage('start')
 say('Testing for 15 seconds. The preview stays in memory. Use headphones for playback.')
})
on('record',async()=>{
 silence()
 if(!$('number').value||!$('number').checkValidity())throw Error('Enter a whole tape number from 1 to 999999.')
 $('player').pause()
 const k=key(),dir=await root.getDirectoryHandle(k.slice(0,-2),{create:true})
 for await(const name of dir.keys())if(name.toLowerCase()===k.toLowerCase()+'.wav')throw Error('WAV already exists. Choose another side.')
 const f=await dir.getFileHandle(k+'.wav',{create:true})
 const writer=await f.createWritable({mode:'exclusive'})
 if((await f.getFile()).size){await writer.abort();throw Error('File already exists.')}
 await writer.write(header(0,context.sampleRate))
 take={k,writer,dir,rate:context.sampleRate,bytes:0,queue:Promise.resolve()}
 clip=false;node.port.postMessage('start');say('Recording '+k+' • Keep this tab open and your Mac awake.')
})
function finish(disconnected=false){
 if(!take||take.stopping)return
 take.stopping=true;ui();say('Finishing WAV…')
 node.port.postMessage('stop')
 if(disconnected){const t=take;setTimeout(()=>{if(take===t)commit()},600)}
}
async function commit(){
 const t=take
 if(!t||t.saving)return
 t.saving=true
 try{
  await t.queue
  if(t.error)throw t.error
  if(t.test){
   if(!t.bytes)throw Error('No samples received. Reconnect the USB input.')
   const blob=new Blob([header(t.bytes,t.rate),...t.parts],{type:'audio/wav'})
   previewURL=URL.createObjectURL(blob)
   $('preview').src=previewURL;$('preview').hidden=false
   const peak=[0,1].map(c=>Math.max(...t.parts.map(part=>analyze(part)[c])))
   say((t.warning||'')+' Test · '+(t.bytes/(4*t.rate)).toFixed(1)+' s · '+peak.map(n=>n.toFixed(1)).join(' / ')+' dBFS · '+advice(...peak)[0]+'. Play the preview below.')
   return
  }
  await t.writer.seek(0);await t.writer.write(header(t.bytes,t.rate));await t.writer.close()
  const saved=await (await t.dir.getFileHandle(t.k+'.wav')).getFile()
  if(saved.size!==t.bytes+44||!t.bytes)throw Error('Unexpected WAV length. Check the saved file.')
  entries[t.k]={}
  await metadata(t.dir,t.k)
  say((t.warning||'')+' Saved '+t.k+'.wav and details. '+(clip?'Possible clipping. Review the loudest section.':''))
 }catch(e){say('Save error. Check the archive folder. '+e.message)}
 finally{take=null;if(t.warning)disconnect();ui()}
}
$('stop').onclick=()=>finish()
window.onbeforeunload=e=>{if(take){e.preventDefault();e.returnValue=''}}
ui()
