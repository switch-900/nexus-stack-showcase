// A society of autonomous avatars. Each one joins the room itself, through the
// stack's own joinRoom(), so each has its own identity on the network. What an
// avatar knows of the others is what its own connection tells it: where they are
// comes from their state packets, what they say from their chat messages. Nothing
// is passed between avatars behind the network's back.
//
//   const society = createSociety({ join: joinRoom, roomId, places })
//   await society.spawn([{ name: 'Mira', kind: 0 }, ...])
//   society.tick(dt)            // every game tick
//   society.pause() / resume() / stop()
//
// `join` is joinRoom, or joinRoom bound to a simulated mesh: the society does not
// know or care which. Agents never touch a wallet or the market: this file and
// brain.js import neither.

import { createAgent, validChat, LIMITS } from './brain.js'

const NAMES = ['Mira', 'Tobi', 'Ansel', 'Juno', 'Kato', 'Lena', 'Odo', 'Pia', 'Rafe', 'Suki', 'Tam', 'Uli', 'Vero', 'Wren', 'Xan', 'Yara', 'Zeb', 'Bix', 'Cleo', 'Dov']
const HUMAN_RANGE = 15 // metres: a person speaking this close is speaking to the avatars around them

/** A join that has not answered in `seconds` is given up on. If it answers later, that connection is closed. */
function inTime(joining, seconds) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      joining.then((late) => late.leave()).catch(() => {})
      reject(new Error(`no answer from the network in ${seconds} seconds`))
    }, seconds * 1000)
    joining.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export function createSociety({ join, roomId, secret, places = [], area = 60, seed = 1, hz = 5, llm, joinSeconds = 20, clock = () => performance.now() / 1000 }) {
  const agents = []
  const settings = { social: 0.6, chat: 0.5, intelligence: 1 }
  const traffic = { chatOut: 0, chatIn: 0, bytesOut: 0, bytesIn: 0, dropped: 0, log: [], rate: { chat: 0, bytes: 0, state: 0 }, ms: 0 }
  let running = true
  let lastRate = clock()
  let lastCount = { chat: 0, bytes: 0 }
  let cursor = 0
  let cost = 0
  let born = 0

  const society = {
    agents,
    settings,
    traffic,
    places,
    /** Replace to move avatars through a physics world: (agent, dx, dz) => { x, z }. */
    move: (agent, dx, dz) => ({ x: agent.x + dx, z: agent.z + dz }),
    /** Set to be told each line an avatar says: (agent, message) => {}. */
    onSay: null,
    /** Replace to give the ground a height. */
    heightAt: () => 0,
    get running() {
      return running
    },

    /** Add avatars, one network identity each. `kinds` is [{ name?, kind }]. */
    async spawn(kinds) {
      const added = []
      for (const { name, kind = 0 } of kinds) {
        const n = born++
        const who = name || NAMES[n % NAMES.length] + (n >= NAMES.length ? '-' + Math.floor(n / NAMES.length) : '')
        const angle = n * 2.4
        const far = 4 + Math.sqrt(n) * 3
        const agent = createAgent({ name: who, kind, seed: `${seed}-${n}`, x: Math.cos(angle) * far, z: Math.sin(angle) * far })
        const room = await inTime(join(roomId, { nick: who, secret, hz }), joinSeconds)
        if (agents.some((other) => other.id === room.id)) {
          room.leave()
          throw new Error('this network gives one identity to the whole page, so each avatar cannot have its own')
        }
        agent.id = room.id
        agent.room = room
        agent.nextThink = 0
        // a message is counted, checked, and only then heard
        room.on('chat', (msg, from) => {
          traffic.chatIn++
          traffic.bytesIn += JSON.stringify(msg ?? null).length
          if (!validChat(msg)) return void traffic.dropped++
          const peer = room.peers.get(from)
          const s = peer?.sample()
          const direct = !msg.to && !!s && !s.a && Math.hypot(s.x - agent.x, s.z - agent.z) < HUMAN_RANGE && nearestAgentTo(agent, s)
          agent.hear(msg, from, clock(), { name: peer?.nick, direct })
        })
        agents.push(agent)
        added.push(agent)
      }
      return added
    },

    /** Remove the newest `n` avatars: each leaves the room properly. */
    remove(n) {
      for (const agent of agents.splice(Math.max(0, agents.length - n))) agent.room.leave()
    },

    tick(dt) {
      if (!running || !agents.length) return
      const started = performance.now()
      const now = clock()
      // a few avatars think each tick, so the cost is spread and no two decide in step
      const thinking = Math.max(1, Math.ceil(agents.length / 24))
      for (let i = 0; i < thinking; i++) {
        const agent = agents[cursor++ % agents.length]
        if (now < agent.nextThink) continue
        agent.nextThink = now + 0.4
        agent.view = lookAround(agent)
        agent.think(now, {
          others: agent.view,
          places,
          area,
          settings,
          llm,
          speak: (msg) => {
            const bytes = JSON.stringify(msg).length
            traffic.chatOut++
            traffic.bytesOut += bytes
            traffic.log.push({ at: now, who: agent.name, to: msg.to.map((id) => agent.memory.get(id)?.name || id.slice(0, 6)), text: msg.t })
            if (traffic.log.length > 40) traffic.log.shift()
            agent.room.emit('chat', msg)
            society.onSay?.(agent, msg)
          },
        })
      }
      for (const agent of agents) {
        const { dx, dz } = agent.step(dt, agent.view || [])
        if (dx || dz) {
          const at = society.move(agent, dx, dz)
          agent.x = at.x
          agent.z = at.z
        }
        agent.room.setState({ x: agent.x, y: society.heightAt(agent.x, agent.z), z: agent.z, h: Math.round(agent.heading * 100) / 100, a: 1, k: agent.kind })
      }
      cost += performance.now() - started
      if (now - lastRate >= 1) {
        const secs = now - lastRate
        const bytes = traffic.bytesOut + traffic.bytesIn
        traffic.rate = { chat: (traffic.chatOut - lastCount.chat) / secs, bytes: (bytes - lastCount.bytes) / secs, state: agents.length * hz }
        traffic.ms = cost / secs // milliseconds of thinking and messaging per second
        lastCount = { chat: traffic.chatOut, bytes }
        lastRate = now
        cost = 0
      }
    },

    pause() {
      running = false
    },
    resume() {
      running = true
    },
    /** Every avatar leaves the room. */
    stop() {
      running = false
      society.remove(agents.length)
    },
  }

  /** What one avatar can see, taken from its own connection. */
  function lookAround(agent) {
    const view = []
    for (const peer of agent.room.peers.values()) {
      const s = peer.sample()
      if (s && typeof s.x === 'number' && typeof s.z === 'number') view.push({ id: peer.id, name: peer.nick, x: s.x, z: s.z, agent: !!s.a })
    }
    return view
  }

  /** True when no other avatar this one can see is closer to the speaker: so one answers, not all. */
  function nearestAgentTo(agent, speaker) {
    const mine = Math.hypot(speaker.x - agent.x, speaker.z - agent.z)
    return !(agent.view || []).some((o) => o.agent && Math.hypot(speaker.x - o.x, speaker.z - o.z) < mine)
  }

  return society
}

export { LIMITS }
