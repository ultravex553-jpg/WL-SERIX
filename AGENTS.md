# AGENTS.md — ULTRAVEX Web Launcher

Browser Minecraft Java client + launcher. No build step, no bundler: plain ES
modules served as static files.

## Run / test

```
python3 tools/serve.py 12000        # static server, sends no-store (use this, not http.server)
cd relay && npm install && npm start  # ws://127.0.0.1:8081 (ws -> tcp bridge)
node tools/mock-server.js 25565     # protocol-47 test server: flat world + chat echo
```

Syntax check a module: `cp src/x.js /tmp/x.mjs && node --check /tmp/x.mjs`
(`node --check` rejects `import`/`export` unless the file is `.mjs`).

End-to-end check: serve, run mock server + relay, open `http://localhost:12000`,
choose 1.8.9, `localhost:25565`, press Ping then Connect. The HUD debug chip
shows `N chunks · N draws · Nk tris`; if draws are 0, meshing or culling broke.

## Rules that matter

- The page must be served over **http** for the `ws://` relay to work; https pages
  get mixed-content blocked (that is why the relay must be wss in production).
- Plain `python -m http.server` lets the browser cache ES modules, which hides
  edits across reloads. That wasted real debugging time — use `tools/serve.py`.
- Browsers cannot open TCP, so nothing may connect to a server without the relay.
- online-mode (Hypixel etc.) is impossible from a browser: encryption needs
  Mojang session auth. Fail with a clear message, never hang.

## Architecture

`main.js` wires screens + connect/demo/ping. `client.js` owns the protocol and
writes chunks straight into a `World`; `game.js` runs a fixed 60 Hz loop
(physics, streaming, meshing budget) and calls `renderer.js`. `mesher.js` turns a
column into one vertex buffer per pass. Packet ids live in `versions.js` profiles
(`v1_8`, `v1_12`, `v1_13`, `modern`).

## Gotchas already hit (do not reintroduce)

- `Reader` stores its buffer in `this.buf`. It used to be `this.u8`, which
  shadowed the `u8()` method and made every parse fail with "not a function".
- `isOpaque(0)` must be `false`. Treating air as solid culls every face and the
  world renders as empty sky with `0 draws`.
- The relay must not write anything of its own into the socket stream (a JSON
  greeting once corrupted the first packets).
- Chunk index order is `y*256 + z*16 + x` everywhere (world, mesher, decoders).
- Light is expanded from nibbles to a `Uint8Array(4096)` per section at parse time.
- Column keys are `(cx & 0xffff) * 65536 + (cz & 0xffff)`.
