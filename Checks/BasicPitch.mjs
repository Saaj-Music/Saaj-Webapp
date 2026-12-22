// Run with Node 22+. Optional arguments --ios=/path/to/Saaj-iOS and/or
// chromium webkit firefox (with Playwright installed as for WebPractice).
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {basicPitch, basicPitchLead} from '../basic-pitch.js'

const root = fileURLToPath(new URL('../',import.meta.url))
const path = name => join(root,name)
const wave = await readFile(path('assets/yaman.wav'))
assert.equal(wave.readUInt16LE(22),1)
assert.equal(wave.readUInt32LE(24),22050)
assert.equal(wave.readUInt16LE(34),16)
const samples = Float32Array.from(new Int16Array(wave.buffer,wave.byteOffset+44,(wave.length-44)/2), v=>v/32768)
const asset = 'vendor/basic-pitch/pitch.wasm'
const wasm = await readFile(path(asset))
const scalarAsset = 'vendor/basic-pitch/pitch-scalar.wasm'
const scalarWasm = await readFile(path(scalarAsset))
const savedFetch = globalThis.fetch
globalThis.fetch = async url => {
  if (fileURLToPath(url) === path(scalarAsset)) return new Response(scalarWasm)
  assert.equal(fileURLToPath(url),path(asset))
  return new Response(wasm)
}

const pitches = [60,64,67]
const chord = Float32Array.from({length:22050*4},(_,i)=>pitches.reduce((v,m)=>
  v+Math.sin(i*Math.PI*2*440*2**((m-69)/12)/22050)*0.18,0))
const sequence = events => events.map(({midi,start,end,tentative})=>[midi,Math.round(start*22050),Math.round(end*22050),tentative])
let notes, lead
try {
  assert.deepEqual(await basicPitch(new Float32Array(22050)),[])
  assert.deepEqual(await basicPitch(new Float32Array(0)),[])
  const triad = await basicPitch(chord)
  assert.deepEqual(triad.map(n=>n.midi).sort((a,b)=>a-b),pitches)
  assert(triad.every(n=>n.start<0.03 && n.end>3.9 && n.end<=4 && !n.tentative))
  assert.equal(basicPitchLead(triad)[0].midi,67)
  let last=-1
  notes = await basicPitch(samples, v=>{
    assert(v>=last && v<=1)
    last=v
  })
  assert.equal(last,1)
  assert(notes.every(n=>n.confidence>0 && n.confidence<=1 && n.start<n.end && n.end<=samples.length/22050))
  lead = basicPitchLead(notes)
  assert(lead.every((n,i)=>!i || lead[i-1].end<=n.start))
  assert.equal(notes.length,188)
  assert.equal(lead.length,77)
  // Exercise the legacy-device route in isolation from the main model cache.
  const probe = WebAssembly.validate
  try {
    WebAssembly.validate = () => false
    const scalar = await import('../basic-pitch.js?scalar')
    assert.deepEqual(sequence(await scalar.basicPitch(samples)),sequence(notes))
  } finally { WebAssembly.validate = probe }
  console.log('Node: SIMD and scalar 40s study, silence, empty signal and a held triad across three inference windows passed.')
} finally { globalThis.fetch=savedFetch }

