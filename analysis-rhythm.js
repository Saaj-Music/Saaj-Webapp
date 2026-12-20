import { FFT, RATE, HOP, STEP, clamp } from './analysis-dsp.js'
// Test the written theka separately from the bass contour. Compare the
// attacks within a matra and the return of drum colour over whole cycles.
import {entries} from './tabla-data.js'
const models=entries.filter(t=>t.unit===1).flatMap(t=>t.patterns.flatMap((pattern,variant)=>{
  if(pattern.playbackOnly)return []
  const cells=pattern.cells.map(c=>c.split(' '))
  const onset=cells.map(c=>c[0]==='-'?0:1)
  const bass=cells.map(c=>/^(Dh|G)/i.test(c[0])?1:0)
  const half=cells.map(c=>c.length>1&&c[Math.floor(c.length/2)]!=='-'?1:0)
  return {taal:t.name,m:cells.length,variant,on:normalize(onset),bass:normalize(bass),half:normalize(half)}
}))
// Positive spectral flux peaks before the strike. Correct the measured
// lead of the 512-sample window in 128-sample hops, including its centre.
const attackLead=2.8
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length
// A slow theka often exposes a faster subdivision. Link successive attacks
// by local period, allowing one missing stroke. A gradual ritardando can
// accumulate without weakening the pulse at either end of the phrase.
function flexiblePath(signal) {
  const peaks=[],links=[]
  let best=null
  for(let i=2;i<signal.length-2;i++){
    if(signal[i]<.32||signal[i]<=signal[i-1]||signal[i]<Math.max(...signal.subarray(i-2,i+3)))continue
    const reward=Math.min(2.8,Math.log1p(signal[i]))-.31, row=[]
    for(let j=peaks.length-1;j>=0&&i-peaks[j]<=172;j--){
      for(const steps of [1,2]){
        const p=(i-peaks[j])/steps
        if(p<13||p>104)continue
        let value=0,parent=null
        for(const prior of links[j]){
          const delta=p/prior.p-1
          const score=prior.value-52*delta**2/steps
          if(Math.abs(delta)<.28&&score>value){value=score;parent=prior}
        }
        value+=reward-(steps===2 ? .78 : 0)
        if(value<=0||steps===2&&!parent)continue
        const link={i,p,steps,value,parent,start:peaks[j]}
        row.push(link)
        if(!best||value>best.value)best=link
      }
    }
    peaks.push(i)
    links.push(row.sort((a,b)=>b.value-a.value).slice(0,16))
  }
  if(!best||best.value<10||signal.length-best.i>130)return []
  const path=[]
  for(let link=best;link;link=link.parent){
    path.push(link.i)
    if(link.steps===2)path.push(Math.round(link.i-link.p))
    if(!link.parent)path.push(link.start)
  }
  return path.length>=18&&path.at(-1)<130?path.reverse():[]
}

