// Usage: node Checks/RhythmBenchmark.mjs references.json /path/to/pcm [more folders...]
// A row has file (stem), taal and seconds (name checkpoints) and/or sam (returns).
// Input files are 11,025 Hz mono Float32 LE. Nothing is uploaded.
import {readFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {buildGuide} from '../beat-guide.js'
import {entries} from '../tabla-data.js'
const {rhythm}=await import(process.env.RHYTHM_MODULE?
  pathToFileURL(resolve(process.env.RHYTHM_MODULE)):'../analysis-rhythm.js')
const [manifest,...roots]=process.argv.slice(2)
assert(manifest&&roots.length,'Supply a reference manifest and at least one PCM directory.')
const raw=readFileSync(manifest,'utf8')
const refs=manifest.endsWith('.tsv')?raw.trim().split(/\r?\n/).slice(1).map(line=>{
  const [file,,,,taal,times]=line.split('\t')
  return {file,taal,seconds:[5],sam:times?times.trim().split(/\s+/).map(Number):[]}
}):JSON.parse(raw)
const totals={tracks:0,correct:0,wrong:0,unknown:0,returns:0,matches:0,extra:0}
assert(refs.length)
for(const ref of refs){
  assert(!ref.file.includes('/')&&!ref.file.includes('\\'))
  const path=roots.map(root=>resolve(root,ref.file+'.pcm')).find(existsSync)
  assert(path,'Missing '+ref.file)
  const bytes=readFileSync(path)
  assert(bytes.length&&bytes.length%4===0)
  const audio=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  const result=rhythm(audio)
  const {hits,regions}=buildGuide(result,{},audio.length/11025,entries)
  totals.tracks++
  for(const time of ref.seconds??[]){
    if(!ref.taal)continue
    const name=(regions.findLast(r=>r.start<=time)??regions[0])?.taal?.name
    if(!name)totals.unknown++
    else if(name===ref.taal)totals.correct++
    else totals.wrong++
  }
  if(ref.sam){
    const pending=ref.sam.slice()
    totals.returns+=pending.length
    for(const h of hits){
      if(h.cell!==0)continue
      const index=pending.findIndex(t=>Math.abs(t-h.time)<=.07)
      if(index<0)totals.extra++
      else {totals.matches++;pending.splice(index,1)}
    }
  }
}
console.log(JSON.stringify(totals))
