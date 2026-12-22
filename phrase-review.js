import {SWAR,compactRegister} from './analysis-dsp.js'
import {interpret} from './interpretation.js'

const duration = note => note.end-note.start
const centre = note => (note.start+note.end)/2

// Compare each side of the disputed key independently. Align up to four
// neighbours with a short edit-distance table. A grace note can be skipped,
// but a different sustained key cannot. Distances use local performance time.
function flank(line,i,j,step,shift,rate) {
  const costs=new Float64Array(25).fill(Infinity)
  costs[0]=0
  for(let x=0;x<=4;x++){
    for(let y=0;y<=4;y++){
      const index=5*x+y, here=costs[index]
      if(here>1.6)continue
      const a=line[i+step*(x+1)], b=line[j+step*(y+1)]
      if(x<4 && a && duration(a)<.15)costs[index+5]=Math.min(costs[index+5],here+.65)
      if(y<4 && b && duration(b)<.15)costs[index+1]=Math.min(costs[index+1],here+.65)
      if(x===4 || y===4 || !a || !b || a.midi-b.midi!==shift)continue
      const lag=Math.abs(centre(a)-centre(line[i])-rate*(centre(b)-centre(line[j])))
      if(lag>.20)continue
      costs[index+6]=Math.min(costs[index+6],here+lag*2.5)
    }
  }
  return Math.min(costs[18],costs[19],costs[23])
}

// Use the interval across the disputed note as the retrieval key. All votes
// come from the original recording, never from a previously revised note.
function repetitions(line,ear) {
  const lookup=new Map(), suggestions=new Map()
  for(let i=3;i<line.length-3;i++){
    const section=line.slice(i-3,i+4)
    if(section.some((n,k)=>k && n.start-section[k-1].end>.38))continue
    const pitches=new Set(section.filter((_,k)=>k!==3).map(n=>n.midi))
    if(pitches.size<3)continue
    const key=line[i+1].midi-line[i-1].midi
    if(!lookup.has(key))lookup.set(key,[])
    lookup.get(key).push(i)
  }
  for(const matches of lookup.values()){
    for(let k=0;k<matches.length;k++){
      const i=matches[k], n=line[i], evidence=ear.get(n.end)
      if(!evidence || evidence.settled>.5 || duration(n)<.08)continue
      let vote
      for(let p=Math.max(0,k-18);p<=Math.min(matches.length-1,k+18);p++){
        const j=matches[p], other=line[j]
        if(Math.abs(i-j)<7 || (ear.get(other.end)?.settled??0)<.56)continue
        const shift=line[i-1].midi-line[j-1].midi
        const rate=(centre(line[i+1])-centre(line[i-1]))/(centre(line[j+1])-centre(line[j-1]))
        if(rate<.58 || rate>1.72 || Math.abs(duration(n)-duration(other)*rate)>.15)continue
        if(flank(line,i,j,-1,shift,rate)+flank(line,i,j,1,shift,rate)>1.8)continue
        const proposal=other.midi+shift
        if(vote!==undefined && vote!==proposal){vote=undefined;break}
        vote=proposal
      }
      if(vote!==undefined)suggestions.set(i,vote)
    }
  }
  return suggestions
}

function audibleAt(notes,events) {
  const active=[]
  let cursor=0
  return notes.map(n=>{
    const time=centre(n)
    while(cursor<events.length && events[cursor].start<=time)active.push(events[cursor++])
    for(let j=active.length-1;j>=0;j--)if(active[j].end<time)active.splice(j,1)
    return active.slice()
  })
}

