import { FFT, RATE, HOP, STEP, clamp } from './analysis-dsp.js'

// Mirror the left-hand ringing contours used by Vismaad's BayanTracker.
// These are recognition models, separate from the larger playback catalogue.
const contours = {
  Teentaal: [.45,1,1,.85,.45,1,1,.85,-.2,-1,-1,-1,-.85,1,1,.8],
  Ektaal: [1,1,.5,-.3,-1,-1,-1,-1,.5,0,1,1],
  Jhaptal: [1,0,1,1,0,-1,-1,1,1,0],
  Rupak: [-.6,-1,-1,1,0,1,0],
  Keharwa: [.5,1,0,-1,-1,0,1,.5],
  Dadra: [1,0,-1,-1,.5,.5]
}

function normalize(x, limit = Infinity) {
  const mean = x.reduce((a,b) => a+b,0) / x.length
  const deviation = Math.sqrt(x.reduce((a,b) => a+(b-mean)**2,0) / x.length)
  return x.map(v => clamp((v-mean)/(deviation+1e-6),-limit,limit))
}

function smooth(x, sigma) {
  const kernel = Array.from({length: sigma*6+1}, (_,i) => Math.exp(-0.5*(i/sigma-3)**2))
  const sum = kernel.reduce((a,b) => a+b,0)
  return x.map((_,i) => {
    let value = 0
    for (let j=0;j<kernel.length;j++) value += kernel[j] * x[clamp(i+j-3*sigma,0,x.length-1)]
    return value/sum
  })
}

function acf(x, limit) {
  const y = new Float64Array(limit+1)
  const power = x.reduce((a,b) => a+b*b,0)+1e-9
  for (let i = 0; i <= limit; i++) {
    let sum = 0
    for (let j = i; j < x.length; j++) sum += x[j]*x[j-i]
    y[i] = sum/power
  }
  return y
}

function features(samples, progress) {
  const fft = new FFT(512), frames = Math.max(0,Math.floor((samples.length-512)/HOP)+1)
  const bands = Array.from({length:5}, () => new Float32Array(frames))
  const previous = new Float64Array(180)
  let energy = 0
  for (let t=0;t<frames;t++) {
    const m = fft.frame(samples,t*HOP)
    let total = 0
    for (let k=0;k<256;k++) total += m[k]*m[k]
    energy += (2*total/512**2 - energy)/Math.min(86,t+1)
    const floor = 1e-10+0.256*Math.sqrt(energy)
    for (let k=2;k<180;k++) {
      if (k<7) bands[k<5 ? 0 : 1][t] += m[k]**2
      const log = Math.log(m[k]+floor)
      if (t>0) bands[k<7 ? 2 : k<70 ? 3 : 4][t] += Math.max(0,log-previous[k])
      previous[k] = log
    }
    for(let k=0;k<2;k++) bands[k][t] = Math.log(bands[k][t]+floor**2)
    if (!(t%300)) progress(t/frames*0.45)
  }
  return bands
}

