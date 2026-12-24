// End-to-end check with a simulated cassette player. Needs Playwright:
//   NODE_PATH=/path/to/node_modules node family-tapes/test.cjs [screenshot-dir]
const assert=require('assert'),http=require('http'),fs=require('fs'),path=require('path')
const {chromium}=require('playwright')
const shots=process.argv[2]
const types={'.svg':'image/svg+xml','.html':'text/html','.js':'text/javascript','.css':'text/css'}
const server=http.createServer((q,r)=>{
 const file=path.join(__dirname,q.url==='/'?'index.html':q.url.split('?')[0])
 if(!fs.existsSync(file)){r.writeHead(404);return r.end()}
 r.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});r.end(fs.readFileSync(file))
})
;(async()=>{
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 const url='http://127.0.0.1:'+server.address().port+'/'
 const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']})
 const scenario=async(name,run)=>{
 if(process.env.ONLY&&process.env.ONLY!==name)return
 const context=await browser.newContext({viewport:{width:1280,height:1000}})
 const alerts=[],errors=[]
 await context.route(/^https:/,route=>{
  const target=route.request().url()
  if(target.includes('ntfy')){alerts.push(route.request().postData());return route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},body:'{}'})}
  if(target.includes('transformers'))return route.fulfill({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},
   body:'export const env={backends:{onnx:{wasm:{}}}};export const pipeline=async()=>async()=>({chunks:[{timestamp:[0],text:"happy birthday"}]})'})
  return route.abort()
 })
 await context.addInitScript(()=>{
  let gain
  window.tape=level=>{gain.gain.value=level}
  const device={kind:'audioinput',deviceId:'usb1',label:'USB PnP Audio Device'}
  navigator.mediaDevices.enumerateDevices=async()=>window.unplugged?[]:[device]
  navigator.mediaDevices.getUserMedia=async()=>{
   const ctx=new AudioContext({sampleRate:44100}),osc=ctx.createOscillator(),out=ctx.createMediaStreamDestination()
   gain=ctx.createGain();gain.gain.value=window.startLevel||0
   const stereo=ctx.createChannelMerger(2)
   osc.connect(gain);gain.connect(stereo,0,0);gain.connect(stereo,0,1);stereo.connect(out);osc.start()
   const track=out.stream.getAudioTracks()[0]
   Object.defineProperty(track,'label',{value:device.label})
   window.unplug=()=>{window.unplugged=true;track.onended?.()}
   return out.stream
  }
  navigator.permissions.query=async()=>({state:'granted'})
  if(!sessionStorage.seeded){sessionStorage.seeded=1;localStorage.setItem('tapes.alertUrl','https://ntfy.example/tapes')}
  // A private browser folder stands in for the Mac folder picker.
  window.showDirectoryPicker=async()=>(await navigator.storage.getDirectory()).getDirectoryHandle('Picked',{create:true})
 })
 const page=await context.newPage()
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 const state=want=>page.waitForSelector('#deck[data-state='+want+']',{state:'attached',timeout:15000})
 const shot=name=>shots&&page.screenshot({path:path.join(shots,name+'.png'),fullPage:true})
 const tape=level=>page.evaluate(l=>window.tape(l),level)
 const readJson=k=>page.evaluate(async k=>{
  const dir=await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Family Tapes')).getDirectoryHandle(k.slice(0,-2))
  return {data:JSON.parse(await (await (await dir.getFileHandle(k+'.json')).getFile()).text()),size:(await (await dir.getFileHandle(k+'.wav')).getFile()).size}
 },k)
 // The app may be replacing the file at that moment.
 const json=k=>readJson(k).catch(()=>page.waitForTimeout(300).then(()=>readJson(k)))
 const is=async(k,want)=>{const {data}=await json(k);for(const f in want)assert.strictEqual(data[f],want[f],k+' '+f)}

 await page.goto(url);await page.waitForSelector('#useChrome:enabled')
 await page.waitForSelector('#usbStep',{state:'hidden'});if(name==='label')await shot('1-setup')
 await page.click('#useChrome');await state('armed')
 await run({page,state,shot,tape,json,is,alerts})
 assert.deepStrictEqual(errors,[],name);await context.close();console.log('ok',name)
 }
 await Promise.all([
 scenario('label',async({page,state,shot,tape,json,is,alerts})=>{

 // Typing before and during a recording keeps spaces, caret and text.
 await page.click('#helpOpen');assert(await page.isVisible('#help'));await shot('0-help');await page.keyboard.press('Escape');assert(await page.isHidden('#help'))
 const red=()=>page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor==='rgb(196, 18, 79)')
 assert(!await red())
 await page.click('#quickTitle');await page.keyboard.type('Dad and ')
 await shot('2-armed')
 await tape(.3);await state('recording')
 await page.keyboard.type('Aunt May ',{delay:40});await page.keyboard.type('1987',{delay:40})
 assert.strictEqual(await page.inputValue('#quickTitle'),'Dad and Aunt May 1987')
 await page.fill('#quickNotes','Christmas, red case')
 await page.waitForTimeout(1500);assert(await red(),'page is red while recording');await shot('3-recording')

 // Manual stop: no alert, and the still-playing tape cannot restart it.
 await page.click('#stop');await state('hold');await page.waitForTimeout(2000)
 assert.strictEqual(await page.getAttribute('#deck','data-state'),'hold');assert(!await red())
 assert.deepStrictEqual(alerts,[]);assert(await page.isHidden('#chimeNote'))
 await is('T0001-A',{Title:'Dad and Aunt May 1987',Notes:'Christmas, red case',Tape:1,Side:'A'})
 assert((await json('T0001-A')).size>44100*4*2)
 // The label still edits the side that was just saved.
 await page.click('#quickTitle');await page.keyboard.press('End');await page.keyboard.type(' party')
 await page.waitForTimeout(900);await is('T0001-A',{Title:'Dad and Aunt May 1987 party'});await shot('4-saved')

 // Flip while the old tape still runs: wait for quiet, ignore a stop thump, then record.
 await page.click('#flip');await state('settling');await page.waitForTimeout(1000);await state('settling')
 assert.strictEqual(await page.inputValue('#quickTitle'),'')
 await tape(0);await state('armed')
 await tape(.4);await page.waitForTimeout(250);await tape(0);await page.waitForTimeout(800);await state('armed')
 await page.keyboard.type('Side two songs')
 await tape(.3);await state('recording')
 // Review the first side while recording, and leave without pressing Save.
 await page.click('.trackRow[data-key="T0001-A"]');await page.waitForSelector('#editor:not([hidden])')
 await page.evaluate(()=>{document.querySelector('#labelDetails').open=true})
 await page.fill('#People','Dad, May');await page.waitForTimeout(800);assert(await red());await shot('5-review-while-recording')
 assert.match(await page.textContent('#nowText'),/Recording 1B/);assert(await page.isVisible('#nowStop'))
 await page.click('#next');await page.waitForSelector('#editor',{state:'hidden'})
 await is('T0001-A',{People:'Dad, May',Title:'Dad and Aunt May 1987 party'});await state('recording')
 await page.click('#stop');await state('hold')
 await is('T0002-A',{Title:'Side two songs',Tape:1,Side:'B'})
 await page.waitForTimeout(2500)
 const second=(await json('T0002-A')).data
 assert.strictEqual(second.Transcript,'[00:00] happy birthday');assert(second.MP3Range,'MP3 marked ready')

 }),
 scenario('next side',async({page,state,shot,tape,is,alerts})=>{
 await tape(.3);await state('recording');await page.click('#stop');await state('hold')
 // Playing the next tape without picking a side warns, then picking records at once with lead-in.
 await tape(0);await page.waitForTimeout(3600);await tape(.3);await state('stray');await shot('6-stray')
 await page.click('#fresh');await state('recording')
 await shot('7-recording-second');await page.click('#same') // Correct the side mid-recording.
 // A side that ends by itself does alert, then pauses.
 await page.evaluate(()=>{for(const [id,v] of [['gap','1'],['minSideDuration','0']]){const e=document.getElementById(id);e.add(new Option(v,v));e.value=v}})
 await tape(0);await state('hold')
 assert.strictEqual(alerts.length,1);assert.match(alerts[0],/Tape 1 · Side A · Part 2 saved/)
 assert(await page.isVisible('#chimeNote'));await page.keyboard.press('Shift');assert(await page.isHidden('#chimeNote'))
 await is('T0002-A',{Tape:1,Side:'A'})

 }),
 scenario('usb drop',async({page,state,shot,tape,is})=>{
 await tape(.3);await state('recording');await page.click('#stop');await state('hold')
 // USB drops with the motor, so it must not need quiet again when it comes back with sound.
 await page.click('#fresh');await state('settling')
 await page.evaluate(()=>window.unplug());await state('armed')
 await page.evaluate(()=>{window.unplugged=false;window.startLevel=.3;navigator.mediaDevices.dispatchEvent(new Event('devicechange'))})
 await state('recording')
 await page.click('#stop');await state('hold');await is('T0002-A',{Tape:2,Side:'A'})
 await page.waitForTimeout(800);await page.reload();await page.evaluate(()=>0);await state('hold')
 assert.strictEqual(await page.locator('.trackRow').count(),2)
 await page.setViewportSize({width:420,height:900});await shot('8-narrow')
 }),
 scenario('cutting',async({page,state,shot,tape})=>{
 // No alert address and transcription off: nothing leaves the page and no model loads.
 await page.evaluate(()=>{document.querySelector('#settings').open=true})
 await page.selectOption('#speechModel','off');await shot('9-settings')
 await page.evaluate(()=>{document.querySelector('#settings').open=false})
 await page.click('#archiveChip');await page.waitForSelector('#archiveChip[data-ok=true]')
 await page.fill('#quickTitle','Christmas 1987')
 await tape(.3);await state('recording');assert(await page.isHidden('#liveTranscript'))
 await page.waitForTimeout(3000);await tape(0);await page.waitForTimeout(2800);await tape(.3);await page.waitForTimeout(3000)
 await page.click('#stop');await state('hold')
 assert.strictEqual(await page.textContent('.rowStatus'),'To cut')
 await page.click('.trackRow');await page.click('#findGaps:enabled')
 const rows=page.locator('.cutRow')
 const count=async n=>{await rows.nth(n-1).waitFor();assert.strictEqual(await rows.count(),n)}
 await count(2)
 await rows.nth(0).locator('input').first().fill('Opening / presents');await rows.nth(0).locator('input').nth(1).fill('Dec 1987')
 await rows.nth(1).locator('input').first().click();await page.keyboard.type('Mom at the piano')
 // Cut by hand, undo it, then drag the marker and nudge it with the keyboard.
 await page.locator('#waveform').click({position:{x:180,y:60}});await page.click('#cutHere');await count(3)
 await page.click('#undoCut');await page.waitForTimeout(100);assert.strictEqual(await rows.count(),2)
 const time=()=>rows.nth(0).locator('time').textContent(),left=()=>page.locator('.cut').evaluate(e=>parseFloat(e.style.left))
 const before=await left(),box=await page.locator('.cut').boundingBox()
 await page.mouse.move(box.x+9,box.y+20);await page.mouse.down();await page.mouse.move(box.x+49,box.y+20,{steps:4});await page.mouse.up()
 const dragged=await left();assert(dragged>before+2,'drag moves the cut')
 await page.locator('.cut').focus();await page.keyboard.press('ArrowLeft');assert(await left()<dragged);assert(await time())
 // Play buttons follow the sound, even when playback starts from the main button and crosses a cut.
 const buttons=async()=>(await rows.locator('.play').allTextContents()).join()
 const cutAt=await page.evaluate(()=>offset(tracks[1].Start))
 const seek=s=>page.evaluate(s=>{document.querySelector('#player').currentTime=s},s)
 await seek(cutAt-.7);await page.click('#play');await page.waitForTimeout(250);assert.strictEqual(await buttons(),'Pause,Play')
 await page.waitForTimeout(1000);assert.strictEqual(await buttons(),'Play,Pause')
 await rows.nth(0).locator('.play').click();await page.waitForTimeout(250);assert.strictEqual(await buttons(),'Pause,Play')
 await rows.nth(0).locator('.play').click();await page.waitForTimeout(150);assert.strictEqual(await buttons(),'Play,Play')
 // Suggested stops show up first and only cut when asked.
 await page.evaluate(()=>{window.keptStops=stops;stops=[{at:1.5,end:2},{at:3,end:3.5}];renderTracks()})
 assert.strictEqual(await page.locator('#stopMarks button').count(),2);assert.strictEqual(await rows.count(),2)
 // A quiet part is offered separately and never swept up by the cut-all button.
 await page.evaluate(()=>{quiet=[{at:0,end:40}];renderTracks()});assert.strictEqual(await page.getByText(/very quiet/).count(),1)
 await page.evaluate(()=>{quiet=[];renderTracks()})
 await page.click('#boost');assert.strictEqual(await page.getAttribute('#boost','aria-pressed'),'true');await page.click('#play');await page.waitForTimeout(300);assert(await page.evaluate(()=>document.querySelector('#player').currentTime>0));await page.click('#play');await page.click('#boost')
 await page.evaluate(()=>{const b=document.querySelector('#cutStops');if(b.textContent!=='Cut at all 2 stops')throw Error(b.textContent)})
 await page.getByLabel('Cut at 00:01').click();await count(3);assert.strictEqual(await page.locator('#stopMarks button').count(),1)
 await page.click('#undoCut');await page.evaluate(()=>{stops=keptStops;renderTracks()});assert.strictEqual(await rows.count(),2)
 {const b=await page.locator('#waveform').boundingBox();await page.mouse.move(b.x+b.width*.5,b.y+60)
  assert.match(await page.textContent('#hoverAt'),/^00:0[45]$/,'hover shows the time under the mouse')}
 await shot('6-cutting')
 const sizeBefore=await page.evaluate(async()=>(await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Picked')).getDirectoryHandle('T0001')).getFileHandle('T0001-A.wav')).getFile()).size)
 const make=async()=>{
  await page.click('#makeTracks');await page.waitForSelector('#makeTracks:has-text("up to date")',{timeout:20000})
  return page.evaluate(async()=>{
   const tape=await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Picked')).getDirectoryHandle('T0001'),dir=await tape.getDirectoryHandle('T0001-A tracks'),out=[]
   for await(const [name,h] of dir.entries())out.push([name,[...new Uint8Array(await (await h.getFile()).arrayBuffer())]])
   return {files:out.sort(),wav:(await (await tape.getFileHandle('T0001-A.wav')).getFile()).size}
  })
 }
 let made=await make()
 assert.deepStrictEqual(made.files.map(f=>f[0]),['01 Opening - presents.mp3','02 Mom at the piano.mp3'])
 assert.strictEqual(made.wav,sizeBefore,'original untouched')
 if(shots)for(const [name,bytes] of made.files)fs.writeFileSync(path.join(shots,name),Buffer.from(bytes))
 assert.strictEqual(await page.textContent('.rowStatus'),'2 tracks')
 // Skipping a part and remaking replaces the old files.
 await rows.nth(1).locator('time').click();await rows.nth(1).getByText('Skip this part').click();await page.waitForTimeout(600)
 assert.strictEqual(await page.textContent('.rowStatus'),'To cut')
 made=await make();assert.deepStrictEqual(made.files.map(f=>f[0]),['01 Opening - presents.mp3'])
 await page.reload();await page.waitForSelector('#editor:not([hidden])');assert.strictEqual(await rows.count(),2)
 assert.strictEqual(await rows.nth(0).locator('input').first().inputValue(),'Opening / presents')
 assert.strictEqual(await page.inputValue('#speechModel'),'off','model choice is remembered')
 // The playing bar names the track and skips over skipped parts.
 await rows.nth(0).locator('.play').click();await page.waitForSelector('#nowPlaying:not([hidden])')
 assert.strictEqual(await page.textContent('#npTitle'),'Opening / presents');assert.match(await page.textContent('#npWhere'),/Tape 1 · Side A · track 1 of 2/)
 assert(await page.isDisabled('#npNext'),'only skipped tracks follow');await page.click('#npToggle');await page.waitForSelector('#npToggle:has-text("Play")')
 // The album points into the original; only export cuts audio.
 await rows.nth(0).locator('time').click();await rows.nth(0).getByText('Add to album').click()
 assert.strictEqual(await rows.nth(0).getAttribute('data-album'),'true');assert.strictEqual(await page.textContent('#albumOpen'),'Album · 1 track')
 await page.click('#albumOpen');await page.fill('#albumTitle','Christmas');await page.locator('.albumItem textarea').fill('Opening presents at home')
 assert.match(await page.textContent('.albumItem small'),/Dec 1987.*Tape 1 · Side A, 00:00/)
 assert.strictEqual(await page.getAttribute('.albumItem .grip','title'),'Drag to reorder')
 // Edges can be fixed from the album: moving the end later is refused on the last part, earlier adds a skipped tail.
 {const end=()=>page.evaluate(()=>{const p=placeOf(album.Items[0]);return (p.end-p.from)/44100})
  const before=await end();await page.click('.albumItem .edges button[title="Move the end earlier"]');await page.waitForTimeout(300)
  assert(Math.abs(await end()-(before-1))<.6,'end moved earlier');assert.strictEqual(await page.evaluate(()=>tracks.at(-1).Skip),true)
  await page.click('#album #npToggle').catch(()=>{})}
 await page.evaluate(()=>{album.Items.push({...album.Items[0],Name:'Second'});renderAlbum()})
 await page.locator('.albumItem .grip').nth(1).dragTo(page.locator('.albumItem').nth(0))
 assert.deepStrictEqual(await page.evaluate(()=>album.Items.map(x=>x.Name)),['Second',''],'drag reorders')
 await page.evaluate(()=>{album.Items.splice(0,1);renderAlbum()})
 await page.locator('.albumItem').getByText('Play').click();await page.waitForSelector('#album #nowPlaying:has-text("Album · 1 of 1")')
 await page.click('#album #npToggle');await page.waitForSelector('#album #npToggle:has-text("Play")')
 await page.waitForTimeout(500);await shot('14-album')
 await page.click('#albumExport');await page.waitForSelector('#albumStatus:has-text("Exported 1 track")',{timeout:20000})
 const album=await page.evaluate(async()=>{
  const dir=await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Picked')).getDirectoryHandle('Album')).getDirectoryHandle('Christmas'),out={}
  for await(const [name,h] of dir.entries())out[name]=name.endsWith('.txt')?await (await h.getFile()).text():(await h.getFile()).size
  return out
 })
 assert.deepStrictEqual(Object.keys(album).sort(),['01 Opening - presents.mp3','Liner notes.txt']);assert(album['01 Opening - presents.mp3']>1000)
 assert.match(album['Liner notes.txt'],/01\. Opening \/ presents[\s\S]*Opening presents at home[\s\S]*From Tape 1 · Side A/)
 await page.click('#albumWeb');await page.waitForSelector('#albumStatus:has-text("Christmas (web)")',{timeout:20000})
 const web=await page.evaluate(async()=>{
  const dir=await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('Picked')).getDirectoryHandle('Album')).getDirectoryHandle('Christmas (web)'),out={}
  for await(const [name,h] of dir.entries())out[name]=name.endsWith('.mp3')?(await h.getFile()).size:await (await h.getFile()).text()
  return out
 })
 assert.deepStrictEqual(Object.keys(web).sort(),['01.mp3','Liner notes.txt','index.html'])
 assert(web['01.mp3']<album['01 Opening - presents.mp3'],'web copy is smaller')
 assert.match(web['index.html'],/Opening presents at home[\s\S]*<audio controls preload="none" src="01.mp3">/)
 await page.keyboard.press('Escape');await page.reload();await page.waitForSelector('#albumOpen:has-text("Album · 1 track")')
 }),
 scenario('redo',async({page,state,shot,tape,json})=>{
 await page.evaluate(()=>{document.querySelector('#settings').open=true})
 const make=async n=>{await tape(.3);await state('recording');await page.waitForTimeout(1500);await page.click('#stop');await state('hold');if(n<2){await tape(0);await page.click('#choices button:nth-child(1)');await state('armed')}}
 await page.selectOption('#speechModel','tiny');await make(1);await make(2)
 assert(await page.isHidden('#redo'))
 await page.selectOption('#speechModel','large')
 assert.strictEqual(await page.textContent('#redo'),'Improve 2 older transcripts')
 // Without a suitable GPU the worker falls back to Tiny, which must not replace anything.
 await page.click('#redo');await page.waitForSelector('#redoStatus:has-text("Nothing was replaced")')
 const before=(await json('T0001-A')).data;assert(!before.PreviousTranscript)
 const real=fs.readFileSync(path.join(__dirname,'speech.js'),'utf8')
 await page.route('**/speech.js',r=>r.fulfill({contentType:'text/javascript',body:"Object.defineProperty(navigator,'gpu',{value:{requestAdapter:async()=>({features:new Set(['shader-f16'])})}});\n"+real.replace('const lines=[]',"const lines=['[00:00] better words']")}))
 await page.click('#redo');await page.waitForSelector('#redoStatus:has-text("2 transcripts improved")')
 const after=(await json('T0001-A')).data
 assert.match(after.Transcript,/better words/);assert.strictEqual(after.TranscriptModel,'large');assert.strictEqual(after.PreviousTranscript,before.Transcript);assert(before.Transcript)
 assert(await page.isHidden('#redo'));await shot('10-redo')
 await page.evaluate(()=>patch('T0001-A',{Title:'Nicky + Adam, January 1985, then the birthday party in 1986'}))
 assert(await page.locator('.rowName').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.offsetHeight>50),'long titles wrap');await shot('13-long-title')
 // Long text in every transcript and notes box must stay readable.
 const long=Array.from({length:24},(_,i)=>'[00:0'+(i>11?1:0)+'] '+(i%3?'And then she brought the pumpkin pie.':'We drove all the way from Cleveland that morning, with the dog in the back seat and the presents on our laps, and it snowed the entire time.')).join('\n')
 await page.evaluate(async text=>{await patch('T0001-A',{Transcript:text});liveTranscript.hidden=false;liveLines.textContent=text.split('\n').slice(-4).join('\n');settings.open=false},long)
 const height=s=>page.locator(s).evaluate(e=>e.offsetHeight)
 const one=await height('#quickNotes');await page.fill('#quickNotes','first line\nsecond line\nthird line');assert(await height('#quickNotes')>one*2,'notes grow');await shot('11-live-long')
 await page.click('.trackRow');await page.waitForSelector('.words button');assert(await page.evaluate(()=>document.querySelector('#next').getBoundingClientRect().top<document.querySelector('#editTitle').getBoundingClientRect().bottom),'Done stays beside a long title');await page.evaluate(()=>{document.querySelector('#labelDetails').open=true})
 const overlaps=await page.locator('.words').evaluate(e=>[...e.children].map(b=>{const r=b.getBoundingClientRect(),text=b.lastChild.getBoundingClientRect(),next=b.nextSibling?.getBoundingClientRect();return Math.max(text.bottom-r.bottom,next?r.bottom-next.top:0)}).filter(px=>px>1))
 assert.deepStrictEqual(overlaps,[],'transcript lines do not overlap')
 const notes=page.locator('.cutMore textarea').first();await notes.fill('first line\nsecond line');await shot('12-words-long')
 }),
 scenario('rules',async({page})=>{
 const levels=await page.evaluate(async()=>{
  const render=async amp=>{const ctx=new OfflineAudioContext(1,88200,44100),osc=ctx.createOscillator(),g=ctx.createGain(),[i,o]=boostChain(ctx);g.gain.value=amp;osc.connect(g).connect(i);o.connect(ctx.destination);osc.start()
   return Math.max(...(await ctx.startRendering()).getChannelData(0).slice(0,88200).map(Math.abs))}
  return {quiet:await render(.0006),loud:await render(1)}
 })
 const loud=await page.evaluate(()=>[7,20].map(n=>{
  take={test:true,bytes:0,rate:44100,queue:Promise.resolve(),writer:{write(){}},limit:Infinity,info:{}}
  for(let i=0;i<n;i++){take.bytes=0;take.loudAt=-1-i;writeChunk(new Int16Array(8192).fill(32767));writeChunk(new Int16Array(8192).fill(32767))}
  const hit=take.loudSeconds>=LOUD_SECONDS,count=take.loudSeconds;take=null;return [count,hit]}))
 assert.deepStrictEqual(loud,[[7,false],[20,true]],'button pops are not a loud tape')
 assert(levels.quiet>.02&&levels.loud<1,'boost lifts quiet sound without clipping: '+JSON.stringify(levels))
 const result=await page.evaluate(()=>{
  const level=(seconds,v)=>Array(seconds*20).fill(v)
  // Room noise at -42 dB, a clunk, bare tape at -67 dB, then the room again. Speech pauses and fades must not count.
  const room=[...level(30,.05),...level(3,.008),...level(30,.05),...level(4,.008)],clunk=[.1,.06],tape=level(3,.00045)
  const fade=Array.from({length:20},(_,i)=>.05*10**(-i/10)),blank=level(60,.0005)
  const hush=level(40,.0005),blip=[.05,.05],whir=level(6,.05),quiet=findQuiet([...room,...hush,...blip,...hush,...whir,...hush,...room],.05)
  const tidy=list=>list.map(t=>[t.Start/44100,t.Title,!!t.Skip]),at=s=>s*44100
  return {blank:blankTape(quiet,()=>0),mumble:blankTape(quiet,()=>40),words:['[BLANK_AUDIO]','(wind blowing)','Thank you.','[inaudible]','Merry Christmas'].map(realWords),
   skip:tidy(skipRange([{Start:0,Title:'a'},{Start:at(50),Title:''},{Start:at(60),Title:''}],at(40),at(90),at(120))),
   lead:tidy(skipRange([{Start:0,Title:'a'}],0,at(30),at(120))),tail:tidy(skipRange([{Start:0,Title:'a'},{Start:at(80),Title:''}],at(40),at(120),at(120))),stops:findStops([...room,...clunk,...tape,...room,...fade,...level(1,.0005),...room,...clunk,...blank],.05),noStops:findStops([...room,...room],.05),music:suggestCuts([...level(60,.2),...level(3,.002),...level(60,.2),...level(40,.001)],.05),flat:suggestCuts(level(60,.2),.05),
   models:[{halfPrecision:true,vendor:'apple',memory:16},{halfPrecision:true,vendor:'intel',memory:16},{halfPrecision:true,vendor:'apple',memory:4},{halfPrecision:false,vendor:'',memory:32}].map(recommendModel)}
 })
 assert.deepStrictEqual(result.music.map(c=>[Math.round(c.at),!!c.Skip]),[[63,false],[124,false]])
 assert.deepStrictEqual(result.blank.map(b=>[Math.round(b.at),Math.round(b.end)]),[[67,193]]);assert.deepStrictEqual(result.mumble,[]);assert.deepStrictEqual(result.words,[0,0,0,2,2])
 assert.deepStrictEqual(result.skip,[[0,'a',false],[40,'',true],[90,'',false]]);assert.deepStrictEqual(result.lead,[[0,'',true],[30,'a',false]]);assert.deepStrictEqual(result.tail,[[0,'a',false],[40,'',true]])
 assert.deepStrictEqual(result.stops.map(s=>[Math.round(s.at),Math.round(s.end)]),[[67,70],[206,266]]);assert.deepStrictEqual(result.noStops,[])
 assert.deepStrictEqual(result.flat,[]);assert.deepStrictEqual(result.models,['large','small','small','tiny'])
 })])
 console.log('All checks passed');await browser.close();server.close()
})().catch(e=>{console.error(e);process.exit(1)})
