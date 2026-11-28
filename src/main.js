// Nexus Stack Showcase: one page that uses each part of the stack, so you can see
// what it does and how far it goes on your device. Everything loads from chain
// through the stack's own loaders, exactly as in any game built on it.
//
//   three.js        the district, drawn as one instanced mesh
//   Bitmap SDK      the district's layout, and whether your wallet owns it
//   Lumamesh        a real room: anyone else with this page open walks beside you (orange)
//   wallet, 0NS     Connect wallet, then your address and your .0ns names
//   Rapier          Physics: balls dropped on the district
//   three/webgpu    the WebGPU renderer
//   BRC-420         Assets: real 3D models from BRC-420 deploys, stood on the parcels
//   crowd           SIMULATED players (white), to load the multiplayer and drawing
//                   code without needing a thousand people. See src/sim/.
//
// The buttons change a setting where you stand: the page is never reloaded. The
// same settings can be given in the address, to start with them or share them:
//   ?bitmap=840000  which district        ?nick=alice    the name other players see
//   ?crowd=1000     simulated players     ?balls=500     physics balls
//   ?boxes=20000    extra boxes to draw   ?gpu=webgpu    the WebGPU renderer
//   ?assets=50      parcels given a BRC-420 model

import * as THREE from 'three'
import { createEngine, createInput, loadDistrict, buildDistrict, joinRoom, loadRapier, loadGLTF, ownsBitmap, connectWallet, onAccount, myNames } from './stack/index.js'
import { BRC420_SOURCES, findModels, fitToParcel } from './brc420.js'
import { createSimMesh } from './sim/mesh.js'
import { addBots } from './sim/bots.js'
import { GAME } from './config.js'

const params = new URLSearchParams(location.search)
const count = (key, fallback) => Math.max(0, Math.floor(Number(params.get(key) ?? fallback)) || 0)
const bitmapNumber = Number(params.get('bitmap') ?? GAME.bitmap)
const nick = params.get('nick') || 'player-' + Math.random().toString(36).slice(2, 6)

document.title = GAME.title
const hud = document.getElementById('hud')
const status = { district: 'loading', players: 'offline', renderer: 'WebGL', perf: '', wallet: '', crowd: '', physics: '', assets: '' }
/** A short reason for the HUD: a loader's own error names a long address. */
const why = (err) => (/dynamically imported module|^ord /.test(err.message) ? 'could not be read from chain' : err.message)
const drawHud = () =>
  (hud.textContent = [`${bitmapNumber}.bitmap · ${status.district} · ${status.players}`, status.renderer + status.perf, status.crowd, status.physics, status.assets, status.wallet]
    .filter(Boolean)
    .join('\n'))
drawHud()

// ---- renderer: WebGL, or three's WebGPU renderer from chain -------------------
// Changing renderer makes a new engine and moves the scene across to it.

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
  const next = createEngine({ parent: document.getElementById('app'), ...(renderer ? { renderer } : {}) })
  if (game) {
    for (const child of [...game.scene.children]) next.scene.add(child)
    input.dispose()
    game.dispose()
  }
  game = next
  input = createInput(game.renderer.domElement)
  game.add(loop)
  game.start()
  status.renderer = label
  drawHud()
  return renderer ? 'webgpu' : 'webgl'
}

// ---- controls -------------------------------------------------------------------

const panel = document.getElementById('panel')
function button(label, onClick) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = () => onClick(b)
  panel.appendChild(b)
  return b
}
/** Keep the setting in the address, so the link opens the page as it is now. */
function remember(key, value) {
  params.set(key, value)
  try {
    history.replaceState(null, '', '?' + params)
  } catch {} // a sandboxed frame may refuse: the setting still applies
}
/** A button that steps a setting through its values, applying each one in place. */
function cycle(name, key, first, values, apply) {
  let current = first
  let busy = false
  const label = (v) => `${name}: ${v === 0 ? 'off' : v}`
  const b = button(label(current), async () => {
    if (busy) return
    busy = true
    const next = values[(values.indexOf(current) + 1) % values.length]
    b.textContent = `${name}: …`
    current = (await apply(next)) ?? next
    remember(key, current)
    b.textContent = label(current)
    busy = false
  })
}

// ---- world: one box per transaction in the block ------------------------------

