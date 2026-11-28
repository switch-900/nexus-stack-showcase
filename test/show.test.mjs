// The show's running order: one press, every act in turn, and everything put back.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createShow } from '../src/show.js'

function world() {
  const calls = []
  const captions = []
  const colours = new Float32Array(30).fill(0.5)
  const matrices = new Float32Array(160)
  for (let i = 0; i < 10; i++) matrices.set([99, 0, 0, 0, 0, 5, 0, 0, 0, 0, 99, 0, i * 100 - 450, 0, 50, 1], i * 16)
  const staged = []
  const w = {
    cam: { x: 3, z: 4, heading: 0, pitch: 0.5, far: 10 },
    weather: { want: { time: 0.4, storm: 0, rain: 0, snow: 0 }, now: { rain: 0 }, noise: null, onThunder: null },
    district: { mesh: { instanceColor: { array: colours, needsUpdate: false }, instanceMatrix: { array: matrices, needsUpdate: false } } },
    stage: (on) => staged.at(-1) !== on && staged.push(on),
    layout: { slots: new Array(10).fill(0) },
    span: 650,
    S: { avatars: 4, crowd: 200, balls: 0, net: 'simulated' },
    society: () => ({ agents: [{ name: 'Mira', x: 50, z: -20 }], traffic: { log: [{ who: 'Mira' }] } }),
    models: () => [{ position: { x: 100, z: 0 } }, { position: { x: -100, z: 50 } }],
    set: { population: (n) => calls.push(['population', n]), crowd: (n) => calls.push(['crowd', n]), balls: (n) => calls.push(['balls', n]) },
    libs: { gsap: () => Promise.reject(new Error('no chain')), tone: () => Promise.reject(new Error('no chain')), tooloud: () => Promise.reject(new Error('no chain')) },
    caption: (text) => captions.push(text),
    facts: () => ({ bitmap: 840000, parcels: '10', drops: '7,000', crowd: '2,000', net: 'the simulated mesh' }),
  }
  return { w, calls, captions, colours, matrices, staged }
}

test('the show runs every act in order, loops, and needs no library to do it', async () => {
  const { w, calls, captions, staged } = world()
  const show = createShow(w)
  show.start()
  const seen = []
  const total = show.acts.reduce((sum, act) => sum + act.seconds, 0)
  for (let t = 0; t < total + 5; t += 0.1) {
    show.update(0.1)
    if (seen.at(-1) !== show.act) seen.push(show.act)
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7, 0], 'all eight acts, then round again')
  assert.equal(captions.filter(Boolean).length, 9)
  assert.match(captions[0], /^1\/8 · The block: the 10 parcels of block 840000 as moving art/)
  assert.ok(captions.every((c) => !/[{}]/.test(c)), 'every caption has its facts filled in')
  assert.deepEqual(staged.slice(0, 2), [false, true], 'what stands on the parcels is off stage while they fly, and back when they are home')
  assert.deepEqual(calls.slice(0, 3), [['population', 12], ['crowd', 2000], ['balls', 1000]], 'acts use the same settings the menu does')
  await new Promise((r) => setTimeout(r))
  assert.deepEqual(show.using, { GSAP: false, 'Tone.js': false, tooloud: false }, 'and it says which libraries did not arrive')
  show.stop()
})

test('the camera glides to each act and follows who is speaking', () => {
  const { w } = world()
  const show = createShow(w)
  show.start()
  for (let t = 0; t < 4; t += 0.1) show.update(0.1)
  assert.ok(Math.abs(w.cam.far - 780) < 1 && Math.abs(w.cam.pitch - 0.5) < 0.01, 'far enough back to see the whole block')
  while (show.act !== 4) show.update(0.1)
  for (let t = 0; t < 6; t += 0.1) show.update(0.1)
  assert.ok(Math.abs(w.cam.x - 50) < 2 && Math.abs(w.cam.z + 20) < 2, 'beside Mira, who spoke last')
  assert.ok(Math.abs(w.cam.far - 8) < 0.5)
  show.stop()
})

test('stopping puts back the weather, the parcels, the crowd and the balls', () => {
  const { w, calls, colours, matrices } = world()
  const home = matrices.slice()
  const show = createShow(w)
  show.start()
  for (let t = 0; t < 5; t += 0.1) show.update(0.1)
  assert.notDeepEqual(matrices, home, 'the parcels are flying part way through the first act')
  assert.ok(colours.some((c) => c !== 0.5), 'and coloured')
  while (show.act !== 7) show.update(0.1)
  show.stop()
  assert.equal(show.running, false)
  assert.ok(colours.every((c) => c === 0.5), 'parcel colours restored')
  assert.deepEqual(matrices, home, 'and every parcel exactly where the block put it')
  assert.deepEqual(w.weather.want, { time: 0.4, storm: 0, rain: 0, snow: 0 })
  // the balls went when their act ended; the crowd goes when the show stops
  assert.deepEqual(calls.slice(-2), [['balls', 0], ['crowd', 200]])
  assert.deepEqual([w.S.crowd, w.S.balls], [200, 0])
  show.update(1) // and it stays stopped
  assert.equal(show.act, -1)
})

test('an act can be jumped to, and the programme lists them with their facts filled in', () => {
  const { w } = world()
  const show = createShow(w)
  assert.equal(show.go(3), false, 'not while it is stopped')
  show.start()
  show.go(2)
  assert.equal(show.act, 2)
  show.go(8)
  assert.equal(show.act, 0, 'past the end is round to the start')
  for (let t = 0; t < 12; t += 0.1) show.update(0.1)
  assert.ok(Math.abs(show.progress() - 0.5) < 0.02)
  const programme = show.programme()
  assert.equal(programme.length, 8)
  assert.deepEqual(programme[2], { name: 'Storm', note: 'cloud, 7,000 raindrops on the wind, lightning, thunder' })
  show.stop()
  assert.equal(show.progress(), 0)
})