function countTheka(bands){
  const n=bands[0].length
  const attacks=bands.slice(2,5).map(b=>normalize(b,3))
  const signal=normalize(smooth(attacks[0].map((x,i)=>x+2*attacks[1][i]+attacks[2][i]),1),3)
  const peaks=[]
  const per=acf(signal,130)
  for(let p=11;p<=108;p++){
    if(per[p]>.05&&per[p]===Math.max(...per.subarray(p-2,p+3)))peaks.push(p)
  }
  const at=i=>Math.min(2.5,Math.max(...signal.subarray(Math.max(i-2,0),i+3)))
  const winners=new Map(), variations=new Map()
  const elastic=flexiblePath(signal)
  const paths=peaks.sort((a,b)=>per[b]-per[a]).slice(0,6).map(p=>({
    p,path:follow(signal,new Float32Array(n).fill(p)).map(t=>Math.round(t/STEP-attackLead))
  }))
  if(elastic.length)paths.push({path:elastic,p:(elastic.at(-1)-elastic[0])/(elastic.length-1)})
  for(const {path,p} of paths){
    for(const step of [1,2,4]){
      if(p*step>130||p*step<14||path.length<step*12)continue
      for(let phase=0;phase<step;phase++){
        const points=path.filter((_,i)=>i%step===phase)
        const grid=points.slice(0,-1),size=grid.length
        const on=grid.map(at)
        const mid=grid.map((x,i)=>at(Math.round((x+points[i+1])/2)))
        const contrast=mean(on)-mean(mid)
        if(mean(on)<.62||contrast<.055)continue
        const bass=normalize(grid.map(i=>bands[0][Math.min(i+4,n-1)]+.4*bands[1][Math.min(i+4,n-1)]),2)
        const lanes=[normalize(on,2),normalize(mid,2),bass]
        const cache=new Map()
        for(const model of models){
          const m=model.m
          if(size<1.8*m||m<5)continue
          if(!cache.has(m)){
            let xy=0,xx=0,yy=0
            for(const x of lanes)for(let i=m;i<size;i++){
              xy+=x[i]*x[i-m];xx+=x[i]**2;yy+=x[i-m]**2
            }
            cache.set(m,xy/Math.sqrt(1e-6+xx*yy))
          }
          const repeat=cache.get(m)
          if(repeat<.12)continue
          const weight=[.35,.4,.5]
          for(let sam=0;sam<m;sam++){
            let total=0,first=0
            for(let i=0;i<size;i++){
              const j=mod(i-sam,m)
              total+=weight[0]*lanes[0][i]*model.on[j]+weight[1]*lanes[1][i]*model.half[j]+weight[2]*bass[i]*model.bass[j]
              if(i===m-1)first=total
            }
            const weak=Math.min(first/m,(total-first)/(size-m))
            if(weak<.11)continue
            const likelihood=.7*total/size+.3*weak
            const score=likelihood+.4*repeat+.14*Math.min(1,contrast)+.09*mean(on)
            const map=path===elastic?variations:winners
            if(score>(map.get(model.taal)?.score||0)){
              const midFit=mean(lanes[1].map((x,i)=>x*model.half[mod(i-sam,m)]))
              const bassFit=mean(bass.map((x,i)=>x*model.bass[mod(i-sam,m)]))
              map.set(model.taal,{score,likelihood,repeat,taal:model.taal,variant:model.variant,sam,points,midFit,bassFit})
            }
          }
        }
      }
    }
  }
  const candidates=map=>[...map.values()].sort((a,b)=>b.score-a.score)
  const fixed=candidates(winners), variable=candidates(variations)
  return {fixed,variable}
}
// A complete cycle can span more than a single analysis window. Use a second
// count on short uninterrupted performances. Never impose a constant phase
// across free introductions, extended performances or an observed change.
function combineCounts(bands, standard, duration) {
  if(duration<16||duration>90||!standard.beats.length)return standard
  if(standard.beats.some((t,i)=>i&&t-standard.beats[i-1]>1.65))return standard
  const active=standard.sections.filter(s=>s.taal)
  if(new Set(active.map(s=>s.taal)).size>1)return standard
  const {fixed,variable}=countTheka(bands)
  let a=regularCount(fixed,standard,active)
  if(a===false){
    return {...standard,taal:null,sam:null,confidence:0,
      sections:standard.sections.map(s=>({...s,taal:null,sam:null,confidence:0}))}
  }
  if(!a&&!active.length){
    const first=slowCount(fixed),second=slowCount(variable)
    if(first&&second&&first.taal!==second.taal)return standard
    a=second||first
  }
  if(!a)return standard
  const beats=a.points.map(i=>(i+attackLead)*STEP)
  const confidence=clamp(a.score*.65,.4,.9)
  const sections=[]
  for(let j=0;j<beats.length;j+=8){
    const end=Math.min(j+8,beats.length)
    const times=beats.slice(Math.max(0,j-1),end)
    const bpm=60/median(times.slice(1).map((t,k)=>t-times[k]))
    sections.push({start:j?beats[j]:0,end:beats[end]??duration,bpm,taal:a.taal,sam:a.sam,variant:a.variant,confidence})
  }
  return {beats,bpm:median(sections.map(s=>s.bpm)),sections,taal:a.taal,sam:a.sam,variant:a.variant,confidence}
}


