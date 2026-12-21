// Run with Node. Optional argument is a Vocadito directory with annotations
// and Audio/vocadito_1.wav.pcm etc. in mono 11025 Hz Float32.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compactRegister} from './analysis-dsp.js'
import {interpret} from './interpretation.js'
const {RATE, midiHz, melody, compactRegister:arrange = compactRegister} = await import(process.env.REGISTER_BASELINE || './analysis-dsp.js')

const fixture = line => line.map((midi, i) => ({
  midi, index:i, start:i*.25, end:(i+1)*.25, confidence:.88, supporting:[36,40]
}))
const keys = notes => notes.map(n=>n.midi)
const turns = fixture([53,41,53,55,56,68,70,68,58,56,53])
const original = structuredClone(turns)
const folded = compactRegister(turns)
assert.deepEqual(keys(folded), [53,53,53,55,56,56,58,56,58,56,53])
assert.deepEqual(turns, original)
assert.deepEqual(folded.map(({midi,...rest})=>rest), turns.map(({midi,...rest})=>rest))
const switcher = fixture([50,51,62,63])
assert.deepEqual(compactRegister(switcher,[{start:0,tonic:60},{start:.5,tonic:61}]),switcher)
switcher[2].start+=.5
switcher[2].end+=.5
switcher[3].start+=.5
switcher[3].end+=.5
assert.deepEqual(compactRegister(switcher),switcher)
turns[1].edited=true
assert.equal(compactRegister(turns)[1].midi,41)
assert.deepEqual(compactRegister([]),[])

// Preserve both ends of a measured leap. A single unsupported
// octave in the middle of an anchored phrase can still be folded.
const anchors = fixture([52,64,66,54,66])
for (const i of [0,1,2,4]) anchors[i].registerAnchor = true
assert.deepEqual(keys(compactRegister(anchors)),[52,64,66,66,66])

// An uninterrupted harmonic series moves between short syllables. The
// second and fourth partials stay louder than the fundamental and third.
let total=0, hits=0, octave=0
for(let base=39;base<=45;base++) for(const root of [.12,.18,.25,.4]) {
  for(const third of [.12,.2,.3,.4]) for(const length of [.13,.14,.16,.18]) {
    let phase=0
    const line=[3,2,4,0,1,2,0].map(x=>base+x)
    const samples=Float32Array.from({length:RATE*line.length*length},(_,i)=>{
      const t=i/RATE
      const pitch=line[Math.floor(t/length)]+.42*Math.sin(2*Math.PI*5.4*t)
      phase+=2*Math.PI*midiHz(pitch)/RATE
      return root*Math.sin(phase)+.85*Math.sin(2*phase)+third*Math.sin(3*phase)+.45*Math.sin(4*phase)
    })
    const {notes}=melody(samples)
    line.forEach((midi,i)=>{
      const t=(i+.5)*length
      const got=notes.find(n=>n.start<=t&&n.end>t)?.midi
      total++
      if(got===midi)hits++
      if(Math.abs(midi-got)===12)octave++
    })
  }
}
console.log('Moving harmonic voice',{total,hits,octave})
if(!process.env.REGISTER_BASELINE) {
  assert.equal(hits,total)
  assert.equal(octave,0)
}

function jumps(notes) {
  return notes.filter((n,i)=>i>0&&n.start-notes[i-1].end<.5&&Math.abs(n.midi-notes[i-1].midi)>=12).length
}
function pcm(file) {
  const b=readFileSync(file)
  return new Float32Array(b.buffer,b.byteOffset,b.length/4)
}
const [vocals,...files]=process.argv.slice(2)
if(vocals && vocals!=='-') {
  const sets=[1,2].map(()=>({count:0,exact:0,octave:0,missing:0}))
  const practice=structuredClone(sets)
  let large=0, shifted=0
  for(let i=1;i<=40;i++) {
    const {notes}=melody(pcm(vocals+'/Audio/vocadito_'+i+'.wav.pcm'))
    const line=interpret(notes,'Playable')
    const played=arrange(line)
    large+=jumps(line)
    shifted+=played.filter((n,i)=>n.midi!==line[i].midi).length
    sets.forEach((s,j)=>{
      const csv=readFileSync(vocals+'/Annotations/Notes/vocadito_'+i+'_notesA'+(j+1)+'.csv','utf8')
      for(const row of csv.trim().split(/\r?\n/)) {
        const [start,hz,duration]=row.split(',').map(Number)
        if(hz<=0)continue
        const time=start+duration/2
        const key=Math.round(69+12*Math.log2(hz/440))
        for(const [score,source] of [[s,notes],[practice[j],played]]){
          const got=source.find(n=>n.start<=time&&time<n.end)?.midi
          score.count++
          if(got===undefined)score.missing++
          if(got===key)score.exact++
          if(Math.abs(got-key)===12)score.octave++
        }
      }
    })
  }
  console.log('Voice annotations',sets,'Playable leaps',large)
  console.log('Playable annotations',practice,'Notes shifted',shifted)
}
for(const file of files) {
  const line=interpret(melody(pcm(file)).notes,'Playable')
  console.log(file, line.length, jumps(line), jumps(arrange(line)))
}
