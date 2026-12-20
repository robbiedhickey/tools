class TapeInput extends AudioWorkletProcessor {
  constructor(){
    super()
    this.block=new Int16Array(8192)
    this.n=0
    this.record=false
    this.port.onmessage=({data})=>{
      if(data==='continue')this.record=true
      if(data==='start'){this.n=0;this.record=true}
      if(data==='stop'){
        if(this.record && this.n)this.flush()
        this.record=false
        this.port.postMessage('end')
      }
    }
  }
  flush(){
    const chunk=this.block.slice(0,this.n)
    this.port.postMessage({chunk,record:this.record},[chunk.buffer])
    this.n=0
  }
  process(inputs){
    const [l,r]=inputs[0]
    if(!l)return true
    if(!r){if(!this.warned)this.port.postMessage('mono');this.warned=true;return true}
    for(let i=0;i<l.length;i++){
      this.block[this.n++]=Math.max(-32768,Math.min(32767,Math.round(l[i]*32768)))
      this.block[this.n++]=Math.max(-32768,Math.min(32767,Math.round(r[i]*32768)))
      if(this.n===this.block.length)this.flush()
    }
    return true
  }
}
registerProcessor('tape-input',TapeInput)
