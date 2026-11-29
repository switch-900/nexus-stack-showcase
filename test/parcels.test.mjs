// An item on every parcel, loaded round you, and the sound of the parcel you stand on.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ITEMS } from '../src/items.js'
import { BRC420_SOURCES } from '../src/brc420.js'
import { mixItems, createParcelItems, createParcelSound, hasSound } from '../src/parcels.js'
import { GAME } from '../src/config.js'

const settle = () => new Promise((r) => setTimeout(r))

test('the catalogue holds source ids of four kinds, each once, and none the lookups repeat', () => {
  const all = Object.values(ITEMS).flat()
  assert.deepEqual(Object.keys(ITEMS), ['model', 'image', 'video', 'audio'])
  assert.ok(ITEMS.model.length > 200 && ITEMS.image.length > 300 && ITEMS.video.length > 15 && ITEMS.audio.length >= 5)
  for (const [id, name, bytes] of all) {
    assert.match(id, /^[0-9a-f]{64}i\d+$/)
    assert.ok(typeof name === 'string' && name.length <= 40)
    assert.ok(bytes > 200 && bytes <= 8_000_000) // no placeholders, nothing a phone cannot hold
  }
  assert.equal(new Set(all.map(([id]) => id)).size, all.length)
  const looked = new Set(BRC420_SOURCES)
  assert.equal(all.filter(([id]) => looked.has(id)).length, 0)
})

test('mixItems spreads the kinds, keeps sound near the start but not first, and leaves the music out', () => {
  const mixed = mixItems(ITEMS, [GAME.music])
  assert.equal(mixed.length, Object.values(ITEMS).flat().length - 1)
  assert.ok(!mixed.some((item) => item.id === GAME.music))
  assert.deepEqual(mixed.slice(0, 4).map((item) => item.kind), ['model', 'image', 'audio', 'video'])
  // sound comes round regularly: never a stretch of a hundred parcels without any
  let gap = 0
  for (const item of mixed) {
    gap = hasSound(item) ? 0 : gap + 1
    assert.ok(gap < 100)
  }
})

function world(n = 100) {
  // a row of parcels 100 m apart, starting at the middle
  const spots = Array.from({ length: n }, (_, i) => ({ x: i * 100, z: 0 }))
  const mixed = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ id: 'item' + k, name: 'Item ' + k, bytes: 1000, kind: k === 2 ? 'audio' : 'model' }))
  const made = []
  const removed = []
  const load = async (item, i) => {
    if (item.id === 'item5') throw new Error('not a model after all')
    made.push(i)
    return { item, remove: () => removed.push(i) }
  }
  return { spots, mixed, made, removed, items: createParcelItems({ spots, mixed, load }) }
}

test('every parcel has an item, going round the list again past its end', () => {
  const { items } = world()
  assert.equal(items.itemOf(0).id, 'item0')
  assert.equal(items.itemOf(6).id, 'item6')
  assert.equal(items.itemOf(7).id, 'item0')
  assert.equal(items.itemOf(99).id, 'item1')
  assert.equal(items.itemOf(-1), undefined) // off the district
})

test('the parcel you start on has the first item, which is never one with sound', () => {
  const spots = [{ x: 50, z: 50 }, { x: -50, z: 50 }, { x: 50, z: -50 }, { x: -50, z: -50 }] // four as near as each other
  const mixed = mixItems(ITEMS, [GAME.music])
  for (const start of [0, 1, 2, 3]) {
    const items = createParcelItems({ spots, mixed, start, load: async () => ({ remove() {} }) })
    assert.equal(items.itemOf(start), mixed[0])
    assert.ok(!hasSound(items.itemOf(start)))
  }
})

test('the nearest parcels are loaded, and the ones left behind are let go', async () => {
  const { items, made, removed } = world()
  items.near(0, 0, 4)
  assert.equal(items.loading, 2) // two at a time
  await settle()
  await settle()
  assert.deepEqual(made, [0, 1, 2, 3])
  assert.equal(items.loaded, 4)
  assert.equal(items.bytes, 4000)
  assert.equal(items.on(2).item.kind, 'audio')

  // a step along: nothing is thrown away for that, because a little more than asked is kept
  items.near(100, 0, 4)
  await settle()
  await settle()
  assert.deepEqual(removed, [])
  assert.deepEqual(made, [0, 1, 2, 3])

  // a long way along: what was round you goes, what is round you now comes
  items.near(5000, 0, 4)
  await settle()
  await settle()
  await settle()
  assert.deepEqual(removed.sort(), [0, 1, 2, 3])
  assert.equal(items.loaded, 4)
  assert.deepEqual(items.things().map((thing) => thing.item.id).sort(), ['item0', 'item1', 'item2', 'item6'])
  // parcel 47 has item5, which would not load: said once, and not asked for again
  assert.equal(items.failed, 0)
  items.near(4700, 0, 1)
  await settle()
  assert.equal(items.failed, 1)
  assert.match([...items.problems.values()][0], /not a model/)
  items.near(4700, 0, 1)
  await settle()
  assert.equal(items.failed, 1)

  items.near(4700, 0, 0) // turned off: everything goes
  assert.equal(items.loaded, 0)
  assert.equal(items.bytes, 0)
  assert.equal(items.failed, 0)
})

