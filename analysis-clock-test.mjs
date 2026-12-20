import assert from 'node:assert/strict'
import {rhythm} from './analysis-rhythm.js'
import {RATE} from './analysis-dsp.js'
// The ringing Teentaal Dha on beat nine is followed by four light strokes.
const shape=[.45,1,1,.85,.45,1,1,.85,.2,0,0,0,0,1,1,.8]
for(const bpm of [98,120,158,199,236]){
  const count=Math.round(60*RATE/bpm)
  const samples=new Float32Array(count*100+2205)
  const times=[]
  for(let i=0;i<100;i++){
    const offset=2205+i*count
    times.push(offset/RATE)
    for(let j=0;j<count;j++){
      const t=j/RATE
      samples[offset+j]=(.1+shape[i%16])*.5*Math.sin(2*Math.PI*86*t)*Math.exp(-15*t)
        +.28*Math.sin(2*Math.PI*1152*t)*Math.exp(-46*t)
    }
  }
  const {beats,taal}=rhythm(samples)
  assert.equal(taal,'Teentaal')
  const errors=times.map(t=>beats.reduce((a,b)=>Math.abs(a-t)<Math.abs(b-t)?a:b,Infinity)-t).sort((a,b)=>a-b)
  assert(Math.abs(errors[50])<.006 && errors[5]>-.015 && errors[95]<.015)
}
// A sharp unaccented pulse can provide time without identifying a cycle.
for(const frequency of [75,98,140,270,440,1100]){
  const click=Float32Array.from({length:10*RATE},(_,i)=>{
    const t=(i/RATE)%.5
    return .5*Math.sin(2*Math.PI*frequency*t)*Math.exp(-40*t)
  })
  const reading=rhythm(click)
  assert.equal(reading.taal,null)
  assert.equal(reading.sam,null)
  assert(reading.beats.length>=18)
}
console.log('Five attack clocks and six unaccented pulse controls passed.')

// Only nine matras of Jhaptal are available. The melody approaches
// its held note on sam and there is no second cycle to calibrate it.
for(const bpm of [58,68,79,90,110]){
  const count=Math.round(60*RATE/bpm)
  const bass=[1,0,1,1,0,-1,-1,1,1,0],phase=4
  const audio=new Float32Array(count*9+2205)
  for(let i=0;i<9;i++){
    const offset=2205+i*count
    const pitch=i===phase-1?329.6:261.63
    for(let j=0;j<count;j++){
      const t=j/RATE
      audio[offset+j]=(.31+.25*bass[(i+10-phase)%10])*Math.sin(2*Math.PI*86*t)*Math.exp(-15*t)
        +.28*Math.sin(2*Math.PI*1152*t)*Math.exp(-46*t)+.06*Math.sin(2*Math.PI*pitch*t)
    }
  }
  const {taal,sam,beats}=rhythm(audio)
  assert.equal(taal,'Jhaptal')
  assert.equal(sam,phase)
  assert(Math.abs(beats[sam]-(2205+phase*count)/RATE)<.02)
}
console.log('Five incomplete Jhaptal cycles passed.')
