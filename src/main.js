// Nexus Stack Showcase: a living district. Autonomous avatars walk it, find places,
// meet, talk, make friends and remember each other, while you walk among them.
// Everything loads from chain through the stack's own loaders.
//
//   three.js        the district, one instanced mesh; every avatar a copy of one model
//   Bitmap SDK      the district's layout, and whether your wallet owns it
//   Lumamesh        each avatar joins the room itself, with its own identity; where the
//                   others are and what they say reaches it only over the network
//   Rapier          the solid world: avatars and models block you, balls bounce off all
//   glTF loader     the Alex avatar model, and BRC-420 models stood on parcels
//   lil-gui         the controls
//   GSAP, Tone.js, tooloud   the show: camera moves, music written as it plays, wind
//   WebAudio-TinySynth       plays the music inscription if it is a MIDI file
//   wallet, 0NS     Connect wallet, then your address and your .0ns names
//
// Scale: a 1x1 parcel is 100 m by 100 m, and avatars are person-sized.
// Settings change in place (the page never reloads) and are kept in the address:
//   ?bitmap=840000 ?nick=alice ?avatars=8 ?mind=1 ?social=0.6 ?talk=0.5 ?net=LumaMesh
//   ?show=0 (the show plays by itself unless this is given) ?lab=<code> ?crowd=1000 ?balls=500 ?boxes=20000 ?assets=50 ?speed=40 ?gpu=webgpu
//
// What avatars may never do: touch a wallet, sign, buy or inscribe. The code that
// runs them (src/agents/) imports none of that.

import * as THREE from 'three'
import { createEngine, ord, loadDistrict, buildDistrict, joinRoom, loadRapier, loadGLTF, ownsBitmap, connectWallet, onAccount, myNames, resolveName, libs } from './stack/index.js'
import { BRC420_SOURCES, discoverModels, fitToParcel } from './brc420.js'
import { ITEMS } from './items.js'
import { mixItems, createParcelItems, createParcelSound } from './parcels.js'
import { createSimMesh } from './sim/mesh.js'
import { addBots } from './sim/bots.js'
import { createSolid } from './solid.js'
import { createSociety } from './agents/society.js'
import { createAvatars, discoverTypes } from './agents/avatars.js'
import { AVATAR_CANDIDATES } from './agents/registry.js'
import { createControls, lines } from './controls.js'
import { createTouch } from './touch.js'
import { createWeather } from './weather.js'
import { createShow } from './show.js'
import { createMusic } from './music.js'
import { createRecorder, clockText } from './record.js'
import { createSearch } from './search.js'
import { GAME } from './config.js'

// this page's own text, before anything here has touched it: what a move to another district starts again from
const pageSource = '<!doctype html>' + document.documentElement.outerHTML
const params = new URLSearchParams(location.search)
const num = (key, fallback) => (params.has(key) && Number.isFinite(Number(params.get(key))) ? Math.max(0, Number(params.get(key))) : fallback)
const bitmapNumber = Number(params.get('bitmap') ?? GAME.bitmap)
const nick = (params.get('nick') || 'player-' + Math.random().toString(36).slice(2, 6)).slice(0, 24)
/** Keep a setting in the address, so the link opens the page as it is now. */
function remember(key, value) {
  params.set(key, value)
  try {
    history.replaceState(null, '', '?' + params)
  } catch {} // a sandboxed frame may refuse: the setting still applies
}
// the society's own room: a code of its own keeps one visitor's experiment out of another's
const lab = (params.get('lab') || Math.random().toString(36).slice(2, 7)).replace(/[^a-z0-9]/gi, '').slice(0, 12)
remember('lab', lab)

const MINDS = ['wander only', 'own mind', 'language model']
const S = {
  avatars: Math.floor(num('avatars', GAME.avatars)),
  mind: MINDS[Math.min(2, Math.floor(num('mind', 1)))],
  social: Math.min(1, num('social', 0.6)),
  talk: Math.min(1, num('talk', 0.5)),
  net: params.get('net') === 'simulated' ? 'simulated' : 'LumaMesh',
  crowd: Math.floor(num('crowd', 0)),
  balls: Math.floor(num('balls', 0)),
  boxes: Math.floor(num('boxes', 0)),
  assets: ['auto', 'all'].includes(params.get('assets')) ? params.get('assets') : params.has('assets') ? Math.floor(num('assets', 0)) : GAME.items,
  speed: num('speed', GAME.speed) || GAME.speed,
  weather: ['clear', 'rain', 'storm', 'snow'].includes(params.get('weather')) ? params.get('weather') : 'clear',
  hour: Math.min(24, num('hour', 10)),
  sound: params.get('sound') === 'off' ? 'off' : 'on',
  gpu: params.get('gpu') === 'webgpu' ? 'webgpu' : 'webgl',
}
const MOST = 500 // as far as the Avatars slider goes. Nothing else limits it: on Lumamesh each avatar holds real connections, and the browser decides how many it can keep

document.title = GAME.title
const $ = (id) => document.getElementById(id)
const status = { district: 'loading', players: 'offline', renderer: 'WebGL', perf: '', net: '', physics: '', crowd: '', assets: '', wallet: '' }
/** A short reason for the HUD: a loader's own error names a long address. */
/** 15474 -> 15k, 459864 -> 460k: the HUD has little room on a phone. */
const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)))
const why = (err) => (/dynamically imported module|^ord |Failed to fetch|script/i.test(err.message) ? 'could not be read from chain' : err.message)
const drawHud = () => lines($('hud'), [`${bitmapNumber}.bitmap · ${status.district} · ${status.players}`, 'drawing: ' + status.renderer + status.perf, status.net, status.note, status.physics, status.crowd, status.assets, status.wallet, status.record])
drawHud()

// ---- renderer: WebGL, or three's WebGPU renderer from chain -------------------
// Everything drawn hangs off `root`, so changing renderer only moves one object.

const root = new THREE.Group()
let game = null
let input = null
let ready = false // the engine draws from the start; the loop waits for the world
const loop = { update, frame }
async function useRenderer(kind) {
  let renderer
  let label = 'WebGL'
  if (kind === 'webgpu') {
    try {
      const { WebGPURenderer } = await import('three/webgpu')
      renderer = new WebGPURenderer({ antialias: true })
      await renderer.init()
      label = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGPU renderer on WebGL 2 (no WebGPU in this browser)'
    } catch (err) {
      renderer = undefined
      label = `WebGL (the WebGPU renderer ${why(err)})`
    }
  }
  const next = createEngine({ parent: $('app'), ...(renderer ? { renderer } : {}) })
  if (game) {
    input.dispose()
    game.dispose()
  }
  next.scene.add(root)
  game = next
  // a district is kilometres across at this scale
  game.camera.near = 0.5
  game.camera.far = 60000
  game.camera.updateProjectionMatrix()
  input = createTouch(game.renderer.domElement, $('stick'))
  game.renderer.domElement.addEventListener('pointerdown', (e) => (press = { x: e.clientX, y: e.clientY, at: performance.now() }))
  game.renderer.domElement.addEventListener('pointerup', pick)
  game.add(loop)
  game.start()
  status.renderer = label
  S.gpu = renderer ? 'webgpu' : 'webgl'
  drawHud()
}

// ---- world: one box per transaction in the block ------------------------------

await useRenderer(S.gpu)

// in an inscription this throws if the chain cannot be read: say so on screen
const layout = await loadDistrict(bitmapNumber).catch((err) => {
  status.district = `cannot read this district from chain (${err.message})`
  drawHud()
  throw err
})
// 1x1 parcel = 100 m x 100 m, with a 1 m seam between parcels
const district = buildDistrict(layout, { cell: GAME.parcelMetres, gap: 1 })
status.district = (layout.standIn ? 'STAND-IN LAYOUT' : `${layout.slots.length} parcels`) + ` (${GAME.parcelMetres} m)`
drawHud()

