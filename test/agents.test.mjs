// The autonomous avatars: each one's own mind (src/agents/brain.js) and a society of
// them talking through a network (src/agents/society.js, here over the simulated mesh).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createAgent, validChat, LIMITS, INTERESTS } from '../src/agents/brain.js'
import { createSociety } from '../src/agents/society.js'
import { joinRoom } from '../src/stack/net.js'
import { createSimMesh } from '../src/sim/mesh.js'

/** Two or more minds wired straight to each other, on a clock the test controls. */
function wire(agents, settings = { social: 1, chat: 1, intelligence: 1 }) {
  const sent = []
  agents.forEach((a, i) => (a.id = 'id-' + i))
  const run = (from, to, stepSeconds = 0.4) => {
    for (let now = from; now < to; now += stepSeconds)
      for (const a of agents)
        a.think(now, {
          others: agents.filter((o) => o !== a).map((o) => ({ id: o.id, name: o.name, x: o.x, z: o.z, agent: true })),
          places: [],
          settings,
          speak: (msg) => {
            sent.push({ at: now, from: a.id, ...msg })
            for (const o of agents) if (o !== a) o.hear(msg, a.id, now, { name: a.name })
          },
        })
  }
  return { sent, run }
}
const pair = () => [createAgent({ name: 'Mira', seed: 'a', x: 0, z: 0 }), createAgent({ name: 'Tobi', seed: 'b', x: 1, z: 0 })]

test('each avatar has its own personality and interests, the same every time for the same seed', () => {
  const a = createAgent({ name: 'A', seed: 's-1' })
  const again = createAgent({ name: 'A', seed: 's-1' })
  const b = createAgent({ name: 'B', seed: 's-2' })
  assert.deepEqual(a.traits, again.traits)
  assert.deepEqual(a.interests, again.interests)
  assert.notDeepEqual(a.traits, b.traits)
  assert.equal(new Set(a.interests).size, 3)
  assert.ok(a.interests.every((i) => INTERESTS.includes(i)))
})

test('two avatars standing together start a conversation by themselves, and it ends', () => {
  const agents = pair()
  const { sent, run } = wire(agents)
  run(0, 120)

  assert.ok(sent.length >= 3, 'they talked')
  assert.equal(sent[0].k, 'hi')
  assert.ok(sent.some((m) => m.k === 'bye'), 'someone said goodbye')
  assert.ok(sent.every(validChat), 'every message has the agreed shape')
  const first = sent.filter((m) => m.c === sent[0].c)
  assert.ok(first.length <= LIMITS.maxTurn + 2, `one conversation is at most a few turns, got ${first.length}`)
  assert.ok(first.at(-1).at < 60, 'and is over well inside a minute')
})

test('the same two wait before talking again, and nobody floods', () => {
  const agents = pair()
  const { sent, run } = wire(agents)
  run(0, 600)

  const starts = sent.filter((m) => m.k === 'hi').map((m) => m.at)
  assert.ok(starts.length >= 2, 'they do talk again later')
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= LIMITS.pairCooldown - 1, `gap of ${starts[i] - starts[i - 1]}s between conversations`)
  for (const a of agents) {
    const mine = sent.filter((m) => m.from === a.id)
    for (let i = 3; i < mine.length; i++) assert.ok(mine[i].at - mine[i - 3].at >= 1.4, 'never four lines in under a second and a half')
  }
  assert.ok(sent.length < 600 / 2, `ten minutes together is ${sent.length} lines, not a stream`)
})

test('an avatar does not say the same line twice running', () => {
  const agents = pair()
  const { sent, run } = wire(agents)
  run(0, 600)
  for (const a of agents) {
    const lines = sent.filter((m) => m.from === a.id).map((m) => m.t)
    for (let i = 1; i < lines.length; i++) assert.notEqual(lines[i], lines[i - 1])
  }
  // and does not echo what it was just told
  for (let i = 1; i < sent.length; i++) if (sent[i].c === sent[i - 1].c) assert.notEqual(sent[i].t, sent[i - 1].t)
})

test('they remember each other, and shared interests make friends', () => {
  const agents = pair()
  agents[1].interests.splice(0, 3, ...agents[0].interests) // Tobi likes what Mira likes
  const { run } = wire(agents)
  run(0, 200)
  assert.ok(agents[0].thoughts.some((t) => /friend/i.test(t.text)), 'it noticed the moment they became friends')
  run(200, 900)
  const memory = agents[0].memory.get('id-1')
  assert.equal(memory.name, 'Tobi')
  assert.ok(memory.met >= 1)
  assert.ok(memory.liking >= 0.5, `liking ${memory.liking}`)
  assert.deepEqual(agents[0].friends(), ['id-1'])
})

