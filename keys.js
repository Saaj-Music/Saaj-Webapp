// Lazy recorded-note bank. See assets/keys/Credits.txt for sources and licences.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const mod = x => ((x % 12) + 12) % 12
const pitchNames = ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B']
const swars = ['Sa','re','Re','ga','Ga','Ma','Mā','Pa','dha','Dha','ni','Ni']
export const noteName = midi => pitchNames[mod(Math.round(midi))] + (Math.floor(Math.round(midi) / 12) - 1)
export const swarName = (midi, tonic = 60) => swars[mod(Math.round(midi - tonic))]

const bank = {
  Harmonium: [36,39,42,45,...Array.from({length:25}, (_,i) => 48+i),74],
  Piano: [36,40,44,48,52,56,60,64,68,72,76,80,84],
  Guitar: [38,40,45,50,55,59,64,67,72],
  Violin: [55,60,64,69,76],
  Cello: [36,43,50,57],
  Ukulele: [60,64,67,69],
  Bass: [25,28,34,37,40,43]
}
export const instruments = Object.keys(bank)
bank.Dayan = [69 + 12*Math.log2(251.1/440)]
bank.Bayan = [69 + 12*Math.log2(100.8/440)]
const voiceFor = name => Object.keys(bank).find(v => v.toLowerCase() === String(name).toLowerCase()) || 'Harmonium'
const nearest = (midi, range) => range.reduce((a,b) => Math.abs(midi-b)<Math.abs(midi-a) ? b : a)
const caches = new WeakMap()

function storeFor(ctx) {
  if (!caches.has(ctx)) caches.set(ctx, new Map())
  return caches.get(ctx)
}
function pathFor(voice, root) {
  const name = voice === 'Dayan' ? 'tabla_na' : voice === 'Bayan' ? 'tabla_ge'
    : (voice === 'Harmonium' ? 'vaja' : voice.toLowerCase()) + '_' + root
  return new URL('./assets/keys/' + name + '.wav', import.meta.url)
}

function load(ctx, voice, root) {
  const cache = storeFor(ctx)
  const key = voice + root
  if (cache.has(key)) return cache.get(key)
  const entry = {}
  entry.ready = fetch(pathFor(voice,root))
    .then(r => {
      if (!r.ok) throw new Error('Unable to load ' + voice)
      return r.arrayBuffer()
    })
    .then(bytes => ctx.decodeAudioData(bytes))
    .then(buffer => (entry.buffer = buffer))
    .catch(() => { cache.delete(key); return null })
  cache.set(key,entry)
  return entry
}

export function prewarm(ctx, instrument = 'Harmonium', midi = 60) {
  const voice = voiceFor(instrument)
  return load(ctx, voice, nearest(midi, bank[voice])).ready
}

