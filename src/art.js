// Moving art made out of the district's own parcels.
//
// Every parcel is one instance of one mesh, so the district can be taken apart and put
// back by writing sixteen numbers a parcel. The parcels fly as a turning spiral, close
// into a globe, open into a rolling sea, and are then drawn back, each to its own place,
// until the district is exactly as the block laid it out.
//
//   const art = createParcelArt({ matrices, colours })   // the mesh's own arrays, written in place
//   art.draw(seconds)        // every frame
//   art.restore()            // at once, exactly as it was
//   art.seconds              // how long the whole piece lasts
//
// Nothing here knows about three.js: an instance matrix is sixteen numbers, column by
// column, and an instance colour is three.

const GOLDEN = Math.PI * (3 - Math.sqrt(5))
const smooth = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

/** Hue 0..1 to a colour, written into out[o..o+2]. */
function hue(h, light, out, o) {
  const f = (n) => {
    const k = (n + h * 12) % 12
    return light - 0.5 * Math.min(light, 1 - light) * 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  out[o] = f(0)
  out[o + 1] = f(8)
  out[o + 2] = f(4)
}

export const ART = { spiral: 5, globe: 5, sea: 5, home: 5, still: 1 } // seconds each part lasts

export function createParcelArt({ matrices, colours = null }) {
  const n = matrices.length / 16
  const base = matrices.slice()
  const paint = colours?.slice()
  // how big the district is, from where its parcels are
  let span = 1
  for (let i = 0; i < n; i++) span = Math.max(span, Math.abs(base[i * 16 + 12]), Math.abs(base[i * 16 + 14]))
  const seconds = ART.spiral + ART.globe + ART.sea + ART.home + ART.still
  const form = [0, 0, 0, 0] // x, y, z, turn
  const mix = [0, 0, 0, 0]
  const tint = [0, 0, 0]

  // The three shapes. Each says where parcel i is at time t, and how far it is turned.
  function spiral(i, t, out) {
    const k = i / n
    const r = span * 0.95 * Math.sqrt(k)
    const a = i * GOLDEN + t * (0.25 + 0.9 * (1 - k)) // the middle turns faster than the rim
    out[0] = Math.cos(a) * r
    out[1] = span * 0.12 + Math.sin(r / (span * 0.08) - t * 2.2) * span * 0.05
    out[2] = Math.sin(a) * r
    out[3] = -a
  }
  function globe(i, t, out) {
    const y = 1 - (2 * (i + 0.5)) / n
    const ring = Math.sqrt(1 - y * y)
    const a = i * GOLDEN + t * 0.6
    const r = span * 0.42 * (1 + 0.08 * Math.sin(t * 3 + y * 6)) // it breathes
    out[0] = Math.cos(a) * ring * r
    out[1] = span * 0.5 + y * r
    out[2] = Math.sin(a) * ring * r
    out[3] = -a
  }
  function sea(i, t, out) {
    const x = base[i * 16 + 12]
    const z = base[i * 16 + 14]
    const far = Math.hypot(x, z) / span
    out[0] = x
    out[1] = span * 0.07 * (1 + Math.sin(far * 9 - t * 2.4)) + span * 0.03 * Math.sin(x / (span * 0.11) + t * 1.7) * Math.cos(z / (span * 0.13) - t * 1.3)
    out[2] = z
    out[3] = 0
  }
  function home(i, t, out) {
    out[0] = base[i * 16 + 12]
    out[1] = base[i * 16 + 13]
    out[2] = base[i * 16 + 14]
    out[3] = 0
  }
  const parts = [
    [spiral, ART.spiral],
    [globe, ART.globe],
    [sea, ART.sea + ART.home], // the sea rolls on while the parcels leave it for home
    [home, ART.still],
  ]

  function restore() {
    matrices.set(base)
    if (paint) colours.set(paint)
  }

  /** Write every parcel where it is `t` seconds into the piece. True while it is still moving. */
  function draw(t) {
    if (t >= seconds - ART.still) return restore(), false
    // which part this is, and how far into the change to the next one each parcel has got
    let p = 0
    let into = Math.max(0, t)
    while (p < parts.length - 2 && into >= parts[p][1]) into -= parts[p++][1]
    const [from, lasts] = parts[p]
    const to = parts[p + 1][0]
    const going = to === home
    for (let i = 0; i < n; i++) {
      const o = i * 16
      // the change runs across the parcels like a wave: the first to go are done before the last begin
      const late = (i / n) * 0.45
      const k = going ? smooth(((into - ART.sea) / ART.home - late) / 0.5) : smooth((into / lasts - 0.45 - late * 0.5) / 0.3)
      from(i, t, form)
      if (k > 0) {
        to(i, t, mix)
        for (let c = 0; c < 4; c++) form[c] += (mix[c] - form[c]) * k
      }
      const sx = base[o]
      const sy = base[o + 5]
      const sz = base[o + 10]
      const cos = Math.cos(form[3])
      const sin = Math.sin(form[3])
      matrices[o] = sx * cos
      matrices[o + 2] = -sx * sin
      matrices[o + 5] = sy
      matrices[o + 8] = sz * sin
      matrices[o + 10] = sz * cos
      matrices[o + 12] = form[0]
      matrices[o + 13] = form[1]
      matrices[o + 14] = form[2]
      if (paint) {
        // a rainbow that runs along the parcels and round with time, fading to each parcel's own colour as it comes home
        hue((i / n + t * 0.07) % 1, 0.5, tint, 0)
        const own = going ? k : 0
        for (let c = 0; c < 3; c++) colours[i * 3 + c] = tint[c] + (paint[i * 3 + c] - tint[c]) * own
      }
    }
    return true
  }

  return { seconds, draw, restore, span }
}
