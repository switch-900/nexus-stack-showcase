// The solid world, in Rapier (loaded from chain by the stack's loadRapier()).
//
//   parcels     a fixed box each, so balls land on roofs and roll off edges
//   obstacles   a fixed box round each screen stood on a parcel: avatars walk round them
//   models      a 3D model's own triangles: its walls stop you, and its floors and stairs
//               carry you, so a building can be walked into and climbed
//   characters  the player and every avatar: a capsule moved by Rapier's character
//               controller, which slides it along whatever is in the way
//   balls       free bodies that bounce off all of the above. A ball that touches a
//               character is kicked away from it, and the character is pushed back
//   ghosts      a pool of capsules lent to the bots nearest the balls, so that balls
//               bounce off the crowd as well; nothing else feels them
//
// Characters take their height from the district, not from gravity: a parcel is a
// step up or down, never a wall. So characters ignore the parcel boxes and are
// stopped only by obstacles, model walls and each other. On a model they stand on
// whatever of it is under their feet, found by looking straight down from knee height:
// a stair is stepped up, a floor above your head is not stood on. A model's walls are
// found by looking ahead from just above stair height.

const PARCEL = 1
const OBSTACLE = 2
const BALL = 4
const CHARACTER = 8
const MODEL = 16
const STEP = 0.9 // the tallest stair a character steps up, in metres
const groups = (member, touches) => (member << 16) | touches

export const BODY = { half: 0.35, radius: 0.28, centre: 0.63 } // the capsule every avatar is, in metres