test('memory is bounded however many it meets', () => {
  const a = createAgent({ name: 'A', seed: 'm' })
  a.id = 'me'
  for (let i = 0; i < 200; i++) a.hear({ k: 'hi', c: 'c' + i, n: 0, to: ['me'], t: 'hello' }, 'peer-' + i, i * 100, { name: 'P' + i })
  assert.ok(a.memory.size <= LIMITS.memory)
  assert.ok(a.talk.length <= LIMITS.talk)
  assert.ok(a.thoughts.length <= LIMITS.thoughts)
})

test('at intelligence 0 an avatar only wanders: it never speaks', () => {
  const agents = pair()
  const { sent, run } = wire(agents, { social: 1, chat: 1, intelligence: 0 })
  run(0, 300)
  assert.equal(sent.length, 0)
  assert.ok(agents[0].thoughts.length > 0, 'it still decides where to go')
})

test('messages that are not exactly the agreed shape are ignored', () => {
  const a = createAgent({ name: 'A', seed: 'v' })
  a.id = 'me'
  const good = { k: 'say', c: 'x', n: 1, to: ['me'], t: 'hello' }
  assert.equal(validChat(good), true)
  for (const bad of [null, 'hi', { ...good, k: 'buy' }, { ...good, t: 'x'.repeat(500) }, { ...good, t: 5 }, { ...good, n: 99 }, { ...good, n: 1.5 }, { ...good, to: 'me' }, { ...good, to: new Array(50).fill('me') }, { ...good, topic: '<script>' }, { ...good, c: {} }]) {
    assert.equal(validChat(bad), false)
    a.hear(bad, 'someone', 1)
  }
  assert.equal(a.memory.size, 0, 'nothing was taken in')
  a.hear({ ...good, to: ['someone-else'] }, 'peer', 1)
  assert.equal(a.memory.size, 0, 'a message for someone else is not its business')
})

test('a numbered turn past the limit ends the conversation with no reply', () => {
  const a = createAgent({ name: 'A', seed: 'l' })
  a.id = 'me'
  a.hear({ k: 'say', c: 'x', n: LIMITS.maxTurn, to: ['me'], t: 'still going' }, 'peer', 1, { name: 'P' })
  assert.equal(a.reply, null)
  assert.equal(a.conv, null)
})

test('a society over a network: own identities, positions and words all carried by the mesh', async (t) => {
  const sim = createSimMesh({ degree: 4 })
  const society = createSociety({ join: (room, opts) => joinRoom(room, { ...opts, mesh: sim }), roomId: 'society-test', area: 6, hz: 12 })
  society.settings.social = 1
  society.settings.chat = 1
  await society.spawn(Array.from({ length: 8 }, (_, i) => ({ kind: i % 3 })))
  t.after(() => society.stop())

  assert.equal(new Set(society.agents.map((a) => a.id)).size, 8, 'eight identities')
  assert.equal(new Set(society.agents.map((a) => a.name)).size, 8)

  const before = sim.counters.broadcasts
  const end = Date.now() + 6000
  let last = performance.now()
  while (Date.now() < end && !(society.traffic.chatIn > 8 && society.agents.some((a) => a.talk.length > 2))) {
    await new Promise((r) => setTimeout(r, 16))
    const now = performance.now()
    society.tick((now - last) / 1000)
    last = now
  }
  assert.ok(sim.counters.broadcasts - before > 20, 'state and chat went out as broadcasts on the mesh')
  assert.ok(society.traffic.chatOut >= 2, `they spoke: ${society.traffic.chatOut} lines`)
  assert.ok(society.traffic.chatIn >= society.traffic.chatOut, 'and every line arrived over the network at the others')
  assert.equal(society.traffic.dropped, 0)
  const seen = society.agents[0].view
  assert.equal(seen.length, 7, 'an avatar sees the others through its own connection')
  assert.ok(seen.every((o) => o.agent), 'and knows they are avatars from their own state packets')
  assert.ok(society.traffic.log.length >= 2 && society.traffic.log[0].who && society.traffic.log[0].text)
})

test('pause stops thought and movement, stop makes every avatar leave the room', async () => {
  const sim = createSimMesh()
  const society = createSociety({ join: (room, opts) => joinRoom(room, { ...opts, mesh: sim }), roomId: 'society-stop' })
  await society.spawn([{}, {}, {}])
  assert.equal(sim.stats('society-stop').members, 3)
  society.pause()
  const at = society.agents.map((a) => [a.x, a.z])
  for (let i = 0; i < 30; i++) society.tick(0.1)
  assert.deepEqual(society.agents.map((a) => [a.x, a.z]), at)
  society.remove(1)
  assert.equal(sim.stats('society-stop').members, 2)
  society.stop()
  assert.equal(sim.stats('society-stop').members, 0)
  assert.equal(society.agents.length, 0)
})

