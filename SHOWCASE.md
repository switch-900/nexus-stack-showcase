# Nexus Stack Showcase

A copy of the Nexus Stack whose game is an example of what the stack can do. Nothing about the stack is changed: `src/stack/`, `tools/`, the build, the test page and the inscribe page are the stack's own. The game is three files, as in any stack project: `src/config.js`, `src/main.js` and `index.html`, plus `src/sim/` for the simulated crowd.

`npm run build` gives one page, `dist/index.html`, about 11 KB after brotli. Everything else loads from chain through the stack's loaders.

## What the page shows

| Part of the stack | In the showcase | Loaded from chain |
|---|---|---|
| three.js, the engine, input | A Bitmap district you walk around | `three` |
| Bitmap SDK | The district's layout; whether your wallet owns it | `bitmap-sdk` |
| Lumamesh | A real room: anyone else with the page open walks beside you, in orange | `lumamesh` |
| Wallet, 0NS | **Connect wallet**, then your address, your `.0ns` names, and gold if you own the district | `nexus-wallet`, `0ns` |
| Rapier | **Physics**: balls dropped on the district | Rapier, through `loadRapier()` |
| WebGPU renderer | **Renderer** | `three/webgpu` |
| glTF loader, ord reads | **Assets**: 3D models from BRC-420 deploys, stood on the parcels nearest the middle | `gltf-draco`, and each model from `/content/<source id>` |
| Multiplayer at size | **Crowd**: simulated players, in white | nothing: see below |

**Scale.** A 1x1 parcel is 100 m by 100 m (`parcelMetres` in `src/config.js`), and the players are person-sized, so a district is kilometres across. **Speed** in the menu goes from a walk (8 m/s) to 200 m/s for crossing it.

**Collisions.** Walk into another player, a crowd member or a physics ball and both of you squash and hop, with a ring spreading from the spot; the HUD counts them. Balls are real Rapier collisions against the player's body. Players and the crowd are a distance check, so you still pass through them, and the BRC-420 models have no collision yet.

The **Menu** drop-down changes a setting where you stand, without reloading the page, and keeps it in the address so any state can be shared as a link:

`?bitmap=840000` `?nick=alice` `?crowd=1000` `?balls=500` `?boxes=20000` `?assets=50` `?speed=40` `?gpu=webgpu`

## The BRC-420 models

A BRC-420 deploy names a source inscription, which is the asset itself; a mint is only a token pointing at it. The showcase draws the source, from `/content/<source id>`, and never a deploy or a mint.

`src/brc420.js` lists 48 sources taken from the BitmapIndexer's `brc420/deploys.json`, chosen by name. A name does not say what a source is, and many are web pages or images, so the page reads each source's content type from chain and keeps only glTF / GLB files of 4 MB or less. The HUD says how many it found, how many megabytes it read, and how many listed sources were not models. Each model is scaled to stand inside its parcel.

## What is simulated

Only the crowd. A thousand people cannot be asked to open a page, so `src/sim/mesh.js` stands in for Lumamesh in a second room: every bot holds about six links and messages are passed on, as in a large real room. It goes through the same `joinRoom()` a game uses, so it loads the stack's multiplayer and drawing code for real. Nothing is sent over a network, and it says nothing about Lumamesh's own overlay, the relay or WebRTC.

The wallet, names, ownership, physics and the real room are not simulated: they use the inscribed SDKs.

## Tests and numbers

| Command | What it does |
|---|---|
| `npm test` | The stack's tests, plus `test/sim-room.test.mjs` (1,000 `joinRoom()` players on the simulated mesh) and `test/stack-doubles.test.mjs` (the wallet, names, market and Bitmap wrappers against stand-in SDKs in `test/doubles/`, including 1,000 parcel claims checked at once). |
| `npm run bench` | What a room of 50 to 2,000 costs one player: links, hops, packets, bandwidth, CPU. |

Two findings from them:

- At 1,000 players all moving, each player takes in about 12,000 packets a second and passes on about 3 MB a second. The mesh shape copes; the bandwidth does not. A room that size needs players to hear only those near them.
- Checking 1,000 ownership claims at once is 1,000 ord reads. A public ord server allows about 100 a minute and refuses the rest. The stack throws on a refusal, so it is never read as "does not own".
