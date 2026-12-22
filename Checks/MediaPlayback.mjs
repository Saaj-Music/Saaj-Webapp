// node Checks/MediaPlayback.mjs chromium [staticURL]
// Uses generated tones only. Device volume is untouched.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const kind=process.argv[2]||'chromium'
const url=process.argv[3]||'http://127.0.0.1:4173/'
const pw=createRequire(import.meta.url)('playwright')
const folder=mkdtempSync(join(tmpdir(),'saaj-phone-'))
const ff=(...args)=>execFileSync('ffmpeg',['-v','error','-nostdin',...args])
let browser
try{
  const movie=join(folder,'phone.MOV')
  ff('-f','lavfi','-i','color=c=black:s=192x108:r=24','-f','lavfi','-i','sine=f=290:r=48000','-t','4.5',
     '-c:v','libx265','-x265-params','log-level=error:pools=1','-tag:v','hvc1','-c:a','aac',movie)
  ff('-i',movie,'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-map','0:v','-map','1:a','-map','0:a',
    '-t','4.5','-c:v','copy','-c:a','aac','-disposition:a:0','default','-disposition:a:1','0',join(folder,'dual.mov'))
  const variants={'fast.MP4':['-movflags','+faststart','-c','copy'],'linear.mov':['-c:v','copy','-c:a','pcm_s16le'],
   'video.webm':['-c:v','libvpx','-c:a','libopus'],'memo.m4a':['-vn','-c','copy'],'silent.mov':['-an','-c:v','copy']}
  for(const [name,args] of Object.entries(variants))ff('-i',movie,...args,join(folder,name))
  browser=await pw[kind].launch(kind==='chromium'?{channel:'chrome',args:['--mute-audio']}:{})
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(14000)
  await page.addInitScript(()=>{
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(dest,...args){
      if(dest===this.context.destination){
        const silent=this.context.createGain()
        silent.gain.value=0
        connect.call(silent,dest)
        dest=silent
      }
      return connect.call(this,dest,...args)
    }
    // Freeze just the first analysis job so importing a file without sound
    // deterministically interrupts the previous guide before it is ready.
    const post=Worker.prototype.postMessage
    Worker.prototype.postMessage=function(...args){
      if(window.holdGuide){window.holdGuide=false;window.jobHeld=true;return}
      return post.apply(this,args)
    }
    const decode=OfflineAudioContext.prototype.decodeAudioData
    OfflineAudioContext.prototype.decodeAudioData=async function(...args){
      if(window.delayNext){
        window.delayNext=false
        await new Promise(resolve=>{window.releaseDecode=resolve})
      }
      return decode.apply(this,args)
    }
  })
  const upload=async name=>{
    await page.click('#add')
    await page.locator('#picker').setInputFiles(join(folder,name))
  }
  const playing=()=>page.waitForFunction(()=>Number(document.querySelector('.hero canvas')?.getAttribute('aria-valuenow'))>.12&&document.querySelector('.play')?.title==='Pause')
  const click=()=>page.locator('[data-act=play]').first().click()
  const opened=name=>page.waitForFunction(name=>document.querySelector('.hero h1')?.textContent.trim()===name,name)
  await page.goto(url)
  await page.waitForSelector('#phrase button')
  await page.evaluate(()=>{window.holdGuide=true;window.delayNext=true})
  await upload('phone.MOV')
  await page.waitForFunction(()=>typeof window.releaseDecode==='function')
  await click()
  await page.evaluate(()=>window.releaseDecode())
  await opened('phone')
  await playing()
  await click()
  await page.waitForFunction(()=>document.querySelector('.play').title==='Play')
  await page.waitForFunction(()=>window.jobHeld)
  await upload('silent.mov')
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('no audio track'))
  await opened('phone')
  await click()
  await playing()
  await click()
  await page.waitForSelector('#phrase button',{timeout:60000})
  for(const file of ['fast.MP4','linear.mov','video.webm','memo.m4a','dual.mov']){
    await upload(file)
    await opened(file.split('.')[0])
    await click()
    await playing()
    await click()
  }
  // A slower decode must not overwrite a later choice.
  await page.evaluate(()=>{window.releaseDecode=null;window.delayNext=true})
  await upload('phone.MOV')
  await page.waitForFunction(()=>typeof window.releaseDecode==='function')
  await upload('fast.MP4')
  await opened('fast')
  await page.evaluate(()=>window.releaseDecode())
  await page.waitForTimeout(240)
  assert.equal((await page.locator('.hero h1').innerText()).trim(),'fast')
  await page.reload()
  await opened('fast')
  await click()
  await playing()
  assert.deepEqual(errors,[])
  console.log(kind,'six soundtrack variants, no-audio recovery, delayed Play, superseded imports and saved playback passed')
}finally{
  await browser?.close()
  rmSync(folder,{recursive:true,force:true})
}
