// Missing audio cannot supply new periodicity measurements. For these cases
// verify that the saved features reproduce the baseline exactly, then run
// the ordinary no-contour fallback. Keep them separate from fresh inputs.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {basename,join} from 'node:path'
import assert from 'node:assert/strict'
import {reviewWithPitch} from '../model-review.js'
import {phraseReview} from '../phrase-review.js'
import {gesturePath} from '../gesture-path.js'

const [manifest,cache,original,before,after]=process.argv.slice(2)
if(!after)throw Error('Expected manifest, feature cache, pre-phrase scores, baseline and output directories')
const json=file=>JSON.parse(readFileSync(file,'utf8'))
mkdirSync(after,{recursive:true})
let missing=0
for(const {id,path} of json(manifest)){
  if(existsSync(path))continue
  assert(id && basename(id)===id,'Invalid recording ID')
  const name=id+'.json'
  const {events,lead,tune}=json(join(cache,name))
  const {sectionsSa:sections}=json(join(original,name))
  const {notes}=reviewWithPitch(tune,events,lead)
  const previous=phraseReview(notes,events,new Map(),sections)
  const reference=json(join(before,name))
  assert.deepEqual(previous,reference.playable,'Cannot reproduce baseline for '+id)
  const playable=gesturePath(previous,{notes,events,sections})
  assert.equal(playable,previous)
  const score={...reference,playable,captured:false,source:'replay-without-contours'}
  writeFileSync(join(after,name),JSON.stringify(score),{flag:'wx'})
  missing++
}
console.log(missing,'missing sources verified using cached notes. No new audio evidence available.')
