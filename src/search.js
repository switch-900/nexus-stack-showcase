// Search: a bitmap number, a 0NS name, or an inscription id.
//
//   840000  or  840000.bitmap     go to that district
//   alice.0ns                     look the name up, and bring what it points at
//   <64 hex>i0                    read the inscription: a model, image, video or sound is
//                                 stood on the parcel you are on; a bitmap inscription
//                                 takes you to its district
//
// Nothing found is ever run. An inscription that is a page or a script is named and
// offered as a link to open, never loaded into this page.
//
//   const search = createSearch({ bitmap, info, read, resolve, travel, place })
//   const { ok, message, open } = await search.find('alice.0ns')

const ID = /^[0-9a-f]{64}i\d+$/
const KINDS = [
  [/^model\/gltf/, 'model'],
  [/^image\//, 'image'],
  [/^video\//, 'video'],
  [/^audio\//, 'audio'],
]

/** What a typed query is: { kind: 'bitmap', number } | { kind: 'inscription', id } | { kind: 'name', name } | { kind: 'nothing' }. */
export function readQuery(text) {
  const q = String(text ?? '').trim().toLowerCase()
  if (!q) return { kind: 'nothing' }
  if (ID.test(q)) return { kind: 'inscription', id: q }
  const block = /^(\d{1,7})(\.bitmap)?$/.exec(q)
  if (block) return { kind: 'bitmap', number: Number(block[1]) }
  const name = q.replace(/\.0ns$/, '')
  if (/^[a-z0-9][a-z0-9._-]{0,62}$/.test(name)) return { kind: 'name', name }
  return { kind: 'nothing' }
}

/** What stands on a parcel for a content type, or null if nothing of that type can. */
export const kindOf = (contentType) => KINDS.find(([type]) => type.test(String(contentType || '').toLowerCase()))?.[1] ?? null

/** The district a bitmap inscription's text names ("840000.bitmap"), or null. */
export function bitmapOf(text) {
  const found = /^\s*(\d{1,7})\.bitmap\s*$/.exec(String(text ?? ''))
  return found ? Number(found[1]) : null
}

const short = (id) => id.slice(0, 8) + '…' + id.slice(-4)

/**
 *   bitmap    the district you are in
 *   info      (id) => { content_type, content_length }      from chain
 *   read      (id) => text of a small inscription
 *   resolve   (name) => { ownerAddress, targetId } | null   0NS
 *   travel    (number) => go to another district (the page starts again there)
 *   place     ({ id, name, bytes, kind }) => where it was put, in words
 */
export function createSearch({ bitmap, info, read, resolve, travel, place }) {
  async function inscription(id, called) {
    let meta
    try {
      meta = await info(id)
    } catch {
      return { ok: false, message: `${called} could not be read from chain` }
    }
    const type = String(meta?.content_type || 'an unknown type').split(';')[0]
    const kind = kindOf(type)
    if (kind) {
      const where = await place({ id, name: called, bytes: Number(meta.content_length) || 0, kind })
      return { ok: true, message: `${called} is ${kind === 'image' ? 'an image' : kind === 'audio' ? 'sound' : 'a ' + kind} (${type}): ${where}` }
    }
    // a bitmap inscription is a line of text naming its block
    if (/^text\/plain/.test(type) && (Number(meta.content_length) || 0) <= 64) {
      const number = bitmapOf(await Promise.resolve(read(id)).catch(() => ''))
      if (number !== null) return district(number)
    }
    return { ok: false, message: `${called} is ${type}: not something that can stand on a parcel`, open: '/content/' + id }
  }

  function district(number) {
    if (number === bitmap) return { ok: true, message: `you are in ${number}.bitmap already` }
    travel(number)
    return { ok: true, message: `going to ${number}.bitmap…` }
  }

  async function name(called) {
    let record
    try {
      record = await resolve(called)
    } catch {
      // the registry is read through a relay: not reaching it is not the same as no such name
      return { ok: false, message: `0NS could not be reached, so ${called}.0ns is not known either way` }
    }
    if (!record) return { ok: false, message: `${called}.0ns is not registered` }
    const owner = record.ownerAddress ? `, held by ${record.ownerAddress.slice(0, 8)}…${record.ownerAddress.slice(-4)}` : ''
    if (!ID.test(String(record.targetId || ''))) return { ok: true, message: `${called}.0ns is registered${owner}, and points at nothing yet` }
    const found = await inscription(record.targetId, `${called}.0ns`)
    return { ...found, message: found.message + owner }
  }

  return {
    async find(text) {
      const q = readQuery(text)
      if (q.kind === 'bitmap') return district(q.number)
      if (q.kind === 'inscription') return inscription(q.id, `inscription ${short(q.id)}`)
      if (q.kind === 'name') return name(q.name)
      return { ok: false, message: 'type a bitmap number, a 0NS name or an inscription id' }
    },
  }
}
