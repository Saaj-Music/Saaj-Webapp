// The melody and beat trackers share a clock but have independent windows.
// The rhythm path uses the same sample rate and hop as the Swift engine.
export const RATE = 11025
export const HOP = 128
export const STEP = HOP / RATE
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
export const midiHz = n => 440 * 2 ** ((n - 69) / 12)
const hzMidi = hz => 69 + 12 * Math.log2(hz / 440)
export const SWAR = ['Sa','re','Re','ga','Ga','Ma','Mā','Pa','dha','Dha','ni','Ni']

// Iterative radix-2 FFT. Precompute all roots and the shuffle once per job.
export class FFT {
  constructor(size) {
    this.n = size
    this.re = new Float64Array(size)
    this.im = new Float64Array(size)
    this.mag = new Float64Array(size / 2 + 1)
    this.swap = new Int32Array(size)
    this.cos = new Float64Array(size / 2)
    this.sin = new Float64Array(size / 2)
    this.window = new Float64Array(size)
    for (let i = 0; i < size; i++) {
      this.swap[i] = (this.swap[i >> 1] >> 1) | (i & 1 ? size >> 1 : 0)
      const r = i * 2 * Math.PI / size
      this.window[i] = 0.5 - 0.5 * Math.cos(r)
      if (i < size / 2) { this.cos[i] = Math.cos(r); this.sin[i] = -Math.sin(r) }
    }
  }
  transform(inverse = false) {
    const {n, re, im, swap, cos, sin} = this
    for (let i = 0; i < n; i++) {
      const j = swap[i]
      if (j <= i) continue
      const a = re[i], b = im[i]
      re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b
    }
    for (let w = 1; w < n; w *= 2) {
      const step = n / (2 * w)
      for (let i = 0; i < n; i += 2 * w) {
        for (let j = i, k = 0; j < i + w; j++, k += step) {
          const p = j + w, s = inverse ? -sin[k] : sin[k], c = cos[k]
          const a = c * re[p] - s * im[p], b = s * re[p] + c * im[p]
          re[p] = re[j] - a; im[p] = im[j] - b
          re[j] += a; im[j] += b
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) re[i] /= n
  }
  frame(samples, offset) {
    const {n, re, im, mag, window} = this
    im.fill(0)
    for (let i = 0; i < n; i++) re[i] = (samples[offset + i] || 0) * window[i]
    this.transform()
    for (let k = 0; k <= n / 2; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k])
    return mag
  }
}

// Spectral peaks below the noise floor cannot vote for subharmonics. Each
// surviving peak supports several alternatives until the full phrase is seen.
const LO = 36, HI = 92, N = HI - LO + 1, TICK = 2 * STEP
const PRIMARY = 6, STATES = PRIMARY + 2
// Independent register evidence for sounds dominated by one harmonic series.
// The loudest peak may be a high reed or string partial. A candidate must
// explain nearly all peak energy, including both even and odd orders. If the
// root is absent, require strong low-order partials with no common divisor.
// An all-even series alone would otherwise justify a false lower octave.
function coherentPitch({freq, amps}, count, shift) {
  if (count < 2) return 0
  let total = 0, top = 0
  for (let j = 0; j < count; j++) {
    total += amps[j]**2
    if (amps[j] > amps[top]) top = j
  }
  let best = 0, result = 0
  for (let h = 1; h <= 12; h++) {
    const root = freq[top] / h
    const key = Math.round(hzMidi(root) - shift)
    if (key > HI) continue
    if (key < LO) break
    let sum = 0, fit = 0, first = 0, odd = 0, even = 0, gcd = 0, last = 0
    for (let j = 0; j < count; j++) {
      const order = Math.round(freq[j] / root)
      if (order < 1 || order > 56) continue
      // Coupled reeds can be slightly detuned. Never accept peaks near
      // a midpoint between adjacent partials, even high in the series.
      const tolerance = Math.max(3, (order <= 5 ? .029 : .014) * freq[j])
      if (Math.abs(freq[j] - root*order) > Math.min(.24*root, tolerance)) continue
      fit += amps[j]**2
      if (last === order) continue
      last = order
      if (order === 1) first = amps[j]
      if (amps[j] > .09 && order <= 8) {
        let k = order
        while (k) { const r = gcd % k; gcd = k; k = r }
      }
      if (order % 2) odd += amps[j]
      else even += amps[j]
      sum += Math.sqrt(amps[j]) / (1 + .012*(order-1))
    }
    const rooted = first > .12 || (gcd === 1 && odd > .40 && even > .30)
    if (fit > .91*total && rooted && odd > .15 && even > .16 && sum > best) {
      best = sum
      result = key
    }
  }
  return result
}

function candidates(m, fftSize, scores, fundamental, harmonics, partial, tuning, peaks, residual) {
  let peak = 0, power = 0
  const bin = RATE / fftSize
  const last = Math.floor(4200 / bin)
  for (let i = 7; i <= last; i++) {
    peak = Math.max(peak, m[i])
    power += m[i] * m[i]
  }
  partial.fill(0); scores.fill(0); fundamental.fill(0); harmonics.fill(0)
  if (peak < 0.001) return 0
  const floor = Math.max(peak * 0.044, 0.65 * Math.sqrt(power / last))
  let count = 0
  for (let i = 7; i < last; i++) {
    if (m[i] < floor || m[i] < m[i-1] || m[i] <= m[i+1]) continue
    const a = Math.log(m[i-1] + 1e-9), b = Math.log(m[i]), c = Math.log(m[i+1] + 1e-9)
    const offset = clamp(0.5 * (a - c) / (a - 2*b + c), -0.5, 0.5)
    peaks.freq[count] = (i+offset)*bin
    peaks.amps[count++] = m[i]/peak
    const pitch = hzMidi((i + offset) * bin)
    const value = Math.pow(m[i] / peak, 0.72)
    if (pitch >= 44 && pitch <= 85 && value >= 0.35) {
      const x = value * Math.cos(2 * Math.PI * pitch)
      const y = value * Math.sin(2 * Math.PI * pitch)
      tuning.x += x
      tuning.y += y
      tuning.weight += value
      tuning.localX += x
      tuning.localY += y
      tuning.localWeight += value
    }
    const adjusted = pitch - tuning.shift
    for (let h = 1; h <= 8; h++) {
      const f = adjusted - 12 * Math.log2(h)
      const key = Math.round(f)
      if (key < LO) break
      if (key > HI) continue
      const k = key - LO, v = value * (1 - 0.74 * (key-f)**2)
      // A single overtone can form several nearby peaks due to
      // modulation, room echoes or unison singers. Give it one vote.
      if (v > partial[k*9+h]) {
        partial[k*9+h] = v
        residual[k*9+h] = f-key
      }
      if (h === 1) fundamental[k] = Math.max(fundamental[k], v)
      else if (v > 0.15) harmonics[k] |= 1 << h
    }
  }
  // A weak/missing first harmonic requires several independent upper partials.
  let strongest = 0
  for (let k = 0; k < N; k++) {
    const key = k + LO, support = harmonics[k]
    const row = k*9
    const root = partial[row+1], second = partial[row+2], third = partial[row+3]
    scores[k] = root + .68*second + .63*third + .42*partial[row+4] + .36*partial[row+5]
      + .22*partial[row+6] + .16*partial[row+7] + .15*partial[row+8]
    scores[k] += 0.62*Math.min(root,Math.max(second,third)) + 0.26*Math.min(second,third)
    // If a loud second harmonic masks a quiet fundamental, the combination
    // of first, third and fifth partials still supports the lower period.
    const anchored = second > .85 && Math.min(root,third,partial[row+5]) > .10
    if (anchored) scores[k] += 1.1
    if (!root) scores[k] *= support & (support-1) ? 0.7 : 0.17
    if (key < 46 && !anchored) scores[k] *= 0.64
    if (key > 78) scores[k] *= 0.85
    strongest = Math.max(strongest, scores[k])
  }
  peaks.key = coherentPitch(peaks, count, tuning.shift)
  return peak / fftSize * Math.min(1, strongest)
}

// Audit brief register excursions *after* decoding both neighbours. If an
// upper partial was already audible on both flanks and never reattacked,
// a temporary loss of the fundamental can be explained by that same note.
// Keep octaves with fresh attacks, no supporting partial, or long dwell.
function reviewRegister(keys, candidatesAt, fundamental, values, levels, strength) {
  // The silence state can be cheaper than an octave jump for one frame.
  // Keep true rests intact but bridge a voiced boundary before auditing it.
  for (let i=1;i+1<keys.length;i++) {
    if (keys[i] || !keys[i-1] || !keys[i+1] || strength[i]<.42) continue
    if (levels[i] < .45*Math.min(levels[i-1],levels[i+1])) continue
    const top=candidatesAt[i*STATES]
    keys[i]=top===keys[i+1] ? top : keys[i-1]
  }
  const runs = []
  for (let i = 0; i < keys.length;) {
    let end = i + 1
    while (end < keys.length && keys[end] === keys[i]) end++
    runs.push({start:i, end, key:keys[i]})
    i = end
  }
  const evidence = (i, key) => {
    const row = i*STATES
    for (let j=row; j<row+STATES; j++) if (candidatesAt[j] === key) return j
    return -1
  }
  for (let r=1;r+1<runs.length;r++) {
    const a = runs[r-1], {key,start,end} = runs[r], b = runs[r+1]
    const width = end-start
    if (!a.key || !b.key || !key || width>17 || a.end-a.start<4 || b.end-b.start<4) continue
    const folded = key+(key>a.key ? -12 : 12)
    if (folded<LO || folded>HI || Math.abs(folded-a.key)>3 || Math.abs(folded-b.key)>3) continue
    let support = 0, competing = 0
    for (let i=start;i<end;i++) {
      const k = evidence(i, folded)
      if (k>=0 && fundamental[k]>.08 && values[k] > values[i*STATES]*.35) support++
      const detected = evidence(i,key)
      if (detected>=0 && fundamental[detected]>.45) competing++
    }
    // Confirm a sustained upper partial several hops away from the event.
    // Adjacent FFT windows alone share too much data to be independent.
    const carried = a.key===b.key && a.key===folded && key>folded &&
      a.end-a.start>=6 && b.end-b.start>=6 && [start-5,end+4].every(i=>{
        const k=evidence(i,key)
        return k>=0 && fundamental[k]>.25
      })
    const attack = levels[start+1]>levels[start-3]*1.5
    if (attack || (!carried && (support < width*.6 || competing > width*.6))) continue
    for (let i=start;i<end;i++) {
      keys[i]=folded
      strength[i]*=.75
    }
  }
}

// Estimate register from nearby fundamentals with *both* even and odd
// partials. A moving window adapts to a new verse, singer or instrument.
// Only reweight frames with competing rooted alternatives.
function localRegister(n, candidatesAt, values, first, evidence) {
  const votes = new Float64Array(N)
  function slide(i, direction) {
    for (let r=i*STATES; r<i*STATES+3; r++) {
      const m = candidatesAt[r]
      if (m && evidence[r]>.14) votes[m-LO] += evidence[r]*direction
    }
  }
  let a=0, b=0
  for (let i=0; i<n; i++) {
    while (b<n && b<i+120) slide(b++,1)
    while (a<i-120) slide(a++,-1)
    const row = i*STATES
    if (!first[row+1] || values[row+1]<.32*values[row]) continue
    let best=0, center=0
    for (let k=5; k<N-5; k++) {
      let total = 0
      for (let p=k-5; p<=k+5; p++) total += votes[p]*(1-.08*Math.abs(k-p))
      if (total>best) { best=total; center=k+LO }
    }
    if (best<3) continue
    for (let r=row; r<row+STATES; r++) {
      const distance = Math.abs(candidatesAt[r]-center)
      if (distance>5) values[r] *= 1-.40*clamp((distance-5)/7)
    }
  }
}

// Two registers can explain the same even harmonics. Keep the unpenalised
// evidence for the lower period before pruning the candidate lattice.
function reviewPartials(keys,candidatesAt,lower){
  const runs=[]
  for(let i=0;i<keys.length;){
    const m=keys[i]
    let end=i+1
    while(end<keys.length&&keys[end]===m)end++
    if(m&&end-i>=2){
      let support=0
      for(let j=i;j<end;j++){
        for(let k=j*STATES;k<(j+1)*STATES;k++){
          if(candidatesAt[k]===m){support+=lower[k];break}
        }
      }
      runs.push({i,end,m,support:support/(end-i)})
    }
    i=end
  }
  // Keep a brief turn in the disputed contour when both neighbours
  // strongly agree and the turn has lower-period evidence of its own.
  for (let j = 1; j < runs.length-1; j++) {
    const a = runs[j-1], b = runs[j], c = runs[j+1]
    if (b.end-b.i > 3 || a.end !== b.i || b.end !== c.i) continue
    if (Math.abs(a.m-b.m) > 2 || Math.abs(c.m-b.m) > 2) continue
    if (b.support > .08 && a.support > .45 && c.support > .45) {
      b.support = Math.max(.22, b.support)
    }
  }
  // A whole phrase can flip onto the second harmonic. Look for runs
  // of disputed notes attached to a clear, nearby register. A true leap
  // with only upper harmonics has no lower-period votes, however abrupt.
  for(let r=0;r<runs.length;){
    const first=runs[r]
    if(first.support<.22){r++;continue}
    let last=r,weight=0,total=0
    while(last<runs.length){
      const n=runs[last]
      if(n.support<.22 || (n.end-first.i)*TICK>2.5 || (last>r&&
          ((n.i-runs[last-1].end)*TICK>.38 || Math.abs(n.m-runs[last-1].m)>5)))break
      total+=(n.end-n.i)*n.support
      weight+=n.end-n.i
      last++
    }
    if(last===r){r++;continue}
    const tail=runs[last-1]
    function anchor(index,dir,edge){
      let near=0,far=0
      for(let j=index;j>=0&&j<runs.length;j+=dir){
        const n=runs[j]
        if(Math.max(n.i-tail.end,first.i-n.end)*TICK>1.2)break
        if(n.support>=.22)continue
        const amount=Math.min(.35,(n.end-n.i)*TICK)
        if(Math.abs(n.m-(edge-12))<=5)near+=amount
        if(Math.abs(n.m-edge)<=4)far+=amount
      }
      return near>=.18&&near>2*far
    }
    // Avoid manufacturing a fresh octave flicker at either boundary.
    const interval=(n,edge,shift)=>n?Math.min(12,Math.abs(n.m-edge+shift)):0
    const cost=shift=>interval(runs[r-1],first.m,shift)+interval(runs[last],tail.m,shift)
    if(cost(12)<cost(0)&&total/weight>=(last-r===1 ? .38 : .32)&&
        (anchor(r-1,-1,first.m)||anchor(last,1,tail.m))){
      for(let j=r;j<last;j++){
        const {i,end,m}=runs[j]
        keys.fill(m-12,i,end)
      }
    }
    r=last
  }
}

// Only use a stable harmonic series in a predominantly single-voice
// neighbourhood. Review second- and third-partial errors, in either
// direction. Genuine leaps survive when the measured series moves too.
function reviewSeries(keys, registers, candidatesAt, first, evidence, stationary) {
  for (let i = 0; i < keys.length;) {
    const m = registers[i]
    let end = i+1
    while (end < keys.length && registers[end] === m) end++
    if (m && end-i >= 6) {
      const center = (i+end) >> 1
      const lo = Math.max(0,center-20), hi = Math.min(keys.length,center+21)
      let active = 0
      for (let j = lo; j < hi; j++) if (registers[j]) active++
      // Fast alternation leaves gaps at each attack. A quarter second
      // of uninterrupted support also stands on its own at a phrase edge.
      if (active >= .70*(hi-lo) || (end-i)*TICK >= .25) {
        // Cover at most one analysis window of attack or decay, without
        // crossing any detected note boundary.
        let start = i, last = end
        while (start > 0 && start > i-4 && !registers[start-1] && keys[start-1] === keys[i]) start--
        while (last < keys.length && last < end+4 && !registers[last] && keys[last] === keys[end-1]) last++
        // A held reed and a moving voice can jointly fit the series of
        // a much lower, absent pitch. Check the whole run before replacing
        // a rooted melody, so the guard cannot split one key into trills.
        let competitor = 0, rooted = 0
        for (let j = i; j < end; j++) {
          for (let r = j*STATES; r < (j+1)*STATES; r++) {
            if (candidatesAt[r] === m && first[r] > .08) rooted++
            if (stationary[j] && candidatesAt[r] === keys[j] && keys[j] > m && evidence[r] > .15) competitor++
          }
        }
        if (rooted >= .2*(end-i) || competitor < .5*(end-i)) {
          for (let j = start; j < last; j++) {
            const d = Math.abs(keys[j]-m)
            if (d === 12 || d === 19) keys[j] = m
          }
        }
      }
    }
    i = end
  }
}

// Score a moving harmonic series before the pitch path is committed.
// Short vocal notes can each be too brief for reviewSeries, even though
// the same voice remains clear as it slides between nearby pitches.
// Require agreement over both the attack and its surrounding phrase.
function voiceSupport(registers, i) {
  const pitch = registers[i]
  if (!pitch) return 0
  let near = 0, phrase = 0
  for (let j = Math.max(0, i-4); j < Math.min(registers.length, i+5); j++) {
    if (Math.abs(registers[j]-pitch) <= 2) near++
  }
  if (near < 3) return 0
  for (let j = Math.max(0, i-24); j < Math.min(registers.length, i+25); j++) {
    if (Math.abs(registers[j]-pitch) <= 5) phrase++
  }
  return clamp((near-2)/4) * clamp((phrase-10)/12)
}

// A brief overlap can push a real note just outside the usual six peaks.
// Retain two extra measured candidates only if they also rank in the top
// three at two nearby times (within 70 ms). This cannot extend a pitch
// through silence. Only the original six vote for Sa and track occupancy.
function confirmMaskedPitches(n, candidatesAt, values, first, evidence, lower) {
  for (let i = 0; i < n; i++) {
    for (let r = i*STATES+PRIMARY; r < (i+1)*STATES; r++) {
      const key = candidatesAt[r]
      if (!key) break
      let count = 0
      for (let j = Math.max(0,i-3); j <= Math.min(n-1,i+3) && count < 2; j++) {
        if (j === i) continue
        for (let k = j*STATES; k < j*STATES+3; k++) {
          if (candidatesAt[k] === key) count++
        }
      }
      if (count < 2) {
        candidatesAt[r] = 0
        values[r] = first[r] = evidence[r] = lower[r] = 0
      }
    }
  }
}

// Find a persistent pitch in a local 3.5 s window. Require a distinct
// candidate with its own fundamental, odd and even partials. A single
// sustained note and its second to fourth harmonics cannot qualify alone.
function discountBacking(n, candidatesAt, values, first, evidence, lower) {
  const stationary = new Uint8Array(n)
  const present = new Int32Array(N), competing = new Int32Array(N)
  function slide(i, direction) {
    const row = i*STATES
    for (let r = row; r < row+PRIMARY; r++) {
      if (first[r] < .12) continue
      const k = candidatesAt[r]-LO
      present[k] += direction
      for (let q = row; q < row+3; q++) {
        if (evidence[q] < .17) continue
        const interval = Math.abs(candidatesAt[q]-candidatesAt[r])
        if (interval < 2 || interval === 12 || interval === 19 || interval === 24) continue
        competing[k] += direction
        break
      }
    }
  }
  let left = 0, right = 0
  for (let i = 0; i < n; i++) {
    while (right < n && right <= i+75) slide(right++,1)
    while (left < i-75) slide(left++,-1)
    const size = right-left
    if (size < 48) continue
    let best = 0
    for (let k = 0; k < N; k++) {
      if (present[k] < size*.75 || competing[k] < size*.24) continue
      const score = present[k]+competing[k]
      if (score > best) {
        best = score
        stationary[i] = k+LO
      }
    }
    if (!stationary[i]) continue
    // The persistent peak may itself be the second or third partial.
    // Discount these related hypotheses in both directions. Keep the
    // unweighted spectrum for supporting chords.
    const row = i*STATES
    for (let r = row; r < row+PRIMARY; r++) {
      const d = Math.abs(candidatesAt[r]-stationary[i])
      if (d === 0 || d === 12 || d === 19) values[r] *= .6
    }
    // Over a nearly continuous drone the singer's upper partial can
    // remain the loudest moving peak. Only attenuate it in proportion
    // to independent odd-partial evidence for the lower period.
    const occupancy = present[stationary[i]-LO]/size
    const weight = .7*clamp((occupancy-.9)/.1)
    for (let r = row; r < row+STATES; r++) values[r] *= 1-weight*lower[r]
  }
  return stationary
}

// Measure tuning modulo a semitone. The angle of a nearly cancelled
// vector is unstable, so use its normalised length to limit its influence.
// A concentrated local reference can take over when the tuning changes.
function updateTuning(tuning, frame) {
  if (frame % 10 !== 9) return
  if (frame % 40 === 39 && tuning.weight) {
    const coherence = Math.hypot(tuning.x,tuning.y)/tuning.weight
    const trust = clamp((coherence-.08)/.16)
    tuning.global = trust*clamp(Math.atan2(tuning.y,tuning.x)/(2*Math.PI), -.32,.32)
  }
  const near = tuning.localWeight > 5 ? Math.hypot(tuning.localX,tuning.localY)/tuning.localWeight : 0
  const offset = clamp(Math.atan2(tuning.localY,tuning.localX)/(2*Math.PI), -.32,.32)
  const change = offset-tuning.global
  const trust = clamp((near-.5)/.2)*clamp((Math.abs(change)-.11)/.12)
  tuning.shift = tuning.global + trust*change
  tuning.localX *= .4
  tuning.localY *= .4
  tuning.localWeight *= .4
}

// Distinguish a landing from a brief visit to the other side of the
// rounding boundary. Require a measured fundamental. Keep silence, attacks
// and unsupported pitches out of both decisions.
function reviewLandings(keys, candidatesAt, detune, first, values, levels, stationary, evidence) {
  const pitch = new Float32Array(keys.length)
  for (let i = 0; i < keys.length; i++) {
    if (!keys[i]) continue
    const row = i*STATES
    for (let r = row; r < row+STATES; r++) {
      if (candidatesAt[r] === keys[i] && first[r] > .1 && values[r] >= values[row]*.4) {
        pitch[i] = keys[i]+detune[r]
      }
    }
  }
  // An approach already within 15 cents of the midpoint can belong to
  // the next key when it settles there. Move at most three hops and leave
  // at least two hops of the departure note.
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i-1], b = keys[i]
    if (Math.abs(a-b) !== 1 || !pitch[i-1] || !pitch[i]) continue
    let settled = 0
    for (let j = i; j < i+3 && keys[j] === b; j++) {
      if (Math.abs(pitch[j]-b) < .26) settled++
    }
    if (settled < 2 || levels[i] >= 1.7*levels[i-1]) continue
    let start = i
    while (start >= 2 && i-start < 3 && keys[start-1] === a && pitch[start-1] &&
           levels[start-1] < 1.7*levels[start-2] && (b-a)*(pitch[start-1]-a) > .35) start--
    if (start === i || keys[start-2] !== a || keys[start-1] !== a) continue
    // In a mix, a passing partial from the backing can look like the
    // first hint of the next note. Require two or more strong frames of
    // the same voice with both odd and even harmonic support.
    if (stationary[i]) {
      if (i-start < 2) continue
      let secure = true
      for (let j = start; j < i; j++) {
        if (candidatesAt[j*STATES] !== a || evidence[j*STATES] < .35) secure = false
      }
      if (!secure) continue
    }
    keys.fill(b,start,i)
  }
  // A held swar can repeatedly cross the midpoint. Require a narrow
  // contour with multiple crossings and a clear majority on one side.
  // A one-way glide or a turn reaching the next centre stays intact.
  for (let i = 1; i < keys.length;) {
    const a = keys[i-1], b = keys[i]
    if (Math.abs(a-b) !== 1 || !pitch[i-1] || !pitch[i]) { i++; continue }
    const low = Math.min(a,b)
    const inside = j => pitch[j] > low+.13 && pitch[j] < low+.87
    if (!inside(i-1) || !inside(i) || levels[i] >= 1.7*levels[i-1]) { i++; continue }
    let left = i-1, last = i
    while (left > 0 && inside(left-1) && levels[left] < 1.7*levels[left-1]) left--
    while (last+1 < keys.length && inside(last+1) && levels[last+1] < 1.7*levels[last]) last++
    let count = 0, crossings = 0, min = Infinity, max = -Infinity
    for (let j = left; j <= last; j++) {
      if (j > left && keys[j] !== keys[j-1]) crossings++
      if (keys[j] === a) count++
      min = Math.min(min,pitch[j])
      max = Math.max(max,pitch[j])
    }
    const span = last-left+1
    if (crossings >= 2 && span >= 8 && max-min < .5 && Math.max(count,span-count) >= span*.55) {
      keys.fill(count*2 >= span ? a : b,left,last+1)
    }
    i = last+1
  }
}

