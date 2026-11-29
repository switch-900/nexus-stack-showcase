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
| Rapier | The solid world: models you walk into and climb, avatars that block each other, balls that bounce off everyone and knock them back | Rapier, through `loadRapier()` |
| glTF loader | The Alex avatar model; the 3D models among the parcel items | `gltf-draco`, `/content/<id>` |
| lil-gui | The controls, in the panel under **Menu** | `lil-gui` |
| GSAP, Tone.js, tooloud | **The show**: camera moves, music, wind | `gsap`, `tone`, `tooloud` |
| Wallet, 0NS | **Connect wallet**, then your address and `.0ns` names | `nexus-wallet`, `0ns` |
| WebGPU renderer | **Renderer** | `three/webgpu` |

Every setting changes in place, without reloading the page, and is kept in the address so any state can be shared as a link:

`?bitmap=840000` `?nick=alice` `?avatars=8` `?mind=1` `?social=0.6` `?talk=0.5` `?net=simulated` `?lab=<code>` `?crowd=1000` `?balls=500` `?boxes=20000` `?assets=auto` `?speed=40` `?weather=storm` `?hour=18` `?show=1` `?gpu=webgpu`

The page says what it is built with: **Built with Nexus Stack** and the repository's address are at the top of the screen all the time, and **Build your own** in the menu has the link with a button to copy it. The address is `repo` in `src/config.js`. Inside a marketplace's preview frame a link cannot open, which is why the address is also there to read.

## Recording (this branch only)

This is the `record` branch: the showcase with a recorder, for making videos of it. The page that is inscribed is `main`, which has none of this. The branch is published beside the test page, at `/record/`.

**● Rec**, under Explore, starts a recording; the button turns red and counts; press it again to stop. **Save video** then appears: on a phone it opens the share sheet, to save to the camera roll or post; elsewhere it downloads the file.

| | |
|---|---|
| Picture | The game's canvas alone, at the size it is on screen, 30 frames a second. Buttons, the menu and the show's caption are not part of the canvas, so they are not in the video |
| Sound | The music, the parcel you are standing on, and the show's rain and thunder, mixed into one track |
| File | MP4 where the browser can make one (Safari, recent Chrome), WebM otherwise; `nexus-stack-showcase-<bitmap>-<date>-<time>` |

The browser does the encoding (`MediaRecorder`), in `src/record.js`. A long recording is held in memory until it is saved: a minute is about 60 MB at most. To bring the branch up to date with the showcase: `git checkout record && git merge main`.
## Search

**Search**, under the Menu button, takes a bitmap number, a 0NS name or an inscription id (`src/search.js`). `?find=` in the address does the same when the page opens.

| You type | What happens |
|---|---|
| `840000` or `840000.bitmap` | You go to that district: the page starts again there, with your other settings kept |
| An inscription id | It is read from chain. A 3D model, an image, a video or sound is stood on the parcel you are on, in place of what was there, and you are stepped back to the parcel's edge to look at it. A bitmap inscription takes you to its district |
| `alice.0ns` | The name is looked up, and what it points at is treated as an inscription id. You are told who holds it |

Nothing found is ever run. An inscription that is a page or a script is named, with its type and a link that opens it on its own; it is not loaded into this page. "Not registered" and "0NS could not be reached" are told apart, because the registry is read through a relay.

Going to another district starts the page again. An inscription is simply opened with another address. The test page has no address of its own (it is handed to ordinals.com in `window.name`), so it hands itself over again the same way first.

## The show

The show plays by itself when the page opens: eight acts, about two minutes, then round again. It is silent until the first press anywhere, because a browser only allows sound after one. While it plays the screen is the show's: the joystick is hidden, and on the test page so is the Ready to inscribe button with its fee notice; both come back when the show stops. The menu lists the acts, with the one playing marked and a bar for how far through it is; tap an act to jump to it, or **Stop the show** to walk about yourself. Stopping it, or `?show=0` in the address, keeps it off.

| Act | What happens |
|---|---|
| The block | The district's own parcels as moving art: a turning spiral, a globe, a rolling sea, then each parcel drawn back to its place (`src/art.js`) |
| A day | The sun crosses the sky, night falls, the stars come out |
| Storm | Cloud, 7,000 raindrops on the wind, lightning, and thunder that arrives later the further off it struck |
| Snow | The wind drops and it snows |
| The society | The camera goes to whichever avatar spoke last and stays with them |
| The crowd | 2,000 more avatars |
| Physics | A thousand balls rain on the avatars and the crowd, bounce off them, are kicked away and knock people back |
| The parcels | A flight from one parcel item to the next: models, images, videos, sound |

The show (`src/show.js`) does nothing a person could not do from the menu: each act calls the same settings. Stopping it puts the weather, the parcels, the bots and the balls back as they were.

