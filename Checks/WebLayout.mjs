// Run inside the disposable profile opened by WebPractice. Document width
// alone misses clipped fixed bars, individual controls and nested scrollers.
import assert from 'node:assert/strict'

export async function layoutChecks(page) {
  const room = async room => {
    await page.evaluate(name => { location.hash = name },room)
    await page.waitForSelector('main[data-room="'+room+'"]')
    await page.evaluate(() => document.fonts.ready)
  }
  const bounds = async (selector,label) => {
    const issues = await page.locator(selector).evaluateAll(nodes => {
      const issues = []
      for(const el of nodes) {
        const r = el.getBoundingClientRect()
        if(!r.width) continue
        if(r.left < -1 || r.right > innerWidth+1 || el.scrollWidth > el.clientWidth+1)
          issues.push(el.className || el.name || el.tagName)
      }
      return issues
    })
    assert.deepEqual(issues,[],label+' at '+page.viewportSize().width)
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  for(const [width,height] of [[320,568],[432,375],[568,320],[844,390],[1024,768]]) {
    await page.setViewportSize({width,height})
    await room('player')
    await bounds('.top-inner,.player-bar,.dock-wave,.dock-wave .elapsed,.mix-modes','transport')
    await page.locator('[data-act=full]').click()
    await bounds('.focus .melody,.note-controls,.vk-range','melody')
    assert(await page.locator('.focus .vk-instrument').evaluate(el =>
      el.scrollHeight <= el.clientHeight+1 &&
      el.getBoundingClientRect().bottom <= document.querySelector('#dock').getBoundingClientRect().top+1
    ),'practice keyboard cropped at '+width)
    await page.locator('[data-act=full]').click()
    await room('keys')
    await page.locator('[data-expand]').click()
    await bounds('.vk-full,.vk-tools,.vk-options','full-screen instrument')
    assert(await page.locator('.vk-full').evaluate(el => {
      const note=el.querySelector('[data-swar]').getBoundingClientRect()
      const keys=el.querySelector('.vk-instrument').getBoundingClientRect()
      return (!note.height || note.bottom <= keys.top) &&
        keys.bottom <= el.querySelector('.vk-options').getBoundingClientRect().top+1 &&
        el.scrollHeight <= el.clientHeight+1
    }),'full-screen instrument clipped at '+width)
    await page.locator('[data-expand]').click()
    await room('tabla')
    await bounds('.tb-transport,.tb-controls,.tb-tempo','tabla')
  }

  await page.setViewportSize({width:320,height:568})
  await room('tuner')
  await page.locator('[name=instrument]').selectOption('Guitar')
  await page.locator('[name=preset]').selectOption('Half step down')
  await page.evaluate(() => { document.documentElement.style.fontSize='150%' })
  await bounds('.vt-tools,.vt-tools label,.vt-actions','tuner at 150%')
  await page.evaluate(() => { document.documentElement.style.fontSize='' })

  await room('player')
  await page.locator('[data-act=taal]').first().click()
  const cycle = page.locator('#cycle')
  const widest = await cycle.evaluate(el => [...el.options].sort((a,b)=>b.label.length-a.label.length)[0].value)
  await cycle.selectOption(widest)
  await page.locator('dialog .primary').click()
  await bounds('.beat-options,.beat-options button','long cycle')
  await page.locator('[data-act=taal]').first().click()
  await page.locator('#auto').click()
  await page.emulateMedia({reducedMotion:'no-preference'})
}

// Change the name through the production rename action so the player,
// library and dialogs all receive the same field from the saved record.
export async function recordingChecks(page) {
  const name = 'KirtanDarbar_ShabadKirtan_LiveSamagam_London_OriginalRecording_2026-11-15_09-30-00_Day1-Pt2'
  await page.setViewportSize({width:320,height:568})
  await page.locator('[data-act=manage]').first().click()
  await page.locator('[data-act=rename]').click()
  await page.locator('dialog input').fill(name)
  await page.locator('dialog .primary').click()
  await page.locator('.track b').filter({hasText:name}).waitFor()
  await page.locator('[data-act=manage]').first().click()
  await page.setViewportSize({width:568,height:320})
  await page.locator('[data-act=delete]').click()
  await page.locator('#remove').waitFor()
  assert(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'delete message overflows dialog')
  await page.locator('[data-act=close]').click()
  await page.setViewportSize({width:1400,height:860})
}