// Estimate the accompaniment across four seconds at a time. Demand a
// persistent, rich harmonic series under a second, moving line. A loud
// vowel or a held chord alone must not trigger spectral subtraction.
function phraseSpectrum(samples, fft, hop) {
  const frames = Math.ceil(samples.length/hop)
  const bins = Math.ceil(4200*fft.n/RATE)+1, stride = 5, size = 35
  const frame = i => fft.frame(samples,i*hop-fft.n/2)
  if (frames < size*stride) return frame
  const rows = Array.from({length:size},()=>new Float64Array(fft.mag.length))
  const profile = new Float32Array(bins), quantiles = new Float32Array(bins)
  const column = new Float32Array(size)
  let last = -1, active = false

  // Look between harmonics of the sustained tone for several other
  // pitches. Brief bleed or a simple amplitude swell is insufficient.
  function moving(root, strongest) {
    const tally = new Uint8Array(12)
    for (const row of rows) {
      let selected = 0, best = strongest*.18
      for (let b=15; b<210; b++) {
        if (row[b]<row[b-1] || row[b]<row[b+1]) continue
        const rank = Math.round(b/root)
        if (Math.abs(b-root*rank) < 1.6+rank*.4) continue
        const value = row[b]-profile[b]
        if (value > best) { best = value; selected = b }
      }
      if (selected) tally[Math.round(hzMidi(selected*RATE/fft.n))%12]++
    }
    return tally.filter(n=>n>=2).length >= 3
  }

  function sustained() {
    let total = 0, persistent = 0, strongest = 0
    // Lower and upper quartiles distinguish the energy shared by the
    // phrase from individual attacks without requiring a quiet intro.
    for (let b=7; b<bins; b++) {
      for (let f=0; f<size; f++) column[f] = rows[f][b]
      column.sort()
      const q = column[9]
      strongest = Math.max(strongest,q)
      total += column[27]**2
      persistent += q*q
      profile[b] = q
      quantiles[b] = column[30]
    }
    if (strongest < .001 || persistent < total*.08 || persistent > total*.96) return false
    const peaks = []
    let narrow = 0, stable = 0
    for (let b=8; b<bins-1; b++) {
      const left = profile[b-1], mid = profile[b], right = profile[b+1]
      if (mid < strongest*.10 || mid <= left || mid <= right) continue
      const position = b+.5*(left-right)/(left+right-2*mid)
      for (let f=0; f<size; f++) column[f] = rows[f][b]
      column.sort()
      peaks.push({position,power:mid*mid})
      narrow += mid*mid
      stable += mid*mid*column[5]/column[28]
    }
    if (narrow < .30*persistent || stable < .52*narrow) return false
    for (const {position:root} of peaks) {
      if (root*RATE/fft.n < 78 || root*RATE/fft.n > 540) continue
      let group = 0, upper = 0, count = 0
      for (const {position,power} of peaks) {
        const rank = Math.round(position/root)
        if (rank < 1 || rank > 12 || Math.abs(position-root*rank) > .8+rank*.35) continue
        group += power
        if (rank >= 4) upper += power
        count++
      }
      if (group >= .8*narrow && upper >= .2*group && count >= 5 && moving(root,strongest)) {
        // Suppress the upper envelope only near the sustained partials.
        // Cap the subtraction where the moving line crosses a partial.
        for (let b=7; b<bins; b++) {
          const rank = Math.round(b/root)
          if (rank && Math.abs(b-rank*root) <= 2.5+rank*.3) profile[b] = Math.min(2.4*profile[b],quantiles[b]*1.05)
          else profile[b] *= .8
        }
        return true
      }
    }
    return false
  }
  return i => {
    // The ring buffer always covers the whole phrase and is independent
    // of track length. Reuse its spectrum for the next seven slices.
    const end = Math.min(Math.floor((frames-1)/stride),Math.max(size-1,Math.floor(i/(stride*7))*7+20))
    if (end > last) {
      while (last < end) {
        last++
        rows[last%size].set(frame(last*stride))
      }
      active = sustained()
    }
    // Reuse the spectra already computed for the rolling estimate.
    // Subtract on a scratch copy so the stored observations remain raw.
    if (i%stride === 0) fft.mag.set(rows[(i/stride)%size])
    else frame(i)
    if (active) {
      for (let b=7; b<bins; b++) fft.mag[b] = Math.max(.002*fft.mag[b],fft.mag[b]-profile[b])
    }
    return fft.mag
  }
}

