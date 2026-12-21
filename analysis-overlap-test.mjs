// Run from Web with Node. Optionally supply a Vocadito directory as in
// analysis-voice-test.mjs. No input recordings or mixes are written.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {interpret} from './interpretation.js'
import {convert} from './analysis.js'
const {melody,midiHz,RATE,compactRegister} = await import(process.env.REGISTER_BASELINE || './analysis-dsp.js')

function reed(midi) {
  const data = readFileSync(new URL('./assets/keys/vaja_'+midi+'.wav',import.meta.url))
  const start = data.indexOf('data')+8
  assert.ok(start >= 8)
  assert.equal(data.readUInt16LE(22),1)
  assert.equal(data.readUInt16LE(34),16)
  const samples = Float32Array.from({length:(data.length-start)/2},(_,i)=>data.readInt16LE(start+2*i)/32768)
  const {result,fill} = convert([samples],data.readUInt32LE(24),RATE)
  fill(0,result.length)
  return result.slice(Math.round(.12*RATE))
}

const rms = a => Math.sqrt(a.reduce((sum,x)=>sum+x*x,0)/a.length)
function overlay(lead, backing, ratio) {
  const gain = ratio*rms(lead)/rms(backing.subarray(0,lead.length))
  return lead.map((x,i)=>x+gain*backing[i%backing.length])
}

const tally = () => ({total:0, exact:0, octave:0, missing:0})
function score(counts,notes,key,time) {
  const got = notes.find(n=>n.start<=time && time<n.end)?.midi
  counts.total++
  if (got === key) counts.exact++
  if (got === undefined) counts.missing++
  if (Math.abs(got-key) === 12) counts.octave++
}

// A measured vaja sustains a note while an independently generated
// harmonic line crosses it. Score the moving voice, never the backing.
for (const ratio of [0,.4,.8,1.2]) {
  const counts = tally()
  for (const key of [53,55,59,64]) for (const interval of [-5,0,7]) for (const size of [.21,.33]) {
    const line = [0,2,3,5,7,5,3,2,0].map(x=>key+x)
    let phase = 0
    const lead = Float32Array.from({length:Math.floor(RATE*size*line.length)},(_,i)=>{
      const t = i/RATE
      const pitch = line[Math.floor(t/size)]+.21*Math.sin(2*Math.PI*5.3*t)
      phase += 2*Math.PI*midiHz(pitch)/RATE
      return .4*Math.sin(phase)+.72*Math.sin(2*phase)+.33*Math.sin(3*phase)+.21*Math.sin(4*phase)
    })
    const backing = reed(key+interval)
    assert.ok(backing.length >= lead.length)
    const {notes} = melody(overlay(lead,backing,ratio))
    if (!process.env.REGISTER_BASELINE && key === 53 && interval === 0 && ratio === .4 && size === .21) {
      // F3 backing used to turn the following G3 into an unsupported C2.
      assert.deepEqual(notes.map(n=>n.midi),line)
    }
    line.forEach((m,i)=>score(counts,notes,m,(i+.5)*size))
  }
  console.log('Harmonic line + vaja',ratio,counts)
  if (!process.env.REGISTER_BASELINE) {
    assert.equal(counts.total,216)
    assert.ok(counts.exact >= (ratio === 0 ? 216 : ratio < 1 ? 200 : 180))
    assert.ok(counts.octave <= 8)
  }
}

const dir = process.argv[2]
if (dir) for (const ratio of [.5,1]) {
  const sets = [tally(),tally()], practice = [tally(),tally()]
  for (let i = 1; i <= 40; i++) {
    const name = '/vocadito_'+i
    const data = readFileSync(dir+'/Audio'+name+'.wav.pcm')
    const clean = new Float32Array(data.buffer,data.byteOffset,data.length/4)
    // Choose a note by file number, independent of pitch and annotation.
    const backing = reed([48,53,59,64][(i-1)%4])
    const {notes} = melody(overlay(clean,backing,ratio))
    const line = compactRegister(interpret(notes,'Playable'))
    for (const a of [1,2]) {
      const csv = readFileSync(dir+'/Annotations/Notes'+name+'_notesA'+a+'.csv','utf8')
      for (const row of csv.trim().split(/\r?\n/)) {
        const [start,hz,duration] = row.split(',').map(Number)
        if (hz <= 0) continue
        const key = Math.round(69+12*Math.log2(hz/440))
        score(sets[a-1],notes,key,start+duration/2)
        score(practice[a-1],line,key,start+duration/2)
      }
    }
  }
  console.log('Vocal annotations + looped vaja',ratio,sets)
  console.log('Playable + looped vaja',ratio,practice)
}