// "when" is an absolute Web Audio clock time, so guide notes and lehra
// stay aligned with the original recording even when decoding finishes late.
export function sound(ctx, midi, durationSec = .45, velocity = .8, when = ctx.currentTime, instrument = 'Harmonium') {
  if (!Number.isFinite(midi) || !(durationSec > 0) || !(velocity > 0)) return () => {}
  const voice = voiceFor(instrument)
  const root = nearest(midi,bank[voice])
  const entry = load(ctx,voice,root)
  let source, gain, stopped = false
  const release = voice === 'Harmonium' ? .065 : voice === 'Piano' || voice === 'Guitar' ? .22 : .10
  const amplitude = clamp(velocity,0,1) * (voice === 'Harmonium' ? .48 : .56)
  const play = (buf, pitch) => {
    if (stopped || !buf || ctx.state === 'closed') return
    const start = Math.max(ctx.currentTime,when)
    const end = when + durationSec
    if (end <= start) return
    source = ctx.createBufferSource()
    source.buffer = buf
    source.playbackRate.value = 2 ** ((midi-pitch)/12)
    // The native recorded reed bank has a crossfaded loop at exactly 1s.
    if (voice === 'Harmonium') {
      source.loop = true
      source.loopStart = 1
      source.loopEnd = buf.duration
    }
    gain = ctx.createGain()
    source.connect(gain).connect(ctx.destination)
    gain.gain.setValueAtTime(0,start)
    gain.gain.linearRampToValueAtTime(amplitude,start+Math.min(.006,(end-start)/2))
    source.start(start)
    if (Number.isFinite(end)) {
      gain.gain.setValueAtTime(amplitude,end)
      gain.gain.linearRampToValueAtTime(0,end+release)
      source.stop(end+release+.01)
    }
    source.onended = () => { source.disconnect(); gain.disconnect(); source = null }
  }
  if (entry.buffer) play(entry.buffer,root)
  else {
    const ready = bank[voice].filter(m => storeFor(ctx).get(voice+m)?.buffer)
    if (ready.length && when <= ctx.currentTime + .03) {
      const m = nearest(midi,ready)
      play(storeFor(ctx).get(voice+m).buffer,m)
    } else entry.ready.then(buf => play(buf,root))
  }
  return () => {
    if (stopped) return
    stopped = true
    if (!source) return
    const now = ctx.currentTime
    if (now < when) { source.stop(now); return }
    gain.gain.cancelScheduledValues(now)
    gain.gain.setTargetAtTime(0, now, release/5)
    source.stop(now+release)
  }
}

const shortcuts = ['a','w','s','e','d','f','t','g','y','h','u','j','k','o','l','p',';']
const whitePitch = [0,2,4,5,7,9,11]
function inputTarget(target) {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('select,input,textarea,dialog,[role="slider"]'))
}

