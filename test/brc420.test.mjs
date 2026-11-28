// Choosing BRC-420 models for the showcase: only real glTF / GLB sources, never a guess.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BRC420_SOURCES, findModels, fitToParcel } from '../src/brc420.js'

test('the list holds source inscription ids, each once', () => {
  assert.ok(BRC420_SOURCES.length >= 20)
  for (const [name, id] of BRC420_SOURCES) {
    assert.ok(name.length > 0)
    assert.match(id, /^[0-9a-f]{64}i\d+$/)
  }
  assert.equal(new Set(BRC420_SOURCES.map(([, id]) => id)).size, BRC420_SOURCES.length)
})

test('findModels keeps glTF and GLB sources and counts everything else', async () => {
  const chain = {
    a: { content_type: 'model/gltf-binary', content_length: 900_000 },
    b: { content_type: 'text/html;charset=utf-8', content_length: 4_000 }, // a viewer page, not the asset
    c: { content_type: 'model/gltf+json', content_length: 20_000 },
    d: { content_type: 'model/gltf-binary', content_length: 9_000_000 }, // too big for a phone
    e: { content_type: 'image/png', content_length: 50_000 },
    g: {}, // no content at all
  }
  const asked = []
  const read = async (id) => {
    asked.push(id)
    if (!chain[id]) throw new Error('ord /r/inscription/' + id + ' -> 429')
    return chain[id]
  }
  const sources = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ['name ' + id, id])
  const { models, skipped } = await findModels(sources, { read })

  assert.deepEqual(models, [
    { name: 'name a', id: 'a', bytes: 900_000 },
    { name: 'name c', id: 'c', bytes: 20_000 },
  ])
  assert.deepEqual(skipped, { notModel: 3, tooBig: 1, unread: 1 })
  assert.deepEqual(asked.sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'each source read once')
})

test('findModels keeps the order of the list whatever order the chain answers in', async () => {
  const read = (id) => new Promise((done) => setTimeout(() => done({ content_type: 'model/gltf-binary', content_length: 1 }), id === 'slow' ? 30 : 1))
  const { models } = await findModels([['1', 'slow'], ['2', 'x'], ['3', 'y']], { read })
  assert.deepEqual(models.map((m) => m.name), ['1', '2', '3'])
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
