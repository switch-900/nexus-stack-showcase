# Nexus Stack Showcase

A copy of the Nexus Stack whose game is an example of what the stack can do. Nothing about the stack is changed: `src/stack/`, `tools/`, the build, the test page and the inscribe page are the stack's own. The game is three files, as in any stack project: `src/config.js`, `src/main.js` and `index.html`, plus `src/sim/` for the simulated crowd.

`npm run build` gives one page, `dist/index.html`, about 11 KB after brotli. Everything else loads from chain through the stack's loaders.

## What the page shows

A Bitmap district at real scale (a 1x1 parcel is 100 m by 100 m, `parcelMetres` in `src/config.js`), lived in by autonomous avatars. They walk, find places, go up to each other, talk, make friends and remember, with nobody directing them. You walk among them, they talk to you, and you can type to them.

| Part of the stack | In the showcase | Loaded from chain |
|---|---|---|
| three.js, the engine, input | The district; every avatar a copy of one model | `three` |
| Bitmap SDK | The district's layout; whether your wallet owns it | `bitmap-sdk` |
| Lumamesh | Every avatar joins the room itself, with its own identity. Positions and conversations travel over it. Real people at the same link stand in the same room | `lumamesh` |
| Rapier | The solid world: avatars and models block you and each other, balls bounce off everything | Rapier, through `loadRapier()` |
| glTF loader | The Alex avatar model; BRC-420 models stood on parcels | `gltf-draco`, `/content/<id>` |
| lil-gui | The controls, in the panel under **Menu** | `lil-gui` |
| Wallet, 0NS | **Connect wallet**, then your address and `.0ns` names | `nexus-wallet`, `0ns` |
| WebGPU renderer | **Renderer** | `three/webgpu` |

Every setting changes in place, without reloading the page, and is kept in the address so any state can be shared as a link:

`?bitmap=840000` `?nick=alice` `?avatars=8` `?mind=1` `?social=0.6` `?talk=0.5` `?net=simulated` `?lab=<code>` `?crowd=1000` `?balls=500` `?boxes=20000` `?assets=50` `?speed=40` `?gpu=webgpu`

## The avatars

**Minds** (`src/agents/brain.js`). Each avatar has its own traits (sociable, curious, calm), three interests, and a memory of up to 12 people and 16 places. A few times a second it weighs what it could do (wander, visit somewhere new, go up to someone, walk with a friend, rest) by what it is like, and picks. It writes its own lines from its interests, who it is talking to and where it has been. Talking about a shared interest raises its liking of someone; enough of that makes a friend it will walk with. A third avatar joining makes a group, up to four.

**Three limits** stop a society running away with itself: a conversation ends after a few turns, and a numbered turn past 12 is ignored whoever sent it; the same two wait 45 seconds before talking again; and an avatar may speak only once every few seconds. An avatar never repeats its last lines or echoes what it was just told.

**Network** (`src/agents/society.js`). Each avatar calls the stack's `joinRoom()` for itself. What it knows of the others is what its own connection tells it: where they are from their state packets, what they say from their chat messages. Nothing is passed between avatars inside the page. When you type, your line goes out from your own connection and the nearest avatar within 15 m answers.

- **Lumamesh**: real connections, at most 16 avatars a page, because each holds its own links.
- **Simulated mesh**: the same code over `src/sim/mesh.js`, up to 60 avatars, nothing sent. The page uses this, and says so in capitals, when Lumamesh cannot be loaded.

The society has a room of its own, named with a code kept in the address (`?lab=`), so one visitor's experiment never lands in another's room or in the showcase's public room. Share the address to bring someone into yours.

