import assert from 'node:assert/strict'
import {interpret} from './interpretation.js'
const {melody,midiHz,RATE} = await import(process.env.REGISTER_BASELINE || './analysis-dsp.js')

// The same line returns in a different key and tempo. One rendition
// hovers just over a rounding boundary. Another lands on a clear,
// intentionally different semitone. Either rendition may come first.
function repeated({root, direction, rate, shift, first, deviation, conflict, unrelated, grace}) {
  const signal = []
  const middle = 7
  const notes = [0,2,4,middle,5,3,0]
  let time, key
  for (const [i,d] of [.24, .24*rate, ...(conflict?[.28]:[])].entries()) {
    const base = root + (i ? shift : 0)
    let phase = 0
    if (i === first) {
      time = signal.length/RATE + d*3.5
      key = base+direction*middle
    }
    for (let x=0; x<Math.floor(RATE*d*notes.length); x++) {
      const t = x/RATE, j = Math.floor(t/d)
      let step = notes[j]
      if (j === 3) step += i === first ? deviation : i === 2 ? 1 : 0
      if (unrelated && i !== first && (j===2 || j===4)) step += 4
      if (grace && i !== first && t > 2.68*d && t < 2.94*d) step += 1
      const pitch = base+direction*step+.035*Math.sin(2*Math.PI*5*t)
      phase += 2*Math.PI*midiHz(pitch)/RATE
      signal.push(.5*Math.sin(phase)+.36*Math.sin(phase*2)+.24*Math.sin(phase*3)+.17*Math.sin(phase*4))
    }
    signal.push(...new Float32Array(RATE*.38))
  }
  const result = melody(Float32Array.from(signal)).notes
  const heard = result.find(n=>n.start<=time && n.end>time)
  return (heard?.midi-key)*direction
}
for (const mode of ['boundary','grace','variation','conflict','unrelated']) {
  let hit=0, total=0
  for (const root of [48,55,63]) for (const direction of [-1,1]) for (const first of [0,1]) {
    for (const [rate,shift] of [[.8,-3],[1,0],[1.3,2]]) {
      const note = repeated({root,direction,rate,shift,first,deviation:mode==='variation'?1:.6,
        conflict:mode==='conflict', unrelated:mode==='unrelated', grace:mode==='grace'})
      if (note === (mode==='boundary'||mode==='grace'?0:1)) hit++
      total++
    }
  }
  console.log(mode,{hit,total})
  if (!process.env.REGISTER_BASELINE) assert.ok(mode === 'grace' ? hit >= 34 : hit === total)
}

// A synthesised reed is louder than the moving line. Test each part
// separately as well as the moving line during the overlap.
for (const mode of ['reed','lead','both']) {
  let hit=0, total=0, jumps=0
  for (const root of [47,52,59,64]) for (const interval of [-7,0,5]) {
    const notes = [0,2,3,5,7,5,3,2,0,2,4,5,7,5,4,2,0]
    let phase = 0
    const size = .31, reed = midiHz(root+interval)
    const signal=Float32Array.from({length:Math.floor(RATE*size*notes.length)},(_,i)=>{
      const t=i/RATE
      const pitch=root+notes[Math.floor(t/size)]+.16*Math.sin(2*Math.PI*4.7*t)
      phase+=2*Math.PI*midiHz(pitch)/RATE
      const lead=.4*Math.sin(phase)+.37*Math.sin(2*phase)+.2*Math.sin(3*phase)
      let held=0
      for (let h=1; h<=8; h++) held += (.58-.035*h)*Math.sin(2*Math.PI*reed*h*t)
      return mode==='reed'?held:mode==='lead'?lead:lead+held
    })
    const line=melody(signal).notes
    for (const [j,step] of notes.entries()) {
      const time=(j+.5)*size
      const got=line.find(n=>n.start<=time&&time<n.end)?.midi
      total++
      hit+=got===root+(mode==='reed'?interval:step)
      jumps+=Math.abs(got-root-(mode==='reed'?interval:step))===12
    }
  }
  console.log(mode,{hit,total,jumps})
  if (!process.env.REGISTER_BASELINE) assert.ok(mode==='both' ? hit>=185 && jumps<=8 : hit===total)
}

// Practice can join shallow excursions. Explicit edits, fresh attacks,
// changed chord tones, and the Expressive transcript remain independent.
const held=[
  {midi:60,start:0,end:.3,confidence:.81,supporting:[55]},
  {midi:61,start:.3,end:.37,confidence:.81,supporting:[],oscillation:true},
  {midi:60,start:.37,end:.7,confidence:.81,supporting:[55],registerAnchor:true}
]
const combined=interpret(held,'Playable')
assert.equal(combined.length,1)
assert.equal(combined[0].end,.7)
assert.equal(combined[0].registerAnchor,true)
assert.equal(held[0].end,.3)
assert.equal(interpret(held,'Expressive').length,3)
assert.equal(interpret(held,'Playable',{'-1:1':{edited:true,midi:63}}).length,3)
assert.equal(interpret([...held.slice(0,2),{...held[2],supporting:[56]}],'Playable').length,3)
const attack={midi:61,start:.3,end:.37,confidence:.57,articulated:true}
const notes=interpret([held[0],attack,{...held[2],midi:62}],'Playable')
assert.equal(notes.length,3)
assert.equal(notes[1].registerAnchor,true)
assert.equal(interpret([held[0],{...attack,midi:73},held[2]],'Playable').length,2)
