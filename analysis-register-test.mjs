// node analysis-register-test.mjs [mono-11025-float32.pcm Notes.csv]
// To compare an older detector set REGISTER_BASELINE to its module URL.
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {interpret} from './interpretation.js'
import {convert} from './analysis.js'
const {melody,RATE,compactRegister} = await import(process.env.REGISTER_BASELINE || './analysis-dsp.js')

// Play short attacks from the real samples. Alternate every available pair
// of octave neighbours to penalise a tracker that simply resists leaps.
const folder = new URL('./assets/keys/', import.meta.url)
const banks = new Map()
for (const file of readdirSync(folder)) {
  const match = /^([a-z]+)_(\d+)\.wav$/.exec(file)
  if (!match || +match[2] < 36) continue
  const voice = match[1], midi = +match[2]
  const data = readFileSync(new URL(file,folder))
  const start = data.indexOf('data')+8
  assert.ok(start >= 8)
  assert.equal(data.readUInt16LE(22),1)
  assert.equal(data.readUInt16LE(34),16)
  const samples = Float32Array.from({length:(data.length-start)/2},(_,i)=>data.readInt16LE(start+2*i)/32768)
  const {result,fill} = convert([samples],data.readUInt32LE(24),RATE)
  fill(0,result.length)
  if (!banks.has(voice)) banks.set(voice,new Map())
  banks.get(voice).set(midi,result)
}
for (const size of [3072,4096,5500,7350]) {
  let hits = 0, compactHits = 0, total = 0, octaves = 0, nonReedErrors = 0
  for (const [voice,bank] of banks) {
    const line = [...bank.keys()].sort((a,b)=>a-b).flatMap(m=>bank.has(m+12) ? [m,m+12,m] : [m])
    const signal = new Float32Array(line.length*size)
    line.forEach((m,i)=>signal.set(bank.get(m).subarray(0,size),i*size))
    const {notes} = melody(signal)
    const compact = compactRegister(notes)
    for (const [i,m] of line.entries()) {
      const t = (i+.5)*size/RATE
      const got = notes.find(n=>n.start<=t && t<n.end)?.midi
      if (compact.find(n=>n.start<=t && t<n.end)?.midi === m) compactHits++
      total++
      if (m === got) hits++
      else if (voice !== 'vaja') nonReedErrors++
      if (Math.abs(m-got) === 12) octaves++
    }
  }
  console.log('Instrument midpoint MIDI',{size,hits,compactHits,total,octaves,nonReedErrors})
  if (!process.env.REGISTER_BASELINE) {
    assert.ok(total >= 130 && hits/total >= (size < 4096 ? .91 : .95))
    assert.equal(nonReedErrors,0)
    assert.ok(compactHits >= hits, 'Compact flattened a measured octave')
  }
}
if (process.argv[2]) {
  const pcm = readFileSync(process.argv[2])
  const samples = new Float32Array(pcm.buffer,pcm.byteOffset,pcm.length/4)
  const {notes} = melody(samples)
  const rows = readFileSync(process.argv[3],'utf8').trim().split(/\r?\n/).slice(1)
  // Count annotated time separately from onset matches in analysis-test.
  // Sample every 10 ms from each reference attack until its exclusive end.
  const practice = compactRegister(interpret(notes,'Playable'))
  for (const [mode,line] of [['Raw',notes],['Playable',practice]]) {
    let correct = 0, frames = 0, octave = 0, missing = 0, midpoints = 0
    for (const row of rows) {
      const [,a,b,,m] = row.split(',')
      assert.ok(+b > +a && +b <= samples.length/RATE)
      const middle = (+a + +b)/2
      if (line.find(n=>n.start<=middle && middle<n.end)?.midi === +m) midpoints++
      for (let t = +a; t < +b-1e-6; t += .01) {
        const got = line.find(n=>n.start<=t && t<n.end)?.midi
        frames++
        if (!got) missing++
        else if (got === +m) correct++
        else if (Math.abs(got-m) === 12) octave++
      }
    }
    console.log(mode,'Annotated midpoints',{midpoints,total:rows.length})
    console.log(mode,'Annotated pitch frames',{correct,frames,octave,missing})
  }
}
