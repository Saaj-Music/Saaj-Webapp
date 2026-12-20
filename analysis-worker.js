import { tonalFrames, detectScale } from './scale-analysis.js'
import { melody, SWAR } from './analysis-dsp.js'
import { rhythm } from './analysis-rhythm.js'
import { splitAudio } from './analysis-separation.js'

self.onmessage = ({data: {mode, samples, rate}}) => {
  try {
    const report = progress => self.postMessage({progress})
    if (mode === 'analyze') {
      const tune = melody(samples[0], f => report(0.57*f))
      tune.sectionsSa = detectScale(tonalFrames(samples[0]), tune.notes, tune.tonic)
      tune.tonic = tune.sectionsSa[0].tonic
      let section = 0
      for (const note of tune.notes) {
        while (tune.sectionsSa[section+1]?.start <= note.start) section++
        note.swar = SWAR[(note.midi - tune.sectionsSa[section].tonic + 120) % 12]
      }
      const timing = rhythm(samples[0], f => report(0.62+0.38*f))
      self.postMessage({result:{...tune,...timing}})
    } else {
      const result = splitAudio(samples, rate, report)
      self.postMessage({result}, result.flatMap(part => part.audio.map(c => c.buffer)))
    }
  } catch (e) { self.postMessage({error:e.message || 'Analysis failed.'}) }
}