function regularCount(fixed,standard,active){
  const [a,b]=fixed
  if(!a)return null
  const margin=a.score-(b?.score||0)
  const name=active[0]?.taal
  if(name===a.taal&&standard.taal)return null
  const count=models.find(t=>t.taal===a.taal).m
  const cycles=a.points.length/count
  const intervals=a.points.slice(1).map((t,i)=>t-a.points[i])
  const pace=mean(intervals)
  const spread=Math.sqrt(mean(intervals.map(t=>(t/pace-1)**2)))
  const ratio=60/(STEP*pace*standard.bpm)
  // A regular faster subdivision can explain a competing tempo. A jagged
  // grid or a 3:2 reinterpretation needs independent confirmation.
  const consistent=Math.abs(Math.log2(ratio)-Math.round(Math.log2(ratio)))<.12
  const strong=a.score>=.94&&a.likelihood>.37&&a.repeat>.38&&margin>.04
  const supported=a.score>=.75&&a.likelihood>.33&&a.repeat>.19&&margin>.035
  if(name&&name!==a.taal){
    const related=contours[name].length===count
    if(!related&&active.length>standard.sections.length*.3){
      if(standard.confidence<.67&&a.score>.77&&margin>.035&&a.repeat>.3){
        return false
      }
      return null
    }
    // Repetition alone does not distinguish two thekas of the same length.
    if(related&&standard.taal&&a.likelihood<.45)return null
    if(!strong||(active.length===standard.sections.length&&standard.confidence>.7))return null
  }else if(!supported||(!contours[a.taal]&&(!strong||cycles<2.3)))return null
  if(active.length&&(!consistent||Math.abs(ratio-1)>.2&&active.length>standard.sections.length/2))return null
  if(!contours[a.taal]&&a.repeat<.5)return null
  if(spread>.065&&(!consistent||a.score<1||a.repeat<.65))return null
  return a
}

// An extended passage can have a stable local pulse despite a large
// end-to-end change in speed. Compare beat-to-beat jitter with overall
// spread. Require a distinctive count across more than two full cycles.
function slowCount(rank) {
  const [a,b]=rank
  if(!a||a.score<.9||a.repeat<.5||a.likelihood<.34)return null
  const m=models.find(t=>t.taal===a.taal).m
  if(a.points.length<2.75*m&&!(a.score>1.1&&a.repeat>.6))return null
  const margin=a.score-(b?.score||0)
  if(margin<.05&&!(margin>.015&&a.bassFit>.8))return null
  if(a.midFit<.2&&a.bassFit<.65)return null
  const intervals=a.points.slice(1).map((t,i)=>t-a.points[i])
  const pace=mean(intervals)
  if(pace<40||pace>132)return null
  const jitter=Math.sqrt(mean(intervals.slice(1).map((x,i)=>((x-intervals[i])/pace)**2)))
  if(jitter>.08||intervals.some(x=>Math.abs(x/pace-1)>.35))return null
  return a
}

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
  const bands = Array.from({length:6}, () => new Float32Array(frames))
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
    // Retain absolute bass share before log compression. A high click
    // leaks a periodic signal into the low bins even without a bass stroke.
    bands[5][t]=(bands[0][t]+bands[1][t])/(total+1e-12)
    for(let k=0;k<2;k++) bands[k][t] = Math.log(bands[k][t]+floor**2)
    if (!(t%300)) progress(t/frames*0.45)
  }
  return bands
}

