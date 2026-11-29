// An item on every parcel, and the sound of the parcel you are standing on.
//
// Three parts, none of which draws anything, so all three run in a test:
//
//   mixItems(ITEMS)             one list of every item, the kinds spread evenly through it
//   createParcelItems({...})    which parcel has which item, and which are loaded now:
//                               the ones nearest you, a few at a time, the far ones let go
//   createParcelSound({...})    the music plays, until you stand on a parcel whose item
//                               has sound; then the music waits and the parcel is heard
//
// A district has thousands of parcels and there are hundreds of items, so the items go
// round again: parcel n out from the middle has item n, counting past the end of the list.

/** Kinds in the order they come when two fall on the same step: sound is never the very first. */
const KINDS = ['model', 'image', 'audio', 'video']
export const hasSound = (item) => item?.kind === 'audio' || item?.kind === 'video'

/**
 * One list of { id, name, bytes, kind } from { kind: [[id, name, bytes]] }, with each
 * kind spread evenly along it, so a few sound parcels are never all in one corner.
 * `skip` leaves ids out (the music, which is already heard everywhere).
 */
export function mixItems(items, skip = []) {
  const out = []
  for (const kind of KINDS) {
    const list = (items[kind] || []).filter(([id]) => !skip.includes(id))
    list.forEach(([id, name, bytes], k) => out.push({ id, name, bytes, kind, at: k / list.length, order: KINDS.indexOf(kind) }))
  }
  return out.sort((a, b) => a.at - b.at || a.order - b.order).map(({ at, order, ...item }) => item)
}

/**
 * Which parcel has which item, and the loading of the ones near you.
 *
 *   spots   [{ x, z }]            the middle of every parcel, in the district's own order
 *   mixed   from mixItems()
 *   load    (item, parcel index) => Promise<{ remove() }>     puts the item in the world
 *   start   the index of the parcel you start on
 *
 *   items.itemOf(i)               the item parcel i has, loaded or not
 *   items.near(x, z, n)           call now and then: keeps the n nearest parcels loaded
 *   items.on(i)                   the loaded thing on parcel i, or undefined
 *   items.set(i, item)            put an item of your own on parcel i
 *   items.things()                everything loaded
 */
export function createParcelItems({ spots, mixed, load, start = -1, atOnce = 2, slack = 1.5 }) {
  // parcel n out from the middle has item n; the parcel you start on is first, and the
  // first item is never one with sound, so the music is what you hear to begin with
  const rank = new Int32Array(spots.length)
  spots
    .map((s, i) => ({ i, far: i === start ? -1 : Math.hypot(s.x, s.z) }))
    .sort((a, b) => a.far - b.far || a.i - b.i)
    .forEach(({ i }, n) => (rank[i] = n))
  const order = spots.map((_, i) => i)
  const held = new Map() // parcel index -> { item, thing, gone }
  const items = { loading: 0, loaded: 0, failed: 0, bytes: 0, problems: new Map() }
  let want = []

  const chosen = new Map() // parcel index -> an item put there by hand, in place of the one from the list
  items.itemOf = (i) => chosen.get(i) ?? (mixed.length && i >= 0 && i < spots.length ? mixed[rank[i] % mixed.length] : undefined)
  /** Put `item` on parcel i in place of what it had. It is loaded the next time near() is called. */
  items.set = (i, item) => {
    if (i < 0 || i >= spots.length) return false
    chosen.set(i, item)
    if (held.has(i)) drop(i)
    return true
  }
  items.on = (i) => held.get(i)?.thing
  items.things = () => [...held.values()].map((h) => h.thing).filter(Boolean)

  function drop(i) {
    const h = held.get(i)
    held.delete(i)
    h.gone = true // if it is still on its way, it is taken away when it arrives
    if (h.thing) (h.thing.remove(), items.loaded--, (items.bytes -= h.item.bytes))
    if (h.failed) items.failed--
  }
  function pump() {
    while (items.loading < atOnce) {
      const i = want.find((j) => !held.has(j))
      if (i === undefined) return
      const h = { item: items.itemOf(i), thing: null, gone: false, failed: false }
      held.set(i, h)
      items.loading++
      Promise.resolve()
        .then(() => load(h.item, i))
        .then(
          (thing) => {
            if (h.gone) return thing.remove()
            h.thing = thing
            items.loaded++
            items.bytes += h.item.bytes
          },
          (err) => {
            if (h.gone) return
            // it stays down as tried, so it is not asked for again and again
            h.failed = true
            items.failed++
            items.problems.set(`${h.item.kind} ${h.item.id.slice(0, 8)}…`, err?.message || String(err))
          },
        )
        .finally(() => (items.loading--, pump()))
    }
  }

  items.near = (x, z, n) => {
    n = Math.max(0, Math.min(n, spots.length))
    const far = (i) => (spots[i].x - x) ** 2 + (spots[i].z - z) ** 2
    order.sort((a, b) => far(a) - far(b) || a - b)
    want = mixed.length ? order.slice(0, n) : []
    // a little more than asked for is kept, so walking along an edge does not load and unload
    const keep = new Set(order.slice(0, Math.ceil(n * slack)))
    for (const i of [...held.keys()]) if (!keep.has(i)) drop(i)
    pump()
  }
  return items
}

/**
 * The music, or the sound of the parcel you are on. `media` is one <video> element used
 * for every parcel in turn: a browser that allows a page sound after a press allows it
 * to the element that was pressed for, so one element is more sure than one per parcel.
 *
 *   sound.stand(item or null)     call whenever you like with the item under your feet
 *   sound.refresh()               after a press, or after sound is turned on or off
 *   sound.onSwitch(now, was)      a parcel's sound started or stopped (for a video's picture)
 */
export function createParcelSound({ music, media, allowed = () => true, onSwitch = () => {} }) {
  const sound = { on: null, playing: false, note: '', onSwitch }
  const label = (item) => `${item.kind === 'video' ? 'video' : 'sound'} "${item.name}"`

  sound.stand = (item) => {
    item = hasSound(item) ? item : null
    if ((item?.id ?? null) === (sound.on?.id ?? null)) return
    const was = sound.on
    if (sound.playing) media.pause()
    sound.playing = false
    sound.on = item
    sound.onSwitch(item, was)
    sound.refresh()
  }

  sound.refresh = () => {
    const item = sound.on
    if (!item || !allowed()) {
      if (sound.playing) media.pause()
      sound.playing = false
      sound.note = ''
      if (allowed()) music.play()
      else music.pause()
      return
    }
    music.pause()
    if (sound.playing) return
    sound.playing = true // at once, so that two presses do not start it twice
    const src = '/content/' + item.id
    if (!String(media.src || '').endsWith(src)) media.src = src
    media.loop = true
    sound.note = `parcel: starting the ${label(item)}`
    Promise.resolve()
      .then(() => media.play())
      .then(
        () => sound.on === item && (sound.note = `parcel: playing the ${label(item)}; the music waits`),
        (err) => {
          if (sound.on !== item) return // you had walked on
          sound.playing = false
          sound.note = /NotAllowed|gesture|interact/i.test(err.name + err.message) ? `parcel: the ${label(item)} starts at your next tap` : `parcel: the ${label(item)} would not play: ${err.message}`
        },
      )
  }
  return sound
}