function readWindow(bands, start, end) {
  const [deep,upper,bassFlux,mid,high] = bands.map(x => normalize(x.slice(start,end),2.5))
  const n = end-start
  const bass = deep.map((x,i) => .75*x+.25*upper[i])
  const pulse = normalize(smooth(mid.map((x,i) => .5*x+.25*(bassFlux[i]+high[i])),1))
  const low = smooth(bass,3), body = smooth(upper,3)
  const limit = Math.min(1800,Math.floor(n/1.15))
  const a = acf(bass,limit), b = acf(upper,limit), c = acf(pulse,limit)
  const d = acf(bassFlux,limit), e = acf(mid,limit), h = acf(high,260)
  const cycle = a.map((v,i) => n>1300 ? .4*v+.3*b[i]+.1*d[i]+.2*e[i] : .65*v+.2*b[i]+.15*c[i])
  const tick = c.map((v,i) => v+.4*d[i])
  const peaks = []
  for (let i=74; i<limit-6; i++) {
    if (cycle[i]>.055 && cycle[i]>=Math.max(...cycle.subarray(i-6,i+7))) peaks.push(i)
  }
  peaks.sort((i,j) => cycle[j]-cycle[i])
  let best = null
  for (const [taal,shape] of Object.entries(contours)) {
    const m = shape.length, template = normalize(shape)
    const periods = new Set(peaks.slice(0,6))
    for (let i=11;i<=Math.min(105,limit/m);i++) {
      if(tick[i] < .045 || tick[i] < Math.max(...tick.subarray(i-2,i+3))) continue
      let lag=i*m
      for(let j=(i-1)*m;j<Math.min(limit,(i+1)*m);j++) if(cycle[j]>cycle[lag]) lag=j
      periods.add(lag)
    }
    for (const lag of periods) {
      const p = lag/m
      if (p<11 || p>105 || n/lag<1.15) continue
      let score = -Infinity, offset = 0
      const count = Math.ceil(n/p-.45)
      for (let j=0;j<Math.round(p);j++) {
        let v = 0
        for (let k=0;k<count;k++) v += pulse[Math.round(k*p+j)] || 0
        if (v>score) { score=v; offset=j }
      }
      const levels = [], arrivals = new Float64Array(m), hits = new Float64Array(m)
      for(let k=0;k<count;k++) {
        const j = Math.round(k*p+offset)
        if (j>=n) break
        levels.push(low[Math.min(n-1,j+4)])
        arrivals[k%m]+=body[Math.min(n-1,j+3)]
        hits[k%m]++
      }
      if(levels.length<m*1.12) continue
      const x=normalize(levels), y=normalize(arrivals.map((v,i)=>v/(hits[i]||1)))
      const i=Math.round(p)
      const fit=.22*score/count*Math.sqrt(28/p)+.45*tick[i]+.7*cycle[lag]
      const extra=.65*clamp(.3*d[i]+.5*e[i]+.2*h[i],0,.26)+.5*cycle[lag]*(1/Math.sqrt(Math.max(.15,1-lag/n))-1)
      for(let phase=0;phase<m;phase++) {
        let cross=0
        for(let k=0;k<x.length;k++) cross+=x[k]*template[(k+m-phase)%m]
        const contrast=cross/x.length+.09*y[phase]
        const weight=contrast+fit
        const rank=weight+extra
        if(!best || rank>best.rank) best={taal,p,phase,offset,weight,contrast,rank,recurrence:cycle[lag],m}
      }
    }
  }
  // Keep the pulse even when there is no reliable left-hand contour.
  let peak=.12, period=0
  for(let i=20;i<110;i++) {
    const vote=(tick[i]+.46*tick[2*i]+.28*tick[3*i]) * Math.exp(-.56*Math.log(i/46)**2)
    if(vote>peak) { peak=vote; period=i }
  }
  if (best && best.weight >= 1.06 && best.contrast>.52 && best.recurrence>.085 && best.m*best.p<n*.74) {
    return {...best,start,end,confidence:clamp(.48+(best.weight-1)*.58,0,.96),pulse}
  }
  if (!period) return null
  return {start,end,p:period,pulse,taal:null,confidence:0}
}

// Follow changing beat lengths with a tempo prior from the local windows.
// Path cost penalises time-axis jumps without forcing a rigid metronome.
function follow(signal, periods) {
  const n=signal.length, links=new Int32Array(n), paths=new Float64Array(n)
  let final=0
  for(let i=0;i<n;i++) {
    const p=periods[i]
    let value=0, link=-1
    if(p>0) for(let d=Math.round(p*.79);d<=Math.min(i,Math.round(p*1.23));d++) {
      const v=paths[i-d]-40*(d/p-1)**2
      if(v>value) {value=v;link=i-d}
    }
    paths[i]=value+clamp(signal[i],-.5,3)+.25
    links[i]=link
    if(paths[i]>paths[final]) final=i
  }
  const beats=[]
  for(let i=final;i>=0;i=links[i]) beats.push((i+1.7)*STEP)
  return beats.reverse()
}

