import { melody } from './analysis-dsp.js'
import { rhythm } from './analysis-rhythm.js'
import { splitAudio } from './analysis-separation.js'

self.onmessage = ({data: {mode, samples, rate}}) => {
  try {
    const report = progress => self.postMessage({progress})
    if (mode === 'analyze') {
      const tune = melody(samples[0], f => report(0.62*f))
      const timing = rhythm(samples[0], f => report(0.62+0.38*f))
      self.postMessage({result:{...tune,...timing}})
    } else {
      const result = splitAudio(samples, rate, report)
      self.postMessage({result}, result.flatMap(part => part.audio.map(c => c.buffer)))
    }
  } catch (e) { self.postMessage({error:e.message || 'Analysis failed.'}) }
}
