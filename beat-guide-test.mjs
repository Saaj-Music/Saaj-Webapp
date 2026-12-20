import assert from 'node:assert/strict'
import {buildGuide} from './beat-guide.js'
const catalogue=['First','Second'].map(name=>({name,patterns:[{cells:['Dha','Ge','Na','Tin']}]}))
const beats=[0,.51,1.04,1.52,2,2.4,2.8,3.2,3.6,4,4.4,4.8]
const score={bpm:120,beats:[...beats],sections:[{start:0,bpm:120,taal:'First',sam:0},
  {start:2,bpm:150,taal:null,sam:null},{start:3.6,bpm:150,taal:'Second',sam:1}]}
const auto=buildGuide(score,{},5,catalogue)
assert.deepEqual(auto.hits.map(h=>h.time),[...beats.slice(0,4),...beats.slice(8)])
assert.equal(auto.hits[5].bol,'Dha')
const manual=buildGuide(score,{name:'First',origin:1.05},5,catalogue)
assert.equal(manual.hits[2].time,1.05)
assert.equal(manual.hits[2].bol,'Dha')
assert(Math.abs(manual.hits[6].duration-.4)<.0001)
assert.deepEqual(score.beats,beats)
assert.deepEqual(buildGuide(score,{},5,catalogue),auto)
console.log('Adaptive tempo, uncertain passage, sam offset and automatic reset passed.')
const rhythm={beats:[0,.5,1,1.5],bpm:120,sections:[{start:0,bpm:120,taal:'First',sam:0,variant:1}]}
const cases=[{...catalogue[0],patterns:[catalogue[0].patterns[0],{cells:['Tin','Ge','Dha','Na']}]}]
assert.equal(buildGuide(rhythm,{},2,cases).hits[0].bol,'Tin')
assert.equal(buildGuide(rhythm,{name:'First',variation:0,sam:0},2,cases).hits[0].bol,'Dha')