// A fill can sound like the main beat. Demand repeats at several multiples
// and compare all rotations of the doubled count before changing the grid.
function pulseSupport(p,c){
  let score=0
  for(let i=1;i<=4;i++){
    const j=Math.round(i*p)
    if(j+2>=c.length)return 0
    score+=Math.max(...c.subarray(j-2,j+3))
  }
  return score/4
}
function challenge(pick,low,body,tick,c,stroke){
  if(pick.m!==6&&pick.m!==8)return pick
  const p=pick.p/2,j=Math.round(p),m=pick.m*2
  const fallback=pulseSupport(pick.p,c)<.08&&pick.recurrence<.2?null:pick
  if(p<14||pulseSupport(p,c)<=.14||tick[j]<.18||stroke(j)<.08)return fallback
  const taal=pick.m===6?'Ektaal':'Teentaal'
  const y=normalize(contours[taal])
  const offset=Math.round(pick.offset%p),samples=[]
  for(let i=offset;i+5<low.length;i+=p){
    const k=Math.round(i)
    samples.push(.75*low[k+4]+.25*body[k+3])
  }
  if(samples.length<1.5*m)return fallback
  const x=normalize(samples)
  const rotations=y.map((_,phase)=>({phase,score:mean(x.map((v,i)=>v*y[mod(i-phase,m)]))})).sort((a,b)=>b.score-a.score)
  const {phase,score}=rotations[0]
  if(score<=.6||score<rotations[1].score+.04||score<pick.contrast-.16)return fallback
  return {...pick,m,p,phase,taal,offset,contrast:score}
}

// When there is only one sam in the excerpt, first infer a matra
// independently of the taal. Require the start of the pattern to return.
function partialCycle(pulse,low,body,tick,c,stroke,landing=null){
  // Try the stricter repeat test first. A phrase ending can rescue a count
  // with less than two beats repeated only with a very clear bass contour.
  const short=landing!==null
  const options=[]
  const length=pulse.length
  const max=Math.min(short?130:120,Math.floor(length/(short?7:12)))
  const gate=short
    ? {tick:.07,stroke:.03,support:.06,twice:.05,peak:.5}
    : {tick:.18,stroke:.065,support:.15,twice:.12,peak:.75}
  for(let j=short?15:22;j<=max;j++){
    if(tick[j]<gate.tick||stroke(j)<gate.stroke||pulseSupport(j,c)<gate.support||
      tick[j]!==Math.max(...tick.subarray(j-2,j+3)))continue
    const twice=Math.max(...tick.subarray(2*j-3,2*j+4))
    if(twice<gate.twice)continue
    let p=j,offset=0,peak=gate.peak
    for(let period=j-1;period<=j+1;period+=.25){
      const count=Math.floor(length/period)
      for(let pos=0;pos<j;pos++){
        let total=0
        for(let k=0;k<count;k++)total+=pulse[Math.round(pos+k*period)]||0
        if(total/count>peak){p=period;offset=pos;peak=total/count}
      }
    }
    if(peak<=gate.peak)continue
    const bass=[],upper=[]
    for(let t=offset;t+9<length;t+=p){
      bass.push(low[Math.round(t)+6]);upper.push(body[Math.round(t)+4])
    }
    const x=normalize(bass),y=normalize(upper)
    for(const [taal,form] of Object.entries(contours)){
      const m=form.length
      if(m<10)continue
      if(short ? x.length<.8*m||x.length>1.35*m : x.length<m+2||x.length>1.5*m)continue
      for(let phase=0;phase<Math.min(x.length,m);phase++){
        const shape=normalize(x.map((_,k)=>form[mod(k-phase,m)]))
        const contrast=mean(shape.map((v,i)=>v*(.7*x[i]+.3*y[i])))
        if(short){
          const arrival=offset+p*phase
          const k=Math.round(arrival)
          const hit=Math.max(...pulse.subarray(Math.max(0,k-2),k+3))
          const phrase=landing(arrival)
          const weight=contrast+.12*Math.min(peak,2)+.25*(tick[j]+twice)+.05*Math.min(hit,3)+.16*phrase
          options.push({taal,m,p,phase,offset,contrast,weight,phrase,hit,peak})
          continue
        }
        const weight=contrast+.15*peak+.3*tick[j]+.2*twice
        options.push({taal,m,p,phase,offset,contrast,weight})
      }
    }
  }
  const [best,second]=options.sort((a,b)=>b.weight-a.weight)
  if(!best||!second)return null
  if(short){
    if(best.contrast<.76||best.weight-second.weight<.06||best.peak<1.1)return null
    // At a cut just after the proposed landing there is no following
    // matra for confirmation. Require a sustained arrival or a clear attack.
    const terminal=best.offset+(best.phase+1)*best.p>=length
    if(best.hit<(terminal?2:1)&&best.phrase<.3)return null
    return best
  }
  if(best.contrast<.65||best.weight-second.weight<.045)return null
  const {beats}=align({...best,start:0,pulse},length*STEP)
  let agreement=0,count=0
  for(let i=best.m;i<beats.length;i++){
    const a=Math.round(beats[i]/STEP)+4,b=Math.round(beats[i-best.m]/STEP)+4
    if(a<length){agreement+=low[a]*low[b];count++}
  }
  return agreement>0&&count>=2?best:null
}

