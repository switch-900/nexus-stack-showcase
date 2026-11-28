// Music from an inscription: played the way its type calls for, or a plain reason why not.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMusic } from '../src/music.js'

const id = 'ab'.repeat(32) + 'i0'
function fakeAudio(refuseFirst = false) {
  const made = []
  let refused = !refuseFirst
  const makeAudio = (src) => {
    const el = { src, plays: 0, pauses: 0, play: async () => (refused ? el.plays++ : ((refused = true), Promise.reject(Object.assign(new Error('play() failed'), { name: 'NotAllowedError' })))), pause: () => el.pauses++ }
    made.push(el)
    return el
  }
  return { made, makeAudio }
}

test('a sound file is played by the browser, looping, straight from /content', async () => {
  const { made, makeAudio } = fakeAudio()
  const music = createMusic({ id, info: async () => ({ content_type: 'audio/mpeg' }), makeAudio })
  music.play() // asked for before it has even been read: it starts when it is ready
  await music.ready
  await new Promise((r) => setTimeout(r))
  assert.equal(made.length, 1)
  assert.equal(made[0].src, '/content/' + id)
  assert.equal(made[0].loop, true)
  assert.equal(made[0].plays, 1)
  assert.equal(music.playing, true)
  assert.match(music.note, /playing inscription abababab… \(audio\/mpeg\)/)
  await music.play()
  assert.equal(made[0].plays, 1, 'pressing again does not start it twice')
  music.pause()
  assert.equal(made[0].pauses, 1)
  assert.equal(music.playing, false)
})

test('a browser that refuses sound before a press is waited for, not treated as a failure', async () => {
  const { made, makeAudio } = fakeAudio(true)
  const music = createMusic({ id, info: async () => ({ content_type: 'audio/ogg;codecs=opus' }), makeAudio })
  await music.ready
  await music.play()
  assert.equal(music.playing, false)
  assert.match(music.note, /starts at your first tap/)
  await music.play() // the tap
  assert.equal(music.playing, true)
  assert.equal(made[0].plays, 1)
})

test('a MIDI file is played by the synth from the stack', async () => {
  const calls = []
  class Synth {
    loadMIDI(data) { calls.push(['loadMIDI', data.byteLength]) }
    setLoop(n) { calls.push(['setLoop', n]) }
    playMIDI() { calls.push(['playMIDI']) }
    stopMIDI() { calls.push(['stopMIDI']) }
  }
  const music = createMusic({ id, info: async () => ({ content_type: 'audio/midi' }), loadSynth: async () => Synth, read: async () => new ArrayBuffer(64) })
  await music.ready
  await music.play()
  music.pause()
  assert.deepEqual(calls, [['loadMIDI', 64], ['setLoop', 1], ['playMIDI'], ['stopMIDI']])
})

test('an inscription that is not sound, or cannot be read, gives a plain reason', async () => {
  const page = createMusic({ id, info: async () => ({ content_type: 'text/html;charset=utf-8' }) })
  await page.ready
  await page.play()
  assert.equal(page.playing, false)
  assert.match(page.note, /cannot be played: it is text\/html, which is not sound/)

  const gone = createMusic({ id, info: async () => Promise.reject(new Error('ord /r/inscription/x -> 404')) })
  await gone.ready
  assert.match(gone.note, /cannot be played: it could not be read from chain/)
})
