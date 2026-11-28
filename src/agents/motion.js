// How an avatar moves its body. A model can come with animation clips, or with
// none and limbs that have names, or with neither. Each is handled:
//
//   clips   an idle, a walk and a run are picked out by name. Standing plays the idle,
//           or with no idle the model's own rest pose; walking plays the walk at the
//           speed the avatar is actually going, so feet do not slide.
//   limbs   the two arms and two legs are found by name and swung from where they
//           join the body, opposite arm with opposite leg, as a person walks.
//   neither nothing can be moved, and describe() says so, with the names it found.
//
//   const rig = readRig(gltf.scene, gltf.animations)
//   const motion = createMotion(THREE, copyOfTheModel, rig)
//   motion.update(speed, dt)      // every frame
//   motion.pose(0.25)             // or: stand it a quarter of the way through a stride

const SWING = 0.75 // radians each way at a full walk
const STRIDE = 1.8 // metres covered in one whole cycle of the legs

const isLeft = (n) => /left|(^|[^a-z])l([^a-z]|$)/.test(n)
const isRight = (n) => /right|(^|[^a-z])r([^a-z]|$)/.test(n)
const upperArm = (n) => /arm/.test(n) && !/fore|lower|elbow|hand/.test(n)
const thigh = (n) => /up(per)?_?leg|thigh/.test(n)
const leg = (n) => /leg/.test(n) && !/lower|foot|shin|calf|knee/.test(n)

/** Work out, once per model, how it can be moved. */
export function readRig(scene, clips = []) {
  const named = (pattern) => clips.find((clip) => pattern.test(clip.name))
  let walk = named(/walk/i) || named(/move|loco|jog/i)
  const run = named(/run|sprint/i)
  const idle = named(/idle|stand|breath|rest/i)
  walk ||= run || (clips.length === 1 ? clips[0] : null) || (idle ? null : clips[0]) || null

  // limbs by name, nearest the root first, so an upper arm is taken before a forearm
  const queue = [scene]
  const limbs = {}
  const names = []
  while (queue.length) {
    const node = queue.shift()
    queue.push(...node.children)
    const n = (node.name || '').toLowerCase()
    if (!n) continue
    names.push(node.name)
    const side = isLeft(n) ? 'left' : isRight(n) ? 'right' : null
    if (!side) continue
    if (upperArm(n)) limbs[side + 'Arm'] ??= node.name
    if (thigh(n)) limbs[side + 'Thigh'] ??= node.name
    else if (leg(n)) limbs[side + 'Leg'] ??= node.name
  }
  const pick = { leftArm: limbs.leftArm, rightArm: limbs.rightArm, leftLeg: limbs.leftThigh || limbs.leftLeg, rightLeg: limbs.rightThigh || limbs.rightLeg }
  const hasLegs = !!(pick.leftLeg && pick.rightLeg)
  const rig = { clips: { idle: idle || null, walk, run: run && run !== walk ? run : null }, limbs: hasLegs ? pick : null }
  rig.describe = clips.length
    ? `${clips.length} animation clip${clips.length === 1 ? '' : 's'} (${clips.map((c) => c.name || 'unnamed').join(', ')}): walk is "${walk?.name || 'none'}", standing is ${idle ? `"${idle.name}"` : 'the rest pose'}`
    : hasLegs
      ? `no animation clips, so its limbs are swung by name (${Object.values(pick).filter(Boolean).join(', ')})`
      : `no animation clips and no limbs found by name, so it cannot be animated. Its parts: ${names.slice(0, 14).join(', ') || 'unnamed'}`
  return rig
}

/** Something that moves one copy of a model. `hasCycle` is false when nothing can be moved. */
export function createMotion(THREE, body, rig) {
  if (rig.clips.walk) {
    const mixer = new THREE.AnimationMixer(body)
    const act = (clip) => {
      if (!clip) return null
      const action = mixer.clipAction(clip)
      action.play()
      action.weight = 0
      return action
    }
    const walk = act(rig.clips.walk)
    const run = act(rig.clips.run)
    const idle = act(rig.clips.idle)
    let moving = 0
    return {
      hasCycle: true,
      update(speed, dt) {
        // ease between standing and walking, so it neither snaps nor freezes mid-stride
        moving += (Math.min(1, speed / 1) - moving) * Math.min(1, dt * 8)
        const running = run ? Math.max(0, Math.min(1, (speed - 2.5) / 2)) : 0
        walk.weight = moving * (1 - running)
        if (run) run.weight = moving * running
        if (idle) idle.weight = 1 - moving // with no idle, weights of zero leave the model in its rest pose
        // the stride keeps pace with the ground covered
        walk.timeScale = Math.max(0.5, Math.min(2.5, speed / 1.4))
        mixer.update(dt)
      },
      pose(cycle) {
        walk.weight = 1
        if (run) run.weight = 0
        if (idle) idle.weight = 0
        walk.timeScale = 1 // setTime runs the clip from its start at the action's own speed
        mixer.setTime(cycle * rig.clips.walk.duration)
      },
    }
  }
  if (rig.limbs) {
    const part = (name) => {
      const node = name && body.getObjectByName(name)
      return node ? { node, rest: node.quaternion.clone() } : null
    }
    const limbs = { leftArm: part(rig.limbs.leftArm), rightArm: part(rig.limbs.rightArm), leftLeg: part(rig.limbs.leftLeg), rightLeg: part(rig.limbs.rightLeg) }
    const axis = new THREE.Vector3(1, 0, 0)
    const turn = new THREE.Quaternion()
    const swing = (limb, angle) => limb && limb.node.quaternion.copy(limb.rest).multiply(turn.setFromAxisAngle(axis, angle))
    const stand = (angle, sway = 0) => {
      swing(limbs.leftLeg, angle)
      swing(limbs.rightLeg, -angle)
      swing(limbs.leftArm, -angle * 0.8 + sway)
      swing(limbs.rightArm, angle * 0.8 - sway)
    }
    let phase = 0
    let moving = 0
    let clock = 0
    return {
      hasCycle: true,
      update(speed, dt) {
        clock += dt
        moving += (Math.min(1, speed / 1) - moving) * Math.min(1, dt * 8)
        phase += (speed / STRIDE) * Math.PI * 2 * dt
        // standing, the arms just breathe
        stand(Math.sin(phase) * SWING * moving, Math.sin(clock * 1.6) * 0.04 * (1 - moving))
      },
      pose: (cycle) => stand(Math.sin(cycle * Math.PI * 2) * SWING),
    }
  }
  return { hasCycle: false, update() {}, pose() {} }
}

export { STRIDE }
