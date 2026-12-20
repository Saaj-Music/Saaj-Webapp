import {sound,prewarm} from './keys.js'
import {bol,prepareTabla,stopTabla} from './tabla.js'
let ctx
export function context(){
  ctx ??= new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'})
  if(ctx.state==='suspended')ctx.resume().catch(()=>{})
  return ctx
}
let worklet
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
export function upper(notes,t,get=x=>x){
  let a=0,b=notes.length
  while(a<b){const m=(a+b)>>1;if(get(notes[m])<=t)a=m+1;else b=m}
  return a
}
export class Player{
  time=0; playing=false; nodes=[]; voices=[]; rate=1; shift=0; volume=.86
  guideVolume=.7; drumVolume=.66; mode='Audio'; drums=false; instrument='Harmonium'
  loop=null; stems=[]; gains=[]; solo=-1; notes=[]; hits=[]; serial=0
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
    this.playing=false;this.serial++
    clearInterval(this.interval)
    for(const {source,gain} of this.nodes){try{source.stop()}catch{}source.disconnect();gain.disconnect()}
    this.nodes=[];this.stopVoices()
    this.bus?.disconnect();this.bus=null
    this.fx?.disconnect();this.fx=null
    if(navigator.mediaSession) navigator.mediaSession.playbackState='paused'
  }
  seek(t){
    let play=this.playing
    this.pause()
    this.time=clamp(t,0,this.duration)
    if(this.loop&&(t<this.loop[0]||t>=this.loop[1]))this.loop=null
    if(play)this.play()
  }
  restart(){if(this.playing){this.pause();this.play()}}
  async play(){
    if(!this.buffer||this.playing)return
    let c=context(),token=++this.serial
    try{
      await c.resume()
      if(token!==this.serial)return
      if(this.rate!==1||this.shift!==0){
        worklet??=import('./vendor/SoundTouchNode.js').then(async ({SoundTouchNode})=>{
          await SoundTouchNode.register(c,new URL('./vendor/soundtouch-processor.js',import.meta.url))
          return SoundTouchNode
        })
        const Effect=await worklet
        if(token!==this.serial)return
        this.fx=new Effect({context:c})
        this.fx.playbackRate.value=this.rate
        this.fx.pitchSemitones.value=this.shift
        this.fx.connect(c.destination)
      }
      if(this.mode!=='Audio')await prewarm(c,this.instrument,this.notes[0]?.midi||60)
      if(this.drums)await prepareTabla(c)
      if(token!==this.serial)return
      this.bus=c.createGain()
      this.bus.connect(this.fx??c.destination)
      const end=this.loop?.[1]??this.duration
      if(this.time>=end-.005||this.time<(this.loop?.[0]??0))this.time=this.loop?.[0]??0
      this.anchor=c.currentTime+.035
      this.bus.gain.value=this.mode==='Guide keys'?0:this.volume
      this.nodes=(this.useParts?this.stems:[this]).map(({buffer})=>{
        let source=c.createBufferSource(),gain=c.createGain()
        source.buffer=buffer;source.playbackRate.value=this.rate
        source.connect(gain).connect(this.bus)
        gain.gain.value=0
        source.start(this.anchor,this.time,end-this.time)
        return {source,gain}
      })
      this.setLevel()
      this.playing=true
      this.scheduleFrom(this.time)
      this.tick()
      this.interval=setInterval(()=>this.tick(),35)
      if(navigator.mediaSession) navigator.mediaSession.playbackState='playing'
    }catch(error){
      if(token!==this.serial)return
      this.pause()
      this.onError?.(this.shift||this.rate!==1?'This browser could not change pitch or speed. Try HTTPS or reset both controls.':error.message)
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
      const when=this.anchor+(start-this.time)/this.rate
      const length=(Math.min(limit,n.end)-start)/this.rate
      const keys=[n.midi,...(this.chords?n.supporting||[]:[])]
      keys.forEach((key,i)=>{
        const stop=sound(ctx,key+this.shift,length,(i?.36:.85)*this.guideVolume,when,this.instrument)
        this.voices.push({stop,end:when+length+.2})
      })
    }
    while(this.beatIndex<this.hits.length&&this.hits[this.beatIndex].time<until){
      const h=this.hits[this.beatIndex++]
      if(this.drums&&h.time>=now-.045)bol(ctx,h.bol,this.anchor+(h.time-this.time)/this.rate,this.drumVolume,this.tonic+this.shift,h.duration/this.rate)
    }
  }
}