// Match four landmarks bracketing a disputed swar. The missing middle
// is deliberately excluded from the search key. Index relative pitches
// so a return at another Sa can vote in the original register.
function reviewPhrases(keys, candidatesAt, detune, first, values, evidence, stationary) {
  const landmarks = []
  for (let a=0; a<keys.length;) {
    const midi = keys[a]
    let b = a+1
    while (b<keys.length && keys[b] === midi) b++
    // Allow intervening grace notes. The landmarks are only a matching
    // index, never a quantisation of the notes being taught.
    if (midi && b-a >= 5) {
      let stable = 0
      for (let f=a; f<b; f++) {
        const row = f*STATES
        if (candidatesAt[row] === midi && Math.abs(detune[row]) <= .24 &&
            first[row] > .24 && stationary[f] !== midi) stable++
      }
      landmarks.push({start:a,end:b,midi,stable:stable >= .55*(b-a)})
    }
    a = b
  }
  if (landmarks.length < 10) return
  const index = new Map()
  for (let i=2; i<landmarks.length-2; i++) {
    const [a,b,c,d,e] = landmarks.slice(i-2,i+3)
    const span = e.start-a.start
    if (span < 23 || span > 175 || Math.max(b.start-a.end,c.start-b.end,d.start-c.end,e.start-d.end) > 20) continue
    if (new Set([a.midi,b.midi,d.midi,e.midi]).size < 3) continue
    const intervals = [b.midi-a.midi,d.midi-a.midi,e.midi-a.midi].join(',')
    if (!index.has(intervals)) index.set(intervals,[])
    index.get(intervals).push({a,b,c,d,e,span})
  }
  for (const repeats of index.values()) {
    for (let i=0; i<repeats.length; i++) {
      const t = repeats[i]
      if (t.c.stable) continue
      let proposal = 0, conflicts = false
      // Read only the immutable first pass so a correction can never
      // become evidence for another one. Cap work for long refrains.
      for (let j=Math.max(0,i-12); j<=Math.min(i+12,repeats.length-1); j++) {
        const s = repeats[j]
        if (!s.c.stable || (t.a.start < s.e.end && s.a.start < t.e.end)) continue
        const ratio = t.span/s.span
        if (ratio < .60 || ratio > 1.67) continue
        const timing = (x,y) => Math.abs(x.start-t.a.start-(y.start-s.a.start)*ratio)
        const slack = 2+t.span*.075
        if (Math.max(timing(t.b,s.b),timing(t.c,s.c),timing(t.d,s.d)) > slack) continue
        if (Math.abs((t.c.end-t.c.start)-(s.c.end-s.c.start)*ratio) > slack) continue
        const midi = s.c.midi+t.a.midi-s.a.midi
        if (proposal && proposal !== midi) { conflicts = true; break }
        proposal = midi
      }
      if (conflicts || proposal < LO || proposal > HI ||
          proposal === t.c.midi || proposal === t.b.midi || proposal === t.d.midi) continue
      const {start:a,end:b,midi} = t.c
      const direction = proposal-midi
      let overlap = 0, convincing = 0, held = 0
      for (let f=a; f<b; f++) {
        if (stationary[f] === proposal) continue
        const row = f*STATES
        for (let k=row; k<row+STATES; k++) {
          const key = candidatesAt[k]
          if (!key || first[k] < .16 || values[k] < .64*values[row]) continue
          if (key === midi && Math.abs(detune[k]) < .24 && values[k] >= .85*values[row]) held++
          // An indistinct boundary may be supported by fractional pitch
          // alone. A larger change needs an actual harmonic series.
          if (key === midi && Math.abs(direction) === 1 && direction*detune[k] > .32) overlap++
          if (key === proposal && evidence[k] >= .12) convincing++
        }
      }
      if (held >= .3*(b-a)) continue
      if (overlap >= .7*(b-a) || convincing >= .6*(b-a)) keys.fill(proposal,a,b)
    }
  }
}

