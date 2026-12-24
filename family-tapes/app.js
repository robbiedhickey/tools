'use strict'
const $=id=>document.getElementById(id)
const names=['Title','People','Date','Place','Tags','Notes']
for(const name of names){
 const label=document.createElement('label'),input=document.createElement(name==='Notes'?'textarea':'input')
 input.id=name;label.textContent=name;label.append(input);$('fields').append(label)
}
let monitorGain,previewBlob
let savedFolder, reconnectTimer, listen=true
let autoConnect=true, preferredId='', awaitingUSB=false
try{
 const saved=localStorage.getItem('tapes.usb')
 autoConnect=saved!=='off'
 preferredId=autoConnect && saved || ''
}catch{}
function rememberUSB(value){
 autoConnect=value!=='off'
 preferredId=autoConnect?value:''
 try{localStorage.setItem('tapes.usb',value)}catch{}
}
let root,context,stream,node,take,historyPeaks=[],entries={},url,levelReady=false
let busy=false    // The recorder, USB or storage is changing.
let working=false // An editor action is running. Never blocks recording.
const mp3Tasks=new Map()
names.push('Transcript')
const say=(text,bad=false)=>{$('status').textContent=text;$('status').dataset.bad=String(bad)}
let editing='', automatic=setting('paused')!=='yes', prior=''
const reserved=new Set()
const key=()=>'T'+String(1+Math.max(0,...[...Object.keys(entries),...reserved].map(k=>Number(sourceKey(k).slice(1,-2))))).padStart(4,'0')+'-A'
const details=()=>Object.fromEntries(names.map(n=>[n,$(n).value]))
const live=()=>!!take&&!take.test
function setAutomatic(value){automatic=value;setting('paused',value?'no':'yes')}
function label(k,d=entries[k]||{}){
 return {Tape:Number(d.Tape)||Number(sourceKey(k).slice(1,-2)),Side:d.Side||sourceKey(k).slice(-1)}
}
const title=d=>'Tape '+d.Tape+' · Side '+d.Side
const newLabel=()=>({Tape:1+Math.max(0,...Object.keys(entries).map(k=>label(k).Tape)),Side:'A'})

// One choice places each recording: flip the tape, load a new one, or add to the same side.
const CHOICES=['flip','fresh','same']
const previousLabel=()=>live()?take.previous:entries[prior]?label(prior):null
function target(choice){
 const previous=previousLabel()
 if(!previous||choice==='fresh')return live()?take.fresh:newLabel()
 const {Tape,Side}=previous
 return {Tape,Side:choice==='flip'?(Side==='A'?'B':'A'):Side}
}
function nextChoice(){
 const saved=setting('nextCapture')
 return CHOICES.includes(saved)?saved:previousLabel()?.Side==='A'?'flip':'fresh'
}
function choose(choice){
 if(busy||take?.stopping||take?.test)return
 if(live()){take.choice=choice;Object.assign(take.info,target(choice))}
 else{
  setting('nextCapture',choice)
  if(!automatic){setAutomatic(true);stray=false;say('')}
 }
 ui()
 if(!live())$('quickTitle').focus()
}
for(const choice of CHOICES)$(choice).onclick=()=>choose(choice)

