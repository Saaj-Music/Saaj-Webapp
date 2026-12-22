// A reed may play the same line an octave away, slightly ahead or behind.
// Look for a consistent delay on the attacks *and* releases of several keys.
// An isolated leap, a held bass note or a simultaneous octave cannot qualify.
function octavePairs(events){
  const pairs=[]
  for(let i=0;i<events.length;i++){
    const a=events[i]
    if(a.tentative || a.confidence<.46 || a.end-a.start<.08)continue
    for(let j=i+1;j<events.length;j++){
      const b=events[j], lag=b.start-a.start, tail=b.end-a.end
      if(lag>.32 || b.start>a.end+.04)break
      if(lag<.065 || tail<.035 || tail>.42 || Math.abs(a.midi-b.midi)!==12 ||
         b.tentative || b.confidence<.5 || b.end-b.start<.08)continue
      const lowerFirst=a.midi<b.midi
      pairs.push({time:a.start,lowerFirst,low:lowerFirst?a:b,high:lowerFirst?b:a})
    }
  }
  let start=0, end=0
  const counts=[new Map(),new Map()]
  const count=(pair,delta)=>{
    const table=counts[+pair.lowerFirst], key=pair.low.midi
    const n=(table.get(key)||0)+delta
    if(n)table.set(key,n)
    else table.delete(key)
  }
  return pairs.filter(pair=>{
    while(end<pairs.length && pairs[end].time<=pair.time+5)count(pairs[end++],1)
    while(pairs[start].time<pair.time-5)count(pairs[start++],-1)
    const matching=counts[+pair.lowerFirst]
    if(matching.size<3)return false
    let same=0
    for(const n of matching.values())same+=n
    return same>=.72*(end-start)
  })
}

function followDoubling(notes,events){
  const pairs=octavePairs(events)
  if(!pairs.length)return notes
  // Confirm that the lower register is also independently present.
  // Use the original note context so a correction cannot vote for another.
  const line=[]
  let cursor=0, nearby=0
  for(const candidate of notes){
    let n=candidate
    const mid=(n.start+n.end)*.5
    while(cursor<pairs.length && pairs[cursor].time<mid-.8)cursor++
    while(nearby<notes.length&&notes[nearby].end<mid-2)nearby++
    for(let j=cursor;j<pairs.length && pairs[j].time<=mid+.04;j++){
      const {high,low}=pairs[j]
      if(high.midi!==n.midi || high.start>mid+.04 || high.end<mid-.04 || low.end<mid-.25)continue
      const overlap=Math.min(n.end,high.end)-Math.max(n.start,high.start)
      if(overlap<.45*(n.end-n.start))continue
      const prev=line.at(-1)
      if(prev && prev.midi===low.midi && n.start-prev.end<.03 && low.start<=prev.start+.07){
        line[line.length-1]={...prev,end:n.end}
        n=null
        break
      }
      let support=0
      for(let k=nearby;k<notes.length&&notes[k].start<=mid+2;k++){
        const other=notes[k]
        if(Math.abs(other.midi-low.midi)<=5)support+=Math.min(.25,other.end-other.start)
      }
      if(support<.20)continue
      n={...candidate,midi:low.midi,registerAnchor:true,supporting:candidate.supporting.filter(k=>k!==low.midi)}
      break
    }
    if(n)line.push(n)
  }
  // When the upper voice arrives later, prefer the earlier measured
  // attack to the moment at which the louder upper partial took over.
  let first=0
  for(const {low,lowerFirst} of pairs){
    if(!lowerFirst)continue
    while(first<line.length && line[first].end<=low.start)first++
    for(let j=first;j<line.length && line[j].start<low.end;j++){
      const n=line[j], prev=line[j-1]
      const earlier=n.start-low.start
      if(n.midi!==low.midi || earlier<=.060 || earlier>.200)continue
      if(prev && (low.start-prev.start<.070 || low.start<prev.end-.200))continue
      if(prev && prev.end>low.start)prev.end=low.start
      n.start=low.start
      break
    }
  }
  return line
}

// Two independent interpretations. A keyboard source follows the instrument
// path. On the main tune only change the lead when voice and local harmonics
// leave a real ambiguity. A missing piano attack is not a reason to drop a swar.
export function reviewWithPitch(tune, events, lead, voice='analyze'){
  const keys = voice==='chords'||voice==='instrument'||voice==='bass'
  const line = keys&&lead.length ? lead : tune.notes
  let cursor=0, at=0
  const active=[]
  const notes=line.map((note,i)=>{
    const mid=(note.start+note.end)*.5, duration=note.end-note.start
    while(cursor<events.length && events[cursor].start<=mid)active.push(events[cursor++])
    for(let j=active.length-1;j>=0;j--)if(active[j].end<mid)active.splice(j,1)
    while(at<lead.length && lead[at].end<mid)at++
    const other=lead[at], prev=line[i-1], next=line[i+1]
    const matching=active.find(n=>n.midi===note.midi)
    let midi=note.midi
    if(!keys && prev && next && !matching && other && !other.tentative &&
       other.start<=mid && other.confidence>=.68 && note.confidence<.65 &&
       Math.min(note.end,other.end)-Math.max(note.start,other.start)>=.62*duration){
      // An isolated octave bounded by the same register. Keep the singer’s
      // adjacent semitone when the two pitch estimators disagree.
      const distance=m=>Math.abs(m-prev.midi)+Math.abs(m-next.midi)
      const delta=Math.abs(other.midi-midi)
      const neighbours=note.start-prev.end<.25 && next.start-note.end<.25
      const octave=delta===12 && distance(other.midi)+10<distance(midi) && duration<.75
      if(neighbours && octave)midi=other.midi
    }
    const support=new Set((note.supporting||[]).filter(key=>key!==midi))
    for(const n of active){
      if(n.midi===midi||n.tentative||n.confidence<.58||Math.abs(n.midi-midi)<3)continue
      const common=Math.min(note.end,n.end)-Math.max(note.start,n.start)
      if(common<duration*.55)continue
      // A synchronous partial one octave above is particularly ambiguous.
      if((n.midi-midi)%12===0 && !keys)continue
      support.add(n.midi)
    }
    // Independent chord estimates must not break up a sustained vowel.
    return {...note,midi,...(keys?{}:{vocalSupport:note.supporting||[]}),supporting:[...support].slice(0,keys?5:3)}
  })
  return {...tune,notes:voice==='analyze'?followDoubling(notes,events):notes,engine:'basic-pitch'}
}