// Build a graph of playable alternatives. Each arc consumes one or more
// original events. The best path chooses between successive turns, holding
// through a short wobble and the landing heard in a separate rendition.
export function phraseReview(notes,events,ear,sections){
  const line=compactRegister(interpret(notes,'Playable'),sections)
  if(line.length<3)return line
  const votes=repetitions(line,ear), measured=audibleAt(notes,events)
  const score=new Float64Array(line.length+1).fill(-Infinity), path=[]
  score[0]=0
  for(let i=0;i<line.length;i++){
    const a=line[i], b=line[i+1], c=line[i+2]
    const offer=(count,reward,key=a.midi)=>{
      const end=i+count
      if(score[i]+reward<=score[end])return
      score[end]=score[i]+reward
      path[end]={previous:i,key}
    }
    offer(1,0)
    const shift=votes.get(i)-a.midi, local=ear.get(a.end)
    if(Math.abs(shift)===1 && local?.midi===a.midi && shift*local.lean>.22 &&
        !a.articulated && !local.attack && local.settled<.32)offer(1,.8,votes.get(i))
    if(!c || b.start-a.end>.055 || c.start-b.end>.055 || duration(b)>.21 ||
        Math.abs(a.midi-b.midi)!==1 || a.midi!==c.midi || b.articulated)continue
    const heard=measured[b.index], witness=heard.find(e=>e.midi===a.midi)
    const middle=ear.get(b.end)
    if(!witness || witness.start>b.start+.01 || middle?.attack || votes.get(i+1)===b.midi)continue
    const distinct=heard.some(e=>e.midi===b.midi && !e.tentative && Math.abs(e.start-b.start)<.055)
    if(distinct && (middle?.settled??0)>.42)continue
    // An independent key spans this excursion. More of the original
    // held pitch, and less time spent on the neighbour, favour a sustain.
    const support=Math.min(b.end,witness.end)-Math.max(b.start,witness.start)
    const value=.6+support/duration(b)-duration(b)*3-(middle?.settled??0)-(distinct ? .45 : 0)
    offer(2,value)
  }
  const selected=[]
  for(let end=line.length;end;){
    const {previous,key}=path[end]
    const note={...line[previous],midi:key,end:line[end-1].end}
    if(note.midi!==line[previous].midi)note.supporting=note.supporting?.filter(k=>k!==key)
    selected.push(note)
    end=previous
  }
  selected.reverse()

  // Restore a passing note only when the onset or its measured centre
  // survived the first pass. A slide over one or two skipped bins can
  // extend the previous key. Never synthesize a new pitch to fill silence.
  const result=[]
  for(const note of selected){
    const previous=result.at(-1)
    if(previous && previous.midi===note.midi && note.start-previous.end<.025 &&
        notes[note.index-1]?.midi!==note.midi && !note.articulated && !ear.get(note.end)?.attack &&
        measured[note.index].some(e=>e.midi===note.midi && e.start<previous.end-.05 && e.end>note.start+.06)){
      previous.end=note.end
      continue
    }
    if(previous && note.start-previous.end>.02 && note.start-previous.end<.4){
      let first=note.index
      while(first>0 && notes[first-1].start>=previous.end-.001)first--
      for(let i=first;i<note.index;i++){
        const middle=notes[i], last=result.at(-1), heard=measured[i]
        if(middle.end>note.start+.001 || middle.start<last.end-.001)continue
        const left=Math.abs(middle.midi-last.midi), right=Math.abs(middle.midi-note.midi)
        if(Math.max(left,right)>5)continue
        if(heard.some(e=>Math.abs(e.midi-middle.midi)===12 || Math.abs(e.midi-last.midi)===12 ||
                          Math.abs(e.midi-note.midi)===12))continue
        const onset=heard.some(e=>e.midi===middle.midi && Math.abs(e.start-middle.start)<.08)
        const held=heard.some(e=>e.midi===last.midi || e.midi===note.midi)
        const landing=Math.max(Math.abs(previous.midi-middle.midi),right)<=4 && note.index-first>1 && duration(middle)>=.067 && !held &&
                      ear.get(middle.end)?.settled>=.25
        if(left && right && (onset || landing)){
          result.push({...middle,index:i})
        }else if(middle.start-last.end<.025 && left<=2 && Math.abs(last.midi-note.midi)<=4 &&
                 middle.end-last.start<.55 && !ear.get(middle.end)?.attack){
          last.end=middle.end
        }
      }
    }
    result.push(note)
  }
  let section=0
  for(const note of result){
    while(sections?.[section+1]?.start<=note.start)section++
    if(sections?.[section])note.swar=SWAR[(note.midi-sections[section].tonic+120)%12]
  }
  return result
}
