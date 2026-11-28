// The recorder: the canvas and the sound into one video file, or a plain reason why not.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRecorder, pickType, clockText, TYPES } from '../src/record.js'

function studio({ can = ['video/webm'] } = {}) {
  const made = []
  class Recorder {
    static isTypeSupported = (type) => can.includes(type)
    constructor(stream, options) {
      Object.assign(this, { stream, options, mimeType: options.mimeType || 'video/webm;codecs=vp8' })
      made.push(this)
    }
    start(slice) {
      this.slice = slice
    }
    stop() {
      this.ondataavailable({ data: new Blob(['tail']) })
      this.onstop()
    }
  }
  const tracks = []
  const stopped = []
  const canvas = { captureStream: (fps) => ({ fps, addTrack: (t) => tracks.push(t), getVideoTracks: () => [{ stop: () => stopped.push('video') }] }) }
  let now = 0
  return { made, tracks, stopped, canvas, Recorder, tick: (ms) => (now += ms), clock: () => now, today: () => new Date(2026, 10, 28, 20, 5) }
}

test('MP4 is chosen where the browser can make one, WebM otherwise, and the browser decides if it knows neither', () => {
  assert.equal(pickType(() => true), TYPES[0])
  assert.match(pickType((t) => t.startsWith('video/webm')), /^video\/webm;codecs=vp9/)
  assert.equal(pickType(() => false), '')
  assert.equal(clockText(75.9), '1:15')
})

test('it records the canvas with the sound, and hands back a named video', async () => {
  const s = studio({ can: ['video/mp4'] })
  const recorder = createRecorder({ canvas: s.canvas, sound: () => ['music', 'rain'], name: 'showcase-840000', Recorder: s.Recorder, clock: s.clock, today: s.today })
  assert.equal(recorder.start(), true)
  assert.equal(recorder.start(), true) // pressed twice: still one recording
  assert.equal(s.made.length, 1)
  assert.deepEqual(s.tracks, ['music', 'rain'])
  assert.equal(s.made[0].stream.fps, 30)
  assert.deepEqual(s.made[0].options, { mimeType: 'video/mp4', videoBitsPerSecond: 8_000_000 })
  assert.equal(s.made[0].slice, 1000)
  s.made[0].ondataavailable({ data: new Blob(['first second']) })
  s.made[0].ondataavailable({ data: new Blob([]) }) // an empty piece is not kept
  s.tick(65_000)
  assert.equal(clockText(recorder.seconds()), '1:05')
  const video = await recorder.stop()
  assert.equal(video.name, 'showcase-840000-20261128-2005.mp4')
  assert.equal(video.type, 'video/mp4')
  assert.equal(await video.blob.text(), 'first secondtail')
  assert.equal(recorder.recording, false)
  assert.deepEqual(s.stopped, ['video'])
  assert.match(recorder.note, /recorded 1:05/)
  assert.equal(await recorder.stop(), null) // nothing more to stop
})

test('sound that cannot be had still leaves a silent video; a browser with no recorder says so', async () => {
  const s = studio()
  const silent = createRecorder({ canvas: s.canvas, sound: () => { throw new Error('no audio here') }, Recorder: s.Recorder, clock: s.clock, today: s.today })
  assert.equal(silent.start(), true)
  assert.match((await silent.stop()).name, /\.webm$/)

  const none = createRecorder({ canvas: s.canvas, Recorder: undefined })
  assert.equal(none.start(), false)
  assert.match(none.note, /cannot record/)
  const noStream = createRecorder({ canvas: {}, Recorder: s.Recorder })
  assert.equal(noStream.start(), false)
  const broken = createRecorder({ canvas: { captureStream: () => { throw new Error('tainted') } }, Recorder: s.Recorder })
  assert.equal(broken.start(), false)
  assert.match(broken.note, /could not start recording: tainted/)
})
