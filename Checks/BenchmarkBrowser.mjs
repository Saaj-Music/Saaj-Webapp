// Run the production static player's worker and lesson reader on local fixtures.
// Usage: node Checks/BenchmarkBrowser.mjs manifest.json output-directory
// Each record needs id, path and rate. Inputs are PCM16/float32 WAV or raw
// mono float32 little-endian. Inputs enter at their native decoded rate.
// Browser-specific container decoding is covered separately by EngineParity.
import {readFileSync, mkdirSync, existsSync, writeFileSync, renameSync} from 'node:fs'
import {join,basename} from 'node:path'
import assert from 'node:assert/strict'
import {analyze} from '../analysis.js'
import {readLesson} from '../lesson.js'
import {reviewWithPitch} from '../model-review.js'

// A high shadow arriving a little late can obscure the continuing low
// line. Synchronous octaves, actual high lines and single leaps must survive.
function checkOctaves(){
  const key=(midi,start,end)=>({midi,start,end,confidence:.9,tentative:false})
  const pitches=[55,57,59,60]
  const notes=pitches.map((p,i)=>key(i===2?p+12:p,i+.15,i+.4))
  const pairs=delay=>pitches.flatMap((p,i)=>[key(p,i,i+.4),key(p+12,i+delay,i+.4+delay)])
  const run=(notes,events,voice)=>reviewWithPitch({notes},events,[],voice).notes.map(n=>n.midi)
  const original=notes.map(n=>n.midi)
  assert.deepEqual(run(notes,pairs(.15)),pitches)
  assert.deepEqual(run(notes,pairs(0)),original)
  assert.deepEqual(run(notes,pairs(.15).slice(4,6)),original)
  assert.deepEqual(run(notes,pairs(.15),'vocals'),original)
  const high=pitches.map((p,i)=>key(p+12,i+.15,i+.4))
  assert.deepEqual(run(high,pairs(.15)),high.map(n=>n.midi))
}

const [manifest,directory] = process.argv.slice(2)
if(manifest==='--check'){
  checkOctaves()
  console.log('Delayed doubling, unison timing, independent register and source checks passed.')
  process.exit(0)
}
if (!manifest || !directory) throw Error('Supply a manifest.json and an output directory.')
const entries = JSON.parse(readFileSync(manifest,'utf8'))
mkdirSync(directory,{recursive:true})

// Single worker in this process. Serve only the checked-in local model.
globalThis.fetch = async url=>new Response(readFileSync(url))
globalThis.self = {}
await import('../analysis-worker.js')
globalThis.Worker=class {
  postMessage(data){
    self.postMessage=message=>this.onmessage({data:message})
    self.onmessage({data}).catch(error=>this.onerror(error))
  }
  terminate(){self.postMessage=undefined}
}

function decoded({path,rate}) {
  const bytes=readFileSync(path)
  let codec=3, count=1, start=0, size=bytes.length, sampleRate=rate, bits=32
  if(/\.wav$/i.test(path)){
    if(bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw Error('Expected RIFF WAV')
    let format=false
    for(let i=12; i+8<=bytes.length;){
      const tag=bytes.toString('ascii',i,i+4), n=bytes.readUInt32LE(i+4)
      if(i+8+n>bytes.length)throw Error('Truncated WAV chunk')
      if(tag==='fmt '&&n>=16){
        codec=bytes.readUInt16LE(i+8)
        count=bytes.readUInt16LE(i+10)
        sampleRate=bytes.readUInt32LE(i+12)
        bits=bytes.readUInt16LE(i+22)
        format=true
      }else if(tag==='data'){
        size=n
        start=i+8
        break
      }
      i+=8+n+(n&1)
    }
    if(!start||!format||!((codec===1&&bits===16)||(codec===3&&bits===32)))throw Error('Expected PCM16 or float32 WAV')
  }
  const length=size/(bits/8*count)
  if(!(sampleRate>0&&count>0&&Number.isSafeInteger(length)&&length>0))throw Error('Invalid audio dimensions')
  const views=Array.from({length:count},(_,c)=>{
    const channel=new Float32Array(length)
    const step=count*bits/8
    for(let i=0,p=start+c*bits/8;i<length;i++,p+=step){
      channel[i]=bits===16?bytes.readInt16LE(p)/32768:bytes.readFloatLE(p)
    }
    return channel
  })
  return {length,sampleRate,numberOfChannels:count,duration:length/sampleRate,getChannelData:i=>views[i]}
}

const started=performance.now()
let done=0, seconds=0
for (const item of entries) {
  const name=item.id
  if(!name||basename(name)!==name)throw Error('Invalid recording identifier')
  const out=join(directory,name+'.json')
  if(existsSync(out))continue
  try {
    const input=decoded(item)
    const result=await analyze(input)
    if(result.engine==='spectral')throw Error('Unexpected fallback to spectral-only analysis')
    const playable=readLesson(result,'Playable',{},-1,result.sectionsSa)
    const {engine,tonic,sectionsSa,taal,bpm}=result
    writeFileSync(out+'.partial',JSON.stringify({playable,engine,tonic,sectionsSa,taal,bpm}))
    renameSync(out+'.partial',out)
    seconds+=input.duration
    console.log(++done,((performance.now()-started)/1000).toFixed(1),seconds.toFixed(1),name,playable.length)
  } catch(error){
    console.error('FAILED',name,error.message)
    process.exitCode=1
  }
}