test('a network that gives the whole page one identity is reported, not worked around', async () => {
  const shared = { id: 'same', roomId: 'r', peers: new Map(), on() {}, emit() {}, setState() {}, leave() {} }
  const society = createSociety({ join: async () => ({ ...shared }), roomId: 'r' })
  await assert.rejects(society.spawn([{}, {}]), /one identity/)
  assert.equal(society.agents.length, 1)
})

test('a BRC-420 avatar document is read as text: its model, and its textures in order', async () => {
  const { parseMetaverse } = await import('../src/agents/avatars.js')
  const id = (c) => c.repeat(64) + 'i0'
  const doc = `<metaverse p="brc-420" src="/content/${id('a')}" srctype="glb" name="NAME_TEST">
    <materialdata>
      <texture src="/content/${id('b')}" srctype="png" propname="diffuseMap, opacityMap"></texture>
      <texture src="/content/${id('c')}" srctype="png" propname="diffuseMap"></texture>
    </materialdata>
    <metaversepreview><previewhtml src="./"></previewhtml></metaversepreview>
    <script src="/content/${id('d')}" async></script>
    <bitmap-explorer category="owner" type="3d avatar" usable="0"></bitmap-explorer>
  </metaverse>`
  assert.deepEqual(parseMetaverse(doc), {
    name: 'NAME_TEST',
    model: id('a'),
    textures: [
      { id: id('b'), props: 'diffusemap, opacitymap' },
      { id: id('c'), props: 'diffusemap' },
    ],
    use: '3d avatar',
  })
  // the viewer script is never among what is loaded
  assert.ok(!JSON.stringify(parseMetaverse(doc)).includes(id('d')))
  for (const not of [null, 42, '', '<html><body>hello</body></html>', `<metaverse p="brc-420" src="/content/${id('a')}" srctype="html">`, `<metaverse p="other" src="/content/${id('a')}" srctype="glb">`, '<metaverse p="brc-420" src="/content/nothing" srctype="glb">'])
    assert.equal(parseMetaverse(not), null)
})

test('every candidate is looked up, and each real avatar document is reported as a type', async () => {
  const { discoverTypes } = await import('../src/agents/avatars.js')
  const id = (c) => c.repeat(64) + 'i0'
  const docs = {
    one: `<metaverse p="brc-420" src="/content/${id('a')}" srctype="glb"><texture src="/content/${id('b')}" propname="diffuseMap"></metaverse>`,
    two: `<metaverse p="brc-420" src="/content/${id('e')}" srctype="glb"></metaverse>`, // a model of its own
    page: '<html>just a page</html>',
    image: null, // not a document at all
  }
  const types = []
  const progress = []
  const tally = await discoverTypes(
    ['one', 'page', 'image', 'gone', 'two'].map((s) => ['name ' + s, s]),
    { wait: 0, read: async (s) => (s in docs ? docs[s] : Promise.reject(new Error('ord 404'))), onType: (type) => types.push(type), onProgress: (p) => progress.push(p.checked) },
  )
  assert.deepEqual(tally, { checked: 5, found: 2, rejected: 2, unread: 1, total: 5 })
  assert.deepEqual(progress, [1, 2, 3, 4, 5])
  assert.deepEqual(types, [
    { key: 1, name: 'name one', source: 'one', model: id('a'), textures: [{ id: id('b'), props: 'diffusemap' }] },
    { key: 5, name: 'name two', source: 'two', model: id('e'), textures: [] },
  ])
})

test('an avatar whose join never answers is given up on, and the society keeps those it has', async () => {
  const sim = createSimMesh()
  let joins = 0
  let lateLeft = false
  const join = (room, opts) => (++joins <= 2 ? joinRoom(room, { ...opts, mesh: sim }) : new Promise((done) => setTimeout(() => done({ leave: () => (lateLeft = true) }), 150)))
  const society = createSociety({ join, roomId: 'society-slow', joinSeconds: 0.05 })
  await assert.rejects(society.spawn([{}, {}, {}, {}]), /no answer from the network/)
  assert.equal(society.agents.length, 2)
  await new Promise((r) => setTimeout(r, 250))
  assert.equal(lateLeft, true, 'a connection that turns up late is closed, not left open')
  society.stop()
})
