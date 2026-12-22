import assert from 'node:assert/strict'
import {gesturePath,periodContour,phraseSpans} from './gesture-path.js'
import {readLesson,reuseScore,scoreVersion} from './lesson.js'
import {RATE,midiHz,SWAR} from './analysis-dsp.js'

const silent=periodContour(new Float32Array(RATE))
assert(!silent.pitch.some(Boolean))
for(const key of [43,55,60,71,78]){
  const tone=Float32Array.from({length:RATE},(_,i)=>Math.sin(i*2*Math.PI*midiHz(key)/RATE))
  const contour=periodContour(tone)
  for(let i=6;i<94;i++){
    assert(Math.abs(contour.pitch[i]-key)<.10,'unstable periodic estimate for '+key)
    assert(contour.weight[i]>.96)
  }
}

const note=(index,midi,start,end)=>({index,midi,start,end,swar:SWAR[midi%12],supporting:[67],confidence:.7})
const record=(center,key)=>({...note(-1,key,center,center+.2),tentative:false})
function run(line,periodKeys,{notes=line,events=[],specKeys=periodKeys,sections=[{start:0,tonic:60}]}={}){
  function frames(seq){
    const pitch=new Float32Array(130)
    for(const [a,b,k] of seq)pitch.fill(k,a,b)
    return {step:.01,pitch,weight:pitch.map(k=>k ? .9 : 0)}
  }
  const snapshot=structuredClone([notes,line,events])
  const result=gesturePath(line,{period:frames(periodKeys),spectrum:frames(specKeys),events,sections,notes})
  assert.deepEqual([notes,line,events],snapshot,'changed input evidence')
  assert.equal(new Set(result.map(n=>n.index)).size,result.length)
  result.forEach((n,i)=>assert(n.end>n.start && (!i || n.start>=result[i-1].end)))
  return result
}

// One measured ascent and its independently attacked destination.
const held=[note(0,62,0,.4)], onset=[[0,8,60],[8,40,62]]
const split=run(held,onset,{events:[record(.08,62)]})
assert.deepEqual(split.map(n=>n.midi),[60,62])
assert.equal(split[1].index,0)
assert.deepEqual(split.map(n=>n.swar),['Sa','Re'])
assert.deepEqual(run(held,onset),held)
assert.deepEqual(run(held,onset,{specKeys:[[0,40,62]],events:[record(.08,62)]}),held)
assert.deepEqual(run(held,onset,{sections:[{start:0,tonic:60},{start:.08,tonic:62}],events:[record(.08,62)]}),held)
const stored={version:scoreVersion,notes:held,practice:split,engine:'basic-pitch'}
const edits={['-1:'+split[0].index]:{edited:true,midi:58}}
assert.deepEqual(readLesson(stored,'Playable',edits).map(n=>n.midi),[58,62])
assert.deepEqual(readLesson(stored,'Expressive',edits).map(n=>n.midi),[62])
assert(!reuseScore({...stored,version:12},{}))
assert(reuseScore({...stored,version:12},edits))

// A pair of return-and-approach figures. A continuous slide without the
// dip and recovery should leave both attacks alone, in either direction.
for(const sign of [-1,1]){
  const first=60, last=60+sign*3
  const line=[note(0,first,0,.44),note(1,last,.44,.75)]
  const approach=[[0,27,first],[27,32,first-sign],[32,40,first],[40,45,last-sign],[45,75,last]]
  assert.deepEqual(run(line,approach).map(n=>n.midi),[first,first-sign,first,last-sign,last])
  assert.deepEqual(run(line,[[0,40,first],...approach.slice(3)]),line)
  assert.deepEqual(run(line,approach,{sections:[{start:0,tonic:60},{start:.44,tonic:64}]}),line)
}
// A short landing discarded in the first pass. The middle pitch must be
// independently voiced and heard in context. A breath must remain a breath.
const original=[note(0,60,0,.32),note(1,62,.32,.4),note(2,64,.4,.71)]
const dropped=[original[0],original[2]]
assert.deepEqual(run(dropped,[[32,40,62]],{notes:original}),original)
assert.deepEqual(run(dropped,[],{notes:original}),dropped)
assert.deepEqual(phraseSpans(dropped,[],[0,.4,.8],silent),[[0,1],[1,2]])
assert.deepEqual(phraseSpans(dropped,[],[0,.8,1.6],silent),[[0,2]])
const pull=[note(0,60,0,.23),note(1,61,.23,.28),note(2,60,.28,.62)]
assert.deepEqual(run(pull,[[0,62,60]],{events:[record(.15,60)]}).map(n=>n.midi),[60])
assert.equal(run(pull,[[0,62,60]],{events:[record(.15,60),record(.23,61)]}).length,3)
const turn=[note(0,59,0,.2),note(1,62,.2,.32),note(2,61,.32,.53)]
assert.deepEqual(run(turn,[[20,27,63],[27,32,62]]).map(n=>n.midi),[59,63,61])
assert.deepEqual(run(turn,[[20,21,63],[21,32,62]]),turn)
assert.equal(gesturePath(turn,{notes:turn,events:[]}),turn)
console.log('Periodicity, breaths, Sa changes, split and paired approaches, edits, bridge, held and attacked turns passed.')
