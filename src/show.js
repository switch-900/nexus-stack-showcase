// The show: press one button and watch everything the stack does, act after act,
// round and round. The show moves the camera, turns the weather, fills the district
// and plays its own music. It changes nothing a person could not change from the
// menu: every act calls the same settings the menu does.
//
// Libraries it brings in from chain, each on its own, each allowed to fail:
//   GSAP      every camera move and weather change is a GSAP tween
//   Tone.js   the music, written as it plays; rain as filtered noise; thunder
//   tooloud   Perlin noise for the wind
// Without GSAP the moves are eased by a few lines here; without Tone there is no
// sound; without tooloud the wind is a sine wave. The show goes on either way.

import { createParcelArt } from './art.js'

const ACTS = [
  {
    name: 'The block',
    note: 'the {parcels} parcels of block {bitmap} as moving art: a spiral, a globe, a sea, then each drawn back to its own place',
    seconds: 24,
    cam: (w) => ({ x: 0, z: 0, pitch: 0.5, far: w.span * 1.2 }), // far enough back to take in the whole district
    spin: 0.12,
    sky: { time: 0.34, storm: 0, rain: 0, snow: 0 },
    scale: 'day',
    enter: (w) => w.art.begin(),
    tick: (w, t) => w.art.draw(t),
    leave: (w) => w.art.end(),
  },
  {
    name: 'A day',
    note: 'the sun crosses the sky, night falls, the stars come out',
    seconds: 16,
    cam: { x: 0, z: 0, pitch: 0.22, far: 240 },
    spin: 0.05,
    sky: { time: 0.02, storm: 0, rain: 0, snow: 0 },
    scale: 'night',
  },
  {
    name: 'Storm',
    note: 'cloud, {drops} raindrops on the wind, lightning, thunder',
    seconds: 16,
    cam: { x: 0, z: 0, pitch: 0.2, far: 55 },
    spin: 0.1,
    sky: { time: 0.6, storm: 1, rain: 1, snow: 0 },
    scale: 'storm',
  },
  {
    name: 'Snow',
    note: 'the wind drops and it snows',
    seconds: 12,
    cam: { x: 0, z: 0, pitch: 0.3, far: 30 },
    spin: -0.08,
    sky: { time: 0.45, storm: 0.25, rain: 0, snow: 1 },
    scale: 'night',
  },
  {
    name: 'The society',
    note: 'avatars with minds of their own, talking over {net}',
    seconds: 18,
    cam: { pitch: 0.28, far: 8 },
    spin: 0.12,
    sky: { time: 0.5, storm: 0, rain: 0, snow: 0 },
    scale: 'day',
    enter: (w) => w.set.population(Math.max(w.S.avatars, 12)),
    tick(w, t) {
      // follow whoever spoke last, and stay with them a while
      const agents = w.society()?.agents || []
      if (!agents.length || (w.follow && t - w.followedAt < 5)) return
      const last = w.society().traffic.log.at(-1)?.who
      w.follow = agents.find((a) => a.name === last) || agents[Math.floor(t) % agents.length]
      w.followedAt = t
    },
    leave: (w) => (w.follow = null),
  },
  {
    name: 'The crowd',
    note: '{crowd} more, every one drawn as an avatar, in one draw call a part',
    seconds: 14,
    cam: { x: 0, z: 0, pitch: 0.55, far: 85 },
    spin: 0.15,
    sky: { time: 0.7, storm: 0, rain: 0, snow: 0 },
    scale: 'day',
    enter: (w) => w.S.crowd < 2000 && ((w.S.crowd = 2000), w.set.crowd(2000)),
  },
  {
    name: 'Physics',
    note: 'a thousand balls rain on the avatars: they bounce off, are kicked away, and knock people back',
    seconds: 12,
    cam: { x: 0, z: 0, pitch: 0.35, far: 26 },
    spin: 0.2,
    sky: { time: 0.72, storm: 0, rain: 0, snow: 0 },
    scale: 'day',
    enter: (w) => ((w.S.balls = 1000), w.set.balls(1000)),
    // the balls are cleared away again, so they are not lying about in the next acts
    leave: (w) => ((w.S.balls = w.ballsBefore), w.set.balls(w.ballsBefore)),
  },
  {
    name: 'The parcels',
    note: 'BRC-420 models, images, videos and sound, one on every parcel',
    seconds: 16,
    cam: { pitch: 0.3, far: 70 },
    spin: 0.25,
    sky: { time: 0.78, storm: 0, rain: 0, snow: 0 },
    scale: 'night',
    tick(w, t) {
      // fly from one parcel item to the next
      const stood = w.models()
      if (!stood.length) return
      const at = stood[Math.floor(t / 4) % stood.length].position
      if (w.cam.goal !== at) (w.cam.goal = at), w.glide(w.cam, { x: at.x, z: at.z }, 2)
    },
  },
]

