// Local Spotify Basic Pitch model. Call in a dedicated module worker with mono
// 22,050 Hz PCM. The network keeps a fixed scratch arena, never the whole song.
// The window alignment and decoder follow App/InstrumentLesson.swift on iOS.
const RATE = 22050, HOP = 256, KEYS = 88
const WINDOW = 43844, CONTEXT = 15, INTERIOR = 142
const angle = midi => 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / RATE
const hann = n => Float64Array.from({length: n}, (_, k) => 1 - Math.cos(2 * Math.PI * k / n))
const sustainWindow = hann(2048), attackWindow = hann(1536)
let modulePromise

async function loadPitch() {
  // Validate a one-instruction SIMD probe before downloading either build.
  // (module (func (result v128) i32.const 0 i8x16.splat))
  const simd = WebAssembly.validate(Uint8Array.of(
     0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,8,1,6,0,65,0,253,15,11))
  const target = new URL(simd ? './vendor/basic-pitch/pitch.wasm'
                             : './vendor/basic-pitch/pitch-scalar.wasm', import.meta.url)
  const response = await fetch(target)
  if (!response.ok) throw Error('Basic Pitch model unavailable.')
  // A plain static server may return the generic binary MIME type.
  return WebAssembly.compile(await response.arrayBuffer())
}

// A tapered single-frequency DFT via the Goertzel recurrence.
function component(x, start, omega, taper = sustainWindow) {
  const cos = Math.cos(omega), s = 2 * cos
  let a = 0, b = 0
  for (let k = 0; k < taper.length; k++) {
    const next = x[start+k] * taper[k] + s*a - b
    b = a
    a = next
  }
  return [a - b*cos, b*Math.sin(omega)]
}

function attack(x, at, omega) {
  const amplitude = start => Math.hypot(...component(x, start, omega, attackWindow))
  return Math.max(amplitude(at), amplitude(at+512)) > Math.sqrt(2.5) * amplitude(at-1536)
}

function spectrum(x, at, omega) {
  const start = at - 1024
  let energy = 0
  for (let k = 0; k < 2048; k++) energy += x[start+k] ** 2 * sustainWindow[k]
  const gain = Math.sqrt(2 / (Math.max(energy, 1e-12) * 2048))
  const amp = (h, from = start) => h*omega >= Math.PI ? 0 : gain * Math.hypot(...component(x, from, h*omega))
  const root = amp(1)
  return {root, second:amp(2), third:amp(3), sixth:amp(6), sustain:root/Math.max(0.001, amp(1,start-2048))}
}

// A drum that drops in pitch and loses its upper partial as the ring dies
// away can otherwise appear as a short, unwanted bass note in the lesson.
function ring(x, at, omega) {
  const [a,b] = component(x, at-1024, omega)
  const [c,d] = component(x, at-1024-HOP, omega)
  const phase = Math.atan2(b*c - a*d, a*c + b*d) - omega*HOP
  const shift = Math.atan2(Math.sin(phase), Math.cos(phase)) / HOP
  const level = Math.hypot(a,b)
  return {
    cents:1200 * Math.log2(Math.max(0.01, 1 + shift/omega)),
    overtone:Math.hypot(...component(x, at-1024, 2*omega)) / Math.max(level,1e-8), level
  }
}

function fadingDrum(a, b) {
  const decay = b.level / Math.max(a.level,1e-8)
  return Math.abs(a.cents) < 95 && Math.abs(b.cents) < 95 && a.cents - b.cents > 12 &&
    decay > 0.32 && decay < 0.82 && b.overtone < 0.23 && b.overtone < a.overtone * 0.8
}

function reconcile(events, duration) {
  events.sort((a,b) => a.start - b.start)
  let first = 0
  for (const high of events) {
    const u = high.spectrum
    if (!u) continue
    while (events[first].start < high.start - 0.08) first++
    for (let j = first; j < events.length; j++) {
      const low = events[j], l = low.spectrum
      if (low.start > high.start + 0.21) break
      if (low.midi !== high.midi - 12 || low.tentative || low.end < high.end - 0.075 ||
          low.start >= high.end - 0.095 || (low.start - high.start > 0.09 && low.end - high.end > 0.10) ||
          !l || l.root <= 0.075) continue
      const coupled = u.third > Math.max(0.085,0.31*u.root) && u.sixth < Math.max(0.12,0.6*u.third) &&
        u.second < 1.25*u.root && u.sustain > 0.5
      const sparse = u.second < 0.16*u.root && u.sixth < 0.025 && u.sustain > 0.55 &&
        l.third > 0.20 && u.third < 0.32*u.root
      if (coupled || sparse) {
        high.drop = true
        low.earlier = Math.min(low.earlier ?? low.start, high.start)
        break
      }
    }
  }
  const releases = new Float64Array(128)
  const kept = events.filter(n => !n.drop)
  for (const n of kept) {
    if (n.earlier < n.start) n.start = Math.max(releases[n.midi], n.earlier)
    releases[n.midi] = n.end
  }
  kept.sort((a,b) => a.start - b.start || b.midi - a.midi)
  const output = [], latest = []
  first = 0
  for (const n of kept) {
    if (n.tentative && !n.fresh && n.end - n.start < 0.20 && n.start > 0.045) continue
    while (kept[first].start < n.start - 0.045) first++
    if (n.confidence < 0.62) {
      let partial = false
      for (let j = first; j < kept.length && kept[j].start <= n.start + 0.045; j++) {
        const low = kept[j]
        if (low.midi === n.midi-12 && low.confidence > n.confidence+0.20 && low.end >= n.end-0.025) {
          partial = true
          break
        }
      }
      if (partial) continue
    }
    const {midi, start, tentative, confidence} = n, end = Math.min(duration,n.end)
    if (start >= end) continue
    const last = latest[midi], bass = latest[midi-12]
    if (last && bass && start - last.end <= 0.025 && start - bass.start <= 0.05) {
      last.end = end
      last.tentative &&= tentative
      last.confidence = Math.max(last.confidence,confidence)
    } else {
      latest[midi] = {midi, start, end, tentative, confidence}
      output.push(latest[midi])
    }
  }
  return output
}

