// What an avatar looks like: the Alex model from chain, in the skin of its type,
// with a name over its head that turns into a speech bubble when it talks.
//
// One model is loaded once. Every avatar is a copy that shares its geometry, and
// avatars of one type share their materials and texture. If the model cannot be
// read from chain, avatars are capsules coloured by type, and everything else works.

import * as THREE from 'three'
import { ord } from '../stack/ord.js'
import { ALEX_MODEL, ALEX_SKIN } from './registry.js'

const ID = /[0-9a-f]{64}i\d+/g
const TALL = 1.75 // metres

/**
 * Work out which candidates really are Alex avatars, from chain, reading their
 * content as text only: nothing from an inscription is ever run. A candidate is
 * accepted only if its content names the exact Alex model. Its skin is the first
 * image it names. Stops after `max` accepted or `budget` candidates looked at, and
 * can be called again with `from` to carry on.
 *
 *   const { types, next, rejected, unread } = await findAvatarTypes(AVATAR_CANDIDATES)
 *   types  [{ name, source, skin }]
 */
export async function findAvatarTypes(candidates, { from = 0, max = 8, budget = 16, read = ord.inscription, text = (id) => fetch('/content/' + id).then((r) => (r.ok ? r.text() : Promise.reject(new Error('ord ' + r.status)))), wait = 120 } = {}) {
  const types = []
  let rejected = 0
  let unread = 0
  let i = from
  for (; i < candidates.length && types.length < max && i - from < budget; i++) {
    const [name, source] = candidates[i]
    try {
      const info = await read(source)
      if (info.content_length > 300_000 || !/^(text\/|application\/json)/.test(info.content_type || '')) {
        rejected++
        continue
      }
      const body = await text(source)
      if (!body.includes(ALEX_MODEL)) {
        rejected++
        continue
      }
      let skin = null
      const named = [...new Set(body.match(ID) || [])].filter((id) => id !== ALEX_MODEL && id !== source).slice(0, 6)
      for (const id of named) {
        const ref = await read(id).catch(() => null)
        if (ref && /^image\//.test(ref.content_type || '')) {
          skin = id
          break
        }
      }
      types.push({ name, source, skin })
    } catch {
      unread++
    }
    if (wait) await new Promise((done) => setTimeout(done, wait)) // gently: an ord server allows only so many reads a minute
  }
  return { types, next: i, rejected, unread }
}

/** A copy of a rigged model with its own skeleton, sharing geometry with the original. */
function copyRigged(source) {
  const copy = source.clone(true)
  const pairs = new Map()
  const walk = (a, b) => {
    pairs.set(a, b)
    a.children.forEach((child, i) => walk(child, b.children[i]))
  }
  walk(source, copy)
  for (const [from, to] of pairs) {
    if (!from.isSkinnedMesh) continue
    to.skeleton = from.skeleton.clone()
    to.skeleton.bones = from.skeleton.bones.map((bone) => pairs.get(bone))
    to.bind(to.skeleton, from.bindMatrix)
  }
  return copy
}

function label() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 128
  const texture = new THREE.CanvasTexture(canvas)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.scale.set(2.4, 0.6, 1)
  sprite.position.y = TALL + 0.5
  const draw = (text, speaking) => {
    const g = canvas.getContext('2d')
    g.clearRect(0, 0, 512, 128)
    g.font = (speaking ? '500 30px' : '600 38px') + ' system-ui, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    // a long line is cut to two rows
    const words = text.split(' ')
    const rows = ['']
    for (const word of words) {
      if (g.measureText(rows[rows.length - 1] + ' ' + word).width > 480 && rows.length < 2) rows.push(word)
      else rows[rows.length - 1] += (rows[rows.length - 1] ? ' ' : '') + word
    }
    if (speaking) {
      g.fillStyle = 'rgba(10,14,24,.82)'
      g.beginPath()
      g.roundRect(4, 64 - rows.length * 22 - 6, 504, rows.length * 44 + 12, 16)
      g.fill()
    }
    g.fillStyle = speaking ? '#ffe9b0' : '#ffffff'
    g.strokeStyle = 'rgba(0,0,0,.8)'
    g.lineWidth = 6
    rows.forEach((row, r) => {
      const y = 64 + (r - (rows.length - 1) / 2) * 40
      if (!speaking) g.strokeText(row, 256, y)
      g.fillText(row, 256, y, 496)
    })
    texture.needsUpdate = true
  }
  return { sprite, draw, texture }
}

