// Only audio tracks reach MediaRecorder, including when the browser requires a video track.
export async function capture(kind,{modal,dialog,toast,importBlob,icon}){
  const tab=kind==='tab'
  const title=tab?'Shared audio':'Microphone'
  let stream,rec,clock,intent='',elapsed=0,started=0,pending=true
  const chunks=[]
  function release(){
    clearInterval(clock)
    stream?.getTracks().forEach(t=>t.stop())
    modal.removeEventListener('cancel',cancel)
    window.removeEventListener('beforeunload',warn)
  }
  function warn(e){e.preventDefault();e.returnValue=''}
  function stop(action){
    intent=action
    if(rec&&rec.state!=='inactive')rec.stop()
    else {release();modal.close()}
  }
  function cancel(e){
    if(!rec){pending=false;release();return}
    e.preventDefault()
    if(confirm('Discard this recording?'))stop('discard')
  }
  dialog(title,'<p>Please allow audio capture in your browser.</p>','recording')
  modal.addEventListener('cancel',cancel)
  modal.querySelector('[data-act=close]').onclick=e=>{e.stopPropagation();cancel(e);if(!rec)modal.close()}
  try{
    if(!window.MediaRecorder||!navigator.mediaDevices)throw Error('Recording needs a supported browser and HTTPS or localhost.')
    stream=tab?await navigator.mediaDevices.getDisplayMedia({video:true,audio:true}):await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false}})
    if(!pending||!modal.open)return release()
    const audio=stream.getAudioTracks()
    if(!audio.length)throw Error('No shared audio. Choose a tab and enable Share tab audio.')
    const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t))
    rec=new MediaRecorder(new MediaStream(audio),type?{mimeType:type}:undefined)
    const content=modal.querySelector('.dialog-content')
    content.innerHTML=`<div class="capture"><p class="rec-state">Recording</p><strong>0:00</strong>
      <button class="round-rec" aria-label="Pause">${icon('pause',30)}</button>
      <div class="row"><button class="btn discard">Discard</button><button class="btn primary save">Save recording</button></div></div>`
    const pause=content.querySelector('.round-rec'),state=content.querySelector('.rec-state')
    function refresh(){
      const s=Math.floor((elapsed+(started?performance.now()-started:0))/1000)
      content.querySelector('strong').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
    }
    pause.onclick=()=>{
      if(rec.state==='recording'){
        rec.pause();elapsed+=performance.now()-started;started=0
        pause.innerHTML=icon('play',30);pause.ariaLabel='Resume';state.textContent='Paused'
      }else if(rec.state==='paused'){
        rec.resume();started=performance.now()
        pause.innerHTML=icon('pause',30);pause.ariaLabel='Pause';state.textContent='Recording'
      }
    }
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
    rec.onstop=()=>{
      release();modal.close()
      if(intent==='discard')return
      const file=new Blob(chunks,{type:rec.mimeType||type})
      if(!file.size){toast('No audio was captured.');return}
      importBlob(file,title+' · '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))
    }
    content.querySelector('.save').onclick=()=>{state.textContent='Finishing…';stop('save')}
    content.querySelector('.discard').onclick=cancel
    stream.getTracks().forEach(t=>t.addEventListener('ended',()=>{if(rec.state!=='inactive')stop('save')}))
    rec.start(1500);started=performance.now()
    clock=setInterval(refresh,250);window.addEventListener('beforeunload',warn)
  }catch(e){
    release()
    if(!pending)return
    modal.close()
    toast(e.name==='NotAllowedError'?'Recording permission was not granted.':e.message)
  }
}
