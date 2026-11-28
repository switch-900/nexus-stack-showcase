// The solid world, in Rapier (loaded from chain by the stack's loadRapier()).
//
//   parcels     a fixed box each, so balls land on roofs and roll off edges
//   obstacles   a fixed box round each model stood on a parcel: avatars walk round them
//   characters  the player and every avatar: a capsule moved by Rapier's character
//               controller, which slides it along whatever is in the way
//   balls       free bodies that bounce off all of the above
//
// Characters take their height from the district, not from physics: a parcel is a
// step up or down, never a wall. So characters ignore the parcel boxes and are
// stopped only by obstacles and by each other.

const PARCEL = 1
const OBSTACLE = 2
const BALL = 4
const CHARACTER = 8
const groups = (member, touches) => (member << 16) | touches

export const BODY = { half: 0.35, radius: 0.28, centre: 0.63 } // the capsule every avatar is, in metres

export function createSolid(RAPIER, district) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  if (typeof world.createCharacterController !== 'function') throw new Error('this Rapier has no character controller')
  const events = new RAPIER.EventQueue(true)
  const walker = world.createCharacterController(0.02)
  walker.setApplyImpulsesToDynamicBodies(true) // walking into a ball pushes it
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

    /** A walking body. move() returns where it got to and what it walked into. */
    character(x, z, tag) {
      const y = district.heightAt(x, z)
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + BODY.centre, z))
      const collider = world.createCollider(RAPIER.ColliderDesc.capsule(BODY.half, BODY.radius).setCollisionGroups(groups(CHARACTER, BALL | OBSTACLE | CHARACTER)).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body)
      const me = {
        tag,
        x,
        z,
        move(dx, dz) {
          walker.computeColliderMovement(collider, { x: dx, y: 0, z: dz }, undefined, groups(CHARACTER, OBSTACLE | CHARACTER | BALL))
          const got = walker.computedMovement()
          me.x += got.x
          me.z += got.z
          body.setNextKinematicTranslation({ x: me.x, y: district.heightAt(me.x, me.z) + BODY.centre, z: me.z })
          // who or what was in the way
          let met = null
          for (let i = 0; i < walker.numComputedCollisions(); i++) {
            const other = characters.get(walker.computedCollision(i).collider?.handle)
            if (other) met = other.tag
          }
          const wanted = Math.hypot(dx, dz)
          return { x: me.x, z: me.z, met, blocked: wanted > 1e-4 && Math.hypot(got.x, got.z) < wanted * 0.4 }
        },
        /** Put it somewhere without walking there. */
        place(nx, nz) {
          me.x = nx
          me.z = nz
          body.setTranslation({ x: nx, y: district.heightAt(nx, nz) + BODY.centre, z: nz }, true)
        },
        remove() {
          characters.delete(collider.handle)
          world.removeRigidBody(body)
        },
      }
      characters.set(collider.handle, me)
      return me
    },

    /** Drop `n` balls from above a point. Returns { bodies, remove }. */
    balls(n, x, z) {
      const floor = district.heightAt(x, z)
      const side = Math.ceil(Math.cbrt(n))
      const bodies = []
      for (let i = 0; i < n; i++) {
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.dynamic().setTranslation(x + ((i % side) - side / 2) * 1.2, floor + 12 + Math.floor(i / (side * side)) * 1.2, z + ((Math.floor(i / side) % side) - side / 2) * 1.2),
        )
        world.createCollider(RAPIER.ColliderDesc.ball(0.45).setRestitution(0.5).setCollisionGroups(groups(BALL, PARCEL | OBSTACLE | BALL | CHARACTER)), body)
        bodies.push(body)
      }
      return { bodies, remove: () => bodies.forEach((body) => world.removeRigidBody(body)) }
    },

    /** Advance one tick. `touched(tag)` is called for each character a ball has just hit. */
    step(touched) {
      world.step(events)
      events.drainCollisionEvents((a, b, started) => {
        if (!started) return
        const who = characters.get(a) || characters.get(b)
        if (who && !(characters.get(a) && characters.get(b))) touched?.(who.tag)
      })
    },
    free() {
      events.free()
      world.free()
    },
  }
}
