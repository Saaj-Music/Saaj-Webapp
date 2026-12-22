import {basicPitch,basicPitchLead} from '../basic-pitch.js'
import {reviewWithPitch} from '../model-review.js'
import {phraseReview} from '../phrase-review.js'
globalThis.fetch = async url=>new Response(readFileSync(url))
// Run from Web with Node. Supply a Vocadito directory as in
// analysis-voice-test.mjs. The native comparison removes each temporary WAV.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pcmWave} from '../studio-engine.js'
import assert from 'node:assert/strict'
import {interpret} from '../interpretation.js'
import {convert} from '../analysis.js'
const {melody,RATE,compactRegister} = await import(process.env.REGISTER_BASELINE || '../analysis-dsp.js')

// Optional macOS comparison. Both algorithms hear the same 11,025 Hz
// signal. Bring the native copy to the host's PCM16 format without clipping.
async function compareNative(samples,engine,models){
  const tmp=mkdtempSync(join(tmpdir(),'saaj-review-'))
  try{
    const {result,fill}=convert([samples],RATE,44100)
    fill(0,result.length)
    const peak=result.reduce((v,x)=>Math.max(v,Math.abs(x)),1)
    if(peak>1)for(let j=0;j<result.length;j++)result[j]/=peak
    const wav=await pcmWave({length:result.length,numberOfChannels:1,sampleRate:44100,getChannelData:()=>result})
    const file=join(tmp,'mix.wav')
    writeFileSync(file,new Uint8Array(await wav.arrayBuffer()))
    return JSON.parse(execFileSync(resolve(engine),['analyze',file,resolve(models)],{
      env:{...process.env,SAAJ_JOB_DIR:tmp,TMPDIR:tmp+'/'},timeout:180000,
      stdio:['ignore','pipe','pipe'],maxBuffer:16*1024*1024
    }))
  }finally{rmSync(tmp,{recursive:true,force:true})}
}

function reed(midi) {
  const data = readFileSync(new URL('../assets/keys/vaja_'+midi+'.wav',import.meta.url))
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

const [dir,engine,models]=process.argv.slice(2)
if(!dir)throw Error('Usage: node Checks/ModelReview.mjs <Vocadito directory with 11025 Hz mono .wav.pcm files>')
if(engine&&!models)throw Error('Specify the iOS Models directory after the native engine path.')
for (const ratio of [0,.5,1]) {
  const sets = [tally(),tally()], practice = [tally(),tally()]
  const core = [tally(),tally()]
  let named=0,unreviewed=0
  for (let i = 1; i <= 40; i++) {
    const name = '/vocadito_'+i
    const data = readFileSync(dir+'/Audio'+name+'.wav.pcm')
    const clean = new Float32Array(data.buffer,data.byteOffset,data.length/4)
    // Choose a note by file number, independent of pitch and annotation.
    const backing = reed([48,53,59,64][(i-1)%4])
    const samples = overlay(clean,backing,ratio)
    const ear = new Map()
    const tune = melody(samples,undefined,ear)
    const {result,fill} = convert([samples],RATE,22050)
    fill(0,result.length)
    const events = await basicPitch(result)
    const {notes} = reviewWithPitch(tune,events,basicPitchLead(events))
    const before = compactRegister(interpret(tune.notes,'Playable'))
    const line = phraseReview(notes,events,ear,[])
    const native=engine?await compareNative(samples,engine,models):null
    if(native){
      named+=Number(Boolean(native.taal))
      unreviewed+=native.unreviewed.length
    }
    for (const a of [1,2]) {
      const csv = readFileSync(dir+'/Annotations/Notes'+name+'_notesA'+a+'.csv','utf8')
      for (const row of csv.trim().split(/\r?\n/)) {
        const [start,hz,duration] = row.split(',').map(Number)
        if (hz <= 0) continue
        const key = Math.round(69+12*Math.log2(hz/440))
        score(sets[a-1],before,key,start+duration/2)
        score(practice[a-1],line,key,start+duration/2)
        if(native)score(core[a-1],native.playable,key,start+duration/2)
      }
    }
  }
  console.log('Playable before',ratio,sets)
  console.log('Playable after',ratio,practice)
  if(engine)console.log('Native Playable',ratio,core,{named,unreviewed})
  sets.forEach((baseline,i)=>{
    assert(baseline.total>0)
    assert(practice[i].exact>=baseline.exact,'Fewer correct midpoint pitches')
    assert(practice[i].octave<=baseline.octave,'More octave errors')
    assert(practice[i].missing<=baseline.missing,'More missing notes')
  })
}