// The label always belongs to what the deck names: the live take, the side just saved, or the next one.
let boundLabel='', labelEdit=null, labelTimer
function labelSubject(){
 if(live())return {id:take.k,info:take.info,group:take.info,note:'Saves with this recording'}
 if(!automatic&&entries[prior])return {id:prior,info:entries[prior],group:label(prior),saved:true,note:'Saved'}
 return {id:'next',group:target(nextChoice()),note:'Kept for the next recording',
  info:{Title:setting('nextTitle')||'',Notes:setting('nextNotes')||''}}
}
function renderLabel(force=false){
 const s=labelSubject()
 if(force||s.id!==boundLabel){
  boundLabel=s.id
  $('quickTitle').value=s.info.Title||'';$('quickNotes').value=s.info.Notes||''
 }
 const written=$('quickTitle').value.trim()
 $('labelSide').textContent=s.group.Side
 $('casTitle').textContent=written.length>25?written.slice(0,24)+'…':written
 $('labelTape').textContent=title(s.group)
 $('labelNote').textContent=labelEdit?'Saving…':s.note
}
$('quickTitle').oninput=$('quickNotes').oninput=()=>{
 const s=labelSubject(),text={Title:$('quickTitle').value,Notes:$('quickNotes').value}
 if(live())Object.assign(take.info,text)
 else if(s.saved){
  labelEdit={k:s.id,text};clearTimeout(labelTimer)
  labelTimer=setTimeout(flushLabel,400)
 }else{setting('nextTitle',text.Title);setting('nextNotes',text.Notes)}
 renderLabel()
}
const trimmed=({Title='',Notes=''})=>({Title:Title.trim(),Notes:Notes.trim()})
async function flushLabel(){
 clearTimeout(labelTimer)
 const edit=labelEdit
 labelEdit=null
 if(edit)try{await patch(edit.k,trimmed(edit.text))}catch(e){say('Label not saved. '+e.message,true)}
 renderLabel()
}
function parts(d){
 return Object.keys(entries).filter(k=>title(label(k))===title(d)).sort()
}
// Track numbers identify captures. Filing a track never changes its source WAV.
function trackName(k){
 const base=sourceKey(k)
 const n=String(Number(base.slice(1,-2))).padStart(3,'0')
 return 'Track '+n+(base.endsWith('B')?'B':'')
}
function placement(k,d){
 const group=label(k,d)
 const index=parts(group).filter(id=>id<k).length+1
 return title(group)+(index>1?' · Part '+index:'')
}
function duration(d){
 const start=d.TrimStartFrame??d.StartFrame??0
 const end=d.TrimEndFrame??d.EndFrame??(d.Seconds==null?null:Math.round(d.Seconds*44100))
 return end==null?'':timecode((end-start)/44100)
}
function rangeSignature(d){
 const start=d.TrimStartFrame??d.StartFrame??0
 const end=d.TrimEndFrame??d.EndFrame??(d.Seconds==null?'':Math.round(d.Seconds*44100))
 return start+':'+end
}
// A remembered location is a hint, never evidence that a recording was saved.
function setting(name,value){
 try{
  if(value===undefined)return localStorage.getItem('tapes.'+name)
  if(value===null)localStorage.removeItem('tapes.'+name)
  else localStorage.setItem('tapes.'+name,value)
 }catch{}
}
let restoring=true, storageChosen=false, previousLocation=setting('location')
let interruptedTrack=setting('activeTrack')
function rememberLocation(){
 storageChosen=true
 previousLocation=browserMode()?'chrome':'folder'
 setting('location',previousLocation)
}
function mode(){
 if(take)return take.test?'testing':take.stopping?'saving':'recording'
 if(!automatic)return stray?'stray':'hold'
 if(!stream&&!awaitingUSB)return 'offline'
 return waitForQuiet?'settling':'armed'
}
function autoFinishHint(){
 const gap=Number($('gap').value)
 return gap?'Finishes by itself after '+gap/60+' minutes of silence, once past '+$('minSideDuration').value+' minutes.':'Keeps going until you press Stop.'
}
function renderDeck(){
 const state=mode(),saved=entries[prior],name=labelSubject().group
 const [heading,hint]={
  testing:['Testing for 15 seconds','Nothing is added to your archive.'],
  saving:['Saving…','Keep this tab open.'],
  recording:['Recording',autoFinishHint()],
  stray:['Sound is playing, but not recording','Pick a side below to record now. The last 10 seconds are included.'],
  hold:saved?[title(label(prior))+' is saved',[duration(saved),'Load the next side, then pick it below.'].filter(Boolean).join(' · ')]:
   ['Paused','Nothing will record until you start listening.'],
  offline:['Player not connected','Connect the USB player above.'],
  settling:['Waiting for the last tape to stop','After 3 seconds of quiet, recording starts with the next sound.'],
  armed:['Press Play on the deck',stream?'Recording starts by itself.':'Waiting for the USB player. Plug it in or press Play.']
 }[state]
 $('deck').dataset.state=state
 document.documentElement.dataset.recording=String(state==='recording')
 $('state').textContent=heading
 $('stateHint').textContent=hint
 $('clock').hidden=!take
 $('now').dataset.state=state
 $('now').dataset.away=String(!!editing)
 $('nowGo').setAttribute('aria-pressed',String(!editing))
 $('nowText').textContent={testing:'Testing',saving:'Saving…',recording:'Recording '+name.Tape+name.Side,stray:'Not recording!',armed:'Ready for '+name.Tape+name.Side,
  settling:'Waiting for quiet',offline:'Player not connected',hold:saved?'What’s next?':'Paused'}[state]
 $('nowClock').hidden=!take
 $('nowStop').hidden=!live()||!editing
 $('nowStop').disabled=!!take?.stopping
 const choosing=!!previousLabel()&&!take?.test&&!take?.stopping
 $('chooser').hidden=!choosing
 if(choosing){
  const picked=live()?take.choice:nextChoice()
  $('chooserTitle').textContent=live()?'Wrong side? Switch it':automatic?'Next up':'What’s next?'
  for(const choice of CHOICES){
   const group=target(choice)
   $(choice).querySelector('b').textContent=choice==='fresh'?'New tape':choice==='flip'?'Flip to Side '+group.Side:'More of Side '+group.Side
   $(choice).querySelector('small').textContent=title(group)
   $(choice).dataset.side=group.Side
   $(choice).dataset.suggested=String(!automatic&&!take&&choice===picked)
   $(choice).setAttribute('aria-pressed',String((automatic||live())&&choice===picked))
   $(choice).disabled=busy
  }
 }
 renderLabel()
 const tab=take?take.stopping?'Saving…':'':state==='stray'?'⚠ Not recording':state==='armed'?'Ready · '+title(name):state==='hold'&&saved?'✓ Saved '+title(name):''
 if(tab||!live())document.title=(tab?tab+' — ':'')+'Family Tapes'
}
function renderSetup(){
 const usb=stream?context?.state!=='suspended':awaitingUSB
 const stored=!!root&&storageChosen
 const inChrome=browserMode()
 const folderWaiting=inChrome&&!!savedFolder&&!stored
 const locked=busy||working||!!take||!!editing
 $('setup').hidden=restoring||usb&&stored
 $('deck').hidden=restoring||!stored||!!editing
 $('usbStep').hidden=usb
 $('folderStep').hidden=stored
 $('usbInfo').textContent=stream?'Chrome needs a click before it can play audio.':
  'Plug in the player and press Play, then connect. Chrome asks for microphone access the first time.'
 $('folderInfo').textContent=
  folderWaiting?'Reopen “'+savedFolder.name+'” to continue. Chrome may ask for permission.':
  'Pick a folder on this Mac for the recordings.'
 $('usbChip').querySelector('span').textContent=stream?'Player connected':awaitingUSB?'Waiting for player':'Connect player'
 $('usbChip').dataset.ok=String(!!stream&&usb)
 $('usbChip').title=stream?$('source').textContent:'Connect the USB player'
 $('archiveChip').querySelector('span').textContent=stored?(inChrome?'Saved in Chrome':root.name):'Choose folder'
 $('archiveChip').dataset.ok=String(stored&&!inChrome)
 $('folder').textContent=folderWaiting?'Choose another folder':stored&&!inChrome?'Change folder':'Choose folder'
 $('useChrome').hidden=!inChrome||stored
 for(const id of ['useChrome','folder','restoreFolder','archiveChip','browserArchive','clearArchive','removeReserved'])$(id).disabled=locked
 $('usbChip').disabled=busy||!!take
 $('deviceList').disabled=!!stream||busy
 if(!stream&&$('deviceList').options.length>1)$('deviceList').hidden=false
}
on('useChrome',async()=>rememberLocation())
const canRecord=()=>!!node&&!!root&&storageChosen&&levelReady&&!take&&!busy
function ui(){
 const locked=!!take||busy
 $('arm').hidden=!!take||!automatic&&!!entries[prior]
 $('arm').textContent=automatic?'Pause':'Start listening'
 $('arm').disabled=busy
 $('arm').classList.toggle('primary',!automatic)
 $('record').hidden=!!take||!automatic
 for(const id of ['record','test','testSpeech'])$(id).disabled=!canRecord()
 $('stop').hidden=!take
 $('stop').disabled=!take||take.stopping
 $('monitor').disabled=$('volume').disabled=!monitorGain
 $('disconnect').disabled=!stream||locked
 $('connect').disabled=!!stream||busy
 $('connect').hidden=!!stream
 $('speechModel').disabled=locked||working||!!redoing
 renderRedo()
 if(speechOff())$('speech').disabled=$('testSpeech').disabled=$('previewSpeech').disabled=true
 for(const id of ['next','save','speech','split','exportSide','join','makeMp3','deleteTrack','previewSpeech'])$(id).disabled=working
 $('join').hidden=!editing||!previousPart()
 $('editor').hidden=!editing
 document.querySelector('main').dataset.editing=String(!!editing)
 for(const row of [...$('library').children,...$('sideTabs').children])row.disabled=working
 if(editing&&entries[editing]){
  const d=entries[editing]
  $('resetTrim').hidden=d.TrimStartFrame==null&&d.TrimEndFrame==null
  $('sourceLine').textContent=[duration(d),d.Recorded?'Recorded '+d.Recorded:'',sourceKey(editing)+'.wav'].filter(Boolean).join(' · ')
 }
 renderSetup()
 renderDeck()
}
function on(id,fn){
 $(id).onclick=async()=>{
  busy=true;ui()
  try{await fn()}catch(e){if(!/user aborted/i.test(e.message))say(e.message,true)}
  finally{busy=false;ui()}
 }
}
async function edit(fn){
 if(working)return
 working=true;ui()
 try{await fn()}catch(e){if(!/user aborted/i.test(e.message))$('editStatus').textContent=e.message}
 finally{working=false;ui()}
}
const onEdit=(id,fn)=>{$(id).onclick=()=>edit(fn)}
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
 if(p>=-0.1)return ['Too loud','Turn the player down now.']
 if(p>-6)return ['Turn down slightly','Leave room for louder sounds. Wait 4 seconds after adjusting.']
 if(p< -45)return ['Check playback','Very quiet. Check for a blank section or a muted dial.']
 if(Math.abs(l-r)>12)return ['Check both channels','One side is much quieter. Check the tape and connection.']
 if(p< -12)return ['Turn up slightly','Adjust only during louder material. Wait 4 seconds after adjusting.']
 return ['Level is good','Leave the dial here.']
}
// Loudest channel RMS over a 4096-frame block, ignoring the converter's DC offset.
function blockLevel(x){
 let power=0
 for(let c=0;c<2;c++){
  let sum=0,sq=0
  for(let i=c;i<x.length;i+=2){sum+=x[i];sq+=x[i]*x[i]}
  const count=x.length/2
  power=Math.max(power,sq/count-(sum/count)**2)
 }
 return 10*Math.log10(Math.max(0.001,power)/32768**2)
}
$('arm').onclick=()=>{setAutomatic(!automatic);say('');ui()}
// A deck's stop click is a short thump. Starting needs about 0.75 s of sound; the lead-in buffer covers the wait.
const START_BLOCKS=8, LEAD_BLOCKS=Math.ceil(10*44100/4096), QUIET_SECONDS=3
let waitForQuiet=false, stray=false, loud=0, quietFrames=0, recent=[]
function resetListening(quietFirst){
 waitForQuiet=quietFirst;stray=false;loud=quietFrames=0;recent=[]
}
function watchForEnd(level,chunk){
 take.lastBlock=Date.now()
 const endArmed=take.bytes/(4*take.rate)>=Number($('minSideDuration').value)*60
 const seconds=Number($('gap').value)
 take.quiet=seconds&&endArmed&&level<Number($('endThreshold').value)?(take.quiet||0)+chunk.length/2:0
 if(seconds&&take.quiet>=seconds*take.rate)finish()
 else $('countdown').textContent=take.quiet>=take.rate/2?'Silence. Finishing in '+Math.ceil(seconds-take.quiet/take.rate)+' s unless sound returns.':''
}
function watchSignal(chunk){
 const level=blockLevel(chunk)
 $('rms').textContent=level.toFixed(0)+' dBFS now'
 if(take){if(live()&&!take.stopping)watchForEnd(level,chunk);return}
 const sounding=level>=Number($('trigger').value)
 loud=sounding?Math.min(START_BLOCKS,loud+1):Math.max(0,loud-1)
 quietFrames=sounding?0:quietFrames+chunk.length/2
 const settled=quietFrames>=QUIET_SECONDS*context.sampleRate
 if(waitForQuiet){
  loud=0
  if(!settled)return
  waitForQuiet=false;ui()
 }
 recent.push(chunk)
 // Keep everything while a file is opening, within reason.
 while(recent.length>(busy?6:1)*LEAD_BLOCKS)recent.shift()
 if(settled&&stray){stray=false;ui()}
 if(loud<START_BLOCKS)return
 if(automatic){if(canRecord())$('record').onclick()}
 else if(!stray&&entries[prior]){stray=true;ui()}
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
 const [heading,hint]=take||Math.max(...peak)>=-45?advice(...peak):['No sound yet','Levels show here when the tape plays.']
 $('guide').textContent=heading
 $('hint').textContent=hint
 if(!levelReady){levelReady=true;ui()}
}
function setListening(enabled){
 $('monitor').setAttribute('aria-pressed',String(enabled))
 $('monitor').textContent=enabled?'Speakers on':'Speakers off'
 if(monitorGain)monitorGain.gain.setTargetAtTime(enabled?Number($('volume').value)/100:0,context.currentTime,0.015)
}
$('monitor').onclick=async()=>{
 const enable=$('monitor').getAttribute('aria-pressed')!=='true'
 if(enable)await context.resume()
 if(monitorGain){listen=enable;setListening(enable)}
}
$('volume').oninput=()=>{
 $('percent').textContent=$('volume').value+'%'
 if($('monitor').getAttribute('aria-pressed')==='true')setListening(true)
}
$('resume').onclick=async()=>{
 try{await context?.resume()}catch(e){say(e.message)}
}
$('disconnect').onclick=()=>{rememberUSB('off');disconnect()}
function disconnect(){
 awaitingUSB=false
 resetListening(false)
 clearTimeout(reconnectTimer)
 $('resume').hidden=true
 monitorGain=null
 setListening(false)
 if(node)node.port.onmessage=null
 if(stream)stream.getTracks().forEach(t=>{t.onended=t.onmute=null;t.stop()})
 if(context)context.close()
 stream=node=context=null;levelReady=false;historyPeaks=[]
 $('source').textContent='NO INPUT';$('guide').textContent='Player not connected'
 $('hint').textContent=$('rms').textContent=''
 ui()
}
function interrupted(reason){
 if(take){take.warning=reason;take.disconnected=true;finish(true)}
 else{disconnect();awaitingUSB=autoConnect;ui();reconnect()}
}
$('deviceList').onchange=()=>{if($('deviceList').value){preferredId=$('deviceList').value;$('connect').onclick()}}
on('connect',()=>connect(false))
async function connect(quietly){
 if(stream||take)return
 if(!navigator.mediaDevices||!window.showDirectoryPicker)throw Error('Use desktop Chrome on HTTPS or localhost.')
 try{
  if(quietly && (await navigator.permissions.query({name:'microphone'})).state!=='granted'){awaitingUSB=false;return}
  if(!quietly){
   context=new AudioContext({sampleRate:44100})
   await context.resume()
  }
  const find=async()=>{
   const devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>
    d.kind==='audioinput' && d.deviceId && !['default','communications'].includes(d.deviceId) &&
    /USB PnP Audio Device/i.test(d.label))
   $('deviceList').replaceChildren(new Option('Select USB converter…',''))
   for(const [i,d] of devices.entries())$('deviceList').add(new Option(d.label+(devices.length>1?' · Input '+(i+1):''),d.deviceId))
   $('deviceList').hidden=devices.length===0
   const match=devices.find(d=>d.deviceId===preferredId)
   $('deviceList').value=match?.deviceId||''
   if(!match && devices.length>1)throw Error('Select your cassette converter in the USB input list.')
   return match||devices[0]
  }
  let device=await find()
  if(!device && quietly){awaitingUSB=true;return}
  if(!device){
   const permission=await navigator.mediaDevices.getUserMedia({audio:true})
   permission.getTracks().forEach(t=>t.stop())
   device=await find()
  }
  if(!device)throw Error('USB PnP Audio Device missing. Press Play and reconnect. No fallback microphone selected.')
  stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:{exact:device.deviceId},channelCount:{exact:2},autoGainControl:false,echoCancellation:false,noiseSuppression:false}})
  const track=stream.getAudioTracks()[0]
  if(!/USB PnP Audio Device/i.test(track.label))throw Error('Unexpected input. Reconnect the converter.')
  context??=new AudioContext({sampleRate:44100})
  await context.audioWorklet.addModule('meter.js')
  node=new AudioWorkletNode(context,'tape-input')
  node.port.onmessage=({data})=>{
   if(data==='end'){if(take?.stopping)commit();return}
   if(!node)return
   if(data==='mono'){interrupted('Chrome returned mono. Check stereo settings.');return}
   meter(data.chunk)
   watchSignal(data.chunk)
   if(data.record&&take)take.bridge=false
   if(take&&!take.saving&&(data.record||take.bridge))writeChunk(data.chunk)
  }
  track.onended=()=>interrupted('USB disconnected. Check the end of the recording.')
  track.onmute=()=>interrupted('USB audio interrupted. Check the recording.')
  const source=context.createMediaStreamSource(stream)
  source.connect(node).connect(context.destination)
  monitorGain=context.createGain()
  monitorGain.gain.value=0
  source.connect(monitorGain).connect(context.destination)
  node.onprocessorerror=()=>interrupted('Audio processing stopped. Reconnect the USB input.')
  $('source').textContent=track.label+' • '+context.sampleRate+' Hz'
  $('deviceList').value=device.deviceId
  $('deviceList').hidden=true
  rememberUSB(device.deviceId)
  setListening(listen)
  const current=context
  const showPlaybackState=()=>{
   if(context!==current)return
   $('resume').hidden=current.state==='running'
  }
  current.onstatechange=()=>{showPlaybackState();ui()}
  showPlaybackState()
  if(current.state==='suspended')current.resume().catch(()=>{})

 }catch(e){disconnect();throw e}
}
function reconnect(){
 clearTimeout(reconnectTimer)
 if(!autoConnect||stream||take)return
 reconnectTimer=setTimeout(async()=>{
  if(!autoConnect||stream||take)return
  if(busy){reconnect();return}
  busy=true;ui()
  try{await connect(true)}catch(e){say(e.message,true)}
  finally{busy=false;ui()}
 },700)
}
async function load(){
 reserved.clear()
 entries={}
 for await(const [dir,h] of root.entries()){
  if(h.kind!=='directory'||!/^T\d{4,6}$/.test(dir))continue
  for await(const [file,f] of h.entries()){
   if(f.kind!=='file'||!file.startsWith(dir+'-')||!/-[AB]\.(json|wav)$/.test(file))continue
   const k=file.split('.')[0]
   entries[k]??={}
   if(file.endsWith('.json'))try{unpack(k,JSON.parse(await (await f.getFile()).text()))}catch{say('Unreadable details for '+k)}
  }
 }
 for(const k of Object.keys(entries)){
  if(!Object.keys(entries[k]).length){
   const dir=await root.getDirectoryHandle(sourceKey(k).slice(0,-2))
   const file=await optionalFile(dir,sourceKey(k)+'.wav')
   if(!file||file.size<=44){delete entries[k];reserved.add(sourceKey(k))}
  }
 }
 album=await readAlbum()
 list();ui();renderAlbum()
}
function tapes(){
 const groups=new Map()
 for(const k of Object.keys(entries).sort()){
  const {Tape}=label(k)
  groups.set(Tape,[...(groups.get(Tape)||[]),k])
 }
 for(const keys of groups.values())keys.sort((a,b)=>(label(a).Side+a).localeCompare(label(b).Side+b))
 return [...groups].sort((a,b)=>b[0]-a[0])
}
function tapeStatus(keys){
 if(keys.some(k=>entries[k].Pending))return 'Check side'
 const made=keys.map(k=>tracksMade(entries[k]))
 return made.every(Boolean)?made.reduce((a,b)=>a+b)+(made.length===1&&made[0]===1?' track':' tracks'):'To cut'
}
function list(){
 const library=$('library'),query=$('search').value.trim().toLowerCase(),all=tapes()
 library.replaceChildren()
 for(const [tape,keys] of all){
  const matches=query?keys.filter(k=>[sourceKey(k),title(label(k)),JSON.stringify([entries[k].Title,entries[k].People,entries[k].Date,entries[k].Place,entries[k].Tags,entries[k].Notes,entries[k].Transcript,entries[k].Tracks])].join(' ').toLowerCase().includes(query)):keys
  if(!matches.length)continue
  const row=document.createElement('button'),name=keys.map(k=>entries[k].Title).find(Boolean)
  row.className='trackRow'
  row.dataset.key=matches[0]
  row.dataset.color=tape%4
  const add=(kind,value)=>{
   const span=document.createElement('span')
   span.className=kind;span.textContent=value;row.append(span)
  }
  add('badge',tape)
  add(name?'rowName':'rowName untitled',name||'no label')
  add('rowStatus',tapeStatus(keys))
  const words=query&&matches.map(k=>entries[k].Transcript||'').find(text=>text.toLowerCase().includes(query))
  if(words){
   const start=Math.max(0,words.toLowerCase().indexOf(query)-20)
   add('snippet',(start?'…':'')+words.slice(start,start+90))
  }
  row.setAttribute('aria-pressed',String(keys.includes(editing)))
  row.disabled=working
  library.append(row)
 }
 $('trackCount').textContent=all.length?all.length+' in, '+all.filter(([,keys])=>keys.every(k=>tracksMade(entries[k]))).length+' cut':''
 const leftovers=[...reserved].sort()
 $('reservedNotice').hidden=!leftovers.length
 $('reservedText').textContent=leftovers.length?leftovers.map(trackName).join(', ')+': empty file from an interrupted recording':''
 $('empty').hidden=library.children.length>0
 $('empty').textContent=query?'No matching tapes.':'Your tapes line up here as you record them.'
 renderTabs()
}
function renderTabs(){
 const tabs=$('sideTabs')
 tabs.replaceChildren()
 if(!editing||!entries[editing])return
 const d=entries[editing],at=label(editing),keys=tapes().find(([tape])=>tape===at.Tape)[1]
 $('editTitle').textContent=d.Title||'Tape '+at.Tape
 for(const k of keys){
  const tab=document.createElement('button'),group=label(k),part=parts(group).indexOf(k)+1
  tab.textContent='Side '+group.Side+(part>1?' · '+part:'')
  tab.dataset.key=k
  tab.setAttribute('aria-pressed',String(k===editing))
  tabs.append(tab)
 }
}
function openKey(k){if(k&&k!==editing)edit(async()=>{await leaveEditor();await openPart(k)})}
$('sideTabs').onclick=e=>openKey(e.target.closest('button')?.dataset.key)
// Saving a label can rebuild the list mid-click, so find the row under the pointer.
$('library').onclick=e=>{
 const row=e.target.closest('.trackRow')||document.elementFromPoint(e.clientX,e.clientY)?.closest('.trackRow')
 if(row&&row.getAttribute('aria-pressed')!=='true')openKey(row.dataset.key)
}
function dirty(){
 if(!editing||!entries[editing])return false
 const d=entries[editing],group=label(editing)
 return names.some(n=>$(n).value!==(d[n]||''))||Number($('tapeNo').value)!==group.Tape||$('tapeSide').value!==group.Side
}
async function leaveEditor(){
 await flushTracks()
 if(dirty())await saveEditor(editorData())
}
function rememberReview(k){
 try{
  if(!k)sessionStorage.removeItem('tapes.review')
  else sessionStorage.setItem('tapes.review',JSON.stringify({key:k,folder:root.name,browser:browserMode(),recorded:entries[k].Recorded}))
 }catch{}
}
async function reopenReview(){
 let review
 try{review=JSON.parse(sessionStorage.getItem('tapes.review'))}catch{return}
 if(!review||!root||review.folder!==root.name||review.browser!==browserMode())return
 const d=entries[review.key]
 if(d&&d.Recorded===review.recorded)await openPart(review.key)
}
function select(k=''){
 if(!restoring&&k)rememberReview(k)
 editing=k;$('editStatus').textContent=''
 const d=entries[k]||{}
 names.forEach(n=>$(n).value=d[n]||'')
 $('player').pause()
 tracks=k?tracksOf(d):[];picked=0;undone=[];playUntil=null;envelope=null;stops=[];quiet=[];scanToken++
 setZoom(1)
 if(url)URL.revokeObjectURL(url)
 if(k){
  const group=label(k)
  $('labelDetails').open=!d.Title||!!d.Pending
  $('Transcript').dataset.model=''
  $('tapeNo').value=group.Tape;$('tapeSide').value=group.Side
  if(d.Pending)$('editStatus').textContent='This one was never assigned. Check the tape number and side, then save.'
 }
 renderTracks()
 list();ui()
}
$('search').oninput=list
async function openPart(k){
 if(!k)return
 await flushLabel()
 select(k)
 $('library').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
 try{
  const wav=await audioPart(k)
  if(editing!==k)return
  url=URL.createObjectURL(wav);$('player').src=url
  scanning=scan(k,wav)
  scanning.catch(error=>console.warn('Could not draw waveform:',error))
 }catch{$('editStatus').textContent='Could not open the audio for '+k+'.'}
}
onEdit('next',async()=>{await leaveEditor();rememberReview('');select();renderLabel(true)})
$('nowGo').onclick=()=>{if(editing)$('next').onclick()}
$('nowStop').onclick=()=>$('stop').onclick()
// Directory handles are structured-cloneable. Chrome decides when to renew permission.
function folderStore(handle){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('family-tapes',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('settings')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>{
   const db=request.result
   const tx=db.transaction('settings',handle?'readwrite':'readonly')
   tx.onabort=()=>reject(tx.error)
   const store=tx.objectStore('settings')
   const op=handle?store.put(handle,'archive'):store.get('archive')
   tx.oncomplete=()=>resolve(op.result)
   db.close()
  }
 })
}
let browserDir, migrating=false
const access={mode:'readwrite'}
const browserMode=()=>!!browserDir && root===browserDir
async function available(){
 if(!navigator.storage?.estimate)return Infinity
 const {quota,usage}=await navigator.storage.estimate()
 return quota==null?Infinity:Math.max(0,quota-(usage||0))
}
async function describeStorage(){
 $('browserArchive').hidden=!browserDir||browserMode()
 $('restoreFolder').hidden=!savedFolder||!browserMode()
 $('folder').textContent=browserMode()?'Choose archive folder':'Change folder'
 if(!browserMode()){
  $('locationLabel').textContent='Saving to '+root.name+' on this Mac.'
  return
 }
 const bytes=await available().catch(()=>Infinity)
 const estimate=Number.isFinite(bytes)?' • About '+Math.floor(bytes/(44100*4*60)).toLocaleString()+' min available':''
 $('locationLabel').textContent='Saving inside Chrome'+estimate+'. Clearing site data erases these tapes. Choose a folder to move them.'
 if(savedFolder)$('restoreFolder').textContent='Open '+savedFolder.name
}
async function useFolder(dir){
 const oldRoot=root,oldEntries=entries
 root=dir
 try{await load()}catch(e){root=oldRoot;entries=oldEntries;throw e}
 prior=Object.keys(entries).sort().pop()||''
 if(!browserMode())savedFolder=dir
 await describeStorage()
 select()
}
async function optionalFile(dir,name){
 try{return await (await dir.getFileHandle(name)).getFile()}
 catch(e){if(e.name==='NotFoundError')return null;throw e}
}
async function identical(a,b){
 if(!b||a.size!==b.size)return false
 const step=2**20
 for(let pos=0;pos<a.size;pos+=step){
  const chunk=async f=>new Uint8Array(await f.slice(pos,pos+step).arrayBuffer())
  const [x,y]=await Promise.all([chunk(a),chunk(b)])
  for(let i=0;i<x.length;i++)if(x[i]!==y[i])return false
 }
 return true
}
async function moveSide(dest,k){
 const tape=k.slice(0,-2)
 const from=await browserDir.getDirectoryHandle(tape)
 const to=await dest.getDirectoryHandle(tape,{create:true})
 const files=[]
 for(const name of [k+'.wav',k+'.json']){
  const src=await optionalFile(from,name)
  const previous=await optionalFile(to,name)
  if(!src && name.endsWith('.wav'))return false
  if(previous && (!src||!await identical(src,previous)))return false
  if(src)files.push({name,src,previous})
 }
 for(const {name,src,previous} of files){
  if(previous)continue
  const handle=await to.getFileHandle(name,{create:true})
  const out=await handle.createWritable({mode:'exclusive'})
  if((await handle.getFile()).size){await out.abort();return false}
  await src.stream().pipeTo(out)
 }
 for(const {name,src} of files){
  if(!await identical(src,await optionalFile(to,name)))throw Error('Copy verification failed for '+name)
 }
 // Remove only the verified files for this side. Leave other files in place.
 for(const {name} of files.reverse())await from.removeEntry(name)
 return true
}
async function openArchive(dir){
 const keys=browserMode()?Object.keys(entries).filter(k=>k===sourceKey(k)):[]
 let moved=0
 const kept=[]
 migrating=true
 try{
  for(const k of keys){
   $('moveStatus').textContent='Copying and checking '+k+'…'
   if(await moveSide(dir,k))moved++
   else kept.push(k)
  }
  await useFolder(dir)
  rememberLocation()
  await reopenReview()
  $('moveStatus').textContent=keys.length?'Moved '+moved+' side(s). '+(kept.length?'Kept in Chrome because of conflicts or missing audio: '+kept.join(', '):''):''
  try{await folderStore(dir)}
  catch{$('locationLabel').textContent+=' • Chrome could not remember this folder.'}
 }catch(e){
  $('moveStatus').textContent='Move interrupted. '+moved+' side(s) moved. Unverified recordings remain in Chrome.'
  if(browserMode())await load()
  throw e
 }finally{migrating=false}
}
on('browserArchive',async()=>{
 await useFolder(browserDir)
 rememberLocation()
 $('moveStatus').textContent='Open your folder to move saved Chrome recordings into it.'
})
on('folder',async()=>openArchive(await window.showDirectoryPicker(access)))
on('restoreFolder',async()=>{
 if(await savedFolder.requestPermission(access)==='granted')await openArchive(savedFolder)
 else say('Folder access denied. You can still record in Chrome.',true)
})
async function restore(){
 busy=true;ui()
 try{
  if(navigator.storage?.getDirectory){
   const origin=await navigator.storage.getDirectory()
   browserDir=await origin.getDirectoryHandle('Family Tapes',{create:true})
   await useFolder(browserDir)
  }
 }catch{$('locationLabel').textContent='Browser storage unavailable. Choose an archive folder.'}
 try{
  savedFolder=await folderStore()
  if(savedFolder){
   const granted=await savedFolder.queryPermission(access)==='granted'
   if(granted && previousLocation!=='chrome' && !Object.keys(entries).length)await useFolder(savedFolder)
   else{
    $('restoreFolder').hidden=false
    $('restoreFolder').textContent='Open '+savedFolder.name
    $('moveStatus').textContent='Open the remembered folder to move any Chrome recordings there.'
   }
  }
 }catch{
  $('moveStatus').textContent='Choose your archive folder again to restore access.'
 }finally{
  restoring=false
  awaitingUSB=autoConnect&&!!preferredId
  storageChosen=!!root&&(!browserMode()||previousLocation==='chrome'||!!prior)
  if(interruptedTrack){
   setAutomatic(false)
   $('interruption').hidden=false
   $('interruptionText').textContent='The page closed while recording '+interruptedTrack+'. Audio that was not saved is gone. Rewind and record that side again.'
   setting('activeTrack',null)
  }
  await reopenReview()
  busy=false;ui()
  reconnect()
 }
}
// A recording's parts share one WAV. Only the JSON sidecar changes on a split.
function sourceKey(k){return k.split('~')[0]}
function segmentKeys(k){
 return Object.keys(entries).filter(id=>sourceKey(id)===sourceKey(k)).sort()
}
function unpack(k,data){
 const {Segments=[],...first}=data
 entries[k]=first
 for(const [index,part] of Segments.entries())entries[k+'~'+String(index+1).padStart(6,'0')]=part
}
async function storeSegments(dir,k,records){
 const [first,...Segments]=records
 const data=Segments.length?{...first,Segments}:first
 const out=await (await dir.getFileHandle(k+'.json',{create:true})).createWritable()
 await out.write(JSON.stringify(data,null,2));await out.close()
 unpack(k,data);list()
}
// The MP3, transcript, label and editor all write one JSON file. Queue them so none overwrites another.
let sidecars=Promise.resolve()
function serialize(fn){
 const run=sidecars.then(fn)
 sidecars=run.catch(()=>{})
 return run
}
function metadata(dir,k,data){
 return serialize(()=>{
  const next=typeof data==='function'?data():data
  if(!next)return
  const keys=segmentKeys(k)
  return storeSegments(dir,sourceKey(k),keys.length?keys.map(id=>id===k?next:entries[id]):[next])
 })
}
async function patch(k,changes){
 if(!entries[k])return
 const dir=await root.getDirectoryHandle(sourceKey(k).slice(0,-2))
 return metadata(dir,k,()=>entries[k]&&{...entries[k],...changes})
}
async function audioPart(k){
 const base=sourceKey(k)
 const dir=await root.getDirectoryHandle(base.slice(0,-2))
 const wav=await (await dir.getFileHandle(base+'.wav')).getFile()
 const d=entries[k],totalFrames=Math.floor((wav.size-44)/4)
 const startFrame=d.TrimStartFrame??d.StartFrame??0
 const endFrame=d.TrimEndFrame??d.EndFrame??totalFrames
 const start=44+4*startFrame,end=44+4*endFrame
 if(!(start>=44 && end>start && end<=wav.size))throw Error('Invalid part boundaries.')
 if(start===44&&end===wav.size)return wav
 return new Blob([header(end-start,44100),wav.slice(start,end)],{type:'audio/wav'})
}
async function currentMp3(k,d=entries[k]){
 if(!d||d.MP3Range!==rangeSignature(d))return null
 try{
  const dir=await root.getDirectoryHandle(sourceKey(k).slice(0,-2))
  const file=await (await dir.getFileHandle(k+'.mp3')).getFile()
  return file.size>0?file:null
 }catch{return null}
}
const job=text=>{$('mp3Status').textContent=text}
async function encodeMp3(blob,handle,progress,tag,bitrate=192){
 const writer=await handle.createWritable(),worker=new Worker('mp3-worker.js',{type:'module'})
 try{
  if(tag)await writer.write(tag)
  await new Promise((resolve,reject)=>{
   let queue=Promise.resolve()
   worker.onerror=event=>reject(Error(event.message||'MP3 encoder failed.'))
   worker.onmessage=({data})=>{
    if(data.type==='chunk'){queue=queue.then(()=>writer.write(data.buffer));queue.catch(reject)}
    else if(data.type==='progress')progress(Math.round(data.value*100))
    else if(data.type==='error')reject(Error(data.message))
    else if(data.type==='done')queue.then(resolve,reject)
   }
   worker.postMessage({blob,bitrate})
  })
  await writer.close()
 }catch(error){await writer.abort().catch(()=>{});throw error}
 finally{worker.terminate()}
}
async function generateMp3(k){
 const inFlight=mp3Tasks.get(k)
 if(inFlight){await inFlight.catch(()=>{});if(await currentMp3(k))return;return generateMp3(k)}
 const d=entries[k]
 if(!root||!d)throw Error('Save the recording before making an MP3.')
 if(await currentMp3(k,d))return
 const signature=rangeSignature(d)
 const task=(async()=>{
  const wav=await audioPart(k),dir=await root.getDirectoryHandle(sourceKey(k).slice(0,-2))
  const handle=await dir.getFileHandle(k+'.mp3',{create:true})
  const name=title(label(k))
  await encodeMp3(wav,handle,done=>job(name+': making MP3, '+done+'%'))
  await patch(k,{MP3Range:signature,MP3Bitrate:192})
  job(name+': MP3 ready');ui()
 })()
 mp3Tasks.set(k,task)
 try{return await task}finally{if(mp3Tasks.get(k)===task)mp3Tasks.delete(k)}
}
async function pcm(k){
 const blob=await audioPart(k)
 const h=new DataView(await blob.slice(0,44).arrayBuffer())
 if(h.getUint32(0)!==0x52494646||h.getUint32(36)!==0x64617461||h.getUint16(20,true)!==1||
    h.getUint32(24,true)!==44100||h.getUint16(34,true)!==16||h.getUint16(22,true)!==2||
    h.getUint32(40,true)!==blob.size-44)throw Error('Use a stereo WAV recorded by Family Tapes.')
 return blob.slice(44)
}
function timecode(s){return [Math.floor(s/60),Math.floor(s%60)].map(n=>String(n).padStart(2,'0')).join(':')}
function splitWords(text,seconds){
 const left=[],right=[]
 for(const line of text.split('\n')){
  const match=line.match(/^\[(\d+):(\d+)\]/)
  const at=match?Number(match[1])*60+Number(match[2]):0
  if(at<seconds)left.push(line)
  else right.push('['+timecode(at-seconds)+']'+line.slice(match[0].length))
 }
 return [left.join('\n'),right.join('\n')]
}
function editorData(){
 if(!$('tapeNo').value||!$('tapeNo').checkValidity())throw Error('Enter a valid tape number.')
 const model=$('Transcript').dataset.model
 return {...entries[editing],...details(),...(model&&{TranscriptModel:model}),Tape:Number($('tapeNo').value),Side:$('tapeSide').value,Pending:false}
}
function visibleRange(d){
 const start=d.TrimStartFrame??d.StartFrame??0
 return {start,end:d.TrimEndFrame??d.EndFrame??Math.round((d.Seconds||0)*44100)}
}
// Tracks cover the whole side in order: each runs from its Start to the next one. Cutting only edits this list.
let tracks=[],picked=0,undone=[],trackEdit=null,trackTimer,playUntil=null
let redoing=null,recommended='tiny'
const MODELS={large:'Large',small:'Small',tiny:'Tiny'}
let envelope=null,scanToken=0,scanning=Promise.resolve(),zoom=1,making=false
function tracksOf(d){
 const {start,end}=visibleRange(d)
 const saved=d.Tracks?.length?d.Tracks:(d.Chapters||[]).map(c=>({Start:c.Frame,Title:c.Title||''}))
 const list=saved.filter(t=>t.Start<end).map(t=>({...t})).sort((a,b)=>a.Start-b.Start)
 while(list.length>1&&list[1].Start<=start)list.shift()
 if(!list.length)list.push({Title:''})
 list[0].Start=start
 return list
}
const QUALITY=['Clear','OK','Hard to hear']
const signature=list=>JSON.stringify(list.map(t=>[t.Start,t.Title||'',t.Date||'',t.People||'',t.Notes||'',!!t.Skip,t.Quality||'']))
const tracksMade=d=>d.TracksMade&&d.TracksSig===signature(tracksOf(d))?d.TracksMade:0
const trackEnd=(i,list=tracks,d=entries[editing])=>list[i+1]?.Start??visibleRange(d).end
const offset=frame=>(frame-visibleRange(entries[editing]).start)/44100
function spoken(d,from,to){
 return (d.Transcript||'').split('\n').map(line=>line.match(/^\[(\d+):(\d+)\]\s*(.+)$/)).filter(Boolean)
  .map(m=>({at:Number(m[1])*60+Number(m[2]),text:m[3]})).filter(line=>line.at>=Math.floor(from)&&line.at<Math.floor(to))
}
function queueTracks(){
 trackEdit={k:editing,Tracks:tracks}
 clearTimeout(trackTimer);trackTimer=setTimeout(()=>flushTracks().catch(e=>{$('editStatus').textContent='Tracks not saved. '+e.message}),400)
 renderMake()
}
async function flushTracks(){
 clearTimeout(trackTimer)
 const pending=trackEdit
 trackEdit=null
 if(pending)await patch(pending.k,{Tracks:pending.Tracks.map(t=>({...t}))})
}
function changeTracks(next,select=picked){
 undone.push(signature(tracks)===signature(next)?null:tracks.map(t=>({...t})))
 if(!undone.at(-1))undone.pop()
 tracks=next;picked=Math.max(0,Math.min(select,tracks.length-1))
 queueTracks();renderTracks()
}
function cutAt(seconds){
 const at=visibleRange(entries[editing]).start+Math.round(seconds*44100)
 const i=tracks.findLastIndex(t=>t.Start<=at)
 if(i<0||at-tracks[i].Start<44100||trackEnd(i)-at<44100)throw Error('Move the playhead at least a second away from the nearest cut.')
 const {Date:date='',People=''}=tracks[i]
 changeTracks([...tracks.slice(0,i+1),{Start:at,Title:'',Date:date,People},...tracks.slice(i+1)],i+1)
}
function joinTrack(i){
 if(i>0)changeTracks(tracks.filter((_,n)=>n!==i),i-1)
}
function pickTrack(i){
 picked=i
 for(const [n,row] of [...$('trackRows').children].entries())row.dataset.on=String(n===i)
 drawWaveform()
}
function playingTrack(){
 const player=$('player')
 if(player.paused||!editing||!entries[editing])return -1
 // Playback can run a moment past the end of a track before it stops.
 const now=playUntil==null?player.currentTime:Math.min(player.currentTime,playUntil-.01)
 return tracks.findLastIndex(t=>offset(t.Start)<=now+.001)
}
function syncPlay(){
 const current=playingTrack()
 for(const [i,row] of [...$('trackRows').children].entries()){
  const button=row.querySelector('.play'),text=i===current?'Pause':'Play'
  if(button.textContent!==text)button.textContent=text
 }
}
function playTrack(i){
 const player=$('player'),from=offset(tracks[i].Start),to=offset(trackEnd(i))
 if(playingTrack()===i){player.pause();return}
 pickTrack(i)
 if(player.currentTime<from||player.currentTime>=to-.2)player.currentTime=from
 playUntil=to
 player.play().catch(()=>{})
}
function renderTracks(){
 const rows=$('trackRows')
 rows.replaceChildren();$('cuts').replaceChildren()
 if(!editing||!entries[editing])return
 const d=entries[editing],make=(tag,props)=>Object.assign(document.createElement(tag),props)
 let number=0
 tracks.forEach((t,i)=>{
  const from=offset(t.Start),to=offset(trackEnd(i)),words=spoken(d,from,to)
  const row=make('div',{className:'cutRow'}),n=t.Skip?'–':++number
  row.dataset.color=i%4;row.dataset.on=String(i===picked);row.dataset.skip=String(!!t.Skip);row.dataset.album=String(inAlbum(editing,i)>=0)
  row.onfocusin=row.onpointerdown=()=>{if(picked!==i)pickTrack(i)}
  const field=(name,placeholder)=>{
   const long=name==='Notes',input=make(long?'textarea':'input',{value:t[name]||'',placeholder,maxLength:long?2000:300,className:'hand'})
   input.setAttribute('aria-label',name+', track '+(i+1))
   input.oninput=()=>{t[name]=input.value;queueTracks()}
   return input
  }
  const quality=()=>{
   const select=make('select',{className:'quality',onchange:()=>{t.Quality=select.dataset.q=select.value;queueTracks()}})
   for(const [value,text] of [['','Quality?'],...QUALITY.map(q=>[q,q])])select.append(make('option',{value,textContent:text}))
   select.value=t.Quality||'';select.dataset.q=select.value
   select.setAttribute('aria-label','Sound quality, track '+(i+1))
   return select
  }
  const main=make('div',{className:'cutMain'}),play=make('button',{textContent:'Play',className:'play',onclick:()=>playTrack(i)})
  const heard=words.find(line=>realWords(line.text))?.text.split(/\s+/).slice(0,6).join(' ')
  main.append(make('b',{textContent:n}),t.Skip?make('span',{textContent:'Skipped. It stays in the original.'}):field('Title',heard?'“'+heard+'…”':'Name this track'),
   t.Skip?'':field('Date',d.Date||'date'),t.Skip?'':quality(),make('time',{textContent:timecode(Math.round(to-from))}),play)
  const more=make('div',{className:'cutMore'}),tools=make('nav',{})
  if(!t.Skip)more.append(field('People',d.People||'who’s on it?'),field('Notes','notes'))
  if(i)tools.append(make('button',{textContent:'Join to previous',onclick:()=>joinTrack(i)}))
  if(!t.Skip)tools.append(make('button',{textContent:inAlbum(editing,i)<0?'Add to album':'Remove from album',onclick:()=>toggleAlbum(editing,i)}))
  tools.append(make('button',{textContent:t.Skip?'Keep this part':'Skip this part',onclick:()=>changeTracks(tracks.map((x,n)=>n===i?{...x,Skip:!x.Skip}:x),i)}))
  more.append(tools)
  if(words.length){
   const text=make('div',{className:'words'})
   for(const line of words){
    const button=make('button',{onclick:()=>{playUntil=null;$('player').currentTime=line.at;$('player').play().catch(()=>{})}})
    button.append(make('small',{textContent:timecode(line.at)}),make('span',{textContent:line.text}))
    text.append(button)
   }
   more.append(text)
  }
  row.append(main,more);rows.append(row)
  if(i)$('cuts').append(handle(i))
 })
 placeCuts();renderMake();drawWaveform();syncPlay()
}
function handle(i){
 const button=document.createElement('button')
 button.className='cut'
 button.setAttribute('aria-label','Cut before track '+(i+1)+'. Arrow keys move it.')
 const move=(frame,list)=>{
  const low=list[i-1].Start+44100,high=trackEnd(i,list)-44100
  return list.map((t,n)=>n===i?{...t,Start:Math.max(low,Math.min(high,Math.round(frame)))}:t)
 }
 button.onpointerdown=e=>{
  e.preventDefault();e.stopPropagation();button.setPointerCapture(e.pointerId)
  const before=tracks,{start,end}=visibleRange(entries[editing])
  button.onpointermove=e=>{
   const box=$('waveform').getBoundingClientRect()
   tracks=move(start+(e.clientX-box.left)/box.width*(end-start),before)
   placeCuts();drawWaveform()
  }
  button.onpointerup=button.onpointercancel=()=>{
   button.onpointermove=button.onpointerup=button.onpointercancel=null
   const after=tracks
   tracks=before
   if(after!==before)changeTracks(after,i)
  }
 }
 button.onkeydown=e=>{
  const step={ArrowLeft:-.25,ArrowRight:.25}[e.key]
  if(!step)return
  e.preventDefault()
  changeTracks(move(tracks[i].Start+step*44100,tracks),i)
  $('cuts').children[i-1].focus()
 }
 return button
}
function placeCuts(){
 const {start,end}=visibleRange(entries[editing])
 for(const [n,cut] of [...$('cuts').children].entries())cut.style.left=(tracks[n+1].Start-start)/(end-start)*100+'%'
}
function renderMake(){
 const count=tracks.filter(t=>!t.Skip).length,done=editing&&entries[editing].TracksSig===signature(tracks)
 $('makeTracks').textContent=making?'Making tracks…':!count?'Nothing to make':done?'Tracks are up to date':(editing&&entries[editing].TracksMade?'Remake ':'Make ')+count+(count===1?' track':' tracks')
 $('makeTracks').disabled=making||!count||done
 $('undoCut').disabled=!undone.length
 $('findGaps').disabled=!envelope?.done
 renderStops()
}
// Pure so it can be checked on its own. Returns where each new part starts, in seconds.
function suggestCuts(rms,binSeconds){
 const db=Array.from(rms,v=>20*Math.log10(Math.max(v,1e-4))),sorted=[...db].sort((a,b)=>a-b)
 const floor=sorted[Math.floor(sorted.length*.05)],loud=sorted[Math.floor(sorted.length*.9)]
 if(!(loud-floor>=10))return []
 const quiet=Math.min(loud-8,Math.max(floor+6,loud-26)),runs=[]
 for(let i=0,from=-1;i<=db.length;i++){
  if(i<db.length&&db[i]<quiet){if(from<0)from=i}
  else if(from>=0){runs.push([from*binSeconds,i*binSeconds]);from=-1}
 }
 const total=db.length*binSeconds
 let gaps=[]
 // Conversation is full of pauses, so ask for longer ones until the list is manageable.
 for(const least of [2,3,4,6,10]){gaps=runs.filter(([a,b])=>b-a>=least);if(gaps.length<=25)break}
 const cuts=[]
 for(const [a,b] of gaps){
  if(b-a>=20)cuts.push({at:a<1?0:a+1})
  if(b<total-1&&(a>=1||b-a>=20))cuts.push({at:b-.3})
 }
 return cuts
}
// The original recorder being stopped: a clunk, then room noise drops at once to bare tape hiss.
// A pause in speech keeps the room noise, and music fades out instead of dropping.
function findStops(rms,binSeconds){
 const db=Array.from(rms,v=>20*Math.log10(Math.max(v,1e-5)))
 const level=(from,to,part)=>{const x=db.slice(Math.max(0,from),Math.max(0,to)).sort((a,b)=>a-b);return x[Math.floor(x.length*part)]??-100}
 const hiss=level(0,db.length,.01),around=Math.round(4/binSeconds),clicks=Math.round(.3/binSeconds),stops=[]
 for(let i=2;i<db.length;i++){
  if(db[i]>hiss+8)continue
  let last=i
  for(let j=i;j<db.length&&j-last<=clicks;j++)if(db[j]<=hiss+8)last=j
  const quiet=level(i,last+1,.5)
  if((last+1-i)*binSeconds>=.5&&quiet<=hiss+5.5&&Math.max(db[i-1],db[i-2])>=quiet+24&&level(i-around,i,.2)>=quiet+12)
   stops.push({at:i*binSeconds,end:(last+1)*binSeconds})
  i=last
 }
 return stops
}
// Long, very quiet stretches: usually bare tape, sometimes muffled talking. Lone blips under two seconds do not count as sound.
function findQuiet(rms,binSeconds){
 const db=Array.from(rms,v=>20*Math.log10(Math.max(v,1e-5))),hiss=[...db].sort((a,b)=>a-b)[Math.floor(db.length*.01)]
 const bins=seconds=>Math.round(seconds/binSeconds),bursts=[],quiet=[]
 for(let i=0;i<db.length;i++)if(db[i]>hiss+10){
  const b=bursts.at(-1)
  if(b&&i-b[1]<=bins(1))b[1]=i+1;else bursts.push([i,i+1])
 }
 const long=b=>b&&b[1]-b[0]>bins(2)
 const sound=bursts.filter((b,n)=>{
  const before=bursts[n-1],after=bursts[n+1]
  return long(b)||long(before)&&b[0]-before[1]<bins(4)||long(after)&&after[0]-b[1]<bins(4)
 })
 let from=0
 for(const [a,b] of [...sound,[db.length,db.length]]){
  if(a-from>=bins(20))quiet.push({at:from*binSeconds,end:a*binSeconds})
  from=b
 }
 return quiet
}
// Whisper invents a stray phrase now and then on blank tape, so judge by words per minute.
function realWords(text){
 return text.replace(/[\[(][^\])]*[\])]/g,label=>/inaudible|muffled|speak|talk/i.test(label)?' unclear speech ':' ')
  .replace(/\bthank you\b|\bthanks for watching\b/gi,' ').match(/[\p{L}\p{N}]+/gu)?.length||0
}
function blankTape(quiet,wordsIn){
 const merged=[]
 for(const q of quiet){
  const last=merged.at(-1)
  // Fast-forwarding whirs for a few seconds between two blank stretches.
  if(last&&q.at-last.end<=12&&!wordsIn(last.end,q.at))last.end=q.end
  else merged.push({...q})
 }
 return merged.filter(b=>b.end-b.at>=30&&wordsIn(b.at+1,b.end-1)<=Math.max(2,(b.end-b.at)/60*4))
}
// Replace whatever was cut inside the range with one skipped part. Frames in, new list out.
function skipRange(list,from,to,end){
 const close=66150,near=list.find(t=>Math.abs(t.Start-from)<=close),next=list.find(t=>t!==near&&Math.abs(t.Start-to)<=close)
 const {Start,Skip,...text}=near||{}
 const out=[...list.filter(t=>t!==near&&t.Start<from),{Start:near?near.Start:from,Title:'',Skip:true}]
 if(next)out.push(next)
 else if(end-to>close)out.push({Title:'',...text,Start:to})
 return [...out,...list.filter(t=>t!==next&&t!==near&&t.Start>to)]
}
let stops=[],quiet=[]
function newBlanks(){
 const d=entries[editing],{start}=visibleRange(d),named=t=>t.Title||t.People||t.Notes
 return blankTape(quiet,(a,b)=>spoken(d,a,b).reduce((n,line)=>n+realWords(line.text),0)).filter(b=>{
  const inside=tracks.filter((t,i)=>!t.Skip&&Math.min(offset(trackEnd(i)),b.end)-Math.max(offset(t.Start),b.at)>3)
  return inside.length&&!inside.some(t=>named(t)&&(t.Start-start)/44100>b.at+1.5)
 })
}
function blankFrames(b){
 const {start,end}=visibleRange(entries[editing]),total=(end-start)/44100
 return [start+Math.round((b.at<1?0:b.at+.5)*44100),b.end>total-1?end:start+Math.round((b.end-.5)*44100),end]
}
function newStops(){
 const {start}=visibleRange(entries[editing]),near=at=>tracks.some(t=>Math.abs((t.Start-start)/44100-at)<1.5)
 const blank=blankTape(quiet,(a,b)=>spoken(entries[editing],a,b).reduce((n,line)=>n+realWords(line.text),0))
 return stops.filter(s=>!near(s.end-.3)&&!near(s.at+1)&&!blank.some(b=>s.at>b.at-3&&s.at<b.end))
}
function hearAt(seconds){
 playUntil=null
 $('player').currentTime=Math.max(0,seconds-3)
 $('player').play().catch(()=>{})
}
function renderStops(){
 const found=editing?newStops():[],blanks=editing?newBlanks():[],{start,end}=editing?visibleRange(entries[editing]):{}
 const all=[...found,...blanks].sort((a,b)=>a.at-b.at),place=at=>at*44100/(end-start)*100+'%'
 $('stops').hidden=!all.length
 $('stopList').replaceChildren();$('stopMarks').replaceChildren()
 for(const s of all){
  const blank=blanks.includes(s),at=timecode(s.at),name=blank?'very quiet '+at+'–'+timecode(s.end):at
  const pair=document.createElement('span'),hear=document.createElement('button'),use=document.createElement('button'),mark=document.createElement(blank?'i':'button')
  hear.textContent='▶ '+name;hear.setAttribute('aria-label','Hear '+(blank?name:'the recorder stop at '+at))
  use.textContent=blank?'Skip':'Cut';use.setAttribute('aria-label',blank?'Skip '+name:'Cut at '+at)
  hear.onclick=()=>hearAt(s.at)
  use.onclick=()=>useSuggestions(blank?[]:[s],blank?[s]:[])
  mark.style.left=place(s.at)
  if(blank)mark.style.width=place(s.end-s.at)
  else{
   mark.onclick=hear.onclick
   mark.title='Recorder stop at '+at+'. Click to hear it.'
   mark.tabIndex=-1
  }
  mark.setAttribute('aria-hidden','true')
  pair.append(hear,use);$('stopList').append(pair);$('stopMarks').append(mark)
 }
 // Quiet stretches can hold muffled talking, so each one is skipped by hand.
 $('cutStops').hidden=found.length<2
 $('cutStops').textContent='Cut at all '+found.length+' stops'
}
$('cutStops').onclick=()=>useSuggestions(newStops(),[])
function useSuggestions(found,blanks){
 const {start}=visibleRange(entries[editing])
 let next=tracks.map(t=>({...t}))
 for(const s of found){
  const Start=start+Math.round((s.end-.3)*44100)
  if(next.every(t=>Math.abs(t.Start-Start)>=44100))next.push({Start,Title:''})
 }
 next.sort((a,b)=>a.Start-b.Start)
 for(const b of blanks)next=skipRange(next,...blankFrames(b))
 const only=found[0]||blanks[0],first=start+Math.round(only.end*44100)
 changeTracks(next,found.length+blanks.length>1?0:next.findLastIndex(t=>t.Start<=first))
 $('editStatus').textContent=[found.length&&'Cut at '+found.map(s=>timecode(s.at)).join(', ')+'.',blanks.length&&'Skipped the quiet part at '+blanks.map(s=>timecode(s.at)).join(', ')+'.'].filter(Boolean).join(' ')
}
onEdit('findGaps',async()=>{
 await scanning
 const cuts=suggestCuts(envelope.rms,envelope.seconds),{start}=visibleRange(entries[editing])
 if(!cuts.length)throw Error('No clear gaps on this side. Play it and cut by hand.')
 const named=tracks.filter(t=>t.Title||t.Notes||t.People)
 const next=cuts.map(c=>({Start:start+Math.round(c.at*44100),Title:''}))
 if(next[0].Start>start)next.unshift({Start:start,Title:''})
 // Anything already described stays with the part that now covers where it began.
 for(const t of named){
  const home=next.findLast(x=>x.Start<=t.Start+44100)
  if(home&&!home.Title&&!home.Skip){const {Start,Skip,...text}=t;Object.assign(home,text)}
 }
 changeTracks(next,0)
 $('editStatus').textContent='Cut at '+(next.length-1)+(next.length===2?' gap':' gaps')+'. Drag a marker to adjust, or undo.'
})
onEdit('cutHere',async()=>cutAt($('player').currentTime))
$('undoCut').onclick=()=>{
 if(!undone.length)return
 tracks=undone.pop();picked=Math.min(picked,tracks.length-1)
 queueTracks();renderTracks()
}
function id3({title,album,artist,year,track,comment}){
 const join=parts=>{const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length}return out}
 const ascii=text=>Uint8Array.from(text,c=>c.charCodeAt(0))
 const wide=text=>{const out=new Uint8Array(2+text.length*2),v=new DataView(out.buffer);v.setUint16(0,0xfeff,true);for(let i=0;i<text.length;i++)v.setUint16(2+i*2,text.charCodeAt(i),true);return out}
 const frame=(id,body)=>{const head=new Uint8Array(10);head.set(ascii(id));new DataView(head.buffer).setUint32(4,body.length);return join([head,body])}
 const frames=Object.entries({TIT2:title,TALB:album,TPE1:artist,TYER:year,TRCK:track}).filter(([,v])=>v).map(([id,v])=>frame(id,join([[1],wide(v)])))
 if(comment)frames.push(frame('COMM',join([[1],ascii('eng'),wide(''),[0,0],wide(comment)])))
 const body=join(frames),n=body.length
 return join([ascii('ID3'),[3,0,0,n>>21&127,n>>14&127,n>>7&127,n&127],body])
}
$('makeTracks').onclick=async()=>{
 if(making||!editing)return
 const k=editing
 making=true;renderMake();$('editStatus').textContent=''
 try{
  if(browserMode())throw Error('Choose an archive folder first, so you can find the files.')
  await flushTracks()
  if(dirty())await saveEditor(editorData())
  const d=entries[k],list=tracksOf(d),keep=list.filter(t=>!t.Skip),side=title(label(k)),{start}=visibleRange(d)
  const parent=await root.getDirectoryHandle(sourceKey(k).slice(0,-2)),pcmData=await pcm(k)
  const dir=await parent.getDirectoryHandle(k+' tracks',{create:true})
  // Replace only numbered track files this screen made before.
  for(const name of await Array.fromAsync(dir.keys()))if(/^\d\d+ .*\.mp3$/.test(name))await dir.removeEntry(name)
  for(const [n,t] of keep.entries()){
   const end=trackEnd(list.indexOf(t),list,d),audio=pcmData.slice((t.Start-start)*4,(end-start)*4)
   const name=(t.Title||(keep.length===1&&d.Title)||'Untitled').trim(),number=String(n+1).padStart(2,'0')
   const file=await dir.getFileHandle(number+' '+name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/[. ]+$/,'').slice(0,100)+'.mp3',{create:true})
   const tag=id3({title:name,album:side+(d.Title?': '+d.Title:''),artist:t.People||d.People||'Family Tapes',year:(t.Date||d.Date||'').match(/\b(?:19|20)\d\d\b/)?.[0],track:(n+1)+'/'+keep.length,comment:[t.Date||d.Date,t.Quality,t.Notes].filter(Boolean).join(' · ')})
   await encodeMp3(new Blob([header(audio.size,44100),audio],{type:'audio/wav'}),file,done=>job(side+': track '+(n+1)+' of '+keep.length+', '+done+'%'),tag)
  }
  await patch(k,{TracksMade:keep.length,TracksSig:signature(list)})
  job(side+': '+keep.length+(keep.length===1?' track':' tracks')+' saved')
  if(editing===k)$('editStatus').textContent='Saved in '+root.name+' / '+sourceKey(k).slice(0,-2)+' / '+k+' tracks.'
 }catch(error){
  job('Tracks not finished')
  if(editing===k)$('editStatus').textContent=error.message;else say('Tracks not finished. '+error.message,true)
 }finally{making=false;renderMake()}
}
function previousPart(){
 const keys=Object.keys(entries).sort()
 return keys[keys.indexOf(editing)-1]
}
async function saveEditor(data){
 const dir=await root.getDirectoryHandle(sourceKey(editing).slice(0,-2))
 await metadata(dir,editing,data)
 $('tapeNo').value=data.Tape;$('tapeSide').value=data.Side
 renderTabs()
}
onEdit('save',async()=>{
 await saveEditor(editorData())
 renderTracks()
 $('editStatus').textContent='Saved.'
})
onEdit('resetTrim',async()=>{
 const data=editorData(),k=editing
 delete data.TrimStartFrame;delete data.TrimEndFrame
 await saveEditor(data)
 await generateMp3(k)
 await openPart(k)
})
onEdit('makeMp3',async()=>{
 if(!editing)return
 await generateMp3(editing)
 $('editStatus').textContent='192 kbps MP3 copy ready. The original WAV is unchanged.'
})
onEdit('join',async()=>{
 const prev=previousPart()
 if(!prev)return
 const group=label(prev)
 await saveEditor({...editorData(),...group})
 $('editStatus').textContent='Joined to '+title(group)+'. Parts play in order. Export the side for one WAV.'
})
async function scan(k,blob){
 const token=scanToken,bin=2205,frames=Math.floor((blob.size-44)/4),count=Math.ceil(frames/bin)
 const env=envelope={seconds:bin/44100,peak:new Float32Array(count),rms:new Float32Array(count),done:false}
 for(let first=0;first<count;first+=400){
  const x=new Int16Array(await blob.slice(44+first*bin*4,Math.min(44+(first+400)*bin*4,44+frames*4)).arrayBuffer())
  if(token!==scanToken)return
  for(let b=0;b*bin*2<x.length;b++){
   // Every fourth frame is plenty for a picture and for finding silence.
   let peak=0,sum=0,square=0,n=0
   for(let i=b*bin*2,end=Math.min(x.length,i+bin*2);i<end;i+=8){
    const v=(x[i]+x[i+1])/2
    peak=Math.max(peak,Math.abs(v));sum+=v;square+=v*v;n++
   }
   env.peak[first+b]=peak/32768
   env.rms[first+b]=Math.sqrt(Math.max(0,square/n-(sum/n)**2))/32768
  }
  if(first%4000===0)drawWaveform()
 }
 env.done=true
 stops=findStops(env.rms,env.seconds);quiet=findQuiet(env.rms,env.seconds)
 drawWaveform();renderMake()
}
function drawWaveform(){
 const canvas=$('waveform'),box=canvas.getBoundingClientRect(),ratio=Math.min(2,window.devicePixelRatio||1)
 if(!editing||!entries[editing]||!box.width)return
 const width=Math.round(box.width*ratio),height=Math.round(box.height*ratio)
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 const ctx=canvas.getContext('2d'),{start,end}=visibleRange(entries[editing]),x=frame=>(frame-start)/(end-start)*width
 ctx.clearRect(0,0,width,height)
 ctx.fillStyle='#fff3c4';ctx.fillRect(x(tracks[picked].Start),0,x(trackEnd(picked))-x(tracks[picked].Start),height)
 if(!envelope)return
 const {peak}=envelope,bar=3*ratio,bars=Math.floor(width/bar)
 let scale=.003
 for(const p of peak)if(p>scale)scale=p
 for(let i=0,t=0;i<bars;i++){
  const frame=start+(i+.5)/bars*(end-start)
  while(tracks[t+1]&&tracks[t+1].Start<=frame)t++
  const from=Math.floor(i/bars*peak.length),to=Math.max(from+1,Math.floor((i+1)/bars*peak.length))
  let top=0
  for(let n=from;n<to;n++)if(peak[n]>top)top=peak[n]
  const tall=Math.max(ratio,Math.pow(top/scale,.72)*height*.45)
  ctx.fillStyle=tracks[t].Skip?'#e4e0ee':t===picked?'#d61f6f':'#b9a8e6'
  ctx.fillRect(i*bar,height/2-tall,bar*.66,tall*2)
 }
}
function setZoom(value){
 const scroller=$('waveScroll'),player=$('player'),at=(player.currentTime||0)/(player.duration||1)
 zoom=value;$('zoom').value=Math.log2(value)
 $('waveInner').style.width=zoom*100+'%'
 scroller.scrollLeft=at*scroller.scrollWidth-scroller.clientWidth/2
 drawWaveform()
}
$('zoom').oninput=()=>setZoom(2**Number($('zoom').value))
$('waveform').onclick=e=>{
 const box=$('waveform').getBoundingClientRect(),duration=$('player').duration||0
 if(!duration)return
 const at=(e.clientX-box.left)/box.width*duration,frame=visibleRange(entries[editing]).start+at*44100
 playUntil=null;$('player').currentTime=at
 pickTrack(Math.max(0,tracks.findLastIndex(t=>t.Start<=frame)))
}
// Show the time under the mouse, so you can see where a click will land.
$('waveform').onpointermove=e=>{
 const box=$('waveform').getBoundingClientRect(),duration=$('player').duration||0,x=e.clientX-box.left
 $('hoverAt').hidden=!duration
 $('hoverAt').style.left=x+'px';$('hoverAt').dataset.flip=String(x>box.width-60);$('hoverAt').textContent=timecode(x/box.width*duration)
}
$('waveform').onpointerleave=()=>{$('hoverAt').hidden=true}
function playhead(){
 const player=$('player'),now=player.currentTime||0,duration=player.duration||0
 $('playhead').style.left=(duration?now/duration*100:0)+'%'
 $('playTime').textContent=timecode(now)+' / '+timecode(duration)
 $('split').textContent='Split at '+timecode(now)
 syncPlay()
}
$('player').onloadedmetadata=$('player').onseeked=playhead
$('player').ontimeupdate=()=>{
 if(playUntil!=null&&$('player').currentTime>=playUntil){$('player').pause();playUntil=null}
 playhead()
}
$('player').onplay=$('player').onpause=()=>{
 const playing=!$('player').paused
 $('play').textContent=playing?'Pause':'Play'
 syncPlay()
}
// Listening only: lift quiet sound about 40 dB and hold loud clunks down. The recording is untouched.
function boostChain(ctx){
 const gain=ctx.createGain(),limit=ctx.createDynamicsCompressor()
 gain.gain.value=16
 limit.threshold.value=-30;limit.knee.value=6;limit.ratio.value=20;limit.attack.value=.001;limit.release.value=.25
 gain.connect(limit)
 return [gain,limit]
}
let boost=null
$('boost').onclick=()=>{
 if(!boost){
  const ctx=new AudioContext(),source=ctx.createMediaElementSource($('player')),[input,output]=boostChain(ctx)
  output.connect(ctx.destination)
  boost={ctx,source,input,on:false}
 }
 boost.on=!boost.on
 boost.source.disconnect()
 boost.source.connect(boost.on?boost.input:boost.ctx.destination)
 boost.ctx.resume().catch(()=>{})
 $('boost').setAttribute('aria-pressed',String(boost.on))
 $('boost').textContent=boost.on?'Boost on':'Boost'
}
$('play').onclick=()=>{playUntil=null;$('player').paused?$('player').play().catch(()=>{}):$('player').pause()}
$('helpOpen').onclick=()=>$('help').showModal()
document.addEventListener('keydown',e=>{
 if($('help').open||!editing||working||e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,textarea,select,button,summary'))return
 if(e.key===' '){e.preventDefault();$('play').onclick()}
 if(e.key==='c')$('cutHere').onclick()
})
window.addEventListener('resize',drawWaveform)
onEdit('split',async()=>{
 $('player').pause()
 await flushTracks()
 const k=editing,base=sourceKey(k),d={...editorData(),Tracks:tracks}
 const frame=Math.round($('player').currentTime*44100)
 const frames=(await pcm(k)).size/4
 if(!(frame>0 && frame<frames))throw Error('Move the playback slider inside the recording before splitting.')
 const [left,right]=splitWords(d.Transcript,frame/44100)
 const start=visibleRange(d).start,cut=start+frame,end=start+frames
 const group=$('destination').value==='new'?{Tape:Math.max(newLabel().Tape,d.Tape+1),Side:'A'}:
  {Tape:d.Tape,Side:$('destination').value==='same'?d.Side:d.Side==='A'?'B':'A'}
 const ids=segmentKeys(k),records=ids.map(id=>entries[id]),idx=ids.indexOf(k)
 const leftPart={...d,StartFrame:start,EndFrame:cut,Transcript:left}
 const rightPart={...d,...group,StartFrame:cut,EndFrame:end,Transcript:right}
 for(const part of [leftPart,rightPart]){delete part.TrimStartFrame;delete part.TrimEndFrame;delete part.TracksMade;delete part.TracksSig}
 records.splice(idx,1,leftPart,rightPart)
 const dir=await root.getDirectoryHandle(base.slice(0,-2))
 await serialize(()=>storeSegments(dir,base,records))
 prior=Object.keys(entries).sort().pop()
 const second=segmentKeys(k)[idx+1]
 await openPart(second)
 $('editStatus').textContent='Split saved. Second part selected. Check the transcript near the cut.'
})
onEdit('exportSide',async()=>{
 const group=label(editing)
 const handle=await window.showSaveFilePicker({suggestedName:'Tape-'+group.Tape+'-'+group.Side+'-joined.wav',
  types:[{description:'Stereo WAV',accept:{'audio/wav':['.wav']}}]})
 if((await handle.getFile()).size)throw Error('Choose a new filename to keep existing audio safe.')
 const pieces=[]
 for(const id of parts(group))pieces.push(await pcm(id))
 const length=pieces.reduce((n,b)=>n+b.size,0)
 if(length>4294967259)throw Error('This side is too large for a standard WAV.')
 const writer=await handle.createWritable({mode:'exclusive'})
 try{
  await writer.write(header(length,44100))
  for(const piece of pieces)await writer.write(piece)
  await writer.close()
 }catch(e){await writer.abort().catch(()=>{});throw e}
 $('editStatus').textContent='Exported '+pieces.length+' part(s) as one WAV.'
})
let previewURL
function startTest(autoSpeech){
 $('previewProgress').textContent=autoSpeech?'Recording 15 seconds, then transcribing in English…':''
 $('preview').pause()
 if(previewURL)URL.revokeObjectURL(previewURL)
 $('preview').hidden=true
 $('previewSpeech').hidden=true;previewBlob=null;$('previewText').textContent=''
 const parts=[]
 take={test:true,autoSpeech,parts,writer:{write:chunk=>parts.push(chunk)},rate:context.sampleRate,bytes:0,queue:Promise.resolve()}
 node.port.postMessage('start')
 say('');ui()
}
on('test',()=>startTest(false))
on('testSpeech',()=>startTest(true))
on('record',async()=>{
 const input=node
 waitForQuiet=false
 try{
 $('preview').pause()
 let limit=Infinity
 if(browserMode()){
  navigator.storage.persist?.().catch(()=>{})
  limit=await available()-8*1024*1024
  if(limit<44100*4)throw Error('Chrome storage is nearly full. Choose an archive folder first.')
 }
 const k=key(),dir=await root.getDirectoryHandle(k.slice(0,-2),{create:true})
 for await(const name of dir.keys())if(name.toLowerCase()===k.toLowerCase()+'.wav')throw Error('WAV already exists. Choose another side.')
 const f=await dir.getFileHandle(k+'.wav',{create:true})
 const writer=await f.createWritable({mode:'exclusive'})
 if((await f.getFile()).size){await writer.abort();throw Error('File already exists.')}
 await writer.write(header(0,context.sampleRate))
 if(!node||node!==input){await writer.abort();throw Error('USB interrupted before recording started.')}
 const previous=previousLabel(),fresh=newLabel(),choice=nextChoice()
 take={k,limit,writer,dir,rate:context.sampleRate,bytes:0,queue:Promise.resolve(),bridge:true,previous,fresh,choice}
 take.info={...target(choice),Title:setting('nextTitle')||'',Notes:setting('nextNotes')||'',Recorded:new Date().toLocaleString()}
 setting('activeTrack',title(take.info)+' ('+k+'.wav)')
 for(const name of ['nextCapture','nextTitle','nextNotes'])setting(name,null)
 $('interruption').hidden=true
 const recording=take
 recording.lastBlock=Date.now()
 recording.watchdog=setInterval(()=>{
  if(take!==recording||recording.stopping)return
  if(Date.now()-recording.lastBlock>=8000){
   recording.warning='USB audio stopped arriving.'
   finish(true)
  }
 },500)
 startCaptions(take)
 for(const block of recent)writeChunk(block)
 resetListening(false)
 node.port.postMessage('continue')
 say('')
 }catch(e){setAutomatic(false);throw e}
})
// Keep recognition independent of the WAV writer. Bound the queue if inference stalls.
let captionOwner
function startCaptions(t){
 captionOwner=t
 $('liveLines').textContent=$('liveStatus').textContent=''
 $('liveTranscript').hidden=speechOff()
 if(speechOff())return
 // A finished side may still be transcribing when the next one starts. Only the newest may draw.
 const note=message=>{if(captionOwner===t)$('liveStatus').textContent=message}
 const model=speechModel()
 let worker,text='',used='',finished=false
 try{worker=new Worker('speech.js',{type:'module'})}
 catch{note('Live transcription unavailable. You can transcribe the saved side later.');return}
 note('Words show up about every 25 seconds.')
 let chunks=[],size=0,offset=0,pending=0,ended=false,closed=false
 let complete
 const done=new Promise(resolve=>{complete=resolve})
 function close(message){
  if(closed)return
  closed=true
  worker.terminate()
  note(message)
  if(captionOwner===t)$('endCaptions').hidden=true
  complete()
 }
 $('endCaptions').hidden=false
 $('endCaptions').onclick=()=>close('Live transcription stopped. Existing text is kept.')
 worker.onerror=()=>close('Live transcription failed. Retry on the saved side.')
 worker.onmessage=({data})=>{
  if(data.error){close('Speech recognition failed. '+data.error);return}
  if(data.progress){
   if(/^(Loading|Downloading)/.test(data.progress))note(data.progress)
   return
  }
  pending--
  used=data.model
  if(data.text){
   text+=(text?'\n':'')+data.text
   if(captionOwner===t)$('liveLines').textContent=text.split('\n').slice(-4).join('\n')
  }
  if(ended&&!pending){finished=true;close('Transcript finished.')}
  else note(pending?'Transcribing…':data.text?'Listening for more words…':'No words in the last few seconds. Still listening…')
 }
 function send(){
  if(!size||closed)return
  if(pending>=20){close('Transcription fell behind. Pick a smaller model in Settings, or run it later from the saved recording.');return}
  let last=chunks.length
  if(!ended){
   const tail=Math.max(1,chunks.length-54)
   last=tail;let low=Infinity
   for(let i=tail;i<chunks.length;i++){const level=blockLevel(chunks[i]);if(level<=low){low=level;last=i+1}}
  }
  const ready=chunks.slice(0,last),bytes=ready.reduce((n,c)=>n+c.byteLength,0)
  const file=new Blob([header(bytes,t.rate),...ready],{type:'audio/wav'})
  worker.postMessage({file,offset,model})
  pending++
  offset+=bytes/(4*t.rate)
  chunks=chunks.slice(last);size-=bytes
 }
 t.captions={
  get text(){return text},
  get model(){return finished?used:''},
  append(chunk){
   if(closed)return
   chunks.push(chunk);size+=chunk.byteLength
   if(size>=25*t.rate*4)send()
  },
  async finish(){
   ended=true
   send()
   if(!pending){finished=true;close('Transcript finished.')}
   else if(!closed)note('Saved. Transcribing the last words…')
   const timer=setTimeout(()=>close('Transcription timed out. Retry on the saved side.'),300000)
   await done
   clearTimeout(timer)
  },
  close
 }
}
// Play, stop and fast-forward pops hit full scale for a few seconds per side. Only a side that keeps doing it is too loud.
const LOUD_SECONDS=15
function writeChunk(chunk){
    const t=take,at=Math.floor(t.bytes/(4*t.rate))
    if(t.loudAt!==at&&chunk.some(s=>s===32767||s===-32768)){t.loudAt=at;t.loudSeconds=(t.loudSeconds||0)+1}
    t.bytes+=chunk.byteLength
    t.captions?.append(chunk)
    t.queue=t.queue.then(()=>t.writer.write(chunk)).catch(e=>{t.error=e;finish()})
    let sec=Math.floor(t.bytes/(4*t.rate))
    $('clock').textContent=$('nowClock').textContent=timecode(sec)
    if(!t.test&&!t.stopping)document.title='● '+timecode(sec)+' '+title(t.info)
    if(t.test&&sec>=15)finish()
    if(t.bytes>=t.limit){t.warning='Chrome storage nearly full. Recording stopped early.';finish()}
    if(t.bytes>4200000000){t.warning='WAV size limit reached.';finish()}
}
// Only for sides that end on their own. Pressing Stop means you are already here.
let chimeTimer=null,chimeAudio=null
function chime(){
 try{
  chimeAudio??=new AudioContext()
  if(chimeAudio.state!=='running'){chimeAudio.resume().catch(()=>{});return}
  const now=chimeAudio.currentTime,osc=chimeAudio.createOscillator(),gain=chimeAudio.createGain()
  osc.type='sine';osc.frequency.value=880
  gain.gain.setValueAtTime(.0001,now)
  gain.gain.exponentialRampToValueAtTime(.065,now+.025)
  gain.gain.exponentialRampToValueAtTime(.0001,now+.24)
  osc.connect(gain).connect(chimeAudio.destination)
  osc.start(now);osc.stop(now+.25)
 }catch(error){console.warn('Could not play the finished chime:',error)}
}
function stopChime(){
 clearInterval(chimeTimer);chimeTimer=null
 chimeAudio?.close().catch(()=>{});chimeAudio=null
 $('chimeNote').hidden=true
 for(const type of ['pointerdown','keydown'])document.removeEventListener(type,stopChime)
}
function alertFinished(body){
 stopChime()
 for(const type of ['pointerdown','keydown'])document.addEventListener(type,stopChime)
 $('chimeNote').hidden=false
 chime();chimeTimer=setInterval(chime,2200)
 const address=setting('alertUrl')
 if(!address)return
 fetch(address,{method:'POST',body:'Family Tapes: '+body,keepalive:true})
  .then(response=>{if(!response.ok)throw Error('HTTP '+response.status)})
  .catch(error=>{console.warn('ntfy alert failed:',error);say($('status').textContent+' Phone alert could not be sent.')})
}
async function finishCaptions(t){
 const draft=t.captions.text
 await t.captions.finish()
 const text=t.captions.text
 // Leave it alone if the transcript was edited or split meanwhile.
 if((entries[t.k]?.Transcript||'')!==draft)return
 if(editing===t.k&&$('Transcript').value===draft)$('Transcript').value=text
 await patch(t.k,{Transcript:text,...(t.captions.model&&{TranscriptModel:t.captions.model})})
 if(editing===t.k&&!$('trackRows').contains(document.activeElement))renderTracks()
}
function finish(disconnected=false){
 if(!take||take.stopping)return
 clearInterval(take.watchdog)
 $('countdown').textContent=''
 take.disconnected=disconnected;take.stopping=true
 // Every finished side pauses here, so a stop click or a rewind cannot start a new recording.
 if(live())setAutomatic(false)
 resetListening(true)
 say('');ui()
 node.port.postMessage('stop')
 const t=take
 t.stopTimeout=setTimeout(()=>{
  if(take===t&&!t.saving){
   t.disconnected=true
   t.warning='USB stopped responding. Check the end of this part.'
   commit()
  }
 },1500)
}
async function commit(){
 const t=take
 if(!t||t.saving)return
 clearTimeout(t.stopTimeout)
 clearInterval(t.watchdog)
 t.saving=true
 try{
  await t.queue
  if(t.error)throw t.error
  if(t.test){
   if(!t.bytes)throw Error('No samples received. Reconnect the USB input.')
   const blob=new Blob([header(t.bytes,t.rate),...t.parts],{type:'audio/wav'})
   previewBlob=blob;$('previewSpeech').hidden=false
   previewURL=URL.createObjectURL(blob)
   $('preview').src=previewURL;$('preview').hidden=false
   const peak=[0,1].map(c=>Math.max(...t.parts.map(part=>analyze(part)[c])))
   say((t.warning||'')+' Test · '+(t.bytes/(4*t.rate)).toFixed(1)+' s · '+peak.map(n=>n.toFixed(1)).join(' / ')+' dBFS · '+advice(...peak)[0]+'. Play the preview below.')
   return
  }
  await t.writer.seek(0);await t.writer.write(header(t.bytes,t.rate));await t.writer.close()
  const saved=await (await t.dir.getFileHandle(t.k+'.wav')).getFile()
  if(saved.size!==t.bytes+44||!t.bytes)throw Error('Unexpected WAV length. Check the saved file.')
  t.info.Seconds=t.bytes/(4*t.rate)
  entries[t.k]={}
  await metadata(t.dir,t.k,()=>({...t.info,...trimmed(t.info),Transcript:t.captions?.text||''}))
  setting('activeTrack',null)
  prior=t.k
  generateMp3(t.k).catch(error=>{$('mp3Status').textContent='MP3 copy failed: '+error.message})
  if(t.captions)finishCaptions(t).catch(error=>say('Transcript not saved. '+error.message,true))
  if(browserMode())await describeStorage()
  const warning=[t.warning,t.loudSeconds>=LOUD_SECONDS?'This side was too loud in '+t.loudSeconds+' places and may sound distorted. Turn the player down before the next one.':''].filter(Boolean).join(' ')
  say(warning,!!warning)
  if(!t.manual)alertFinished(placement(t.k,t.info)+' saved · '+timecode(t.info.Seconds)+(t.warning?' · '+t.warning:''))
 }catch(e){
  t.captions?.close('Recording stopped.')
  say((t.test?'Test failed. ':'Save error. Check the archive folder. ')+e.message,true)
  if(!t.test&&!t.manual)alertFinished('recording could not be saved. '+e.message)
 }
 finally{
  take=null
  // Keep anything typed while the file was closing.
  const typed=trimmed(t.info||{}),stored=entries[t.k]
  if(stored&&(stored.Title!==typed.Title||stored.Notes!==typed.Notes))patch(t.k,typed).catch(e=>say('Label not saved. '+e.message,true))
  if(t.disconnected){disconnect();awaitingUSB=autoConnect;reconnect()}
  list();ui()
  if(t.autoSpeech && previewBlob && !t.warning)await $('previewSpeech').onclick()
 }
}
$('stop').onclick=()=>{if(take)take.manual=true;finish()}
window.onbeforeunload=e=>{if(take||migrating||labelEdit||trackEdit||making||redoing||dirty()){e.preventDefault();e.returnValue=''}}
ui()

async function transcribe(blob,preview){
 if(!preview && $('Transcript').value.trim() &&
    !confirm('Replace the transcript in the editor? Your saved text stays unchanged until you save details.'))return
 const status=$(preview?'previewProgress':'progress')
 const cancel=$(preview?'previewCancel':'cancel')
 if(preview)$('previewText').textContent=''
 const model=speechModel(),worker=new Worker('speech.js',{type:'module'})
 cancel.hidden=false
 status.textContent='Starting local transcription…'
 $('Transcript').readOnly=true
 try{
  const result=await new Promise((resolve,reject)=>{
   worker.onerror=e=>reject(Error(e.message||'Could not load speech recognition.'))
   worker.onmessage=({data})=>{
    if(data.error)reject(Error(data.error))
    else if(data.progress)status.textContent=data.progress
    else resolve(data)
   }
   cancel.onclick=()=>resolve(null)
   worker.postMessage({file:blob,model})
  })
  if(result===null){status.textContent='Transcription canceled.';return}
  const {text,reason}=result
  if(!text){status.textContent=reason;return}
  if(preview)$('previewText').textContent=text
  else {$('Transcript').value=text;$('Transcript').dataset.model=result.model}
  status.textContent=preview?'Preview transcript is temporary.':'Review the text, then click Save to make it searchable.'
 }catch(error){
  status.textContent='Transcription failed. '+error.message
 }finally{
  worker.terminate()
  $('Transcript').readOnly=false
  cancel.hidden=true
 }
}
onEdit('previewSpeech',()=>transcribe(previewBlob,true))
onEdit('speech',async()=>{
 const file=await audioPart(editing)
 await transcribe(file,false)
})

// Chrome only hints at the hardware: GPU vendor, half-precision support, and rounded memory.
function speechOff(){return $('speechModel').value==='off'}
function speechModel(){return $('speechModel').value==='auto'?recommended:$('speechModel').value}
function recommendModel({halfPrecision,vendor,memory}){
 if(!halfPrecision)return 'tiny'
 return memory>=8&&vendor!=='intel'?'large':'small'
}
function renderSpeech(){
 $('speechNote').textContent={
  off:'No model is downloaded and nothing is transcribed. Recording and cutting work the same.',
  large:'Most accurate, and times each sentence, which helps when cutting. Needs a recent GPU and 8 GB of memory.',
  small:'Nearly as accurate and about three times faster, but only times words to the nearest half minute.',
  tiny:'Works on any computer. Expect wrong words on noisy tapes.'
 }[speechOff()?'off':speechModel()]
}
async function setupSpeech(){
 const adapter=await navigator.gpu?.requestAdapter().catch(()=>null),memory=navigator.deviceMemory||4,vendor=adapter?.info?.vendor||''
 recommended=recommendModel({halfPrecision:!!adapter?.features.has('shader-f16'),vendor,memory})
 $('speechModel').options[0].textContent='Automatic: '+MODELS[recommended]+' suits this computer'
 ui()
 $('speechHardware').textContent='Chrome reports '+(adapter?(vendor||'a')+' graphics':'no usable graphics chip')+' and about '+memory+' GB of memory.'
 renderSpeech()
}
$('speechModel').value=setting('speechModel')||(setting('transcribe')==='no'?'off':'auto')
// Redo transcripts made by a lesser model. Recordings made before this was tracked count as Tiny.
function outdated(){
 const rank=name=>['tiny','small','large'].indexOf(name||'tiny')
 return speechOff()?[]:Object.keys(entries).sort().filter(k=>rank(entries[k].TranscriptModel)<rank(speechModel()))
}
function renderRedo(){
 const count=outdated().length
 $('redo').hidden=!redoing&&!count
 $('redo').disabled=!root||migrating
 $('redo').textContent=redoing?'Stop improving transcripts':'Improve '+count+(count===1?' older transcript':' older transcripts')
}
$('redo').onclick=async()=>{
 if(redoing){redoing.stop();return}
 const home=root,want=speechModel(),worker=new Worker('speech.js',{type:'module'}),skipped=new Set()
 let stopped=false,settle,done=0,heard=''
 const show=text=>{$('redoStatus').textContent=text}
 redoing={stop(){stopped=true;settle?.resolve(null)}}
 worker.onerror=e=>settle?.reject(Error(e.message||'Could not load speech recognition.'))
 worker.onmessage=({data})=>{
  if(data.error)settle?.reject(Error(data.error))
  else if(data.progress)heard=data.progress
  else settle?.resolve(data)
 }
 // Recording comes first: leave the graphics chip alone while a tape is running.
 let k
 const timer=setInterval(()=>{
  worker.postMessage({paused:!!take})
  const left=outdated().filter(x=>!skipped.has(x)).length
  if(k)show(title(label(k))+', '+left+' to go. '+(take?'Paused while recording.':heard))
 },500)
 ui()
 try{
  while(!stopped&&root===home&&(k=outdated().find(x=>!skipped.has(x)))){
   const before=entries[k],old=before.Transcript||'',range=rangeSignature(before)
   let result
   try{
    const file=await audioPart(k)
    result=await new Promise((resolve,reject)=>{settle={resolve,reject};heard='Starting…';worker.postMessage({file,model:want})})
   }catch(error){console.warn('Could not transcribe '+k,error);skipped.add(k);continue}
   if(!result||root!==home)break
   if(result.model!==want)throw Error('The more accurate speech model did not load. Nothing was replaced.')
   const now=entries[k]
   // Edited, split or deleted meanwhile: keep that version.
   if(!now||(now.Transcript||'')!==old||rangeSignature(now)!==range||editing===k&&$('Transcript').value!==old){skipped.add(k);continue}
   const text=result.text||old
   if(editing===k)$('Transcript').value=text
   await patch(k,{Transcript:text,TranscriptModel:want,...(old&&text!==old&&{PreviousTranscript:now.PreviousTranscript||old})})
   done++
   if(editing===k&&!$('trackRows').contains(document.activeElement))renderTracks()
  }
  show((stopped?'Stopped. ':'')+done+(done===1?' transcript':' transcripts')+' improved.'+(skipped.size?' Skipped '+[...skipped].map(x=>entries[x]?title(label(x)):x).join(', ')+'.':''))
 }catch(error){show('Stopped improving transcripts. '+error.message)}
 finally{clearInterval(timer);worker.terminate();redoing=null;list();ui()}
}
$('speechModel').onchange=()=>{setting('speechModel',$('speechModel').value);renderSpeech();ui()}
renderSpeech();setupSpeech()
$('alertUrl').value=setting('alertUrl')||''
$('alertUrl').onchange=()=>{
 const value=$('alertUrl').value.trim()
 $('alertUrl').setCustomValidity(!value||/^https:\/\/[^/]+\/.+/.test(value)?'':'Use a full https address, like https://ntfy.sh/your-topic')
 if($('alertUrl').reportValidity())setting('alertUrl',value||null)
}
for(const id of ['trigger','gap','endThreshold','minSideDuration']){
 const saved=setting(id)
 if(saved!==null&&(!$(id).options||[...$(id).options].some(option=>option.value===saved)))$(id).value=saved
 $(id).oninput=()=>{
  setting(id,$(id).value)
  if(id==='endThreshold')$('endThresholdValue').textContent=$(id).value+' dBFS'
  if(id==='trigger'){$('threshold').textContent=$(id).value+' dBFS';loud=0}
  ui()
 }
 $(id).onchange=()=>setting(id,$(id).value)
}
$('endThresholdValue').textContent=$('endThreshold').value+' dBFS'
$('threshold').textContent=$('trigger').value+' dBFS'
if(navigator.mediaDevices){
 navigator.mediaDevices.addEventListener('devicechange',reconnect)
 restore()
}

$('usbChip').onclick=()=>{
 if(!stream){$('connect').onclick();return}
 $('settings').open=true;$('settings').scrollIntoView({block:'center'})
}
$('archiveChip').onclick=()=>(($('restoreFolder').hidden?$('folder'):$('restoreFolder')).onclick())
$('dismissInterruption').onclick=()=>{$('interruption').hidden=true}

onEdit('deleteTrack',async()=>{
 if(!editing||!root)return
 const base=sourceKey(editing)
 const ids=segmentKeys(editing)
 const count=ids.length
 const prompt=count>1
  ? `Delete ${title(label(editing))} and all ${count} parts of this recording? This removes the original recording, its transcript and its tracks.`
  : `Delete ${title(label(editing))}${entries[editing].Title?' “'+entries[editing].Title+'”':''}? This removes the original recording, its transcript and its tracks.`
 if(!confirm(prompt))return
 const dir=await root.getDirectoryHandle(base.slice(0,-2))
 for(const ext of ['.json','.wav']){
  const file=await optionalFile(dir,base+ext)
  if(file)await dir.removeEntry(base+ext)
 }
 for(const id of ids){
  const file=await optionalFile(dir,id+'.mp3')
  if(file)await dir.removeEntry(id+'.mp3')
  await dir.removeEntry(id+' tracks',{recursive:true}).catch(e=>{if(e.name!=='NotFoundError')throw e})
  delete entries[id]
 }
 if(prior===base||ids.includes(prior))prior=Object.keys(entries).sort().pop()||''
 trackEdit=null;rememberReview('')
 select()
 say('Recording deleted.')
})
on('removeReserved',async()=>{
 if(!root||!reserved.size)return
 const keys=[...reserved]
 if(!confirm('Remove empty or interrupted placeholder files for '+keys.map(trackName).join(', ')+'? No audio over 44 bytes is included.'))return
 for(const key of keys){
  try{
   const dir=await root.getDirectoryHandle(key.slice(0,-2))
   for(const ext of ['.wav','.json'])try{await dir.removeEntry(key+ext)}catch(error){if(error.name!=='NotFoundError')throw error}
  }catch(error){if(error.name!=='NotFoundError')throw error}
  reserved.delete(key)
 }
 list();ui();say('Empty capture placeholders removed.')
})
on('clearArchive',async()=>{
 if(!root)return
 const count=Object.keys(entries).filter(k=>k===sourceKey(k)).length
 if(!confirm(`Clear this archive? This permanently deletes ${count} recording${count===1?'':'s'}, WAVs, transcripts and details from ${root.name}.`))return
 busy=true;ui()
 try{
  for(const name of await Array.fromAsync(root.keys())){
   await root.removeEntry(name,{recursive:true})
  }
  entries={};prior='';select()
  setting('activeTrack',null);rememberReview('')
  list();ui();say('Archive cleared.')
 }finally{busy=false;ui()}
})

// The album points into the original recordings: side + a frame inside the track (its middle, so small
// cut adjustments don't lose it). Audio is only cut on export.
let album={Title:'',Intro:'',Items:[]},albumTimer,albumAudio=new Audio(),albumUrl='',albumKey='',albumIndex=-1,exporting=false
const blankAlbum=()=>({Title:'',Intro:'',Items:[]})
async function readAlbum(){
 const file=await optionalFile(root,'album.json')
 try{return file?{...blankAlbum(),...JSON.parse(await file.text())}:blankAlbum()}
 catch{say('Unreadable album.json. It was left as it is.',true);return blankAlbum()}
}
function saveAlbum(){
 clearTimeout(albumTimer)
 const home=root
 albumTimer=setTimeout(async()=>{
  try{const w=await (await home.getFileHandle('album.json',{create:true})).createWritable();await w.write(JSON.stringify(album,null,2));await w.close()}
  catch(e){$('albumStatus').textContent='Album not saved. '+e.message}
 },300)
 renderAlbumButton()
}
function placeOf(item){
 const d=entries[item.Key]
 if(!d)return null
 const list=item.Key===editing?tracks:tracksOf(d),i=list.findLastIndex(t=>t.Start<=item.At)
 if(i<0)return null
 const {start:from,end:last}=visibleRange(d),end=list[i+1]?.Start??last
 return item.At<last?{d,t:list[i],i,start:list[i].Start,end,from}:null
}
const inAlbum=(k,i)=>album.Items.findIndex(x=>x.Key===k&&placeOf(x)?.i===i)
function toggleAlbum(k,i){
 const n=inAlbum(k,i)
 if(n<0)album.Items.push({Key:k,At:Math.round((tracks[i].Start+trackEnd(i))/2),Name:'',Context:''})
 else album.Items.splice(n,1)
 saveAlbum();renderTracks();renderAlbum()
}
function renderAlbumButton(){
 $('albumOpen').hidden=!root
 $('albumOpen').textContent='Album · '+album.Items.length+(album.Items.length===1?' track':' tracks')
}
// Earliest year, then month or season; undated last.
function when(date=''){
 const year=date.match(/\b(?:19|20)\d\d\b/)
 if(!year)return Infinity
 const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],lower=date.toLowerCase()
 const month=months.findIndex(m=>lower.includes(m)),season={spring:3,summer:6,fall:9,autumn:9,winter:12,christmas:12}
 const s=Object.keys(season).find(w=>lower.includes(w))
 return Number(year[0])*100+(month>=0?month+1:s?season[s]:0)
}
const itemDate=p=>p?p.t.Date||p.d.Date||'':''
function renderAlbum(){
 renderAlbumButton()
 const make=(tag,props)=>Object.assign(document.createElement(tag),props),ol=$('albumItems')
 if(document.activeElement!==$('albumTitle'))$('albumTitle').value=album.Title||''
 if(document.activeElement!==$('albumIntro'))$('albumIntro').value=album.Intro||''
 ol.replaceChildren()
 album.Items.forEach((x,n)=>{
  const p=placeOf(x),li=make('li',{className:'albumItem'})
  if(!p){
   li.append(make('span',{textContent:'This track is no longer there ('+x.Key+'). Remove it, or add it again from the tape.'}),
    make('button',{textContent:'Remove',onclick:()=>{album.Items.splice(n,1);saveAlbum();renderAlbum();renderTracks()}}))
   ol.append(li);return
  }
  const {d,t}=p,name=make('input',{className:'hand',value:x.Name||'',placeholder:t.Title||d.Title||'Name this track',maxLength:200})
  name.setAttribute('aria-label','Album name for track '+(n+1))
  name.oninput=()=>{x.Name=name.value;saveAlbum()}
  const context=make('textarea',{className:'hand',value:x.Context||'',placeholder:'context: who, where, why it matters',maxLength:2000})
  context.setAttribute('aria-label','Context for track '+(n+1))
  context.oninput=()=>{x.Context=context.value;saveAlbum()}
  const move=by=>{const to=n+by;if(to<0||to>=album.Items.length)return;[album.Items[n],album.Items[to]]=[album.Items[to],album.Items[n]];saveAlbum();renderAlbum()}
  const meta=[itemDate(p)||'no date',t.People||d.People,t.Quality,title(label(x.Key))+', '+timecode((p.start-p.from)/44100)+'–'+timecode((p.end-p.from)/44100)].filter(Boolean).join(' · ')
  const tools=make('nav',{})
  tools.append(make('button',{textContent:'↑',title:'Move up',disabled:!n,onclick:()=>move(-1)}),make('button',{textContent:'↓',title:'Move down',disabled:n===album.Items.length-1,onclick:()=>move(1)}),
   make('button',{textContent:'Play',onclick:()=>playAlbumItem(x).catch(e=>{$('albumStatus').textContent=e.message})}),
   make('button',{textContent:'Remove',onclick:()=>{album.Items.splice(n,1);saveAlbum();renderAlbum();renderTracks()}}))
  // Drag by the number to reorder; text boxes stay selectable.
  const handle=make('b',{textContent:n+1,title:'Drag to reorder',className:'grip'})
  handle.onpointerdown=()=>{li.draggable=true}
  li.ondragstart=e=>{e.dataTransfer.setData('text/plain',String(n));e.dataTransfer.effectAllowed='move';li.dataset.dragging='true'}
  li.ondragend=()=>{li.draggable=false;delete li.dataset.dragging}
  li.ondragover=e=>{e.preventDefault();li.dataset.over='true'}
  li.ondragleave=()=>{delete li.dataset.over}
  li.ondrop=e=>{
   e.preventDefault();delete li.dataset.over
   const from=Number(e.dataTransfer.getData('text/plain'))
   if(Number.isNaN(from)||from===n)return
   const [moved]=album.Items.splice(from,1);album.Items.splice(n,0,moved)
   saveAlbum();renderAlbum()
  }
  // Fix where this track starts and ends without leaving the album. Listen to each edge, nudge half a second.
  const edges=make('nav',{className:'edges'}),half=.5
  const edge=(label,which)=>{
   const listen=make('button',{textContent:'▶ '+label,title:'Listen to the '+label,onclick:()=>playEdge(x,which).catch(e=>{$('albumStatus').textContent=e.message})})
   edges.append(make('span',{textContent:label[0].toUpperCase()+label.slice(1)}),
    make('button',{textContent:'−½s',title:'Move the '+label+' earlier',onclick:()=>nudge(x,which,-half)}),listen,
    make('button',{textContent:'+½s',title:'Move the '+label+' later',onclick:()=>nudge(x,which,half)}))
  }
  edge('start','start');edge('end','end')
  li.append(handle,name,make('small',{textContent:meta}),context,edges,tools)
  ol.append(li)
 })
 $('albumCount').textContent=album.Items.length?'':'Add tracks with “Add to album” on any tape’s track list.'
 $('albumExport').disabled=$('albumWeb').disabled=exporting||!album.Items.some(placeOf)
}
async function playAlbumItem(x){
 const p=placeOf(x)
 if(!p)return
 albumIndex=album.Items.indexOf(x)
 albumAudio.pause()
 // Reuse the loaded side when stepping within one tape.
 if(albumKey!==x.Key){
  if(albumUrl)URL.revokeObjectURL(albumUrl)
  albumUrl=URL.createObjectURL(await audioPart(x.Key));albumKey=x.Key;albumAudio.src=albumUrl
  await new Promise(r=>albumAudio.addEventListener('loadedmetadata',r,{once:true}))
 }
 albumAudio.currentTime=(p.start-p.from)/44100
 // Play straight through the album, one track after another.
 albumAudio.ontimeupdate=()=>{
  if(albumAudio.currentTime<(p.end-p.from)/44100)return renderNow()
  albumAudio.pause();stepAlbum(1).catch(()=>{})
 }
 await albumAudio.play()
}
// A modal dialog makes the page behind it inert, so the bar moves inside while the album is open.
$('albumOpen').onclick=()=>{renderAlbum();$('album').append($('nowPlaying'));$('album').showModal()}
$('album').onclose=()=>document.body.append($('nowPlaying'))
$('albumTitle').oninput=()=>{album.Title=$('albumTitle').value;saveAlbum()}
$('albumIntro').oninput=()=>{album.Intro=$('albumIntro').value;saveAlbum()}
$('albumSort').onclick=()=>{
 const order=x=>[when(itemDate(placeOf(x))),x.Key,x.At]
 album.Items.sort((a,b)=>{const [x,y]=[order(a),order(b)];return x[0]-y[0]||x[1].localeCompare(y[1])||x[2]-y[2]})
 saveAlbum();renderAlbum()
}
const escape=text=>String(text).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c])
// The web page: plain HTML with one player per track, ready to upload as is. No scripts.
function albumPage(name,intro,rows){
 return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${escape(name)}</title>
<style>body{font:17px/1.5 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:32px 20px 64px;color:#1b0f3b;background:#fbf8ff}h1{font-size:34px;line-height:1.1;margin:0 0 12px}.intro{white-space:pre-wrap}
ol{list-style:none;padding:0;display:grid;gap:18px;margin-top:28px}li{background:#fff;border-left:6px solid #00c9b7;border-radius:6px;padding:14px 18px;box-shadow:0 1px 3px #0001}
h2{font-size:19px;margin:0}.meta{color:#5f5378;font-size:14px}.context{margin:6px 0 0;white-space:pre-wrap}audio{width:100%;margin-top:10px}.from{color:#5f5378;font-size:12px;margin-top:4px}</style>
<h1>${escape(name)}</h1>${intro?`<p class="intro">${escape(intro)}</p>`:''}
<ol>
${rows.map(r=>`<li><h2>${r.number}. ${escape(r.name)}</h2>${r.meta?`<div class="meta">${escape(r.meta)}</div>`:''}${r.context?`<p class="context">${escape(r.context)}</p>`:''}
<audio controls preload="none" src="${r.file}"></audio><div class="from">From ${escape(r.origin)}</div></li>`).join('\n')}
</ol>
`
}
// web: 128 kbps copies with short file names and an index.html, in a folder of their own.
async function exportAlbum(web){
 if(exporting)return
 exporting=true;renderAlbum()
 const status=text=>{$('albumStatus').textContent=text}
 try{
  if(browserMode())throw Error('Choose an archive folder first, so you can find the files.')
  await flushTracks()
  const items=album.Items.map(x=>({x,p:placeOf(x)})).filter(o=>o.p&&!o.p.t.Skip),count=items.length
  if(!count)throw Error('Add some tracks first.')
  const safe=text=>text.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').replace(/[. ]+$/,'').slice(0,100)||'Untitled'
  const name=(album.Title||'Family Tapes').trim(),folder=safe(name)+(web?' (web)':'')
  const dir=await (await root.getDirectoryHandle('Album',{create:true})).getDirectoryHandle(folder,{create:true})
  // Replace only what an earlier export made.
  for(const file of await Array.fromAsync(dir.keys()))if(/^\d\d+[ .].*mp3$|^\d\d+\.mp3$/.test(file)||file==='Liner notes.txt'||file==='index.html')await dir.removeEntry(file)
  const notes=[name,'='.repeat(name.length),'',...(album.Intro?.trim()?[album.Intro.trim(),'']:[])],rows=[],audio=new Map()
  for(const [n,{x,p}] of items.entries()){
   const {d,t}=p,trackName=(x.Name||t.Title||d.Title||'Untitled').trim(),date=t.Date||d.Date||'',people=t.People||d.People||''
   const origin=title(label(x.Key))+(d.Title?' (“'+d.Title+'”)':'')+', '+timecode((p.start-p.from)/44100)+'–'+timecode((p.end-p.from)/44100)
   if(!audio.has(x.Key)){audio.clear();audio.set(x.Key,await pcm(x.Key))}
   const part=audio.get(x.Key).slice((p.start-p.from)*4,(p.end-p.from)*4),number=String(n+1).padStart(2,'0')
   const tag=id3({title:trackName,album:name,artist:people||'Family Tapes',year:date.match(/\b(?:19|20)\d\d\b/)?.[0],track:(n+1)+'/'+count,comment:[date,x.Context,'From '+origin].filter(Boolean).join(' · ')})
   const fileName=web?number+'.mp3':number+' '+safe(trackName)+'.mp3'
   const file=await dir.getFileHandle(fileName,{create:true})
   await encodeMp3(new Blob([header(part.size,44100),part],{type:'audio/wav'}),file,done=>status('Track '+(n+1)+' of '+count+', '+done+'%'),tag,web?128:192)
   rows.push({number:n+1,name:trackName,meta:[date,people].filter(Boolean).join(' · '),context:x.Context?.trim(),origin,file:fileName})
   notes.push(number+'. '+trackName,...[[date,people,t.Quality].filter(Boolean).join(' · ')].filter(Boolean).map(l=>'    '+l),...(x.Context?.trim()?['    '+x.Context.trim().replace(/\n/g,'\n    ')]:[]),'    From '+origin+', '+sourceKey(x.Key)+'.wav','')
  }
  const write=async(fileName,text)=>{const w=await (await dir.getFileHandle(fileName,{create:true})).createWritable();await w.write(text);await w.close()}
  await write('Liner notes.txt',notes.join('\n'))
  if(web)await write('index.html',albumPage(name,album.Intro?.trim(),rows))
  status('Exported '+count+(count===1?' track':' tracks')+' to '+root.name+' / Album / '+folder+'.')
 }catch(e){status('Export not finished. '+e.message)}
 finally{exporting=false;renderAlbum()}
}
$('albumExport').onclick=()=>exportAlbum(false)
$('albumWeb').onclick=()=>exportAlbum(true)

// One bar for whatever is playing: the tape being cut, or the album.
let nowSource=''
const activeAudio=()=>nowSource==='album'?albumAudio:$('player')
for(const [source,audio] of [['tape',$('player')],['album',albumAudio]]){
 audio.addEventListener('play',()=>{nowSource=source;(source==='album'?$('player'):albumAudio).pause();renderNow()})
 for(const event of ['pause','timeupdate','seeked'])audio.addEventListener(event,renderNow)
}
// Where we are: which track, its index and its start/end in seconds of the audio element.
function nowTrack(){
 if(nowSource==='album'){
  const x=album.Items[albumIndex],p=x&&placeOf(x)
  if(!p||albumKey!==x.Key)return null
  return {name:x.Name||p.t.Title||p.d.Title||'Untitled',where:'Album · '+(albumIndex+1)+' of '+album.Items.length,from:(p.start-p.from)/44100,to:(p.end-p.from)/44100}
 }
 if(nowSource!=='tape'||!editing||!tracks.length)return null
 const now=$('player').currentTime,i=Math.max(0,tracks.findLastIndex(t=>offset(t.Start)<=now+.001))
 return {name:tracks[i].Title||'Track '+(i+1),where:title(label(editing))+' · track '+(i+1)+' of '+tracks.length,from:offset(tracks[i].Start),to:offset(trackEnd(i)),i}
}
function renderNow(){
 const t=nowTrack(),audio=activeAudio()
 $('nowPlaying').hidden=!t
 if(!t)return
 $('npTitle').textContent=t.name;$('npWhere').textContent=t.where
 $('npToggle').textContent=audio.paused?'Play':'Pause'
 $('npTime').textContent=timecode(Math.max(0,audio.currentTime-t.from))+' / '+timecode(t.to-t.from)
 $('npPrev').disabled=nowSource==='album'?albumIndex<=0&&audio.currentTime-t.from<3:t.i===0&&audio.currentTime-t.from<3
 $('npNext').disabled=nowSource==='album'?albumIndex>=album.Items.length-1:!tracks.slice(t.i+1).some(x=>!x.Skip)
}
async function stepAlbum(by){
 for(let n=albumIndex+by;n>=0&&n<album.Items.length;n+=by)if(placeOf(album.Items[n])&&!placeOf(album.Items[n]).t.Skip)return playAlbumItem(album.Items[n])
 renderNow()
}
function stepTape(by){
 const t=nowTrack()
 let j=t.i
 if(by<0&&$('player').currentTime-t.from>3)j=t.i
 else for(j=t.i+by;j>=0&&j<tracks.length&&tracks[j].Skip;j+=by);
 if(j<0||j>=tracks.length)return
 playUntil=null;pickTrack(j);$('player').currentTime=offset(tracks[j].Start);$('player').play().catch(()=>{})
}
function step(by){
 const t=nowTrack()
 if(!t)return
 if(nowSource==='tape')return stepTape(by)
 if(by<0&&albumAudio.currentTime-t.from>3){albumAudio.currentTime=t.from;return albumAudio.play().catch(()=>{})}
 stepAlbum(by).catch(e=>{$('albumStatus').textContent=e.message})
}
$('npToggle').onclick=()=>{
 if(nowSource==='tape')return $('play').onclick()
 albumAudio.paused?albumAudio.play().catch(()=>{}):albumAudio.pause()
}
$('npPrev').onclick=()=>step(-1)
$('npNext').onclick=()=>step(1)

// Moving an edge moves the cut it sits on, so the neighbouring track changes too, as on the tape itself.
// At the very start or end of a side there is no neighbour: a skipped part is added or shrunk instead.
async function nudge(x,which,seconds){
 const p=placeOf(x)
 if(!p)return
 const list=(x.Key===editing?tracks:tracksOf(p.d)).map(t=>({...t})),i=p.i,by=Math.round(seconds*44100),gap=44100
 let at
 if(which==='start'){
  if(i===0){if(by<=0)return;list.splice(0,0,{Start:list[0].Start,Title:'',Skip:true});at=1}else at=i
 }else{
  if(i===list.length-1){if(by>=0)return;list.push({Start:p.end,Title:'',Skip:true})}
  at=i+1
 }
 const prev=list[at-1].Start,next=list[at+1]?.Start??p.end
 list[at].Start=Math.max(prev+gap,Math.min(next-gap,list[at].Start+by))
 // Keep the album pointing inside this track.
 const mine=which==='start'?at:at-1,end=list[mine+1]?.Start??p.end
 x.At=Math.round((list[mine].Start+end)/2)
 if(x.Key===editing)changeTracks(list,picked)
 else await patch(x.Key,{Tracks:list})
 saveAlbum();renderAlbum()
 playEdge(x,which).catch(()=>{})
}
// Play 4 seconds into the start, or the last 4 seconds up to the end.
async function playEdge(x,which){
 await playAlbumItem(x)
 const p=placeOf(x),from=(p.start-p.from)/44100,to=(p.end-p.from)/44100
 albumAudio.currentTime=which==='start'?from:Math.max(from,to-4)
 const stopAt=which==='start'?Math.min(to,from+4):to
 albumAudio.ontimeupdate=()=>{if(albumAudio.currentTime>=stopAt)albumAudio.pause();renderNow()}
}
