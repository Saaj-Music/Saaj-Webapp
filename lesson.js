import {interpret} from './interpretation.js'
import {compactRegister} from './analysis-dsp.js'

const arrangement = {Playable:'playable', 'Full range':'fullRange', Essential:'essential', Expressive:'expressive'}
export const scoreVersion=13

export function readLesson(score,detail,edits={},source=-1,sections=[]){
  const level=arrangement[detail]
  if(Array.isArray(score?.[level])){
    // Native rendering already applied the complete iPhone interpretation.
    // Key corrections by time and arrangement, never by an unrelated index.
    return score[level].map(n=>{
      const index=level+'@'+Math.round(n.start*1000)
      return {...n,index,...edits[source+':'+index]}
    }).filter(n=>!n.omit)
  }
  if(detail==='Playable' && Array.isArray(score?.practice)){
    // Original note indices keep hand corrections valid across arrangements.
    const path=score.practice.map(n=>({...n,...edits[source+':'+n.index]}))
    const manual=Object.keys(edits).filter(id=>id.startsWith(source+':') && edits[id]?.edited)
    if(!manual.length)return path
    const shown=new Set(path.map(n=>source+':'+n.index))
    if(manual.every(id=>shown.has(id)))return path.filter(n=>!n.omit)
    // Restoring a hidden ornament via Expressive takes precedence over the
    // automatically consolidated line.
  }
  const notes=interpret(score?.notes||[],detail==='Full range'?'Playable':detail,edits,source)
  return detail==='Playable'?compactRegister(notes,sections):notes
}

export function reuseScore(stored,edits={},version=''){
  if(!Array.isArray(stored?.notes))return false
  // Older corrections were stored by ordinal. A new estimate can move those
  // indices, so keep the exact line the user edited.
  if(Object.keys(edits).some(k=>k.startsWith('-1:')))return true
  if(stored.engine?.startsWith('coreml-')){
    return [11,12,scoreVersion].includes(stored.version) && (!version||stored.engine===version)
  }
  return stored.version===scoreVersion && stored.engine==='basic-pitch'&&!version
}

export function engineDescription(score,demo=false){
  if(demo)return 'Built-in study · Prepared score'
  if(!score)return 'Finding notes…'
  if(score.engine?.startsWith('coreml-')){
    const incomplete=score.unreviewed?.length
    const models=[score.rmvpePages?'RMVPE':'',score.ftanetPages?'FTANet':''].filter(Boolean)
    return 'iPhone engine · Core ML'+(models.length?' · '+models.join(' + '):'')+
      (incomplete?' · Initial estimates in '+incomplete+' passages':'')
  }
  return score.engine==='basic-pitch'?'On this device · Basic Pitch and spectral analysis':'On this device · Spectral analysis'
}