const median = x => x.sort((a,b)=>a-b)[Math.floor(x.length/2)]
const mod = (i,n) => (i%n+n)%n
// Count again in beat coordinates, where speeding up no longer smears the
// repeated bass pattern. Reject uniform clicks and require the next cycles
// to predict the same contour, independent of the first pass.
function foldBeats(beats, bands) {
  const values=beats.map(time=>{
    const i=Math.max(0,Math.round(time/STEP)-1)
    let power=0
    for(let j=i;j<i+10 && j<bands[0].length;j++) power=Math.max(power,Math.exp(bands[0][j])+.25*Math.exp(bands[1][j]))
    return Math.sqrt(power)
  })
  return centre=>{
    const lo=Math.max(0,centre-40), hi=Math.min(beats.length,centre+40)
    const amp=values.slice(lo,hi)
    const gaps=beats.slice(lo+1,hi).map((t,i)=>t-beats[lo+i])
    if (amp.length<16 || gaps.some(g=>g>1.65)) return null
    const mean=amp.reduce((a,b)=>a+b,0)/amp.length
    const spread=Math.sqrt(amp.reduce((a,b)=>a+(b-mean)**2,0)/amp.length)
    if(spread<Math.max(.000001,.04*mean)) return false
    let best=null
    for(const [taal,shape] of Object.entries(contours)) {
      const m=shape.length
      if(amp.length<2.6*m) continue
      const x=normalize(amp,2), y=normalize(shape)
      let repeat=0
      for(let j=m;j<x.length;j++) repeat+=x[j]*x[j-m]
      repeat/=x.length-m
      if(repeat<.32) continue
      for(let phase=0;phase<m;phase++) {
        let sum=0,early=0
        for(let j=0;j<x.length;j++) {
          sum+=x[j]*y[mod(j+lo-phase,m)]
          if(j===m-1) early=sum
        }
        const score=sum/x.length
        if(score<.63 || early/m<.4 || (sum-early)/(x.length-m)<.48 || score<=(best?.score||0)) continue
        best={score,taal,sam:phase,confidence:clamp(.6*score+.4*repeat,0,.95)}
      }
    }
    return best
  }
}

function reconcile(windows, beats, bands) {
  const fold=foldBeats(beats,bands)
  const anchors=[]
  for(const w of windows) {
    if(!w.taal) continue
    let j=0
    const votes=new Map()
    for(let i=w.start+w.offset+w.phase*w.p;i<w.end;i+=w.m*w.p) {
      const time=(i+1.7)*STEP
      while(j+1<beats.length && Math.abs(beats[j+1]-time)<Math.abs(beats[j]-time)) j++
      if(Math.abs(beats[j]-time)>.32*w.p*STEP) continue
      const key=j%w.m
      const matches=votes.get(key) ?? []
      matches.push(j)
      votes.set(key,matches)
    }
    const support=[...votes.values()].sort((x,y)=>y.length-x.length)[0]
    if(!support?.length || support.length<2 && windows.length>1) continue
    anchors.push({...w,phase:support[0]%w.m,lo:support[0],hi:support.at(-1),support})
  }
  // Interpolate a missing passage only when compatible anchors bracket it.
  const sections=[]
  for(let i=0;i<beats.length;i+=8) {
    const last=Math.min(i+8,beats.length)
    const time=beats[Math.floor((last+i-1)/2)]
    const scores=new Map()
    for (const a of anchors) {
      const gap=Math.max(0,a.lo-i-7,i-a.hi)
      if(gap>2*a.m) continue
      const key=a.taal+a.phase
      const prev=scores.get(key) || {a,score:0,left:false,right:false,local:false}
      prev.score+=a.confidence/(1+gap/a.m)
      prev.left ||= a.lo<=i
      prev.right ||= a.hi>=last-1
      prev.local ||= a.start*STEP<=time && a.end*STEP>=time
      scores.set(key,prev)
    }
    const [top,runner]=[...scores.values()].sort((a,b)=>b.score-a.score)
    const ok=top && (top.local || top.left && top.right) && top.score>1.25*(runner?.score || 0)
    const folded=fold(i+4)
    const gaps=[]
    for(let j=Math.max(1,i);j<last;j++) gaps.push(beats[j]-beats[j-1])
    const current={start:beats[i],end:beats[last] ?? Infinity,bpm:gaps.length?60/median(gaps):null,taal:null,sam:null,confidence:0}
    if(ok && folded!==false) Object.assign(current,{taal:top.a.taal,sam:top.a.phase,confidence:top.a.confidence})
    if(folded && (!current.taal || folded.confidence>.8 && current.confidence<.7)) {
      current.taal=folded.taal; current.sam=folded.sam; current.confidence=folded.confidence
    }
    sections.push(current)
  }
  return sections
}

