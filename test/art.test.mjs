// The opening piece: the parcels fly as moving art, and come back exactly where they were.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createParcelArt, ART } from '../src/art.js'

function district(n = 400) {
  const matrices = new Float32Array(n * 16)
  const colours = new Float32Array(n * 3)
  const side = Math.ceil(Math.sqrt(n))
  for (let i = 0; i < n; i++) {
    const o = i * 16
    const h = 5 + (i % 7)
    // a box 99 m wide and h tall, standing at its place in a grid of 100 m parcels
    matrices.set([99, 0, 0, 0, 0, h, 0, 0, 0, 0, 99, 0, ((i % side) - side / 2) * 100 + 50, 0, (Math.floor(i / side) - side / 2) * 100 + 50, 1], o)
    colours.set([0.1, 0.2 + (i % 5) * 0.1, 0.6], i * 3)
  }
  return { matrices, colours }
}

test('the parcels move, every number stays a number, and no parcel changes size', () => {
  const { matrices, colours } = district()
  const before = matrices.slice()
  const art = createParcelArt({ matrices, colours })
  assert.equal(art.seconds, ART.spiral + ART.globe + ART.sea + ART.home + ART.still)
  let last = before
  for (let t = 0; t < art.seconds - ART.still - 0.01; t += 0.25) {
    assert.equal(art.draw(t), true)
    assert.ok(matrices.every(Number.isFinite) && colours.every((c) => c >= 0 && c <= 1))
    let moved = 0
    for (let i = 0; i < 400; i++) {
      const o = i * 16
      if (Math.hypot(matrices[o + 12] - last[o + 12], matrices[o + 13] - last[o + 13], matrices[o + 14] - last[o + 14]) > 0.01) moved++
      // turned, but never stretched: each side is as long as it was
      assert.ok(Math.abs(Math.hypot(matrices[o], matrices[o + 2]) - 99) < 0.01)
      assert.ok(Math.abs(Math.hypot(matrices[o + 8], matrices[o + 10]) - 99) < 0.01)
      assert.equal(matrices[o + 5], before[o + 5])
      assert.equal(matrices[o + 15], 1)
    }
    if (t > 0) assert.ok(moved > 40, `only ${moved} parcels moved at ${t}s`)
    last = matrices.slice()
  }
})

test('it arrives without a jump, and ends exactly as the block laid it out', () => {
  const { matrices, colours } = district()
  const before = matrices.slice()
  const paint = colours.slice()
  const art = createParcelArt({ matrices, colours })
  // in the last frames before the end every parcel is within a hand of home, in its own colour
  art.draw(art.seconds - ART.still - 0.02)
  for (let i = 0; i < matrices.length; i++) assert.ok(Math.abs(matrices[i] - before[i]) < 0.2, `number ${i} is ${matrices[i]}, home is ${before[i]}`)
  for (let i = 0; i < colours.length; i++) assert.ok(Math.abs(colours[i] - paint[i]) < 0.01)
  assert.equal(art.draw(art.seconds - ART.still), false)
  assert.deepEqual(matrices, before)
  assert.deepEqual(colours, paint)
})

test('each change of shape is smooth: no parcel leaps between one frame and the next', () => {
  const { matrices } = district()
  const art = createParcelArt({ matrices })
  art.draw(0)
  let last = matrices.slice()
  for (let t = 1 / 60; t < art.seconds; t += 1 / 60) {
    art.draw(t)
    for (let i = 0; i < 400; i++) {
      const o = i * 16
      const step = Math.hypot(matrices[o + 12] - last[o + 12], matrices[o + 13] - last[o + 13], matrices[o + 14] - last[o + 14])
      assert.ok(step < art.span * 0.12, `parcel ${i} went ${step.toFixed(0)} m in one frame at ${t.toFixed(2)}s`)
    }
    last = matrices.slice()
  }
})

test('stopped half way, it is put back at once', () => {
  const { matrices, colours } = district()
  const before = matrices.slice()
  const art = createParcelArt({ matrices, colours })
  art.draw(7)
  assert.notDeepEqual(matrices, before)
  art.restore()
  assert.deepEqual(matrices, before)
})
