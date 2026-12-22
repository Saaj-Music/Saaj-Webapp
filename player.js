import {sound,prewarm} from './keys.js'
import {bol,prepareTabla,stopTabla} from './tabla.js'
let ctx
export function context(){
  if(ctx?.state==='closed'){ctx=null;worklet=null}
  ctx ??= new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'})
  if(ctx.state==='suspended'||ctx.state==='interrupted')ctx.resume().catch(()=>{})
  return ctx
}
let worklet
// Prime synchronously from the library tap, before IndexedDB or media I/O
// consumes transient activation. A blocked browser still has a manual retry.
export function unlock(){
  try{context()}catch{}
}
async function deadline(operation,message,ms=8000){
  let timer
  try{
    return await Promise.race([operation,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error(message)),ms)
    })])
  }finally{clearTimeout(timer)}
}
function mediaState(state){
  try{if(navigator.mediaSession)navigator.mediaSession.playbackState=state}catch{}
}
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
export function upper(notes,t,get=x=>x){
  let a=0,b=notes.length
  while(a<b){const m=(a+b)>>1;if(get(notes[m])<=t)a=m+1;else b=m}
  return a
}
export class Player{
  starting=false
  get active(){return this.playing||this.starting}
  time=0; playing=false; nodes=[]; voices=[]; rate=1; shift=0; volume=.86
  guideVolume=.7; drumVolume=.66; mode='Audio'; drums=false; instrument='Harmonium'
  loop=null; stems=[]; gains=[]; solo=-1; notes=[]; hits=[]; serial=0
  sectionsSa=[{start:0,tonic:60}]; fixedSa=null
  saIndex(t){return Math.max(0,upper(this.sectionsSa,t,x=>x.start)-1)}
  saAt(t){return this.sectionsSa[this.saIndex(t)].tonic}
  offsetAt(t){
    // Unwrap adjacent tonics before transposing. C → F → F♯ travels
    // +5 then +1, even though F♯ is a tritone away from the initial Sa.
    const last=this.saIndex(t)
    let offset=0
    for(let i=1;i<=last;i++){
      let d=this.sectionsSa[i].tonic-this.sectionsSa[i-1].tonic
      if(d>6)d-=12
      if(d< -6)d+=12
      offset+=d
    }
    return offset
  }
  shiftAt(t){
    if(this.fixedSa==null)return this.shift
    let d=this.fixedSa-this.sectionsSa[0].tonic-this.offsetAt(t)
    // Stay within the worklet’s two-octave range on very long key walks.
    while(d>24)d-=12
    while(d< -24)d+=12
    return d
  }
  playingSa(t=this.position){return this.fixedSa??(this.saAt(t)+this.shift)}
  schedulePitch(param,end){
    param.setValueAtTime(this.shiftAt(this.time),this.anchor)
    for(const {start} of this.sectionsSa){
      if(start>this.time&&start<end)
        param.setValueAtTime(this.shiftAt(start),this.anchor+(start-this.time)/this.rate)
    }
  }
  // Split a held guide note only at a change in the applied shift.
  spans(from,to){
    const out=[]
    let a=from,shift=this.shiftAt(from)
    if(this.fixedSa!=null)for(let i=this.saIndex(from)+1;i<this.sectionsSa.length;i++){
      const t=this.sectionsSa[i].start
      if(t>=to)break
      const next=this.shiftAt(t)
      if(next===shift)continue
      out.push({a,b:t,shift});a=t;shift=next
    }
    out.push({a,b:to,shift})
    return out
  }
  get duration(){return this.buffer?.duration||0}
  get position(){
    if(!this.playing)return this.time
    return clamp(this.time+Math.max(0,ctx.currentTime-this.anchor)*this.rate,0,this.loop?.[1]??this.duration)
  }
  setLevel(){
    if(!this.bus)return
    this.bus.gain.setTargetAtTime(this.mode==='Guide keys'?0:this.volume,ctx.currentTime,.009)
    this.nodes.forEach(({gain},i)=>gain.gain.setTargetAtTime(this.useParts?(this.solo<0?(this.gains[i].on?this.gains[i].level:0):this.solo===i?this.gains[i].level:0):1,ctx.currentTime,.012))
  }
  stopVoices(){
    this.voices.forEach(v=>v.stop?.());this.voices=[]
    if(ctx)stopTabla(ctx)
  }
  pause(){
    this.time=this.position
    this.playing=false;this.starting=false;this.serial++
    if(this.onState)ctx?.removeEventListener('statechange',this.onState)
    this.onState=null
    clearInterval(this.interval)
    for(const {source,gain} of this.nodes){try{source.stop()}catch{}source.disconnect();gain.disconnect()}
    this.nodes=[];this.stopVoices()
    this.bus?.disconnect();this.bus=null
    this.fx?.disconnect();this.fx=null
    mediaState('paused')
  }
  seek(t){
    let play=this.active
    this.pause()
    this.time=clamp(t,0,this.duration)
    if(this.loop&&(t<this.loop[0]||t>=this.loop[1]))this.loop=null
    if(play)this.play()
  }
  restart(){if(this.active){this.pause();this.play()}}
  async play(){
    if(!this.buffer||this.active)return
    if(this.mode==='Guide keys'&&!this.notes.length){
      this.onError?.('No guide notes yet. Choose Audio to hear the recording.')
      return
    }
    const token=++this.serial
    this.starting=true
    let loadingEffect=false
    try{
      const c=context()
      if(c.state!=='running')await deadline(c.resume(),'Tap Play to enable sound in this browser.',3000)
      if(c.state!=='running')throw Error('Sound was interrupted. Tap Play to resume.')
      if(token!==this.serial)return
      if(this.rate!==1||this.sectionsSa.some(s=>this.shiftAt(s.start)!==0)){
        loadingEffect=true
        worklet??=import('./vendor/SoundTouchNode.js').then(async ({SoundTouchNode})=>{
          await SoundTouchNode.register(c,new URL('./vendor/soundtouch-processor.js',import.meta.url))
          return SoundTouchNode
        })
        let Effect
        const loading=worklet
        try{
          Effect=await deadline(loading,'Could not load the speed and pitch controls.')
        }catch(error){
          if(worklet===loading)worklet=null
          throw error
        }
        if(token!==this.serial)return
        this.fx=new Effect({context:c})
        this.fx.playbackRate.value=this.rate
        this.fx.connect(c.destination)
        loadingEffect=false
      }
      if(this.mode!=='Audio')await deadline(prewarm(c,this.instrument,this.notes[0]?.midi||60),'Guide sounds are still loading. Tap Play again.')
      if(token!==this.serial)return
      if(this.drums)await deadline(prepareTabla(c),'Tabla sounds are still loading. Tap Play again.')
      if(token!==this.serial)return
      if(c.state!=='running')throw Error('Sound was interrupted. Tap Play to resume.')
      this.onState=()=>{
        if(this.serial===token&&c.state!=='running'){
          this.pause()
          this.onError?.('Sound was interrupted. Tap Play to resume.')
        }
      }
      c.addEventListener('statechange',this.onState)
      this.bus=c.createGain()
      this.bus.connect(this.fx??c.destination)
      const end=this.loop?.[1]??this.duration
      if(this.time>=end-.005||this.time<(this.loop?.[0]??0))this.time=this.loop?.[0]??0
      this.anchor=c.currentTime+.035
      if(this.fx)this.schedulePitch(this.fx.pitchSemitones,end)
      this.bus.gain.value=this.mode==='Guide keys'?0:this.volume
      for(const {buffer} of (this.useParts?this.stems:[this])){
        let source=c.createBufferSource(),gain=c.createGain()
        source.buffer=buffer;source.playbackRate.value=this.rate
        source.connect(gain).connect(this.bus)
        gain.gain.value=0
        this.nodes.push({source,gain})
        source.start(this.anchor,this.time,end-this.time)
      }
      this.setLevel()
      this.starting=false;this.playing=true
      this.scheduleFrom(this.time)
      this.tick()
      this.interval=setInterval(()=>this.tick(),35)
      mediaState('playing')
    }catch(error){
      if(token!==this.serial)return
      this.pause()
      this.onError?.(loadingEffect?'This browser could not change pitch or speed. Try HTTPS or reset both controls.':error.message)
    }
  }
  scheduleFrom(t){
    this.noteIndex=upper(this.notes,t,n=>n.end)
    this.beatIndex=upper(this.hits,t-.025,n=>n.time)
  }
  refreshGuide(){
    if(!this.playing)return
    this.stopVoices();this.scheduleFrom(this.position);this.tick()
  }
  tick(){
    if(!this.playing)return
    const now=this.position,limit=this.loop?.[1]??this.duration
    if(now>=limit-.001){
      this.pause()
      if(this.loop){this.time=this.loop[0];this.play()}
      return
    }
    const until=Math.min(limit,now+.25*this.rate)
    this.voices=this.voices.filter(v=>v.end>ctx.currentTime)
    while(this.noteIndex<this.notes.length&&this.notes[this.noteIndex].start<until){
      const n=this.notes[this.noteIndex++]
      if(this.mode==='Audio'||n.end<=now)continue
      const start=Math.max(now,n.start)
      const keys=[n.midi,...(this.chords?n.supporting||[]:[])]
      for(const {a,b,shift} of this.spans(start,Math.min(limit,n.end))){
        const when=this.anchor+(a-this.time)/this.rate,length=(b-a)/this.rate
        keys.forEach((key,i)=>{
          const stop=sound(ctx,key+shift,length,(i?.36:.85)*this.guideVolume,when,this.instrument)
          this.voices.push({stop,end:when+length+.2})
        })
      }
    }
    while(this.beatIndex<this.hits.length&&this.hits[this.beatIndex].time<until){
      const h=this.hits[this.beatIndex++]
      if(this.drums&&h.time>=now-.045)bol(ctx,h.bol,this.anchor+(h.time-this.time)/this.rate,this.drumVolume,this.playingSa(h.time),h.duration/this.rate)
    }
  }
}
