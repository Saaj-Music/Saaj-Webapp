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

// A native guide can switch variation inside a region and omit hits in
// gaps. The visible variation must follow those hits, even after a reset.
const detected={...rhythm,hits:[
  {time:0,duration:.2,cell:2,bol:'Dha',variant:1},
  {time:.55,duration:.3,cell:3,bol:'Na',variant:1},
  {time:1.04,duration:.27,cell:0,bol:'Dha',variant:0}
]}
const snapshot=structuredClone(detected)
const aligned=buildGuide(detected,{},2,cases)
assert.deepEqual(aligned.hits,detected.hits)
assert.deepEqual(aligned.regions.map(r=>[r.start,r.variant]),[[0,1],[1.04,0]])
assert.equal(aligned.regions[0].end,1.04)
assert.deepEqual(buildGuide({...detected,hits:[]},{},2,cases).hits,[])
for(const choice of [{name:'First',sam:0},{name:'First',origin:.13},{variation:0},{bpm:110}]){
  assert.deepEqual(buildGuide(detected,choice,2,cases),buildGuide(rhythm,choice,2,cases))
}
assert.deepEqual(detected,snapshot)
assert.deepEqual(buildGuide(detected,{},2,cases),aligned)
assert.equal(buildGuide(detected,{origin:.56},2,cases).hits[1].cell,0)
const half=[{...cases[0],unit:2,name:'Half'},...cases]
const fractional=buildGuide(detected,{name:'Half',sam:.5},1.8,half)
assert.equal(fractional.hits[1].time,.25)
assert.equal(fractional.hits[1].cell,0)
const last=fractional.hits.at(-1)
assert(Math.abs(last.time+last.duration-1.8)<1e-9)
const whole=buildGuide(detected,{name:'First',sam:.5},2,half)
assert(whole.hits.every(h=>Number.isInteger(h.cell)&&h.bol))
console.log('Native bol timing, display changes, silence, manual overrides and reset passed.')