async function compareCoreML(ios) {
  const temp = await mkdtemp(join(tmpdir(),'saaj-pitch-'))
  const executable = join(temp,'pitch')
  const frames = join(temp,'predictions')
  const files = ['Theory','Taals','Percussion','RhythmEvidence','CycleInference','BayanTracker',
    'SungMelody','MelodyEvidence','VocalDetail','HarmonicScan','ListenBack','MixEvidence','Composition',
    'Analysis','NoiseReducer','InstrumentAudio','Media','InstrumentLesson']
  try {
    execFileSync('swiftc',['-module-cache-path',join(temp,'module-cache'),
      ...files.map(f=>join(ios,'App',f+'.swift')),path('Checks/BasicPitchParity.swift'),'-o',executable])
    const iosNotes=JSON.parse(execFileSync(executable,[path('assets/yaman.wav'),join(ios,'Models','BasicPitch.mlmodelc'),frames]))
    const raw=await readFile(frames)
    const expected=new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4)
    const m=new WebAssembly.Instance(new WebAssembly.Module(wasm),{env:Math}).exports
    const input=new Float32Array(m.memory.buffer,m.audio(),43844)
    const arrays=[m.notes(),m.onsets()].map(address=>new Float32Array(m.memory.buffer,address,172*88))
    let offset=0,total=0,maxError=0
    for(let i=0;i<samples.length;i+=142*256) {
      const start=i-15*256
      input.fill(0)
      input.set(samples.subarray(Math.max(0,start),start+input.length),Math.max(0,-start))
      m.predict()
      for(const matrix of arrays) for(const y of matrix) {
        const d=Math.abs(y-expected[offset++])
        maxError=Math.max(maxError,d)
        total+=d
      }
    }
    assert.equal(offset,expected.length)
    console.log('Core ML:',{values:offset,maxError,meanError:total/offset})
    assert(maxError<0.002 && total/offset<0.00005)
    assert.deepEqual(sequence(notes),sequence(iosNotes.notes))
    assert.deepEqual(sequence(lead),sequence(iosNotes.lead))
    console.log('Core ML: all polyphonic and lead events agree to the sample, including tentative flags.')
  } finally { await rm(temp,{recursive:true,force:true}) }
}

async function checkWorker(engine) {
  const playwright=createRequire(import.meta.url)('playwright')
  const worker=`
    import {basicPitch,basicPitchLead} from './basic-pitch.js'
    onmessage=async e=>{
      try {
        const notes=await basicPitch(e.data)
        postMessage({notes,lead:basicPitchLead(notes)})
      } catch(err) { postMessage({error:String(err)}) }
    }`
  const routes = new Map([
    ['/', ['text/html','<!doctype html><title>Basic Pitch check</title>']],
    ['/worker.js',['text/javascript',worker]],
    ['/yaman.wav',['audio/wav',wave]],
    ['/basic-pitch.js',['text/javascript',await readFile(path('basic-pitch.js'))]],
    ['/'+asset,['application/wasm',wasm]],
    ['/'+scalarAsset,['application/wasm',scalarWasm]]
  ])
  const server=createServer((req,res)=>{
    const item=routes.get(req.url)
    if(!item) return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':item[0],'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"})
    res.end(item[1])
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  let browser
  try {
    const origin='http://127.0.0.1:'+server.address().port
    browser=await playwright[engine].launch(engine==='chromium'?{channel:'chrome'}:{})
    const page=await browser.newPage()
    await page.goto(origin)
    const result=await page.evaluate(async()=>{
      const worker=new Worker('/worker.js',{type:'module'})
      try {
        const response=await fetch('/yaman.wav')
        const pcm=Float32Array.from(new Int16Array(await response.arrayBuffer(),44),v=>v/32768)
        return await new Promise((resolve,reject)=>{
          worker.onmessage=e=>resolve(e.data)
          worker.onerror=e=>reject(Error(e.message))
          setTimeout(()=>reject(Error('Pitch worker timed out')),30000)
          worker.postMessage(pcm,[pcm.buffer])
        })
      } finally {worker.terminate()}
    })
    assert(!result.error,result.error)
    assert.deepEqual(sequence(result.notes),sequence(notes))
    assert.deepEqual(sequence(result.lead),sequence(lead))
    console.log(engine+': module worker matched all 188 polyphonic and 77 lead note events.')
  } finally { await browser?.close(); server.close() }
}
for(const arg of process.argv.slice(2)) {
  if(arg.startsWith('--ios=')) await compareCoreML(resolve(arg.slice(6)))
  else if(['webkit','firefox','chromium'].includes(arg)) await checkWorker(arg)
  else throw Error('Unknown argument '+arg)
}