// Preserve short, articulated notes during practice. A transient without
// harmonic support and a quiet crossing in the middle of vibrato have
// different roles even when the decoder assigns the same MIDI key.
function markArticulation(note, a, b, levels, peak, keys, detune, candidatesAt, evidence, measured) {
  const length = b-a
  if (length > 4 || !a || b >= levels.length) return
  let top = 0, before = 0, left = Infinity, right = Infinity
  let support = 0, found = 0, closest = Infinity, drift = 0
  for (let f=Math.max(0,a-4); f<a; f++) {
    before = Math.max(before,levels[f])
    left = Math.min(left,levels[f])
  }
  for (let f=b; f<Math.min(levels.length,b+4); f++) right = Math.min(right,levels[f])
  for (let f=a; f<b; f++) {
    top = Math.max(top,levels[f])
    const row = f*STATES
    for (let k=row; k<row+STATES; k++) {
      if (candidatesAt[k] !== note.midi) continue
      if (evidence[k] > .13) support++
      const offset = (keys[a-1]-note.midi)*detune[k]
      closest = Math.min(closest,offset)
      drift += offset
      found++
    }
  }
  left = Math.max(peak*.001,Math.min(left,levels[a]))
  right = Math.max(peak*.001,Math.min(right,levels[b-1]))
  if (keys[a-1] === keys[b] && Math.abs(note.midi-keys[b]) === 1 &&
      found === length && closest > .08 && drift > .30*length &&
      top < 1.45*left && levels[b] < 1.45*levels[b-1]) {
    note.oscillation = true
  }
  if (note.confidence < .55 || !measured || support < .5*length) return
  if ((top >= 2*left && top >= 1.5*right) ||
      (length >= 3 && measured >= .75*length && top >= 1.15*before)) {
    note.articulated = true
  }
}