**Looks** (`src/agents/avatars.js`, `src/agents/registry.js`). A BRC-420 avatar's source inscription is a small `<metaverse>` document that names a GLB model and a texture for each of its materials. The page looks up all 77 candidates in the registry as it runs, one read each, and every one that is such a document becomes an avatar type. Each type found goes straight onto an avatar that was sharing its looks, so the district shows as many different avatars as it has people. A document is read as text: its model and texture ids are picked out, and its own script is never loaded or run. Many types share the Alex model and differ only in textures, so each model is loaded once and textures only for types being worn. **Spawn all avatar types** sets the population to one of each type found. An avatar is a grey capsule only until its model arrives; if a model or texture will not load, the HUD gives the loader's own reason.

**Language model.** At the **language model** mind, an avatar asks `globalThis.NEXUS_LLM({ me, interests, partner, history, topic })` for its line and uses its own words if that is missing or fails. An inscription cannot reach an outside server, so this works only where the page is hosted somewhere that can, or with a model that runs in the page. None is included.

**Controls.** Start, pause, stop; number of avatars; mind (wander only, own mind, language model); social activity; conversation; network; spawn all avatar types. Tap an avatar to read its traits, what it is doing, its thoughts and its conversations. The HUD shows drawing (frames, draw calls) and network (state packets, lines, bytes, refused messages, thinking time) on separate lines.

**Moving and looking** (`src/touch.js`). A joystick, bottom left, walks you; a drag anywhere else swings the camera round you, left-right and up-down; two fingers or the mouse wheel zoom. Every way a touch can end lets go of it, so the camera and the stick cannot be left stuck.

**Collisions.** Avatars and models are solid, through Rapier's character controller. Walking into someone makes both squash and hop, with a ring at the spot. The bots under **Stress and world** are not solid.

## Security

- **Avatars cannot spend.** `src/agents/` imports no wallet, market or signing code, and nothing an avatar hears can reach any.
- **Messages are data.** A chat message is acted on only if it has exactly the agreed shape (`validChat`); anything else is counted as refused and dropped. Text reaches the page through `textContent` and canvas text only, never as markup.
- **Chain content is data.** Candidate avatars are scanned as text. Models are parsed by the glTF loader. No inscription's script is run.
- **Flooding.** The three limits above bound what a society sends. Your own typing is limited to a line every 1.5 seconds.
- **Not confidential.** As the stack uses it, Lumamesh gives rooms, not private lines between two members of one. A "private" conversation here is addressed to its members and ignored by everyone else, but it travels as a room broadcast.

## The BRC-420 models

A BRC-420 deploy names a source inscription, which is the asset itself; a mint is only a token pointing at it. The showcase draws the source, from `/content/<source id>`, and never a deploy or a mint.

`src/brc420.js` lists 48 sources taken from the BitmapIndexer's `brc420/deploys.json`, chosen by name. A name does not say what a source is, and many are web pages or images, so the page reads each source's content type from chain and keeps only glTF / GLB files of 4 MB or less. The HUD says how many it found, how many megabytes it read, and how many listed sources were not models. Each model is scaled to stand inside its parcel.

## What is simulated

The **bots** under Stress and world (up to 2,000, for raw load), and the society's network when Lumamesh cannot be loaded. The avatars' minds, the wallet, names, ownership, physics and models are never simulated.

## Tests and numbers

| Command | What it does |
|---|---|
| `npm test` | The stack's tests, plus `test/agents.test.mjs` (minds, conversations that end, bounded memory, a society over a network), `test/sim-room.test.mjs` (1,000 `joinRoom()` players on the simulated mesh) and `test/stack-doubles.test.mjs` (the wallet, names, market and Bitmap wrappers against stand-in SDKs in `test/doubles/`, including 1,000 parcel claims checked at once). |
| `npm run bench` | What a room of 50 to 2,000 costs one player: links, hops, packets, bandwidth, CPU. |

Two findings from them:

- At 1,000 players all moving, each player takes in about 12,000 packets a second and passes on about 3 MB a second. The mesh shape copes; the bandwidth does not. A room that size needs players to hear only those near them.
- Checking 1,000 ownership claims at once is 1,000 ord reads. A public ord server allows about 100 a minute and refuses the rest. The stack throws on a refusal, so it is never read as "does not own".
