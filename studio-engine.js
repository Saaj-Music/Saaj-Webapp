// Only StudioHost inserts this marker. Static sites make no probes to private
// networks and never send audio to a service. A remote host needs consent.
export const studioVersion = globalThis.document?.querySelector('meta[name="saaj-engine"]')?.content || ''
export const localStudio = !!studioVersion && location.hostname === '127.0.0.1'

const rate = 44100
const MB = 1024 * 1024
function check(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError')
}

// Transfer audio only. No original container, video, filename or tags. Form
// the WAV from separate chunks so the temporary PCM arrays stay bounded.
export async function pcmWave(buffer, signal) {
  check(signal)
  if (buffer.sampleRate !== rate) {
    const context = new OfflineAudioContext(Math.min(2,buffer.numberOfChannels), Math.round(buffer.duration*rate), rate)
    const node = context.createBufferSource()
    node.buffer = buffer
    node.connect(context.destination)
    node.start()
    buffer = await context.startRendering()
    check(signal)
  }
  const count = Math.min(2, buffer.numberOfChannels)
  const channels = Array.from({length:count},(_,i)=>buffer.getChannelData(i))
  const size = buffer.length * count * 2
  const header = new DataView(new ArrayBuffer(44))
  for (const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) {
    for(let j=0;j<s.length;j++) header.setUint8(i+j,s.charCodeAt(j))
  }
  for(const [i,v] of [[4,36+size],[16,16],[24,rate],[28,rate*count*2],[40,size]]) header.setUint32(i,v,true)
  for(const [i,v] of [[20,1],[22,count],[32,count*2],[34,16]]) header.setUint16(i,v,true)
  const chunks = [header]
  let last = performance.now()
  for(let offset=0;offset<buffer.length;offset+=65536){
    check(signal)
    const length = Math.min(65536, buffer.length-offset)
    const block = new Int16Array(length*count)
    for(let c=0;c<count;c++) {
      const input = channels[c]
      for(let j=0;j<length;j++) block[j*count+c] = Math.min(32767,Math.max(-32768,Math.round(input[j+offset]*32768)))
    }
    chunks.push(new Blob([block]))
    if(performance.now()-last>12){
      await new Promise(resolve=>setTimeout(resolve,0))
      last = performance.now()
    }
  }
  return new Blob(chunks,{type:'audio/wav'})
}

// Frames are newline-delimited JSON for progress, then either a score or a
// manifest followed by exact WAV lengths. Decode one stem at a time.
export async function receiveStudio(reader, onProgress, signal, decode) {
  let bytes = new Uint8Array()
  async function more(){
    check(signal)
    const chunk = await reader.read()
    check(signal)
    if(chunk.done)throw Error('The iPhone engine stopped before finishing.')
    bytes = chunk.value
  }
  for(;;){
    const decoder = new TextDecoder()
    let line = ''
    for(;;){
      if(!bytes.length)await more()
      const end = bytes.indexOf(10)
      line += decoder.decode(end<0?bytes:bytes.subarray(0,end),{stream:end<0})
      if(line.length>64*MB)throw Error('Analysis result too large.')
      bytes = end<0?new Uint8Array():bytes.subarray(end+1)
      if(end>=0)break
    }
    const msg = JSON.parse(line)
    if(msg.error)throw Error(msg.error)
    if(Number.isFinite(msg.progress)){onProgress?.(msg.progress*.9);continue}
    if(Array.isArray(msg.result?.notes)){
      onProgress?.(1)
      return {...msg.result,engine:studioVersion}
    }
    if(!Array.isArray(msg.parts)||msg.parts.length!==5)throw Error('Unexpected mixer response.')
    const parts = []
    for(const item of msg.parts){
      if(!Number.isSafeInteger(item.bytes)||item.bytes<44||item.bytes>256*MB)throw Error('Invalid stem size.')
      const wav = new Uint8Array(item.bytes)
      for(let index=0;index<wav.length;){
        if(!bytes.length)await more()
        const size = Math.min(bytes.length,wav.length-index)
        wav.set(bytes.subarray(0,size),index)
        bytes = bytes.subarray(size)
        index+=size
      }
      const buffer = await decode(wav.buffer)
      check(signal)
      parts.push({...item,buffer,engine:studioVersion})
      onProgress?.(.9+.1*parts.length/msg.parts.length)
    }
    return parts
  }
}

export async function studioRequest(mode, buffer, progress, signal, approved, original, keyboard) {
  if(!studioVersion || (!localStudio && !(approved && location.protocol==='https:')))
    throw Error('Choose the iPhone engine for this recording first.')
  if(!['analyze','separate','instrument','bass','chords','vocals','ensemble'].includes(mode))throw Error('Unsupported analysis.')
  check(signal)
  const split = mode==='separate'
  const budget = (navigator.deviceMemory || 4) <= 2 ? 200 : 420
  // The runner works at full quality. Use smaller playback buffers only
  // where keeping five stereo stems in the browser would exhaust memory.
  const outputRate = [44100,24000,16000,11025].find(hz=>buffer.duration*hz*2*4*5 < budget*MB)
  if(buffer.duration > 3600 || (split && !outputRate))throw Error('Recording exceeds the studio memory budget.')
  const headers = {'X-Saaj-Engine':studioVersion}
  let body = await pcmWave(buffer,signal)
  if(original && original!==buffer && !split && mode!=='analyze'){
    headers['X-Saaj-Part-Bytes']=String(body.size)
    body = new Blob([body,await pcmWave(original,signal)],{type:'audio/wav'})
  }
  if(mode==='ensemble'){
    const keys=await pcmWave(keyboard,signal)
    headers['X-Saaj-Keys-Bytes']=String(keys.size)
    body=new Blob([body,keys],{type:'audio/wav'})
  }
  check(signal)
  const res = await fetch('/_saaj/'+mode,{
    method:'POST', mode:'cors', redirect:'error', cache:'no-store', signal, body,
    headers
  })
  if(!res.ok || !res.body || res.headers.get('Content-Type')!=='application/octet-stream'){
    throw Error(res.status===507?'Not enough space to prepare this recording.':'The iPhone engine is unavailable.')
  }
  const reader = res.body.getReader()
  const decoder = split?new OfflineAudioContext(2,1,outputRate):null
  try{
    return await receiveStudio(reader,progress,signal,wav=>decoder.decodeAudioData(wav))
  }finally{
    await reader.cancel().catch(()=>{})
  }
}
