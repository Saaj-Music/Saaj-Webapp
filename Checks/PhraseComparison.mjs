// Compare complete standalone worker outputs. Optionally replay missing
// recordings from frozen spectral notes and Basic Pitch observations.
import {readFileSync,existsSync} from 'node:fs'
import {basename,join} from 'node:path'
import assert from 'node:assert/strict'
import {reviewWithPitch} from '../model-review.js'
import {phraseReview} from '../phrase-review.js'
import {readLesson} from '../lesson.js'

const [manifest,before,after,labels,extra,cache]=process.argv.slice(2)
if(!labels)throw Error('Expected manifest.json before-directory after-directory labels.json [extra-labels.json] [feature-cache]')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const primary=new Set(['solo','half','equal','vaja','controlled'])
const refs={...read(labels),...(extra?read(extra):{})}
const results=new Map(),seen=new Set()
let missingAudio=0
const counted=line=>line.map(n=>[n.start,n.end,n.midi])
function replay(file,previous){
  const {tune,events,lead}=read(file)
  const heard=reviewWithPitch(tune,events,lead)
  const prior=readLesson(heard,'Playable',{},-1,previous.sectionsSa)
  assert.deepEqual(counted(prior),counted(previous.playable),'Cache could not reproduce the previous score')
  return phraseReview(heard.notes,events,new Map(),previous.sectionsSa)
}

function score(line,reference){
  let correct=0,gaps=0,octave=0,adjacent=0
  const attacks=new Set()
  for(const [start,end,midi] of reference){
    const t=(start+end)/2
    const key=line.find(n=>n.start<=t && t<n.end)?.midi
    if(key===undefined)gaps++
    else if(midi===key)correct++
    else if(Math.abs(midi-key)===12)octave++
    else if(Math.abs(midi-key)===1)adjacent++
    const index=line.findIndex((n,i)=>n.midi===midi && Math.abs(n.start-start)<=.08000001 && !attacks.has(i))
    if(index!==-1)attacks.add(index)
  }
  return [reference.length,correct,gaps,octave,adjacent,attacks.size,line.length-attacks.size]
}

for(const {id,path,source,group,duration} of read(manifest)){
  assert(id && id===basename(id) && !seen.has(id),'Duplicate or invalid ID')
  seen.add(id)
  const name=id+'.json'
  const previous=read(join(before,name))
  const file=join(after,name)
  const fromCache=!existsSync(file)
  if(fromCache){
    if(!cache || existsSync(path))throw Error('Missing score for '+id)
    missingAudio++
  }
  const next=fromCache?replay(join(cache,name),previous):read(file).playable
  for(const [i,n] of next.entries()){
    assert(n.start>=0 && n.end>n.start && n.end<=duration+.002 && Number.isInteger(n.midi) &&
      n.midi>0 && n.midi<=127 && (!i || next[i-1].end<=n.start+.00001),'Invalid notes in '+id)
  }
  const names=[group]
  if(primary.has(group)){
    names.push('primary',fromCache?'cached':'fresh',Number(source.split('_').at(-1))%2?'odd':'even')
  }
  for(const [annotation,reference] of Object.entries(refs[id]||{})){
    for(const [method,line] of [['before',previous.playable],['after',next]]){
      const counts=score(line,reference)
      for(const label of names){
        const key=[label,annotation,method].join('\t')
        if(!results.has(key))results.set(key,counts.map(()=>0))
        counts.forEach((v,i)=>results.get(key)[i]+=v)
      }
    }
  }
}
for(const id in refs)assert(seen.has(id),'Missing labelled input '+id)
console.error(seen.size-missingAudio,'worker scores and',missingAudio,'feature replays')
console.log('group\treference\tmethod\ttotal\tcorrect\tgaps\toctave\tadjacent\tattacks\textra')
for(const key of Array.from(results.keys()).sort((a,b)=>{
  const x=a.split('\t'),y=b.split('\t')
  return x[0].localeCompare(y[0])||x[1].localeCompare(y[1])||y[2].localeCompare(x[2])
}))console.log([key,...results.get(key)].join('\t'))
