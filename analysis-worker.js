import { tonalFrames, detectScale } from './scale-analysis.js'
import { melody, SWAR } from './analysis-dsp.js'
import { rhythm } from './analysis-rhythm.js'
import { splitAudio } from './analysis-separation.js'
import { reviewWithPitch } from './model-review.js'
import { phraseReview } from './phrase-review.js'
import { gesturePath, periodContour } from './gesture-path.js'

self.onmessage = async ({data: {mode, samples, rate, neural, voice}}) => {
  try {
    const report = progress => self.postMessage({progress})
    if (mode === 'analyze') {
      const landings=voice==='analyze'||voice==='vocals'?new Map():null
      const spectrum=landings ? {} : null
      let events=[]
      let tune = melody(samples[0], f => report(0.34*f),landings,spectrum)
      tune.engine='spectral'
      if(neural){
        try{
          const {basicPitch,basicPitchLead} = await import('./basic-pitch.js')
          events=await basicPitch(neural,f=>report(.34+.31*f))
          tune=reviewWithPitch(tune,events,basicPitchLead(events),voice)
        }catch(error){
          // Unsupported WASM, damaged asset or memory pressure. Keep the
          // spectral result usable and tell the caller which engine ran.
          console.warn('Basic Pitch unavailable',error.message)
        }
      }
      tune.sectionsSa = detectScale(tonalFrames(samples[0]), tune.notes, tune.tonic)
      tune.tonic = tune.sectionsSa[0].tonic
      let section = 0
      for (const note of tune.notes) {
        while (tune.sectionsSa[section+1]?.start <= note.start) section++
        note.swar = SWAR[(note.midi - tune.sectionsSa[section].tonic + 120) % 12]
      }
      const timing = rhythm(samples[0], f => report(0.68+0.24*f))
      if(landings){
        const original=phraseReview(tune.notes,events,landings,tune.sectionsSa)
        const period=periodContour(samples[0])
        report(.98)
        tune.practice=gesturePath(original,{
          notes:tune.notes,events,sections:tune.sectionsSa,beats:timing.beats,spectrum,period
        })
      }
      report(1)
      self.postMessage({result:{...tune,...timing}})
    } else {
      const result = splitAudio(samples, rate, report)
      self.postMessage({result}, result.flatMap(part => part.audio.map(c => c.buffer)))
    }
  } catch (e) { self.postMessage({error:e.message || 'Analysis failed.'}) }
}
