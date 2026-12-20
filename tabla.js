// Browser counterpart of TablaPerformance, TablaRepertoire and LehraRound.
// Source and recording credits are in assets/tabla/tabla_attribution.txt.
import { entries, index, lines, melodies, strokes } from './tabla-data.js'

export const taals = entries.map(t => ({
  ...t, bols: t.patterns[0].cells, matras: t.patterns[0].cells.length / t.unit,
}))
const pitchNames = ['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B']
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const rootMidi = n => 54 + ((Math.round(n) - 54) % 12 + 12) % 12
const bank = new WeakMap()
const players = new WeakMap()

export function prepareTabla(ctx) {
  if (!bank.has(ctx)) {
    const value = {}
    bank.set(ctx, value)
    value.promise = fetch(new URL('./assets/tabla/strokes.wav', import.meta.url))
      .then(response => {
        if (!response.ok) throw new Error('Tabla samples could not load. Try again.')
        return response.arrayBuffer()
      })
      .then(data => ctx.decodeAudioData(data))
      .then(buffer => {
        // Split after sample-rate conversion. Even when a stroke is pitched
        // up or damped, audio can never run on into the following take.
        const pcm = buffer.getChannelData(0)
        value.takes = {}
        for (const [name,[frame,size]] of Object.entries(index)) {
          const start = Math.round(frame * buffer.sampleRate / 44100)
          const count = Math.round(size * buffer.sampleRate / 44100)
          const take = ctx.createBuffer(1, count, buffer.sampleRate)
          take.copyToChannel(pcm.subarray(start, start + count), 0)
          value.takes[name] = take
        }
      })
      .catch(error => { bank.delete(ctx); throw error })
  }
  return bank.get(ctx).promise
}

const tones = {
  da: [779/3,754/3,754.5/3,754/3,754/3],
  dh: [287,286.5,287,287,287.5],
  tin: [787.5/3,787/3,787.5/3,797/3,787.5/3],
  na: [753/3,753/3,753/3,753.5/3,753.5/3],
  tu: [773/3,772.5/3,769.5/3,770/3,771.5/3],
  di: [285,285,285,285,284.5],
}
const sounds = {
  dha:'da', dhin:'dh', dhi:'dh', dhig:'dh', dhe:'dh', dhet:'dh',
  na:'na', ne:'na', nag:'na', ma:'na', ta:'na', mutedta:'ta', tak:'ta',
  tin:'tin', tu:'tu', tun:'tu', thun:'tu', din:'tu', di:'di', dhit:'di',
  ge:'ge', ga:'ge', gi:'ge', ghe:'ge', dhu:'ge', ka:'ka', ki:'ka',
  ke:'ka', kat:'ka', kra:'ka', tra:'tr', tr:'tr', ti:'ti', te:'ti',
  tit:'ti', ra:'ti', re:'ti',
}
const phrasing = {
  Teentaal: [[1.15,.84,.94,.77,1.04,.85,.94,.75,.92,.78,.85,.70,.98,.86,1.01,.82],
    [0,.019,.012,.005,0,.012,.009,0,0,.011,.008,0,0,.004,0,-.008]],
  Keharwa: [[1.15,.79,.99,.72,.93,.73,1.04,.80], [0,.016,.002,.012,0,.011,0,-.006]],
  Dadra: [[1.14,.78,.89,.96,.76,.87],[0,.013,.004,0,.010,-.005]],
  Rupak: [[.98,.80,.73,1.07,.78,1.02,.85],[]],
  Jhaptal: [[1.14,.78,1.04,.84,.78,.88,.73,1.03,.93,.81],[0,.015,0,.009,.004,0,.009,0,.006,-.006]],
}
phrasing.Bhajani = phrasing.Dhumali = phrasing.Keharwa

export function articulation(cell, previous = '') {
  const syllables = cell.toLowerCase().split(/[.\s]+/)
  return syllables.map((s, i) => s === 'ta' &&
    (i ? ['ka','ki','ke','ti'].includes(syllables[i-1]) : /(^|[.\s])ki$/i.test(previous)) ? 'mutedta' : s)
}