const firstRenderer = await useRenderer(params.get('gpu'))

// in an inscription this throws if the chain cannot be read: say so on screen
const layout = await loadDistrict(bitmapNumber).catch((err) => {
  status.district = `cannot read this district from chain (${err.message})`
  drawHud()
  throw err
})
const district = buildDistrict(layout)
status.district = layout.standIn ? 'STAND-IN LAYOUT (no ord server)' : `${layout.slots.length} parcels`
drawHud()

const sun = new THREE.DirectionalLight(0xffe2b8, 1.7)
sun.position.set(0.6, 1.2, 0.4)
game.scene.add(district.mesh, sun, new THREE.HemisphereLight(0xbfd4ff, 0x1a1208, 0.6))

const matrix = new THREE.Matrix4()
/** One draw call for any number of copies of a shape. */
function instanced(geometry, color, n) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color }), n)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  game.scene.add(mesh)
  return mesh
}
function discard(mesh, keepGeometry) {
  game.scene.remove(mesh)
  if (!keepGeometry) mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose?.()
}

// ---- extra boxes: load for the GPU ----------------------------------------------

let boxes = null
function setBoxes(n) {
  if (boxes) discard(boxes)
  boxes = null
  if (!n) return
  boxes = instanced(new THREE.BoxGeometry(1, 1, 1), 0x3a6ea5, n)
  const side = Math.ceil(Math.sqrt(n))
  for (let i = 0; i < n; i++) {
    const h = 1 + ((i * 2654435761) % 7)
    boxes.setMatrixAt(i, matrix.makeScale(0.8, h, 0.8).setPosition(((i % side) - side / 2) * 1.6, h / 2, district.size.z / 2 + 6 + Math.floor(i / side) * 1.6))
  }
}

// ---- players: real ones over Lumamesh -----------------------------------------

const shape = new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(0, 0.63, 0)
function addAvatar(color) {
  const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color }))
  game.scene.add(mesh)
  return mesh
}
const player = addAvatar(0xf7931a)
const others = new Map() // peer id -> mesh

let room = null
const showPlayers = () => {
  const n = room.peers.size
  status.players = n === 1 ? '1 other player here' : `${n} other players here`
  drawHud()
}
joinRoom(`${GAME.name}-${bitmapNumber}`, { nick })
  .then((joined) => {
    room = joined
    showPlayers()
  })
  .catch((err) => console.warn('[net] single player:', err.message))

// ---- players: a simulated crowd -------------------------------------------------
// The same joinRoom(), over a simulated mesh instead of Lumamesh: each bot holds a
// few links and messages are passed on, as in a large real room. Nothing is sent.

let crowd = null
async function setCrowd(n) {
  if (crowd) {
    crowd.bots.stop()
    crowd.room.leave()
    discard(crowd.mesh, true) // the capsule shape is shared with the real players
  }
  crowd = null
  status.crowd = ''
  if (!n) return
  const sim = createSimMesh({ degree: 6 })
  const simRoom = await joinRoom('crowd', { nick, mesh: sim })
  const bots = addBots(sim, simRoom.roomId, n, { area: Math.min(district.size.x, district.size.z) })
  const net = sim.stats(simRoom.roomId)
  crowd = { sim, room: simRoom, bots, mesh: instanced(shape, 0xffffff, n), last: 0, about: `crowd: ${n} simulated · about ${net.linksPerMember.toFixed(0)} links each · ${net.hopsMax} hops across` }
  status.crowd = crowd.about
}

// ---- physics: Rapier from chain -------------------------------------------------

let physics = null
async function setBalls(n) {
  if (physics) {
    discard(physics.mesh)
    physics.world.free()
  }
  physics = null
  status.physics = ''
  if (!n) return
  status.physics = 'physics: loading Rapier from chain'
  drawHud()
  let RAPIER
  try {
    RAPIER = await loadRapier()
  } catch (err) {
    status.physics = `physics: Rapier ${why(err)}`
    return 0
  }
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  world.createCollider(RAPIER.ColliderDesc.cuboid(district.size.x, 0.5, district.size.z).setTranslation(0, -0.5, 0))
  const bodies = []
  const side = Math.ceil(Math.cbrt(n))
  for (let i = 0; i < n; i++) {
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(((i % side) - side / 2) * 1.2, 12 + Math.floor(i / (side * side)) * 1.2, ((Math.floor(i / side) % side) - side / 2) * 1.2),
    )
    world.createCollider(RAPIER.ColliderDesc.ball(0.45).setRestitution(0.5), body)
    bodies.push(body)
  }
  physics = { world, bodies, n, mesh: instanced(new THREE.SphereGeometry(0.45, 12, 8), 0x7fd18b, n), ms: 0, steps: 0 }
  status.physics = `physics: ${n} balls`
}

