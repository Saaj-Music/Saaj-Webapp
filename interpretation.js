// Keep source indices stable for per-note edits. Use seconds in the recorded
// performance, independent of practice tempo and playback transposition.
export function interpret(found,detail,edits={},source=-1){
  const notes=found.map((n,index)=>({...n,index,...edits[source+':'+index]}))
  const line=notes.filter((n,i)=>{
    if(n.omit)return false
    if(n.edited||detail==='Expressive')return true
    const length=n.end-n.start
    if(detail==='Essential')return length>=.27&&n.confidence>=.28
    if(length>=.105||n.confidence>=.8)return true
    const a=notes[i-1], b=notes[i+1]
    if(!a||!b||n.start-a.end>.075||b.start-n.end>.075)return n.confidence>.72
    const enter=n.midi-a.midi,leave=b.midi-n.midi
    // Preserve compact turns within the same line. Reject isolated,
    // low-confidence excursions and single-frame chromatic transitions.
    if(Math.max(Math.abs(enter),Math.abs(leave))>6)return n.confidence>.8
    if(enter*leave<0)return n.confidence>=.56
    return length>=.085&&n.confidence>=.58
  })
  return line.length?line:notes.filter(n=>!n.omit)
}