**Explore**, the one button at the top left, leaves the show and puts you on the district as your avatar, with the joystick; the same button, now **▶ Show**, goes back. You walk at 40 m/s unless **Your speed** in the menu says otherwise (`speed` in `src/config.js`). It brings in three more libraries from chain, each on its own and each allowed to fail:

| Library | Used for | Without it |
|---|---|---|
| GSAP | Every camera move and weather change is a tween | The moves are eased by a few lines in the show |
| Tone.js | Music written as it plays, in a scale and tempo for each act; rain as filtered noise; thunder | Silence |
| tooloud | Perlin noise for the wind's gusts and direction | A sine wave |

The sky and weather (`src/weather.js`) are there all the time: **Weather** and **Hour of the day** are in the menu under Stress and world.

## Music

The soundtrack is an inscription: `music` in `src/config.js`, or `?music=<inscription id>` in the address. The chain says what it is. A sound file is played by the browser, looping; a MIDI file is played by the stack's WebAudio-TinySynth; anything else cannot be played, and the Figures in the menu say why. It starts at your first tap, because a browser only allows sound after one, and **Sound** in the menu (`?sound=off`) turns all sound off. Stand on a parcel whose item is sound or a video and the music waits while the parcel plays; step off and the music carries on from where it stopped. While it plays, the show leaves the tune to it and adds only rain and thunder.

## The avatars

**Minds** (`src/agents/brain.js`). Each avatar has its own traits (sociable, curious, calm), three interests, and a memory of up to 12 people and 16 places. A few times a second it weighs what it could do (wander, visit somewhere new, go up to someone, walk with a friend, rest) by what it is like, and picks. It writes its own lines from its interests, who it is talking to and where it has been. Talking about a shared interest raises its liking of someone; enough of that makes a friend it will walk with. A third avatar joining makes a group, up to four.

**Three limits** stop a society running away with itself: a conversation ends after a few turns, and a numbered turn past 12 is ignored whoever sent it; the same two wait 45 seconds before talking again; and an avatar may speak only once every few seconds. An avatar never repeats its last lines or echoes what it was just told.

**Network** (`src/agents/society.js`). Each avatar calls the stack's `joinRoom()` for itself. What it knows of the others is what its own connection tells it: where they are from their state packets, what they say from their chat messages. Nothing is passed between avatars inside the page. When you type, your line goes out from your own connection and the nearest avatar within 15 m answers.

- **Lumamesh**: real connections, one set for each avatar. The page sets no limit: the browser decides how many it can keep, and if an avatar cannot join the page says how many did.
- **Simulated mesh**: the same code over `src/sim/mesh.js`, nothing sent.

The **Avatars** slider goes to 500. Every avatar hears every other, so the work grows with the square of the number. The page uses this, and says so in capitals, when Lumamesh cannot be loaded.

The society has a room of its own, named with a code kept in the address (`?lab=`), so one visitor's experiment never lands in another's room or in the showcase's public room. Share the address to bring someone into yours.

**Looks** (`src/agents/avatars.js`, `src/agents/registry.js`). A BRC-420 avatar's source inscription is a small `<metaverse>` document that names a GLB model and a texture for each of its materials. The page looks up all 77 candidates in the registry as it runs, one read each, and every one that is such a document becomes an avatar type. Each type found goes straight onto an avatar that was sharing its looks, so the district shows as many different avatars as it has people. A document is read as text: its model and texture ids are picked out, and its own script is never loaded or run. Many types share the Alex model and differ only in textures, so each model is loaded once and textures only for types being worn. **Spawn all avatar types** sets the population to one of each type found, however many that is. An avatar is a grey capsule only until its model arrives; if a model or texture will not load, the HUD gives the loader's own reason.

