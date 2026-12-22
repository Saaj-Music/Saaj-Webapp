import {RATE,SWAR,clamp} from './analysis-dsp.js'

// Independent time-domain measurement. Compare actual cycles of the sound
// at 10 ms intervals, with a shorter window than the harmonic tracker.
// Decimate with a triangular prefilter and apply gentle pre-emphasis. A
// rolling buffer bounds working memory even during a long uninterrupted alap.
export function periodContour(samples) {
  const rate=RATE/2, half=Math.round(rate*.022), hi=Math.ceil(rate/70)
  const count=Math.ceil(samples.length*100/RATE)
  const pitch=new Float32Array(count), weight=new Float32Array(count)
  const x=new Float32Array(half*2), y=new Float64Array(hi+2)
  let previous=0, end=0, offset=0
  for(let k=0;k<count;k++){
    const center=Math.round(rate*k/100), start=Math.max(0,center-half)
    const finish=Math.min(samples.length>>1,center+half)
    x.copyWithin(0,start-offset,end-offset)
    offset=start
    for(let j=end;j<finish;j++){
      const value=j?(samples[2*j-1]+2*samples[2*j]+samples[2*j+1])*.25:0
      x[j-start]=value-.96*previous
      previous=value
    }
    end=finish
    const size=end-start
    if(size<half)continue
    for(let lag=4;lag<=hi+1;lag++){
      let num=0,den=0
      for(let j=lag;j<size;j++){
        const a=x[j],b=x[j-lag]
        num+=a*b
        den+=a*a+b*b
      }
      y[lag]=2*num/(den+1e-8)
    }
    // Earliest peak close to the maximum avoids a systematic subharmonic.
    let peak=.25
    for(let j=5;j<=hi;j++)if(y[j]>=y[j-1]&&y[j]>y[j+1])peak=Math.max(peak,y[j])
    for(let j=5;j<=hi;j++){
      if(y[j]<y[j-1]||y[j]<=y[j+1]||y[j]<peak*.88||y[j]<.24)continue
      const shift=.5*(y[j-1]-y[j+1])/(y[j-1]-2*y[j]+y[j+1])
      pitch[k]=69+12*Math.log2(rate/(j+shift)/440)
      weight[k]=y[j]-.25*(y[j-1]-y[j+1])*shift
      break
    }
  }
  return {pitch,weight}
}

const duration=n=>n.end-n.start
const frame=t=>Math.round(t*100)
const close=(x,k)=>x>0 && Math.abs(x-k)<.5
function lastAt(sequence,t,at) {
  let lo=0,hi=sequence.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(at(sequence[mid])<=t)lo=mid+1
    else hi=mid
  }
  return lo-1
}

export function phraseSpans(line,sections,beats,period) {
  const result=[]
  let from=0
  for(let i=1;i<line.length;i++){
    const a=line[i-1], b=line[i], gap=b.start-a.end
    const j=lastAt(beats,a.end,t=>t)
    const beat=j>=0&&j+1<beats.length?clamp(beats[j+1]-beats[j],.22,1.2):.5
    const section=lastAt(sections,b.start,n=>n.start)
    let stop=gap<-.0001 || gap>clamp(.5*beat,.18,.32) ||
      (section>=0 && sections[section].start>a.start)
    if(!stop && gap>=.055 && (duration(a)>=.65*beat || gap>.12)){
      const lo=frame(a.end), hi=frame(b.start)
      let silent=0
      for(let f=lo;f<hi;f++)if(!(period.weight[f]>.38))silent++
      stop=silent*3>=2*(hi-lo)
    }
    if(stop){
      result.push([from,i])
      from=i
    }
  }
  if(from<line.length)result.push([from,line.length])
  return result
}

