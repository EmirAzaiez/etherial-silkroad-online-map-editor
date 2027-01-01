# Ethereal Map Editor

A 3D map editor for Silkroad Online client data that runs entirely in your browser.

Open your client folder, and the editor parses the map straight from disk — terrain,
objects, navmesh, water, lighting — renders it in three.js, and writes your edits back
to the same files. No server, no upload, no install: the client data never leaves your
machine.

> Extracted from **Ethereal Editor**, a larger multi-tool suite. This repository is the
> map editor on its own, unbundled from that project's accounts, quotas and database
> layer. See [Relationship to Ethereal Editor](#relationship-to-ethereal-editor).

---

## Requirements

- **A Chromium browser** — Chrome, Edge, Brave, Opera, Vivaldi or Arc. The editor reads
  and writes your client folder through the [File System Access API], which Firefox and
  Safari do not implement. The app detects this and says so instead of failing quietly.
- **Node.js 20+** to run the dev server or produce a build.
- **A Silkroad Online client folder** — the one containing `Map/`, `Data/` and friends.

[File System Access API]: https://developer.mozilla.org/en-US/docs/Web/API/File_System_API

## Getting started

```bash
npm install
npm run dev
```

Open <http://localhost:3000>, click **Open**, and pick your client folder. The browser
asks for read/write permission once; the editor remembers the handle, so the next visit
reopens the same folder.

```bash
npm run build      # static site in dist/
npm run preview    # serve that build locally
npm run typecheck  # tsc --noEmit
```

`dist/` is plain static files. Any static host works — the app has no server side.

## What it edits

| Mode | What you can do |
| --- | --- |
| **Terrain** | Sculpt heightmaps, paint textures, brush-based raise/lower/smooth/flatten, import a heightmap |
| **Object** | Place, move, rotate, scale, clone and delete world objects; multi-select; per-region object list |
| **Navmesh** | Inspect cells, edit walkability, regenerate a single `.nvm` or every one at once |
| **Water** | Paint water tiles and set heights |
| **Shadow** | Brush baked shadows, bake lightmaps |
| **Env** | Region environment, sky, sound and music assignment |
| **Region** | Create, clone and wipe regions; region transforms |
| **Composer** | Scatter objects over a polygon (presets, object biomes), carve textured paths, paint texture biomes — all computed locally; built-in biomes ship in `src/features/editor/map/tools/compose/builtin-biomes/` |

Everything is computed in the browser: the parsers and serializers for `.m`, `.o2`, `.t`,
`.nvm`, `.bsr`, `.bmt`, `.dof`, `.efp`, `.ddj` and the rest live in `src/shared/game/`.

## What needs a backend

Four side features read a **live Silkroad game database** upstream, through a SQL bridge
that this repository does not ship:

- `/api/spawns/*` — spawn nests and tactics
- `/api/teleports/*` — teleport buildings and links
- `/api/database/*` and `/api/ref/:table` — ref-table snapshots and sync

With no backend configured these answer `501` and the tools that use them say so in their
status line. **Every other tool is unaffected** — terrain, objects, navmesh, water, shadow,
env and region are all fully offline.

If you have a compatible backend, set `VITE_API_BASE_URL` (see `.env.example`) and those
tools light up. The whole surface is one file: `src/standalone/api-bridge.ts`.

## Desktop app

The same codebase also builds a native desktop app with [Tauri](https://tauri.app)
(`src-tauri/`). It is a ~5 MB binary, not a bundled browser.

```bash
npm run tauri:dev      # dev window, hot reload
npm run tauri:build    # installer for the machine you are on
```

Three modules differ between the two targets, swapped by a resolver plugin in
`vite.config.ts` that only triggers when the Tauri CLI is driving the build. No
import statement anywhere else changes, and the web build is untouched:

| web | native | why |
| --- | --- | --- |
| `shared/game/engine/fs.ts` | `shims/fs-tauri.ts` | the webviews implement no File System Access API |
| `shared/platform/open-external.ts` | `shims/open-external-tauri.ts` | `window.open` has no target in a webview |
| `shared/platform/updates.ts` | `shims/updates-tauri.ts` | only an installed build can replace itself |

The filesystem one is the load-bearing swap: same 22 exports, backed by real
paths through the Tauri fs plugin instead of handles.

Two things that come for free from being native: the remembered project folder
actually persists (a path, not a permission grant a browser can revoke), and
`ensureWritePermission()` becomes a no-op.

**A Windows `.exe` can only be built on Windows.** `.github/workflows/desktop.yml`
does it on CI for all three platforms — run it from the Actions tab, or push a
`v*` tag to get a draft release with the installers attached.

### Shipping an update

Installed copies check for a new version on launch and offer it in a small bar.
The check reads `latest.json` from the GitHub release named in
`plugins.updater.endpoints` (`src-tauri/tauri.conf.json`), verifies its signature
against the public key baked into the app, and only then downloads anything.

To publish one:

1. Bump `version` in **both** `package.json` and `src-tauri/tauri.conf.json`.
2. `git tag v0.2.0 && git push --tags`.
3. Publish the draft release the CI run creates. This step is not optional:
   `/releases/latest` skips drafts, so the endpoint stays a 404 until you hit
   Publish.

One thing must be set up once, or the installers still build but no `latest.json`
is published and nothing ever updates: the repository secret
`TAURI_SIGNING_PRIVATE_KEY`, under Settings → Secrets and variables → Actions.
Its value is the *contents* of the private key file, not a path to it. Secrets
are encrypted, masked in logs, and unreadable once saved, so a public repository
is safe. There is also a `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secret, but a key
generated without a password does not need it: an unset secret resolves to the
empty string.

Signing is not optional: the updater refuses any manifest it cannot verify, which
is what stops a hijacked release URL from pushing a payload to every install.
Generate a key pair with `npx tauri signer generate -w <path outside the repo>`,
and keep the private key out of git. Lose it and existing installs can never be
updated again — they will only accept builds signed by the same key.

## Project layout

```
src/
  main.tsx                  entry point — mounts App, installs the API bridge
  App.tsx                   the single screen: runtime + panels
  standalone/api-bridge.ts  stands in for the server this was extracted from
  shims/next-navigation.tsx router-less stand-in for Next's app router
  components/editor/        toolbar, panels, modals
  features/editor/map/      map runtime, tools, state  (the bulk of the editor)
  shared/game/
    engine/                 three.js scene, camera, terrain, BVH raycast, lightmap baker
    parsers/                binary readers/writers for every client format
    serializers/            save pipelines (map, resource, navmesh regen)
  shared/i18n/              EN / ZH / ES
```

## Relationship to Ethereal Editor

This is a source extraction, not a fork of a published project. Three deliberate changes
were made on the way out, each isolated to a single file so upstream syncs stay easy:

1. **Routing.** The suite was a Next.js app; this is a single-page Vite app. Four modules
   import `next/navigation`, which is aliased to `src/shims/next-navigation.tsx` in
   `vite.config.ts`. The call sites are byte-identical to upstream.
2. **Access control.** `src/shared/auth/verify-access.ts` was a heartbeat that billed
   editor time against a weekly quota and enforced a single-device lock. Here it returns
   `{ ok: true }`. The `assertEditorAccess` call sites are left in place so this file
   remains the one switch if you want your own gate.
3. **The server.** Replaced by `src/standalone/api-bridge.ts`, described above.

## Contributing

Issues and pull requests welcome. Two things worth knowing before you dig in:

- Most files carry `// @ts-nocheck` and `strict` is off — inherited from upstream. New
  code does not have to follow that; please don't add `@ts-nocheck` to new files.
- The binary parsers are the load-bearing part. If you touch one, verify against a real
  client folder — a malformed write corrupts map files that are tedious to recover.

## Author

Developed by **Emir Azaiez**, also known as **Mixizi**, **Mixz**, **Silkitachi** and
**Gigola123**: different usernames, all the same person, used since 2006.

## License

MIT — see [LICENSE](LICENSE).

Silkroad Online is a trademark of Joymax. This project is unaffiliated with Joymax and
ships no game assets; you bring your own client files.
