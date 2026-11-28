// One autonomous avatar's mind: what it is like, what it remembers, what it decides
// to do next and what it says. Pure logic: no three.js, no network, no clock of its
// own. The society (society.js) feeds it what it can see and carries its words.
//
// Nothing here is scripted from outside. Each agent chooses its own goal from its
// own traits and memory, and writes its own lines. Three limits keep a society of
// them from running away: a conversation ends after a few turns, a pair must wait
// before talking again, and an agent can only speak so often.

import { rng } from '../stack/ord.js'

export const INTERESTS = ['mining', 'parcels', 'trading', 'building', 'runes', 'art', 'music', 'exploring', 'games', 'history']
export const LIMITS = {
  memory: 12, // other avatars remembered
  places: 16, // places remembered
  thoughts: 24, // thoughts kept for the inspector
  talk: 24, // lines kept for the inspector
  group: 4, // avatars in one conversation
  maxTurn: 12, // a message numbered past this is ignored, whoever sent it
  text: 160, // characters in one line
  pairCooldown: 45, // seconds before the same two talk again
  sight: 40, // metres
  near: 2.5, // metres: close enough to talk
}

const LINES = {
  mining: ['Fees in the last block were wild.', 'I keep watching the mempool like weather.', 'Every block is a new district being born.'],
  parcels: ['The big parcels catch the light best.', 'I want a parcel on a corner like this.', 'Someone should build on that empty one.'],
  trading: ['I am waiting for the right listing.', 'Prices move faster than I walk.', 'A good trade is one both sides brag about.'],
  building: ['This place needs a tower.', 'I would put a market right here.', 'Give me a parcel and a week.'],
  runes: ['I collect runes the way others collect shoes.', 'Did you see the new etching?', 'A rune is only as good as its story.'],
  art: ['Look how the colours change across the district.', 'Everything on chain is a gallery if you squint.', 'I am hunting for a piece nobody has seen.'],
  music: ['This district has a rhythm to it.', 'I hum the block height when I walk.', 'Someone should put a stage here.'],
  exploring: ['I have not seen the far side yet.', 'Every seam between parcels goes somewhere.', 'I would rather get lost than stand still.'],
  games: ['Race you to the next parcel.', 'I am keeping score of who I have met.', 'This would make a good arena.'],
  history: ['This block is older than most of us.', 'Every transaction here happened once, for real.', 'I like knowing what stood here before.'],
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const keep = (list, item, max) => (list.push(item), list.length > max && list.shift(), item)

/** A message is only acted on if it has exactly this shape. Anything else is dropped. */
export function validChat(m) {
  return (
    !!m &&
    typeof m === 'object' &&
    ['hi', 'say', 'bye'].includes(m.k) &&
    typeof m.t === 'string' &&
    m.t.length > 0 &&
    m.t.length <= LIMITS.text &&
    Number.isInteger(m.n) &&
    m.n >= 0 &&
    m.n <= LIMITS.maxTurn &&
    typeof m.c === 'string' &&
    m.c.length <= 40 &&
    (m.to === undefined || (Array.isArray(m.to) && m.to.length <= LIMITS.group && m.to.every((id) => typeof id === 'string' && id.length <= 80))) &&
    (m.topic === undefined || INTERESTS.includes(m.topic))
  )
}

/**
 *   const agent = createAgent({ name: 'Mira', kind: 0, seed: 'society-1-0' })
 *   agent.id = room.id                      // its own identity on the network
 *   agent.think(now, view)                  // a few times a second
 *   agent.step(dt)                          // every tick: { dx, dz } it wants to move
 *   agent.hear(message, from, now)          // a chat message that arrived for it
 *
 * view = { others: [{ id, name, x, z, agent }], places: [{ id, name, x, z }],
 *          settings: { social, chat, intelligence }, speak(message), llm? }
 */
export function createAgent({ name, kind = 0, seed, x = 0, z = 0 }) {
  const rand = rng('agent:' + seed)
  const pool = [...INTERESTS]
  const interests = Array.from({ length: 3 }, () => pool.splice(Math.floor(rand() * pool.length), 1)[0])
  const a = {
    id: null,
    name,
    kind,
    traits: { sociable: rand.range(0.15, 1), curious: rand.range(0.15, 1), calm: rand.range(0, 0.8) },
    interests,
    x,
    z,
    heading: rand() * Math.PI * 2,
    speed: 0,
    goal: { type: 'idle', until: 0 },
    memory: new Map(), // id -> { name, met, last, liking, topic }
    places: new Map(), // place id -> { name, at }
    thoughts: [], // [{ at, text }]
    talk: [], // [{ at, who, text }]
    conv: null, // { c, with: Set, turns, max, last, topic }
    reply: null, // { at, c, n, to }
    wait: new Map(), // id -> time they can talk again
    said: [],
    tokens: 2,
    refilled: 0,
    spoke: 0,
    paused: false,
  }

  /** Lines lately said or heard, so that it neither repeats itself nor echoes. */
  const heard = (text) => {
    keep(a.said, text, 10)
    const tail = text.split('? ').pop()
    if (tail !== text) keep(a.said, tail, 10)
  }
  const note = (now, text) => keep(a.thoughts, { at: now, text }, LIMITS.thoughts)
  const friends = () => [...a.memory].filter(([, m]) => m.liking >= 0.5).map(([id]) => id)
  const recall = (id, who, now) => {
    let m = a.memory.get(id)
    if (!m) {
      if (a.memory.size >= LIMITS.memory) {
        // forget whoever was met longest ago, unless they are a friend
        const old = [...a.memory].sort((p, q) => p[1].liking - q[1].liking || p[1].last - q[1].last)[0]
        a.memory.delete(old[0])
      }
      a.memory.set(id, (m = { name: who || id.slice(0, 6), met: 0, last: now, liking: 0, topic: null }))
    }
    if (who) m.name = who
    return m
  }

  /** Words of its own: from what it likes, who it is talking to and where it has been. */
  function compose(kind, partner, topic) {
    const m = partner && a.memory.get(partner)
    const who = m?.name || 'friend'
    const mine = topic && a.interests.includes(topic)
    const place = [...a.places.values()].pop()
    let options
    if (kind === 'hi')
      options = m?.met > 1
        ? [`Back again, ${who}?`, `${who}! Still thinking about ${m.topic || a.interests[0]}?`, `Good to see you again, ${who}.`]
        : [`Hi ${who}, I'm ${a.name}. I'm into ${a.interests[0]}.`, `Hello ${who}. New around here?`, `${a.name} here. What do you make of this district?`]
    else if (kind === 'bye') options = [`Good talking, ${who}. See you around.`, place ? `I'm off, there's more past ${place.name}.` : `I'm off to see the far side.`, `Catch you later, ${who}.`]
    else {
      const about = mine ? topic : rand.pick(a.interests)
      options = [...LINES[about]]
      if (mine) options.unshift(`You like ${topic} too? ${rand.pick(LINES[topic])}`)
      if (place) options.push(`I just came from ${place.name}. Worth the walk.`)
      if (m?.topic && m.met > 1) options.push(`Last time you talked about ${m.topic}. Still on that?`)
      topic = about
    }
    // never a line it used, or was just told, a moment ago
    const unused = (line) => !a.said.some((used) => line.endsWith(used))
    let fresh = options.filter(unused)
    // run dry on this subject: anything else it cares about, then a nod
    if (!fresh.length) fresh = a.interests.flatMap((i) => LINES[i]).filter(unused)
    if (!fresh.length) fresh = ['Tell me more.', 'I had not thought of that.', 'Go on.', 'Is that so?'].filter(unused)
    const text = (fresh.length ? rand.pick(fresh) : 'Hm.').slice(0, LIMITS.text)
    heard(text)
    return { text, topic }
  }

  function say(now, view, kind, to, n, c, topic) {
    if (a.tokens < 1) return false
    a.tokens--
    a.spoke++
    const first = to[0]
    const done = ({ text, topic: about }) => {
      keep(a.talk, { at: now, who: a.name, text }, LIMITS.talk)
      view.speak({ k: kind, c, n, to, t: text, ...(about ? { topic: about } : {}) })
    }
    const local = compose(kind, first, topic)
    // the higher intelligence level may ask a language model for the line; its own words are the fallback
    if (view.settings.intelligence >= 2 && view.llm && kind === 'say')
      Promise.resolve(view.llm({ me: a.name, interests: a.interests, partner: a.memory.get(first)?.name, history: a.talk.slice(-6), topic }))
        .then((text) => done(typeof text === 'string' && text.trim() ? { text: text.trim().slice(0, LIMITS.text), topic: local.topic } : local))
        .catch(() => done(local))
    else done(local)
    return true
  }

  function endConversation(now, why) {
    if (!a.conv) return
    for (const id of a.conv.with) a.wait.set(id, now + LIMITS.pairCooldown)
    note(now, why)
    a.conv = null
    a.reply = null
    a.goal = { type: 'idle', until: 0 }
  }

  a.think = (now, view) => {
    if (a.paused) return
    const { social, chat, intelligence } = view.settings
    // may speak about once every few seconds, faster when conversation is turned up
    const every = 6 - 4.5 * chat
    if (now - a.refilled >= every) (a.tokens = Math.min(3, a.tokens + 1)), (a.refilled = now)

    const seen = view.others
      .map((o) => ({ ...o, far: Math.hypot(o.x - a.x, o.z - a.z) }))
      .filter((o) => o.far < LIMITS.sight)
      .sort((p, q) => p.far - q.far)
    a.seen = seen.length

    // somewhere new close by is worth remembering
    for (const place of view.places) {
      if (a.places.has(place.id) || Math.hypot(place.x - a.x, place.z - a.z) > 12) continue
      if (a.places.size >= LIMITS.places) a.places.delete(a.places.keys().next().value)
      a.places.set(place.id, { name: place.name, at: now })
      note(now, `Found ${place.name}.`)
      if (a.goal.type === 'visit' && a.goal.place === place.id) a.goal.until = 0
    }

    // in a conversation: answer when it is its turn, leave when it has gone quiet
    if (a.conv) {
      const partners = seen.filter((o) => a.conv.with.has(o.id))
      if (!partners.length || partners[0].far > LIMITS.near * 4) return endConversation(now, 'They walked off, so I did too.')
      if (now - a.conv.last > 12) return endConversation(now, 'It went quiet. Moving on.')
      a.goal = { type: 'talk', x: partners[0].x, z: partners[0].z, until: now + 5 }
      if (a.reply && now >= a.reply.at) {
        const { c, n } = a.reply
        const to = [...a.conv.with].slice(0, LIMITS.group)
        const closing = a.conv.turns >= a.conv.max || n >= LIMITS.maxTurn - 1
        if (say(now, view, closing ? 'bye' : 'say', to, n, c, a.conv.topic)) {
          a.reply = null
          a.conv.turns++
          a.conv.last = now
          if (closing) endConversation(now, `Said goodbye to ${a.memory.get(to[0])?.name || 'them'}.`)
        }
      }
      return
    }

    if (a.goal.until > now && a.goal.type !== 'idle') {
      // reached whoever it set out to meet: say hello
      if (a.goal.type === 'approach') {
        const target = seen.find((o) => o.id === a.goal.who)
        if (!target) a.goal.until = 0
        else {
          a.goal.x = target.x
          a.goal.z = target.z
          if (target.far < LIMITS.near && a.tokens >= 1) {
            const c = a.id.slice(-6) + '-' + Math.floor(now * 10).toString(36)
            recall(target.id, target.name, now).met++
            a.conv = { c, with: new Set([target.id]), turns: 1, max: 2 + Math.round((1 - a.traits.calm) * 3 + a.traits.sociable * 2), last: now, topic: null }
            say(now, view, 'hi', [target.id], 0, c)
            note(now, `Saying hello to ${target.name}.`)
          }
        }
      } else if (a.goal.type === 'follow') {
        const friend = seen.find((o) => o.id === a.goal.who)
        if (!friend) a.goal.until = 0
        else (a.goal.x = friend.x + 1.5), (a.goal.z = friend.z + 1.5)
      } else if (Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 1.5) a.goal.until = 0
      if (a.goal.until > now) return
    }

    // choose what to do next, each choice weighed by what this avatar is like
    const options = [{ w: 1, type: 'wander' }]
    if (rand() < a.traits.calm * 0.3) options.push({ w: 0.6, type: 'rest' })
    const unseen = view.places.filter((pl) => !a.places.has(pl.id))
    if (unseen.length) options.push({ w: 0.7 * a.traits.curious, type: 'visit', place: rand.pick(unseen) })
    if (intelligence >= 1 && social > 0) {
      for (const o of seen.slice(0, 6)) {
        if ((a.wait.get(o.id) || 0) > now) continue
        const m = a.memory.get(o.id)
        options.push({ w: 2.5 * social * a.traits.sociable * (1 + (m?.liking || 0)) * (o.agent ? 1 : 1.5), type: 'approach', who: o })
      }
      for (const id of friends()) {
        const friend = seen.find((o) => o.id === id)
        if (friend) options.push({ w: 0.8 * social, type: 'follow', who: friend })
      }
    }
    let roll = rand() * options.reduce((sum, o) => sum + o.w, 0)
    const pick = options.find((o) => (roll -= o.w) <= 0) || options[0]
    if (pick.type === 'approach') (a.goal = { type: 'approach', who: pick.who.id, x: pick.who.x, z: pick.who.z, until: now + 20 }), note(now, `${pick.who.name} is nearby. Going over.`)
    else if (pick.type === 'follow') (a.goal = { type: 'follow', who: pick.who.id, x: pick.who.x, z: pick.who.z, until: now + 15 }), note(now, `Walking with ${pick.who.name} for a while.`)
    else if (pick.type === 'visit') (a.goal = { type: 'visit', place: pick.place.id, x: pick.place.x, z: pick.place.z, until: now + 60 }), note(now, `Heading to ${pick.place.name}. Never been.`)
    else if (pick.type === 'rest') (a.goal = { type: 'rest', x: a.x, z: a.z, until: now + rand.range(3, 8) }), note(now, 'Stopping to look around.')
    else {
      const reach = view.area ?? 60
      a.goal = { type: 'wander', x: clamp(a.x + rand.range(-25, 25), -reach, reach), z: clamp(a.z + rand.range(-25, 25), -reach, reach), until: now + 20 }
      note(now, 'Wandering.')
    }
  }

  /** Where it wants to go this tick, steering round anyone in the way. */
  a.step = (dt, others = []) => {
    if (a.paused || a.goal.type === 'rest' || a.goal.type === 'idle') return (a.speed = 0), { dx: 0, dz: 0 }
    let vx = a.goal.x - a.x
    let vz = a.goal.z - a.z
    const far = Math.hypot(vx, vz)
    const stop = a.goal.type === 'talk' ? 1.6 : 0.4
    if (far < stop) return (a.speed = 0), (a.heading = Math.atan2(vx, vz)), { dx: 0, dz: 0 }
    vx /= far
    vz /= far
    // step aside from anyone within arm's reach
    for (const o of others) {
      const ox = a.x - o.x
      const oz = a.z - o.z
      const gap = Math.hypot(ox, oz)
      if (gap > 0.01 && gap < 1.4) (vx += (ox / gap) * (1.4 - gap) * 1.5), (vz += (oz / gap) * (1.4 - gap) * 1.5)
    }
    const len = Math.hypot(vx, vz) || 1
    // a brisk walk to catch someone up or keep up with a friend, a stroll otherwise
    a.speed = a.goal.type === 'follow' || a.goal.type === 'approach' ? 2.2 : 1.4
    a.heading = Math.atan2(vx, vz)
    return { dx: (vx / len) * a.speed * dt, dz: (vz / len) * a.speed * dt }
  }

  /**
   * A chat message that reached this avatar over the network. `direct` is set by the
   * society for a human speaking nearby without naming anyone.
   */
  a.hear = (msg, from, now, { name: who, direct = false } = {}) => {
    if (a.paused || !validChat(msg) || from === a.id) return
    const mine = direct || msg.to?.includes(a.id)
    if (!mine) return
    const m = recall(from, who, now)
    keep(a.talk, { at: now, who: m.name, text: msg.t }, LIMITS.talk)
    heard(msg.t)
    m.last = now
    if (msg.k === 'hi') m.met++
    if (msg.topic) {
      m.topic = msg.topic
      const was = m.liking
      m.liking = clamp(m.liking + (a.interests.includes(msg.topic) ? 0.2 : -0.03), -1, 1)
      if (was < 0.5 && m.liking >= 0.5) note(now, `${m.name} likes ${msg.topic} as much as I do. A friend.`)
    }
    if (msg.k === 'bye') {
      if (a.conv?.with.delete(from) && !a.conv.with.size) endConversation(now, `${m.name} said goodbye.`)
      a.wait.set(from, now + LIMITS.pairCooldown)
      return
    }
    if (!a.conv) {
      if ((a.wait.get(from) || 0) > now && !direct) return // talked a moment ago: let it rest
      a.conv = { c: msg.c, with: new Set([from]), turns: 0, max: 2 + Math.round((1 - a.traits.calm) * 3 + a.traits.sociable * 2), last: now, topic: msg.topic || null }
      note(now, `${m.name} started talking to me.`)
    } else if (a.conv.with.size < LIMITS.group) a.conv.with.add(from) // someone joining makes it a group
    else return
    a.conv.last = now
    a.conv.topic = msg.topic || a.conv.topic
    // the last numbered turn has been used: this conversation is over, with no reply
    if (msg.n >= LIMITS.maxTurn - 1) return endConversation(now, `Talked enough with ${m.name}.`)
    // answer after a pause, once, however many people spoke
    a.reply = { at: now + 1.2 + rand() * 1.8, c: a.conv.c, n: msg.n + 1 }
  }

  a.friends = friends
  /** Record a thought from outside, such as being blocked by something solid. */
  a.note = (text) => note(a.thoughts.at(-1)?.at ?? 0, text)
  return a
}