export function mountKeyboard(el, api, options = {}) {
  const o = {tonic:60,instrument:'Harmonium',label:'Both',volume:.85,octaves:'auto',autoFollow:true,...options}
  const host = document.createElement('div')
  host.className = 'vk-instrument'
  host.innerHTML = `
    <div class="vk-range">
      <button type="button" data-oct="-1" aria-label="Lower keyboard one octave">− <span>Octave</span></button>
      <button type="button" data-home title="Return to the current register"><span></span></button>
      <button type="button" data-oct="1" aria-label="Raise keyboard one octave"><span>Octave</span> +</button>
    </div>
    <div class="vk-bed" role="group" aria-label="Playable keyboard"></div>`
  el.replaceChildren(host)
  const bed = host.querySelector('.vk-bed')
  const pins = host.querySelectorAll('[data-oct]')
  const home = host.querySelector('[data-home]')
  const controller = new AbortController()
  const listen = (target,event,handler) => target.addEventListener(event,handler,{signal:controller.signal})
  const assigned = new Map()
  let start, count, manual = false, guides = [], pending = false
  let sustained = [], generation = 0

  const context = () => {
    const ctx = api.context()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    return ctx
  }
  function warm() {
    const ctx = api.context()
    const cycle = ++generation
    const mids = [start + 12 * Math.floor((count-1)/2), start+12*Math.floor(count/2)+4]
    const voice = voiceFor(o.instrument)
    const roots = bank[voice].filter(root=>root>=start-1 && root<=start+count*12+1)
    // A few quick anchors first, then two requests at a time.
    const queue = Array.from(new Set([...mids, ...roots]))
    async function next() {
      while (cycle === generation && queue.length) {
        if (!await prewarm(ctx,voice,queue.shift())) {
          if (cycle===generation && !bank[voice].some(m=>storeFor(ctx).get(voice+m)?.buffer)) {
            api.toast?.('Instrument samples unavailable. Check your connection and try again.')
            generation++
          }
          break
        }
      }
    }
    next()
    next()
  }
  function paint() {
    const held = new Set([...assigned.values()].map(v=>v.midi))
    for (const button of bed.children) {
      const midi = Number(button.dataset.midi)
      button.classList.toggle('vk-played',held.has(midi))
      button.classList.toggle('vk-guide',guides.includes(midi))
    }
  }
  function press(id,midi) {
    if (assigned.get(id)?.midi === midi) return
    release(id)
    const ctx = context()
    const stop = sound(ctx,midi,Infinity,o.volume,ctx.currentTime,o.instrument)
    assigned.set(id,{midi,stop})
    paint()
    o.onNote?.(midi)
  }
  function release(id) {
    const held = assigned.get(id)
    if (!held) return
    assigned.delete(id)
    if (o.sustain) {
      sustained.push(held.stop)
      if (sustained.length>8) sustained.shift()()
    } else held.stop()
    paint()
    o.onRelease?.(held.midi)
    if (!assigned.size && pending) queueMicrotask(() => { if (pending && !controller.signal.aborted) render() })
  }
  function silence() {
    for (const id of [...assigned.keys()]) release(id)
    sustained.forEach(stop=>stop())
    sustained = []
  }
  const homeMidi = () => {
    const mid = o.autoFollow && guides.length ? guides[0] : o.tonic
    return 12 * (Math.floor(mid/12)-Math.floor(count/2))
  }
  function render(force = false) {
    if (assigned.size) { pending=true; return }
    pending = false
    const w = host.clientWidth
    const next = o.octaves === 'auto' ? w<520 ? 1 : w<840 ? 2 : 3 : clamp(Math.round(o.octaves)||1,1,4)
    const resized = count!==next
    count = next
    const keyWidth = (w-18)/(count*7+1)
    bed.classList.toggle('vk-narrow',keyWidth<31)
    bed.classList.toggle('vk-small',keyWidth<22)
    const outside = guides.length && (guides[0]<start || guides[0]>start+12*count)
    let base = start
    if (start == null || !manual && (resized || (o.autoFollow && outside))) base=homeMidi()
    base=clamp(base,12,120-count*12)
    if (start===base && !force && !resized) {paint();return}
    start=base
    const whites = count*7 + 1
    const unit = 100/whites
    let white = 0
    const keys = []
    for (let i=0; i<=count*12; i++) {
      const midi=start+i, note=noteName(midi), swar=swarName(midi,o.tonic)
      const dark=!whitePitch.includes(mod(midi))
      const left=(white-(dark ? .31 : 0))*unit
      const label = o.label==='Off' ? '' : o.label==='Keys' ? note : swar
      const key = document.createElement('button')
      key.type='button'
      key.className='vk-key '+(dark?'vk-black':'vk-white')+(swar==='Sa'?' vk-tonic':'')
      key.style.left=left+'%'
      key.style.width=(dark ? .62 : 1)*unit+'%'
      key.dataset.midi=midi
      const shortcut=shortcuts[i]
      key.setAttribute('aria-label',swar+' '+note)
      if (shortcut && o.shortcuts!==false) key.setAttribute('aria-keyshortcuts',shortcut)
      key.innerHTML=`<span>${label}</span>${o.label==='Both' ? '<small>'+note+'</small>' : ''}`
      keys.push(key)
      if (!dark) white++
    }
    bed.replaceChildren(...keys)
    pins[0].disabled = start<=12
    pins[1].disabled = start+count*12>=120
    home.firstElementChild.textContent = noteName(start)+' – '+noteName(start+12*count) + (manual?'  ↺':'')
    paint()
    warm()
  }
  function rangeBy(n) {
    silence()
    manual=true
    start+=Math.round(n)*12
    render(true)
  }
  for (const b of pins) listen(b,'click',()=>rangeBy(Number(b.dataset.oct)))
  listen(home,'click',()=>{silence();manual=false;start=undefined;render(true)})
  function hit(e) {
    const key = document.elementFromPoint(e.clientX,e.clientY)?.closest('.vk-key')
    if (key && bed.contains(key)) press(e.pointerId,Number(key.dataset.midi))
    else release(e.pointerId)
  }
  listen(bed,'pointerdown',e=>{
    if (e.button!==0) return
    e.preventDefault()
    bed.setPointerCapture(e.pointerId)
    hit(e)
  })
  listen(bed,'pointermove',e=>{ if (bed.hasPointerCapture(e.pointerId)) hit(e) })
  for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(bed,type,e=>release(e.pointerId))
  listen(bed,'contextmenu',e=>e.preventDefault())
  listen(bed,'click',e=>{
    const key=e.target.closest('.vk-key')
    if (!key || e.detail!==0) return
    const id=Symbol()
    press(id,Number(key.dataset.midi))
    setTimeout(()=>release(id),300)
  })
  listen(window,'keydown',e=>{
    if (o.shortcuts===false || (document.querySelector('dialog[open]') && !host.closest('dialog[open]')) || e.repeat || e.metaKey || e.altKey || e.ctrlKey || inputTarget(e.target) || !host.offsetWidth) return
    const i=shortcuts.indexOf(e.key.toLowerCase())
    if (i<0 || i>12*count) return
    e.preventDefault()
    press(e.code,start+i)
  })
  listen(window,'keyup',e=>release(e.code))
  listen(window,'blur',silence)
  listen(document,'visibilitychange',()=>{ if (document.hidden) silence() })
  const observer = new ResizeObserver(()=>render())
  observer.observe(host)
  render(true)
  return {
    highlight(midis=[]) {
      const next = (Array.isArray(midis)?midis:[midis]).filter(Number.isFinite).map(Math.round)
      if (guides.join()===next.join()) return
      guides=next
      if(!manual && o.autoFollow && guides.length && (guides[0]<start || guides[0]>start+count*12)) render()
      else paint()
    },
    set(changes) {
      silence()
      if ('tonic' in changes && !manual) start=undefined
      Object.assign(o,changes)
      render(true)
    },
    rangeBy,
    silence,
    destroy() {
      controller.abort()
      observer.disconnect()
      generation++
      silence()
      host.remove()
    }
  }
}

