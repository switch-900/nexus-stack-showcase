// How avatars move their bodies: by a model's clips, or by its named limbs.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { readRig, createMotion } from '../src/agents/motion.js'
import { createAvatars } from '../src/agents/avatars.js'

function figure(names) {
  const root = new THREE.Group()
  const hips = new THREE.Group()
  hips.name = 'Hips'
  root.add(hips)
  for (const name of names) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.2), new THREE.MeshStandardMaterial())
    part.name = name
    hips.add(part)
  }
  return root
}
const angleX = (node) => new THREE.Euler().setFromQuaternion(node.quaternion).x

test('limbs are found by name, in the ways models name them', () => {
  assert.deepEqual(readRig(figure(['Head', 'Body', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg'])).limbs, { leftArm: 'LeftArm', rightArm: 'RightArm', leftLeg: 'LeftLeg', rightLeg: 'RightLeg' })
  assert.deepEqual(readRig(figure(['arm_l', 'arm_r', 'leg_l', 'leg_r'])).limbs, { leftArm: 'arm_l', rightArm: 'arm_r', leftLeg: 'leg_l', rightLeg: 'leg_r' })
  // a full skeleton: the upper arm and the thigh, not the forearm or the shin
  const skeleton = readRig(figure(['mixamorigLeftForeArm', 'mixamorigLeftArm', 'mixamorigRightArm', 'mixamorigLeftLeg', 'mixamorigLeftUpLeg', 'mixamorigRightUpLeg', 'mixamorigRightLeg', 'mixamorigLeftHand']))
  assert.deepEqual(skeleton.limbs, { leftArm: 'mixamorigLeftArm', rightArm: 'mixamorigRightArm', leftLeg: 'mixamorigLeftUpLeg', rightLeg: 'mixamorigRightUpLeg' })
  assert.match(skeleton.describe, /no animation clips, so its limbs are swung by name/)
})

test('a model with neither clips nor named limbs says so, and lists its parts', () => {
  const rig = readRig(figure(['Cube', 'Cube001']))
  assert.equal(rig.limbs, null)
  assert.match(rig.describe, /cannot be animated\. Its parts: Hips, Cube, Cube001/)
  const motion = createMotion(THREE, figure(['Cube']), rig)
  assert.equal(motion.hasCycle, false)
  motion.update(2, 0.1) // and asking it to move does no harm
})

test('walking by limbs: opposite arm and leg, still when standing, in time with the ground covered', () => {
  const body = figure(['LeftArm', 'RightArm', 'LeftLeg', 'RightLeg'])
  const motion = createMotion(THREE, body, readRig(body))
  const part = (name) => body.getObjectByName(name)

  motion.pose(0.25) // a quarter through the stride: legs at their widest
  assert.ok(Math.abs(angleX(part('LeftLeg')) - 0.75) < 1e-6)
  assert.ok(Math.abs(angleX(part('RightLeg')) + 0.75) < 1e-6)
  assert.ok(angleX(part('LeftArm')) < -0.5, 'the left arm goes back as the left leg goes forward')
  assert.ok(angleX(part('RightArm')) > 0.5)
  motion.pose(0.5)
  assert.ok(Math.abs(angleX(part('LeftLeg'))) < 1e-6, 'legs pass each other half way')

  for (let i = 0; i < 60; i++) motion.update(0, 1 / 60)
  assert.ok(Math.abs(angleX(part('LeftLeg'))) < 0.01, 'standing: legs straight')
  assert.ok(Math.abs(angleX(part('LeftArm'))) < 0.06, 'arms only breathing')

  // 1.8 m is one stride: walking 0.45 m is a quarter of one
  const fresh = figure(['LeftArm', 'RightArm', 'LeftLeg', 'RightLeg'])
  const walking = createMotion(THREE, fresh, readRig(fresh))
  let peak = 0
  for (let i = 0; i < 180; i++) (walking.update(1.8, 1 / 60), (peak = Math.max(peak, angleX(fresh.getObjectByName('LeftLeg')))))
  assert.ok(peak > 0.7, `a full swing while walking, reached ${peak.toFixed(2)}`)
})

test('walking by clips: the walk plays when moving, and standing is the idle or the rest pose', () => {
  const make = (withIdle) => {
    const body = figure(['Leg'])
    const turn = (x) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, 0, 0)).toArray()
    const clips = [new THREE.AnimationClip('Walk', 1, [new THREE.QuaternionKeyframeTrack('Leg.quaternion', [0, 0.5, 1], [...turn(0.8), ...turn(-0.8), ...turn(0.8)])])]
    if (withIdle) clips.push(new THREE.AnimationClip('Idle', 1, [new THREE.QuaternionKeyframeTrack('Leg.quaternion', [0, 1], [...turn(0.1), ...turn(0.1)])]))
    const rig = readRig(body, clips)
    return { body, rig, motion: createMotion(THREE, body, rig), leg: body.getObjectByName('Leg') }
  }
  const a = make(true)
  assert.equal(a.rig.clips.walk.name, 'Walk')
  assert.equal(a.rig.clips.idle.name, 'Idle')
  assert.match(a.rig.describe, /2 animation clips \(Walk, Idle\): walk is "Walk", standing is "Idle"/)
  for (let i = 0; i < 60; i++) a.motion.update(0, 1 / 60)
  assert.ok(Math.abs(angleX(a.leg) - 0.1) < 0.02, 'standing plays the idle')
  a.motion.pose(0)
  assert.ok(Math.abs(angleX(a.leg) - 0.8) < 0.02, 'a stride can be stood at any moment')
  a.motion.pose(0.5)
  assert.ok(Math.abs(angleX(a.leg) + 0.8) < 0.02)

  const b = make(false)
  let widest = 0
  for (let i = 0; i < 90; i++) (b.motion.update(1.4, 1 / 60), (widest = Math.max(widest, Math.abs(angleX(b.leg)))))
  assert.ok(widest > 0.6, 'walking swings the leg')
  for (let i = 0; i < 90; i++) b.motion.update(0, 1 / 60)
  assert.ok(Math.abs(angleX(b.leg)) < 0.02, 'with no idle clip, standing returns to the rest pose rather than freezing mid-stride')
})

test('a crowd with no skeletons still walks: eight moments of the stride, each member at its own', async () => {
  const model = figure(['Head', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg'])
  const scene = new THREE.Group()
  const avatars = createAvatars({ scene, loadGLTF: async () => ({ scene: model, animations: [] }), heightAt: () => 0 })
  const crowd = await avatars.crowd(400, [0])
  assert.equal(crowd.walks, true)
  assert.match(avatars.rig, /limbs are swung by name/)
  assert.equal(scene.children.length, 8 * 5, 'five parts at each of eight moments, one draw call each')

  crowd.begin()
  for (let i = 0; i < 400; i++) assert.equal(crowd.put(i, i, 0, 0, 0, (i * 0.137) % 1), true, 'room for everyone')
  crowd.end()
  // the same leg at two moments of the stride is somewhere different
  const legAt = (moment) => scene.children[moment * 5 + 3]
  const a = new THREE.Matrix4()
  const b = new THREE.Matrix4()
  legAt(0).getMatrixAt(0, a)
  legAt(2).getMatrixAt(0, b)
  assert.notDeepEqual(a.elements.slice(0, 12), b.elements.slice(0, 12))

  // everyone in step at once still fits, by spilling into the next moment
  crowd.begin()
  let stood = 0
  for (let i = 0; i < 400; i++) stood += crowd.put(i, i, 0, 0, 0, 0) ? 1 : 0
  crowd.end()
  assert.equal(stood, 400)
  crowd.remove()
  assert.equal(scene.children.length, 0)
})
