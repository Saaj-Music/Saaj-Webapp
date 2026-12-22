import assert from 'node:assert/strict'
import {reviewWithPitch} from './model-review.js'
import {readLesson,reuseScore,scoreVersion} from './lesson.js'

const key=(i,midi,confidence=.9)=>({midi,confidence,start:i*.2,end:(i+1)*.2,supporting:[]})
const voice={notes:[key(0,60),{...key(1,61),oscillation:true},key(2,60)]}
const backing=[key(0,48),key(1,55),key(2,57)]
const scored=reviewWithPitch(voice,backing,backing)
// A backing change beneath an unbroken vowel cannot create a new syllable.
const played=readLesson(scored,'Playable')
assert.equal(played.length,1)
assert.equal(played[0].end,voice.notes[2].end)
assert.deepEqual(readLesson(scored,'Expressive').map(n=>n.midi),[60,61,60])
assert.deepEqual(readLesson(scored,'Expressive')[2].supporting,[57])
assert.deepEqual(reviewWithPitch(voice,backing,backing,'instrument').notes.map(n=>n.midi),[48,55,57])

const lead=[key(1,62)]
const uncertain={notes:[key(0,60),key(1,74,.4),key(2,64)]}
assert.equal(reviewWithPitch(uncertain,lead,lead).notes[1].midi,62)
assert.equal(reviewWithPitch(uncertain,[...lead,key(1,74)],lead).notes[1].midi,74)
assert.equal(reviewWithPitch(uncertain,[key(1,73)],[key(1,73)]).notes[1].midi,74)
const native={engine:'coreml-a',version:11,notes:voice.notes,playable:voice.notes,expressive:voice.notes}
const edits={'-1:playable@200':{midi:64,edited:true}}
assert.equal(readLesson(native,'Playable',edits)[1].midi,64)
assert.equal(readLesson(native,'Expressive',edits)[1].midi,61)
assert.equal(readLesson(native,'Playable',edits,0)[1].midi,61)
assert(reuseScore(native,edits,'coreml-b'))
assert(!reuseScore(native,{},'coreml-b'))
assert(reuseScore(native,{}))
assert(!reuseScore({...scored,version:11},{}))
assert(reuseScore({...scored,version:scoreVersion},{}))
assert(!reuseScore({...scored,version:scoreVersion},{},'coreml-a'))
console.log('Voice, changing chords, octave evidence, source edits and engine cache passed.')