const sun = new THREE.DirectionalLight(0xffe2b8, 1.7)
sun.position.set(0.6, 1.2, 0.4)
// the ground the parcels stand on, seen in the seams
const ground = new THREE.Mesh(new THREE.PlaneGeometry(district.size.x, district.size.z).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b0f18 }))
const sky = new THREE.HemisphereLight(0xbfd4ff, 0x1a1208, 0.6)
root.add(district.mesh, ground, sun, sky)

// ---- sky and weather ----------------------------------------------------------------

const weather = createWeather({ root, sun, sky, getScene: () => game.scene, heightAt: district.heightAt })
const SKIES = { clear: { storm: 0, rain: 0, snow: 0 }, rain: { storm: 0.5, rain: 1, snow: 0 }, storm: { storm: 1, rain: 1, snow: 0 }, snow: { storm: 0.25, rain: 0, snow: 1 } }
function setWeather() {
  if (show?.running) return // the show has the sky while it runs
  Object.assign(weather.want, SKIES[S.weather], { time: (S.hour % 24) / 24 })
}

const matrix = new THREE.Matrix4()
const spot = new THREE.Vector3()
/** One draw call for any number of copies of a shape. */
function instanced(geometry, color, n) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color }), n)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  root.add(mesh)
  return mesh
}
function discard(mesh, keepGeometry) {
  root.remove(mesh)
  if (!keepGeometry) mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose?.()
}

// places worth finding: the parcels round the start, and later any model stood on one
const places = layout.slots
  .map((slot, i) => ({ i, slot, at: district.slotTop(i, new THREE.Vector3()) }))
  .sort((a, b) => Math.hypot(a.at.x, a.at.z) - Math.hypot(b.at.x, b.at.z))
  .slice(0, 6)
  .map(({ slot, at }) => ({ id: 'parcel-' + slot.parcelNumber, name: `parcel ${slot.parcelNumber}`, x: at.x, z: at.z }))

// ---- avatars: the Alex model, read from chain once --------------------------------

const avatars = createAvatars({ scene: root, loadGLTF, heightAt: district.heightAt })
status.net = 'avatars: reading the Alex model from chain'
drawHud()
await avatars.loadBase()

const me = { x: 0, z: 0, lift: 0, heading: Math.PI / 4, pitch: 0.5, far: 10, speed: 0, body: null, avatar: avatars.add('me', { name: nick, kind: 0 }) }
me.avatar.mark(true)
let view = me // what the camera is on: you, or the show's own point

// Every avatar type in the registry is looked up on chain, in the background. Each one
// found goes straight onto an avatar that was sharing its looks with others.
const found = { checked: 0, found: 0, rejected: 0, unread: 0, total: AVATAR_CANDIDATES.length }
const wearers = (key) => (society?.agents || []).filter((agent) => agent.kind === key)
/** The type fewest avatars are wearing, so that the district shows as many as it can. */
const rarest = () => [...avatars.types.keys()].sort((p, q) => wearers(p).length - wearers(q).length || p - q)[0]
discoverTypes(AVATAR_CANDIDATES, {
  onProgress: (tally) => Object.assign(found, tally),
  onType: addType,
})
function addType(type) {
  if ([...avatars.types.values()].some((known) => known.source === type.source)) return
  avatars.types.set(type.key, type)
  // the bots take on new skins too, a moment after the last one arrives
  if (crowd && (crowd.skins || 0) < 8) (clearTimeout(lookTimer), (lookTimer = setTimeout(crowdLook, 2000)))
  // whoever shares their looks with the most others changes into the new type
  const crowded = [...avatars.types.keys()].map(wearers).sort((p, q) => q.length - p.length)[0]
  if (crowded?.length > 1) dress(crowded[crowded.length - 1], type.key)
}
function dress(agent, key) {
  agent.kind = key // sent with its state, so other people's pages dress it the same
  avatars.list.get(agent.id)?.wear(key)
}

// ---- the solid world: Rapier, read from chain in the background --------------------

let solid = null
status.physics = 'physics: reading Rapier from chain'
loadRapier()
  .then((RAPIER) => {
    solid = createSolid(RAPIER, district)
    me.body = solid.character(me.x, me.z, 'me')
    for (const agent of society?.agents || []) agent.body = solid.character(agent.x, agent.z, agent.id)
    status.physics = 'physics: solid (Rapier)'
    if (S.balls) setBalls(S.balls)
  })
  .catch((err) => (status.physics = `physics: off, nothing is solid (Rapier ${why(err)})`))
  .finally(drawHud)

// ---- collisions: a pop and a ring where two things meet -----------------------------

const ringShape = new THREE.RingGeometry(0.75, 1, 32).rotateX(-Math.PI / 2)
const rings = Array.from({ length: 8 }, () => {
  const mesh = new THREE.Mesh(ringShape, new THREE.MeshBasicMaterial({ color: 0xffd54a, transparent: true, opacity: 0, depthWrite: false }))
  mesh.visible = false
  root.add(mesh)
  return { mesh, age: 1 }
})
let bumps = 0
let nextRing = 0
let lastRing = 0
/** Something has just walked into something at this place. */
function bump(x, z, ...who) {
  // someone already mid-hop is the same meeting, not a new one
  if (who.length && !who.map((avatar) => avatar?.bump()).some(Boolean)) return
  bumps++
  if (performance.now() - lastRing < 150) return // a pile of balls is one ring, not thirty
  lastRing = performance.now()
  const ring = rings[nextRing++ % rings.length]
  ring.age = 0
  ring.mesh.position.set(x, district.heightAt(x, z) + 0.15, z)
  ring.mesh.visible = true
}

// ---- you and other real people, over Lumamesh ----------------------------------------

let room = null
joinRoom(`${GAME.name}-${bitmapNumber}`, { nick })
  .then((joined) => {
    room = joined
    showPlayers()
  })
  .catch((err) => console.warn('[net] single player:', err.message))
const showPlayers = () => {
  const n = room.peers.size
  status.players = n === 1 ? '1 other player' : `${n} other players`
  drawHud()
}
/** Draw everyone a room tells us about, except the avatars this page runs itself. */
function drawPeers(from, dt, mine) {
  for (const peer of from.peers.values()) {
    if (mine?.has(peer.id)) continue
    const s = peer.sample()
    if (!s || typeof s.x !== 'number') continue
    const id = from.roomId + ':' + peer.id
    const avatar = avatars.list.get(id) || avatars.add(id, { name: peer.nick, kind: Number.isInteger(s.k) ? s.k : 0 })
    avatar.room = from
    avatar.peer = peer.id
    if (Number.isInteger(s.k) && s.k !== avatar.kind && avatars.types.has(s.k)) avatar.wear(s.k)
    avatar.pose(s.x, s.z, s.h || 0, 1, dt, near(s.x, s.z))
    if (Math.hypot(s.x - me.x, s.z - me.z) < 0.6) bump(s.x, s.z, avatar, me.avatar)
  }
}
const near = (x, z) => Math.abs(x - view.x) < 150 && Math.abs(z - view.z) < 150 // only those near what the camera is on are animated

// ---- the society ------------------------------------------------------------------------
// Every avatar joins the society's room itself. On Lumamesh that is a real connection
// each; on the simulated mesh the same code runs with nothing sent. Your page joins the
// same room as a person, so you talk to them through it like anyone else would.

const societyRoom = `${GAME.name}-society-${bitmapNumber}-${lab}`
let society = null
let labRoom = null
let simNet = null
let selected = null
let changing = Promise.resolve()
const feed = [] // what was said lately, for the page
const heardLine = (who, text) => (feed.push(`${who}: ${text}`), feed.length > 5 && feed.shift())