export async function basicPitch(samples, progress) {
  if (!(samples instanceof Float32Array)) throw TypeError('Basic Pitch needs mono Float32 samples at 22050 Hz.')
  if (!samples.length) { progress?.(1); return [] }
  modulePromise ??= loadPitch().catch(error => { modulePromise = undefined; throw error })
  const model = new WebAssembly.Instance(await modulePromise, {env:Math}).exports
  const view = (fn, count) => new Float32Array(model.memory.buffer, fn(), count)
  const x = view(model.audio, WINDOW)
  const notes = view(model.notes, 172*KEYS), onsets = view(model.onsets, 172*KEYS)
  const voice = () => ({peak:0, onset:0, previous:0})
  const voices = Array.from({length:KEYS}, voice), events = []
  function close(k) {
    const v = voices[k]
    voices[k] = voice()
    if (v.peak < 0.43 || v.last-v.start < 6*HOP || (v.onset < 0.36 && v.peak < 0.62) ||
        (v.drum && (v.last-v.start)/RATE < 0.75)) return
    events.push({start:v.start/RATE, end:(v.last+HOP)/RATE, midi:k+21,
      confidence:v.peak, tentative:v.peak < 0.55 || v.onset < 0.36,
      fresh:v.fresh, spectrum:v.spectrum})
  }
  progress?.(0)
  for (let start = 0; start < samples.length; start += INTERIOR*HOP) {
    const left = start - CONTEXT*HOP
    x.fill(0)
    x.set(samples.subarray(Math.max(0,left), left+WINDOW), Math.max(0,-left))
    model.predict()
    for (let f = CONTEXT; f < CONTEXT+INTERIOR; f++) {
      const at = f*HOP, time = left + at
      if (time >= samples.length) break
      for (let k = 0; k < KEYS; k++) {
        const p = notes[f*KEYS+k], a = onsets[f*KEYS+k]
        let v = voices[k]
        const repeat = a >= 0.68 && v.previous < 0.68 && time - v.start > 10*HOP
        if (v.peak && (time-v.last > 5*HOP || (repeat && attack(x,at,angle(k+21))))) {
          close(k)
          v = voices[k]
        }
        if (p >= 0.30 || (a >= 0.48 && p >= 0.20)) {
          if (!v.peak) {
            v.start = time
            v.fresh = attack(x,at,angle(k+21))
          }
          const age = (time - v.start)/HOP
          if (age === 8 || age === 15) v.spectrum = spectrum(x,at,angle(k+21))
          if (age === 8 && v.spectrum.second < v.spectrum.root * 0.23) v.early = ring(x,at,angle(k+21))
          if (age === 22 && v.early) v.drum = fadingDrum(v.early,ring(x,at,angle(k+21)))
          v.peak = Math.max(p,v.peak)
          v.last = time
          v.onset = Math.max(a,v.onset)
        }
        v.previous = a
      }
    }
    progress?.(Math.min(1, (start+INTERIOR*HOP)/samples.length))
  }
  for (let k = 0; k < KEYS; k++) close(k)
  return reconcile(events, samples.length/RATE)
}

// Viterbi-style search over groups of near-simultaneous attacks. The iPhone
// permits real register changes after rests and between isolated notes.
export function basicPitchLead(events) {
  const n = events.length
  if (!n) return []
  const parents = new Int32Array(n).fill(-1), scores = new Float64Array(n)
  let best = 0, prev = -1
  for (let first = 0; first < n;) {
    const time = events[first].start
    let end = first, high = -1
    while (end < n && events[end].start-time <= 0.055) {
      if (!events[end].tentative) high = Math.max(high, events[end].midi)
      end++
    }
    if (high < 0) high = events[first].midi
    for (let i = first; i < end; i++) {
      const note = events[i]
      const reward = 1.1 + 0.35*Math.min(1,(note.end-note.start)/0.25) - (note.tentative?0.45:0) -
        Math.min(1.6, Math.max(0,high-note.midi)*0.1)
      let path = 0
      if (first) {
        path = scores[best] - (time - events[best].end >= 0.8 ? 0 : 2.7)
        parents[i] = best
      }
      for (let j = first - 1; j >= 0 && time-events[j].start < 2.5; j--) {
        const prior = events[j], jump = Math.abs(note.midi-prior.midi), gap = note.start-prior.end
        const change = Math.max(0,jump-4)*0.085
        const cross = prior.midi > note.midi && jump >= 5 ? 1.55 * Math.max(0,Math.min(1,-gap/0.12)) : 0
        const adjacent = j >= prev && end === first+1 && prev === first-1
        const cost = adjacent && gap >= -0.04 && jump <= 14 ? Math.min(0.52,change) : Math.min(2.6,change+cross)
        const candidate = scores[j] - cost*Math.max(0, 1-Math.max(0,gap)/0.8)
        if (candidate > path) { path=candidate; parents[i]=j }
      }
      scores[i] = path+reward
    }
    for (let i = first; i < end; i++) if (scores[i] > scores[best]) best = i
    prev = first
    first = end
  }
  const result = []
  for (let i = best; i >= 0; i = parents[i]) {
    const note = events[i]
    result.push({...note, end: Math.min(note.end, result.at(-1)?.start ?? note.end)})
  }
  return result.reverse()
}
