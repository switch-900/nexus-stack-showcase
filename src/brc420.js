// BRC-420 3D assets for the showcase to put on parcels.
//
// A BRC-420 deploy names a source inscription: the asset itself. A mint is only a
// token that points at it. Everything here works with the source: the list below
// holds source ids, and a model is drawn from /content/<source id>.
//
// The list is 48 deploys from the BitmapIndexer's brc420/deploys.json (2026-11-28),
// chosen by name and most-minted first. A name does not say what the source is, and
// many are web pages or images. So nothing is assumed: findModels() reads each
// source's content type from chain and keeps only the glTF / GLB files.

import { ord } from './stack/ord.js'

/** [deploy name, source inscription id] */
export const BRC420_SOURCES = [
  ['Dragon Ball', 'b4213ce7b2e7d5f53fd6628907eb37812433d3e5c8039f13257c70c45b52b89ei0'],
  ['Mineral', '02727444ff733f85e27c610b0f804198c3e1251db9d90865f2288f5ac0564e9fi0'],
  ['BitRock420', 'd8a00e9793fd551aa7fa3fcf254e72cea30165b0641b23cea67e08896776a071i0'],
  ['3D Goosinals', 'b8f812d363032f4e8acd486a8316544fa28eb156344550ee606cfd33d73a23a9i0'],
  ['CHIPCHIPGAME BOX', 'f1d80fd533deaad6095a65d76d25c53aa3aee14ed026bffdbcd417d0723da896i0'],
  ['Mini Rocket', 'efd37b983188652665101d876cbe89b5c5e9eeb6e53d4f0d4a469a8120b0cd4ei0'],
  ['Box O’ Chaos', '45345930f2b7e71780cb29021c6e612399b7d60e766f6a89d76f8f460898bec5i0'],
  ['Bitmap Coin - Pink Gift Box', 'f17975f324375ba669b455461f87c414daf846f888ba6b6d1ebe55ed22789d8fi0'],
  ['BitBot - BitPet Series (1/5)', '3ea7121b06fdc12738b3360485a7219839bac3b7388e42ee4e81570965ea1548i0'],
  ['Meta Dragon', 'd047f427a4259da48e9f720bcb25dad9a73b3588da4f40467fc5f55c4eed4907i0'],
  ['Meta Box', '69258178d34d87777e22a748adb0ec5a92c3290b3d71a336d8eb2cbe12ce3776i0'],
  ['$BUNNY BOX [BRC-420]', 'f4c39999dfdc564ab5f24790b516081a3f6c12f74ed5597967613008917b473ai0'],
  ['3DBitmap punk', '748e439d2558d567c69d97eba12329e1bd6b6dd2ee1900c738ffbf42c9a9db9fi0'],
  ['WhiteBox', 'cf172f9a23a85ed7f12beadb908acdc270130ffb3bd033c36d18568decf7c647i0'],
  ['Music Token Box', '91bdee6a8aa9af6c846809cba194dbbb01b90691b662715759fd654cea2d135fi0'],
  ['Dragon', '19e7a99999685140848235cf7851a8ddbbed61bf796cb4add8cbcdc6bf3e5999i0'],
  ['Box Pepe', '9c422f35302dc231d317b1aa7dec49fa0c3fe8561f19443a3351ca0e2ee84c05i0'],
  ['Fractal-420 Box', 'c6d1171306ec02b27a0569408f8782517fb8869ac3d33b00518416321ad20a89i0'],
  ['Golden Box', 'fb767251cbfeaccee6584210f073b9e166da5831e7950ded707c7bb505640df6i0'],
  ['WORLD BOX', 'ba7623501ad0dc2baf25c7cc524f5d60538da2212cfa262f5907e2762951112ei0'],
  ['Power Sword', 'b4de4f0db1e6bab3e3b5714566e90dc91091fe8630f607d79c7062a28776ef6di0'],
  ['Brc-420 Race Car', '31ecf50db2c7dae847122ad9376a050a80133c4bf8e3371955060ffe7684e8bfi0'],
  ['Delorean', 'cfd3e4fb3278418c733921e17a603e6b68a9d4f41c5380eecf3ef07559c973eei0'],
  ['RGB Bot', '251d507a1f1af1f23e47ce94f04471f89f3823d46b22f61c1970d463d0e79a90i0'],
  ['MO-DRAGON', 'd5117c75b8feb448861081abc168fc8d0170e3a776dbfeb76f2cfbda327dac40i0'],
  ['PokeDragon', '85f9cdf145852a89e1513331ef293ccd1507fca0fa5ccfc449462ae0c52da3afi0'],
  ['Pink Box', 'd014faca8d10443abb29135d2e806f458adbc9d9862bb681a70ba2b4a0621580i0'],
  ['3DBitmap punk TX', '1c50c66206f0a63e84c8fcea98eaa6de8545cf52c12a453a263da8dc79a3f233i0'],
  ['ORDI BOX', 'f58cfea10d2a94ba763931c1673ed2964daf91f3c76e08ebe2be7047057426b9i0'],
  ['Bluebox for test (No.value)', 'b685546287a29c5755bfc27815ddaaa233d1d03c49a4296a7cb8f50f4bb40219i0'],
  ['Bitmap Bot', 'dbf2eefc4e7fea86a0bcc5e5fde32a1cf41587c7788139fb67b23248838f4632i0'],
  ['BRC-420 Bot', '5d7de5ba7573cfbd2e537998c855ec984eefbbf81a550df217204cb1f5898dd9i0'],
  ['BitSaucer', 'f6d0118e790bb0d53e8f48eb54ff4d9991cd2065ae4497abf1f5cdec3c3d6870i0'],
  ['Bitmap Rocks', '409defb6f07a8016f3871d21ee2aae4e276b499a00eff9cf075e9b22fbd29a17i0'],
  ['Ordinal Shipyard: Natship Marauder [SUB ', '79271eb0b9a358d61055ae0174ed307c6cfe024ae5c1eaab8c4a685865975dbfi0'],
  ['Merlin Box', '05a0248dd57c86aa7e75938d78de16ca39a3a11afe00074f785a2a8e0cbedd3ei0'],
  ['VTTK UltraForce Stealth by @3dOrdinalClu', 'dbbdfa936ebbdd8bdd2b42b18722dfa25d7d16908940632ad476c8e858516542i0'],
  ['BITMAP PARCEL BOT', 'a720e096695b0288cd026a370777a2b4dd1d72ac7d2b4ad1a8fbff1fbec84ec9i0'],
  ['SeeU Box', '33947ec9ce8b062c62bbada47c0a45c8b00a98c533d2d541a58d45c6bd66858ai0'],
  ['BLACK ROCK', 'e91740823d6b46fd7a135c89d09d347b4216de64a1f19c873b6d3460877f0dc3i0'],
  ['The REAL Rune EDITOR by 3Dordinalclub th', '07a8ead66020d3118f40128990e59dfd528514185a5d4e5e7fa7783b1c9b1e6ai0'],
  ['magic dragon', '78ef8c2423e65845118e4aa253172c28bc41452f17f9692bf214c66afab1842di0'],
  ['BRC-420 BitSword', '593fb11363d49f4cf404d7dbbcaad623dbbc2e37539dedd328448f7feeaa8ff0i0'],
  ['Bitcoin Rocks', 'f19bd22a1781086e555568ff1e77b84196589b473c57376107baee677eddb9c6i0'],
  ['ECLIPSE ALPHA by @3dOrdinalClub. A new w', 'fd5978542b711ba43291cdc2848ddb0718d45dcb78b7d655251ca1631d71e6e2i0'],
  ['Bitcoin Puppet Box', '48098a534143952617213056caa6a0c64b4754149142dcbc6250ff6445f107f7i0'],
  ['NodeMonkes ◉ Box', '3916f9b34dbde2681de426e3bc7b8469e677bfe7aebaadb4634429decb8c41b8i0'],
  ['ECLIPSE OMEGA by @3dOrdinalClub. A new w', 'cf7b3a7b98ddad94c30376e7cb17bd80857b8798f0e20831d577feeae8cdc9b1i0'],
]

