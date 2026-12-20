import { FFT, RATE } from './analysis-dsp.js'

const step=.25
// Independent longer frames resolve a low drone which can be masked by
// the most prominent melody and lost in the short-window note lattice.
export function tonalFrames(samples){
  const fft=new FFT(4096),frames=[]
  for(let i=0; i*step<samples.length/RATE;i++){
    const spec=fft.frame(samples,Math.round((i+.5)*step*RATE)-fft.n/2)
    const bins=new Float32Array(60)
    let top=0
    for(let k=25;k<=470;k++)top=Math.max(top,spec[k])
    if(top>.001)for(let k=25;k<=470;k++){
      if(spec[k]<top*.022||spec[k]<=spec[k-1]||spec[k]<spec[k+1])continue
      const a=Math.log(spec[k-1]+1e-9),b=Math.log(spec[k]),c=Math.log(spec[k+1]+1e-9)
      const f=(k+.5*(a-c)/(a-2*b+c))*RATE/fft.n
      const exact=69+12*Math.log2(f/440),m=Math.round(exact)
      const power=Math.sqrt(spec[k]/top)
      if(m>=36&&m<96)bins[m-36]=Math.max(bins[m-36],power*(1-.8*(exact-m)**2))
    }
    frames.push(bins)
  }
  return frames
}

