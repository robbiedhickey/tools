import { Mp3Encoder } from './vendor/lamejs/index.js'

self.onmessage=async({data})=>{
 try{
  const {blob,bitrate=192}=data
  const header=new DataView(await blob.slice(0,44).arrayBuffer())
  const rate=header.getUint32(24,true),channels=header.getUint16(22,true),bits=header.getUint16(34,true)
  if(channels!==2||bits!==16||header.getUint16(20,true)!==1)throw Error('MP3 export needs stereo 16-bit PCM WAV audio.')
  const totalFrames=Math.floor((blob.size-44)/(channels*2))
  const encoder=new Mp3Encoder(2,rate,bitrate)
  const chunkFrames=rate*5
  for(let first=0;first<totalFrames;first+=chunkFrames){
   const count=Math.min(chunkFrames,totalFrames-first)
   const bytes=await blob.slice(44+first*4,44+(first+count)*4).arrayBuffer()
   const view=new DataView(bytes),left=new Int16Array(count),right=new Int16Array(count)
   for(let i=0;i<count;i++){left[i]=view.getInt16(i*4,true);right[i]=view.getInt16(i*4+2,true)}
   const encoded=encoder.encodeBuffer(left,right)
   if(encoded.byteLength){const buffer=encoded.buffer;self.postMessage({type:'chunk',buffer},[buffer])}
   self.postMessage({type:'progress',value:Math.min(1,(first+count)/totalFrames)})
  }
  const tail=encoder.flush()
  if(tail.byteLength){const buffer=tail.buffer;self.postMessage({type:'chunk',buffer},[buffer])}
  self.postMessage({type:'done'})
 }catch(error){self.postMessage({type:'error',message:error.message||String(error)})}
}
