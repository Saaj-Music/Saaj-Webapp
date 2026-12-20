// TunerPitch.swift adapted for the Web Audio sample stream. Keep pitch
// estimation independent of the selected tuning note and the last result.
export const presets = {
  Tabla: {},
  Guitar: {Standard:[40,45,50,55,59,64], 'Drop D':[38,45,50,55,59,64], DADGAD:[38,45,50,55,57,62], 'Open G':[38,43,50,55,59,62], 'Open D':[38,45,50,54,57,62], 'Half step down':[39,44,49,54,58,63]},
  Harmonium: {},
  Piano: {},
  Bass: {'4 strings':[28,33,38,43], '5 strings':[23,28,33,38,43], 'Drop D':[26,33,38,43]},
  Violin: {Standard:[55,62,69,76]},
  Cello: {Standard:[36,43,50,57]},
  Ukulele: {'High G':[67,60,64,69], 'Low G':[55,60,64,69]},
  Chromatic: {}
}
export const hz = (midi, a=440) => a * 2 ** ((midi-69)/12)
export const midiOf = (f,a=440) => 69+12*Math.log2(f/a)
export const cents = (a,b) => 1200*Math.log2(a/b)
export function closestString(notes,f,a=440) {
  return notes.reduce((aKey,bKey)=>Math.abs(cents(f,hz(aKey,a)))<=Math.abs(cents(f,hz(bKey,a)))?aKey:bKey)
}

function fft(r,i) {
  const n=r.length
  for (let k=1,j=0;k<n;k++) {
    let b=n>>1
    for (;j&b;b>>=1) j^=b
    j^=b
    if(k<j){ const t=r[k];r[k]=r[j];r[j]=t }
  }
  for(let l=2;l<=n;l<<=1) {
    const c=Math.cos(-2*Math.PI/l), s=Math.sin(-2*Math.PI/l)
    const h=l>>1
    let a=1,b=0
    for(let col=0;col<h;col++) {
      for(let j=col;j<n;j+=l) {
        const k=j+h
        const x=r[k]*a-i[k]*b, y=r[k]*b+i[k]*a
        r[k]=r[j]-x; i[k]=i[j]-y; r[j]+=x; i[j]+=y
      }
      const tmp=a*c-b*s
      b=b*c+a*s; a=tmp
    }
  }
}

// Hann window and log interpolation of local spectral maxima. The power
// normalisation rejects diffuse noise independently of recording volume.
function peaksOf(samples, rate, mode) {
  const count=Math.min(samples.length,Math.round(rate*(mode==='dayan' ? .122 : .18)))
  const n=2**Math.ceil(Math.log2(2*count))
  const r=new Float32Array(n),i=new Float32Array(n)
  let weight=0,power=0,mean=0
  for(let k=0;k<count;k++)mean+=samples[samples.length-count+k]
  mean/=count
  for(let k=0;k<count;k++) {
    const w=.5-.5*Math.cos(2*Math.PI*k/count)
    r[k]=(samples[samples.length-count+k]-mean)*w
    weight+=w
    power+=r[k]*r[k]
  }
  if(power/count<1e-10)return []
  fft(r,i)
  const step=rate/n, hi=Math.min(n/2-2,Math.floor(6800/step))
  const scale=2*(count*.375)/(power*weight*weight)
  const peaks=[]
  let top=0
  for(let k=0;k<=hi+1;k++) {
    r[k]=(r[k]*r[k]+i[k]*i[k])*scale
    top=Math.max(top,r[k])
  }
  const floor=Math.max(.0005,(mode==='dayan' ? .00055 : .0025)*top)
  for(let k=Math.max(1,Math.floor(23/step));k<=hi;k++){
    if(r[k]<=floor || r[k]<=r[k-1] || r[k]<r[k+1]) continue
    const left=Math.log(r[k-1]||1e-30),mid=Math.log(r[k]),right=Math.log(r[k+1]||1e-30)
    const d=.5*(left-right)/(left+right-2*mid)
    peaks.push({f:(k+d)*step,p:Math.exp(mid-.25*(left-right)*d)})
  }
  peaks.sort((a,b)=>b.p-a.p)
  return peaks[0]?.p>.07 ? peaks.slice(0,24) : []
}