// Keep separate damping envelopes for each hand. Closed left-hand strokes
// shorten the previous bayan without cutting off the ringing dayan.
function kit(ctx) {
  const voices = new Set()
  const hands = [null, null]
  const counts = {}, last = {}
  let tap = -Infinity, answering = false
  const level = ctx.createGain()
  level.connect(ctx.destination)

  function hit(family, when, velocity, tonic, energy, round) {
    const strong = energy >= .92
    let slots = strong ? [4,2,3,1] : [1,0,2,3]
    if (family === 'ti') {
      answering = when - tap <= .26 && !answering
      tap = when
      slots = answering ? [2,4,1] : [3,0,1]
      if (answering) velocity *= .86
    } else if (family !== 'ka' && family !== 'ge') tap = -Infinity
    const key = family + strong
    let turn = counts[key] || 0
    if (last[family] === slots[turn % slots.length]) turn++
    const slot = last[family] = slots[turn % slots.length]
    counts[key] = turn + 1

    const both = family === 'da' || family === 'dh'
    const closed = ['ka','ti','ta','tr'].includes(family)
    for (let hand = 0; hand < 2; hand++) {
      if (!both && Boolean(hand) !== (family === 'ge' || family === 'ka')) continue
      const name = family + '_' + slot + (both && hand ? '_bass' : '')
      const buffer = bank.get(ctx)?.takes?.[name]
      if (!buffer) continue
      const start = Math.max(when, ctx.currentTime)
      const prior = hands[hand]
      if (prior && voices.has(prior)) {
        const cut = Math.max(prior.start, start + (closed ? .004 : .038))
        const stop = cut + (closed ? .014 : .049)
        prior.gain.gain.setValueAtTime(prior.volume, cut)
        prior.gain.gain.linearRampToValueAtTime(0, stop)
        prior.source.stop(stop)
      }
      const volume = velocity * (hand && both ? .82 : 1)
      const gain = ctx.createGain()
      gain.gain.value = volume
      gain.connect(level)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      const root = tones[family]?.[slot]
      if (!hand && root) source.playbackRate.value = tonic / root
      if (hand && !closed && (family === 'ge' || strong)) {
        const lift = (family === 'ge' ? .105 : .065) * [1,.55,1.15,.78][round % 4]
        source.playbackRate.setValueAtTime(1, start + .026)
        source.playbackRate.linearRampToValueAtTime(1 + lift, start + .12)
        source.playbackRate.linearRampToValueAtTime(1, start + .27)
      }
      source.connect(gain)
      const voice = hands[hand] = {source, gain, start, volume}
      voices.add(voice)
      source.onended = () => { voices.delete(voice); source.disconnect(); gain.disconnect() }
      source.start(start)
    }
  }

  function play(cell, when, volume, midi, duration, style = {}) {
    const {previous, taal, position = 0, boundary, wave, strict = true, round = 0} = style
    const [weights, delays] = Object.hasOwn(phrasing, taal) ? phrasing[taal] : [[],[]]
    const bols = articulation(cell, previous)
    const period = duration / bols.length
    const tonic = 440 * 2 ** ((rootMidi(midi) - 69) / 12)
    const base = weights[position] ?? (boundary ? (wave ? .91 : position ? 1.02 : 1.13) : taal ? .84 : 1)
    bols.forEach((word, i) => {
      if (!Object.hasOwn(sounds, word)) return
      const weak = i && !(i % 2 === 0 && bols.length >= 4)
      const energy = base * (i === 0 ? 1 : weak ? .74 : .89)
      const lean = i === 0 ? (delays[position] || 0) * duration : (weak ? .023 : -.009) * period
      const limit = Math.min(.012, period * .075)
      const drift = strict || (i === 0 && boundary) ? 0 :
        clamp(lean * [1,.63,1.16,.82][round%4], -limit, limit)
      const weight = [1,.965,1.028,.985][(round + position + i)%4]
      hit(sounds[word], when + period*i + drift, volume * energy * weight * 1.25, tonic, energy, round)
    })
  }
  function stop() {
    const t = ctx.currentTime
    for (const {source,gain} of voices) {
      gain.gain.cancelScheduledValues(t)
      gain.gain.setTargetAtTime(0,t,.003)
      source.stop(t + .018)
    }
    voices.clear()
    hands.fill(null)
    tap = -Infinity
  }
  return {play,stop,setGain: n => level.gain.setTargetAtTime(n, ctx.currentTime, .008),
    dispose() { stop(); setTimeout(() => level.disconnect(), 45) }}
}

export function bol(ctx, name, whenSec = ctx.currentTime, volume = .8, tonicMidi = 60, durationSec = .5) {
  if (!players.has(ctx)) players.set(ctx, kit(ctx))
  const player = players.get(ctx)
  const play = () => player.play(name, whenSec, clamp(volume,0,1), tonicMidi, durationSec)
  if (bank.get(ctx)?.takes) play()
  else return prepareTabla(ctx).then(() => {
    if (players.get(ctx) === player && ctx.currentTime < whenSec + durationSec) play()
  })
}
export function stopTabla(ctx) {
  players.get(ctx)?.dispose()
  players.delete(ctx)
}

// Lehra moves on the original cycle clock even during dugun, tigun and chaugun.
function widths(size, group, melody) {
  const answer = (group + melody) % 2 === 0
  if (melody) switch (size) {
    case 2: return answer ? [2,1,1] : [3,1]
    case 3: return answer ? [2,1,1,2] : [3,1,2]
    case 4: return answer ? [2,2,3,1] : [3,1,2,1,1]
    case 5: return answer ? [2,1,1,2,3,1] : [3,1,2,2,2]
  }
  return Array(size).fill(2)
}

