import assert from 'node:assert/strict'
import {phraseReview} from './phrase-review.js'
import {readLesson} from './lesson.js'

const note=(midi,start,end,confidence=.82)=>({midi,start,end,confidence,supporting:[]})

// Independent renditions with different singers, tempi and keys. The
// second rendition can add a quick turn without shifting later landmarks.
function returns({grace=false,conflict=false,stable=false,unrelated=false,reverse=false}={}){
  const notes=[],ear=new Map()
  let pos=0,index
  const versions=[{root:55,step:.25,disputed:true},{root:59,step:.19}]
  if(conflict)versions.push({root:52,step:.31,variation:true})
  if(reverse)versions.reverse()
  for(const {root,step,disputed,variation} of versions){
    const pitches=[0,2,4,disputed||variation?8:7,5,3,0]
    if(unrelated&&!disputed)pitches[1]=6
    for(let k=0;k<pitches.length;k++){
      if(grace && !disputed && k===2){
        notes.push(note(root+3,pos,pos+.055))
        pos+=.055
      }
      const midi=root+pitches[k], candidate=disputed&&k===3
      if(candidate)index=notes.length
      notes.push(note(midi,pos,pos+step))
      pos+=step
      ear.set(pos,{midi,settled:candidate && !stable ? .1 : .86,lean:candidate?-.34:0})
    }
    pos+=.44
  }
  const saved=structuredClone(notes)
  const result=phraseReview(notes,[],ear,[])
  assert.deepEqual(notes,saved)
  const changed=result.filter(n=>notes[n.index].midi!==n.midi)
  const correctable=!conflict&&!stable&&!unrelated
  assert.deepEqual(changed.map(n=>n.index),correctable?[index]:[])
  assert.equal(result[index].midi,correctable?62:63)
}
for(const reverse of [false,true]){
  returns({reverse})
  returns({reverse,grace:true})
  returns({reverse,conflict:true})
  returns({reverse,stable:true})
  returns({reverse,unrelated:true})
}

// The guide can consolidate a wobble under a sustained key. Preserve
// separately attacked choices, hand edits and complete silence.
const notes=[note(60,0,.22),note(61,.22,.3),note(60,.3,.53)]
const events=[note(60,0,.53)]
const practice=phraseReview(notes,events,new Map(),[])
assert.equal(practice.length,1)
assert.equal(practice[0].end,.53)
assert.equal(phraseReview(notes,events,new Map([[.3,{attack:true}]]),[]).length,3)
assert.equal(phraseReview(notes,[],new Map(),[]).length,3)
assert.equal(readLesson({notes,practice},'Expressive').length,3)
assert.equal(readLesson({notes,practice},'Playable',{'-1:0':{edited:true,midi:62}})[0].midi,62)
const restored=readLesson({notes,practice},'Playable',{'-1:1':{edited:true,midi:63}})
assert.deepEqual(restored.map(n=>n.midi),[60,63,60])
const rest=[note(60,0,.2),note(62,.4,.6),note(64,.7,1)]
assert.deepEqual(phraseReview(rest,[],new Map(),[]).map(n=>n.end),[.2,.6,1])
const omitted=[note(60,0,.2),note(62,.2,.27,.5),note(64,.27,.5),note(67,.5,.9)]
const rebuilt=phraseReview(omitted,[note(62,.201,.28)],new Map(),[])
assert.deepEqual(rebuilt.map(n=>n.midi),[60,62,64,67])
assert.deepEqual(rebuilt.map(n=>n.index),[0,1,2,3])
console.log('Repeated phrases, tempo, transposition, grace, conflict, settled notes, silence, edits and attacks passed.')
