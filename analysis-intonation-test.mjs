// Run with Node. Set REGISTER_BASELINE to an older analysis-dsp module
// path for the same observations without requiring today's thresholds.
import assert from 'node:assert/strict'
const {melody,midiHz,RATE} = await import(process.env.REGISTER_BASELINE || './analysis-dsp.js')

function line(seconds,pitch) {
  let phase = 0
  const samples = Float32Array.from({length:Math.floor(RATE*seconds)},(_,i)=>{
    phase += 2*Math.PI*midiHz(pitch(i/RATE))/RATE
    return .6*Math.sin(phase)+.45*Math.sin(2*phase)+.25*Math.sin(3*phase)+.14*Math.sin(4*phase)
  })
  return melody(samples).notes
}

// The held tone wavers on a rounding boundary. The controls deliberately
// cross it on their way to independent notes or a continuous glide.
const targets = {held:[0],turn:[0,1,0],chromatic:[0,1,2,3,4],glide:[0,1,2,3]}
for (const [mode,steps] of Object.entries(targets)) {
  let exact = 0, total = 0
  for (const base of [45,50,55,60,65]) for (const sign of [-1,1]) for (const depth of [.06,.12,.18]) {
    const expected = steps.map(x=>base+sign*x)
    const notes = line(3.2,t=>{
      if (t < 2) return base+sign*[0,3,1,2,0,1][Math.floor(t*3)]
      const vibrato = depth*Math.sin(2*Math.PI*4.8*t)
      if (mode === 'held') return base+sign*(.42+vibrato)
      if (mode === 'turn') return base+sign*(t > 2.38 && t < 2.53 ? 1 : 0)+vibrato
      if (mode === 'chromatic') return base+sign*Math.floor((t-2)*4)+vibrato
      return base+sign*Math.min(3,Math.max(0,(t-2.2)*4))+vibrato
    })
    const got = notes.filter(n=>n.end>2.04).map(n=>n.midi)
    if (expected.join() === got.join()) exact++
    total++
  }
  console.log(mode,{exact,total})
  if (!process.env.REGISTER_BASELINE) assert.ok(exact >= (mode === 'held' ? 27 : total))
}

// The second half switches to an instrument tuned on the other side
// of concert pitch. Every intended chromatic step remains the same.
for (const duration of [.16,.26,.4]) {
  const phrase = [0,1,2,3,4,3,2,1,0,5,4,5,4,3,1,0]
  const section = phrase.length*duration
  let exact = 0, total = 0
  for (const base of [49,53,57,61,65]) for (const sign of [1,-1]) {
    let phase = 0
    const samples = Float32Array.from({length:RATE*section*4},(_,i)=>{
      const t = i/RATE
      const key = base+phrase[Math.floor(t/duration)%phrase.length]
      const tuning = sign*(t < 2*section ? .31 : -.31)
      phase += 2*Math.PI*midiHz(key+tuning+.065*Math.sin(2*Math.PI*t*5))/RATE
      return .7*Math.sin(phase)+.43*Math.sin(2*phase)+.23*Math.sin(3*phase)+.14*Math.sin(4*phase)
    })
    const {notes} = melody(samples)
    for (let i = 0; i < 4*phrase.length; i++) {
      const t = (i+.5)*duration
      const key = notes.find(n=>n.start<=t && n.end>t)?.midi
      if (key === base+phrase[i%phrase.length]) exact++
      total++
    }
  }
  console.log('Moving tuning',{duration,exact,total})
  if (!process.env.REGISTER_BASELINE) assert.ok(exact >= total*.9)
}
