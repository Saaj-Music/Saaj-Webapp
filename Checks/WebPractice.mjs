// Exercise the actual static build against a temporary, isolated browser profile.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {layoutChecks,recordingChecks} from './WebLayout.mjs'
const {chromium,webkit,firefox}=createRequire(import.meta.url)('playwright')
const engine=process.argv[2]||'chromium'
const chrome=engine==='chromium'
const browser=await ({chromium,webkit,firefox})[engine].launch(chrome?{channel:'chrome',args:['--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{})
const page=await browser.newPage({viewport:{width:1280,height:900}})
// Route test output through silence without changing the computer volume.
await page.addInitScript(()=>{
 const connect=AudioNode.prototype.connect
 const mutes=new WeakMap()
 AudioNode.prototype.connect=function (dest,...args){
   if(dest instanceof AudioDestinationNode){
     if(!mutes.has(dest)){
       const mute=this.context.createGain();mute.gain.value=0
       connect.call(mute,dest);mutes.set(dest,mute)
     }
     dest=mutes.get(dest)
   }
   return connect.call(this,dest,...args)
 }
})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)})
page.on('response',res=>{if(res.status()>=400)errors.push(res.url())})
page.setDefaultTimeout(12000)
const $=s=>page.locator(s)
const act=s=>$('button[data-act="'+s+'"]').first().click()
const close=()=>act('close')
const ready=()=>$('#phrase button').first().waitFor()
const tick=ms=>page.waitForTimeout(ms)
const time=async()=>Number(await $('.hero canvas').getAttribute('aria-valuenow'))
const awaitPlay=()=>page.waitForFunction(()=>document.querySelector('.play')?.title==='Pause')
try{
 await page.goto(process.env.VISMAAD_URL||'http://127.0.0.1:4173/')
 await ready()
 await layoutChecks(page)
 for(const width of [320,390,768,820,880,1024,1400]){
   await page.setViewportSize({width,height:860})
   for(const room of ['keys','tuner','tabla','library','player']){
     await page.evaluate(r=>location.hash=r,room)
     await page.waitForSelector('main[data-room="'+room+'"]')
     await tick(80)
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),room+' overflow at '+width)
   }
 }
 await $('#appearance').click()
 for(const width of [667,932]){
   await page.setViewportSize({width,height:375})
   for(const room of ['keys','tuner','tabla','library','player']){
     await page.evaluate(r=>location.hash=r,room)
     await page.waitForSelector('main[data-room="'+room+'"]')
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),room+' overflow in landscape')
   }
 }
 await $('#appearance').click()
 await page.setViewportSize({width:1400,height:860})
 console.log(engine,'layout pass')
 await act('play');await awaitPlay();await tick(500);assert(await time()>.15)
 await $('[data-mode="Guide keys"]').click();await tick(250)
 await $('[data-mode="Both"]').click()
 assert.equal(await $('#detail').inputValue(),'Playable')
 await $('#detail').selectOption('Full range')
 assert.equal(await $('#detail').inputValue(),'Full range')
 await $('#detail').selectOption('Playable')
 await act('scale');await $('#up').click();await close();await awaitPlay()
 await act('speed');await $('[data-speed="0.8"]').click();await awaitPlay()
 await tick(500);await act('play')
 assert(await time()>.6)
 await act('forward');await page.waitForFunction(()=>+document.querySelector('.hero canvas').getAttribute('aria-valuenow')>4)
 await act('loop');await $('input[name=From]').fill('2');await $('input[name=To]').fill('5');await $('dialog .primary').click()
 await act('loop');await $('#clear').click()
 await act('taal');await $('#mark').click();await $('dialog .primary').click()
 await act('drums');await act('play');await awaitPlay();await tick(350);await act('play')
 await act('correct');await $('#lower').click();await $('#apply').click()
 await act('correct');await $('#undo').click()
 await act('correct');await $('#teach').click()
 const replacement=$('#takeKeys .vk-key').first()
 await replacement.click({position:{x:5,y:128}})
 const label=await $('#takeLine small').first().innerText()
 await $('#applyPhrase').click();await ready()
 assert.equal(await $('#phrase small').first().innerText(),label)
 await act('correct');await $('#teach').click();await $('#undoPhrase').click()
 await act('full');await act('full')
 await act('time');await $('input[name=Time]').fill('0');await $('dialog .primary').click();await tick(100)
 await act('hear');await page.waitForSelector('button:text("Stop phrase")')
 await tick(900);assert(await time()>.25);await act('hear')
 await tick(90);assert(await time()<.1)
 await act('parts');await $('.channel').first().waitFor({timeout:80000})
 await act('solo')
 await close()
 await act('play');await awaitPlay();await tick(320);await act('play')
 await $('#source').selectOption('0')
 await page.waitForFunction(()=>!document.querySelector('#status')?.textContent,{},{timeout:40000})
 console.log(engine,'transport, transposition, manual sam, correction and separation pass')
 await $('#add').click()
 await $('#picker').setInputFiles(fileURLToPath(new URL('../assets/yaman.wav',import.meta.url)))
 await page.waitForSelector('.hero h1:text-is("yaman")')
 await $('#phrase button').first().waitFor({timeout:60000})
 console.log(engine,'imported study notes',await $('#counter').innerText())
 await act('forward');await tick(250)
 // Pin a new scale to the playhead, then verify the restored recording.
 await act('scale');await $('dialog summary').click()
 await $('#insertSa').click()
 const second=$('[data-edit-sa="1"]')
 const newPitch=String((Number(await second.inputValue())+1)%12)
 await second.selectOption(newPitch)
 await $('#saMode').selectOption('fixed')
 await close();await tick(350)
 const persisted=await page.evaluate(async()=>{
   const store=await import('./library.js')
   const key=await store.read('settings','last')
   const record=await store.read('tracks',key)
   const file=await store.read('files',key)
   return record?.time>4&&file?.size>0&&record?.manualSa?.length>=2&&record.fixedSa!=null
 })
 assert(persisted)
 await page.reload();await ready();await tick(100);assert(await time()>4)
 await act('scale');assert.equal(await $('#saMode').inputValue(),'fixed')
 assert(await second.isVisible())
 assert.equal(await second.inputValue(),newPitch)
 await $('[data-remove-sa="1"]').click()
 await $('#autoSa').click()
 await $('#reset').click()
 assert.equal(await $('#saMode').inputValue(),'follow')
 await close()
 console.log(engine,'scale edit, lock, reload and restore pass')
 await $('#nav a[href="#library"]').click()
 await recordingChecks(page)
 await act('manage');await act('rename');await $('dialog input').fill('Practice clip');await $('dialog .primary').click()
 await act('favorite');await act('favs');await $('.track b:text("Practice clip")').waitFor()
 await act('manage');await act('delete');await $('#remove').click();await $('.empty').waitFor()
 await $('#nav a[href="#player"]').click();await ready()
 console.log(engine,'library pass')
 if(chrome){
   await $('#add').click();await $('[data-record=mic]').click();await $('.round-rec').waitFor()
   await tick(1000);await $('.round-rec').click();await tick(450);await $('.round-rec').click()
   await tick(900);await $('.capture .save').click()
   await page.waitForSelector('.hero h1:text("Microphone")')
   console.log('microphone pause, resume and save pass')
 }
 for(const policy of ['privacy','terms','credits']){
   await page.goto(new URL(policy+'.html',page.url()).href)
   await page.setViewportSize({width:320,height:720})
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),policy+' overflow')
   if(policy!=='credits'){
     const {name,email}=await page.evaluate(()=>window.vismaadContact)
     const content=await $('body').innerText()
     assert(name&&email&&content.includes(name)&&content.includes(email))
   }
 }
 assert.deepEqual(errors,[])
} catch(error) {
 console.log('State:',await page.locator('body').innerText().then(x=>x.slice(-410)))
 throw error
} finally {await browser.close()}
