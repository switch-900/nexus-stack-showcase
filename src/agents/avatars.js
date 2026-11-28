// What an avatar looks like: a real BRC-420 avatar, read from chain.
//
// A BRC-420 avatar's source inscription is a small document:
//
//   <metaverse p="brc-420" src="/content/<model>" srctype="glb" name="...">
//     <materialdata>
//       <texture src="/content/<image>" srctype="png" propname="diffuseMap, opacityMap">
//       ...one for each material of the model, in order
//     </materialdata>
//     <script src="/content/<viewer>" async></script>
//   </metaverse>
//
// It is read as text and nothing in it is run: the model and texture ids are picked
// out of it, the model is parsed by the stack's glTF loader, and the textures go on
// its materials in order. Many types share one model (Alex) and differ only in
// their textures, so each model is loaded once and every avatar is a copy that
// shares its geometry; avatars of one type share their materials too.
//
// An avatar stands as a capsule only until its model arrives, or if it cannot be
// read at all, in which case `problems` says why.

import * as THREE from 'three'
import { ALEX_MODEL, ALEX_SKIN } from './registry.js'
import { readRig, createMotion } from './motion.js'

const ID = /[0-9a-f]{64}i\d+/
const TALL = 1.75 // metres
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1].toLowerCase(), m[2]]))

/**
 * Pick the model and textures out of a BRC-420 metaverse document, as text.
 * Returns null if it is not one, or its model is not a GLB.
 */
export function parseMetaverse(text) {
  if (typeof text !== 'string') return null
  const root = /<metaverse\b([^>]*)>/i.exec(text)
  if (!root) return null
  const top = attrs(root[1])
  const model = ID.exec(top.src || '')?.[0]
  if (!model || (top.p && top.p.toLowerCase() !== 'brc-420') || (top.srctype || 'glb').toLowerCase() !== 'glb') return null
  const textures = [...text.matchAll(/<texture\b([^>]*)>/gi)]
    .map((m) => attrs(m[1]))
    .map((t) => ({ id: ID.exec(t.src || '')?.[0], props: (t.propname || 'diffuseMap').toLowerCase() }))
    .filter((t) => t.id)
    .slice(0, 16)
  const use = attrs(/<bitmap-explorer\b([^>]*)>/i.exec(text)?.[1] || '').type || null
  return { name: top.name || null, model, textures, use }
}

/** Read one source as text, or null if it is not a small HTML document. */
async function readDocument(id) {
  const res = await fetch('/content/' + id)
  if (!res.ok) throw new Error('ord ' + res.status)
  if (!/^text\/html/i.test(res.headers.get('content-type') || '') || Number(res.headers.get('content-length') || 0) > 300_000) return null
  return (await res.text()).slice(0, 300_000)
}

/**
 * Go through the registry's candidates, one read each, and report every one that is
 * a BRC-420 avatar document. Runs in the background, gently, and can be stopped.
 *
 *   await discoverTypes(AVATAR_CANDIDATES, { onType: (type) => {}, onProgress: (tally) => {} })
 *   type   { key, name, source, model, textures: [{ id, props }] }   key is the place in the list, from 1
 *   tally  { checked, found, rejected, unread, total }
 */
