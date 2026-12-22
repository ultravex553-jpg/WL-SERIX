# ULTRAVEX Web Launcher

Made By **ULTRAVEX** & **MRSERAJ_YT**

A Minecraft Java Edition launcher + client that runs in the browser. WebGL2 voxel
renderer, real Java Edition protocol packets, a performance-mods panel built for
low-end machines, and full on-screen controls for phones — including buttons you
add yourself.

```
python3 tools/serve.py          # http://localhost:12000
cd relay && npm install && npm start   # ws://127.0.0.1:8081
```

Then open <http://localhost:12000>, pick a version, and press **Connect** (or
**Offline World** to play with no server at all).

---

## The one thing a browser cannot do

Your browser is not allowed to open raw TCP sockets, and Minecraft servers speak
raw TCP on port 25565. That is why EaglerCraft-style clients need `wss://`
servers: the world has to be re-served by something that already speaks TCP.

This launcher takes the other route. `relay/server.js` is a ~120-line pipe that
dials the **real** server and forwards bytes unchanged. It is not a Minecraft
server, not a plugin, and it does not rewrite packets — so any normal server
works (vanilla, Paper, Spigot, Aternos, your own box). You run it once, locally,
next to the launcher.

So: **no `wss://` server, no modded server, no plugin** — one small local
bridge, because the browser sandbox leaves no alternative.

Two limits that come from Mojang, not from this code:

1. **online-mode servers need Mojang session auth.** Hypixel, CubeCraft and
   friends encrypt the connection with a session key the server validates
   against Mojang. A browser cannot do that handshake, so the launcher tells you
   so plainly instead of hanging. Run your own server with `online-mode=false`,
   or use any offline-mode host. (The relay is the place where auth could be
   added later.)
2. **Modern world formats.** 1.8–1.12 send block ids the client can map. 1.16
   rebuilt chunk sections and 1.20.5 replaced block ids with a registry, so
   terrain decoding for those ranges is not in this build.

### Version support (1.8 → 1.21.11)

| Versions | Protocol | What works |
| --- | --- | --- |
| 1.8, 1.8.9, 1.9.4, 1.10.2, 1.11.2, 1.12, 1.12.2 | 47 – 340 | Full play: terrain, sky light, physics, chat, keep-alive, block updates |
| 1.13.2, 1.14.4, 1.15.2 | 404 – 578 | Experimental: login/chat work, block-state ids are not mapped so terrain is wrong |
| 1.16.5 … 1.21.11 | 754 – 775 | Ping / login only (protocol numbers for 1.21.9+ are best effort) |

Every version in the range is selectable in the launcher and labelled with its
support tier, so nothing silently pretends to work.

---

## Performance

The renderer is one WebGL2 program, one draw call per chunk column plus one for
translucent blocks, nearest-neighbour textures, back-face + frustum culling, and
a procedural texture atlas (16×16 tiles, no Mojang assets shipped).

The **Performance Mods** panel is not decoration — each switch changes real work:

| Mod | What it actually does |
| --- | --- |
| FPS Boost | Renders at 85% internal resolution, pulls the fog wall in |
| Chunk Optimizer | Meshes chunks on a 6 ms/frame budget instead of all at once (no hitches) |
| Chunk Culling | Frustum test before every draw |
| Fast Light | Skips per-face light lookups (flat shading, fewer memory reads) |
| Water & Glass Pass | The extra translucent pass; off is a cheap win on weak GPUs |
| Cap at 60 FPS | Skips frames to cut GPU load and heat |
| Low-End Mode | 4 chunk view, 70% resolution |

Presets: **Potato PC / Balanced / Max FPS**. Settings, server list and the phone
layout all persist in `localStorage`.

## Phone buttons

Turn on **On-screen controls** in the launcher (it auto-enables on touch
devices). You get a thumb stick plus JUMP / SNEAK / RUN / FLY / CHAT / MENU.

- **+ Add Button** — give it a label and either a built-in action or a chat
  command (`/spawn`, `/home`, …). It appears in-game immediately.
- **Arrange** — drag every button anywhere on the screen; positions save.
- **Reset** — back to the defaults.

Dragging anywhere that is not a control rotates the camera.

## Controls (desktop)

`WASD` move · `Space` jump · `Shift` sneak · `Ctrl`/`R` sprint · `F` fly ·
`T` chat · `F3` stats · `Esc` menu · click to capture the mouse.

---

## Layout

```
index.html              launcher + game shell
assets/css/style.css    all styling
src/main.js             bootstrap, screen switching, connect/ping/demo
src/launcher.js         launcher UI (versions, servers, mods, settings, buttons)
src/game.js             fixed-step loop, physics, chunk streaming, HUD
src/renderer.js         WebGL2 renderer, matrices, frustum culling
src/mesher.js           column → triangles with face culling and light
src/world.js            chunk column storage
src/blocks.js           block catalogue
src/atlas.js            procedural texture atlas
src/protocol.js         varint/string/position codecs, zlib inflate
src/client.js           handshake, login, play packets, chunk decode, status ping
src/versions.js         version catalogue + per-protocol packet ids
src/demo.js             offline procedural world
src/touch.js            thumb stick + editable buttons
relay/server.js         WebSocket → TCP bridge
tools/serve.py          no-cache dev server
tools/mock-server.js    1.8 test server (flat world, chat echo)
```

## Running your own server

Any vanilla/Paper server on 1.8–1.12.2 with `online-mode=false` in
`server.properties` works. Point the launcher at `host:25565` and leave the relay
at `ws://127.0.0.1:8081`.

For a local smoke test without Minecraft:

```
node tools/mock-server.js 25565
```

It answers status pings, logs you in, streams a flat world and echoes chat.

## Relay notes

- Binds to `127.0.0.1` by default. Set `HOST=0.0.0.0` to share it on your LAN,
  and set `ALLOWED_HOSTS=mc.example.com,localhost` so it is not an open proxy.
- `PORT` changes the listening port.
- If you serve the launcher over **https**, browsers block plain `ws://` as mixed
  content. Put the relay behind TLS (or serve the launcher from `localhost`/http)
  — that is a browser rule, not a launcher setting.