// ---- BRC-420 models on the parcels -----------------------------------------------
// Each deploy's source inscription, which is the asset itself, drawn from
// /content/<source id>. The chain says which sources are models: see src/brc420.js.

const assets = { found: null, loaded: new Map(), placed: [], run: 0 }
async function setAssets(n) {
  const run = ++assets.run
  for (const holder of assets.placed) game.scene.remove(holder)
  assets.placed = []
  status.assets = ''
  if (!n) return
  status.assets = `assets: reading ${BRC420_SOURCES.length} BRC-420 sources from chain`
  drawHud()
  const { models, skipped } = (assets.found ??= await findModels(BRC420_SOURCES))
  if (run !== assets.run) return
  if (!models.length) {
    const unread = skipped.unread === BRC420_SOURCES.length
    if (unread) assets.found = null // ask again next time
    status.assets = unread ? 'assets: the BRC-420 sources could not be read from chain' : `assets: none of the ${BRC420_SOURCES.length} listed BRC-420 sources is a glTF model`
    return 0
  }

  // the parcels nearest the middle, where the player starts, shared out among the models
  const top = new THREE.Vector3()
  const parcels = layout.slots
    .map((slot, i) => ({ i, span: slot.size * district.cell, far: district.slotTop(i, top).setY(0).length() }))
    .sort((a, b) => a.far - b.far)
    .slice(0, n)
  const wanted = models.slice(0, parcels.length)
  const box = new THREE.Box3()
  let bytes = 0
  let failed = 0
  const report = (loading) =>
    (status.assets =
      `assets: ${assets.placed.length} parcels with a BRC-420 model · ${wanted.length - failed} models, ${(bytes / 1e6).toFixed(1)} MB from chain` +
      (loading ? ` · loading ${loading}` : '') +
      (failed ? ` · ${failed} did not load` : '') +
      (skipped.notModel ? ` · ${skipped.notModel} of ${BRC420_SOURCES.length} listed sources are not models` : ''))

  // one model at a time: each is a large read
  for (let m = 0; m < wanted.length; m++) {
    const model = wanted[m]
    report(model.name)
    drawHud()
    let scene = assets.loaded.get(model.id)
    try {
      scene ??= (await loadGLTF('/content/' + model.id)).scene
    } catch {
      failed++
      continue
    }
    if (run !== assets.run) return
    assets.loaded.set(model.id, scene)
    bytes += model.bytes
    box.setFromObject(scene)
    // this model on every parcel that falls to it
    for (let p = m; p < parcels.length; p += wanted.length) {
      const { i, span } = parcels[p]
      const fit = fitToParcel(box.min, box.max, span * 0.8, Math.max(2, span * 1.5))
      const inner = new THREE.Group().add(scene.clone(true))
      inner.scale.setScalar(fit.scale)
      inner.position.set(fit.x, fit.y, fit.z)
      const holder = new THREE.Group().add(inner)
      holder.position.copy(district.slotTop(i, top)).y += 0.01 // clear of the roof it stands on
      game.scene.add(holder)
      assets.placed.push(holder)
    }
  }
  report()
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
  if (owner.status === 'fulfilled' && owner.value) player.material.color.set(0xffd54a) // the owner walks in gold
  drawHud()
}
onAccount(showAccount).catch(() => {}) // the wallet SDK loads on first use: no chain, no wallet line