// Measure pitched arrivals independently of percussion. Compare the chroma
// leading into each possible landing with its sustain. A passing ornament
// changes pitch twice and a drone lacks an approach, so neither is a cue.
function phraseLandings(samples) {
  const fft=new FFT(1024), stride=4
  const frames=[]
  for(let i=0;i+1024<=samples.length;i+=stride*HOP){
    const amp=fft.frame(samples,i)
    const pitch=new Float64Array(12)
    for(let k=11;k<140;k++){
      if(amp[k]<=amp[k-1]||amp[k]<amp[k+1])continue
      const shift=.5*(amp[k-1]-amp[k+1])/(amp[k-1]+amp[k+1]-2*amp[k])
      const midi=Math.round(69+12*Math.log2((k+shift)*RATE/1024/440))
      pitch[midi%12]+=amp[k]
    }
    frames.push(pitch)
  }
  const average=(a,b)=>{
    const v=new Float64Array(12)
    for(let i=a;i<b;i++)for(let j=0;j<12;j++)v[j]+=frames[i][j]
    const power=Math.hypot(...v)
    return power>1e-6?v.map(x=>x/power):null
  }
  const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0)
  const score=new Float64Array(frames.length)
  for(let i=5;i+7<frames.length;i++){
    const before=average(i-5,i-1),on=average(i+1,i+4),after=average(i+4,i+7)
    if(before&&on&&after)score[i]=Math.max(0,dot(on,after)-dot(before,on))
  }
  return tick=>score[Math.round((tick+attackLead-4)/stride)]||0
}