const SCALES = {
  day: { notes: ['C4', 'E4', 'G4', 'A4', 'C5', 'D5'], bpm: 96 },
  night: { notes: ['D4', 'F4', 'A4', 'C5', 'E5', 'F5'], bpm: 70 },
  storm: { notes: ['A3', 'C4', 'E4', 'G4', 'A4', 'B4'], bpm: 128 },
}

/**
 *   const show = createShow(world)
 *   show.start()       // from a press, so that sound is allowed
 *   show.update(dt)    // every frame
 *   show.stop()
 *
 * world = { cam, weather, district, layout, span (metres across), S, society(), models(), stage(on), set: { population,
 *           crowd, balls }, caption(text), libs: { gsap, tone, tooloud }, facts() }
 */
export function createShow(world) {
  const w = world
  const show = { running: false, act: -1, using: {}, soundtrack: false }
  // the opening piece: the district's own parcels, moved and put back (src/art.js)
  const mesh = w.district.mesh
  const piece = createParcelArt({ matrices: mesh.instanceMatrix.array, colours: mesh.instanceColor.array })
  const redraw = () => ((mesh.instanceMatrix.needsUpdate = true), (mesh.instanceColor.needsUpdate = true))
  w.art = {
    begin() {
      mesh.frustumCulled = false // its parcels are about to be anywhere
      w.stage?.(false) // what stands on the parcels waits in the wings until they are home
    },
    draw(t) {
      if (!piece.draw(t)) w.stage?.(true)
      redraw()
    },
    end() {
      piece.restore()
      redraw()
      mesh.frustumCulled = true
      w.stage?.(true)
    },
  }
  let gsap = null
  let music = null
  let tone = null
  let elapsed = 0
  let before = null
  const slides = [] // moves in progress, when there is no GSAP to make them

  /** Ease some numbers of an object to new values. A GSAP tween when GSAP has loaded. */
  w.glide = (target, to, seconds) => {
    if (gsap) return gsap.to(target, { ...to, duration: seconds, ease: 'power2.inOut', overwrite: 'auto' })
    for (let i = slides.length - 1; i >= 0; i--) if (slides[i].target === target && Object.keys(to).some((k) => k in slides[i].to)) slides.splice(i, 1)
    slides.push({ target, to, from: Object.fromEntries(Object.keys(to).map((k) => [k, target[k]])), t: 0, seconds })
  }

  function startMusic(Tone) {
    Tone.start?.() // allowed because the show starts from a press
    const out = new Tone.Volume(-16).toDestination()
    const pad = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 1.2, decay: 0.5, sustain: 0.6, release: 3 } }).connect(out)
    const pluck = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.01, decay: 0.25, sustain: 0, release: 0.3 } }).connect(out)
    const hissLevel = new Tone.Gain(0).connect(out)
    const hiss = new Tone.Noise('pink').connect(new Tone.Filter(1600, 'lowpass').connect(hissLevel)).start()
    const boom = new Tone.MembraneSynth({ pitchDecay: 0.25, octaves: 5, envelope: { attack: 0.01, decay: 1.8, sustain: 0, release: 1 } }).connect(out)
    const tune = [0, 2, 4, 2, 5, 4, 2, 3]
    let step = 0
    let scale = SCALES.day
    const loop = new Tone.Loop((time) => {
      // a chord every two bars, and a line that walks the scale between
      // with a soundtrack playing, the show keeps to rain and thunder and leaves the tune to it
      if (show.soundtrack) return void step++
      if (step % 16 === 0) pad.triggerAttackRelease([scale.notes[0], scale.notes[2], scale.notes[4]], '1m', time, 0.35)
      if (step % 2 === 0 || scale === SCALES.storm) pluck.triggerAttackRelease(scale.notes[tune[(step >> 1) % tune.length] % scale.notes.length], '16n', time, 0.3)
      step++
    }, '8n').start(0)
    const transport = Tone.getTransport?.() ?? Tone.Transport
    transport.start()
    return {
      scale(name) {
        scale = SCALES[name] || SCALES.day
        transport.bpm.rampTo(scale.bpm, 2)
      },
      rain: (level) => hissLevel.gain.rampTo(level * 0.6, 0.4),
      // sound takes about three seconds a kilometre
      thunder: (metres) => setTimeout(() => show.running && boom.triggerAttackRelease('C1', 1.6, undefined, Math.max(0.2, 1 - metres / 300)), (metres / 340) * 1000),
      stop() {
        transport.stop()
        loop.dispose()
        hiss.stop()
        for (const node of [pad, pluck, hiss, hissLevel, boom, out]) node.dispose()
      },
    }
  }

  function enter(index) {
    const last = ACTS[show.act]
    last?.leave?.(w)
    show.act = index
    elapsed = 0
    const act = ACTS[index]
    act.enter?.(w)
    w.glide(w.cam, typeof act.cam === 'function' ? act.cam(w) : act.cam, 3)
    w.glide(w.weather.want, { storm: act.sky.storm, rain: act.sky.rain, snow: act.sky.snow }, 3)
    w.weather.want.time = act.sky.time
    music?.scale(act.scale)
    const facts = w.facts()
    w.caption(`${index + 1}/${ACTS.length} · ${act.name}: ${act.note.replace(/\{(\w+)\}/g, (_, key) => facts[key] ?? '')}`)
  }

  show.start = () => {
    if (show.running) return
    show.running = true
    before = { crowd: w.S.crowd, balls: w.S.balls, want: { ...w.weather.want } }
    w.ballsBefore = before.balls
    // each library is asked for on its own, and the show does not wait for any of them
    const bring = (name, load, use) =>
      load()
        .then((lib) => (show.running && use(lib), (show.using[name] = true)))
        .catch(() => (show.using[name] = false))
    bring('GSAP', w.libs.gsap, (lib) => (gsap = lib))
    bring('tooloud', w.libs.tooloud, (lib) => (w.weather.noise = (x, y) => lib.Perlin.noise(x, y, 0)))
    bring('Tone.js', w.libs.tone, (Tone) => {
      tone = Tone
      music = startMusic(Tone)
      music.scale(ACTS[show.act]?.scale)
      w.weather.onThunder = music.thunder
    })
    enter(0)
  }

  show.stop = () => {
    if (!show.running) return
    show.running = false
    ACTS[show.act]?.leave?.(w)
    show.act = -1
    gsap?.killTweensOf(w.cam)
    gsap?.killTweensOf(w.weather.want)
    slides.length = 0
    music?.stop()
    music = null
    w.weather.onThunder = null
    Object.assign(w.weather.want, before.want)
    // what the show turned on is turned back to how it was found
    if (w.S.crowd !== before.crowd) (w.S.crowd = before.crowd), w.set.crowd(before.crowd)
    if (w.S.balls !== before.balls) (w.S.balls = before.balls), w.set.balls(before.balls)
    w.follow = null
    w.caption('')
  }

  /** Every frame while it runs. */
  show.update = (dt) => {
    if (!show.running) return
    const act = ACTS[show.act]
    elapsed += dt
    if (elapsed >= act.seconds) return enter((show.act + 1) % ACTS.length)
    act.tick?.(w, elapsed, dt)
    w.cam.heading += act.spin * dt
    if (w.follow) (w.cam.x += (w.follow.x - w.cam.x) * Math.min(1, dt * 2)), (w.cam.z += (w.follow.z - w.cam.z) * Math.min(1, dt * 2))
    music?.rain(w.weather.now.rain)
    for (let i = slides.length - 1; i >= 0; i--) {
      const s = slides[i]
      s.t = Math.min(1, s.t + dt / s.seconds)
      const k = s.t * s.t * (3 - 2 * s.t)
      for (const key in s.to) s.target[key] = s.from[key] + (s.to[key] - s.from[key]) * k
      if (s.t >= 1) slides.splice(i, 1)
    }
  }

  /** Jump straight to an act. */
  show.go = (index) => show.running && enter(((index % ACTS.length) + ACTS.length) % ACTS.length)
  /** How far through the act it is, 0 to 1. */
  show.progress = () => (show.running ? Math.min(1, elapsed / ACTS[show.act].seconds) : 0)
  /**
   * A browser only lets a page make sound after a press. A show that started by
   * itself is silent until this is called from one.
   */
  show.unmute = () => {
    const state = tone?.getContext?.().state ?? tone?.context?.state
    if (show.running && tone && state !== 'running') tone.start?.()
  }
  /** Each act's name and what it shows, with the facts filled in. */
  show.programme = () => ACTS.map((act) => ({ name: act.name, note: act.note.replace(/\{(\w+)\}/g, (_, key) => w.facts()[key] ?? '') }))
  show.acts = ACTS
  /** Tone.js, once it has arrived: for anything that wants to listen in on the show's sound. */
  show.tone = () => tone
  return show
}