export function pitch(samples, rate, mode='chromatic') {
  if(rate<8000 || samples.length<rate*.075)return null
  const [lo,hi]=({dayan:[120,500],bayan:[35,195],string:[26,1500],reed:[26,2100],chromatic:[26,2100]})[mode]
  const drum=mode==='dayan'||mode==='bayan'
  const peaks=peaksOf(samples,rate,mode)
  if(!peaks.length)return null
  const top=peaks[0]
  const support=mode==='dayan' ? .065 : mode==='bayan' ? .16 : .1
  const partial=(root,n,threshold=.018)=>peaks.find(x=>Math.abs(x.f/(n*root)-1)<threshold)
  if(mode==='dayan' && top.p>.42){
    const f=top.f/3
    const strengths=[1,2,4].map(n=>Math.sqrt((partial(f,n)?.p||0)/top.p))
    if(f>=lo && f<=hi && strengths[0]<.30 && (Math.max(...strengths.slice(1))>=.065||Math.min(...strengths.slice(1))>=.029))
      return {hz:f,confidence:Math.min(1,Math.sqrt(top.p)*1.12),rim:true}
  }
  let winner=null,best=0
  for(const anchor of peaks.slice(0,10)) {
    for(let order=1;order<=8;order++) {
      const root=anchor.f/order
      if(root<lo*.97)break
      if(root>hi*1.03)continue
      let score=0,energy=0,weighted=0,used=0,base=0,gcd=0,series=0
      for(const x of peaks) {
        const n=Math.round(x.f/root)
        if(n<1 || n>12 || used&(1<<n))continue
        const tolerance=Math.max(2.5,x.f*(drum ? .032 : .012))
        const error=Math.abs(x.f-root*n)
        if(error>=tolerance)continue
        used|=1<<n
        const fit=1-.65*(error/tolerance)**2
        const a=Math.sqrt(x.p/top.p)
        if(n===1)base=x
        if(n<=7 && a*fit>=support){
          series|=1<<n
          let b=n
          while(b){ const temp=gcd%b;gcd=b;b=temp }
        }
        score+=(a+Math.sqrt(a))*fit/(1+.14*(n-1))
        weighted+=x.p*fit*x.f/n
        energy+=x.p*fit
      }
      const second=series&4,third=series&8,fourth=series&16
      if(score<=best || energy<.17 || (!base && !(gcd===1 && (second||third))))continue
      const isolated=!second && !third && !fourth
      if(mode==='dayan' && ((isolated && energy<.84) || ((!base || energy<.62) && !(third&&(second||fourth)))))continue
      const rich=mode==='string'&&second&&third&&fourth&&(series&32)
      const f=base && base.p>=top.p*(rich ? .005 : .09) ? base.f : weighted/energy
      if(f<lo || f>hi)continue
      best=score
      winner={hz:f,confidence:Math.min(1,Math.sqrt(energy)*1.12),isolated}
    }
  }
  if(!winner)return null
  if(mode==='dayan' && winner.isolated && peaks.some(x=>{
    const implied=x.f/2
    return implied>=lo && implied<=hi && Math.abs(implied/winner.hz-1)>.045 &&
      Math.abs(x.f/winner.hz-1)>.04 && Math.abs(3*implied/winner.hz-1)>.04 && partial(implied,3,.021)
  })) return null
  if(!drum && winner.hz/2>=lo) {
    const half=winner.hz/2
    const [one,three,five]=[1,3,5].map(n=>partial(half,n,.025))
    if(one && three && five && Math.min(one.p,three.p,five.p)>.01*top.p &&
      Math.abs(three.f/3-five.f/5)<.01*half && Math.abs(one.f-three.f/3)<Math.max(1.7,.012*half)) {
      winner.hz=half
    } else if (mode==='reed' && half<180 && top.p>.20) {
      // Coupled harmonium reeds can attack several cents apart. At least
      // two upper modes must corroborate a rising, slightly flat lower reed.
      const low=partial(half,1,.04)
      const fourth=partial(half,4,.012),sixth=partial(half,6,.012)
      if (low && low.p>top.p*.05 && fourth && sixth &&
          Math.min(fourth.p,sixth.p)>top.p*.05 && low.f<half) winner.hz=half
    }
  }
  return winner
}