async function connectSociety() {
  const viaSim = (id, o) => joinRoom(id, { ...o, mesh: (simNet ??= createSimMesh({ degree: 6 })) })
  let join = S.net === 'simulated' ? viaSim : (id, o) => joinRoom(id, o)
  try {
    labRoom = await join(societyRoom, { nick })
  } catch (err) {
    if (S.net === 'simulated') throw err
    // no Lumamesh (no chain, no relay): run the same society on the simulated mesh, and say so
    S.net = 'simulated'
    status.netNote = `Lumamesh ${why(err)}:`
    join = viaSim
    labRoom = await join(societyRoom, { nick })
  }
  society = createSociety({ join, roomId: societyRoom, places, area: 90, seed: lab, llm: (ask) => globalThis.NEXUS_LLM?.(ask) })
  society.heightAt = district.heightAt
  society.move = (agent, dx, dz) => {
    if (!agent.body) return { x: agent.x + dx, z: agent.z + dz }
    const at = agent.body.move(dx, dz)
    agent.lift = at.y - district.heightAt(at.x, at.z) // on a model's floor or stair
    if (at.met) bump(at.x, at.z, avatars.list.get(agent.id), avatars.list.get(at.met))
    // stuck against something: think again about where to go
    agent.stuck = at.blocked ? (agent.stuck || 0) + 1 : 0
    if (agent.stuck > 45) (agent.stuck = 0), (agent.goal.until = 0), agent.note('Something is in the way. Going another way.')
    return at
  }
  society.onSay = (agent, msg) => {
    avatars.list.get(agent.id)?.say(msg.t)
    heardLine(agent.name, msg.t)
  }
  // lines from avatars run by someone else's page, and anything said to you
  labRoom.on('chat', (msg, from) => {
    if (typeof msg?.t !== 'string' || society.agents.some((a) => a.id === from)) return
    const text = msg.t.slice(0, 160)
    avatars.list.get(societyRoom + ':' + from)?.say(text)
    heardLine(labRoom.peers.get(from)?.nick || 'someone', text)
  })
  applyMind()
}

function applyMind() {
  if (!society) return
  Object.assign(society.settings, { social: S.social, chat: S.talk, intelligence: MINDS.indexOf(S.mind) })
}

/** Bring the population to `n`, each new avatar joining the room in turn. */
function setPopulation(n) {
  return (changing = changing.then(async () => {
    if (!society) await connectSociety()
    const have = society.agents.length
    if (n < have) {
      for (const agent of society.agents.slice(n)) {
        avatars.list.get(agent.id)?.remove()
        agent.body?.remove()
        if (selected === agent) select(null)
      }
      society.remove(have - n)
    }
    for (let i = have; i < n; i++) {
      status.net = `network: avatar ${i + 1} of ${n} is joining ${S.net === 'simulated' ? 'the simulated mesh' : 'Lumamesh'}`
      note(`${i} of ${n} avatars`)
      drawHud()
      const [agent] = await society.spawn([{ kind: rarest() }])
      avatars.add(agent.id, { name: agent.name, kind: agent.kind })
      if (solid) agent.body = solid.character(agent.x, agent.z, agent.id)
    }
    S.avatars = society.agents.length
    note('')
    controls?.refresh()
  }).catch((err) => {
    note(`${society?.agents.length || 0} avatars: no more could join`)
    status.net = `network: ${society?.agents.length || 0} avatars joined, then the next could not (${why(err)})`
    S.avatars = society?.agents.length || 0
    controls?.refresh()
    drawHud()
  }))
}

async function stopSociety() {
  await changing
  if (!society) return
  for (const agent of society.agents) (avatars.list.get(agent.id)?.remove(), agent.body?.remove())
  for (const avatar of [...avatars.list.values()]) if (avatar.room === labRoom) avatar.remove()
  society.stop()
  labRoom.leave()
  society = labRoom = null
  select(null)
  status.net = 'network: the society is stopped. Every avatar has left the room.'
}

/** One avatar of every type found so far, as many as one page can run. */
async function spawnAllTypes() {
  await setPopulation(Math.max(S.avatars, avatars.types.size))
  const spare = [...avatars.types.keys()].filter((key) => !wearers(key).length)
  for (const key of spare) {
    const crowded = [...avatars.types.keys()].map(wearers).sort((p, q) => q.length - p.length)[0]
    if (!crowded || crowded.length < 2) break
    dress(crowded[crowded.length - 1], key)
  }
}

// ---- looking into one avatar's mind -------------------------------------------------------

let press = null
function pick(e) {
  if (!press || !ready || performance.now() - press.at > 400 || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) return
  // the avatar nearest the line from the camera through the tap
  const rect = game.renderer.domElement.getBoundingClientRect()
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), game.camera)
  let best = null
  let closest = 1.3
  for (const agent of society?.agents || []) {
    const miss = ray.ray.distanceToPoint(spot.set(agent.x, district.heightAt(agent.x, agent.z) + 0.9, agent.z))
    if (miss < closest) (closest = miss), (best = agent)
  }
  select(best)
}
function select(agent) {
  if (selected) avatars.list.get(selected.id)?.mark(false)
  selected = agent
  if (agent) avatars.list.get(agent.id)?.mark(true)
  $('inspect').hidden = !agent
  if (agent) openMenu(true) // tapping an avatar is asking to see its mind, which is in the menu
  drawInspector()
}
function drawInspector() {
  const a = selected
  if (!a) return
  const pct = (v) => Math.round(v * 100) + '%'
  const friends = a.friends().map((id) => a.memory.get(id).name)
  lines($('inspect'), [
    `${a.name} · ${avatars.types.get(a.kind)?.name || 'Alex'} · likes ${a.interests.join(', ')}`,
    `sociable ${pct(a.traits.sociable)} · curious ${pct(a.traits.curious)} · calm ${pct(a.traits.calm)}`,
    `${a.conv ? `talking with ${[...a.conv.with].map((id) => a.memory.get(id)?.name || '?').join(', ')}` : a.goal.type} · sees ${a.seen || 0} · remembers ${a.memory.size} people, ${a.places.size} places · friends: ${friends.join(', ') || 'none yet'}`,
    'thinks: ' + a.thoughts.slice(-3).map((t) => t.text).join(' '),
    ...a.talk.slice(-3).map((t) => `${t.who}: ${t.text}`),
  ])
}

// ---- you speaking: over the network, like anyone ---------------------------------------------

let lastSaid = 0
$('say').onsubmit = (e) => {
  e.preventDefault()
  const text = $('words').value.trim().slice(0, 160)
  if (!text || !labRoom || performance.now() - lastSaid < 1500) return
  lastSaid = performance.now()
  $('words').value = ''
  labRoom.emit('chat', { k: 'say', c: 'person-' + labRoom.id.slice(-6), n: 0, t: text })
  me.avatar.say(text)
  heardLine(nick, text)
}

// ---- a crowd of bots: raw load for the network and drawing code -------------------------------

let crowd = null
async function setCrowd(n) {
  if (crowd) {
    crowd.bots.stop()
    crowd.room.leave()
    discard(crowd.mesh)
    crowd.look?.remove()
  }
  crowd = null
  status.crowd = ''
  if (!n) return
  const sim = createSimMesh({ degree: 6 })
  const simRoom = await joinRoom('crowd', { nick, mesh: sim })
  const bots = addBots(sim, simRoom.roomId, n, { area: Math.max(60, Math.sqrt(n) * 4) })
  const net = sim.stats(simRoom.roomId)
  crowd = { sim, room: simRoom, bots, n, mesh: instanced(new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(0, 0.63, 0), 0xb9c0cc, n), pop: new Float32Array(n), was: new Float32Array(n * 3), gone: new Float32Array(n), last: 0, look: null }
  crowd.about = `bots: ${n} simulated · ${net.linksPerMember.toFixed(0)} links each, ${net.hopsMax} hops`
  status.crowd = crowd.about
  crowdLook()
}
/** Every bot is drawn as Alex, in up to eight of the skins found so far. A capsule shows only until the model has arrived. */
let lookTimer = 0
function crowdLook() {
  const mine = crowd
  if (!mine) return
  const keys = [...avatars.types.keys()].slice(0, 8)
  avatars.crowd(mine.n, keys).then((look) => {
    if (crowd !== mine) return look?.remove()
    mine.look?.remove()
    mine.look = look
    mine.skins = keys.length
    if (look && !mine.about.includes('Alex')) mine.about += ` · all drawn as Alex (${short(look.triangles)} triangles each)`
  })
}