export function melody(samples, report = () => {}, landings = null, contour = null) {
  const fft = new FFT(2048), hop = HOP*2, n = Math.ceil(samples.length/hop)
  // A 102 ms Hann window captures turns with less smearing. Zero padding
  // retains the FFT bin spacing required for the harmonic comparison.
  const lower = new Float32Array(n*STATES), lowerVote=new Float32Array(N)
  const radius = 560, partial = new Float64Array(N*9)
  for (let i=0; i<fft.n; i++) {
    const x = (i - fft.n/2) / radius
    fft.window[i] = Math.abs(x)>1 ? 0 : .5+.5*Math.cos(Math.PI*x)
  }
  const candidatesAt = new Uint8Array(n*STATES), values = new Float32Array(n*STATES)
  const evidence = new Float32Array(n*STATES), first = new Float32Array(n*STATES), levels = new Float32Array(n)
  const vote = new Float64Array(N), f = new Float64Array(N), h = new Int32Array(N)
  const persistent = new Float64Array(N), bass = new Float64Array(12)
  const tuning = {x:0,y:0,weight:0,localX:0,localY:0,localWeight:0,global:0,shift:0}
  const residual = new Float64Array(N*9), detune = new Float32Array(n*STATES)
  const registers = new Uint8Array(n)
  const peaks = {key:0, freq:new Float64Array(fft.n/4), amps:new Float64Array(fft.n/4)}
  let peak = 0, activity = 0
  const spectrum = phraseSpectrum(samples,fft,hop)
  for (let frame = 0; frame < n; frame++) {
    const spec = spectrum(frame)
    peaks.key = 0
    const amp = candidates(spec, fft.n, vote, f, h, partial, tuning, peaks, residual)
    registers[frame] = peaks.key
    lowerVote.fill(0)
    for(let k=12;k<N;k++){
      const root=k-12, h=root*9
      if(!vote[k] || vote[root]<vote[k]*.28)continue
      // Odd partials of the lower pitch cannot be harmonics of the upper.
      const odd=partial[h+3]+partial[h+5]+partial[h+7]
      const even=partial[h+2]+partial[h+4]+partial[h+6]
      if(odd<.16||!even)continue
      lowerVote[k]=clamp((f[root]+odd)/(even+.1))*clamp(vote[root]/vote[k])
    }
    levels[frame] = amp; peak = Math.max(peak, amp)
    updateTuning(tuning,frame)
    if (amp > 0) {
      activity++
      for (let j = 0; j < STATES; j++) {
        let k = 0
        for (let i = 1; i < N; i++) if (vote[i] > vote[k]) k = i
        if (vote[k] <= 0) break
        const row = frame*STATES + j
        candidatesAt[row] = k + LO
        values[row] = vote[k]
        lower[row] = lowerVote[k]
        first[row] = f[k]
        const h0 = k*9
        // Retain the unrounded pitch of the strongest peak at each
        // harmonic order until the melody path is known.
        let weight = 0, total = 0
        for (let h = h0+1; h <= h0+5; h++) {
          const w = partial[h]**2
          weight += w
          total += w*residual[h]
        }
        detune[row] = weight ? total/weight : 0
        evidence[row] = Math.min(f[k],Math.max(partial[h0+2],partial[h0+4]),Math.max(partial[h0+3],partial[h0+5]))
        if (j < PRIMARY && f[k] > 0.16) {
          persistent[k]++
          if (k + LO < 55) bass[(k+LO)%12] += f[k]
        }
        vote[k] = 0
      }
    }
    if (!(frame % 100)) report(frame / n * 0.85)
  }
  confirmMaskedPitches(n, candidatesAt, values, first, evidence, lower)
  const spectral = values.slice()
  const stationary = discountBacking(n, candidatesAt, values, first, evidence, lower)
  localRegister(n, candidatesAt, values, first, evidence)
  // Viterbi search including an explicit silence state. Penalise unlikely
  // register jumps but permit a real leap when the evidence persists.
  const states = STATES+1, back = new Uint8Array(states*n)
  let prev = new Float64Array(states), next = new Float64Array(states)
  const strength = new Float32Array(n)
  const floor = Math.max(1e-6, peak * 0.005)
  for (let i = 0; i < n; i++) {
    const row = i * STATES
    let highest = 0
    for (let k = 0; k < STATES; k++) {
      const m = candidatesAt[row+k]
      if (!m) continue
      const occupancy = persistent[m-LO] / activity
      if (occupancy > 0.54 && m < 67 && first[row+1] > 0.14 && activity > 80) {
        values[row+k] *= 1 - 0.55 * (occupancy-0.54)
      }
      if (m >= 52 && m < 82) values[row+k] *= 1 + (m-52) * 0.004
      highest = Math.max(highest, values[row+k])
    }
    const confidence = clamp((highest - 0.35) / 0.72) * clamp((levels[i]-floor)/(floor*2))
    strength[i] = confidence
    const voice = voiceSupport(registers, i)
    for (let k = 0; k < states; k++) {
      const key = k < STATES ? candidatesAt[row+k] : 0
      if (k < STATES && !key) { next[k] = -Infinity; continue }
      let best = -Infinity, parent = 0
      for (let j = 0; j < states; j++) {
        const last = j === STATES || !i ? 0 : candidatesAt[row-STATES+j]
        const d = Math.abs(last - key)
        const cost = !d ? 0 : !key || !last ? 1.20 : 1.05 + 0.12*Math.min(d,10) + (d >= 11 ? 0.85 : 0)
        const path = prev[j]-cost
        if (path > best) { best = path; parent = j }
      }
      const reward = key ? confidence * values[row+k]/highest : 0.9 * (1-confidence)
      // A louder overtone can steal several short syllables. Credit the
      // lower register only when the same candidate has a fundamental and
      // both even and odd harmonics. Keep confidence independent of context.
      const supported = key && key === registers[i] && candidatesAt[row] >= key && evidence[row+k] > .09
      next[k] = best + reward + (supported ? voice * .9 * confidence : 0)
      back[i*states+k] = parent
    }
    const swap = prev; prev = next; next = swap
  }
  const keys = new Uint8Array(n)
  let selected = prev.indexOf(Math.max(...prev))
  for (let i = n-1; i >= 0; i--) {
    keys[i] = selected === STATES ? 0 : candidatesAt[i*STATES+selected]
    selected = back[i*states+selected]
  }
  for (let i=1; i+1<n; i++) {
    const same = keys[i-1]
    if (!same || same===keys[i]) continue
    if (keys[i+1]===same && levels[i]>.5*Math.min(levels[i-1],levels[i+1])) keys[i]=same
  }
  reviewRegister(keys,candidatesAt,first,values,levels,strength)
  reviewPartials(keys,candidatesAt,lower)
  reviewSeries(keys, registers, candidatesAt, first, evidence, stationary)
  reviewLandings(keys,candidatesAt,detune,first,values,levels,stationary,evidence)
  reviewPhrases(keys,candidatesAt,detune,first,values,evidence,stationary)
  // Preserve the continuous trajectory, including bins later rejected by
  // note segmentation. Keep only two measurements per frame in the worker.
  if (contour) {
    contour.step = TICK
    contour.pitch = new Float32Array(n)
    contour.weight = new Float32Array(n)
    for (let i=0; i<n; i++) {
      if (!keys[i]) continue
      const row = i*STATES
      for (let k=row; k<row+STATES; k++) {
        if (keys[i] !== candidatesAt[k]) continue
        contour.pitch[i] = keys[i]+detune[k]
        contour.weight[i] = strength[i] * clamp(first[k]*2.5) * (stationary[i]===keys[i] ? .55 : 1)
        break
      }
    }
  }
  const notes = [], chroma = new Float64Array(12)
  for (let i = 0; i < n;) {
    const key = keys[i]
    let end = i+1
    while (end<n && keys[end] === key) {
      if (end-i>=6 && levels[end] > levels[end-2]*4.2 && levels[end] > 0.04*peak) break
      end++
    }
    if (key && end-i>=2) {
      let confidence = 0, series = 0, dominant = 0
      let measured = 0, centred = 0, lean = 0
      const companions = new Map()
      for (let j = i; j < end; j++) {
        const base = j*STATES
        // Keep register evidence separate from the confidence margin.
        // Loud upper harmonics can hide a correctly identified low note.
        if (registers[j] === key) series++
        if (candidatesAt[base] === key && first[base] > .5 && lower[base] < .1 &&
            spectral[base+1] < .6*spectral[base]) dominant++
        let lead = 0, rival = 0
        for (let r=base; r<base+STATES; r++) {
          if (candidatesAt[r]===key) {
            lead = values[r]
            // Preserve sub-semitone evidence for a second pass. Exclude
            // masked fundamentals and the very start of a longer slide.
            if (landings && stationary[j]!==key && first[r]>.1 && j-i>=Math.floor((end-i)*.15)) {
              measured++
              centred += Math.abs(detune[r])<.25
              lean += detune[r]
            }
          }
          else rival = Math.max(rival,values[r])
        }
        // A loud but disputed pitch should not be marked as certain.
        const margin = clamp((lead-rival)/Math.max(1e-9,lead))
        confidence += strength[j]*(.48+.52*margin)
        for (let r = base; r < base+STATES; r++) {
          const m = candidatesAt[r], distance = Math.abs(m-key)
          if (!m || m < 43 || distance < 3 || distance > 16 || distance === 12 || first[r]<0.27 ||
            spectral[r]<spectral[base]*0.35 || persistent[m-LO] > 0.85*activity && notes.length > 3) continue
          companions.set(m, (companions.get(m) || 0)+1)
        }
      }
      const supporting = [...companions].filter(([,count]) => count >= 0.68*(end-i))
        .sort((a,b) => b[1]-a[1]).slice(0,2).map(([k]) => k)
      const start = Math.max(0,(i-0.5)*TICK), finish = Math.min(samples.length/RATE,(end-0.5)*TICK)
      const duration = finish-start
      confidence /= end-i
      // Settled notes bound the correction to short or uncertain runs.
      // Otherwise one strong note can pull a whole phrase into its octave.
      const registerAnchor = (duration >= .13 && Math.max(series,dominant) >= .5*(end-i)) ||
        (duration >= .18 && confidence >= .45)
      const note = {start, end:finish, midi:key, confidence, supporting, registerAnchor}
      markArticulation(note,i,end,levels,peak,keys,detune,candidatesAt,evidence,Math.max(series,dominant))
      if(landings)landings.set(finish,{
        midi:key,settled:centred/(end-i),lean:measured>=.5*(end-i)?lean/measured:0,
        attack:i>0 && levels[i]>1.8*levels[i-1]
      })
      notes.push(note)
      chroma[key%12] += end-i
    }
    i=end
  }
  const weights = chroma.map((v,k) => v + 0.48*chroma[(k+7)%12]+0.15*chroma[(k+5)%12]+0.8*bass[k])
  const tonic = 60+weights.indexOf(Math.max(...weights))
  for (const note of notes) note.swar = SWAR[(note.midi-tonic+48)%12]
  report(1)
  return {notes, tonic, tuningCents:Math.round(tuning.shift*100)}
}

