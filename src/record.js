// Recording the picture, and the sound with it, to a video file. Only in the "record"
// fork of the showcase: the inscribed page has no recorder.
//
// The picture is the game's own canvas, so the video shows the district and nothing
// laid over it: no buttons, no menu, no caption. The browser does the encoding
// (MediaRecorder); MP4 where the browser can make one, because that is what posts
// anywhere, WebM otherwise.
//
//   const recorder = createRecorder({ canvas, sound: () => [audio tracks], name: 'my-game' })
//   recorder.start()                  // from a press. False, with recorder.note saying why, if it cannot
//   recorder.seconds()                // how long it has been going
//   const { blob, name } = await recorder.stop()

export const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']

/** The first kind of video this browser can record, or '' to leave the choice to it. */
export const pickType = (supported) => TYPES.find((type) => supported(type)) || ''

const two = (n) => String(n).padStart(2, '0')
/** 75 -> "1:15" */
export const clockText = (seconds) => `${Math.floor(seconds / 60)}:${two(Math.floor(seconds % 60))}`

export function createRecorder({ canvas, sound = () => [], name = 'recording', Recorder = globalThis.MediaRecorder, fps = 30, bits = 8_000_000, clock = () => performance.now(), today = () => new Date() }) {
  const recorder = { recording: false, note: '' }
  let live = null // { rec, chunks, stream, began, type }

  recorder.seconds = () => (live ? (clock() - live.began) / 1000 : 0)

  recorder.start = () => {
    if (recorder.recording) return true
    if (typeof Recorder !== 'function' || typeof canvas.captureStream !== 'function') return (recorder.note = 'this browser cannot record its own picture'), false
    try {
      const type = pickType((t) => Recorder.isTypeSupported?.(t))
      const stream = canvas.captureStream(fps)
      // sound is a bonus: a browser that will not give it up still gets a silent video
      try {
        for (const track of sound()) stream.addTrack(track)
      } catch {}
      const rec = new Recorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: bits })
      const chunks = []
      rec.ondataavailable = (event) => event.data?.size && chunks.push(event.data)
      rec.start(1000) // a piece a second, so a long recording is not one lump in memory at the end
      live = { rec, chunks, stream, began: clock(), type }
      recorder.recording = true
      recorder.note = 'recording'
      return true
    } catch (err) {
      recorder.note = `could not start recording: ${err.message}`
      return false
    }
  }

  /** Stop, and get the video: { blob, name, type, seconds }. Null if nothing was being recorded. */
  recorder.stop = () => {
    if (!live) return Promise.resolve(null)
    const { rec, chunks, stream, type } = live
    const seconds = recorder.seconds()
    live = null
    recorder.recording = false
    return new Promise((done) => {
      rec.onstop = () => {
        for (const track of stream.getVideoTracks?.() || []) track.stop()
        const kind = (rec.mimeType || type || 'video/webm').split(';')[0]
        const d = today()
        const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`
        const blob = new Blob(chunks, { type: kind })
        recorder.note = `recorded ${clockText(seconds)}, ${(blob.size / 1e6).toFixed(1)} MB`
        done({ blob, type: kind, seconds, name: `${name}-${stamp}.${kind.includes('mp4') ? 'mp4' : 'webm'}` })
      }
      rec.stop()
    })
  }
  return recorder
}
