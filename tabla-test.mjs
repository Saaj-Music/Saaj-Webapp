// Run with node tabla-test.mjs. Pure scheduling tests, no sound device needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { taals, scoreFor, articulation, addTheka } from './tabla.js'
import { strokes, index, melodies } from './tabla-data.js'

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' != '+b)
assert.equal(taals.length,97)
assert.equal(new Set(taals.map(t => t.name)).size,taals.length)
assert.equal(taals.reduce((n,t) => n+t.patterns.length,0),164)
assert.deepEqual(articulation('Ti Ra Ki Ta'), ['ti','ra','ki','mutedta'])
assert.deepEqual(articulation('Ta Ge','Ti Ki'), ['mutedta','ge'])
assert.deepEqual(articulation('Ta','Ge'), ['ta'])

let schedules = 0
for (const t of taals) {
  const count = t.divisions.reduce((x,y) => x+y,0)
  assert.equal(count/t.unit,t.matras)
  for (const [variation,p] of t.patterns.entries()) {
    assert.equal(p.cells.length, count)
    for (const cell of p.cells) {
      for (const syllable of articulation(cell)) assert.ok(strokes[syllable],syllable)
    }
    for (const density of [1,2,3,4]) for (const melody of melodies.keys()) {
      for (const group of [null,...t.divisions.keys()]) {
        const {first,length,events} = scoreFor(t,variation,group,density,melody)
        assert.equal(length,group==null ? count : t.divisions[group])
        const drums = events.filter(e => e.cell)
        const keys = events.filter(e => !e.cell)
        assert.equal(drums.length,length*density)
        assert.ok(keys.length>0)
        for (const voice of [drums,keys]) {
          near(voice[0].at,0)
          for (const [i,e] of voice.entries()) {
            near(e.at+e.duration,voice[i+1]?.at ?? length)
            if (e.cell) {
              assert.equal(e.position, first+i%length)
              assert.equal(e.cell,p.cells[e.position])
            } else assert.ok(Number.isInteger(e.degree))
          }
        }
        schedules++
      }
    }
  }
}
const wav = readFileSync(new URL('./assets/tabla/strokes.wav',import.meta.url))
assert.equal(wav.toString('ascii',0,4),'RIFF')
assert.equal(wav.readUInt32LE(24),44100)
assert.equal(Object.keys(index).length,65)
let frame = 0
for (const [start,n] of Object.values(index)) {
  assert.equal(start,frame)
  assert.ok(n>440)
  assert.ok(wav.subarray(44+start*2,44+(start+n)*2).some(byte=>byte!==0))
  frame += n + 64
}
assert.equal(wav.length,44+2*frame)
console.log('97 taals, 164 variations, '+schedules+' full and division plans, 65 recorded takes passed')

const book = []
const personal = {name:'ਮੇਰਾ ਤਾਲ',variation:'One',unit:'2',notation:'Dha - | Ti.Ra.Ki.Ta Na',waves:'2'}
const t = addTheka(book, personal)
assert.equal(t.matras,2)
assert.deepEqual(t.waves,[1])
assert.deepEqual(t.bols,['Dha','-','Ti Ra Ki Ta','Na'])
assert.equal(addTheka(book,{...personal,variation:'Two'}),t)
assert.equal(book.length,1)
assert.equal(t.patterns.length,2)
for (const bad of [{}, {unit:0},{name:'<script>'},{variation:'<svg>'},{notation:'Foo'},
                   {notation:'Dha..Dha'}, {notation:'Na |'}, {waves:'3'},
                   {variation:'Three',notation:'Dha Dhin | Na Tin Na'}]) {
  assert.throws(()=>addTheka(book,{...personal,...bad}))
}
for (const taal of taals) {
  const base = {...taal,patterns:[...taal.patterns]}
  let first=0
  const notation = base.divisions.map(count=>{
    const line = base.bols.slice(first,first+count)
    first += count
    return line.map(c=>c.replaceAll(' ','.')).join(' ')
  }).join(' | ')
  const waves = base.waves.includes(-1) ? '?' : base.waves.map(w=>w+1).join(' ')
  addTheka([base], {name:base.name,variation:'My own',unit:base.unit,waves,notation})
  assert.equal(base.patterns.length,taal.patterns.length+1)
  assert.deepEqual(base.patterns.at(-1).cells.map(c=>c.toLowerCase()),base.bols.map(c=>c.toLowerCase()))
}
console.log('Personal thekas, validation and 97 variation templates passed')
