import assert from 'node:assert/strict'
import fs from 'node:fs'
import {melody,midiHz,RATE} from './analysis-dsp.js'
import {detectScale,tonalFrames} from './scale-analysis.js'
import {Player} from './player.js'

const run=samples=>{
  const {notes,tonic}=melody(samples)
  return {previous:tonic%12,sections:detectScale(tonalFrames(samples),notes,tonic)}
}
const secs=18
function study(roots,offsets=[0,0,0]){
  const samples=new Float32Array(RATE*secs*roots.length)
  const phrase=[0,2,4,7,4,2,0,0]
  for(let i=0;i<samples.length;i++){
    const t=i/RATE,section=Math.floor(t/secs),base=roots[section]-12
    const wave=n=>Math.sin(2*Math.PI*t*midiHz(n))
    const n=base+12+phrase[Math.floor(t*2)%8]+offsets[section]
    samples[i]=.19*wave(base)+.14*wave(base+12)+.09*wave(base+7)+.3*wave(n)+.12*wave(n+12)
  }
  return run(samples).sections
}
for(const roots of [[61,62,63],[71,60],[63,61,63],[61,61.2,60.9]]){
  const sections=study(roots)
  const expected=[...roots.map(Math.round).filter((v,i,a)=>!i||v!==a[i-1])]
  assert.deepEqual(sections.map(s=>s.tonic),expected)
  sections.forEach((s,k)=>assert(Math.abs(s.start-k*secs)<=.5))
}
for(const offset of [7,12,-12]){
  assert.deepEqual(study([61,61,61],[0,offset,0]),[{start:0,tonic:61}])
}
assert.deepEqual(run(new Float32Array(RATE*32)).sections.length,1)
const p=new Player()
p.sectionsSa=[{start:0,tonic:61},{start:18,tonic:62},{start:36,tonic:63}]
p.shift=1
assert.equal(p.playingSa(18),63)
assert.equal(p.shiftAt(36),1)
assert.deepEqual(p.spans(17,21),[{a:17,b:21,shift:1}])
p.fixedSa=62
assert.equal(p.playingSa(36),62)
assert.deepEqual(p.spans(17,21),[{a:17,b:18,shift:1},{a:18,b:21,shift:0}])
p.time=9;p.anchor=3;p.rate=.5
const events=[]
const param={setValueAtTime:(v,t)=>events.push([v,t])}
p.schedulePitch(param,45)
assert.deepEqual(events,[[1,3],[0,21],[-1,57]])
events.length=0;p.time=18
p.schedulePitch(param,36)
assert.deepEqual(events,[[0,3]])
p.sectionsSa=[{start:0,tonic:71},{start:10,tonic:60}]
p.fixedSa=71
assert.equal(p.shiftAt(11),-1)
p.sectionsSa=[60,65,66,67,71,60].map((tonic,start)=>({tonic,start}))
p.fixedSa=60
assert.deepEqual(p.sectionsSa.map(s=>p.shiftAt(s.start)),[0,-5,-6,-7,-11,-12])
assert.equal(p.offsetAt(2),6)
p.fixedSa=60+p.offsetAt(3)
assert.equal(p.shiftAt(3),0)
assert.equal(p.shiftAt(4),-4)
console.log('Scale and playback checks passed')

// Optional local fixtures. Each manifest is an array of [pcmPath, referencePitchClass].
for(const file of process.argv.slice(2)){
  const manifest=JSON.parse(fs.readFileSync(file))
  let count=0,before=0,after=0,changes=0,splices=0,located=0,correct=0
  let last,shifted=0,relative=0,absolute=0
  for(const [path,pc] of manifest){
    if(!(Number.isInteger(pc)&&pc>=0&&pc<12))continue
    const b=fs.readFileSync(path),samples=new Float32Array(b.buffer,b.byteOffset,b.length/4)
    const {previous,sections}=run(samples)
    count++;before+=+(previous===pc);after+=+(sections[0].tonic%12===pc)
    changes+=sections.length-1
    const join=Math.min(secs,Math.floor(samples.length/RATE))
    if(process.env.SPLICE&&join>=10){
      const first=samples.slice(0,join*RATE)
      if(last&&last.pc!==pc&&last.first.length===first.length){
        const mix=new Float32Array(first.length*2)
        mix.set(last.first);mix.set(first,first.length)
        const detected=run(mix).sections
        splices++
        if(detected.length===2&&Math.abs(detected[1].start-join)<=1){
          located++
          if(detected[0].tonic%12===last.pc&&detected[1].tonic%12===pc)correct++
        }
      }
      last={first,pc}
      // Replay a copy one, two or three semitones higher. Resampling
      // changes the speed as well as pitch, just as a transfer can.
      const delta=1+shifted%3,rate=2**(delta/12)
      const mix=new Float32Array(first.length+Math.floor(first.length/rate))
      mix.set(first)
      for(let j=0;j<mix.length-first.length;j++){
        const k=Math.floor(j*rate),f=j*rate-k
        mix[j+first.length]=first[k]*(1-f)+first[k+1]*f
      }
      shifted++
      const detected=run(mix).sections
      if(detected.length===2&&Math.abs(detected[1].start-join)<=1&&
        (12+detected[1].tonic-detected[0].tonic)%12===delta){
        relative++
        if(detected[0].tonic%12===pc)absolute++
      }
    }
  }
  console.log(file,{count,before,after,changes,splices,located,correct,shifted,relative,absolute})
}

// Worker output must carry local swars even when the note lattice starts
// an attack a few milliseconds before the frame-centred transition.
let result
globalThis.self={postMessage(msg){
  if(msg.error)throw Error(msg.error)
  if(msg.result)result=msg.result
}}
await import('./analysis-worker.js')
const attack=Float32Array.from({length:36*RATE},(_,i)=>{
  const m=i<18*RATE?61:62,t=i/RATE
  return .4*Math.sin(2*Math.PI*t*midiHz(m))+.19*Math.sin(2*Math.PI*t*midiHz(m-12))
})
self.onmessage({data:{mode:'analyze',samples:[attack]}})
assert.equal(result.sectionsSa.length,2)
assert.deepEqual(result.notes.map(n=>n.swar),['Sa','Sa'])