/**
 * Read each source from chain and keep the ones that are glTF / GLB models no larger
 * than `maxBytes`. A source that cannot be read is counted, never guessed at.
 *
 *   const { models, skipped } = await findModels(BRC420_SOURCES)
 *   models   [{ name, id, bytes }]
 *   skipped  { notModel, tooBig, unread }
 */
export async function findModels(sources, { read = ord.inscription, maxBytes = 4_000_000, atOnce = 4 } = {}) {
  const found = new Array(sources.length).fill(null)
  const skipped = { notModel: 0, tooBig: 0, unread: 0 }
  let next = 0
  const worker = async () => {
    while (next < sources.length) {
      const i = next++
      const [name, id] = sources[i]
      let info
      try {
        info = await read(id)
      } catch {
        skipped.unread++
        continue
      }
      if (!/^model\/gltf/.test(info.content_type || '')) skipped.notModel++
      else if (info.content_length > maxBytes) skipped.tooBig++
      else found[i] = { name, id, bytes: info.content_length }
    }
  }
  await Promise.all(Array.from({ length: Math.min(atOnce, sources.length) }, worker))
  return { models: found.filter(Boolean), skipped }
}

/**
 * How to stand a model on a parcel: the scale that fits its footprint inside `span`
 * and its height under `maxHeight`, and the offset that puts the centre of its base
 * at the origin. `min` and `max` are the corners of the model's bounding box.
 */
export function fitToParcel(min, max, span, maxHeight) {
  const width = Math.max(max.x - min.x, max.z - min.z, 1e-6)
  const tall = Math.max(max.y - min.y, 1e-6)
  const scale = Math.min(span / width, maxHeight / tall)
  return { scale, x: (-(min.x + max.x) / 2) * scale, y: -min.y * scale, z: (-(min.z + max.z) / 2) * scale }
}
