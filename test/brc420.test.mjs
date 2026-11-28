// Finding the 3D models among every BRC-420 source: only what the chain says is one.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BRC420_SOURCES, discoverModels, fitToParcel } from '../src/brc420.js'

test('the list holds source inscription ids, each once', () => {
  assert.ok(BRC420_SOURCES.length > 800) // the rest have a known type and are in src/items.js
  for (const id of BRC420_SOURCES) assert.match(id, /^[0-9a-f]{64}i\d+$/)
  assert.equal(new Set(BRC420_SOURCES).size, BRC420_SOURCES.length)
})

test('discoverModels tells a GLB, a model document, an avatar document and everything else apart', async () => {
  const id = (c) => c.repeat(64) + 'i0'
  const doc = (use, extra = '') => `<metaverse p="brc-420" src="/content/${id('a')}" srctype="glb" name="Thing">${extra}<bitmap-explorer type="${use}"></bitmap-explorer></metaverse>`
  const chain = {
    glb: { info: { content_type: 'model/gltf-binary', content_length: 900_000 } },
    object: { info: { content_type: 'text/html;charset=utf-8', content_length: 600 }, text: doc('3d object', `<texture src="/content/${id('b')}" propname="diffuseMap">`) },
    avatar: { info: { content_type: 'text/html;charset=utf-8', content_length: 600 }, text: doc('3d avatar') },
    page: { info: { content_type: 'text/html;charset=utf-8', content_length: 600 }, text: '<html>a viewer page</html>' },
    bigPage: { info: { content_type: 'text/html', content_length: 2_000_000 }, text: doc('3d object') },
    image: { info: { content_type: 'image/png', content_length: 50_000 } },
  }
  const texts = []
  const models = []
  const avatars = []
  const tally = await discoverModels(['glb', 'object', 'avatar', 'page', 'bigPage', 'image', 'gone'], {
    wait: 0,
    info: async (s) => (chain[s] ? chain[s].info : Promise.reject(new Error('ord 429'))),
    read: async (s) => (texts.push(s), chain[s].text),
    onModel: (m) => models.push(m),
    onAvatar: (a) => avatars.push(a),
  })
  assert.deepEqual(tally, { checked: 7, models: 2, avatars: 1, other: 3, unread: 1, total: 7 })
  assert.deepEqual(models.sort((p, q) => p.index - q.index), [
    { index: 0, source: 'glb', model: 'glb', textures: [], name: null, bytes: 900_000 },
    { index: 1, source: 'object', model: id('a'), textures: [{ id: id('b'), props: 'diffusemap' }], name: 'Thing' },
  ])
  assert.deepEqual(avatars, [{ index: 2, source: 'avatar', model: id('a'), textures: [], name: 'Thing' }])
  assert.deepEqual(texts.sort(), ['avatar', 'object', 'page'], 'only small documents are read as text')
})

test('discoverModels can be stopped part way', async () => {
  let seen = 0
  const tally = await discoverModels(['a', 'b', 'c', 'd', 'e', 'f'], { wait: 0, atOnce: 1, info: async () => (seen++, { content_type: 'image/png' }), stop: () => seen >= 2 })
  assert.equal(tally.checked, 2)
})

test('fitToParcel stands a model on its base, inside the parcel', () => {
  // 4 wide, 2 deep, 10 tall, nowhere near the origin
  const wide = fitToParcel({ x: 10, y: 5, z: -1 }, { x: 14, y: 15, z: 1 }, 2, 100)
  assert.equal(wide.scale, 0.5, 'the footprint decides')
  assert.deepEqual([wide.x, wide.y, wide.z], [-6, -2.5, -0])

  const tall = fitToParcel({ x: 10, y: 5, z: -1 }, { x: 14, y: 15, z: 1 }, 2, 3)
  assert.equal(tall.scale, 0.3, 'the height decides')

  const flat = fitToParcel({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 2, 3)
  assert.ok(Number.isFinite(flat.scale), 'an empty model does not divide by zero')
})