export function createAvatars({ scene, loadGLTF, heightAt }) {
  const list = new Map() // id -> avatar
  const skins = new Map() // skin id -> materials for that type
  const capsule = new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(0, 0.63, 0)
  let base = null // { scene, clips, scale, lift } once Alex has loaded
  const types = [{ name: 'Alex', source: ALEX_MODEL, skin: ALEX_SKIN }]

  const avatars = {
    list,
    types,
    model: 'capsules',

    /** Read the Alex model from chain. Resolves either way; `model` says what avatars are made of. */
    async loadBase() {
      try {
        const gltf = await loadGLTF('/content/' + ALEX_MODEL)
        const box = new THREE.Box3().setFromObject(gltf.scene)
        const tall = box.max.y - box.min.y || 1
        base = { scene: gltf.scene, clips: gltf.animations || [], scale: TALL / tall, lift: -box.min.y * (TALL / tall) }
        avatars.model = `Alex (${base.clips.length} animation${base.clips.length === 1 ? '' : 's'})`
      } catch (err) {
        avatars.model = 'capsules (the Alex model could not be read from chain)'
      }
      return avatars.model
    },

    /** The materials of one type: the model's own, wearing that type's skin. Made once per type. */
    dress(body, type) {
      if (!type.skin) return
      let wear = skins.get(type.skin)
      if (!wear) {
        const texture = new THREE.TextureLoader().load('/content/' + type.skin)
        texture.flipY = false // as glTF textures are
        texture.colorSpace = THREE.SRGBColorSpace
        wear = new Map() // original material -> skinned copy
        wear.texture = texture
        skins.set(type.skin, wear)
      }
      body.traverse((node) => {
        if (!node.isMesh) return
        if (!wear.has(node.material)) {
          const material = node.material.clone()
          material.map = wear.texture
          wear.set(node.material, material)
        }
        node.material = wear.get(node.material)
      })
    },

    add(id, { name, kind = 0 }) {
      const type = types[kind % types.length]
      const group = new THREE.Group()
      let mixer = null
      let walk = null
      let idle = null
      if (base) {
        const body = copyRigged(base.scene)
        body.scale.multiplyScalar(base.scale)
        body.position.y = base.lift
        avatars.dress(body, type)
        group.add(body)
        if (base.clips.length) {
          mixer = new THREE.AnimationMixer(body)
          const find = (pattern) => base.clips.find((clip) => pattern.test(clip.name))
          const walkClip = find(/walk|run|move/i) || base.clips[0]
          const idleClip = find(/idle|stand|breath/i)
          walk = mixer.clipAction(walkClip)
          walk.play()
          if (idleClip && idleClip !== walkClip) (idle = mixer.clipAction(idleClip)), idle.play()
        }
      } else {
        const hue = ((kind * 0.61803) % 1 + 1) % 1
        group.add(new THREE.Mesh(capsule, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.55, 0.6) })))
      }
      const tag = label()
      tag.draw(name, false)
      group.add(tag.sprite)
      scene.add(group)

      let speakingUntil = 0
      let pop = 0
      const avatar = {
        id,
        name,
        group,
        /** Stand it at a place, facing a way, moving at a speed. */
        pose(x, z, heading, speed, dt, animate = true) {
          const k = Math.sin((Math.max(pop, 0) / 0.5) * Math.PI)
          pop -= dt
          group.position.set(x, heightAt(x, z) + 0.7 * k, z)
          group.scale.set(1 + 0.3 * k, 1 - 0.25 * k, 1 + 0.3 * k)
          group.rotation.y = heading
          if (mixer && animate) {
            // one clip: it plays while walking and holds still otherwise. Two: they cross-fade.
            const moving = Math.min(1, speed / 1.2)
            if (idle) (walk.weight = moving), (idle.weight = 1 - moving)
            else walk.timeScale = moving
            mixer.update(dt)
          } else if (!base) group.children[0].position.y = speed > 0.1 ? Math.abs(Math.sin(performance.now() / 110 + x)) * 0.08 : 0
          if (speakingUntil && performance.now() > speakingUntil) (speakingUntil = 0), tag.draw(name, false)
        },
        say(text) {
          tag.draw(text, true)
          speakingUntil = performance.now() + 4500
        },
        /** Squash and hop: something walked into it. False if it is already mid-hop. */
        bump() {
          if (pop > 0) return false
          pop = 0.5
          return true
        },
        mark(on) {
          tag.sprite.material.color.set(on ? 0xffd54a : 0xffffff)
        },
        remove() {
          scene.remove(group)
          tag.texture.dispose()
          tag.sprite.material.dispose()
          list.delete(id)
        },
      }
      list.set(id, avatar)
      return avatar
    },
  }
  return avatars
}
