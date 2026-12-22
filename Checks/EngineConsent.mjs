// node Checks/EngineConsent.mjs <short 44.1 kHz PCM16 WAV>
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../',import.meta.url))
const clip=readFileSync(process.argv[2])
const offset=clip.indexOf('data')+8
assert(offset>8 && clip.readUInt32LE(24)===44100 && clip.readUInt16LE(34)===16)
const shorter=Buffer.from(clip.subarray(0,offset+Math.floor((clip.length-offset)/8)*4))
shorter.writeUInt32LE(shorter.length-8,4)
shorter.writeUInt32LE(shorter.length-offset,offset-4)
const origin='https://saaj.test'
const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']})
try{
  const page=await browser.newPage({serviceWorkers:'block'})
  const posts=[],errors=[],bodies=[]
  // Interception can precede Chrome filling in the Content-Length header.
  // Verify the real blob size before handing the request to the browser.
  await page.exposeFunction('recordSize',size=>bodies.push(size))
  await page.addInitScript(()=>{
    const send=window.fetch.bind(window)
    window.fetch=async (input,init)=>{
      if(init?.method==='POST')await window.recordSize(init.body?.size)
      return send(input,init)
    }
  })
  page.on('pageerror',e=>errors.push(e.message))
  // Intercept every request, including workers. Nothing leaves the browser.
  await page.context().route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==origin){errors.push(req.url());return route.abort()}
    if(req.method()!=='GET'){
      posts.push([req.method(),url.pathname,req.headers()['x-saaj-engine']])
      return route.fulfill({status:503})
    }
    if(url.pathname==='/'){
      const body=readFileSync(root+'index.html','utf8').replace('</head>','<meta name="saaj-engine" content="coreml-test"></head>')
      return route.fulfill({body,contentType:'text/html'})
    }
    return route.fulfill({path:root+url.pathname.slice(1)})
  })
  async function choose(name,buffer){
    await page.click('#add')
    await page.locator('#picker').setInputFiles({name,mimeType:'audio/wav',buffer})
    await page.waitForSelector('#nativeConsent')
  }
  async function checkLocal(){
    await page.waitForSelector('[data-act=favorite]')
    await page.waitForSelector('#phrase button')
    await page.waitForFunction(()=>!document.querySelector('#status')?.textContent)
    await page.click('[data-act=options]')
    assert.match(await page.innerText('#analysisEngine'),/Basic Pitch/)
    await page.click('dialog [data-act=close]')
  }
  await page.goto(origin)
  await page.waitForSelector('#phrase button')
  await choose('private.wav',shorter)
  assert.deepEqual(posts,[])
  await page.click('#stayLocal')
  await checkLocal()
  await page.reload()
  await checkLocal()
  await choose('approved.wav',clip)
  assert.deepEqual(posts,[])
  await page.click('#nativeConsent')
  await checkLocal()
  await page.reload()
  await checkLocal()
  await choose('private-again.wav',shorter)
  await page.keyboard.press('Escape')
  await checkLocal()
  assert.deepEqual(posts,[['POST','/_saaj/analyze','coreml-test']])
  assert.deepEqual(bodies,[44+clip.length-offset])
  assert.deepEqual(errors,[])
  console.log('Per-recording consent, decline, dismiss, offline fallback and reload passed')
}finally{await browser.close()}