// ---- balls, boxes ------------------------------------------------------------------------------

let balls = null
/** Who the balls fall on: you, the avatars and the bots, whoever is near what the camera is on. */
function ballTargets() {
  const near = (p) => Math.abs(p.x - view.x) < 60 && Math.abs(p.z - view.z) < 60
  const out = [me, ...(society?.agents || [])].filter(near)
  if (crowd)
    for (const peer of crowd.room.peers.values()) {
      if (out.length >= 60) break
      const s = peer.sample()
      if (s && near(s)) out.push({ x: s.x, z: s.z })
    }
  return out.length ? out : [{ x: view.x, z: view.z }]
}
function setBalls(n) {
  if (balls) (discard(balls.mesh), balls.remove(), balls.ghosts.remove())
  balls = null
  if (!n || !solid) return
  // 200 capsules are lent to the bots nearest the camera, so the balls bounce off the crowd too
  balls = { ...solid.balls(n, ballTargets()), n, next: 0, clock: 0, ghosts: solid.ghosts(200), mesh: instanced(new THREE.SphereGeometry(0.45, 12, 8), 0x7fd18b, n) }
}
/** A ball that has come to rest, or rolled off, is dropped on someone again: it never stops raining. */
function rainBalls(dt) {
  if ((balls.clock += dt) < 0.25) return
  balls.clock = 0
  const targets = ballTargets()
  for (let k = Math.ceil(balls.n / 40); k > 0; k--) {
    const i = balls.next++ % balls.n
    const body = balls.bodies[i]
    const v = body.linvel()
    const at = body.translation()
    if (Math.hypot(v.x, v.y, v.z) > 0.6 && at.y > -5 && Math.abs(at.x - view.x) < 150 && Math.abs(at.z - view.z) < 150) continue
    const on = targets[(i * 7 + balls.next) % targets.length]
    balls.drop(i, on.x, on.z)
  }
}

let boxes = null
function setBoxes(n) {
  if (boxes) discard(boxes)
  boxes = null
  if (!n) return
  boxes = instanced(new THREE.BoxGeometry(1, 1, 1), 0x3a6ea5, n)
  const side = Math.ceil(Math.sqrt(n))
  for (let i = 0; i < n; i++) {
    const h = 1 + ((i * 2654435761) % 7)
    const x = ((i % side) - side / 2) * 1.6
    const z = 120 + Math.floor(i / side) * 1.6 // a block that starts 120 m from where you do
    boxes.setMatrixAt(i, matrix.makeScale(0.8, h, 0.8).setPosition(x, district.heightAt(x, z) + h / 2, z))
  }
}

// ---- an item on every parcel ---------------------------------------------------------
// src/items.js lists BRC-420 sources whose type is known: 3D models, images, videos and
// sound. Every parcel has one of them (src/parcels.js says which), and the ones nearest
// you are loaded: a model stands on its parcel, an image or a video is a screen, sound
// is a speaker. Walk on, and the ones left behind are let go. The sources whose type is
// not known are still looked up in the background, for the avatars among them.

const musicId = /^[0-9a-f]{64}i\d+$/.test(params.get('music') || '') ? params.get('music') : GAME.music
// one <video> for every parcel with sound in turn: it plays the one you are standing on
const media = Object.assign(document.createElement('video'), { playsInline: true, crossOrigin: 'anonymous', preload: 'auto' })
media.setAttribute('playsinline', '')
const picture = new THREE.VideoTexture(media)
picture.colorSpace = THREE.SRGBColorSpace
const textures = new THREE.TextureLoader()

/**
 * Make a thing on a parcel solid. A model is solid in its own shape, triangle for
 * triangle, so you can walk into it, onto its floors and up its stairs. A screen, or a
 * model too heavy for that, is a box that avatars walk round.
 */
function block(thing) {
  const holder = thing.holder
  if (thing.item.kind === 'model') {
    holder.updateWorldMatrix(true, true)
    const parts = []
    let points = 0
    holder.traverse((part) => part.isMesh && part.geometry?.attributes.position && (parts.push(part), (points += part.geometry.attributes.position.count)))
    if (points && points < 400_000) {
      const vertices = new Float32Array(points * 3)
      const indices = []
      let at = 0
      for (const part of parts) {
        const position = part.geometry.attributes.position
        const index = part.geometry.index
        for (let i = 0; i < position.count; i++) spot.fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld).toArray(vertices, (at + i) * 3)
        const corners = index ? index.count : position.count
        for (let i = 0; i + 2 < corners; i += 3) indices.push(at + (index ? index.getX(i) : i), at + (index ? index.getX(i + 1) : i + 1), at + (index ? index.getX(i + 2) : i + 2))
        at += position.count
      }
      try {
        if (indices.length) return solid.mesh(vertices, new Uint32Array(indices))
      } catch {} // a shape Rapier will not take is a box instead
    }
  }
  const box = new THREE.Box3().setFromObject(holder)
  return solid.obstacle((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2, (box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2, (box.max.z - box.min.z) / 2)
}
/** Only what is near someone who walks needs to be solid: you, and the avatars round the middle. */
function solidify() {
  if (!solid) return
  for (const thing of items.things()) {
    const p = thing.position
    const near = Math.hypot(p.x - me.x, p.z - me.z) < 260 || Math.hypot(p.x, p.z) < 260
    if (near && !thing.unblock) thing.unblock = block(thing)
    else if (!near && thing.unblock) (thing.unblock(), (thing.unblock = null))
  }
}
/** A sign: a mark, a name and a line under it, drawn as text and nothing else. */
function sign(mark, name, under, color) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 288 })
  const pen = canvas.getContext('2d')
  pen.fillStyle = color
  pen.fillRect(0, 0, 512, 288)
  pen.fillStyle = '#fff'
  pen.textAlign = 'center'
  pen.font = '120px sans-serif'
  pen.fillText(mark, 256, 140)
  pen.font = 'bold 30px sans-serif'
  pen.fillText(name.length > 30 ? name.slice(0, 29) + '…' : name, 256, 205, 480)
  pen.font = '22px sans-serif'
  pen.fillText(under, 256, 250, 480)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