export function scoreFor(taal, variation, focus, density, melody) {
  const cells = taal.patterns[variation].cells
  const first = focus == null ? 0 : taal.divisions.slice(0,focus).reduce((a,b) => a+b,0)
  const length = focus == null ? cells.length : taal.divisions[focus]
  const events = []
  const line = lines[melody]
  let start = 0, phrase = 0
  taal.divisions.forEach((size, group) => {
    const pieces = []
    if (taal.unit > 1) {
      for (let k = 0; k < size; k++) {
        if (!k || (k + start) % taal.unit === 0) pieces.push(2)
        else pieces[pieces.length-1] += 2
      }
    } else pieces.push(...widths(size, group, melody))
    let cursor = start
    pieces.forEach((width,k) => {
      const closing = group === taal.divisions.length - 1
      const degree = !cursor ? 0 : closing && k >= pieces.length - 2 ?
        line[16 - pieces.length + k] : line[phrase%16]
      if (focus == null || group === focus) {
        events.push({at:cursor-first,duration:width/2,degree,level:cursor === 0 ? .61 : k === 0 ? .55 : width === 1 ? .41 : .48})
      }
      cursor += width / 2
      phrase++
    })
    if (focus == null || group === focus) {
      for (let d = 0; d < density; d++) for (let k = 0; k < size; k++) {
        const i = start+k
        events.push({at:(d*length+i-first)/density, duration:1/density, cell:cells[i],
          position:i, previous:cells[i-1], boundary:!k, wave:taal.waves.includes(group),
          taal:taal.name, pass:d})
      }
    }
    start += size
  })
  events.sort((a,b) => a.at-b.at)
  return {events,first,length}
}

const icons = {
  play: '<path fill="currentColor" stroke="none" d="M6 4.5q0-2 2-1l13 7.6q1.6.9 0 1.8L8 20.5q-2 1-2-1Z"/>',
  pause:'<path stroke-width="4" d="M8 5v14M16 5v14"/>',
  back:'<path d="M3 10a9 9 0 1 1 1 7 M3 4v6h6"/>',
  more:'<path d="m6 9 6 6 6-6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  loop:'<path d="M3 11V9q0-3 3-3h14l-3-3m3 3-3 3M21 13v2q0 3-3 3H4l3 3m-3-3 3-3"/>',
  minus:'<path d="M5 12h14"/>',
  plus:'<path d="M5 12h14M12 5v14"/>',
  mark:'<path d="M5 5Q5 3 7 3H17Q19 3 19 5V21L12 16L5 21Z"/>',
  check:'<path d="m5 12 5 5 9-10"/>',
  search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',
}
function glyph(kind) {
  return '<svg viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[kind]+'</svg>'
}
const normalize = s => s.toLowerCase().replace(/\s/g, '')
const matra = (i, unit) => Math.floor(i / unit) + 1 + (i % unit ? ({2:'½',3:'⅓⅔',4:'¼½¾'})[unit][i%unit-1] : '')
const options = (items, chosen) => items.map((label,i) => '<option value="'+i+'" '+(chosen===i?'selected':'')+'>'+label+'</option>').join('')
const pretty = name => name === '-' ? '–' : name === 'mutedta' ? 'Ta' : name[0].toUpperCase() + name.slice(1)
const settingsKey = 'vismaad.tabla.1'