const choices = list => list.map(value=>'<option>'+value+'</option>').join('')
export function mountKeys(el,api) {
  const root=document.createElement('section')
  root.className='vk-room'
  const current=typeof api.tonic==='function' ? api.tonic() : api.tonic
  let tonic=60+mod(Math.round(current||60))
  root.innerHTML=`
    <div class="vk-tools">
      <label>Instrument<select name="voice">${choices(instruments)}</select></label>
      <label>Sa<select name="tonic">${choices(pitchNames)}</select></label>
      <label>Labels<select name="labels">${choices(['Both','Swar','Keys','Off'])}</select></label>
      <label>Range<select name="octaves"><option value="auto">Auto</option>
        <option value="1">1 octave</option><option value="2">2 octaves</option><option value="3">3 octaves</option>
      </select></label>
      <button type="button" class="btn" data-expand>Full screen</button>
    </div>
    <div class="vk-readout">
      <div data-swar></div>
      <div data-vk-note></div>
    </div>
    <div class="vk-manual"></div>
    <div class="vk-options">
      <button type="button" class="btn" aria-pressed="false" data-sustain>Sustain</button>
      <button type="button" class="btn" aria-pressed="false" data-drone>Sa + Pa drone</button>
      <button type="button" class="btn" data-scale>Hear scale</button>
      <label>Volume <input type="range" min="0" max="100" value="85" name="volume"></label>
    </div>
    <p class="vk-shortcuts">Play the white keys with <kbd>A S D F G H J K</kbd> and the black keys with <kbd>W E T Y U</kbd>.</p>`
  el.replaceChildren(root)
  const q=sel=>root.querySelector(sel)
  const voice=q('[name=voice]'),volume=q('[name=volume]'),sa=q('[name=tonic]')
  const drone=q('[data-drone]'),sustain=q('[data-sustain]'),scale=q('[data-scale]')
  const down=[]
  sa.selectedIndex=mod(tonic)
  const read=()=>{
    q('[data-swar]').textContent=down.length ? down.map(m=>swarName(m,tonic)).join(' · ') : 'Sa'
    q('[data-vk-note]').textContent=down.length ? down.map(noteName).join(' · ') : noteName(tonic)
  }
  const keyboard=mountKeyboard(q('.vk-manual'),api,{
    tonic,
    onNote(m) {down.push(m);read()},
    onRelease(m) {const i=down.indexOf(m); if(i>=0)down.splice(i,1);read()}
  })
  read()
  let droneNotes=[], scaleNotes=[], timers=[]
  const stopDrone=()=>{
    droneNotes.splice(0).forEach(stop=>stop())
    drone.setAttribute('aria-pressed','false')
  }
  const beginDrone=()=>{
    stopDrone()
    const ctx=api.context()
    droneNotes=[tonic-12,tonic-5].map(m=>sound(ctx,m,Infinity,.0028*Number(volume.value),ctx.currentTime))
    drone.setAttribute('aria-pressed','true')
  }
  const stopScale=()=>{
    scaleNotes.splice(0).forEach(stop=>stop())
    timers.splice(0).forEach(clearTimeout)
    keyboard.highlight([])
    scale.textContent='Hear scale'
  }
  function update() {
    stopScale()
    tonic=60+sa.selectedIndex
    keyboard.set({tonic,instrument:voice.value,volume:Number(volume.value)/100,
      label:q('[name=labels]').value,octaves:q('[name=octaves]').value,sustain:sustain.getAttribute('aria-pressed')==='true'})
    if (droneNotes.length) beginDrone()
    read()
  }
  for (const control of root.querySelectorAll('select,input')) control.onchange=update
  drone.onclick=()=>droneNotes.length ? stopDrone() : beginDrone()
  sustain.onclick=()=>{
    sustain.setAttribute('aria-pressed',String(sustain.getAttribute('aria-pressed')!=='true'))
    update()
  }
  scale.onclick=()=>{
    if(scaleNotes.length) return stopScale()
    const ctx=api.context(),when=ctx.currentTime+.09
    scale.textContent='Stop scale'
    const line=[0,2,4,5,7,9,11,12,11,9,7,5,4,2,0]
    for (const [i,n] of line.entries()) {
      scaleNotes.push(sound(ctx,tonic+n,.38,+volume.value/100,when+i*.42,voice.value))
      timers.push(setTimeout(()=>keyboard.highlight([tonic+n]),90+i*420))
    }
    timers.push(setTimeout(stopScale,90+line.length*420))
  }
  const expand=q('[data-expand]')
  const oldOverflow=document.body.style.overflow
  const oldParent=root.parentElement
  function full(open) {
    if (open===root.classList.contains('vk-full')) return
    // Moving to body prevents an animated page's stacking context from
    // clipping the keyboard, especially on rotated mobile screens.
    const destination=open ? document.body : oldParent
    destination.append(root)
    root.classList.toggle('vk-full',open)
    expand.textContent=open?'Close':'Full screen'
    document.body.style.overflow=open?'hidden':oldOverflow
    expand.focus({preventScroll:true})
  }
  function escape(e){
    if(!root.classList.contains('vk-full'))return
    if(e.key==='Escape') full(false)
    if(e.key==='Tab'){
      const items=root.querySelectorAll('button:not(:disabled),select,input')
      const first=items[0],last=items[items.length-1]
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus()}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus()}
    }
  }
  function pause(){stopDrone();stopScale();keyboard.silence()}
  function hide(){if(document.hidden)pause()}
  expand.onclick=()=>full(!root.classList.contains('vk-full'))
  document.addEventListener('keydown',escape)
  document.addEventListener('visibilitychange',hide)
  function cleanup() {
    document.removeEventListener('keydown',escape)
    document.removeEventListener('visibilitychange',hide)
    stopDrone();stopScale()
    if (root.classList.contains('vk-full'))full(false)
    keyboard.destroy()
    root.remove()
  }
  cleanup.pause = pause
  return cleanup
}
