// Search: a bitmap number, a 0NS name or an inscription id, and what each one does.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readQuery, kindOf, bitmapOf, createSearch } from '../src/search.js'

const GLB = 'a'.repeat(64) + 'i0'
const PAGE = 'b'.repeat(64) + 'i0'
const BLOCK = 'c'.repeat(64) + 'i0'
const GONE = 'd'.repeat(64) + 'i0'

test('a query is read as a bitmap, an inscription or a name', () => {
  assert.deepEqual(readQuery(' 840000 '), { kind: 'bitmap', number: 840000 })
  assert.deepEqual(readQuery('840000.BITMAP'), { kind: 'bitmap', number: 840000 })
  assert.deepEqual(readQuery(GLB.toUpperCase().replace('I0', 'i0')), { kind: 'inscription', id: GLB })
  assert.deepEqual(readQuery('Alice.0ns'), { kind: 'name', name: 'alice' })
  assert.deepEqual(readQuery('alice'), { kind: 'name', name: 'alice' })
  assert.deepEqual(readQuery('123.0ns'), { kind: 'name', name: '123' }) // a name made of digits is still a name
  assert.equal(readQuery('').kind, 'nothing')
  assert.equal(readQuery('<script>').kind, 'nothing')
  assert.equal(readQuery('a'.repeat(64)).kind, 'nothing') // hex with no i0 is no inscription, and too long for a name
  assert.equal(kindOf('model/gltf-binary'), 'model')
  assert.equal(kindOf('IMAGE/PNG'), 'image')
  assert.equal(kindOf('video/mp4;codecs=avc1'), 'video')
  assert.equal(kindOf('audio/mpeg'), 'audio')
  assert.equal(kindOf('text/html'), null)
  assert.equal(bitmapOf('840000.bitmap\n'), 840000)
  assert.equal(bitmapOf('hello.bitmap'), null)
})

function desk() {
  const went = []
  const placed = []
  const chain = {
    [GLB]: { content_type: 'model/gltf-binary', content_length: 5000 },
    [PAGE]: { content_type: 'text/html;charset=utf-8', content_length: 900 },
    [BLOCK]: { content_type: 'text/plain;charset=utf-8', content_length: 13, text: '700000.bitmap' },
  }
  const names = { alice: { ownerAddress: 'bc1pqqqqqqqqqqqqqqqqzzzz', targetId: GLB }, empty: { ownerAddress: 'bc1pqqqqqqqqqqqqqqqqzzzz', targetId: null } }
  const search = createSearch({
    bitmap: 840000,
    info: async (id) => chain[id] ?? Promise.reject(new Error('404')),
    read: async (id) => chain[id].text,
    resolve: async (name) => (name === 'down' ? Promise.reject(new Error('relay')) : (names[name] ?? null)),
    travel: (n) => went.push(n),
    place: (item) => (placed.push(item), 'now on parcel 12, where you stand'),
  })
  return { search, went, placed }
}

test('a bitmap number takes you there, unless you are there', async () => {
  const { search, went } = desk()
  assert.match((await search.find('840000')).message, /already/)
  assert.deepEqual(went, [])
  assert.match((await search.find('700000.bitmap')).message, /going to 700000\.bitmap/)
  assert.deepEqual(went, [700000])
})

test('an inscription that can stand on a parcel is put there; a bitmap inscription takes you to its block', async () => {
  const { search, went, placed } = desk()
  const found = await search.find(GLB)
  assert.equal(found.ok, true)
  assert.match(found.message, /^inscription aaaaaaaa…aai0 is a model \(model\/gltf-binary\): now on parcel 12/)
  assert.deepEqual(placed, [{ id: GLB, name: 'inscription aaaaaaaa…aai0', bytes: 5000, kind: 'model' }])
  await search.find(BLOCK)
  assert.deepEqual(went, [700000])
})

test('a page or a script is named and offered as a link, never loaded; what cannot be read says so', async () => {
  const { search, placed } = desk()
  const page = await search.find(PAGE)
  assert.equal(page.ok, false)
  assert.match(page.message, /is text\/html: not something that can stand on a parcel/)
  assert.equal(page.open, '/content/' + PAGE)
  assert.match((await search.find(GONE)).message, /could not be read from chain/)
  assert.deepEqual(placed, [])
  assert.match((await search.find('???')).message, /type a bitmap number/)
})

test('a 0NS name brings what it points at; unregistered and unreachable are told apart', async () => {
  const { search, placed } = desk()
  const found = await search.find('alice.0ns')
  assert.match(found.message, /^alice\.0ns is a model .* held by bc1pqqqq…zzzz$/)
  assert.equal(placed[0].name, 'alice.0ns')
  assert.match((await search.find('empty')).message, /registered, held by .* points at nothing yet/)
  assert.match((await search.find('nobody.0ns')).message, /is not registered/)
  assert.match((await search.find('down.0ns')).message, /could not be reached.*not known either way/)
})