test('an item of your own can be put on a parcel in place of what it had', async () => {
  const { items, made, removed } = world()
  items.near(0, 0, 2)
  await settle()
  const mine = { id: 'mine', name: 'Mine', bytes: 500, kind: 'audio' }
  assert.equal(items.set(1, mine), true)
  assert.deepEqual(removed, [1]) // what stood there goes
  assert.equal(items.itemOf(1), mine)
  items.near(0, 0, 2)
  await settle()
  assert.equal(items.on(1).item, mine)
  assert.deepEqual(made, [0, 1, 1])
  assert.equal(items.bytes, 1500)
  assert.equal(items.set(-1, mine), false) // off the district
})

test('an item still loading when you leave is taken away when it arrives', async () => {
  const removed = []
  let arrive
  const items = createParcelItems({ spots: [{ x: 0, z: 0 }, { x: 9000, z: 0 }], mixed: [{ id: 'a', bytes: 1, kind: 'model' }], load: (item, i) => new Promise((done) => (arrive = () => done({ remove: () => removed.push(i) }))) })
  items.near(0, 0, 1)
  await settle()
  items.near(0, 0, 0)
  arrive()
  await settle()
  assert.deepEqual(removed, [0])
  assert.equal(items.loaded, 0)
})

function stage({ refuse = false } = {}) {
  const log = []
  const music = { play: () => log.push('music on'), pause: () => log.push('music off') }
  const media = {
    src: '',
    play: async () => (refuse ? Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) : log.push('parcel on ' + media.src)),
    pause: () => log.push('parcel off'),
  }
  const set = { sound: true }
  const switches = []
  const sound = createParcelSound({ music, media, allowed: () => set.sound, onSwitch: (now, was) => switches.push([now?.id, was?.id]) })
  return { log, media, set, sound, switches, refuseNoMore: () => (refuse = false) }
}
const song = { id: 'song', name: 'Song', kind: 'audio' }
const film = { id: 'film', name: 'Film', kind: 'video' }
const rock = { id: 'rock', name: 'Rock', kind: 'model' }

test('on a parcel with sound the music waits and the parcel plays; walk off and the music is back', async () => {
  const { log, media, sound, switches } = stage()
  sound.stand(rock) // a model: nothing changes
  sound.stand(null)
  assert.deepEqual(log, [])

  sound.stand(song)
  sound.stand(song) // asked every half second: it starts once
  await settle()
  assert.deepEqual(log, ['music off', 'parcel on /content/song'])
  assert.equal(media.loop, true)
  assert.equal(sound.playing, true)
  assert.match(sound.note, /playing the sound "Song"; the music waits/)

  sound.stand(film) // straight from one to the next
  await settle()
  assert.deepEqual(log.slice(2), ['parcel off', 'music off', 'parcel on /content/film'])
  assert.match(sound.note, /video "Film"/)

  sound.stand(rock)
  assert.deepEqual(log.slice(5), ['parcel off', 'music on'])
  assert.equal(sound.playing, false)
  assert.equal(sound.note, '')
  assert.deepEqual(switches, [['song', undefined], ['film', 'song'], [undefined, 'film']])
})

test('with sound off nothing plays, on a parcel or off it; turned on, the parcel you are on starts', async () => {
  const { log, set, sound } = stage()
  set.sound = false
  sound.stand(song)
  await settle()
  assert.deepEqual(log, ['music off'])
  assert.equal(sound.playing, false)
  set.sound = true
  sound.refresh()
  await settle()
  assert.deepEqual(log.slice(1), ['music off', 'parcel on /content/song'])
  set.sound = false
  sound.refresh()
  assert.deepEqual(log.slice(3), ['parcel off', 'music off'])
})

test('a browser that wants a press first is told so, and the next press starts the parcel', async () => {
  const { log, sound, refuseNoMore } = stage({ refuse: true })
  sound.stand(song)
  await settle()
  assert.equal(sound.playing, false)
  assert.match(sound.note, /starts at your next tap/)
  refuseNoMore()
  sound.refresh() // the press
  await settle()
  assert.equal(sound.playing, true)
  assert.equal(log.at(-1), 'parcel on /content/song')
})