button('Connect wallet', async () => {
  status.wallet = 'wallet: connecting'
  drawHud()
  try {
    const out = await connectWallet()
    if (out?.redirected) status.wallet = 'wallet: opening your wallet app'
  } catch (err) {
    status.wallet = err.code === 'NO_WALLET' ? 'wallet: no Bitcoin wallet found in this browser' : `wallet: not connected (${why(err)})`
  }
  drawHud()
})
cycle('Crowd', 'crowd', count('crowd', GAME.crowd), [0, 200, 1000, 2000], setCrowd)
cycle('Physics', 'balls', count('balls', 0), [0, 200, 1000], setBalls)
cycle('Boxes', 'boxes', count('boxes', 0), [0, 20000, 100000], setBoxes)
cycle('Assets', 'assets', count('assets', 0), [0, 10, 50, 200], setAssets)
cycle('Renderer', 'gpu', firstRenderer, ['webgl', 'webgpu'], useRenderer)

setBoxes(count('boxes', 0))
await setCrowd(count('crowd', GAME.crowd))
setBalls(count('balls', 0)).then(drawHud)
setAssets(count('assets', 0)).then(drawHud)
drawHud()

// ---- loop -----------------------------------------------------------------------

const SPEED = 8
let yaw = Math.PI / 4
let frames = 0
let since = performance.now()
let drawn = { calls: 0, triangles: 0 }

// fixed 60 times a second: movement and game rules go here
function update(dt) {
  if (!ready) return
  const { x, y } = input.move
  player.position.x += (x * Math.cos(yaw) - y * Math.sin(yaw)) * SPEED * dt
  player.position.z -= (x * Math.sin(yaw) + y * Math.cos(yaw)) * SPEED * dt
  player.position.y = district.heightAt(player.position.x, player.position.z)
  const state = { x: player.position.x, y: player.position.y, z: player.position.z }
  room?.setState(state)
  crowd?.room.setState(state)
  if (physics) {
    const t = performance.now()
    physics.world.step()
    physics.ms += performance.now() - t
    physics.steps++
  }
}

// once per drawn frame: camera and other players
function frame() {
  if (!ready) return
  yaw -= input.look().dx * 0.005
  const p = player.position
  game.camera.position.set(p.x + Math.sin(yaw) * 9, p.y + 6, p.z + Math.cos(yaw) * 9)
  game.camera.lookAt(p.x, p.y + 1, p.z)

  if (room) {
    for (const peer of room.peers.values()) {
      const state = peer.sample()
      if (!state) continue
      if (!others.has(peer.id)) others.set(peer.id, addAvatar(0xf7931a))
      others.get(peer.id).position.set(state.x, state.y, state.z)
    }
    for (const [id, mesh] of others)
      if (!room.peers.has(id)) {
        game.scene.remove(mesh)
        others.delete(id)
      }
    if (!status.players.startsWith(room.peers.size + ' ')) showPlayers()
  }

  if (crowd) {
    let i = 0
    for (const peer of crowd.room.peers.values()) {
      const s = peer.sample()
      // a bot not heard from yet is parked out of sight: the instance count stays fixed
      crowd.mesh.setMatrixAt(i++, s ? matrix.makeTranslation(s.x, district.heightAt(s.x, s.z), s.z) : matrix.makeTranslation(0, -1000, 0))
    }
    crowd.mesh.instanceMatrix.needsUpdate = true
  }
  if (physics) {
    physics.bodies.forEach((body, i) => {
      const t = body.translation()
      physics.mesh.setMatrixAt(i, matrix.makeTranslation(t.x, t.y, t.z))
    })
    physics.mesh.instanceMatrix.needsUpdate = true
  }

  // the renderer's counts for this frame exist only once it has drawn, which is after this function
  const renderer = game.renderer
  setTimeout(() => {
    const info = renderer.info.render
    drawn = { calls: info.drawCalls ?? info.calls, triangles: info.triangles }
  })
  frames++
  const now = performance.now()
  if (now - since < 1000) return
  const secs = (now - since) / 1000
  status.perf = ` · ${Math.round(frames / secs)} fps · ${drawn.calls} draw calls · ${drawn.triangles.toLocaleString()} triangles`
  if (crowd) {
    const got = crowd.sim.counters.deliveries
    status.crowd = `${crowd.about} · ${Math.round((got - crowd.last) / secs).toLocaleString()} packets in /s`
    crowd.last = got
  }
  if (physics?.steps) {
    status.physics = `physics: ${physics.n} balls · ${(physics.ms / physics.steps).toFixed(1)} ms a step`
    physics.ms = physics.steps = 0
  }
  frames = 0
  since = now
  drawHud()
}

ready = true