function profile(frames,notes,a,b){
  const bands=new Float64Array(60),presence=new Float64Array(12)
  const tone=new Float64Array(12),arrive=new Float64Array(12)
  let active=0
  for(let i=a;i<b;i++){
    let energy=false
    const f=frames[i]
    for(let k=0;k<60;k++)if(f[k]){
      bands[k]+=f[k]
      energy=true
    }
    for(let k=0;k<12;k++)presence[k]+=Math.max(f[k],f[k+12],f[k+24],f[k+36],f[k+48])
    if(energy)active++
  }
  let lo=0,hi=notes.length
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(notes[mid].end<=a*step)lo=mid+1
    else hi=mid
  }
  for(let i=lo;i<notes.length;i++){
    const n=notes[i]
    if(n.start>=b*step)break
    const hold=Math.min(b*step,n.end)-Math.max(a*step,n.start)
    if(hold<=0)continue
    tone[n.midi%12]+=hold*(.5+n.confidence*.5)
    if(hold>.23)arrive[n.midi%12]+=Math.min(1,hold)*(!notes[i+1]||notes[i+1].start-n.end>.12?1:.45)
  }
  const score=new Float64Array(12),drone=new Float64Array(12)
  for(let k=0;k<12;k++){
    let sum=0
    for(let j=k;j<60;j+=12)sum+=(bands[j]/(active||1))**1.5
    drone[k]=sum+.45*presence[k]/(active||1)
  }
  for(let k=0;k<12;k++){
    const p=(k+7)%12,m=(k+5)%12
    score[k]=drone[k]+.55*drone[p]+(tone[k]+.18*arrive[k]+.48*tone[p]+.08*tone[m])/(active*step||1)
  }
  const best=score.indexOf(Math.max(...score))
  return {best,score,drone,active,bands}
}
// A new tonic requires two distinct sustained spectral anchors. In
// particular a phrase landing on Pa over an unchanged Sa does not qualify.
const margin=({score,best})=>1-Math.max(...score.filter((_,k)=>k!==best))/score[best]
function change(left,right) {
  const a=left.best,b=right.best
  if(a===b||left.active<24||right.active<24)return 0
  const fall=1-right.drone[a]/left.drone[a],rise=1-left.drone[b]/right.drone[b]
  if(!(fall>.48&&rise>.48))return 0
  if(Math.min(left.drone[a],right.drone[b])<.65)return 0
  const edge=Math.min(margin(left),margin(right))
  if(edge<.12)return 0
  return edge+(fall+rise)/2
}
// Test the relative key independently of the single loudest note.
// Compare all octaves in place, so a change in voicing alone cannot
// qualify. Measure separation from both the unshifted and runner-up fits.
function similarity(x,y,shift){
  let dot=0,xx=0,yy=0
  for(let k=0;k<60;k++){
    dot+=x[k]*(y[k+shift]||0)
    xx+=x[k]*x[k];yy+=y[k]*y[k]
  }
  return dot/Math.sqrt(xx*yy||1)
}
function displacement(left,right){
  if(left.active<28||right.active<28)return 0
  const base=similarity(left.bands,right.bands,0)
  if(base>.88)return 0
  let best=base,second=0,delta=0
  for(let d=-6;d<=6;d++)if(d){
    const v=similarity(left.bands,right.bands,d)
    if(v>best){second=best;best=v;delta=d}
    else second=Math.max(second,v)
  }
  return best>.8&&best-second>.09?delta:0
}
export function detectScale(frames,notes,fallback){
  const len=frames.length
  const scan=(a,b)=>profile(frames,notes,Math.max(0,a),Math.min(len,b))
  const whole=scan(0,len)
  const candidates=[]
  // Eight seconds establish the local pitch centre. Check a wider view
  // for sustained evidence, then refine the cut within a quarter second.
  for(let i=32;i<=len-32;i+=4){
    const left=scan(i-32,i),right=scan(i,i+32)
    let score=change(left,right)
    const close=displacement(left,right)
    if(!score&&!close&&similarity(left.bands,right.bands,0)>.84)continue
    const before=scan(i-64,i),after=scan(i,i+64)
    const delta=displacement(before,after)
    if(delta){
      const gain=similarity(left.bands,right.bands,delta)-similarity(left.bands,right.bands,0)
      if(delta!==close&&gain<.03)continue
      const fit=similarity(before.bands,after.bands,delta)+similarity(left.bands,right.bands,delta)
      candidates.push({i,score:1+fit+gain,delta})
      continue
    }
    if(!score||before.best!==left.best||after.best!==right.best||!change(before,after))continue
    score+=change(before,after)
    candidates.push({i,score,a:left.best,b:right.best})
  }
  const cuts=[]
  for(const item of candidates.sort((a,b)=>b.score-a.score)){
    if(cuts.some(x=>Math.abs(x.i-item.i)<32))continue
    cuts.push(item)
  }
  const sections=[{start:0,tonic:whole.active>=12?60+whole.best:fallback}]
  let current
  cuts.sort((a,b)=>a.i-b.i)
  for(let [index,{i,a,b,delta}] of cuts.entries()){
    // Confirm across both sections to reject a few bars of accompaniment.
    const prior=scan(cuts[index-1]?.i??0,i),next=scan(i,cuts[index+1]?.i??len)
    if(delta){
      if(displacement(prior,next)!==delta)continue
      // Combine votes in one register before deciding the tonic.
      const pooled=prior.score.map((v,k)=>v+next.score[(k+delta+12)%12])
      a=current??pooled.indexOf(Math.max(...pooled))
      b=(a+delta+12)%12
    }else if(prior.best!==a||next.best!==b||!change(prior,next))continue
    if(current!==undefined&&current!==a)continue
    let cut=i,best=-Infinity
    for(let j=i-12;j<=i+12;j++){
      const x=scan(j-12,j),y=scan(j,j+12)
      const match=f=>similarity(f.bands,prior.bands,0)-similarity(f.bands,next.bands,0)
      const farX=scan(j-56,j),farY=scan(j,j+56)
      const value=delta?5*similarity(farX.bands,farY.bands,delta)+match(x)-match(y):x.drone[a]-x.drone[b]+y.drone[b]-y.drone[a]
      if(value>best){cut=j;best=value}
    }
    if(current===undefined)sections[0].tonic=60+a
    // The pitch lattice can place a new attack slightly before the FFT
    // boundary. Label the attack with its incoming Sa in that case.
    const raw=cut*step
    let start=raw,distance=step/2
    for(const note of notes){
      if(note.start>raw+distance)break
      if(Math.abs(note.start-raw)<distance){
        start=note.start;distance=Math.abs(note.start-raw)
      }
    }
    sections.push({start,tonic:60+b})
    current=b
  }
  return sections
}
