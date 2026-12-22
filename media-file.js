// Demux on the listener's device. Reading a movie in slices avoids copying
// every video frame into decodeAudioData just to hear the audio.
const small=48*1024*1024
const unsupported='This browser could not read the audio. Try an unprotected recording with AAC audio or a WAV file.'
function active(signal){
  if(signal?.aborted)throw new DOMException('Opening cancelled','AbortError')
}
class NoAudio extends Error {}
function audible(audio){
  if(!audio?.length||!Number.isFinite(audio.duration)||audio.duration<=0)return false
  for(let c=0;c<audio.numberOfChannels;c++){
    const data=audio.getChannelData(c)
    for(let i=0;i<data.length;i++)if(Math.abs(data[i])>0.000001)return true
  }
  return false
}
async function audioTrack(file,decoder,signal,progress){
  const {Input,BlobSource,ALL_FORMATS,Output,BufferTarget,Conversion,
    Mp4OutputFormat,WebMOutputFormat,WavOutputFormat}=await import('./vendor/mediabunny.js')
  active(signal)
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS})
  let conversion
  const cancel=()=>{if(conversion?.state==='executing')conversion.cancel().catch(()=>{})}
  signal?.addEventListener('abort',cancel,{once:true})
  async function decode(track){
    const codec=await track.getCodec()
    active(signal)
    // First preserve the compressed audio without transcoding. Some MOV
    // recordings carry PCM. Decode those to a standard WAV when necessary.
    const target=new BufferTarget()
    const pcm=codec?.startsWith('pcm-')
    const format=pcm?new WavOutputFormat():['opus','vorbis'].includes(codec)?new WebMOutputFormat():new Mp4OutputFormat()
    const output=new Output({format,target})
    conversion=await Conversion.init({input,output,tracks:'all',video:{discard:true},
      audio:part=>part.id===track.id?(pcm?{codec:'pcm-s16'}:{}):{discard:true},
      ...(pcm?{}:{copy:{mode:'forced'}}),tags:{},showWarnings:false})
    if(!conversion.isValid)throw Error(unsupported)
    active(signal)
    conversion.onProgress=f=>{if(!signal?.aborted)progress(Math.round(f*100))}
    await conversion.execute()
    active(signal)
    if(!target.buffer?.byteLength)throw Error(unsupported)
    return decoder.decodeAudioData(target.buffer)
  }
  try{
    const primary=await input.getPrimaryAudioTrack()
    if(!primary)throw new NoAudio('This video has no audio track. Choose a video recorded with sound.')
    // Screen captures can have separate app and microphone tracks. Retain
    // the default track unless it is empty or its codec cannot be decoded.
    const tracks=await input.getAudioTracks()
    let lastError
    for(const track of [primary,...tracks.filter(t=>t.id!==primary.id)]){
      active(signal)
      try{
        const audio=await decode(track)
        if(audible(audio))return audio
      }catch(error){
        active(signal)
        lastError=error
      }
    }
    throw lastError||new NoAudio('The soundtrack is silent. Check the source recording and try again.')
  }finally{
    signal?.removeEventListener('abort',cancel)
    input.dispose()
  }
}

export async function decodeRecording(file,rate,signal,progress=()=>{}){
  if(!file?.size)throw Error('Choose a non-empty recording.')
  active(signal)
  const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext
  const decoder=new Offline(1,1,rate)
  let header
  try{header=new Uint8Array(await file.slice(0,16).arrayBuffer())}
  catch{throw Error('Download the full recording to this device, then choose it again.')}
  active(signal)
  const kind=String.fromCharCode(...header.subarray(4,8))
  const movie=file.type?.startsWith('video/')||/\.(mov|mp4|m4v|3gp|webm|mkv|qt)$/i.test(file.name||'')
    ||(!file.type?.startsWith('audio/')&&['ftyp','moov','mdat','wide'].includes(kind))
  async function direct(){
    const bytes=await file.arrayBuffer()
    active(signal)
    return decoder.decodeAudioData(bytes)
  }
  let audio
  try{
    audio=movie?await audioTrack(file,decoder,signal,progress):await direct()
  }catch(first){
    active(signal)
    if(first instanceof NoAudio)throw first
    if(first.name==='NotReadableError')throw Error('Save the full file to this device, then choose it again.')
    // Small files also get the normal decoder. Never retry a large video
    // with a whole-file allocation after a failed extraction.
    if(movie&&file.size>small)throw Error(unsupported)
    try{audio=movie?await direct():await audioTrack(file,decoder,signal,progress)}
    catch(error){
      active(signal)
      if(error instanceof NoAudio)throw error
      throw Error(unsupported)
    }
  }
  active(signal)
  if(!audible(audio))throw Error('The soundtrack is silent. Check the source recording and try again.')
  return audio
}
