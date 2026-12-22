import {studioRequest,studioVersion,localStudio} from './studio-engine.js'
// Public browser interface. The imported AudioBuffer must remain playable while
// the worker is running, so never transfer its own channel arrays.
const MB = 1024 * 1024

function cancelled(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError')
}

// Decimate before crossing the worker boundary. A Blackman-windowed low-pass
// suppresses high chhene energy that would otherwise fold into vocal harmonics.
export function convert(channels, source, target) {
  const width = channels[0].length
  const result = new Float32Array(Math.round(width * target / source))
  const step = source / target
  const inv = 1 / channels.length
  if (source === target) {
    for (const channel of channels) {
      for (let i = 0; i < width; i++) result[i] += channel[i] * inv
    }
    return { result, fill: () => {} }
  }
  const radius = Math.min(128, Math.ceil(5 * Math.max(1, step)))
  const cutoff = 0.92 * Math.min(1, 1 / step)
  const phases = Array.from({length: 128}, (_, d) => {
    const taps = new Float32Array(2 * radius)
    let sum = 0
    for (let i = 0; i < taps.length; i++) {
      const x = i - radius + 1 - d / 128
      const angle = Math.PI * x / radius
      const sinc = x ? Math.sin(Math.PI * cutoff * x) / (Math.PI * x) : cutoff
      sum += taps[i] = sinc * (0.42 + 0.5 * Math.cos(angle) + 0.08 * Math.cos(2 * angle))
    }
    return taps.map(v => v * inv / sum)
  })
  const fill = (a, b) => {
    for (let i = a; i < b; i++) {
      const x = i * step
      const k = Math.floor(x), first = k - radius + 1
      const taps = phases[Math.floor((x - k) * 128)]
      const lo = Math.max(0, -first), hi = Math.min(taps.length, width - first)
      let value = 0
      for (let c = 0; c < channels.length; c++) {
        const data = channels[c]
        for (let j = lo; j < hi; j++) value += data[first + j] * taps[j]
      }
      result[i] = value
    }
  }
  return { result, fill }
}

async function process(mode, buffer, progress, signal, options = {}) {
  cancelled(signal)
  if (!buffer?.length || !buffer.numberOfChannels) throw new Error('No decoded audio to analyse.')
  const split = mode === 'separate'
  const {approved=localStudio, voice='analyze', warn} = options
  if (studioVersion && approved) {
    try {
      return await studioRequest(split?'separate':voice, buffer, progress, signal, approved, options.original, options.keyboard)
    } catch(error) {
      cancelled(signal)
      // A vocal-only fallback here would silently change the selected source.
      if(voice==='ensemble')throw Error('Could not review both parts. Your previous notes are still available.')
      warn?.(error.message+' Switching to browser analysis.')
    }
  }
  if(voice==='ensemble')throw Error('Reviewing both parts requires the iPhone engine.')
  const source = buffer.sampleRate
  const rate = !split ? 11025 : Math.min(source,
    buffer.duration > 600 ? 11025 : buffer.duration > 120 ? 22050 : 48000)
  const isStereo = split && buffer.numberOfChannels === 2 && buffer.duration <= 120
  const n = Math.round(buffer.duration * rate)
  const limit = (navigator.deviceMemory || 4) <= 2 ? 220 : 420
  // Include the four estimates and the temporary copy needed to create buffers.
  if (n * 4 * (isStereo ? 2 : 1) * (split ? 5 : 2) > limit * MB) {
    throw new Error('This recording exceeds the local analysis budget. Choose a shorter excerpt.')
  }
  const channels = Array.from({length: buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i))
  let samples
  progress?.(0)
  if (isStereo && source === rate) {
    samples = channels.map(c => c.slice())
  } else {
    samples = []
    for (const group of isStereo ? channels.map(c => [c]) : [channels]) {
      const { result, fill } = convert(group, source, rate)
      let last = performance.now()
      if (source !== rate) for (let offset = 0; offset < result.length; offset += 32768) {
        cancelled(signal)
        fill(offset, Math.min(result.length, offset + 32768))
        if (performance.now() - last > 10) {
          progress?.(0.1 * (samples.length + offset / result.length) / (isStereo ? 2 : 1))
          await new Promise(resolve => setTimeout(resolve, 0))
          last = performance.now()
        }
      }
      samples.push(result)
    }
  }
  cancelled(signal)
  // The spectral tracker and Basic Pitch need different sample rates.
  // Do not upsample an already decimated signal or discard the upper band.
  let neural
  if (!split && n*16 < limit*MB) {
    const {result,fill} = convert(channels,source,22050)
    for(let i=0;i<result.length && source!==22050;i+=65536) {
      cancelled(signal)
      fill(i,Math.min(result.length,i+65536))
      if(i && i%524288===0)await new Promise(resolve=>setTimeout(resolve,0))
    }
    neural=result
  }
  cancelled(signal)
  const worker = new Worker(new URL('./analysis-worker.js', import.meta.url), {type: 'module'})
  let abort
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason ?? new DOMException('Cancelled', 'AbortError'))
      signal?.addEventListener('abort', abort, {once: true})
      worker.onerror = event => reject(new Error(event.message || 'Audio worker could not start.'))
      worker.onmessageerror = () => reject(new Error('Could not receive audio analysis.'))
      worker.onmessage = ({data}) => {
        try {
          if (data.error) return reject(new Error(data.error))
          if ('progress' in data) return progress?.(0.1 + 0.9 * data.progress)
          if (!split) {
            if(data.result.engine==='spectral')warn?.('Basic Pitch unavailable. Using spectral notes.')
            progress?.(1)
            return resolve(data.result)
          }
          const parts = data.result.map(({name, description, audio},i) => {
            const out = new AudioBuffer({length: audio[0].length, numberOfChannels: audio.length, sampleRate: rate})
            audio.forEach((channel, index) => { out.copyToChannel(channel, index); audio[index] = null })
            return {name, description, buffer: out, estimated: true, melodic:i<2, mode:i===1?'instrument':'vocals'}
          })
          progress?.(1)
          resolve(parts)
        } catch (error) { reject(error) }
      }
      const transfer = samples.map(c=>c.buffer)
      if(neural)transfer.push(neural.buffer)
      worker.postMessage({mode, samples, rate, neural, voice}, transfer)
    })
  } finally {
    signal?.removeEventListener('abort', abort)
    worker.terminate()
  }
}

export const analyze = (buffer, onProgress, signal, options) => process('analyze', buffer, onProgress, signal, options)
export const separate = (buffer, onProgress, signal, options) => process('separate', buffer, onProgress, signal, options)