/** A screen standing on a parcel: `wide` metres across, its foot a metre off the roof. */
function screen(texture, wide, tall) {
  // the same face on both sides, so it reads the right way round from wherever you come
  const face = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall), new THREE.MeshBasicMaterial({ map: texture, transparent: true }))
  face.position.set(0, 1 + tall / 2, 0.16)
  const behind = new THREE.Mesh(face.geometry, face.material)
  behind.position.set(0, 1 + tall / 2, -0.16)
  behind.rotation.y = Math.PI
  const back = new THREE.Mesh(new THREE.BoxGeometry(wide + 0.6, tall + 0.6, 0.3), casing)
  back.position.y = 1 + tall / 2
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.3), casing)
  leg.position.y = 0.5
  return { face, group: new THREE.Group().add(back, leg, face, behind), own: [face.geometry, face.material, back.geometry, leg.geometry] }
}
const casing = new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.6 })
/** An image no bigger than a phone can hold hundreds of: 512 across at most. */
function shrink(texture, most = 512) {
  try {
    const { width, height } = texture.image
    if (width && Math.max(width, height) <= most) return texture
    const k = width ? most / Math.max(width, height) : 1
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * k) || most, height: Math.round(height * k) || most })
    canvas.getContext('2d').drawImage(texture.image, 0, 0, canvas.width, canvas.height)
    texture.dispose()
    return new THREE.CanvasTexture(canvas)
  } catch {
    return texture // an image a canvas will not take is shown as it is
  }
}
/** Everything a model or a screen holds on the graphics card, given back. */
function scrap(object) {
  object.traverse((part) => {
    part.geometry?.dispose()
    for (const material of [part.material].flat().filter(Boolean)) {
      for (const value of Object.values(material)) if (value?.isTexture) value.dispose()
      material.dispose()
    }
  })
}
// An item is read from chain once however many parcels have it: READ makes the one
// original, STAND makes what stands on a parcel from it (a copy that shares its shapes
// and pictures), and the original is given back when no parcel near you has it any more.
const READ = {
  async model(item) {
    const { scene } = await loadGLTF('/content/' + item.id)
    return { scene, box: new THREE.Box3().setFromObject(scene), free: () => scrap(scene) }
  },
  async image(item) {
    const texture = shrink(await textures.loadAsync('/content/' + item.id))
    texture.colorSpace = THREE.SRGBColorSpace
    const { width, height } = texture.image
    return { texture, shape: Math.max(0.3, Math.min(3, (width || 1) / (height || 1))), free: () => texture.dispose() }
  },
  async video(item) {
    const texture = sign('▶', item.name, 'video · stand on this parcel to play it', '#3a1d5c')
    return { texture, free: () => texture.dispose() }
  },
  async audio(item) {
    const texture = sign('♪', item.name, 'sound · stand on this parcel to hear it', '#12463f')
    return { texture, free: () => texture.dispose() }
  },
}
const STAND = {
  model(original, span) {
    // a third of the parcel wide, so there is room to walk round it
    const fit = fitToParcel(original.box.min, original.box.max, span * 0.3, span * 0.6)
    const sized = new THREE.Group().add(original.scene.clone())
    sized.scale.setScalar(fit.scale)
    sized.position.set(fit.x, fit.y, fit.z)
    return { group: new THREE.Group().add(sized), own: [] }
  },
  image(original, span) {
    const tall = Math.min(span * 0.22, (span * 0.3) / original.shape)
    return screen(original.texture, tall * original.shape, tall)
  },
  video: (original, span) => screen(original.texture, span * 0.3, span * 0.3 * (9 / 16)),
  audio: (original, span) => screen(original.texture, span * 0.2, span * 0.2 * (9 / 16)),
}
const originals = new Map() // item id -> { ready, uses }
const itemsRoot = new THREE.Group() // everything standing on parcels, so the show can clear the stage
root.add(itemsRoot)
/** Put an item on its parcel. What comes back knows how to take itself away again. */
async function drawItem(item, i) {
  let held = originals.get(item.id)
  if (!held) originals.set(item.id, (held = { ready: READ[item.kind](item), uses: 0 }))
  held.uses++
  const release = () => {
    if (--held.uses > 0 || originals.get(item.id) !== held) return
    originals.delete(item.id)
    held.ready.then((original) => original.free(), () => {})
  }
  const original = await held.ready.catch((err) => {
    release()
    throw err
  })
  const span = layout.slots[i].size * district.cell
  const made = STAND[item.kind](original, span)
  const holder = new THREE.Group().add(made.group)
  holder.position.copy(district.slotTop(i, new THREE.Vector3())).y += 0.01 // clear of the roof it stands on
  // a screen is turned to the middle of the district, square to its parcel so the box round it is thin
  if (made.face) holder.rotation.y = Math.round(Math.atan2(-holder.position.x, -holder.position.z) / (Math.PI / 2)) * (Math.PI / 2)
  itemsRoot.add(holder)
  const place = { id: `item-${i}`, name: `the ${item.name.slice(0, 30)} on parcel ${layout.slots[i].parcelNumber}`, x: holder.position.x + span * 0.2, z: holder.position.z }
  places.push(place) // somewhere for avatars to discover, beside it
  const thing = { item, parcel: i, holder, position: holder.position, face: made.face, sign: original.texture, unblock: null }
  thing.remove = () => {
    itemsRoot.remove(holder)
    thing.unblock?.()
    places.splice(places.indexOf(place), 1)
    for (const mine of made.own) mine.dispose()
    release()
  }
  return thing
}
const items = createParcelItems({
  spots: layout.slots.map((_, i) => district.slotTop(i, new THREE.Vector3())),
  mixed: mixItems(ITEMS, [musicId]),
  start: district.slotAt(me.x, me.z),
  load: drawItem,
  atOnce: 3,
})
// "auto" loads as many as this device draws smoothly: more while frames come fast, fewer when they do not
const auto = { n: 48, hold: 0 }
const itemLimit = () => (S.assets === 'auto' ? Math.round(auto.n) : S.assets === 'all' ? layout.slots.length : Number(S.assets) || 0)
function paceItems(fps) {
  if (S.assets !== 'auto' || !itemsRoot.visible) return
  const now = performance.now()
  if (fps < 28) (auto.n = Math.max(24, auto.n * 0.8)), (auto.hold = now + 20_000)
  else if (fps >= 45 && now > auto.hold && !items.loading) auto.n = Math.min(layout.slots.length, auto.n * 1.2 + 8)
}
const lookups = { started: false, tally: null }
function showItems() {
  const t = lookups.tally
  const here = items.itemOf(district.slotAt(me.x, me.z))
  status.assets =
    `parcel items: ${items.loaded} of ${layout.slots.length} parcels loaded round ${show?.running ? 'the show' : 'you'}${S.assets === 'auto' ? ' (as many as draw smoothly)' : ''}, ${originals.size} different, ${(items.bytes / 1e6).toFixed(1)} MB` +
    (items.loading ? ` · ${items.loading} loading` : '') +
    (items.failed ? ` · ${items.failed} would not load` : '') +
    (here ? ` · you are on parcel ${layout.slots[district.slotAt(me.x, me.z)].parcelNumber}: ${here.kind} "${here.name}"` : '') +
    (t ? ` · other sources: ${t.checked}/${t.total} checked, ${t.avatars} avatars` + (t.unread ? `, ${t.unread} unread` : '') : '')
}
/** Keep the nearest parcels' items loaded: round you, or round what the show is looking at. */
function nearItems() {
  items.near(view.x, view.z, itemLimit())
  showItems()
}
function setAssets() {
  if (itemLimit() && !lookups.started) {
    lookups.started = true
    discoverModels(BRC420_SOURCES, {
      onAvatar: (found) => addType({ key: 1000 + found.index, name: found.name || 'Avatar', source: found.source, model: found.model, textures: found.textures }),
      onProgress: (tally) => (lookups.tally = tally),
    })
  }
  nearItems()
}

// ---- wallet, ownership, names ---------------------------------------------------

async function showAccount(account) {
  if (!account) return (status.wallet = ''), drawHud()
  const short = account.address.slice(0, 8) + '…' + account.address.slice(-4)
  status.wallet = `wallet: ${account.wallet} ${short}`
  drawHud()
  // each of these is read from chain, so each can fail on its own
  const [owner, names] = await Promise.allSettled([ownsBitmap(account.address, bitmapNumber), myNames()])
  const parts = [`wallet: ${account.wallet} ${short}`]
  if (names.status === 'fulfilled' && names.value.length) parts.push(names.value.map((r) => r.name + '.0ns').join(', '))
  parts.push(owner.status === 'rejected' ? 'ownership not checked (chain not reachable)' : owner.value ? `owns ${bitmapNumber}.bitmap` : `does not own ${bitmapNumber}.bitmap`)
  status.wallet = parts.join(' · ')
  drawHud()
}
onAccount(showAccount).catch(() => {}) // the wallet SDK loads on first use: no chain, no wallet line
async function wallet() {
  status.wallet = 'wallet: connecting'
  drawHud()
  try {
    const out = await connectWallet()
    if (out?.redirected) status.wallet = 'wallet: opening your wallet app'
  } catch (err) {
    status.wallet = err.code === 'NO_WALLET' ? 'wallet: no Bitcoin wallet found in this browser' : `wallet: not connected (${why(err)})`
  }
  drawHud()
}