export function rhythm(samples, progress=()=>{}) {
  const empty={beats:[],bpm:null,sam:null,taal:null,confidence:0,sections:[]}
  const bands=features(samples,progress), n=bands[0].length
  if(n<280) return empty
  const width=Math.min(n,Math.round(21/STEP))
  const count=1+Math.ceil((n-width)/(width/4))
  const windows=[]
  for(let i=0;i<count;i++) {
    const start=Math.round(i*(n-width)/Math.max(1,count-1))
    const w=readWindow(bands,start,start+width)
    if(w) windows.push(w)
    progress(.45+.45*(i+1)/count)
  }
  if(!windows.length) return empty
  const signal=new Float32Array(n), periods=new Float32Array(n), weights=new Float32Array(n)
  for(const w of windows) {
    const centre=(w.start+w.end)/2
    const nearby=windows.filter(q=>Math.abs(q.start-w.start)<width*.6)
    const period=median(nearby.map(q=>q.p))
    const p=nearby.length>=3 && Math.abs(Math.log(w.p/period))>.43 ? period : w.p
    for(let i=w.start;i<w.end;i++) {
      const weight=(.1+1-Math.abs(i-centre)*2/width)*(1+w.confidence)
      signal[i]+=w.pulse[i-w.start]*weight
      periods[i]+=p*weight
      weights[i]+=weight
    }
  }
  // Never carry a count through a long stretch with no pulse evidence.
  const beats=[]
  for(let start=0;start<n;) {
    if(!weights[start]) {start++;continue}
    let end=start
    while(end<n && weights[end]) {
      signal[end]/=weights[end]; periods[end]/=weights[end]; end++
    }
    const path=follow(signal.subarray(start,end),periods.subarray(start,end))
    for(const t of path) beats.push(start*STEP+t)
    start=end
  }
  if(beats.length<4) return empty
  const sections=reconcile(windows,beats,bands)
  sections.at(-1).end=samples.length/RATE
  const duration=samples.length/RATE
  const totals=new Map()
  for(const s of sections) {
    if(!s.taal) continue
    const key=s.taal+s.sam
    const prior=totals.get(key) || {taal:s.taal,sam:s.sam,confidence:s.confidence,length:0}
    prior.length+=s.end-s.start
    totals.set(key,prior)
  }
  const winning=[...totals.values()].sort((a,b)=>b.length-a.length)[0]
  const gaps=beats.slice(1).map((t,i)=>t-beats[i])
  const accepted=winning && winning.length>=duration*.38
  return {beats,bpm:60/median(gaps),sections,taal:accepted?winning.taal:null,
    sam:accepted?winning.sam:null,confidence:accepted?winning.confidence:0}
}
