import {pitch,hz,cents,closestString,presets} from './tuner-pitch.js'
import {noteName,swarName} from './keys.js'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'

assert.equal(noteName(61),'C♯4')
assert.equal(swarName(56,61),'Pa')
assert.equal(closestString(presets.Guitar.Standard,111),45)
for(const rate of [44100,48000]) {
  const signal = (f,components) => Float32Array.from({length:Math.floor(rate*.18)},(_,i)=>{
    return components.reduce((a,x,j)=>a+x*Math.sin(2*Math.PI*f*(j+1)*i/rate),0)
  })
  for(const f of [30.87,55,82.41,110,244.93,277.18,441.2,1101.43]) {
    const v=pitch(signal(f,[.32,.35,.48,.15]),rate,'string')
    assert.ok(v && Math.abs(cents(v.hz,f)) < 1, 'string '+f)
  }
  for(const f of [132,245,277.18,326]) {
    const v=pitch(signal(f,[0,.045,.5,.05]),rate,'dayan')
    assert.ok(v && Math.abs(cents(v.hz,f)) < 1,'dayan '+f)
  }
  assert.equal(pitch(signal(220,[0]),rate),null)
  let state=67
  const noise=Float32Array.from({length:Math.round(.18*rate)},()=>{
    state = (1664525*state+1013904223)>>>0
    return state/2**32-.5
  })
  assert.equal(pitch(noise,rate),null)
  assert.equal(pitch(noise,rate,'dayan'),null)
}
const dir=new URL('./assets/keys/',import.meta.url)
let matched=0,total=0
for(const file of readdirSync(dir).filter(x=>x.endsWith('.wav'))) {
  const [voice,m]=file.slice(0,-4).split('_')
  const data=readFileSync(new URL(file,dir))
  const start=data.indexOf('data')+8
  const waveform=Float32Array.from({length:(data.length-start)/2},(_,i)=>data.readInt16LE(start+2*i)/32768)
  const rate=data.readUInt32LE(24)
  const mode=voice==='tabla' ? m==='ge'?'bayan':'dayan' : voice==='vaja'?'reed':voice==='piano'?'chromatic':'string'
  const expected=voice==='tabla'?m==='ge'?100.8:251.1:hz(Number(m))
  if(voice==='tabla'){
    const attack=pitch(waveform.subarray(0,Math.floor(.18*rate)),rate,mode)
    assert.ok(attack && Math.abs(cents(attack.hz,expected))<6)
  }
  const values=[]
  for(let t=.18;t<=Math.min(.86,waveform.length/rate);t+=.05) {
    const val=pitch(waveform.subarray(0,Math.floor(t*rate)),rate,mode)
    if(val)values.push(val.hz)
  }
  values.sort((a,b)=>a-b)
  const value=values[Math.floor(values.length/2)]
  if (value && Math.abs(cents(value,expected))<=15) matched++
  else console.log(file,expected,'measured',value)
  total++
}
console.log(matched+'/'+total+' median sample pitches within 15 cents')
assert.equal(total,73)
assert.ok(matched>=72)