export async function discoverTypes(candidates, { read = readDocument, onType, onProgress, wait = 300, stop = () => false } = {}) {
  const tally = { checked: 0, found: 0, rejected: 0, unread: 0, total: candidates.length }
  for (let i = 0; i < candidates.length && !stop(); i++) {
    const [name, source] = candidates[i]
    try {
      const parsed = parseMetaverse(await read(source))
      if (parsed) (tally.found++, onType?.({ key: i + 1, name, source, model: parsed.model, textures: parsed.textures }))
      else tally.rejected++
    } catch {
      tally.unread++
    }
    tally.checked++
    onProgress?.(tally)
    if (wait) await new Promise((done) => setTimeout(done, wait)) // an ord server allows only so many reads a minute
  }
  return tally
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
    to.skeleton.bones = from.skeleton.bones.map((bone) => pairs.get(bone) || bone)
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
    const rows = ['']
    for (const word of text.split(' ')) {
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

/** A model's materials, in the order its file lists them: the order a document gives textures in. */
function materialsOf(gltf) {
  const found = new Set()
  gltf.scene.traverse((node) => node.isMesh && [].concat(node.material).forEach((m) => found.add(m)))
  const place = (m) => gltf.parser?.associations?.get(m)?.materials ?? 1e9
  return [...found].sort((a, b) => place(a) - place(b))
}

export function createAvatars({ scene, loadGLTF, heightAt }) {
  const list = new Map() // id -> avatar
  const types = new Map([[0, { key: 0, name: 'Alex', source: ALEX_MODEL, model: ALEX_MODEL, textures: [], fill: ALEX_SKIN }]])
  const models = new Map() // model id -> Promise of { scene, clips, scale, lift, materials } or null
  const images = new Map() // texture id -> Promise of a texture or null
  const wardrobe = new Map() // type key -> Map(model material -> that type's material)
  const problems = new Map() // what could not be read -> why, for the page to show
  const capsule = new THREE.CapsuleGeometry(0.28, 0.7, 4, 12).translate(0, 0.63, 0)
  const stats = { models: 0, images: 0 }

  /** One model, read and measured once however many avatars wear it. */
  function model(id) {
    if (!models.has(id))
      models.set(
        id,
        loadGLTF('/content/' + id)
          .then((gltf) => {
            const box = new THREE.Box3().setFromObject(gltf.scene)
            const scale = TALL / (box.max.y - box.min.y || 1)
            stats.models++
            const rig = readRig(gltf.scene, gltf.animations || [])
            if (id === ALEX_MODEL) avatars.rig = rig.describe // how Alex moves, for the page to show
            return { scene: gltf.scene, rig, scale, lift: -box.min.y * scale, materials: materialsOf(gltf) }
          })
          .catch((err) => (problems.set('model ' + id.slice(0, 8) + '…', err.message), null)),
      )
    return models.get(id)
  }

  /** One texture, read once. Null if it is not an image that can be drawn. */
  function image(id) {
    if (!images.has(id))
      images.set(
        id,
        new THREE.TextureLoader()
          .loadAsync('/content/' + id)
          .then((texture) => {
            texture.flipY = false // as glTF textures are
            texture.colorSpace = THREE.SRGBColorSpace
            stats.images++
            return texture
          })
          .catch(() => (problems.set('texture ' + id.slice(0, 8) + '…', 'not an image that can be drawn'), null)),
      )
    return images.get(id)
  }

  /** The materials one type wears on one model: made once, shared by every avatar of that type. */
  async function clothes(type, base) {
    if (wardrobe.has(type.key)) return wardrobe.get(type.key)
    const worn = new Map()
    wardrobe.set(type.key, worn)
    const loaded = await Promise.all(type.textures.map((t) => image(t.id)))
    // the model's own skin fills in where a type gives no texture and the model has none of its own
    const fill = type.fill && base.materials.some((m) => !m.map) ? await image(type.fill) : null
    base.materials.forEach((material, i) => {
      const texture = loaded.length === 1 ? loaded[0] : loaded[i]
      const props = type.textures.length === 1 ? type.textures[0].props : type.textures[i]?.props || ''
      if (!texture && !(fill && !material.map)) return
      const copy = material.clone()
      copy.map = texture || fill
      if (/opacity/.test(props)) (copy.alphaTest = 0.5), (copy.transparent = false) // cut-out, so it sorts like a solid
      worn.set(material, copy)
    })
    return worn
  }

  const avatars = {
    list,
    types,
    problems,
    stats,
    rig: '', // how the Alex model can be moved, once it has been read
    /** Read the Alex model now, so the first avatars do not wait. Resolves either way. */
    loadBase: () => model(ALEX_MODEL),

    /** Put a document's textures on a freshly loaded model's own materials, in order. */
    async dressModel(gltf, textures) {
      if (!textures.length) return
      const loaded = await Promise.all(textures.map((t) => image(t.id)))
      materialsOf(gltf).forEach((material, i) => {
        const texture = loaded.length === 1 ? loaded[0] : loaded[i]
        if (!texture) return
        material.map = texture
        if (/opacity/.test((textures.length === 1 ? textures[0] : textures[i]).props)) (material.alphaTest = 0.5), (material.transparent = false)
        material.needsUpdate = true
      })
    },

    /**
     * Thousands of Alexes: every part of the model drawn once for all of them, in the
     * skins of the given types. None has a skeleton of its own, which is what lets
     * there be thousands. They still walk: one copy of the model is stood at eight
     * moments of its stride, each moment is kept as plain geometry, and every member
     * of the crowd is drawn at whichever moment its own stride has reached.
     * Null if the model cannot be read.
     *
     *   const crowd = await avatars.crowd(1000, [0, 3, 7])
     *   crowd.begin(); crowd.put(i, x, y, z, heading, stride); ...; crowd.end()
     */
    async crowd(capacity, keys) {
      const base = await model(ALEX_MODEL)
      if (!base) return null
      const fit = new THREE.Matrix4().makeScale(base.scale, base.scale, base.scale).setPosition(0, base.lift, 0)
      const actor = copyRigged(base.scene)
      const motion = createMotion(THREE, actor, base.rig)
      const moments = motion.hasCycle ? 8 : 1
      const v = new THREE.Vector3()
      // the model at each moment of the stride: its parts, where they are, and for a skinned part its shape
      const frames = Array.from({ length: moments }, (_, k) => {
        motion.pose(k / moments)
        actor.updateMatrixWorld(true)
        const parts = []
        actor.traverse((node) => {
          if (!node.isMesh) return
          let geometry = node.geometry
          if (node.isSkinnedMesh && typeof node.applyBoneTransform === 'function') {
            node.skeleton.update()
            geometry = node.geometry.clone()
            const at = geometry.attributes.position
            for (let i = 0; i < at.count; i++) {
              node.applyBoneTransform(i, v.fromBufferAttribute(at, i))
              at.setXYZ(i, v.x, v.y, v.z)
            }
            geometry.deleteAttribute('skinIndex')
            geometry.deleteAttribute('skinWeight')
            geometry.computeVertexNormals()
          }
          parts.push({ geometry, material: node.material, matrix: fit.clone().multiply(node.matrixWorld) })
        })
        return parts
      })
      const each = Math.ceil(capacity / keys.length)
      // a skin's share is spread over the moments, with room for more of them to be in step
      const room = moments === 1 ? each : Math.ceil((each / moments) * 1.8) + 4
      const away = new THREE.Matrix4().makeTranslation(0, -1000, 0)
      const groups = []
      for (const key of keys) {
        const worn = await clothes(types.get(key) || types.get(0), base)
        groups.push(
          frames.map((parts) => ({
            parts,
            used: 0,
            was: 0,
            meshes: parts.map((part) => {
              const material = Array.isArray(part.material) ? part.material.map((m) => worn.get(m) || m) : worn.get(part.material) || part.material
              const mesh = new THREE.InstancedMesh(part.geometry, material, room)
              mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
              mesh.frustumCulled = false
              for (let i = 0; i < room; i++) mesh.setMatrixAt(i, away)
              scene.add(mesh)
              return mesh
            }),
          })),
        )
      }
      const every = groups.flat()
      const at = new THREE.Matrix4()
      const m = new THREE.Matrix4()
      return {
        triangles: frames[0].reduce((sum, part) => sum + (part.geometry.index?.count ?? part.geometry.attributes.position.count) / 3, 0),
        walks: motion.hasCycle,
        begin() {
          for (const bucket of every) (bucket.was = bucket.used), (bucket.used = 0)
        },
        /** Stand one of the crowd somewhere, `stride` (0 to 1) of the way through its step. False if there is no room left. */
        put(i, x, y, z, heading, stride = 0) {
          const skin = groups[i % groups.length]
          const first = Math.floor(stride * moments) % moments
          // its own moment, or if that is full the next one along
          let bucket = null
          for (let k = 0; k < moments && !bucket; k++) if (skin[(first + k) % moments].used < room) bucket = skin[(first + k) % moments]
          if (!bucket) return false
          at.makeRotationY(heading).setPosition(x, y, z)
          bucket.meshes.forEach((mesh, p) => mesh.setMatrixAt(bucket.used, m.multiplyMatrices(at, bucket.parts[p].matrix)))
          bucket.used++
          return true
        },
        end() {
          for (const bucket of every)
            for (const mesh of bucket.meshes) {
              for (let i = bucket.used; i < bucket.was; i++) mesh.setMatrixAt(i, away) // those that have stepped on
              mesh.instanceMatrix.needsUpdate = true
            }
        },
        remove() {
          for (const bucket of every) for (const mesh of bucket.meshes) (scene.remove(mesh), mesh.dispose())
        },
      }
    },

    add(id, { name, kind = 0 }) {
      const group = new THREE.Group()
      const stand = new THREE.Mesh(capsule, new THREE.MeshStandardMaterial({ color: 0x8a93a6 }))
      group.add(stand)
      const tag = label()
      tag.draw(name, false)
      group.add(tag.sprite)
      scene.add(group)

      let body = null
      let motion = null
      let wearing = -1
      let speakingUntil = 0
      let pop = 0
      const avatar = {
        id,
        name,
        group,
        kind,
        /** Become a type: its model, in its textures. Stays as it is if that cannot be read. */
        async wear(key) {
          const type = types.get(key) || types.get(0)
          avatar.kind = type.key
          const want = (wearing = type.key)
          const base = (await model(type.model)) || (type.key ? await model(ALEX_MODEL) : null)
          if (!base || want !== wearing || !list.has(id)) return
          const worn = await clothes(type, base)
          if (want !== wearing || !list.has(id)) return
          const next = copyRigged(base.scene)
          next.scale.multiplyScalar(base.scale)
          next.position.y = base.lift
          next.traverse((node) => {
            if (!node.isMesh) return
            node.frustumCulled = false // a skinned mesh's bounds are those of its rest pose
            node.material = Array.isArray(node.material) ? node.material.map((m) => worn.get(m) || m) : worn.get(node.material) || node.material
          })
          group.remove(stand)
          if (body) group.remove(body)
          body = next
          group.add(body)
          motion = createMotion(THREE, body, base.rig)
        },
        /** Stand it at a place, facing a way, moving at a speed. `lift` is how far above the parcel its feet are. */
        pose(x, z, heading, speed, dt, animate = true, lift = 0) {
          const k = Math.sin((Math.max(pop, 0) / 0.5) * Math.PI)
          pop -= dt
          // with no animation in the model, a walker bobs so that it does not glide
          const bob = !motion?.hasCycle && speed > 0.1 ? Math.abs(Math.sin(performance.now() / 110 + x)) * 0.07 : 0
          group.position.set(x, heightAt(x, z) + lift + 0.7 * k + bob, z)
          group.scale.set(1 + 0.3 * k, 1 - 0.25 * k, 1 + 0.3 * k)
          group.rotation.y = heading
          if (animate) motion?.update(speed, dt)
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
      avatar.wear(kind)
      return avatar
    },
  }
  return avatars
}