function readWindow(bands, start, end, landing) {
  // A recurring drone can give a strong periodicity in the absence of drums.
  // Look for a ringing bass attack (about 9 dB in 93 ms) across the passage.
  let rises=0, balance=0, audibleBass=0
  for(let i=start+8;i<end;i++){
    if(bands[0][i]-bands[0][i-8]>2)rises++
    if(bands[5][i]>.005)audibleBass++
    balance+=bands[0][i]-bands[1][i]
  }
  const weakBass=audibleBass<.08*(end-start-8)||rises<.05*(end-start-8)||balance < -3*(end-start-8)
  const [deep,upper,bassFlux,mid,high] = bands.slice(0,5).map(x => normalize(x.slice(start,end),2.5))
  const n = end-start
  const bass = deep.map((x,i) => .75*x+.25*upper[i])
  const pulse = normalize(smooth(mid.map((x,i) => .5*x+.25*(bassFlux[i]+high[i])),1))
  const low = smooth(bass,3), body = smooth(upper,3)
  const limit = Math.min(1800,Math.floor(n/1.15))
  const a = acf(bass,limit), b = acf(upper,limit), c = acf(pulse,limit)
  // A metronome can give a perfect pulse, even in the bass band. If
  // successive low envelopes are nearly identical there is no evidence
  // for a particular rotation. Keep the pulse alone.
  let uniform=false
  for(let j=16;j<=105;j++){
    if(c[j]<.55||c[j]<c[j-1]||c[j]<c[j+1])continue
    let error=0,power=0
    for(let k=j;k<n;k++){
      error+=(bass[k]-bass[k-j])**2
      power+=bass[k]**2+bass[k-j]**2
    }
    if(error<.05*power){uniform=true;break}
  }
  if(weakBass||uniform){
    // Preserve a clean click or chhene pulse without proposing a tabla cycle.
    let p=0,score=.42
    for(let j=20;j<110&&2*j<c.length;j++){
      if(c[j]>score&&c[j*2]>.26){score=c[j];p=j}
    }
    return p?{start,end,p,pulse,taal:null,confidence:0,pulseOnly:true}:null
  }
  const d = acf(bassFlux,limit), e = acf(mid,limit), h = acf(high,260)
  const cycle = a.map((v,i) => n>1300 ? .4*v+.3*b[i]+.1*d[i]+.2*e[i] : .65*v+.2*b[i]+.15*c[i])
  const tick = c.map((v,i) => v+.4*d[i])
  const peaks = []
  for (let i=74; i<limit-6; i++) {
    if (cycle[i]>.055 && cycle[i]>=Math.max(...cycle.subarray(i-6,i+7))) peaks.push(i)
  }
  peaks.sort((i,j) => cycle[j]-cycle[i])
  let best = null, prior=null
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
        const prop={taal,p,phase,offset,weight,contrast,rank,recurrence:cycle[lag],m}
        if(!best||rank>best.rank)best=prop
        if(!prior||weight>prior.weight)prior=prop
      }
    }
  }
  // Keep the pulse even when there is no reliable left-hand contour.
  let peak=.12, period=0
  for(let i=20;i<110;i++) {
    const vote=(tick[i]+.46*tick[2*i]+.28*tick[3*i]) * Math.exp(-.56*Math.log(i/46)**2)
    if(vote>peak) { peak=vote; period=i }
  }
  if(best&&prior&&(prior.taal===best.taal ||
    (Math.abs(Math.log(prior.p*prior.m/(best.p*best.m)))<.045&&best.m<prior.m)))best=prior
  if(best){
    const j=Math.round(best.p),bpm=60/(best.p*STEP)
    const stroke=.3*d[j]+.5*e[j]+.2*h[j]
    const pulseClarity=tick[j]
    const solid=pulseClarity>.24&&stroke>.10&&bpm>=80&&bpm<=270
    const faint=pulseClarity<.15&&stroke<.06&&best.recurrence<.16
    const cycles=n/(best.m*best.p)
    const repeated=best.recurrence>.16&&cycles>=3
    const slow=cycles<1.9&&pulseClarity>.18&&stroke>.075
    const distinct=pulseClarity>.4&&stroke>.17
    const enough=solid?(repeated||slow||distinct?1.03:1.1):(faint?1.25:1.15)
    const plausible=best.recurrence>.065||best.weight>1.32||(slow&&best.recurrence>.025&&best.weight>1.15)
    const uncertain=!solid&&!slow&&bpm<100&&best.recurrence<.14&&best.weight<1.25
    const short=best.weight>=enough&&best.contrast>.48&&plausible&&!uncertain
    const regular=best.weight>=1.06&&best.contrast>.52&&best.recurrence>.085&&cycles>1.35
    if(n*STEP<=15?short:regular){
      const match=n*STEP<=15?challenge(best,low,body,tick,c,j=>.3*d[j]+.5*e[j]+.2*h[j]):best
      if(match)return {...match,start,end,confidence:clamp(.48+(best.weight-1)*.58,0,.96),pulse}
    }
  }
  if(n*STEP<=15){
    const stroke=j=>.3*d[j]+.5*e[j]+.2*h[j]
    const partial=partialCycle(pulse,low,body,tick,c,stroke)
    if(partial)return {...partial,start,end,confidence:.55,pulse}
    const candidate=partialCycle(pulse,low,body,tick,c,stroke,landing)
    if(candidate)return {...candidate,start,end,confidence:.51,pulse}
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
  for(let i=final;i>=0;i=links[i]) beats.push((i+attackLead)*STEP)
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
      const time=(i+attackLead)*STEP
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

// Keep the sam rotation of the chosen theka while allowing its attacks
// to move. Unconstrained beat tracking can jump to a nearby subdivision.
function align(w,duration){
  const {p,offset,phase,m,pulse}=w
  const radius=Math.min(18,Math.round(p*.53))
  const size=2*radius+1
  const links=[], penalty=Float64Array.from({length:size},(_,i)=>42*(i/p)**2)
  let last=new Float64Array(size)
  for(let t=offset-p;t<pulse.length+p;t+=p){
    const parent=new Uint8Array(size)
    const next=new Float64Array(size)
    for(let a=0;a<size;a++){
      let best=-Infinity
      for(let b=0;b<size;b++){
        const score=last[b]-penalty[Math.abs(a-b)]
        if(score>best){best=score;parent[a]=b}
      }
      const i=Math.round(t)+a-radius
      next[a]=best+(i>=2&&i<pulse.length-2?clamp(pulse[i],-1,3):0)-.6*((a-radius)/radius)**2
    }
    last=next;links.push(parent)
  }
  const beats=[]
  let j=last.indexOf(Math.max(...last)),sam=0
  for(let k=links.length-1;k>=0;k--){
    const t=(w.start+offset+(k-1)*p+j-radius+attackLead)*STEP
    if(t>=0&&t<duration){
      beats.push(t)
      sam=mod(phase+1-k,m)
    }
    j=links[k][j]
  }
  return {beats:beats.reverse(),sam}
}

export function rhythm(samples, progress=()=>{}) {
  const empty={beats:[],bpm:null,sam:null,taal:null,confidence:0,sections:[]}
  const bands=features(samples,progress), n=bands[0].length
  if(n<280) return empty
  const width=Math.min(n,Math.round(21/STEP))
  const count=1+Math.ceil((n-width)/(width/4))
  const windows=[]
  const landing=n*STEP<=15 ? phraseLandings(samples) : null
  for(let i=0;i<count;i++) {
    const start=Math.round(i*(n-width)/Math.max(1,count-1))
    const w=readWindow(bands,start,start+width,landing)
    if(w) windows.push(w)
    progress(.45+.45*(i+1)/count)
  }
  if(!windows.length) return empty
  // With less than one and a half cycles, an unconstrained path may jump
  // exactly one subdivision. Keep its phase attached to the fitted matras.
  if(count===1 && windows[0].taal && windows[0].m*windows[0].p>n*.67){
    const w=windows[0],duration=samples.length/RATE
    const {beats,sam}=align(w,duration)
    const bpm=60/(w.p*STEP)
    const {taal,confidence}=w
    return {beats,bpm,sam,taal,confidence,sections:[{start:0,end:duration,bpm,sam,taal,confidence}]}
  }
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
  if(windows.every(w=>w.pulseOnly)){
    const gaps=beats.slice(1).map((t,i)=>t-beats[i])
    return {...empty,beats,bpm:60/median(gaps)}
  }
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
  return combineCounts(bands,{beats,bpm:60/median(gaps),sections,taal:accepted?winning.taal:null,
    sam:accepted?winning.sam:null,confidence:accepted?winning.confidence:0},duration)
}
