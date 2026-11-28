// Music from an inscription. What the inscription is decides how it is played, and
// only the chain says what it is:
//
//   a sound file (audio/*, or a video with sound)   played by the browser, round and round
//   a MIDI file                                      played by the stack's WebAudio-TinySynth
//   anything else                                    cannot be played, and `note` says so
//
// A browser only lets a page make sound after a press, so play() is called from one.
//
//   const music = createMusic({ id, loadSynth: libs.tinySynth })
//   music.play()            // from a press; safe to call again and again
//   music.pause()
//   music.playing, music.note

import { ord } from './stack/ord.js'

export function createMusic({ id, info = ord.inscription, loadSynth, makeAudio = (src) => new Audio(src), read = (src) => fetch(src).then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('ord ' + res.status)))), volume = 0.6 }) {
  const short = id.slice(0, 8) + '…'
  const music = { id, playing: false, kind: null, note: `music: reading inscription ${short} from chain` }
  let player = null // { play(), pause() }
  let wanted = false

  const ready = info(id)
    .then(async (meta) => {
      const type = (meta.content_type || '').split(';')[0]
      music.kind = type
      if (/^(audio|video)\//.test(type) && !/midi/.test(type)) {
        const el = makeAudio('/content/' + id)
        el.loop = true
        el.volume = volume
        player = { play: () => el.play(), pause: () => el.pause() }
      } else if (/midi/.test(type)) {
        const Synth = await loadSynth()
        const synth = new Synth({ quality: 1, useReverb: 1 })
        synth.loadMIDI(await read('/content/' + id))
        synth.setLoop?.(1)
        synth.setMasterVol?.(volume)
        player = { play: async () => synth.playMIDI(), pause: () => synth.stopMIDI() }
      } else throw new Error(`it is ${type || 'of no known type'}, which is not sound`)
      music.note = `music: inscription ${short} (${type}) is ready`
      if (wanted) music.play()
    })
    .catch((err) => (music.note = `music: inscription ${short} cannot be played: ${/^ord |fetch/i.test(err.message) ? 'it could not be read from chain' : err.message}`))

  /** Start it. Call from a press: a browser refuses sound otherwise, and this will say so. */
  music.play = () => {
    wanted = true
    if (!player || music.playing) return ready
    music.playing = true // at once, so that two presses do not start it twice
    return Promise.resolve()
      .then(() => player.play())
      .then(() => (music.note = `music: playing inscription ${short} (${music.kind})`))
      .catch((err) => {
        music.playing = false
        music.note = /NotAllowed|gesture|interact/i.test(err.name + err.message) ? `music: inscription ${short} is ready, and starts at your first tap` : `music: inscription ${short} would not play: ${err.message}`
      })
  }
  music.pause = () => {
    wanted = false
    if (!music.playing) return
    music.playing = false
    player.pause()
    music.note = `music: inscription ${short} is paused`
  }
  music.ready = ready
  return music
}
