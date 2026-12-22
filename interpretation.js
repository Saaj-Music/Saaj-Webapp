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
    if(n.articulated && [a,b].every(other=>!other ||
        Math.max(n.start-other.end,other.start-n.end)>=.2 || Math.abs(n.midi-other.midi)<=6)){
      n.registerAnchor=true
      return true
    }
    if(!a||!b||n.start-a.end>.075||b.start-n.end>.075)return n.confidence>.72
    const enter=n.midi-a.midi,leave=b.midi-n.midi
    // Preserve compact turns within the same line. Reject isolated,
    // low-confidence excursions and single-frame chromatic transitions.
    if(Math.max(Math.abs(enter),Math.abs(leave))>6)return n.confidence>.8
    if(enter*leave<0)return n.confidence>=.56
    return length>=.085&&n.confidence>=.58
  })
  if(!line.length)return notes.filter(n=>!n.omit)
  if(detail==='Expressive'||detail==='Essential')return line
  // A shallow pitch oscillation can split one sustained vowel into three
  // key presses. Preserve new chord tones, gaps, edits and fresh attacks.
  const out=[]
  for(let i=0;i<line.length;i++){
    const n=line[i], a=out.at(-1), b=line[i+1]
    if(n.oscillation&&a&&b&&!n.edited&&!a.edited&&!b.edited&&
       a.midi===b.midi&&Math.abs(a.midi-n.midi)===1&&n.start-a.end<.02&&b.start-n.end<.02&&
       String(a.vocalSupport??a.supporting)===String(b.vocalSupport??b.supporting)){
      a.end=b.end
      a.registerAnchor ||= b.registerAnchor
      i++
    }else out.push(n)
  }
  return out
}