// Optional practice arrangement. Compare octave choices across a connected
// line so an early wrong turn needn't transpose everything that follows.
// Never feed this representation back into transcription or Sa detection.
export function compactRegister(notes, sections = []) {
  const out = notes.slice()
  const offsets = [0, -12, 12, -24, 24]
  let section = 0
  for (let start = 0; start < notes.length;) {
    while (sections[section+1]?.start <= notes[start].start) section++
    const boundary = sections[section+1]?.start ?? Infinity
    let end = start + 1, leap = false
    while (end < notes.length && notes[end].start < boundary &&
           notes[end].start - notes[end-1].end < .5) {
      if (Math.abs(notes[end].midi - notes[end-1].midi) >= 8) leap = true
      end++
    }
    if (leap) {
      let costs = offsets.map(() => Infinity)
      const path = []
      for (let i = start; i < end; i++) {
        const note = notes[i]
        const interval = i > start ? note.midi - notes[i-1].midi : 0
        const parent = new Uint8Array(offsets.length)
        costs = offsets.map((offset, k) => {
          const midi = note.midi + offset
          // A measured anchor pins its register even if the shortest
          // route through the phrase would erase an intentional leap.
          if (offset && (note.registerAnchor || note.edited || midi < LO || midi > HI)) return Infinity
          // Prefer moving a short passing note to moving a long settled one.
          const change = Math.abs(offset / 12) * (.55 + Math.min(1, note.end - note.start))
          if (i === start) return change
          let best = Infinity
          for (let j = 0; j < offsets.length; j++) {
            const distance = Math.abs(interval + offset - offsets[j])
            // Keep steps intact. Never create a new leap to save a later one.
            if (j !== k && (Math.abs(interval) < 8 || distance > 6)) continue
            const score = costs[j] + Math.max(0, distance - 6) ** 2 + (j === k ? 0 : .5)
            if (score < best) { best = score; parent[k] = j }
          }
          return best + change
        })
        path.push(parent)
      }
      let k = costs.indexOf(Math.min(...costs))
      for (let i = end-1; i >= start; i--) {
        if (k) out[i] = {...notes[i], midi:notes[i].midi + offsets[k]}
        k = path[i-start][k]
      }
    }
    start = end
  }
  return out
}