// One edge consumes a contiguous set of previously interpreted notes. It
// can emit a longer or shorter sequence. Compare competing interpretations
// of a phrase together so an attack cannot be used twice. Every baseline
// edge remains available with zero cost. Native scores bypass this pass.
export function gesturePath(line,{notes,events,sections=[],beats=[],spectrum,period}){
  if(!line.length||!period||!spectrum)return line
  const at=f=>period.weight[f]>=.40?period.pitch[f]:0
  const harmonic=f=>{
    const j=Math.round(f/(100*spectrum.step))
    return spectrum.weight[j]>=.28?spectrum.pitch[j]:0
  }
  const sameSa=(a,b)=>lastAt(sections,a,x=>x.start)===lastAt(sections,b,x=>x.start)
  function dwell(lo,hi,key,both=true){
    let start=lo,count=0,run=0
    for(let i=lo;i<hi;i++){
      run=close(at(i),key)&&(!both||close(harmonic(i),key))?run+1:0
      if(run>count){start=i+1-run;count=run}
    }
    return {start,count,end:start+count}
  }
  function fit(lo,hi,before,after){
    let gain=0
    const improvement=x=>Math.min(1.1,Math.abs(x-before))-Math.min(1.1,Math.abs(x-after))
    for(let i=lo;i<hi;i++){
      const p=at(i),q=harmonic(i)
      if(!p)continue
      const motion=Math.min(1,Math.abs(p-at(i-1))+Math.abs(p-at(i+1)))
      gain+=(.6*improvement(p)+(q ? .4*improvement(q):0))/(1+motion/.65)
    }
    return gain
  }
  function changed(n,midi,start=n.start,end=n.end,index=n.index){
    const section=sections[lastAt(sections,start,s=>s.start)]
    const swar=section?SWAR[(midi-section.tonic+120)%12]:n.swar
    return {...n,index,midi,start,end,swar,supporting:n.supporting?.filter(k=>k!==midi)}
  }
  // New presses have deterministic, disjoint edit anchors. The landing
  // retains its source ID even when a pickup moves the leading edge.
  function added(n,key,start,end){
    return {...changed(n,key,start,end,'gesture@'+Math.round(1000*start)),tentative:true}
  }

  const result=[]
  let cursor=0
  const active=[]
  for(const [lo,hi] of phraseSpans(line,sections,beats,period)){
    const best=new Array(hi-lo+1)
    best[0]={score:0}
    for(let i=lo;i<hi;i++){
      const n=line[i], k=n.midi, a=i>lo?line[i-1]:null, b=i+1<hi?line[i+1]:null
      const left=frame(n.start),right=frame(n.end), span=duration(n)
      while(cursor<events.length && events[cursor].start<=n.end+.1)active.push(events[cursor++])
      for(let j=active.length-1;j>=0;j--)if(active[j].end<n.start-.35)active.splice(j,1)
      const attack=(key,t)=>active.some(e=>e.midi===key&&!e.tentative&&Math.abs(e.start-t)<.034)
      const held=(key,t)=>active.some(e=>e.midi===key&&(!e.tentative||duration(e)>=.18)&&e.start<=t&&t<e.end)
      function offer(from,to,presses,gain){
        if(gain<0 || !Number.isFinite(gain))return
        if(gain>0 && presses.some((p,j)=>duration(p)<.035||p.midi<1||p.midi>127||
            (j&&presses[j-1].end>p.start+.000001)||!sameSa(p.start,p.end-.0001)))return
        const score=best[from-lo].score+gain
        if(!best[to-lo]||score>best[to-lo].score||(score===best[to-lo].score&&!gain)){
          best[to-lo]={from,presses,score}
        }
      }
      offer(i,i+1,[n],0)
      if(n.edited||!sameSa(n.start,n.end-.0001))continue
      if(a && !a.edited){
        const gap=n.start-a.end
        // A short key discarded during compaction can still be audible.
        // Demand a settled time-domain run, local spectral support, and an
        // independent attack or a coherent approach within the phrase.
        if(gap>=.05 && gap<=.24){
          for(let j=a.index+1;j<n.index;j++){
            const middle=notes[j], key=middle.midi
            if(middle.start<a.end-.000001 || middle.end>n.start+.000001 || duration(middle)<.045 ||
               !sameSa(middle.start,n.start)||key===a.midi||key===k||Math.max(Math.abs(key-k),Math.abs(key-a.midi))>5)continue
            const start=frame(middle.start), end=frame(middle.end)
            const run=dwell(start,end,key,false)
            if(run.count<3)continue
            const hit=active.some(e=>Math.abs(e.midi-key)%12===0 && !e.tentative && e.start<middle.end && middle.start<e.end)
            const approach=(key-k)*(key-a.midi)<0
            if(!(hit||approach||close(harmonic(run.start),key)))continue
            const value=.3*run.count+(hit?1:0)+(approach ? .4:0)-1.35
            if(value>0)offer(i,i+1,[{...middle,index:j},n],value)
          }
        }
        // Keep both attacks of a repeated pitch. Quiet breaks stay silent.
        if(k===a.midi && gap>.005 && gap<.031 && Math.min(span,duration(a))>=.09){
          const r=dwell(frame(a.end)-2,left+2,k)
          if(r.count>=4)offer(i-1,i+1,[{...a,end:n.start},n],.3)
        }
        // Follow a short connected slide into its destination. An octave
        // partial can corroborate the motion, but cannot choose the landing
        // or transfer a line between octaves by itself.
        if(gap>=.04 && gap<=.15 && Math.abs(a.midi-k)<=2 && k!==a.midi &&
           Math.min(duration(a),duration(n))>.10){
          const lo=frame(a.end), target=dwell(lo,left+1,k,false)
          if(target.count>=4 && target.start>=lo+2 && target.start<left-2){
            let voiced=0, motion=0
            for(let f=lo;f<target.start;f++){
              const p=at(f)
              if(!p)continue
              const delta=p-a.midi-12*Math.round((p-a.midi)/12)
              if(Math.abs(delta)<.65)voiced++
              if(Math.abs(delta)<.65 && (k-a.midi)*(p-at(f-1))>0 && Math.abs(p-at(f-1))<.7)motion++
            }
            const split=target.start/100
            if(voiced>=.4*(target.start-lo) && motion>=2 && close(harmonic(lo-1),a.midi))
              offer(i-1,i+1,[{...a,end:split},{...n,start:split}],.4)
          }
        }
        // Two successive pickups can be hidden within one continuous vowel.
        // Look for the first key, a dip and full recovery, then a second
        // approach and a clear landing. A monotone slide cannot qualify.
        const jump=k-a.midi, sign=Math.sign(jump)
        if(Math.abs(jump)>=2 && Math.abs(jump)<=5 && gap<=.035 && span>=.1 && duration(a)>=.2){
          const first=dwell(Math.max(frame(a.start)+5,left-23),left-7,a.midi-sign,false)
          const second=dwell(left-5,left+5,k-sign,false)
          const arrive=dwell(left,Math.min(right,left+11),k)
          if(first.count>=3 && first.count<=7 && second.count>=3 && arrive.count>=5 &&
             second.start-first.end>=5 && dwell(first.end,second.start,a.midi).count>=3 &&
             dwell(first.start-6,first.start,a.midi).count>=3){
            const u=first.start/100, v=Math.max(first.end/100,u+.05)
            const x=second.start/100, y=Math.max(second.end/100,x+.05)
            if(x-v>=.04 && y<n.end-.04){
              offer(i-1,i+1,[{...a,end:u},added(a,a.midi-sign,u,v),
                {...added(a,a.midi,v,x),tentative:!!a.tentative},
                added(n,k-sign,x,y),{...n,start:y}],.25*(first.count+second.count)-.9)
            }
          }
        }
      }
      if(a&&b&&!a.edited&&!b.edited&&n.start-a.end<.08&&b.start-n.end<.08){
        const rise=k-a.midi,fall=b.midi-k
        // Short excursions under a continuing key are often a single
        // sustained gesture. Retain separately attacked or settled turns.
        if(rise*fall<0 && span<=.08){
          const t=(n.start+n.end)*.5
          const prior=held(a.midi,t), next=held(b.midi,t)
          const stay=dwell(left,right,k)
          const direct=active.some(e=>e.midi===k && Math.abs(e.start-n.start)<.034 && e.confidence>=.7)
          const gain=1.3-span*5-(held(k,t) ? .25:0)-(direct ? 1:0)-(stay.count>=6 ? .7:0)
          if(prior && gain>0)offer(i-1,i+1,[{...a,end:n.end}],gain)
          if(next && !prior && gain>0)offer(i,i+2,[{...b,start:n.start}],gain)
          if(prior && a.midi===b.midi && !attack(b.midi,b.start) && !n.articulated &&
             !held(k,t) && !stay.count && dwell(left,right,a.midi).count>=4)
            offer(i-1,i+2,[{...a,end:b.end}],gain+.35)
        }
        if(Math.abs(rise)>=2 && Math.abs(rise)<=8 && rise*fall<=0 && Math.abs(fall)<=2 &&
            span>=.075 && span<=.26 && !attack(k,n.start)){
          const key=k+Math.sign(rise), run=dwell(left,right,key)
          if(run.count>=4 && run.end<right && close(at(right-1),k))
            offer(i,i+1,[changed(n,key)],fit(run.start,run.end,k,key)-1.65)
        }
      }
      if(span>=.16 && span<=.9 && !attack(k,n.start)){
        for(const offset of [-2,-1,1,2]){
          const key=k+offset, head=dwell(left,Math.min(left+13,right),key)
          if(head.count<5 || head.start>left+3)continue
          const landing=dwell(head.end,right,k)
          if(landing.count<6 || landing.start-head.end>4)continue
          const split=(head.end+landing.start)/200
          if(!attack(k,split)&&!attack(key,n.start))continue
          offer(i,i+1,[added(n,key,n.start,split),{...n,start:split}],fit(head.start,head.end,k,key)-2)
        }
      }
      // Earlier compaction can roll the bottom of a turn into the previous
      // note. Reopen that split only if both contours dwell at its extremum.
      if(b && !b.edited && span>=.12 && b.start-n.end<=.08 && n.index+1<b.index){
        for(let j=n.index+1;j<b.index;j++){
          const q=notes[j], key=q.midi
          if(Math.abs(q.end-n.end)>.00001 || q.start<=n.start+.04 ||
              (k-key)*(b.midi-key)<=0 || Math.abs(k-key)>2 || duration(q)<.065)continue
          const run=dwell(frame(q.start),right,key)
          if(run.count>=4 && fit(run.start,run.end,k,key)>1.9)
            offer(i,i+1,[{...n,end:q.start},{...q,index:j}],run.count*.25-.65)
        }
      }
    }
    const groups=[]
    for(let j=hi;j>lo;){
      const edge=best[j-lo]
      groups.push(edge.presses)
      j=edge.from
    }
    for(let j=groups.length-1;j>=0;j--)result.push(...groups[j])
  }
  return result
}