export function createSolid(RAPIER, district) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  if (typeof world.createCharacterController !== 'function') throw new Error('this Rapier has no character controller')
  const events = new RAPIER.EventQueue(true)
  const walker = world.createCharacterController(0.02)
  walker.setApplyImpulsesToDynamicBodies(true) // walking into a ball pushes it
  let models = 0
  /** A ray into the models. A Rapier too old to cast one this way means models are not walked on, not a stopped game. */
  const look = (...ray) => {
    try {
      return world.castRay(...ray)
    } catch {
      return (models = 0), null
    }
  }
  /** The height to stand at: the parcel's roof, or a model's floor or stair if one is under these feet. */
  function floorAt(x, z, feet) {
    const ground = district.heightAt(x, z)
    if (!models) return ground
    const hit = look(new RAPIER.Ray({ x, y: Math.max(feet, ground) + STEP, z }, { x: 0, y: -1, z: 0 }), STEP + 4, true, undefined, groups(CHARACTER, MODEL))
    if (!hit) return ground
    return Math.max(ground, Math.max(feet, ground) + STEP - (hit.timeOfImpact ?? hit.toi))
  }
  /**
   * Is a model in the way of this step? Looked for at two heights, just above the tallest
   * stair and at the head: so a stair is walked up, and a wall or a low beam is not walked through.
   */
  function wall(x, feet, z, dx, dz) {
    const far = Math.hypot(dx, dz)
    if (far < 1e-6) return false
    const way = { x: dx / far, y: 0, z: dz / far }
    for (const up of [STEP + 0.1, 1.5]) if (look(new RAPIER.Ray({ x, y: feet + up, z }, way), far + BODY.radius, true, undefined, groups(CHARACTER, MODEL))) return true
    return false
  }
  const characters = new Map() // collider handle -> character

  // the ground, and a box per parcel
  world.createCollider(RAPIER.ColliderDesc.cuboid(district.size.x, 0.5, district.size.z).setTranslation(0, -0.5, 0).setCollisionGroups(groups(PARCEL, BALL)))
  const top = { x: 0, y: 0, z: 0, set: (x, y, z) => ((top.x = x), (top.y = y), (top.z = z), top) }
  district.layout.slots.forEach((slot, i) => {
    district.slotTop(i, top)
    const half = (slot.size * district.cell) / 2 - 0.5
    world.createCollider(RAPIER.ColliderDesc.cuboid(half, top.y / 2, half).setTranslation(top.x, top.y / 2, top.z).setCollisionGroups(groups(PARCEL, BALL)))
  })

  return {
    RAPIER,
    world,
    /** A fixed box avatars must walk round. Returns a function that removes it. */
    obstacle(x, y, z, hx, hy, hz) {
      const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y + hy, z).setCollisionGroups(groups(OBSTACLE, BALL | CHARACTER)))
      return () => world.removeCollider(collider, false)
    },
    /**
     * A model's own shape, to walk into and on: `vertices` are x, y, z in the world,
     * `indices` three to a triangle. Returns a function that removes it.
     */
    mesh(vertices, indices) {
      const collider = world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices).setCollisionGroups(groups(MODEL, BALL | CHARACTER)))
      models++
      return () => (models--, world.removeCollider(collider, false))
    },

    /** A walking body. move() returns where it got to and what it walked into. */
    character(x, z, tag) {
      const y = district.heightAt(x, z)
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + BODY.centre, z))
      const collider = world.createCollider(RAPIER.ColliderDesc.capsule(BODY.half, BODY.radius).setCollisionGroups(groups(CHARACTER, BALL | OBSTACLE | CHARACTER)).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body)
      const me = {
        tag,
        x,
        y, // where its feet are
        z,
        move(dx, dz) {
          walker.computeColliderMovement(collider, { x: dx, y: 0, z: dz }, undefined, groups(CHARACTER, OBSTACLE | CHARACTER | BALL))
          const got = walker.computedMovement()
          let mx = got.x
          let mz = got.z
          // a model's wall: slide along it if one way round is clear, otherwise stop
          if (models && wall(me.x, me.y, me.z, mx, mz)) {
            if (!wall(me.x, me.y, me.z, mx, 0)) mz = 0
            else if (!wall(me.x, me.y, me.z, 0, mz)) mx = 0
            else mx = mz = 0
          }
          me.x += mx
          me.z += mz
          // up at once, down at a fall's pace: walking off a platform is a drop, not a jump cut
          const floor = floorAt(me.x, me.z, me.y)
          me.y = floor >= me.y ? floor : Math.max(floor, me.y - 0.25)
          body.setNextKinematicTranslation({ x: me.x, y: me.y + BODY.centre + 0.03, z: me.z })
          // who or what was in the way
          let met = null
          for (let i = 0; i < walker.numComputedCollisions(); i++) {
            const other = characters.get(walker.computedCollision(i).collider?.handle)
            if (other) met = other.tag
          }
          const wanted = Math.hypot(dx, dz)
          return { x: me.x, y: me.y, z: me.z, met, blocked: wanted > 1e-4 && Math.hypot(mx, mz) < wanted * 0.4 }
        },
        /** Put it somewhere without walking there. */
        place(nx, nz) {
          me.x = nx
          me.z = nz
          me.y = district.heightAt(nx, nz)
          body.setTranslation({ x: nx, y: me.y + BODY.centre + 0.03, z: nz }, true)
        },
        remove() {
          characters.delete(collider.handle)
          world.removeRigidBody(body)
        },
      }
      characters.set(collider.handle, me)
      return me
    },

    /**
     * `n` balls, dropped over the heads of `targets` ([{ x, z }]), shared out between
     * them. Returns { bodies, drop(i, x, z), remove }: drop() lets ball i fall again
     * from above a point.
     */
    balls(n, targets) {
      const bodies = []
      const drop = (i, x, z) => {
        // a loose column over each head, so they arrive one after another and not as a lump
        const at = { x: x + Math.sin(i * 12.9898) * 1.5, y: district.heightAt(x, z) + 6 + (i % 23) * 1.1, z: z + Math.cos(i * 78.233) * 1.5 }
        bodies[i].setTranslation(at, true)
        bodies[i].setLinvel({ x: 0, y: 0, z: 0 }, true)
        bodies[i].setAngvel({ x: 0, y: 0, z: 0 }, true)
      }
      for (let i = 0; i < n; i++) {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic())
        world.createCollider(RAPIER.ColliderDesc.ball(0.45).setRestitution(0.6).setCollisionGroups(groups(BALL, PARCEL | OBSTACLE | BALL | CHARACTER | MODEL)), body)
        bodies.push(body)
        const target = targets[i % targets.length]
        drop(i, target.x, target.z)
      }
      return { bodies, drop, remove: () => bodies.forEach((body) => world.removeRigidBody(body)) }
    },

    /**
     * `n` capsules to lend to whoever is near the balls: ghosts.put(k, tag, x, z) stands
     * capsule k where a bot is, ghosts.used(k) puts away every capsule from k up. Balls
     * bounce off them and are kicked by them; characters walk straight through.
     */
    ghosts(n) {
      const pool = Array.from({ length: n }, () => {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0))
        const collider = world.createCollider(RAPIER.ColliderDesc.capsule(BODY.half, BODY.radius).setCollisionGroups(groups(CHARACTER, BALL)).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body)
        const ghost = { tag: null, x: 0, z: 0, body, out: false }
        characters.set(collider.handle, ghost)
        return { ghost, handle: collider.handle }
      })
      return {
        n,
        put(k, tag, x, z) {
          const { ghost } = pool[k]
          const at = { x, y: district.heightAt(x, z) + BODY.centre, z }
          // first time out it is placed, after that it is moved, so a ball feels it coming
          if (ghost.out && ghost.tag === tag) ghost.body.setNextKinematicTranslation(at)
          else ghost.body.setTranslation(at, true)
          Object.assign(ghost, { tag, x, z, out: true })
        },
        used(k) {
          for (; k < n; k++) {
            const { ghost } = pool[k]
            if (!ghost.out) continue
            ghost.out = false
            ghost.tag = null
            ghost.body.setTranslation({ x: 0, y: -1000, z: 0 }, true)
          }
        },
        remove() {
          for (const { ghost, handle } of pool) (characters.delete(handle), world.removeRigidBody(ghost.body))
        },
      }
    },

    /**
     * Advance one tick. For each character a ball has just hit, the ball is kicked away
     * and `touched(tag, push)` is called: push is { x, z }, the way the character is knocked.
     */
    step(touched) {
      world.step(events)
      events.drainCollisionEvents((a, b, started) => {
        if (!started) return
        const who = characters.get(a) || characters.get(b)
        if (!who || who.tag === null || (characters.get(a) && characters.get(b))) return
        const ball = world.getCollider(characters.get(a) ? b : a)?.parent()
        if (!ball?.isDynamic()) return
        const at = ball.translation()
        const far = Math.hypot(at.x - who.x, at.z - who.z) || 1
        const away = { x: (at.x - who.x) / far, z: (at.z - who.z) / far }
        const mass = ball.mass() || 0.38
        ball.applyImpulse({ x: away.x * 4 * mass, y: 5 * mass, z: away.z * 4 * mass }, true) // off it goes, up and away
        touched?.(who.tag, { x: -away.x, z: -away.z })
      })
    },
    free() {
      events.free()
      world.free()
    },
  }
}