// ---- the show: one button, and everything happens ---------------------------------------------

const showCam = { x: 0, z: 0, heading: 0, pitch: 0.5, far: 10 }
const show = createShow({
  cam: showCam,
  weather,
  district,
  layout,
  span: Math.max(district.size.x, district.size.z),
  S,
  society: () => society,
  models: () => items.things(),
  stage: (on) => (itemsRoot.visible = on),
  set: { population: setPopulation, crowd: setCrowd, balls: setBalls },
  libs: { gsap: libs.gsap, tone: libs.tone, tooloud: libs.tooloud },
  caption: (text) => (($('caption').textContent = text), ($('caption').hidden = !text)),
  facts: () => ({ bitmap: bitmapNumber, parcels: layout.slots.length.toLocaleString('en'), drops: '7,000', crowd: '2,000', net: S.net === 'simulated' ? 'the simulated mesh' : 'Lumamesh' }),
})
function playShow(at) {
  if (!show.running) {
    Object.assign(showCam, { x: me.x, z: me.z, heading: me.heading, pitch: me.pitch, far: me.far })
    show.start()
    remember('show', 1)
  }
  if (Number.isInteger(at)) show.go(at)
  // while the show runs the screen is the show's: no stick, and the test page's inscribe button steps aside
  document.body.classList.add('show')
  openMenu(false)
  drawActs()
}
function stopShow() {
  show.stop()
  remember('show', 0)
  document.body.classList.remove('show')
  setWeather()
  controls?.refresh()
  drawActs()
}
// the show in the menu: one button to play or stop, and every act to jump to
const programme = show.programme()
$('acts').append(
  Object.assign(document.createElement('button'), { id: 'play', onclick: () => (show.running ? stopShow() : playShow()) }),
  ...programme.map((act, i) => {
    const row = Object.assign(document.createElement('button'), { className: 'act', onclick: () => playShow(i) })
    row.append(Object.assign(document.createElement('b'), { textContent: i + 1 }), Object.assign(document.createElement('span'), { textContent: act.name }), Object.assign(document.createElement('small'), { textContent: act.note }))
    return row
  }),
)
function drawActs() {
  $('play').textContent = show.running ? '■  Stop the show' : '▶  Play the show'
  $('explore').textContent = show.running ? 'Explore' : '▶ Show'
  ;[...$('acts').querySelectorAll('.act')].forEach((row, i) => {
    row.classList.toggle('on', i === show.act)
    row.style.setProperty('--done', i === show.act ? Math.round(show.progress() * 100) + '%' : '0%')
  })
}
// where the stack lives: always on screen, and in the menu with a button to copy it. Inside
// a marketplace's preview frame a link cannot open, so the address is there to read as well
for (const link of [$('built'), $('stack').querySelector('a')]) link.href = 'https://' + GAME.repo
$('built').querySelector('u').textContent = GAME.repo
$('stack').querySelector('a').textContent = GAME.repo
$('copy').onclick = () =>
  Promise.resolve()
    .then(() => navigator.clipboard.writeText('https://' + GAME.repo))
    .then(
      () => ($('copy').textContent = 'Copied'),
      () => ($('copy').textContent = 'Could not copy here: press and hold the link'),
    )
// ---- search: a bitmap number, a 0NS name or an inscription id ------------------------------
// A bitmap takes you to that district. A name or an inscription that is a model, an
// image, a video or sound is stood on the parcel you are on, in place of what was there.
// A page or a script is only named, with a link to open it: nothing found is run here.

/**
 * Start again in another district. An inscription is simply opened again with another
 * address. A test page has no address of its own: it was handed over in window.name, so
 * it is handed over again the same way before the address changes.
 */
function travel(number) {
  const to = new URLSearchParams(location.search)
  to.set('bitmap', number)
  to.delete('find')
  if (ord.selfId() === null) window.name = JSON.stringify({ type: 'ordinal-window-name-render', html: pageSource })
  location.replace(location.pathname + '?' + to)
}
/** Stand a found item on the parcel you are on, and step back to its edge to look at it. */
function placeFound(item) {
  if (show.running) stopShow()
  const i = district.slotAt(me.x, me.z)
  if (!items.set(i, item)) return 'but you are off the district, so there is no parcel to put it on'
  const top = district.slotTop(i, new THREE.Vector3())
  const span = layout.slots[i].size * district.cell
  me.x = top.x
  me.z = top.z + span * 0.42
  me.body?.place(me.x, me.z)
  me.lift = 0
  if (S.assets === 0) S.assets = 24 // with parcel items turned off there would be nothing to see
  nearItems()
  return `now on parcel ${layout.slots[i].parcelNumber}, where you stand`
}
const search = createSearch({
  bitmap: bitmapNumber,
  info: (id) => ord.inscription(id),
  read: async (id) => (await fetch('/content/' + id)).text(),
  resolve: resolveName,
  travel,
  place: placeFound,
})
async function find(text) {
  $('found').textContent = 'looking…'
  const result = await search.find(text).catch((err) => ({ ok: false, message: 'the search failed: ' + err.message }))
  $('found').textContent = result.message
  // a link to what could not be shown here; the id is checked hex, and it opens on its own, away from this page
  if (result.open) $('found').append(' · ', Object.assign(document.createElement('a'), { href: result.open, target: '_blank', rel: 'noopener noreferrer', textContent: 'open it' }))
}
$('find').onsubmit = (event) => {
  event.preventDefault()
  $('q').blur()
  find($('q').value)
}
$('look').onclick = () => (openMenu(true), $('drawer').scrollTo(0, 0), $('q').focus())
// typing in a box is not walking
for (const box of [$('q'), $('words')]) for (const type of ['keydown', 'keyup']) box.addEventListener(type, (event) => event.stopPropagation())
if (params.get('find')) (($('q').value = params.get('find')), find(params.get('find')))

// one button, always on screen: leave the show and walk the district as your avatar, or go back to the show
$('explore').onclick = () => (show.running ? (stopShow(), openMenu(false)) : playShow())
drawActs()
// ---- music: an inscription, played as the soundtrack --------------------------------------------

let musicPlayer = null // the music's own <audio>, kept so that a recording can listen to it
const music = createMusic({ id: musicId, loadSynth: libs.tinySynth, makeAudio: (src) => (musicPlayer = new Audio(src)) })
// the music plays everywhere, except on a parcel whose item has sound: there the music
// waits and the parcel is heard, and a video's screen shows its picture
const sound = createParcelSound({
  music,
  media,
  allowed: () => S.sound === 'on',
  onSwitch: () => showPicture(),
})
/** A video's screen shows its picture while it plays, once there is a picture; otherwise its sign. */
function showPicture() {
  for (const thing of items.things()) {
    if (thing.item.kind !== 'video') continue
    const map = thing.item === sound.on && sound.playing && media.videoWidth ? picture : thing.sign
    if (thing.face.material.map === map) continue
    thing.face.material.map = map
    thing.face.material.needsUpdate = true
  }
}
const setMusic = () => sound.refresh()
// sound is only allowed after a press, so the first press anywhere starts it
addEventListener('pointerdown', () => {
  show.unmute()
  sound.refresh()
})
setWeather()

// ---- recording: the picture and the sound, to a video file --------------------------------------
// Only in this fork. One button: press to start, press to stop, then save or share the
// video. The picture is the canvas alone, so nothing laid over it is in the video.

