import { FFT, RATE, clamp, midiHz, melody } from './analysis-dsp.js'
import { convert } from './analysis.js'

const PARTS = [
  ['Lead','Harmonics following the strongest melody. Voice and instruments can overlap.'],
  ['Backing','Other sustained tones, including keyboard, drones and bass.'],
  ['Percussion','Short attacks, drums, cymbals and ringing bass strokes.'],
  ['Other','Residual ambience, noise and unassigned sound.']
]

function median(buf) {
  for (let i = 1; i < buf.length; i++) {
    let j = i
    const v = buf[i]
    while (j && buf[j-1] > v) { buf[j] = buf[j-1]; j-- }
    buf[j] = v
  }
  return buf[buf.length >> 1]
}

// Harmonic/percussive masks are estimated using a bounded ring of spectra,
// never a spectrogram the size of the song. Use the same masks and original
// phases on both channels to preserve the stereo image.
export function splitAudio(samples, rate, progress = () => {}) {
  const n = samples[0].length
  const { result, fill } = convert(samples, rate, RATE)
  if (rate !== RATE) fill(0, result.length)
  const { notes, tuningCents } = melody(result, f => progress(f * 0.19))
  const size = rate >= 30000 ? 2048 : rate >= 16000 ? 1024 : 512
  const bins = size/2+1, hop = size/4, radius = 5
  const frames = Math.ceil(n / hop) + 3
  const parts = PARTS.map(([name, description], k) => ({
    name, description, audio: k === 3 ? samples : samples.map(() => new Float32Array(n))
  }))
  const forward = new FFT(size), inverse = new FFT(size)
  const ring = Array.from({length: 2*radius+1}, () => new Float32Array(bins))
  const history = new Float32Array(ring.length), across = new Float32Array(9)
  const masks = Array.from({length: 3}, () => new Float32Array(bins))
  const read = i => {
    const row = ring[i % ring.length]
    row.fill(0)
    for (const channel of samples) {
      const mag = forward.frame(channel, (i - 3)*hop)
      for (let k=0;k<bins;k++) row[k] += mag[k]
    }
  }
  for (let i=0; i<radius; i++) read(i)
  let index = 0, lead = 0
  for (let i=0; i<frames; i++) {
    read(i+radius)
    const spectrum = ring[i%ring.length]
    const at = (i-3)*hop
    const time = (at + size/2) / rate
    while (index < notes.length && notes[index].end < time-0.025) index++
    const note = notes[index]
    const active = note && note.start <= time+0.025
    const fundamental = active ? midiHz(note.midi + tuningCents/100) : 0
    lead += 0.7 * ((active ? note.confidence : 0)-lead)
    for (let k=0;k<bins;k++) {
      for (let j=0; j<ring.length; j++) history[j] = ring[j][k]
      for (let j=0; j<across.length; j++) across[j] = spectrum[clamp(k+j-4,0,bins-1)]
      const sustained = median(history)
      const spread = median(across)
      const amp = spectrum[k]+1e-9
      const freq = k*rate/size
      const pulse = clamp((amp - sustained*1.65)/amp)
      const flat = clamp(spread/amp)
      const tonal = clamp(sustained/amp) * (1 - 0.78*flat)
      const transient = pulse * (0.42 + flat * 0.58)
      const low = freq >= 40 && freq <= 145
      const drum = clamp(1.18 * transient + (low ? 0.26 * (1-tonal) : 0))
      const pitched = clamp((tonal + (1-flat)*0.60) * 1.12)
      const h = fundamental ? Math.round(freq/fundamental) : 0
      const scale = Math.max(1.35*rate/size, 0.034*freq)
      const harmonic = h >= 1 && h <= 18 ? Math.exp(-0.5*((freq-h*fundamental)/scale)**2) : 0
      const guide = clamp((0.68 + 0.44*lead) * harmonic)
      const percussive = drum * (1-0.64*guide)
      const tone = (1-percussive) * Math.max(guide, pitched)
      const smooth = i === 0 ? 1 : 0.75
      masks[0][k] += smooth * (tone*guide - masks[0][k])
      masks[1][k] += smooth * (tone*(1-guide) - masks[1][k])
      masks[2][k] += smooth * (percussive - masks[2][k])
    }
    for (let c=0; c<samples.length; c++) {
      forward.frame(samples[c], at)
      for (let p=0;p<3;p++) {
        const output = parts[p].audio[c], mask = masks[p]
        for (let k=0;k<size;k++) {
          const gain = mask[k < bins ? k : size-k]
          inverse.re[k] = forward.re[k]*gain
          inverse.im[k] = forward.im[k]*gain
        }
        inverse.transform(true)
        // Periodic Hann with four overlapping frames sums to 1.5 squared.
        for (let j=Math.max(0,-at);j<Math.min(size,n-at);j++) {
          output[at+j] += inverse.re[j] * inverse.window[j] / 1.5
        }
      }
    }
    if (!(i%40)) progress(0.19+0.80*i/frames)
  }
  // The transferred input is no longer needed. Reuse it for the residual.
  for (let c=0;c<samples.length;c++) {
    const mix = samples[c], a = parts[0].audio[c], b = parts[1].audio[c], d = parts[2].audio[c]
    for (let i=0;i<n;i++) mix[i] -= a[i]+b[i]+d[i]
  }
  return parts
}
