import {sound,noteName,prewarm} from './keys.js'
import {presets,hz,midiOf,cents,closestString,pitch} from './tuner-pitch.js'

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi))
const pitchClasses=Array.from({length:12},(_,i)=>noteName(60+i).slice(0,-1))
const opts=list=>list.map(s=>'<option>'+s+'</option>').join('')

export function mountTuner(el,api) {
  const root=document.createElement('section')
  root.className='vt-room'
  root.innerHTML=`
    <div class="vt-tools">
      <label>Instrument<select name="instrument">${opts(Object.keys(presets))}</select></label>
      <div class="vt-settings"></div>
      <label>Concert A<select name="a4">${opts(Array.from({length:31},(_,i)=>425+i+' Hz'))}</select></label>
    </div>
    <div class="vt-strings"></div>
    <div class="vt-dial">
      <div class="vt-pair"><span data-actual>— Hz</span><span data-goal></span></div>
      <div class="vt-note" data-name></div>
      <div class="vt-live" role="status" aria-live="polite" data-status></div>
      <div class="vt-graph">
        <span>+50</span><span>0</span><span>−50</span>
        <svg viewBox="0 0 600 170" preserveAspectRatio="none" aria-hidden="true">
          <path class="vt-guides" d="M0 8 H600 M0 46.5 H600 M0 123.5 H600 M0 162 H600"/>
          <path class="vt-zero" d="M0 85 H600"/>
          <path class="vt-trail" d=""/>
        </svg>
        <div class="vt-point" hidden></div>
      </div>
      <div class="vt-cents">Deviation in cents</div>
      <div class="vt-actions">
        <button type="button" class="btn" data-hear>Hear reference</button>
        <button type="button" class="btn primary" data-listen>Start listening</button>
      </div>
    </div>
    <div class="vt-extra"></div>
    <p class="vt-help"></p>`
  el.replaceChildren(root)
  const q=sel=>root.querySelector(sel)
  const instrument=q('[name=instrument]'),a4=q('[name=a4]'),settings=q('.vt-settings')
  const status=q('[data-status]'), name=q('[data-name]'),goal=q('[data-goal]'),actual=q('[data-actual]')
  const point=q('.vt-point'),trail=q('.vt-trail'),dial=q('.vt-dial')
  const listen=q('[data-listen]'),hear=q('[data-hear]'),help=q('.vt-help')
  a4.selectedIndex=15
  const current=typeof api.tonic==='function'?api.tonic():api.tonic
  let sa=Math.round(current??60)%12, swar=0, drum='Dayan', register='Auto'
  let index=0, locked=null, chromatic=null, a=440, bayan=100
  let stream, source, analyser, samples, timer, generation=0, destroyed=false, pending=false
  let reading=null, stable=[], history=[], lastGood=0, drumRoot=null
  let matching=false, offset=0, readySa=null, holding=[], attackTime=-Infinity, ringLocked=false, previousLevel=0
  let reference=null, skipUntil=0, referenceTimer, referenceId=0
  const isDrum=()=>instrument.value==='Tabla'
  const voice=()=>isDrum()?drum:instrument.value==='Chromatic'?'Piano':instrument.value
  const strings=()=>Object.values(presets[instrument.value])[index] || []
  function mode() {
    if (matching) return 'chromatic'
    if (isDrum()) return drum.toLowerCase()
    if (strings().length) return 'string'
    return instrument.value==='Harmonium'?'reed':'chromatic'
  }
  const octaves=()=>[2,3,4,5].map(o=>12*(o+1)+(sa+swar)%12).filter(n=>hz(n,a)>=120&&hz(n,a)<=500)
  function target() {
    if(matching)return reading?midiOf(reading,a):60+sa
    if(isDrum()){
      if(drum==='Bayan')return midiOf(bayan,a)
      return (register==='Auto'?closestString(octaves(),drumRoot || hz(60,a),a):Number(register))+offset/100
    }
    if(strings().length) return locked ?? (reading?closestString(strings(),reading,a):strings()[0])
    return chromatic ?? (reading?Math.round(midiOf(reading,a)):69)
  }
  function paint() {
    const note=matching ? Math.round(target()):target()
    const f=hz(note,a), delta=reading?cents(reading,f):0
    const auto=!isDrum() && (strings().length?locked==null:chromatic==null)
    const idle=(auto || matching) && !reading
    name.textContent=idle?'—':noteName(note)
    actual.textContent=reading?reading.toFixed(1)+' Hz':'— Hz'
    goal.textContent=matching ? 'Finding Sa' : idle?'Auto detect':'Target '+f.toFixed(1)+' Hz'
    const tuned=reading && !matching && Math.abs(delta)<=(isDrum()?6:3)
    dial.classList.toggle('vt-in',!!tuned)
    let text='Ready when you are'
    if(reference)text='Playing '+noteName(note)+' · '+f.toFixed(1)+' Hz'
    else if (matching && stream)text=readySa?'Sa found · '+readySa.toFixed(1)+' Hz':'Hold a steady Sa'
    else if (reading && Math.abs(delta)>(isDrum()?100:150)) text='Check target note'
    else if (reading) text=tuned?'In tune':delta<0?'Too low · tune up ↑':'Too high · tune down ↓'
    else if (stream) text=isDrum()?'Waiting for a clear strike':'Listening for a note'
    else if (pending) text='Requesting microphone'
    if (status.textContent!==text)status.textContent=text
    q('.vt-cents').textContent=matching?'Keep the line steady':reading ? (Math.abs(delta)<.05?'':delta>=0?'+':'−')+Math.abs(delta).toFixed(1)+' cents':'Deviation in cents'
    hear.hidden=matching
    const use=q('[data-use]')
    if(use)use.disabled=!readySa
    point.hidden=!reading
    if(reading)point.style.top=clamp(50-delta*77/85,4.7,95.3)+'%'
    const keys=root.querySelectorAll('[data-string]')
    for (const key of keys) key.classList.toggle('vt-matched',!idle && Number(key.dataset.string)===note)
    hear.textContent=reference?'Stop reference':idle?'Hear '+noteName(note):'Hear reference'
    listen.textContent=pending?'Cancel':stream?'Stop listening':'Start listening'
  }
  function reset() {
    stable=[]
    history=[]
    reading=null
    readySa=null;holding=[]
    attackTime=-Infinity;ringLocked=false;previousLevel=0
    trail.setAttribute('d','')
    paint()
  }
  function stopReference() {
    referenceId++
    clearTimeout(referenceTimer)
    if(reference)reference()
    reference=null
    skipUntil=performance.now()+350
    paint()
  }
  function setup() {
    stopReference()
    const list=strings()
    const buttons=q('.vt-strings')
    buttons.replaceChildren()
    settings.innerHTML=''
    const extra=q('.vt-extra')
    extra.replaceChildren()
    if (isDrum()) {
      settings.innerHTML='<label>Drum<select name="drum"><option>Dayan</option><option>Bayan</option></select></label>'
      if(drum==='Dayan') {
        settings.insertAdjacentHTML('beforeend',`<label>Sa<select name="sa">${opts(pitchClasses)}</select></label>
          <label>Tune to<select name="swar">${opts(['Sa','Ma','Pa'])}</select></label>
          <label>Register<select name="octave"><option>Auto</option>${octaves().map(n=>'<option value="'+n+'">'+noteName(n)+'</option>').join('')}</select></label>`)
        q('[name=sa]').selectedIndex=sa
        q('[name=swar]').selectedIndex=[0,5,7].indexOf(swar)
        if(!octaves().includes(+register))register='Auto'
        q('[name=octave]').value=register
        if(matching){
          extra.innerHTML='<button type="button" class="btn" data-cancel>Cancel</button><button type="button" class="btn primary" data-use>Use as Sa</button>'
          q('[data-cancel]').onclick=()=>{matching=false;setup()}
          q('[data-use]').onclick=()=>{
            if (!readySa)return
            const key=midiOf(readySa,a)
            sa=Math.round(key)%12
            offset=100*(key-Math.round(key))
            register='Auto';drumRoot=null;matching=false
            setup()
          }
        }else{
          extra.innerHTML='<button type="button" class="btn" data-match>Listen for Sa</button>' +
            (offset?'<button type="button" class="btn" data-clear>Clear '+(offset>0?'+':'')+offset.toFixed(1)+' cents</button>':'')
          q('[data-match]').onclick=()=>{matching=true;setup();if(!stream&&!pending)start()}
          if(offset)q('[data-clear]').onclick=()=>{offset=0;setup()}
        }
        help.textContent=matching?'Hum the tonic or play a single held key until the pitch settles.': 'Choose the singer’s Sa. Play a ringing Na or Tin and let it decay. Auto finds the closest register after repeated strikes.'
      } else {
        settings.insertAdjacentHTML('beforeend',`<label>Target Hz<input name="bayan" type="number" min="35" max="195" step=".1" value="${bayan}"></label>`)
        help.textContent='Choose a reference for the bass drum. Strike an open Ge with your palm relaxed. Pressure changes the pitch.'
      }
      q('[name=drum]').value=drum
    } else if(list.length) {
      settings.innerHTML='<label>Tuning<select name="preset">'+opts(Object.keys(presets[instrument.value]))+'</select></label>'
      q('[name=preset]').selectedIndex=index
      buttons.innerHTML='<button type="button" class="btn" data-auto aria-pressed="'+(locked==null)+'">Auto</button>'+
        list.map((n,i)=>`<button type="button" class="btn" aria-pressed="${locked===n}" data-string="${n}"><small>${list.length-i}</small>${noteName(n)}</button>`).join('')
      help.textContent='Play one open string at a time. Choose a string to keep its target fixed.'
    } else {
      settings.innerHTML='<label>Note<select name="note"><option>Auto</option>'+opts(Array.from({length:76},(_,i)=>noteName(i+21)))+'</select></label>'
      q('[name=note]').selectedIndex=chromatic==null?0:chromatic-20
      help.textContent='Play one clear note. Auto follows the nearest chromatic pitch. Select a note to lock the target.'
    }
    reset()
  }
  q('.vt-strings').onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    locked=b.dataset.string?Number(b.dataset.string):null
    setup()
    q(locked?'[data-string="'+locked+'"]':'[data-auto]').focus({preventScroll:true})
  }
  root.onchange=e=>{
    const c=e.target
    matching=false
    switch(c.name){
      case 'instrument': index=0; locked=chromatic=null; break
      case 'sa':offset=0;sa=c.selectedIndex;register='Auto';break
      case 'swar':swar=[0,5,7][c.selectedIndex];register='Auto';break
      case 'drum':drum=c.value;break
      case 'bayan':bayan=clamp(Number(c.value)||100,35,195);break
      case 'a4':offset=0;a=425+c.selectedIndex;break
      case 'note':chromatic=c.selectedIndex?20+c.selectedIndex:null;break
      case 'preset':index=c.selectedIndex;locked=null;break
      case 'octave':register=c.value;break
    }
    drumRoot=null
    setup()
    q('[name='+c.name+']')?.focus({preventScroll:true})
  }
  function measure() {
    const now=performance.now()
    if (!analyser || reference || now<skipUntil) return
    analyser.getFloatTimeDomainData(samples)
    const drumMode=isDrum()&&!matching
    // Recognise separate drum attacks and keep a late, fading partial from
    // replacing the accepted pitch for that stroke.
    const rate=analyser.context.sampleRate
    let level=0
    const size=Math.round(.045*rate)
    for(let i=samples.length-size;i<samples.length;i++)level+=samples[i]*samples[i]
    level=Math.sqrt(level/size)
    if(drumMode && now-attackTime>175 && level>Math.max(.000035,1.7*previousLevel)){
      attackTime=now;ringLocked=false;stable=[];reading=null
    }
    previousLevel=level
    const age=now-attackTime
    const unvoiced=drumMode && (age<80 || age>710 || ringLocked)
    const estimate=unvoiced ? null : pitch(samples,rate,mode())
    if(estimate && estimate.confidence>.55){
      if(stable.length && Math.abs(cents(estimate.hz,stable.at(-1)))>45)stable=[]
      stable.push(estimate.hz)
      if(stable.length>5)stable.shift()
      if(stable.length>=(drumMode && !estimate.isolated ? 2:3)){
        const sorted=[...stable].sort((x,y)=>x-y)
        const mid=sorted[Math.floor(sorted.length/2)]
        const group=sorted.filter(f=>Math.abs(cents(f,mid))<=(drumMode?25:16))
        if(group.length*2>stable.length){
          reading=Math.exp(group.reduce((sum,f)=>sum+Math.log(f),0)/group.length)
          lastGood=now
          if(mode()==='dayan')drumRoot=reading
          if(drumMode)ringLocked=true
        }
      }
    } else stable=[]
    if(now-lastGood>(drumMode?2400:620))reading=null
    if(matching){
      if(reading && now-lastGood<100) {
        holding.push(reading)
        if(holding.length>9)holding.shift()
        if(holding.length===9 && cents(Math.max(...holding),Math.min(...holding))<24) {
          readySa=holding.reduce((sum,f)=>sum+f,0)/holding.length
        }
      }else holding=[]
    }
    const delta=reading && now-lastGood<(drumMode?600:150) ? cents(reading,hz(matching?Math.round(target()):target(),a)) : null
    history.push(delta)
    if(history.length>100)history.shift()
    let d='',line=false
    for(const [i,y] of history.entries()) {
      if(y!=null) d+=(line?' L':' M')+((i+100-history.length)*6)+' '+clamp(85-1.54*y,8,162).toFixed(1)
      line=y!=null
    }
    trail.setAttribute('d',d)
    paint()
  }
  function stop() {
    generation++; pending=false
    clearInterval(timer)
    source?.disconnect()
    analyser?.disconnect()
    stream?.getTracks().forEach(track=>track.stop())
    source=analyser=samples=stream=null
    reset()
  }
  async function start() {
    const token=++generation
    if (!navigator.mediaDevices?.getUserMedia) {
      api.toast('Microphone access requires HTTPS or localhost and a supported browser.')
      return
    }
    try {
      api.pause()
      stopReference()
      pending=true;paint()
      const ctx=api.context()
      if(ctx.state==='suspended') await ctx.resume()
      if(token!==generation)return
      const mic=await navigator.mediaDevices.getUserMedia({audio:{autoGainControl:false,noiseSuppression:false,echoCancellation:false,channelCount:1}})
      if(destroyed || token!==generation){
        mic.getTracks().forEach(t=>t.stop());return
      }
      pending=false
      stream=mic
      source=ctx.createMediaStreamSource(mic)
      analyser=ctx.createAnalyser()
      analyser.fftSize=Math.min(32768,2**Math.ceil(Math.log2(ctx.sampleRate*.18)))
      samples=new Float32Array(analyser.fftSize)
      source.connect(analyser)
      mic.getAudioTracks()[0].onended=()=>{if(stream===mic)stop()}
      timer=setInterval(measure,45)
      paint()
    } catch (err) {
      if(token!==generation)return
      stop()
      api.toast(err.name==='NotAllowedError'?'Allow microphone access in your browser to start tuning.':'Microphone unavailable. Check your input device and try again.')
    }
  }
  listen.onclick=()=>pending || stream?stop():start()
  hear.onclick=async()=>{
    if(reference)return stopReference()
    const note=target(), key=midiOf(hz(note,a)), soundName=voice()
    const token=++referenceId
    api.pause()
    const ctx=api.context()
    reference=()=>{}
    paint()
    const buffer=await prewarm(ctx,soundName,key)
    if(destroyed || token!==referenceId)return
    if (!buffer) {
      stopReference()
      api.toast('Could not load the reference sound.')
      return
    }
    const stops=(isDrum()?[0,.63,1.26]:[0]).map(offset=>sound(ctx,key,1.65,.85,ctx.currentTime+offset,soundName))
    reference=()=>stops.forEach(fn=>fn())
    referenceTimer=setTimeout(stopReference,2040)
  }
  function hide(){if(document.hidden){stop();stopReference()}}
  // The global recording dialog and the tuner must not own the mic together.
  const dialog = document.getElementById('modal')
  const watch = new MutationObserver(()=>{
    if(dialog.open && (stream || pending || reference)){stop();stopReference()}
  })
  if(dialog)watch.observe(dialog,{attributes:true,attributeFilter:['open']})
  window.addEventListener('pagehide',stop)
  document.addEventListener('visibilitychange',hide)
  setup()
  function cleanup(){
    destroyed=true
    watch.disconnect()
    window.removeEventListener('pagehide',stop)
    document.removeEventListener('visibilitychange',hide)
    stop()
    stopReference()
    root.remove()
  }
  cleanup.pause = ()=>{stop();stopReference()}
  return cleanup
}