const mix = { context: null, out: null, heard: new Set() }
/** The sound to record: the music, the parcel you stand on and the show's rain and thunder, mixed into one track. */
function recordedSound() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) return []
  mix.context ||= new Context()
  mix.out ||= mix.context.createMediaStreamDestination()
  mix.context.resume?.()
  // an element can be handed to a mixer only once, and from then on is heard through it
  for (const element of [musicPlayer, media]) {
    if (!element || mix.heard.has(element)) continue
    mix.heard.add(element)
    const source = mix.context.createMediaElementSource(element)
    source.connect(mix.context.destination)
    source.connect(mix.out)
  }
  // Tone.js has a context of its own: its sound comes across as a stream
  const Tone = show.tone()
  if (Tone && !mix.heard.has(Tone)) {
    try {
      const raw = Tone.getContext().rawContext
      const tap = raw.createMediaStreamDestination()
      Tone.getDestination().connect(tap)
      mix.context.createMediaStreamSource(tap.stream).connect(mix.out)
      mix.heard.add(Tone)
    } catch {} // the show's rain and thunder are then left out of the recording
  }
  return mix.out.stream.getAudioTracks()
}
let recorder = null
let video = null // the last recording: { file, url }
$('rec').onclick = async () => {
  if (recorder?.recording) {
    const made = await recorder.stop()
    $('rec').classList.remove('on')
    $('rec').textContent = '● Rec'
    if (!made?.blob.size) return void (status.record = 'recording: nothing was recorded')
    if (video) URL.revokeObjectURL(video.url)
    video = { file: new File([made.blob], made.name, { type: made.type }), url: URL.createObjectURL(made.blob) }
    $('saved').textContent = `Save video · ${clockText(made.seconds)} · ${(made.blob.size / 1e6).toFixed(1)} MB`
    $('saved').hidden = false
    status.record = `recording: ${made.name} is ready`
    return
  }
  recorder = createRecorder({ canvas: game.renderer.domElement, sound: recordedSound, name: `${GAME.name}-${bitmapNumber}` })
  if (!recorder.start()) return void (status.record = 'recording: ' + recorder.note)
  $('saved').hidden = true
  $('rec').classList.add('on')
  status.record = 'recording'
}
// a phone's share sheet saves it to the camera roll or posts it; anywhere else it is a download
$('saved').onclick = async () => {
  if (!video) return
  if (navigator.canShare?.({ files: [video.file] })) {
    try {
      return await navigator.share({ files: [video.file], title: GAME.title })
    } catch (err) {
      if (err.name === 'AbortError') return // the sheet was closed
    }
  }
  Object.assign(document.createElement('a'), { href: video.url, download: video.file.name }).click()
}

// ---- controls: lil-gui from chain, in a panel that drops down from Menu ----------------------

// The screen is left clear: the figures, the controls, what is being said, the box to
// speak in and an avatar's mind are all in the menu. Only the stick stays out.
let menuNote = '' // the one thing shown outside the menu: how far a change that takes time has got
function openMenu(open = !$('drawer').hidden) {
  $('drawer').hidden = !open
  $('menu').textContent = (open ? 'Menu ▴' : 'Menu ▾') + (menuNote ? ' · ' + menuNote : '')
}
function note(text) {
  menuNote = text
  openMenu()
}
$('menu').onclick = () => openMenu($('drawer').hidden)
const controls = await createControls($('panel'), libs.lilGui, remember)
{
  const sim = controls.folder('Simulation')
  sim.action('Start', () => (society ? society.resume() : setPopulation(S.avatars || GAME.avatars)))
  sim.action('Pause', () => society?.pause())
  sim.action('Stop: all avatars leave', stopSociety)
  sim.range('Avatars', S, 'avatars', 0, MOST, 1, setPopulation)
  sim.choice('Mind', S, 'mind', MINDS, applyMind)
  sim.range('Social activity', S, 'social', 0, 1, 0.05, applyMind)
  sim.range('Conversation', S, 'talk', 0, 1, 0.05, applyMind)
  sim.choice('Network', S, 'net', ['LumaMesh', 'simulated'], async () => (await stopSociety(), setPopulation(S.avatars)))
  sim.action('Spawn all avatar types', spawnAllTypes)
  const world = controls.folder('Stress and world', false)
  world.choice('Bots', S, 'crowd', [0, 200, 1000, 2000, 5000], setCrowd)
  world.choice('Physics balls', S, 'balls', [0, 200, 1000], setBalls)
  world.choice('Boxes', S, 'boxes', [0, 20000, 100000], setBoxes)
  world.choice('Parcel items', S, 'assets', ['auto', 0, 24, 100, 400, 'all'], setAssets)
  world.choice('Renderer', S, 'gpu', ['webgl', 'webgpu'], useRenderer)
  world.choice('Your speed m/s', S, 'speed', [8, 40, 200], () => (S.speed = Number(S.speed)))
  world.choice('Weather', S, 'weather', Object.keys(SKIES), setWeather)
  world.choice('Sound', S, 'sound', ['on', 'off'], setMusic)
  world.range('Hour of the day', S, 'hour', 0, 24, 0.5, setWeather)
  controls.folder('Wallet', false).action('Connect wallet', wallet)
}

setBoxes(S.boxes)
setCrowd(S.crowd)
setAssets()
setPopulation(S.avatars)
if (params.get('show') !== '0') playShow() // the show plays by itself; ?show=0, or stopping it, keeps it off

// ---- loop -----------------------------------------------------------------------

let frames = 0
let frameMs = 0
let since = performance.now()
let panelAt = 0
let drawn = { calls: 0, triangles: 0 }

// fixed 60 times a second: movement and the society's thinking go here
function update(dt) {
  if (!ready) return
  // anyone a ball has just hit is carried back a step, through the same solid world they walk in
  for (const who of [me, ...(society?.agents || [])]) {
    if (!who.shove) continue
    const at = who.body ? who.body.move(who.shove.x * dt, who.shove.z * dt) : { x: who.x + who.shove.x * dt, z: who.z + who.shove.z * dt }
    if (who.body) who.lift = at.y - district.heightAt(at.x, at.z)
    who.x = at.x
    who.z = at.z
    who.shove.x *= 0.88
    who.shove.z *= 0.88
    if (Math.hypot(who.shove.x, who.shove.z) < 0.2) who.shove = null
  }
  const { x, y } = input.move
  const dx = (x * Math.cos(me.heading) - y * Math.sin(me.heading)) * S.speed * dt
  const dz = -(x * Math.sin(me.heading) + y * Math.cos(me.heading)) * S.speed * dt
  me.speed = Math.hypot(dx, dz) / dt
  if (me.body) {
    const at = me.body.move(dx, dz)
    me.lift = at.y - district.heightAt(at.x, at.z) // on a model's floor or stair
    me.x = at.x
    me.z = at.z
    if (at.met) bump(at.x, at.z, me.avatar, avatars.list.get(at.met))
  } else (me.x += dx), (me.z += dz)
  const state = { x: me.x, y: district.heightAt(me.x, me.z) + me.lift, z: me.z, h: Math.round((me.heading + Math.PI) * 100) / 100 }
  room?.setState(state)
  labRoom?.setState(state)
  crowd?.room.setState(state)
  society?.tick(dt)
  if (balls) rainBalls(dt)
  solid?.step((tag, push) => {
    // a bot: it squashes and hops. You or an avatar: a hop, a ring, and knocked back a step
    if (typeof tag === 'number') return void (crowd && crowd.pop[tag] <= 0 && ((crowd.pop[tag] = 0.5), bumps++))
    const hit = tag === 'me' ? me : society?.agents.find((a) => a.id === tag)
    if (!hit) return
    bump(hit.x, hit.z, avatars.list.get(tag))
    hit.shove = { x: push.x * 5, z: push.z * 5 }
  })
}