// A personal repertoire belongs to the practice room. Keep its patterns out of
// the detector's reference set. Validate saved data again on every read.
function practiceBook() {
  return taals.map(t => ({...t, patterns:[...t.patterns]}))
}
export function addTheka(book, entry) {
  const name = entry.name.trim(), variation = entry.variation.trim()
  for (const label of [name,variation]) {
    if (!/^[\p{L}\p{M}\p{N} .·'’(),+–-]{1,54}$/u.test(label)) {
      throw Error('Give the taal and variation short names using letters or numbers.')
    }
  }
  const unit = Number(entry.unit)
  if (![1,2,3,4].includes(unit)) throw Error('Choose the number of cells per beat.')
  const groups = entry.notation.split('|').map(g => g.trim().split(/\s+/))
  const divisions = groups.map(group => group.length)
  const beats = groups.flat()
  if (beats.length>64 || beats.length/unit>32) throw Error('Keep the cycle within 64 cells and 32 beats.')
  if (beats.includes('')) throw Error('Add bols for every division.')
  const bols = beats.map(cell => {
    const parts = cell.toLowerCase().split('.')
    if (parts.length > 12) throw Error('Use up to 12 strokes per cell.')
    return parts.map(word => {
      if (word !== '-' && !Object.hasOwn(sounds,word)) throw Error('Check the bol “'+word+'”. Use dots between strokes and a dash for a rest.')
      if (word === 'tr') return 'Tra'
      return word === '-' || word === 'mutedta' ? word : pretty(word)
    }).join(' ')
  })
  const khali = entry.waves.trim()
  const waves = !khali ? [] : khali==='?' ? [-1] : khali.split(/[,\s]+/).map(n => {
    const g = Number(n)
    if (!Number.isInteger(g) || g<1 || g>groups.length) throw Error('Count khali by division, starting at 1.')
    return g-1
  })
  const existing = book.find(t => t.name.toLowerCase() === name.toLowerCase())
  const t = existing || {name,divisions,waves,unit,bols,aliases:'',matras:bols.length/unit,patterns:[]}
  if (t.unit !== unit || String(divisions)!==String(t.divisions) || String(waves)!==String(t.waves)) {
    throw Error('Keep the original divisions and khali, or choose a new taal name.')
  }
  if (t.patterns.some(p => p.name.toLowerCase()===variation.toLowerCase())) throw Error('Choose a new variation name.')
  t.patterns.push({name:variation,cells:bols,personal:true})
  if (!existing) book.push(t)
  return t
}
function notation(t) {
  let start = 0
  return t.divisions.map(n => {
    const cells = t.bols.slice(start,start+n)
    start += n
    return cells.map(c => c.replaceAll(' ','.')).join(' ')
  }).join(' | ')
}
const bookKey = 'vismaad.tabla.book.1'
export function mountTabla(el, api) {
  const s = {name: 'Teentaal', variation:0, bpm:80, sa:1, density:1, melody:0,
    alternate:false, strict:false, cue:false, tabla:true, lehra:true, drumLevel:.86, reedLevel:.48}
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey))
    if (stored) for (const k of Object.keys(s)) {
      if (typeof stored[k] === typeof s[k]) s[k] = stored[k]
    }
  } catch {}
  let book = practiceBook(), personal = [], bookmarked = new Set()
  try {
    const saved = JSON.parse(localStorage.getItem(bookKey))
    if (Array.isArray(saved)) for (const entry of saved) {
      try {addTheka(book,entry);personal.push(entry)} catch {}
    }
    bookmarked = new Set(JSON.parse(localStorage.getItem(settingsKey+'.marks')) || [])
  } catch {}
  const request = api.initialTaal
  let t = book.find(t => t.name === (request?.name || s.name)) || book[0]
  if (request?.name) {
    s.variation = t.patterns.findIndex(p => p.name === request.variation)
    if (Number.isFinite(request.bpm)) s.bpm = request.bpm
    if (Number.isFinite(request.tonic)) s.sa = (request.tonic%12 + 12)%12
  }
  s.name = t.name
  if (!t.patterns[s.variation]) s.variation = 0
  if (!lines[s.melody]) s.melody = 0
  if (!pitchNames[s.sa]) s.sa = 0
  s.bpm = Math.round(clamp(s.bpm,30,240))
  s.density = Math.round(clamp(s.density,1,4))
  for (const k of ['drumLevel','reedLevel']) s[k] = clamp(s[k],0,1)

  let focus = null, ctx, drums, demo, cue, plan
  let playing = false, waiting = false, closed = false
  let round = 0, offset = 0, position = 0, cursor = 0, generation = 0
  let clock = 0, timer, animation, active = -1, preview = 0, taps = []
  const reeds = new Map()
  const host = document.createElement('div')
  host.className = 'vm-tabla'
  el.replaceChildren(host)
  const $ = (selector) => host.querySelector(selector)
  const ref = key => $('[data-t="'+key+'"]')
  function save() {
    try { localStorage.setItem(settingsKey, JSON.stringify(s)) } catch {}
  }

  function toggle(key,title) {
    return '<label class="tb-switch"><span>'+title+'</span><input type="checkbox" role="switch" data-t="'+key+'" '+(s[key]?'checked':'')+'><i></i></label>'
  }
  function mixer(key,level,title) {
    return '<div class="tb-mix">'+toggle(key,title)+'<input aria-label="'+title+' volume" data-t="'+level+'" type="range" min="0" max="1" step=".01" value="'+s[level]+'"></div>'
  }
  function button(key,title,icon) {
    return '<button class="tb-'+key+'" data-t="'+key+'" type="button" aria-label="'+title+'" title="'+title+'">'+glyph(icon)+'</button>'
  }

  host.innerHTML = `
    <div class="tb-board">
      <div class="tb-top">
        <div class="tb-cycle">
          <div class="tb-name">
          <button data-t="book" type="button" aria-haspopup="dialog" title="Choose a taal"><span></span>${glyph('more')}</button>
          ${button('mark','Bookmark taal','mark')}
          </div>
          <p data-t="grouping"></p>
        </div>
        <label class="tb-variation"><span>Variation</span><select data-t="variation"></select></label>
      </div>
      <div class="tb-track"><div data-t="progress"></div></div>
      <div data-t="score"></div>
      <div class="tb-legend">
        <div data-t="status"></div>
        <button type="button" data-t="loop" hidden>${glyph('loop')}Full cycle</button>
      </div>
      <div class="tb-tip" data-t="lesson" aria-live="polite"></div>
    </div>
    <div class="tb-controls">
      <div class="tb-transport">
        ${button('play','Play tabla exercise','play')}
        <div class="tb-time">
          ${button('minus','Slower','minus')}
          <label><input data-t="bpm" type="number" inputmode="numeric" min="30" max="240" step="1" value="${s.bpm}"><span>BPM</span></label>
          ${button('plus','Faster','plus')}
        </div>
        ${button('reset','Return to first beat','back')}
      </div>
      <div class="tb-tempo">
        <input aria-label="Tempo" type="range" data-t="tempo" min="30" max="240" value="${s.bpm}">
        <button type="button" data-t="tap">Tap tempo</button>
      </div>
      <div class="tb-mixer">
        ${mixer('tabla','drumLevel','Tabla')}
        ${mixer('lehra','reedLevel','Lehra')}
      </div>
      <div class="tb-settings">
        <label>Sa<select data-t="sa">${options(pitchNames,s.sa)}</select></label>
        <label>Density<select data-t="density">${options(['1× · Ekgun','2× · Dugun','3× · Tigun','4× · Chaugun'],s.density-1)}</select></label>
      </div>
      <details class="tb-more">
        <summary>Practice options${glyph('more')}</summary>
        <label>Lehra<select data-t="melody">${options(melodies,s.melody)}</select></label>
        ${toggle('alternate','Take turns')}
        ${toggle('strict','Strict timing')}
        ${toggle('cue','Cue on sam')}
        <div class="tb-drill"><button type="button" data-t="sam">Tap sam</button><output data-t="timing"></output></div>
        <p>Take turns gives you one round to listen and one to play. Keep the lehra on to follow the count.</p>
        <p>Clap on tali and wave on khali. Tap on the first beat of a full cycle to check your timing. Wireless audio can add delay.</p>
        <button type="button" data-t="remove" hidden>Delete this variation</button>
      </details>
    </div>
    <dialog class="tb-book" data-t="chooser" aria-label="Choose a taal">
      <div class="tb-dialoghead"><strong>Choose a taal</strong>${button('close','Close','close')}</div>
      <label class="tb-search">${glyph('search')}<input type="search" data-t="search" placeholder="Search by taal, variation or beats" aria-label="Search taals" autocomplete="off"></label>
      <div class="tb-filters"><button type="button" data-t="filter" aria-pressed="false">${glyph('mark')}Bookmarks</button>
        <button type="button" data-t="create">${glyph('plus')}Add theka</button></div>
      <div data-t="results"></div>
    </dialog>
    <dialog class="tb-book tb-editor" data-t="editor" aria-label="New practice pattern">
      <div class="tb-dialoghead"><strong>Your theka</strong>${button('back','Back to taals','close')}</div>
      <form>
        <label>Start with<select data-t="base"></select></label>
        <label>Taal name<input name="name" maxlength="54" required></label>
        <label>Variation<input name="variation" maxlength="54" placeholder="Theka" required></label>
        <label>Bols<textarea name="notation" rows="4" required maxlength="4096" placeholder="Dha Dhin Na | Dha Tin Na" autocorrect="off" spellcheck="false"></textarea></label>
        <p>Leave a space between cells. Use | between divisions, Ti.Ra.Ki.Ta for subdivisions and a dash for a rest.</p>
        <div class="tb-settings">
          <label>Khali groups<input name="waves" placeholder="2 4" maxlength="200"></label>
          <label>Cells per beat<select name="unit"><option>1</option><option>2</option><option>3</option><option>4</option></select></label>
        </div>
        <p>Count divisions from 1. Use ? if you are unsure which to wave on. Your pattern is saved in this browser.</p>
        <p role="alert"></p>
        <button type="submit">Save and practise</button>
      </form>
    </dialog>`

  function status() {
    const info = focus == null ? 'Cycle ' + (round+1) : 'Looping group ' + (focus+1)
    const turn = s.alternate ? (round%2 ? ' · Your turn' : ' · Listen') : ''
    const note = !s.tabla && !s.lehra ? ' · Both muted' : ''
    ref('status').textContent = waiting ? 'Loading instruments…' :
      (playing || focus != null || offset ? info + turn : 'Tap a bol to learn it or a division to loop.') + note
    ref('loop').hidden = focus == null
    ref('sam').disabled = !playing || focus != null
    if (!playing || focus != null) ref('timing').textContent = focus != null ? 'Use full cycle' : 'Press play to begin'
    const play = ref('play')
    const label = waiting ? 'Cancel loading' : playing ? 'Pause exercise' : 'Play exercise'
    play.setAttribute('aria-label',label)
    play.title = label
    play.innerHTML = glyph(playing || waiting ? 'pause' : 'play')
    play.classList.toggle('loading',waiting)
  }

  const groups = () => t.divisions.map((size, group) => {
    const wave = t.waves.includes(group)
    const name = group === 0 ? (wave ? 'Sam · wave' : 'Sam') :
      t.waves.includes(-1) ? 'Group '+(group+1) : wave ? 'Khali' : 'Tali'
    return {group,size,name,wave}
  })
  function render() {
    ref('remove').hidden = !t.patterns[s.variation].personal
    bookmarkStatus()
    ref('book').firstElementChild.textContent = t.name
    ref('grouping').textContent = t.matras + ' beats  ·  ' + t.divisions.map(n => n/t.unit).join(' + ')
    ref('variation').innerHTML = options(t.patterns.map(p => p.name),s.variation)
    ref('variation').disabled = t.patterns.length === 1
    const cells = t.patterns[s.variation].cells
    let i = 0
    ref('score').innerHTML = groups().map(({group,size,name,wave}) => {
      const loop = group === focus
      const parts = cells.slice(i,i+size).map(cell => {
        const n = i++, number = matra(n,t.unit)
        return `<button type="button" class="tb-cell" data-index="${n}" aria-label="Beat ${number}, ${cell}">
            <b>${cell.replaceAll('-','–')}</b><small>${number}</small></button>`
      }).join('')
      return `<div class="tb-group ${wave?'tb-wave':''} ${loop?'tb-looped':''}">
        <button type="button" class="tb-marker" data-group="${group}" aria-label="Loop division ${group+1}, ${name}" aria-pressed="${loop}">
          ${loop?glyph('loop'):''}${name}
        </button><div class="tb-cells" style="--count:${size}">${parts}</div></div>`
    }).join('')
    active = -1
    ref('lesson').replaceChildren()
    status()
  }

  function bookmarkStatus() {
    const active = bookmarked.has(t.name)
    ref('mark').setAttribute('aria-pressed',active)
    ref('mark').title = active ? 'Remove bookmark' : 'Bookmark taal'
  }
  function results() {
    const query = normalize(ref('search').value)
    const matches = []
    for (const [i,taal] of book.entries()) {
      if (ref('filter').getAttribute('aria-pressed')==='true' && !bookmarked.has(taal.name)) continue
      const all = !query || Number(query) === taal.matras || normalize(taal.name + ' ' + taal.aliases).includes(query) ||
        taal.divisions.map(n => n/taal.unit).join('+') === query
      const variants = all ? [] : taal.patterns.map((p,j) => normalize(p.name).includes(query) ? j : -1).filter(j => j >= 0)
      if (!all && !variants.length) continue
      for (const j of all ? [0] : variants) {
        const detail = all ? (taal.patterns.length===1 ? 'Theka' : taal.patterns.length+' variations') : taal.patterns[j].name
        matches.push(`<button type="button" data-item="${i}" data-variation="${j}">
          <span>${taal.name}<small>${detail}</small></span>
          <span>${taal===t?glyph('check'):''}${taal.matras} beats</span></button>`)
      }
    }
    ref('results').innerHTML = matches.join('') || '<p>No matching taals</p>'
    ref('results').scrollTop = 0
  }

  function setActive(n) {
    if (active === n) return
    $('.tb-current')?.classList.remove('tb-current')
    active = n
    $('[data-index="'+n+'"]')?.classList.add('tb-current')
  }
  function practice(n) {
    stop()
    const cells = t.patterns[s.variation].cells
    const syllables = articulation(cells[n], cells[n-1])
    setActive(n)
    ref('lesson').innerHTML = `<b>${cells[n].replaceAll('-','–')}</b>` +
      [...new Set(syllables)].map(b => {
        const [hand, action] = strokes[b]
        return `<div><strong>${pretty(b)} · ${hand}</strong><p>${action}</p></div>`
      }).join('')
    const token = ++preview
    api.pause()
    load().then(() => {
      if (token !== preview || closed) return
      demo.stop()
      demo.play(cells[n],ctx.currentTime+.012,.8,s.sa,Math.max(.5,syllables.length*.16),{previous:cells[n-1]})
    }).catch(failure)
  }

  function load() {
    if (!ctx) {
      ctx = api.context()
      drums = kit(ctx)
      demo = kit(ctx)
      cue = kit(ctx)
    }
    return Promise.all([ctx.resume(),prepareTabla(ctx)])
  }
  function failure() { if (!closed) api.toast('Unable to load the tabla. Check your connection and try again.') }
  function silence() {
    clearInterval(timer)
    cancelAnimationFrame(animation)
    drums?.stop()
    demo?.stop()
    cue?.stop()
    for (const release of reeds.keys()) release()
    reeds.clear()
  }
  function stop(reset = true) {
    if (playing && !reset) offset = (ctx.currentTime - clock) / position
    if (reset) {
      offset = round = 0
      setActive(-1)
      ref('progress').style.transform = 'scaleX(0)'
    }
    waiting = playing = false
    generation++
    preview++
    silence()
    status()
  }

  function frame() {
    if (!playing) return
    const now = ctx.currentTime
    const elapsed = Math.max(0,(now-clock)/position)
    const phase = elapsed % plan.length
    const cycle = Math.floor(elapsed / plan.length)
    if (cycle !== round) { round = cycle; status() }
    const cell = plan.first + Math.floor((phase*s.density) % plan.length)
    setActive(cell)
    ref('progress').style.transform = 'scaleX('+(phase/plan.length)+')'
    animation = requestAnimationFrame(frame)
  }

  function schedule() {
    if (!playing) return
    const now = ctx.currentTime
    const events = plan.events
    for (const [release,end] of reeds) if (end < now) reeds.delete(release)
    // Never replay skipped beats when a background browser throttles the timer.
    const current = Math.floor(Math.max(0,(now-clock)/position)/plan.length)
    cursor = Math.max(cursor, current*events.length)
    while (true) {
      const lap = Math.floor(cursor/events.length)
      const event = events[cursor%events.length]
      const when = clock+(lap*plan.length+event.at)*position
      if (when > now+.16) break
      cursor++
      if (when < now-.03) continue
      const duration = event.duration*position
      if (event.cell) {
        if (s.cue && !event.position && !event.pass) cue.play('Ka',when,.47,s.sa,.09)
        if (!s.alternate || lap%2===0) {
          drums.play(event.cell, when, 1, s.sa, duration, {...event,strict:s.strict,round:lap*s.density+event.pass})
        }
      } else if (s.lehra && s.reedLevel > 0) {
        const release = api.sound(rootMidi(s.sa)+event.degree, duration, s.reedLevel*event.level, when, 'Harmonium')
        if (typeof release === 'function') reeds.set(release,when+duration+.15)
      }
    }
  }

  function startClock() {
    silence()
    plan = scoreFor(t,s.variation,focus,s.density,s.melody)
    position = 60/(s.bpm*t.unit)
    offset = Math.max(0,offset)
    clock = ctx.currentTime+.045-offset*position
    cursor = Math.floor(offset/plan.length)*plan.events.length
    while (Math.floor(cursor/plan.events.length) === Math.floor(offset/plan.length) &&
      plan.events[cursor%plan.events.length].at < offset%plan.length-.001) cursor++
    drums.setGain(s.tabla ? s.drumLevel : 0)
    ref('timing').textContent = 'Waiting for your tap'
    playing = true
    waiting = false
    status()
    schedule()
    timer = setInterval(schedule,32)
    frame()
  }
  function start() {
    api.pause()
    const token = ++generation
    preview++
    waiting = true
    status()
    load().then(() => {
      if (!closed && generation === token) startClock()
    }).catch(() => {
      if (generation === token) { stop(); failure() }
    })
  }
  function tempo(n) {
    if (!Number.isFinite(n)) return
    const value = clamp(Math.round(n),30,240)
    if (playing && value!==s.bpm) {
      // Anchor the new tempo at the current phase. At slow tempos the
      // next event can be several seconds away.
      const pivot = Math.max(0,(ctx.currentTime-clock)/position)
      const next = 60/(value*t.unit)
      clock += pivot*(position-next)
      position = next
    }
    s.bpm = value
    ref('tempo').value = ref('bpm').value = value
    save()
  }

  function reconfigure(reset = false) {
    if (playing) {
      offset = reset ? 0 : Math.max(0,(ctx.currentTime-clock)/position)
      startClock()
    } else if (reset) stop()
    save()
  }
  function switchTaal(i,variation) {
    t=book[i]
    s.name=t.name
    s.variation=variation
    focus=null
    render()
    reconfigure(true)
    ref('chooser').close()
  }

  function edit() {
    ref('chooser').close()
    ref('base').innerHTML = options(['New taal',...book.map(t => t.name)],0)
    populate()
    ref('editor').showModal()
  }
  function populate() {
    const base = book[Number(ref('base').value)-1]
    const fields = $('form').elements
    fields.name.value = base?.name || ''
    fields.variation.value = base ? '' : 'Theka'
    fields.notation.value = base ? notation(base) : ''
    fields.waves.value = base ? (base.waves.includes(-1) ? '?' : base.waves.map(w => w+1).join(' ')) : '?'
    fields.unit.value = base?.unit || 1
    for (const input of [fields.waves,fields.name,fields.unit]) input.disabled=!!base
    $('[role=alert]').textContent = ''
  }
  function useBook(entries) {
    const catalogue = practiceBook()
    for (const entry of entries) addTheka(catalogue,entry)
    try {localStorage.setItem(bookKey,JSON.stringify(entries))}
    catch {throw Error('No space in browser storage. Free up some space and try again.')}
    book = catalogue
    personal = entries
  }
  $('form').onsubmit = e => {
    e.preventDefault()
    const entry = {}
    for (const k of ['name','variation','notation','waves','unit']) entry[k] = e.target.elements[k].value.trim()
    try {
      useBook([...personal,entry])
      const i = book.findIndex(x => x.name.toLowerCase()===entry.name.toLowerCase())
      ref('editor').close()
      switchTaal(i,book[i].patterns.length-1)
    } catch (error) { $('[role=alert]').textContent = error.message }
  }
  function remove() {
    const label = t.patterns[s.variation].name
    if (!confirm('Delete “'+label+'” from '+t.name+' in this browser?')) return
    try {
      useBook(personal.filter(e => !(e.name.toLowerCase()===t.name.toLowerCase() && e.variation===label)))
      switchTaal(Math.max(0,book.findIndex(x => x.name===t.name)),0)
    } catch (error) {api.toast(error.message)}
  }

  function tapSam(time) {
    if (!playing || focus != null) return
    const stamp = ctx.getOutputTimestamp?.()
    // Map pointer-down to the audio sample reaching the output device.
    // Wireless output timestamps depend on the browser's latency estimate.
    const now = stamp?.performanceTime ? stamp.contextTime + (time-stamp.performanceTime)/1000 :
      ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0) + (time-performance.now())/1000
    const length = position * plan.length
    const drift = now-clock - length*Math.round((now-clock)/length)
    const ms = Math.round(Math.abs(drift)*1000)
    ref('timing').textContent = ms<=75 ? 'On sam · '+ms+' ms' : ms+' ms '+(drift>0?'late':'early')
  }
  ref('sam').onpointerdown = e => { if (e.isPrimary) tapSam(e.timeStamp) }
  ref('sam').onclick = e => { if (!e.detail) tapSam(e.timeStamp) }

  function onClick(e) {
    const b=e.target.closest('button')
    if (!b) return
    if (b.hasAttribute('data-item')) return switchTaal(+b.dataset.item,+b.dataset.variation)
    if (b.hasAttribute('data-index')) return practice(+b.dataset.index)
    if (b.hasAttribute('data-group') || b===ref('loop')) {
      const group = Number(b.dataset.group)
      focus = group === focus || !Number.isInteger(group) ? null : group
      render()
      reconfigure(true)
      return
    }
    switch (b.dataset.t) {
      case 'book':
        ref('search').value = ''
        results()
        ref('chooser').showModal()
        ref('search').focus()
        break
      case 'mark':
        if (bookmarked.has(t.name)) bookmarked.delete(t.name)
        else bookmarked.add(t.name)
        try { localStorage.setItem(settingsKey+'.marks',JSON.stringify([...bookmarked])) } catch {}
        bookmarkStatus()
        break
      case 'filter': b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true'); results(); break
      case 'create': edit(); break
      case 'remove': remove(); break
      case 'back': ref('editor').close(); ref('chooser').showModal();break
      case 'close': ref('chooser').close(); break
      case 'play': if (waiting || playing) stop(false); else start(); break
      case 'reset': reconfigure(true); break
      case 'minus': tempo(s.bpm-1); break
      case 'plus': tempo(s.bpm+1); break
      case 'tap': {
        const now=performance.now()
        if (now - taps.at(-1) > 2300) taps = []
        taps = [...taps.slice(-6),now]
        if (taps.length>1) tempo(60000*(taps.length-1)/(now-taps[0]))
        b.animate?.([{opacity:.3},{opacity:1}],{duration:180})
        break
      }
    }
  }
  function onInput(e) {
    const key=e.target.dataset.t
    if (key==='search') return results()
    if (key==='tempo') return tempo(+e.target.value)
    if (key==='drumLevel' || key==='reedLevel') {
      const n = +e.target.value
      const layer = key==='drumLevel'?'tabla':'lehra'
      s[key]=n
      s[layer]=n>0
      ref(layer).checked=s[layer]
      mix()
    }
  }
  function mix() {
    drums?.setGain(s.tabla?s.drumLevel:0)
    if (!s.lehra || !s.reedLevel) {
      for (const release of reeds.keys()) release()
      reeds.clear()
    }
    status()
    save()
  }
  function onChange(e) {
    const {value,checked,dataset:{t:key}}=e.target
    if (key==='base') return populate()
    if (key==='bpm') return tempo(value ? +value : s.bpm)
    if (key==='variation') {
      s.variation=+value
      render()
      reconfigure(true)
    } else if (key==='tabla' || key==='lehra') {
      s[key]=checked
      const level = key==='tabla'?'drumLevel':'reedLevel'
      if (checked && !s[level]) ref(level).value=s[level]=key==='tabla'?.86:.48
      mix()
    } else if (['strict','alternate','cue','sa','density','melody'].includes(key)) {
      s[key] = e.target.type==='checkbox' ? checked : +value + Number(key==='density')
      reconfigure(key==='alternate')
    }
  }
  host.addEventListener('input',onInput)
  host.addEventListener('change',onChange)
  host.addEventListener('click',onClick)
  render()
  function cleanup() {
    closed = true
    stop()
    ;[drums,demo,cue].forEach(k => k?.dispose())
    host.remove()
  }
  cleanup.pause = () => stop(false)
  return cleanup
}