**Movement** (`src/agents/motion.js`). A model is moved in whichever way it allows. If it has animation clips, an idle, a walk and a run are picked out by name: standing plays the idle (or, with none, the model's own rest pose), and walking plays the walk at the speed the avatar is actually going, so feet do not slide. If it has no clips, its arms and legs are found by name and swung from where they join the body, opposite arm with opposite leg. If it has neither, it cannot be animated. The Figures in the menu say which of these the Alex model is, with its clip or part names.

**Language model.** At the **language model** mind, an avatar asks `globalThis.NEXUS_LLM({ me, interests, partner, history, topic })` for its line and uses its own words if that is missing or fails. An inscription cannot reach an outside server, so this works only where the page is hosted somewhere that can, or with a model that runs in the page. None is included.

**The screen is kept clear.** Only the joystick and the Menu button are on it. The menu holds the controls, the figures, what is being said, the box to speak in, and the mind of an avatar you tap.

**Controls.** Start, pause, stop; number of avatars; mind (wander only, own mind, language model); social activity; conversation; network; spawn all avatar types. Tap an avatar to read its traits, what it is doing, its thoughts and its conversations. The HUD shows drawing (frames, draw calls) and network (state packets, lines, bytes, refused messages, thinking time) on separate lines.

**Moving and looking** (`src/touch.js`). A joystick, bottom left, walks you; a drag anywhere else swings the camera round you, left-right and up-down; two fingers or the mouse wheel zoom. Every way a touch can end lets go of it, so the camera and the stick cannot be left stuck.

**Collisions** (`src/solid.js`). Avatars are solid, through Rapier's character controller. Walking into someone makes both squash and hop, with a ring at the spot.

**Walking into models.** A 3D model near you is solid in its own shape, triangle for triangle, not as a box. Its walls stop you; its floors and stairs carry you: a step up to 0.9 m is climbed, and walking off an edge is a drop. So a building can be walked into and its stairs climbed. Only models within 260 m of you or of the middle of the district are made solid, and one with more than 400,000 points is a box instead. Screens are boxes.

**Balls** (**Physics balls** in the menu, or the show's Physics act) fall on the heads of you, the avatars and the bots near the camera. A ball that hits someone is kicked up and away, and whoever it hit hops and is knocked back a step. The 200 bots nearest the camera are lent bodies for this, so balls bounce off the crowd as well. A ball that comes to rest is dropped on someone again.

## Security

- **Avatars cannot spend.** `src/agents/` imports no wallet, market or signing code, and nothing an avatar hears can reach any.
- **Messages are data.** A chat message is acted on only if it has exactly the agreed shape (`validChat`); anything else is counted as refused and dropped. Text reaches the page through `textContent` and canvas text only, never as markup.
- **Chain content is data.** Candidate avatars are scanned as text. Models are parsed by the glTF loader. No inscription's script is run.
- **Flooding.** The three limits above bound what a society sends. Your own typing is limited to a line every 1.5 seconds.
- **Not confidential.** As the stack uses it, Lumamesh gives rooms, not private lines between two members of one. A "private" conversation here is addressed to its members and ignored by everyone else, but it travels as a room broadcast.

## An item on every parcel

A BRC-420 deploy names a source inscription, which is the asset itself; a mint is only a token pointing at it. The showcase works with sources and never draws a deploy or a mint.

`src/items.js` lists 634 sources whose type is known: 272 3D models, 335 images, 22 videos and 5 sound files. Every parcel has one. The parcel you start on has the first, the next parcel out has the second, and so on, going round the list again when it ends; the kinds are spread evenly, so sound comes up about every 25 parcels (`src/parcels.js`). The music itself is left out of the round.

| Item | On its parcel |
|---|---|
| 3D model | Stands on the parcel, scaled to a third of it. You can walk into it and on it |
| Image | A screen showing it, the same on both sides |
| Video | A screen with its name. Stand on the parcel and it plays, with its sound |
| Sound | A smaller sign with its name. Stand on the parcel and it plays |

Only the items nearest you are loaded, three at a time, and the ones you leave behind are let go. **Parcel items** in the menu sets how many parcels: **auto** (`?assets=auto`, the default) loads as many as the device draws smoothly, adding more while it holds 45 frames a second and dropping a fifth when it falls under 28; a number fixes it; **all** is every parcel in the district. An item is read from chain once however many parcels have it: the rest are copies that share its shapes and pictures. Images are held at 512 pixels across at most, so hundreds fit on a phone. During the show they load round whatever the show is looking at. The Figures say what is on the parcel you are standing on.

One `<video>` element plays every parcel in turn. A phone that allows a page sound after a tap allows it to the element that was tapped for, so one element is surer than one per parcel; if a browser still refuses, the Figures say the parcel starts at your next tap, and it does.

`src/brc420.js` keeps the other 828 sources from the BitmapIndexer's `brc420/deploys.json`, whose type is not known. They are read from chain in the background, a few at a time, for the avatars among them: a `<metaverse>` document that says it is an avatar becomes an avatar type. Nothing else from that list is drawn.

The two lists are what make the build about 93 KB after brotli rather than 30 KB: each id is 32 bytes that cannot be compressed.

## Thousands of Alexes

**Bots** in the menu adds up to 5,000 simulated players. Every one is drawn as the Alex model, in up to eight of the skins found so far. They are instanced: every part of the model is drawn once for all of them, with no skeleton each, which is what lets there be thousands. They still walk: one copy of the model is stood at eight moments of its stride, each is kept as plain geometry, and every bot is drawn at the moment its own stride has reached, worked out from how far it has walked. They wander and send their positions over the simulated mesh. They do not think or talk: the avatars with minds are the society above.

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
