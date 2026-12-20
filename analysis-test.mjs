import {interpret} from './interpretation.js'
// Run with node Web/analysis-test.mjs. Optional arguments are an 11,025 Hz
// mono Float32 PCM path and a CSV in the format of Harmonium Study/Notes.csv.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {melody,midiHz,RATE} from './analysis-dsp.js'
import {rhythm} from './analysis-rhythm.js'
import {splitAudio} from './analysis-separation.js'
import {convert} from './analysis.js'

const signal = (seconds,fn,rate=RATE) => Float32Array.from({length:seconds*rate},(_,i)=>fn(i/rate))
const sine = (t,key,amp) => amp*Math.sin(2*Math.PI*midiHz(key)*t)
for (const test of ['partial','leap','sustained']) {
  const samples = signal(2,t=>{
    const middle=t>0.67 && t<(test==='sustained'?1.5:1.01)
    if(test==='leap') return sine(t,middle?69:57,.45)
    return sine(t,57,middle?0:.5)+sine(t,69,.45)+sine(t,76,middle?0:.1)
  })
  assert.deepEqual(melody(samples).notes.map(n=>n.midi),test==='partial'?[57]:[57,69,57],test)
}
// The second harmonic becomes sixteen times louder than the fundamental.
// Distinguish a three-key excursion from a change in timbre alone.
for (const root of [52,59,64,69]) for (const shift of [-12,0,12]) {
  const phrase = [0,2,4,2,0].map((step,i)=>root+step+(i>0 && i<4 ? shift : 0))
  const samples = signal(1,t=>{
    const i = Math.floor(t*5)
    const phase = 2*Math.PI*midiHz(phrase[i])*t
    const second = i>0 && i<4 ? .72 : .24
    return .045*Math.sin(phase)+second*Math.sin(2*phase)+.12*Math.sin(3*phase)+.09*Math.sin(5*phase)
  })
  assert.deepEqual(melody(samples).notes.map(n=>n.midi),phrase)
}
// Strong upper partials can dominate several notes at a time. The two
// versions have identical even harmonics, one is a real register change.
for(const m of [48,52,57,60,64]){
for(const genuine of [false,true]){
 const amp=.18
 const phrase=[2,0,-1,0,2].map(x=>m+x)
 const samples=Float32Array.from({length:RATE*2},(_,i)=>{
   let k=Math.floor(i*5/(2*RATE)), p=2*Math.PI*midiHz(phrase[k])*i/RATE
   if(genuine && k!==0 && k!==4)return .9*Math.sin(2*p)+.6*Math.sin(4*p)+.2*Math.sin(6*p)
   return k===0||k===4?.62*Math.sin(p)+.33*Math.sin(2*p):amp*Math.sin(p)+.9*Math.sin(2*p)+amp*Math.sin(3*p)+.6*Math.sin(4*p)+amp*Math.sin(5*p)+.2*Math.sin(6*p)
 })
 const expected=phrase.map((m,i)=>genuine&&i>0&&i<4?m+12:m)
 assert.deepEqual(melody(samples).notes.map(n=>n.midi),expected)
}}
const major=[60,62,64,65,67,69,71,72]
const full=signal(2,t=>sine(t,major[Math.floor(t*4)],.4),48000)
const {result,fill}=convert([full],48000,RATE)
fill(0,result.length)
assert.deepEqual(melody(result).notes.map(n=>n.midi),major)
const chord=signal(2,t=>sine(t,60,.35)+sine(t,64,.32)+sine(t,67,.38))
const [n]=melody(chord).notes
assert.deepEqual([n.midi,...n.supporting].sort(),[60,64,67])
const silent=new Float32Array(RATE*12)
assert.deepEqual(melody(silent).notes,[])
assert.equal(rhythm(silent).taal,null)
assert.equal(rhythm(silent).bpm,null)
const mix=signal(3,t=>sine(t,64,.25)+sine(t,48,.20)+Math.sin(t*9000)*.40*Math.exp(-60*(t%.4)))
const channels=[mix,mix.map((x,i)=>x*.6+sine(i/RATE,51,.12))]
const parts=splitAudio(channels.map(x=>x.slice()),RATE)
assert.equal(parts.length,4)
for(let i=0;i<mix.length;i++) for(let c=0;c<channels.length;c++) {
  const sum=parts.reduce((a,p)=>a+p.audio[c][i],0)
  assert.ok(Math.abs(sum-channels[c][i])<1e-6)
}
for(const p of parts) assert.ok(p.audio[0].some(x=>Math.abs(x)>.01))
const shape=[.6,1,1,.85,.45,1,1,.85,.2,0,0,0,0,1,1,.8]
for (const moving of [false,true]) {
  const data=new Float32Array(RATE*75), times=[]
  let offset=0
  for(let i=0;i<100;i++) {
    const count=Math.round(60*RATE/(moving?85+.96*i:120))
    times.push(offset/RATE)
    for(let j=0;j<count;j++) {
      const t=j/RATE
      data[offset+j]=(.1+shape[i%shape.length])*.5*Math.sin(2*Math.PI*86*t)*Math.exp(-15*t)
        +.28*Math.sin(2*Math.PI*1152*t)*Math.exp(-46*t)
    }
    offset+=count
  }
  const reading=rhythm(data.slice(0,offset))
  assert.equal(reading.taal,'Teentaal')
  assert.ok(times.filter(t=>reading.beats.some(b=>Math.abs(t-b)<.07)).length>=95)
  assert.ok(Math.abs(reading.beats[reading.sam]-times[16])<.07 || reading.beats[reading.sam]<.07)
}
if (process.argv[2]) {
  const data=readFileSync(process.argv[2])
  const samples=new Float32Array(data.buffer,data.byteOffset,data.byteLength/4)
  const {taal,bpm,sam,beats}=rhythm(samples)
  const {notes}=melody(samples)
  console.log({taal,bpm,sam,firstSam:beats[sam],notes:notes.length})
  // Score after inference. Match each reference attack at most once using
  // the same MIDI and ±80 ms tolerance as Checks/PassageBenchmark.swift.
  if (process.argv[3]) {
    const passages = new Map()
    for (const row of readFileSync(process.argv[3],'utf8').trim().split(/\r?\n/).slice(1)) {
      const [name,start,end,,midi] = row.split(',')
      assert.ok(name && +start>=0 && +end>+start && Number.isInteger(+midi))
      if (!passages.has(name)) passages.set(name,[])
      passages.get(name).push({start:+start, end:+end, midi:+midi})
    }
    for(const level of ['Expressive','Playable'])for (const [name,truth] of passages) {
      const a = Math.min(...truth.map(n=>n.start)), b = Math.max(...truth.map(n=>n.end))
      assert.ok(b<=samples.length/RATE, 'Reference extends past the recording')
      const line = interpret(notes,level).filter(n=>n.start>=a-.080 && n.start<b)
      const left = truth.slice().sort((x,y)=>x.start-y.start)
      for (const n of line) {
        const i = left.findIndex(r=>r.midi===n.midi && Math.abs(Math.round(n.start*1000)/1000-r.start)<=.08000001)
        if (i>=0) left.splice(i,1)
      }
      const hits = truth.length-left.length, f1 = 2*hits/(truth.length+line.length)
      console.log(level,name,{hits,reference:truth.length,extras:line.length-hits,f1:f1.toFixed(3)})
    }
  }
}
console.log('Passed tone, octave, chord, rate conversion, silence, stereo mixture, cycle and tempo checks.')