// once per drawn frame: the camera, and everyone where they now are
function frame(alpha, dt) {
  if (!ready) return
  const began = performance.now()
  // the camera swings round you, or during the show round whatever the show is on:
  // left-right, up-down, and in and out
  show.soundtrack = music.playing || sound.playing
  show.update(dt)
  view = show.running ? showCam : me
  const turn = input.orbit()
  view.heading -= turn.dx * 0.006
  view.pitch = Math.max(0.06, Math.min(1.45, view.pitch + turn.dy * 0.005))
  view.far = Math.max(2.5, Math.min(show.running ? 30000 : 150, view.far * turn.zoom))
  const y = district.heightAt(view.x, view.z) + (view === me ? me.lift : 0) + 1.4
  const flat = Math.cos(view.pitch) * view.far
  game.camera.position.set(view.x + Math.sin(view.heading) * flat, y + Math.sin(view.pitch) * view.far, view.z + Math.cos(view.heading) * flat)
  game.camera.lookAt(view.x, y, view.z)
  weather.update(dt, view)
  me.avatar.pose(me.x, me.z, me.heading + Math.PI, me.speed, dt, true, me.lift)

  if (room) {
    drawPeers(room, dt)
    for (const avatar of avatars.list.values()) if (avatar.room === room && !room.peers.has(avatar.peer)) avatar.remove()
    if (!status.players.startsWith(room.peers.size + ' ')) showPlayers()
  }
  if (society) {
    // this page's own avatars are drawn where they are; anyone else in the room, where the network says
    const mine = new Set(society.agents.map((a) => a.id))
    for (const agent of society.agents) avatars.list.get(agent.id)?.pose(agent.x, agent.z, agent.heading, society.running ? agent.speed : 0, dt, near(agent.x, agent.z), agent.lift || 0)
    drawPeers(labRoom, dt, mine)
    for (const avatar of avatars.list.values()) if (avatar.room === labRoom && !labRoom.peers.has(avatar.peer)) avatar.remove()
  }

  if (crowd) {
    let i = 0
    let lent = 0
    crowd.look?.begin()
    for (const peer of crowd.room.peers.values()) {
      const s = peer.sample()
      if (!s) {
        // a bot not heard from yet is parked out of sight: the instance count stays fixed
        crowd.mesh.setMatrixAt(i++, matrix.makeTranslation(0, -1000, 0))
        continue
      }
      const ground = district.heightAt(s.x, s.z)
      // near the camera while balls are about, it is lent a body for them to bounce off
      if (balls && lent < balls.ghosts.n && Math.abs(s.x - view.x) < 45 && Math.abs(s.z - view.z) < 45) balls.ghosts.put(lent++, i, s.x, s.z)
      // it faces the way it last moved
      const o = i * 3
      const stepped = Math.hypot(s.x - crowd.was[o], s.z - crowd.was[o + 1])
      if (stepped > 0.05) (crowd.was[o + 2] = Math.atan2(s.x - crowd.was[o], s.z - crowd.was[o + 1])), (crowd.was[o] = s.x), (crowd.was[o + 1] = s.z), (crowd.gone[i] += stepped)
      // walked into: it squashes and hops
      if (crowd.pop[i] <= 0 && Math.abs(s.x - me.x) < 0.6 && Math.abs(s.z - me.z) < 0.6) (crowd.pop[i] = 0.5), bump(s.x, s.z, me.avatar)
      const k = crowd.pop[i] > 0 ? Math.sin((Math.max((crowd.pop[i] -= dt), 0) / 0.5) * Math.PI) : 0
      // an Alex, once the model has arrived; a capsule only until then
      // how far through its stride it is comes from how far it has walked: a stride is 1.8 m
      if (crowd.look?.put(i, s.x, ground + 0.7 * k, s.z, crowd.was[o + 2], (crowd.gone[i] / 1.8 + i * 0.137) % 1)) crowd.mesh.setMatrixAt(i++, matrix.makeTranslation(0, -1000, 0))
      else crowd.mesh.setMatrixAt(i++, matrix.makeScale(1 + 0.45 * k, 1 - 0.35 * k, 1 + 0.45 * k).setPosition(s.x, ground + 0.7 * k, s.z))
    }
    crowd.look?.end()
    balls?.ghosts.used(lent)
    crowd.mesh.instanceMatrix.needsUpdate = true
  }
  if (balls) {
    balls.bodies.forEach((body, i) => {
      const t = body.translation()
      balls.mesh.setMatrixAt(i, matrix.makeTranslation(t.x, t.y, t.z))
    })
    balls.mesh.instanceMatrix.needsUpdate = true
  }
  for (const ring of rings) {
    if (ring.age >= 1) continue
    ring.age += dt / 0.6
    ring.mesh.scale.setScalar(0.6 + ring.age * 3)
    ring.mesh.material.opacity = Math.max(0, 1 - ring.age)
    ring.mesh.visible = ring.age < 1
  }

  // the renderer's counts for this frame exist only once it has drawn, which is after this function
  const renderer = game.renderer
  setTimeout(() => {
    const info = renderer.info.render
    drawn = { calls: info.drawCalls ?? info.calls, triangles: info.triangles }
  })
  frames++
  const now = performance.now()
  frameMs += now - began
  if (now - panelAt > 500) {
    panelAt = now
    drawInspector()
    // the items round where the camera is; and the sound of the parcel you yourself stand on
    nearItems()
    solidify()
    if (recorder?.recording) $('rec').textContent = '■ ' + clockText(recorder.seconds())
    const under = show.running ? undefined : items.on(district.slotAt(me.x, me.z))
    sound.stand(under?.item)
    showPicture()
    lines($('feed'), feed)
    if (show.running && !$('drawer').hidden) drawActs()
  }
  if (now - since < 1000) return
  const secs = (now - since) / 1000
  // drawing and network are measured apart: frames and frame time here, messages and thinking time below
  paceItems(frames / secs)
  status.perf = ` · ${Math.round(frames / secs)} fps · ${drawn.calls} draws · ${short(drawn.triangles)} triangles · code ${(frameMs / frames).toFixed(1)} ms`
  if (society) {
    const t = society.traffic
    status.net =
      `network: ${S.net === 'simulated' ? 'SIMULATED mesh' : 'Lumamesh'} · ${society.agents.length} avatars${society.running ? '' : ' (paused)'} · ` +
      `${Math.round(t.rate.state)} state + ${t.rate.chat.toFixed(1)} talk /s · ${t.dropped} refused · thinking ${t.ms.toFixed(1)} ms/s · ${avatars.types.size} avatar types (${found.checked}/${found.total} checked)`
    // anything that is not as it should be, said once, plainly
    status.note = [
      status.netNote && `${status.netNote} running on the simulated mesh`,
      found.unread && `${found.unread} avatar candidates could not be read from chain`,
      avatars.rig && `Alex has ${avatars.rig}`,
      sound.note || music.note,
      show.running && 'show: ' + Object.entries(show.using).map(([name, ok]) => `${name} ${ok ? 'loaded' : 'could not be read from chain'}`).join(' · '),
      // anything that would not load, with the loader's own reason, so a screenshot says what went wrong
      ...[...avatars.problems].slice(0, 3).map(([what, reason]) => `could not load ${what}: ${reason}`.slice(0, 150)),
      S.mind === MINDS[2] && !globalThis.NEXUS_LLM && 'no language model is set, so avatars use their own minds',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (crowd) {
    const got = crowd.sim.counters.deliveries
    status.crowd = `${crowd.about} · ${short((got - crowd.last) / secs)} packets /s`
    crowd.last = got
  }
  if (solid) status.physics = 'physics: solid' + (balls ? ` · ${balls.n} balls` : '') + (bumps ? ` · ${bumps} collisions` : '')
  frames = 0
  frameMs = 0
  since = now
  drawHud()
}

// a handle for the browser console: NEXUS_LAB.society.agents, NEXUS_LAB.select(agent),
// NEXUS_LAB.items.itemOf(parcel index), NEXUS_LAB.go(x, z, heading) to stand somewhere at once
globalThis.NEXUS_LAB = {
  items,
  district,
  go(x, z, heading = me.heading) {
    me.x = x
    me.z = z
    me.heading = heading
    me.body?.place(x, z)
    me.lift = 0
  },
  get society() {
    return society
  },
  select,
  /** Where you are and how the camera sits. */
  get view() {
    return { x: me.x, z: me.z, lift: me.lift, yaw: me.heading, pitch: me.pitch, far: me.far }
  },
}

ready = true
