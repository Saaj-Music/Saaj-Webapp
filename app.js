import {buildGuide} from './beat-guide.js'
import {decodeRecording} from './media-file.js'
import {context,Player,upper,unlock} from './player.js'
import {sound,prewarm,mountKeys,mountKeyboard,noteName,swarName,instruments} from './keys.js'
import {mountTuner} from './tuner.js'
import {mountTabla,taals,prepareTabla} from './tabla.js'
import {analyze,separate} from './analysis.js'
import {studioVersion,localStudio} from './studio-engine.js'
import {readLesson,reuseScore,engineDescription,scoreVersion} from './lesson.js'
import * as db from './library.js'
import {capture} from './capture.js'

const $=selector=>document.querySelector(selector)
const all=selector=>[...document.querySelectorAll(selector)]
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
const icon=(name,n=19)=>`<svg aria-hidden="true" class="ico" width="${n}" height="${n}"><use href="assets/icons.svg#${name}"/></svg>`
const btn=(name,ico,title,extra='')=>`<button class="icon-btn ${extra}" data-act="${name}" title="${esc(title)}" aria-label="${esc(title)}">${icon(ico)}</button>`
const options=(a,value)=>a.map((x,i)=>`<option value="${i}" ${i===value?'selected':''}>${esc(x)}</option>`).join('')
const pc=m=>noteName(m).replace(/-?\d+$/,'')
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const stamp=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const p=new Player()
const main=$('#main'),modal=$('#modal'),dock=$('#dock')
let current,room,cleanup,keyboard,tracks=[],saved=true,detail='Playable',source=-1,edits={},controller,progress='',splitting='',sourceScores=new Map(),generation=0
let manual={},original,shown,activity,peaks=[],zoom=false,full=false,filter='',fav=false,taskID=0,nextTabla
let notice, approved=localStudio, choicePending, opening=false,playWhenReady=false
function engineOptions(voice='analyze'){
  const token=generation
  return {voice,approved,warn:message=>{if(token===generation)toast(message)}}
}
// A fresh decision for each track when the analysis computer isn't this one.
// Merely reopening a saved recording must never send it to another device.
async function chooseEngine(signal){
  if(!studioVersion || approved!=null)return
  if(!choicePending){
    choicePending=new Promise(resolve=>{
      if(signal.aborted||modal.open){resolve(false);return}
      dialog('Where to analyse?',`<p>Use the iPhone music engine on ${esc(location.host)} for this recording? It receives the decoded recording and any part you analyse together, then removes temporary audio after each request.</p>
        <p class="hint">Choose this device to keep the sound in your browser and use Basic Pitch with local separation.</p>
        <button class="btn primary" id="nativeConsent">Use iPhone engine</button>
        <button class="btn" id="stayLocal">Use this device</button>`)
      let yes=false
      const stop=()=>modal.close()
      signal.addEventListener('abort',stop,{once:true})
      modal.addEventListener('close',()=>{signal.removeEventListener('abort',stop);resolve(yes)},{once:true})
      $('#nativeConsent').onclick=()=>{yes=true;modal.close()}
      $('#stayLocal').onclick=stop
    })
  }
  const decision=await choicePending
  if(signal.aborted)throw signal.reason
  approved=decision
}
function toast(message){
  const bar=$('#toast')
  clearTimeout(notice);bar.textContent=message;bar.classList.add('show')
  notice=setTimeout(()=>bar.classList.remove('show'),4200)
}
p.onError=toast
const rooms={player:'audio-lines',keys:'piano',tabla:'drum',tuner:'audio-waveform',library:'library-big'}
const label=x=>x[0].toUpperCase()+x.slice(1)
$('#nav').innerHTML=Object.entries(rooms).map(([name,symbol])=>`<a href="#${name}">${icon(symbol,18)}${label(name)}</a>`).join('')
$('#add').innerHTML=icon('plus')+'Add<span> recording</span>'
$('#add').onclick=add
function theme(){
  const dark=document.documentElement.dataset.theme==='dark'
  $('#appearance').innerHTML=icon(dark?'sun':'moon',20)
  $('.brand img').src='assets/'+(dark?'SaajDark':'Saaj')+'.svg'
  $('meta[name=theme-color]').content=dark?'#161614':'#f8f6f1'
  $('#appearance').ariaLabel=dark?'Use light mode':'Use dark mode'
  resetView()
}
$('#appearance').onclick=()=>{
  const root=document.documentElement
  root.dataset.theme=root.dataset.theme==='dark'?'light':'dark'
  try{localStorage.setItem('vismaad-theme',root.dataset.theme)}catch{}
  theme()
}
const api={context,toast,pause:()=>p.pause(),tonic:()=>p.playingSa(),sound:(...args)=>sound(context(),...args)}
function dialog(title,body,kind=''){
  modal.className=kind
  modal.innerHTML=`<header class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${btn('close','x','Close')}</header><div class="dialog-content">${body}</div>`
  modal.setAttribute('aria-labelledby','dialog-title')
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
modal.addEventListener('click',e=>{
  if(e.target!==modal)return
  const box=modal.getBoundingClientRect()
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)modal.requestClose?.()
})
function stash(){
  if(!current||!saved||current.file)return
  Object.assign(current,{time:p.position,rate:p.rate,shift:p.shift,tonic:original?p.sectionsSa[0].tonic:current.tonic,sectionsSa:original?p.sectionsSa:current.sectionsSa,fixedSa:p.fixedSa,loop:p.loop,detail,edits,manual})
  if(current.id==='demo')db.put('settings','demo',current).catch(()=>{})
  else if(tracks.includes(current))db.put('tracks',current.id,current).catch(()=>{saved=false;toast('Changes could not be saved on this device.')})
}
window.addEventListener('pagehide',event=>{
  stash()
  if(!event.persisted)controller?.abort()
})
document.addEventListener('visibilitychange',()=>{if(document.hidden)stash()})
setInterval(()=>{if(p.playing)stash()},5000)
function setTitle(){
  if(!current)return
  document.title=current.name+' · Saaj'
  if('mediaSession' in navigator && 'MediaMetadata' in window){
    try{navigator.mediaSession.metadata=new MediaMetadata({title:current.name,artist:'Saaj',artwork:[{src:'assets/harmonium.jpg',type:'image/jpeg'}]})}catch{}
    const play=()=>{if(opening){playWhenReady=true;unlock()}else p.play()}
    const pause=()=>{playWhenReady=false;p.pause()}
    for(const [name,handler] of Object.entries({play,pause,seekbackward:()=>seek(p.position-5),seekforward:()=>seek(p.position+5),seekto:x=>seek(x.seekTime)})){
      try{navigator.mediaSession.setActionHandler(name,handler)}catch{}
    }
  }
}
function makeWave(buffer){
  const data=buffer.getChannelData(0),step=Math.max(1,Math.ceil(data.length/20000))
  const levels=[]
  let peak=0
  for(let i=0;i<data.length;i+=step){
    let high=0
    for(let j=i;j<Math.min(i+step,data.length);j++)high=Math.max(high,Math.abs(data[j]))
    levels.push(high);peak=Math.max(high,peak)
  }
  return levels.map(v=>v/(peak||1))
}
async function openTrack(track,file,autoplay=false){
  clearDemo()
  const token=++generation
  if(autoplay)unlock()
  opening=true;playWhenReady=autoplay;drag=null
  p.pause();stash();controller?.abort();controller=new AbortController()
  progress='Opening audio…';splitting='';updateStatus()
  try{
    if(track.id==='demo')file=await fetch('assets/yaman.wav').then(r=>r.blob())
    else file??=track.file||await db.read('files',track.id)
    if(!file)throw Error('Recording not found in this browser.')
    if(token!==generation)return
    const buffer=await decodeRecording(file,studioVersion?44100:24000,controller.signal,percent=>{
      if(token===generation){progress='Reading soundtrack · '+percent+'%';updateStatus()}
    })
    if(token!==generation)return
    const activate=track.activate;delete track.activate
    if(!track.created){
      track.created=Date.now();track.duration=buffer.duration
      try{await db.save(track,file)}catch{track.file=file;toast('Browser storage is full. This track is temporary.')}
      tracks.unshift(track)
    }
    if(token!==generation)return
    p.pause()
    current=track;current.last=Date.now()
    opening=false
    choicePending=null
    approved=localStudio?true:(studioVersion?null:false)
    db.put('settings','last',track.id).catch(()=>{})
    peaks=makeWave(buffer)
    source=-1;detail=track.detail==='Compact'?'Playable':(track.detail??'Playable');edits=track.edits??{};manual=track.manual??{}
    sourceScores=new Map()
    Object.assign(p,{buffer,useParts:false,stems:[],gains:[],solo:-1,mode:'Audio',drums:false,rate:track.rate||1,shift:track.shift||0,sectionsSa:track.sectionsSa??[{start:0,tonic:track.tonic??60}],fixedSa:track.fixedSa??null,
      time:clamp(track.time||0,0,buffer.duration-.001),loop:track.loop??null,notes:[],hits:[]})
    original=shown=rhythm=null;regions=[];zoom=false;activity=null;progress='Finding notes…'
    setTitle()
    if(p.loop&&!(p.loop[0]>=0&&p.loop[1]<=p.duration&&p.loop[1]-p.loop[0]>.01))p.loop=null
    if(playWhenReady)p.play()
    playWhenReady=false
    if(location.hash!=='#player'&&(activate||autoplay)){delete track.activate;location.hash='player'}
    if(room&&location.hash==='#'+room&&room!=='player'&&room!=='library')drawDock()
    else route()
    await prepareGuide(track,buffer,activate,token)
  }catch(e){
    if(token!==generation)return
    const failedImport=opening
    opening=false
    playWhenReady=false
    progress=failedImport?'':'Analysis unavailable'
    if(failedImport){
      activity=null
      toast(e.name==='EncodingError'?'This browser cannot decode the file. Try WAV, M4A or MP3.':e.message)
    }else toast(e.message||'Could not analyse this recording')
    if(!current&&track.id!=='demo')return demo()
    if(!current)main.innerHTML='<div class="loading">Choose Add to open a recording.</div>'
    updateStatus()
    // Starting a replacement cancels the previous worker. If the new file
    // cannot open, rebuild the missing guide without reloading the old sound,
    // changing playback or granting new consent to a remote engine.
    if(failedImport&&current&&p.buffer&&!original){
      progress='Finding notes…'
      updateStatus()
      try{await prepareGuide(current,p.buffer,false,token)}
      catch{if(token===generation){progress='Analysis unavailable';updateStatus()}}
    }
  }
}
async function prepareGuide(track,buffer,activate,token){
  const stored=track.id==='demo'?await fetch('assets/yaman.json').then(r=>r.json()):await db.read('scores',track.id).catch(()=>null)
  if(token!==generation)return
  const cached=track.id==='demo'||reuseScore(stored,edits,localStudio?studioVersion:'')?stored:null
  if(!cached && activate)await chooseEngine(controller.signal)
  if(token!==generation)return
  const result=cached?.notes?cached:await analyze(buffer,f=>{
    if(token===generation){progress='Analysing · '+Math.round(f*100)+'%';updateStatus()}
  },controller.signal,engineOptions())
  if(token!==generation)return
  const keepNative=stored?.engine?.startsWith('coreml-')&&!result.engine?.startsWith('coreml-')
  original=keepNative?stored:result
  if(!cached&&!track.file)db.put('scores',track.id,{...original,version:scoreVersion}).catch(()=>{})
  if(result.unreviewed?.length)toast('Some passages use the initial estimate. See Guide keys for details.')
  // In old libraries the estimate and an override shared one field.
  // Keep the user's explicit correction if it differed from that estimate.
  if(!track.manualSa&&!track.sectionsSa&&track.tonic!=null&&stored?.tonic!==track.tonic)
    track.manualSa=[{start:0,tonic:track.tonic}]
  p.sectionsSa=track.manualSa??original.sectionsSa??[{start:0,tonic:original.tonic??60}]
  if(p.fixedSa!=null)p.restart()
  progress='';track.ready=true;shown=original;configure();stash()
  if(modal.open&&$('#saMode'))scale()
}
async function demo(){
  const token=generation
  const old=await db.read('settings','demo').catch(()=>null)
  if(token!==generation)return
  return openTrack({id:'demo',name:'Raag Yaman',duration:40,created:1,...old})
}
function importBlob(file,name=file.name?.replace(/\.[^.]+$/,'')||'Recording'){
  if(!file?.size)return toast('Choose a non-empty recording.')
  modal.close()
  return openTrack({id:crypto.randomUUID?.()||Date.now().toString(),name:name.slice(0,128),activate:true},file)
}
function revise(){
  p.notes=readLesson(shown,detail,edits,source,p.sectionsSa)
}
let rhythm,regions=[]
function rhythmGrid(){
  const guide=buildGuide(original,manual,p.duration,taals)
  p.hits=guide.hits;regions=guide.regions
  rhythm=regionAt(p.position)
  if(!p.hits.length)p.drums=false
}
function regionAt(time){
  return regions[Math.max(0,upper(regions,time,x=>x.start)-1)]
}
function beatName(t){
  return t?(current.id==='demo'||manual.name?'':'Est. ')+esc(t.name):'Choose taal'
}
function metadata(t,bpm){
  return `<span>${current.id==='demo'?'Saaj':'My library'}</span><i></i>${t?beatName(t)+'<i></i>':''}${bpm?Math.round(bpm*p.rate)+' BPM':original?'Free rhythm':'Listening…'}`
}
function configure(){
  revise();rhythmGrid()
  if(p.mode==='Guide keys'&&!p.notes.length&&p.active){
    p.pause();toast('No notes in this guide. Choose another source or Audio.')
  }
  p.refreshGuide()
  if(room==='player')drawRoom()
  else if(room==='library')trackList()
  drawDock()
}
function route(){
  clearDemo()
  room=location.hash.slice(1)
  if(!Object.hasOwn(rooms,room))room='player'
  full=false;document.body.classList.remove('focus')
  for(const a of all('#nav a')){if(a.hash==='#'+room)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')}
  window.scrollTo(0,0);drawRoom();drawDock()
}
function drawRoom(){
  cleanup?.();cleanup=null;keyboard?.destroy();keyboard=null
  main.dataset.room=room
  if(room==='player')renderPlayer()
  else if(room==='library')library()
  else{
    const heading={keys:'Keys',tabla:'Tabla',tuner:'Tuner'}[room]
    main.innerHTML=`<div class="room-title"><h1>${heading}</h1></div><div id="tool"></div>`
    const mount={keys:mountKeys,tuner:mountTuner,tabla:mountTabla}[room]
    cleanup=mount($('#tool'),{...api,initialTaal:nextTabla});nextTabla=null
  }
  resetView()
}
window.addEventListener('hashchange',route)
function updateStatus(){
  if($('#status'))$('#status').textContent=progress||activity||''
  if($('#partsLabel'))$('#partsLabel').textContent=splitting||'Parts'
}
const switcher=(action,on,title,disabled=false)=>`<button class="switch" role="switch" aria-label="${title}" aria-checked="${!!on}" data-act="${action}" ${disabled?'disabled':''}></button>`
function renderPlayer(){
  if(!current){main.innerHTML='<div class="loading">Opening Saaj…</div>';return}
  const t=rhythm?.taal,bpm=rhythm?.bpm
  main.innerHTML=`<section class="hero">
    <div class="eyebrow">${icon('audio-lines',17)} ${current.id==='demo'?'Harmonium study':'Now playing'} <span id="status"></span></div>
    <div class="track-heading"><h1 title="${esc(current.name)}">${esc(current.name)}</h1>
    ${current.id==='demo'?'':btn('favorite','heart','Favourite',current.fav?'hot':'')}</div>
    <div class="meta">${metadata(t,bpm)}</div>
    <div class="wave-area"><canvas class="wave" role="slider" aria-label="Recording position" tabindex="0"></canvas></div>
    <div class="times"><button data-act="time" class="elapsed"></button><button data-act="zoom" class="zoom">${icon(zoom?'shrink':'expand',14)}${zoom?'Whole track':'Zoom to 10s'}</button><span>${stamp(p.duration)}</span></div>
    <div class="tools">
      <button data-act="scale">${icon('music-2')}Sa <b>${scaleLabel(p.position)}</b>${icon('chevron-down',15)}</button>
      <button data-act="speed">${icon('gauge')}<b>${p.rate}×</b>${icon('chevron-down',15)}</button>
      <button data-act="loop" class="${p.loop?'active':''}">${icon('repeat')}<span id="loopLabel">${p.loop?stamp(p.loop[0])+' – '+stamp(p.loop[1]):'Loop'}</span></button>
      <button data-act="parts" class="${p.stems.length?'active':''}">${icon('sliders-vertical')}<span id="partsLabel">Parts</span></button>
    </div>
  </section>
  <div class="practice-grid">
    <section class="melody panel">
      <div class="section-head"><h2>Melody</h2>${btn('full',full?'minimize-2':'maximize-2',full?'Exit full screen':'Full-screen practice')}</div>
      <div class="row note-controls">
        <select id="source" aria-label="Transcription source"><option value="-1">Main tune</option>${p.stems.length?'':'<option value="-2">Separate parts…</option>'}
        ${p.stems[0]?.engine&&p.stems[0]?.enhanced?`<option value="-5" ${source===-5?'selected':''}>Main tune · voice + keys</option>`:''}
        <option value="-3" ${source===-3?'selected':''}>Piano &amp; chords${p.stems.length?' · mix':''}</option>
        ${p.stems.map((s,i)=>s.melodic===false?'':`<option value="${i}" ${i===source?'selected':''}>${esc(s.name)}</option>`).join('')}
        ${p.stems[1]?.melodic?`<option value="-4" ${source===-4?'selected':''}>${esc(p.stems[1].name)} &amp; chords</option>`:''}</select>
        <select id="detail" aria-label="Melodic detail">${['Essential','Playable','Full range','Expressive'].map(x=>`<option ${x===detail?'selected':''}>${x}</option>`).join('')}</select>
        ${btn('options','settings-2','Guide instrument and chords')}
      </div>
      <div class="phrase" id="phrase"></div>
      <div id="keys"></div>
      <div class="row melody-foot"><button class="btn" data-act="hear">${icon('headphones',17)}Hear phrase</button><span id="counter"></span><button class="icon-btn" data-act="correct" aria-label="Correct notes" title="Correct notes">${icon('pencil',16)}</button></div>
    </section>
    <section class="beat panel">
      <div class="section-head"><h2>Tabla</h2><div class="row"><button class="text-btn" data-act="drumVolume">Volume</button>${switcher('drums',p.drums,'Practice tabla',!p.hits.length)}</div></div>
      <div class="row beat-options"><button class="btn" data-act="taal">${beatName(t)}${icon('chevron-down',15)}</button><button class="text-btn bpm" data-act="taal">${bpm?Math.round(bpm*p.rate)+' BPM':'Tap tempo'}</button></div>
      <div id="beatGrid"></div>
      <div class="row beat-foot"><span id="beatCount"></span><button class="text-btn" data-act="practise">Practise ${icon('arrow-up-right',15)}</button></div>
    </section>
  </div>`
  keyboard=mountKeyboard($('#keys'),api,{instrument:p.instrument,tonic:p.playingSa(),autoFollow:true,onNote:m=>{
    if(p.playing)return
    const i=atNote(),n=p.notes[i]
    if(n&&m===n.midi+p.shiftAt(p.position>=n.start&&p.position<n.end?p.position:n.start)&&p.notes[i+1])seek(p.notes[i+1].start)
  }})
  $('#detail').onchange=e=>{clearDemo();detail=e.target.value;revise();p.refreshGuide();resetView();stash()}
  $('#source').onchange=e=>transcribe(Number(e.target.value))
  updateStatus();fillBeats();resetView()
}
function fillBeats(){
  if(!$('#beatGrid'))return
  const t=rhythm?.taal
  if(!t||!p.hits.length){
    $('#beatGrid').innerHTML='<div class="empty-beat"><p>Listen for the return of the phrase, then mark the first beat.</p><button class="btn" data-act="taal">Set taal &amp; sam</button></div>';return
  }
  const cells=(t.patterns[manual.variation??rhythm?.variant??0]||t.patterns[0]).cells
  $('#beatGrid').innerHTML=t.divisions.map((d,i)=>`<div class="vibhag">${cells.slice(t.divisions.slice(0,i).reduce((a,b)=>a+b,0),t.divisions.slice(0,i+1).reduce((a,b)=>a+b,0)).map(x=>`<span>${esc(x)}</span>`).join('')}</div>`).join('')
}
function drawDock(){
  if(!current)return
  dock.innerHTML=`<div class="wrap player-bar">
   <a class="dock-track" href="#player" title="${esc(current.name)}"><img src="assets/harmonium.jpg" alt=""><span><b>${esc(current.name)}</b><small>${pc(p.playingSa())} · ${p.rate}×${p.loop?' · Loop':''}</small></span></a>
   <div class="dock-transport">${btn('back','rotate-ccw','Back 5 seconds','skip')}${btn('play','play','Play','play')}${btn('forward','rotate-cw','Forward 5 seconds','skip')}</div>
   <div class="dock-wave"><button class="elapsed" data-act="time"></button><canvas class="wave" role="slider" tabindex="0" aria-label="Player position"></canvas><span>${stamp(p.duration)}</span></div>
   <div class="mix-modes" role="group" aria-label="Listen to">${['Audio','Both','Guide keys'].map(mode=>`<button data-mode="${mode}" aria-pressed="${mode===p.mode}">${mode}</button>`).join('')}</div>
   ${btn('volume','volume-2','Adjust volumes')}
  </div>`
  resetView()
}
let lastSa=-1,lastNote=-2,lastHit=-2,lastPlay,lastTime=-1,segmentStart=0,segmentEnd=0,drag,rafTime=0
function resetView(){lastSa=-1;lastNote=lastHit=-2;lastPlay=null;lastTime=-1}
function atNote(t=p.position){
  const i=upper(p.notes,t+.005,x=>x.start)-1
  return clamp(i>=0&&p.notes[i].end<t-.005&&!p.playing&&!preview?i+1:i,0,p.notes.length-1)
}
function drawNote(i,t=p.position){
  if(!$('#phrase'))return
  const n=p.notes[i],size=$('#phrase').clientWidth<470?5:8
  if(!n){
    $('#phrase').innerHTML=`<span class="muted">${esc(progress||'No clear melody detected.')}</span>`
    keyboard?.highlight([]);return
  }
  segmentStart=Math.floor(i/size)*size
  segmentEnd=Math.min(p.notes.length,segmentStart+size)
  $('#phrase').innerHTML=p.notes.slice(segmentStart,segmentEnd).map((note,j)=>{
    const at=note===n&&t>=note.start&&t<note.end?t:note.start
    const m=note.midi+p.shiftAt(at)
    return `<button data-note="${segmentStart+j}" class="${segmentStart+j===i?'lit':''}" aria-label="${esc(noteName(m))} at ${stamp(note.start)}"><b>${swarName(note.midi,p.saAt(at))}</b><small>${noteName(m)}</small></button>`
  }).join('')
  $('#counter').textContent=(i+1)+' / '+p.notes.length
  keyboard?.highlight([n.midi,...(p.chords?n.supporting||[]:[])].map(m=>m+p.shiftAt(t>=n.start&&t<n.end?t:n.start)))
}
function drawWave(canvas,t){
  const big=!!canvas.closest('.hero'),w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const d=Math.min(2,devicePixelRatio||1),c=canvas.getContext('2d')
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=w*d;canvas.height=h*d}
  c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h)
  const span=big&&zoom?Math.min(10,p.duration):p.duration
  const start=drag?.el===canvas?drag.start:clamp(t-span/2,0,p.duration-span)
  canvas.dataset.start=start;canvas.dataset.span=span
  const x=(t-start)*w/span
  const style=getComputedStyle(canvas),played=style.color
  if(p.loop){c.fillStyle=played;c.globalAlpha=.14;c.fillRect((p.loop[0]-start)*w/span,0,(p.loop[1]-p.loop[0])*w/span,h);c.globalAlpha=1}
  const count=Math.ceil(w/4),step=w/count
  for(let i=0;i<count;i++){
    const j=Math.floor((start+i*span/count)*peaks.length/p.duration),k=Math.floor((start+(i+1)*span/count)*peaks.length/p.duration)
    let a=0
    for(let f=j;f<Math.max(j+1,k);f++)a=Math.max(a,peaks[f]||0)
    const y=Math.max(2,Math.pow(a,.86)*(h-5))
    c.fillStyle=i*step<x?played:style.getPropertyValue('--unplayed')
    if(c.roundRect){c.beginPath();c.roundRect(i*step,(h-y)/2,step*.62,y,2);c.fill()}
    else c.fillRect(i*step,(h-y)/2,step*.62,y)
  }
  for(const {start:time,tonic} of p.sectionsSa.slice(1)){
    const u=(time-start)*w/span
    if(u<0||u>w)continue
    c.fillStyle=played;c.fillRect(u,0,1,h)
    if(big){
      c.font='600 11px DM, sans-serif'
      const name=pc(tonic),box=c.measureText(name).width+8
      const labelX=clamp(u,0,Math.max(0,w-box))
      c.fillRect(labelX,0,box,16);c.fillStyle=getComputedStyle(document.body).getPropertyValue('--paper')
      c.fillText(name,labelX+4,12)
    }
  }
  c.fillStyle=played;c.fillRect(clamp(x-1,0,w-2),0,2,h)
  canvas.setAttribute('aria-valuemin','0');canvas.setAttribute('aria-valuemax',p.duration)
  canvas.setAttribute('aria-valuenow',t.toFixed(2));canvas.setAttribute('aria-valuetext',stamp(t))
}
function animate(now){
  requestAnimationFrame(animate)
  if(!current||now-rafTime<28)return
  rafTime=now
  let t=drag?.time??p.position
  if(preview){
    const elapsed=(preview.c.currentTime-preview.when)*p.rate
    if(elapsed>=preview.duration)clearDemo()
    else t=preview.start+Math.max(0,elapsed)
  }
  const active=opening?playWhenReady:p.active
  if(lastPlay!==active){
    lastPlay=active
    const play=$('.play')
    if(play){play.innerHTML=icon(lastPlay?'pause':'play',21);play.ariaLabel=play.title=lastPlay?'Pause':'Play'}
  }
  if(lastTime===t)return
  lastTime=t
  all('.elapsed').forEach(el=>el.textContent=stamp(t))
  all('canvas.wave').forEach(el=>drawWave(el,t))
  const cursor=p.saIndex(t)
  if(cursor!==lastSa){
    lastSa=cursor;lastNote=-2
    const tag=$('[data-act="scale"] b')
    if(tag)tag.textContent=scaleLabel(t)
    const sub=$('.dock-track small')
    if(sub)sub.textContent=pc(p.playingSa(t))+' · '+p.rate+'×'
    keyboard?.set({tonic:p.playingSa(t)})
  }
  const i=atNote(t)
  if(i!==lastNote){drawNote(i,t);lastNote=i}
  const region=regionAt(t)
  if(region&&region!==rhythm){
    rhythm=region;lastHit=-2
    if($('#beatGrid')){
      $('.meta').innerHTML=metadata(rhythm.taal,rhythm.bpm)
      $('.beat-options .btn').innerHTML=beatName(rhythm.taal)+icon('chevron-down',15)
      $('.beat-options .bpm').textContent=rhythm.bpm?Math.round(rhythm.bpm*p.rate)+' BPM':'Tap tempo'
      fillBeats()
    }
  }
  const hit=upper(p.hits,t,x=>x.time)-1
  const h=p.hits[hit]
  const pulse=rhythm?.taal&&h&&t<h.time+h.duration+.04?hit:-1
  if(pulse!==lastHit&&$('#beatGrid')){
    lastHit=pulse
    const cell=p.hits[pulse]?.cell
    all('#beatGrid span').forEach((el,k)=>el.classList.toggle('lit',cell===k))
    $('#beatCount').textContent=cell!=null?(cell===0?'Sam':'Beat '+(1+cell/(rhythm.taal.unit||1)))+' / '+rhythm.taal.matras:''
  }
  if(activity&&$('#status'))$('#status').textContent=activity
}
window.addEventListener('resize',resetView)
function seek(t){
  clearDemo()
  if(!current)return
  let loop=p.loop
  p.seek(t);resetView()
  if(loop&&!p.loop){drawDock();if(room==='player')drawRoom()}
  stash()
}
function scrub(e){
  const rect=drag.el.getBoundingClientRect()
  drag.time=drag.start+clamp((e.clientX-rect.left)/rect.width,0,1)*drag.span
}
document.addEventListener('pointerdown',e=>{
  if(drag||!e.target.matches('canvas.wave')||e.button!==0)return
  clearDemo()
  const el=e.target
  el.setPointerCapture(e.pointerId)
  drag={el,id:e.pointerId,span:+el.dataset.span,start:+el.dataset.start,resume:p.active}
  p.pause();scrub(e)
})
document.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId)scrub(e)})
for(const event of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(event,e=>{
  if(drag?.id!==e.pointerId)return
  const {time,resume}=drag;drag=null
  if(event==='pointerup')seek(time)
  if(resume)p.play()
  resetView()
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modal.open&&full)toggleFull()
  if(e.target.matches('canvas.wave')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();seek(e.key==='Home'?0:e.key==='End'?p.duration:p.position+(e.key==='ArrowRight'?1:-1))
  }
  if(e.code==='Space'&&!e.repeat&&!modal.open&&room==='player'&&!e.target.closest('input,button,a,select,textarea')){
    e.preventDefault();toggle()
  }
})
function toggle(){
  clearDemo()
  cleanup?.pause?.()
  if(opening){
    playWhenReady=!playWhenReady
    if(playWhenReady)unlock()
    return
  }
  if(p.active){p.pause();stash()}else p.play()
}
function toggleFull(){
  full=!full;document.body.classList.toggle('focus',full)
  const b=$('[data-act=full]')
  b.innerHTML=icon(full?'minimize-2':'maximize-2');b.ariaLabel=b.title=full?'Exit full screen':'Full-screen practice'
  resetView()
}
function add(){
  dialog('Add a recording',`<div class="add-list">
    <label class="drop">${icon('upload',28)}<b>Choose audio or video</b><small>Drop a file here or browse your device</small>
    <input type="file" id="picker" accept="audio/*,video/*,.m4a,.mp4,.mov,.m4v,.webm,.3gp,.wav,.mp3,.aac,.flac"></label>
    <button data-record="mic">${icon('mic')}Record microphone</button>
    ${navigator.mediaDevices?.getDisplayMedia?`<button data-record="tab">${icon('screen-share')}Record shared audio</button>`:''}
    <button data-act="url">${icon('link')}Import a direct audio link</button>
    <button data-act="demo">${icon('headphones')}Open the Yaman study</button></div>
    <p class="hint">For Voice Memos, share to Files first. Your library is saved in this browser.${studioVersion&&!localStudio?' Hosted analysis asks first.':''}</p>`)
  $('#picker').onchange=e=>{if(e.target.files[0])importBlob(e.target.files[0])}
  all('[data-record]').forEach(el=>el.onclick=()=>{p.pause();cleanup?.pause?.();capture(el.dataset.record,{modal,dialog,toast,importBlob,icon})})
}
window.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()})
window.addEventListener('drop',e=>{
  e.preventDefault()
  if(e.dataTransfer.files.length&&(!modal.open||$('#picker')))importBlob(e.dataTransfer.files[0])
})
function urlForm(){
  dialog('Direct audio link',`<form><label>HTTPS audio or video URL<input type="url" name="url" placeholder="https://…" required></label><p class="hint">The host must allow browser downloads. YouTube and SoundCloud pages aren’t direct files. Opening a link contacts its host.</p><button class="btn primary">Import</button></form>`)
  $('dialog form').onsubmit=async e=>{
    e.preventDefault()
    const button=$('dialog form button')
    const abort=new AbortController();modal.addEventListener('close',()=>abort.abort(),{once:true})
    try{
      const u=new URL(e.target.elements.url.value)
      if(u.protocol!=='https:')throw Error('Enter an HTTPS link.')
      button.disabled=true;button.textContent='Opening…'
      const response=await fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',signal:abort.signal})
      if(!response.ok||response.headers.get('content-type')?.includes('text/html'))throw Error('Unable to read this file.')
      const blob=await response.blob()
      if(!abort.signal.aborted)importBlob(blob,decodeURIComponent(u.pathname.split('/').pop())||'Linked recording')
    }catch{if(!abort.signal.aborted){button.disabled=false;button.textContent='Try another link';toast('Use a direct HTTPS file that allows browser access.')}}
  }
}
function library(){
  main.innerHTML=`<div class="room-title"><h1>Library</h1><span class="muted">${tracks.length} saved here</span></div>
   <div class="library-filter row"><label>${icon('search')}<input type="search" placeholder="Search" aria-label="Search recordings" value="${esc(filter)}"></label>
   <button class="btn" data-act="favs" aria-pressed="${fav}">${icon('heart')}Favourites</button></div><div id="tracks"></div>
   <p class="hint">Saved in this browser on this device. Keep a backup of any recording you want to keep.</p>`
  $('input[type=search]').oninput=e=>{filter=e.target.value;trackList()}
  trackList()
}
function trackList(){
  const rows=tracks.filter(t=>(!fav||t.fav)&&t.name.toLowerCase().includes(filter.toLowerCase())).sort((a,b)=>b.last-a.last)
  $('#tracks').innerHTML=rows.map(t=>`<div class="track" data-track="${t.id}">
    <button data-act="open" title="${esc(t.name)}"><span class="art">${icon(t===current&&p.playing?'pause':'play')}</span><span><b>${esc(t.name)}</b><small>${stamp(t.duration)} · ${new Date(t.created).toLocaleDateString()} · ${t.file?'Temporary':t.ready?'Notes ready':'Saved'}</small></span></button>
    ${btn('favorite','heart','Favourite',t.fav?'hot':'')}${btn('manage','ellipsis','Recording options')}</div>`).join('')||
   `<div class="empty"><h2>${tracks.length?'No matches':'Your recordings'}</h2><button class="btn" data-act="add">${icon('plus')}Add a recording</button></div>`
}
async function manage(track){
  dialog(track.name,`<div class="add-list"><button data-act="rename">${icon('pencil')}Rename</button>
  <button data-act="download">${icon('download')}Save original</button>
  ${navigator.share?'<button data-act="share">Share recording</button>':''}
  <button data-act="delete">${icon('trash-2')}Delete</button></div>`,'record')
  modal.querySelector('.add-list').onclick=async e=>{
    const act=e.target.closest('button')?.dataset.act
    if(act==='delete'){
      dialog('Delete recording?',`<p>Remove “${esc(track.name)}” and its notes from this browser?</p><button class="btn primary" id="remove">Delete recording</button>`)
      $('#remove').onclick=async()=>{
        if(!track.file)await db.remove(track.id)
        tracks=tracks.filter(t=>t!==track);modal.close()
        if(current===track){p.pause();current=null;await demo()}
        library()
      }
    }else if(act==='rename'){
      dialog('Rename recording',`<form><input name="name" aria-label="Name" value="${esc(track.name)}" maxlength="128" required><button class="btn primary">Save</button></form>`)
      $('dialog form').onsubmit=e=>{
        e.preventDefault()
        const name=e.target.elements.name.value.trim()
        if(!name)return
        track.name=name
        if(!track.file)db.put('tracks',track.id,track).catch(()=>toast('Could not save the name.'))
        modal.close();library();drawDock();setTitle()
      }
    }else if(act==='download'||act==='share'){
      const file=track.file||await db.read('files',track.id)
      const type=file.type.split(';')[0]
      const ext=file.name?.split('.').pop()||type.split('/').pop()||'audio'
      const name=track.name+'.'+ext
      if(act==='share'){
        try{await navigator.share({files:[new File([file],name,{type})]})}catch(e){if(e.name!=='AbortError')toast('Save the original to share it from Files.')}
      }else{
        const link=document.createElement('a');link.href=URL.createObjectURL(file);link.download=name
        link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)
      }
    }
  }
}
async function parts(){
  if(opening)return
  if(p.stems.length)return mixer()
  if(splitting||!current)return
  const id=generation
  splitting='Starting…';updateStatus()
  try{
    await chooseEngine(controller.signal)
    if(generation!==id)return
    const stems=await separate(p.buffer,f=>{
      if(generation===id){splitting=Math.round(f*100)+'%';updateStatus()}
    },controller.signal,engineOptions())
    if(generation!==id)return
    p.stems=stems;p.gains=stems.map(()=>({on:true,level:1}))
    if(room==='player'){
      drawRoom()
      if(!modal.open)mixer()
    }else toast('Parts are ready.')
  }catch(e){if(generation===id)toast(e.message)}
  finally{if(id===generation){splitting='';updateStatus()}}
}
function mixer(){
  dialog('Parts',`<p class="hint">${p.stems[0]?.engine?'iPhone engine · Five separated parts':'Browser · Four estimated groups'}. Other sounds may bleed through. Choose what to learn in Main tune.</p>
  ${p.stems.map((s,i)=>`<div class="channel" data-id="${i}"><div class="row"><b>${esc(s.name)}</b>
  ${btn('mute','volume-2','Mute '+s.name)}<button data-act="solo" class="btn">Solo</button></div>
  <input type="range" min="0" max="1" step=".01" aria-label="${esc(s.name)} volume" value="${p.gains[i].level}"><small>${s.estimated&&s.engine?'Estimated · ':''}${esc(s.description)}</small></div>`).join('')}
  <div class="row"><button class="btn" id="resetMix">Reset to original</button><button class="btn primary" data-act="close">Done</button></div>`)
  function update(){
    all('.channel').forEach((el,i)=>{
      const g=p.gains[i],mute=el.querySelector('[data-act=mute]')
      mute.innerHTML=icon(g.on?'volume-2':'volume-x')
      mute.ariaLabel=mute.title=(g.on?'Mute ':'Unmute ')+p.stems[i].name
      el.classList.toggle('silent',p.solo===-1?!g.on:p.solo!==i)
      el.querySelector('[data-act=solo]').setAttribute('aria-pressed',p.solo===i)
    })
    const use=p.solo>=0||p.gains.some(g=>g.level!==1||!g.on)
    if(p.useParts!==use){p.useParts=use;p.restart()}
    p.setLevel()
  }
  all('.channel').forEach((el,i)=>{
    el.querySelector('input').oninput=e=>{p.gains[i].level=+e.target.value;update()}
    el.querySelector('[data-act=mute]').onclick=()=>{p.solo=-1;p.gains[i].on=!p.gains[i].on;update()}
    el.querySelector('[data-act=solo]').onclick=()=>{p.solo=p.solo===i?-1:i;update()}
  })
  $('#resetMix').onclick=()=>{p.gains=p.stems.map(()=>({on:true,level:1}));p.solo=-1;update();mixer()}
  update()
}
async function transcribe(index){
  if(opening){$('#source').value=source;return}
  clearDemo()
  const token=++taskID,g=generation
  activity=null;updateStatus()
  if(index===-2){$('#source').value=source;return parts()}
  if(!original){$('#source').value=source;return toast('Wait for the main tune to finish.')}
  try{
    if(index!==-1&&!sourceScores.has(index)){
      // Include resampling and loading the selected stems. A selected
      // option alone does not mean that its score is ready.
      activity='Finding notes…';updateStatus()
      await chooseEngine(controller.signal)
      if(generation!==g||taskID!==token)return
      const stem=p.stems[index===-5?0:index===-4?1:index]
      const voice=index===-5?'ensemble':index===-3||index===-4?'chords':(stem?.mode||'analyze')
      const found=await analyze(stem?.buffer||p.buffer,f=>{
        if(generation===g&&taskID===token){activity='Finding notes · '+Math.round(f*100)+'%';updateStatus()}
      },controller.signal,{...engineOptions(voice),original:stem?p.buffer:undefined,keyboard:index===-5?p.stems[1].buffer:undefined})
      if(generation!==g)return
      sourceScores.set(index,found)
    }
    if(token!==taskID||generation!==g)return
    source=index;shown=index===-1?original:sourceScores.get(index);activity=null
    configure()
  }catch(e){if(g===generation&&taskID===token){activity=null;toast(e.message);if(room==='player')drawRoom()}}
}
function scaleLabel(t){
  const base=pc(p.saAt(t))
  return base+(p.shiftAt(t)?' → '+pc(p.playingSa(t)):'')
}
function scale(){
  const track=current,at=p.position
  const pitchOptions=value=>options(Array.from({length:12},(_,i)=>pc(i+60)),value%12)
  const locked=p.fixedSa!=null
  const marker=t=>stamp(t)+'.'+String(Math.floor(t*100)%100).padStart(2,'0')
  dialog('Change scale',`<div class="scale-read"><small>Original Sa · ${stamp(at)}</small><small>Playing Sa</small><b>${pc(p.saAt(at))}</b><b id="target"></b></div>
    <div class="stepper"><button id="down" class="btn" aria-label="Down one semitone">−</button><span></span><button id="up" class="btn" aria-label="Up one semitone">+</button></div>
    <div class="row"><button class="btn" id="lower">− Octave</button><button class="btn" id="higher">+ Octave</button></div>
    <label>Across sections<select id="saMode" ${!original?'disabled':''}><option value="follow">Follow original scale changes</option><option value="fixed" ${locked?'selected':''}>Keep one playing Sa</option></select></label>
    <details ${p.sectionsSa.length>1?'open':''}><summary>Original Sa · ${p.sectionsSa.length} ${p.sectionsSa.length>1?'sections':'section'}</summary>
      <div class="sa-list">${p.sectionsSa.map(({start,tonic},i)=>`
        <div class="sa-marker ${i===p.saIndex(at)?'current':''}">
          <button class="text-btn" data-jump-sa="${i}" aria-label="Go to ${marker(start)}">${marker(start)}</button>
          <select id="${i?'sa'+i:'root'}" data-edit-sa="${i}" ${!original?'disabled':''} aria-label="Original Sa at ${marker(start)}">${pitchOptions(tonic)}</select>
          ${i?`<button data-remove-sa="${i}" ${!original?'disabled':''} class="icon-btn" aria-label="Remove change at ${marker(start)}">${icon('x',16)}</button>`:''}
        </div>`).join('')}</div>
      <button class="btn" id="insertSa" ${!original||p.duration-at<.25||p.sectionsSa.some(s=>Math.abs(s.start-at)<.25)?'disabled':''}>Add change at ${marker(at)}</button>
      ${track.manualSa&&original?'<button class="text-btn" id="autoSa">Restore estimates</button>':''}
      <p class="hint">Tap a time to jump there. Set Sa from that point until the next marker.</p>
    </details>
    <div class="row"><button class="btn" id="reset">Original pitch</button><button class="btn primary" data-act="close">Done</button></div>`)
  const render=()=>{
    $('#target').textContent=pc(p.playingSa(at))
    const delta=p.shiftAt(at)
    $('.stepper span').textContent=(delta>0?'+':'')+delta+' semitones'
    for(const [id,d] of Object.entries({down:-1,up:1,lower:-12,higher:12}))$('#'+id).disabled=Math.abs(p.shift+d)>12
  }
  function apply(shift){
    p.shift=shift
    p.fixedSa=$('#saMode').value==='fixed'?p.sectionsSa[0].tonic+shift:null
    render();p.restart();drawRoom();drawDock();stash()
  }
  for(const [id,delta] of Object.entries({down:-1,up:1,lower:-12,higher:12}))$('#'+id).onclick=()=>apply(p.shift+delta)
  $('#reset').onclick=()=>{$('#saMode').value='follow';apply(0)}
  $('#saMode').onchange=()=>{
    // Keep the current sounding pitch class while changing behaviour.
    let shift=$('#saMode').value==='fixed'?p.shift+p.offsetAt(at):p.shiftAt(at)
    while(shift>12)shift-=12
    while(shift< -12)shift+=12
    apply(shift)
  }
  function replace(sections){
    if(track!==current)return
    track.manualSa=sections
    p.sectionsSa=sections??original?.sectionsSa??[{start:0,tonic:original?.tonic??60}]
    revise()
    if(p.fixedSa!=null){
      let delta=p.fixedSa-p.sectionsSa[0].tonic
      if(delta>12)delta-=12
      if(delta< -12)delta+=12
      p.shift=delta;p.fixedSa=p.sectionsSa[0].tonic+delta
      p.restart()
    }else p.refreshGuide()
    drawRoom();drawDock();stash();scale()
    $('dialog details').open=true
  }
  all('[data-jump-sa]').forEach(el=>el.onclick=()=>{modal.close();seek(p.sectionsSa[+el.dataset.jumpSa].start)})
  all('[data-remove-sa]').forEach(el=>el.onclick=()=>replace(p.sectionsSa.filter((_,i)=>i!==+el.dataset.removeSa)))
  all('[data-edit-sa]').forEach(el=>el.onchange=()=>replace(p.sectionsSa.map((s,i)=>i===+el.dataset.editSa?{...s,tonic:60+Number(el.value)}:s)))
  $('#insertSa').onclick=()=>{
    replace([...p.sectionsSa,{start:at,tonic:p.saAt(at)}].sort((a,b)=>a.start-b.start))
    $('#sa'+p.saIndex(at))?.focus()
  }
  if($('#autoSa'))$('#autoSa').onclick=()=>replace(null)
  render()
}
function volumes(){
  dialog('Volume',`${[['volume','Recording'],['guideVolume','Guide keys'],['drumVolume','Practice tabla']].map(([id,label])=>`<label>${label}<input type="range" data-level="${id}" min="0" max="1" step=".01" value="${p[id]}"></label>`).join('')}<button class="btn primary" data-act="close">Done</button>`)
  all('input[data-level]').forEach(el=>{
    el.oninput=()=>{p[el.dataset.level]=Number(el.value);p.setLevel()}
    el.onchange=()=>{if(el.dataset.level!=='volume')p.refreshGuide()}
  })
}
function timeForm(loop){
  const start=p.loop?.[0]??Math.min(p.position,Math.max(0,p.duration-8))
  const field=(name,t)=>`<label>${name}<input name="${name}" value="${t.toFixed(2)}" inputmode="decimal" required></label>`
  dialog(loop?'Loop a phrase':'Go to time',`<form>${loop?field('From',start)+field('To',p.loop?.[1]??Math.min(p.duration,start+8)):field('Time',p.position)}
   <p class="hint">Seconds or minutes and seconds, up to ${stamp(p.duration)}.</p>
   <div class="row">${loop?'<button class="btn" type="button" id="clear">Clear loop</button>':''}<button class="btn primary">Apply</button></div><output></output></form>`)
  const form=$('dialog form')
  const parse=v=>{const a=v.trim().replace(',','.').split(':').map(Number);return a.length===2?a[0]*60+a[1]:a.length===1?a[0]:NaN}
  if(loop)$('#clear').onclick=()=>{p.loop=null;p.restart();modal.close();drawRoom();drawDock();stash()}
  form.onsubmit=e=>{
    e.preventDefault()
    const v=Object.fromEntries(new FormData(form)),a=parse(v.From??v.Time),b=loop?Math.min(parse(v.To),p.duration):p.duration
    if(!(a>=0&&a<=b&&(!loop||b-a>=.2))){form.querySelector('output').textContent='Check your times. A loop needs at least 0.2 seconds.';return}
    if(loop)p.loop=[a,b]
    seek(a);modal.close();drawRoom();drawDock()
  }
}
function chooseRhythm(){
  if(!rhythm)return toast("Timing is still being analysed.")
  const t=rhythm.taal||taals.find(x=>x.name==='Teentaal')
  dialog('Taal & timing',`<form><label>Cycle<select id="cycle">${options(taals.map(t=>t.name+' · '+t.matras),taals.indexOf(t))}</select></label>
    <label>Variation<select id="variation"></select></label>
    <label>Tempo in BPM<input type="number" min="20" max="400" step="any" id="tempo" required value="${(rhythm.bpm||96).toFixed(1)}"></label>
    <div class="row"><button type="button" class="btn" id="tap">Tap tempo</button><button type="button" class="btn" id="mark">Mark sam now</button></div>
    <output id="alignment"></output>
    <div class="row"><button class="btn" id="auto" type="button">Automatic</button><button class="btn primary">Apply</button></div></form>`)
  function variants(){const v=taals[+$('#cycle').value];$('#variation').innerHTML=options(v.patterns.map(x=>x.name),v===t?manual.variation??rhythm?.variant??0:0)}
  variants();$('#cycle').onchange=variants
  let taps=[],origin=manual.origin,changed=false
  $('#tempo').oninput=()=>changed=true
  $('#tap').onclick=()=>{
    let now=performance.now()
    if(now-taps.at(-1)>3000)taps=[]
    taps.push(now);taps=taps.slice(-8)
    if(taps.length>1){$('#tempo').value=(60000*(taps.length-1)/(now-taps[0])*(p.playing?1/p.rate:1)).toFixed(1);changed=true}
  }
  $('#mark').onclick=()=>{origin=p.position;$('#alignment').textContent='Sam at '+origin.toFixed(2)+' seconds'}
  function finish(){configure();stash();modal.close()}
  $('#auto').onclick=()=>{manual={};finish()}
  $('dialog form').onsubmit=e=>{
    e.preventDefault()
    manual={name:taals[+$('#cycle').value].name,variation:+$('#variation').value,origin,
      sam:manual.sam??rhythm?.sam??original?.sam??0,bpm:changed||!original?.beats?.length?+$('#tempo').value:manual.bpm}
    finish()
  }
}
let demonstration=[],preview,demoToken=0
function clearDemo(){
  demoToken++
  if(!preview)return
  preview=null
  for(const stop of demonstration)stop?.()
  demonstration=[]
  const button=$('[data-act=hear]')
  if(button)button.innerHTML=icon('headphones',17)+'Hear phrase'
  resetView()
}
async function hear(){
  if(preview)return clearDemo()
  p.pause();clearDemo()
  const token=demoToken
  const notes=p.notes.slice(segmentStart,segmentEnd)
  if(!notes.length)return
  const c=context()
  await prewarm(c,p.instrument,notes[0].midi)
  if(token!==demoToken)return
  const start=notes[0].start,when=c.currentTime+.08
  p.time=start
  preview={c,when,start,duration:notes.at(-1).end-start}
  $('[data-act=hear]').innerHTML=icon('pause',17)+'Stop phrase'
  resetView();stash()
  for(const n of notes){
    const pitches=[n.midi,...(p.chords?n.supporting||[]:[])]
    for(const {a,b,shift} of p.spans(n.start,n.end)){
      pitches.forEach((m,i)=>demonstration.push(sound(c,m+shift,(b-a)/p.rate,(i?.36:.85)*p.guideVolume,when+(a-start)/p.rate,p.instrument)))
    }
  }
}
function teachPhrase(){
  const group=p.notes.slice(segmentStart,segmentEnd)
  if(!group.length)return
  const startSource=source,track=current
  const pitches=group.map(n=>n.midi)
  let pos=0
  dialog('Play your version',`<p class="hint">Tap a note, then play its replacement. The timing stays the same.</p>
    <div id="takeLine" class="phrase"></div><div id="takeKeys"></div>
    <div class="row"><button id="undoPhrase" class="btn">Restore original</button><button id="applyPhrase" class="btn primary">Save phrase</button></div>`,'take')
  const kb=mountKeyboard($('#takeKeys'),api,{instrument:p.instrument,tonic:p.playingSa(),
    onNote(m){
      pitches[pos]=m-p.shiftAt(group[pos].start)
      pos=Math.min(pos+1,group.length-1)
      refresh()
    }
  })
  modal.addEventListener('close',()=>kb.destroy(),{once:true})
  function refresh(){
    $('#takeLine').innerHTML=pitches.map((m,i)=>`<button aria-pressed="${i===pos}" class="${i===pos?'lit':''}"><b>${swarName(m,p.saAt(group[i].start))}</b><small>${noteName(m+p.shiftAt(group[i].start))}</small></button>`).join('')
    all('#takeLine button').forEach((el,i)=>el.onclick=()=>{
      pos=i;refresh();sound(context(),pitches[i]+p.shiftAt(group[i].start),.45,.8,context().currentTime,p.instrument)
    })
    kb.set({tonic:p.playingSa(group[pos].start)})
    kb.highlight([pitches[pos]+p.shiftAt(group[pos].start)])
  }
  function save(reset){
    modal.close()
    if(track!==current||source!==startSource)return
    group.forEach((n,i)=>{
      const id=source+':'+n.index
      if(reset)delete edits[id]
      else if(n.midi!==pitches[i])edits[id]={midi:pitches[i],edited:true}
    })
    configure();stash()
  }
  $('#undoPhrase').onclick=()=>save(true)
  $('#applyPhrase').onclick=()=>save(false)
  refresh()
}
function correct(){
  const n=p.notes[atNote()]
  if(!n)return
  p.pause();stash()
  const id=source+':'+n.index
  let midi=n.midi
  dialog('Correct this note',`<p class="hint">${stamp(n.start)} · Changes are saved for this recording.</p>
   <div class="stepper"><button class="btn" id="down">−</button><strong></strong><button class="btn" id="up">+</button></div>
   <div class="row"><button class="btn" id="lower">− Octave</button><button class="btn" id="higher">+ Octave</button></div>
   <button id="teach" class="btn">Play a replacement phrase</button>
   <div class="row"><button class="btn" id="undo">Reset</button><button class="btn primary" id="apply">Save note</button></div>`)
  const show=()=>$('.stepper strong').textContent=noteName(midi+p.shiftAt(n.start))+' · '+swarName(midi,p.saAt(n.start))
  show()
  for(const [name,d] of Object.entries({down:-1,up:1,lower:-12,higher:12}))$('#'+name).onclick=()=>{
    midi=clamp(midi+d,24,96);show();sound(context(),midi+p.shiftAt(n.start),.55,.75,context().currentTime,p.instrument)
  }
  const done=()=>{configure();stash();modal.close()}
  $('#teach').onclick=teachPhrase
  $('#apply').onclick=()=>{edits[id]={midi,edited:true};done()}
  $('#undo').onclick=()=>{delete edits[id];done()}
}
function guide(){
  dialog('Guide keys',`<p class="hint" id="analysisEngine">${esc(engineDescription(shown,current?.id==='demo'&&source===-1))}</p>
    <label>Instrument<select id="guide">${options(instruments,instruments.indexOf(p.instrument))}</select></label>
    <label class="row check"><input type="checkbox" id="chords" ${p.chords?'checked':''}> Include detected supporting notes</label>
    <p class="hint">Essential keeps longer notes. Playable keeps clear turns and brings uncertain octave jumps closer. Full range keeps the detected octaves. Both leave the recording untouched. Expressive includes short passing notes.</p>
    <button class="btn primary" data-act="close">Done</button>`)
  $('#guide').onchange=e=>{p.instrument=instruments[+e.target.value];keyboard?.set({instrument:p.instrument});p.refreshGuide()}
  $('#chords').onchange=e=>{p.chords=e.target.checked;p.refreshGuide();resetView()}
}
function speed(){
  dialog('Playback speed',`<div class="choices">${[.5,.65,.75,.8,.9,1,1.1,1.25,1.5,2].map(r=>`<button class="btn" aria-pressed="${p.rate===r}" data-speed="${r}">${r}×</button>`).join('')}</div>`)
  all('[data-speed]').forEach(b=>b.onclick=()=>{const resume=p.active;p.pause();p.rate=+b.dataset.speed;if(resume)p.play();stash();modal.close();drawRoom();drawDock()})
}
const actions={
  add,play:toggle,back:()=>seek(p.position-5),forward:()=>seek(p.position+5),
  close:()=>modal.close(),demo:()=>{modal.close();location.hash='player';demo()},url:urlForm,
  time:()=>timeForm(false),loop:()=>timeForm(true),zoom:()=>{zoom=!zoom;drawRoom()},
  scale,speed,parts,volume:volumes,drumVolume:volumes,options:guide,full:toggleFull,correct,hear,
  drums:async()=>{p.drums=!p.drums;const b=$('[data-act=drums]');b.setAttribute('aria-checked',p.drums);if(p.drums)await prepareTabla(context());p.refreshGuide()},
  taal:chooseRhythm,practise:()=>{if(!rhythm)return toast("Timing is still being analysed.");nextTabla={name:rhythm.taal?.name,variation:rhythm.taal?.patterns[manual.variation??rhythm?.variant??0]?.name,bpm:rhythm.bpm*p.rate,tonic:p.playingSa()};location.hash='tabla'},
  favs:()=>{fav=!fav;library()},manage,
  open:t=>{if(t===current&&!opening){location.hash='player';p.play()}else openTrack(t,null,true)},
  favorite:t=>{
    if(!t)return
    t.fav=!t.fav;if(!t.file)db.put('tracks',t.id,t).catch(()=>toast('Could not save favourite.'))
    if(room==='library')trackList();else drawRoom()
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act],[data-mode],#phrase [data-note]')
  if(!b)return
  const {act,mode,note}=b.dataset
  if(act!=='hear')clearDemo()
  if(mode){
    if(mode==='Guide keys'&&!p.notes.length)return toast('No guide notes yet. Wait for analysis or choose another source.')
    p.mode=mode;p.setLevel();p.refreshGuide();drawDock()
    if(!p.notes.length&&mode!=='Audio')toast('No guide notes available yet.')
  }else if(note!=null){
    const n=p.notes[+note]
    seek(n.start)
    if(!p.playing)sound(context(),n.midi+p.shiftAt(n.start),.45,.8,context().currentTime,p.instrument)
  }else{
    const id=b.closest('[data-track]')?.dataset.track
    actions[act]?.(id?tracks.find(t=>t.id===id):current)
  }
})
async function init(){
  theme();requestAnimationFrame(animate)
  let last
  try{tracks=await db.list();last=await db.read('settings','last')}catch{saved=false;toast('Browser storage unavailable. Keep your original files.')}
  const track=tracks.find(t=>t.id===last)
  if(generation!==0)return
  if(track)await openTrack(track);else await demo()
}
init()
