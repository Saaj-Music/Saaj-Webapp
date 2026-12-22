// Run a real recording through the UI, then compare its saved score with
// a direct native run. Use 44.1 kHz signed PCM16 WAV so the input is identical.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [kind='chromium',url,clip,reference]=process.argv.slice(2)
const pw=createRequire(import.meta.url)('playwright')
let maxConfidenceDiff=0
let releaseDrift=0
function compare(got,want,key){
  if(typeof want==='number' && key.endsWith('.confidence')){
    const delta=Math.abs(got-want)
    maxConfidenceDiff=Math.max(delta,maxConfidenceDiff)
    assert(delta<.0001,key+' confidence drift '+delta)
  }else if(typeof want==='number' && /^(notes|playable|essential|expressive|fullRange)\.\d+\.end$/.test(key)){
    // Independent Core ML decodes can release a note one 55-sample
    // transcription hop apart. The actual wire result stays sample exact.
    releaseDrift=Math.max(releaseDrift,Math.abs(got-want))
    assert(Math.abs(got-want)<=55/11025+1e-9,key+' differs by more than one analysis hop')
  }else if(typeof want==='number' && /(?:\.(?:start|end|time|bpm)|^beats\.\d+|^bpm)$/.test(key)){
    assert(Math.abs(got-want)<1/44100,key+' outside one sample tolerance')
  }else if(want && typeof want==='object'){
    assert.equal(Array.isArray(got),Array.isArray(want),key)
    assert.deepEqual(Object.keys(got).sort(),Object.keys(want).sort(),key)
    for(const k of Object.keys(want))compare(got[k],want[k],key+'.'+k)
  }else assert.deepEqual(got,want,key+' differs from direct Swift analysis')
}
const browser=await pw[kind].launch(kind==='chromium'?{channel:'chrome',args:['--mute-audio']}:{})
try{
  const page=await browser.newPage({viewport:{width:390,height:844}})
  const messages=[]
  page.on('pageerror',error=>messages.push(error.message))
  page.on('console',msg=>{if(['warning','error'].includes(msg.type())) console.log(msg.text().slice(0,190))})
  page.setDefaultTimeout(90000)
  const requests=[]
  const withContext=[]
  const withKeys=[]
  page.on('request',r=>{if(Number(r.headers()['x-saaj-keys-bytes'])>44)withKeys.push(new URL(r.url()).pathname)})
  page.on('request',r=>{if(Number(r.headers()['x-saaj-part-bytes'])>44)withContext.push(new URL(r.url()).pathname)})
  page.on('request',request=>{if(request.method()==='POST')requests.push(request.url())})
  page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())})
  await page.goto(url)
  await page.waitForSelector('#phrase button')
  await page.click('#add')
  if(reference)await page.evaluate(()=>{
    const send=window.fetch.bind(window)
    window.fetch=async (url,init)=>{
      const response=await send(url,init)
      if(new URL(response.url).pathname==='/_saaj/analyze')window.scorePayload=response.clone().text()
      return response
    }
  })
  await page.locator('#picker').setInputFiles(clip)
  await page.waitForSelector('[data-act=favorite]')
  await page.waitForSelector('#phrase button')
  await page.waitForFunction(()=>!document.querySelector('#status')?.textContent)
  const data=await page.evaluate(async()=>{
    const db=await import('./library.js')
    const records=await db.list()
    return db.read('scores',records[0].id)
  })
  assert(data?.notes?.length,'Missing score')
  console.log(kind,data.engine,data.notes.length,'notes',data.taal,data.bpm,'bpm',data.unreviewed?.length)
  if(reference){
    assert.match(data.engine,/^coreml-/)
    const direct=JSON.parse(readFileSync(reference))
    const received=JSON.parse((await page.evaluate(()=>window.scorePayload)).trim().split('\n').at(-1)).result
    for(const key of Object.keys(received))assert.deepEqual(data[key],received[key],'Browser changed native '+key)
    for(const key of ['notes','essential','playable','expressive','fullRange','sectionsSa','sections','hits','beats','bpm','sam','taal','chords','rmvpePages','ftanetPages']){
      compare(data[key],direct[key],key)
    }
    assert.equal(data.unreviewed.length,0)
    console.log('Native response preserved exactly. Independent decode max confidence difference',maxConfidenceDiff,'release drift',releaseDrift)
    console.log('Reviewed pages',data.rmvpePages,'RMVPE,',data.ftanetPages,'FTANet')
    for(const [label,key] of [['Essential','essential'],['Expressive','expressive'],['Full range','fullRange'],['Playable','playable']]){
      await page.selectOption('#detail',label)
      await page.waitForFunction(count=>Number(document.querySelector('#counter').innerText.split('/').pop())===count,direct[key].length,{timeout:3500})
    }
  }else{
    assert.equal(data.engine,'basic-pitch')
    assert(!requests.length,'Unexpected audio upload from static site')
  }
  await page.click('[data-act=parts]')
  await page.waitForSelector('.channel')
  const parts=await page.locator('.channel b').allTextContents()
  console.log('Parts',parts.join(', '))
  assert.equal(parts.length,reference?5:4)
  await page.locator('[data-act=solo]').first().click()
  await page.click('dialog [data-act=close]')
  await page.selectOption('#source','0')
  await page.waitForFunction(()=>!document.querySelector('#status')?.textContent && document.querySelector('#source')?.value==='0')
  await page.click('[data-act=options]')
  const info=await page.innerText('#analysisEngine')
  assert.match(info,reference?/Core ML/:/Basic Pitch/)
  if(reference){
    assert.deepEqual(requests.map(x=>new URL(x).pathname),['/_saaj/analyze','/_saaj/separate','/_saaj/vocals'])
    assert.deepEqual(withContext,['/_saaj/vocals'])
  }else assert(!requests.length)
  await page.click('dialog [data-act=close]')
  if(reference){
    for(const value of ['-5','-4']){
      assert(await page.locator('#source option[value="'+value+'"]').count(),'Missing prepared source '+value)
      await page.selectOption('#source',value)
      await page.waitForFunction(v=>!document.querySelector('#status')?.textContent && document.querySelector('#source')?.value===v,value)
      await page.click('[data-act=options]')
      assert.match(await page.innerText('#analysisEngine'),/Core ML/)
      await page.click('dialog [data-act=close]')
    }
    assert.deepEqual(withContext,['/_saaj/vocals','/_saaj/ensemble','/_saaj/chords'])
    assert.deepEqual(withKeys,['/_saaj/ensemble'])
    console.log('Combined voice and keyboard, separated keyboard with chords passed')
  }
  const count=requests.length
  await page.reload()
  await page.waitForSelector('[data-act=favorite]')
  await page.waitForSelector('#phrase button')
  assert.equal(count,requests.length,'Cached score should be reused')
  assert.deepEqual(messages,[])
  console.log('Import, melody, separation, source, cache passed')
}finally{await browser.close()}
