# SimLab

A small simulation lab that runs in the browser. A sim is a short JavaScript file; the page steps through it, draws each state and keeps run history so Back and Restart work. There is no install or build step. A small Node server serves the page and reads/writes `sims/`, so git tracks exactly what you edit in the browser.

## Run

```sh
node server.js
```

Open <http://127.0.0.1:4173>. The server listens on localhost only. To use another port:

```sh
PORT=4180 node server.js
```

PowerShell: `$env:PORT=4180; node server.js`.

## Editing

The page has the code editor on the left and the live preview on the right.

- The preview reruns about 400 ms after you stop typing. Slider values stay for params that still exist.
- **Save** (button or `Ctrl+S`) writes `sims/<name>.js`. The header shows `Saved` or `Unsaved changes`.
- Edits are also kept in localStorage as a draft. Reopening a sim restores an unsaved draft; saving clears it.
- **New sim** asks for a lowercase slug and creates `sims/<name>.js` from `templates/starter.js`.
- Sims are ordinary files. Commit them from a terminal with git.
- Code errors do not leave a stale preview:
  - Syntax or shape errors freeze the last good frame and show a banner. Fixing the code loads the new sim at step 0.
  - Opening a broken sim shows only the banner.
  - A runtime error in `init` or `step` stops the run. A runtime error in `draw`, `drawSide`, `readout` or `math` shows the banner and lets the other blocks render.

## Writing a sim

A sim file calls `Engine.register({...})` once. Preview controls are **Back**, **Step**, **Play**, **Restart**, **New data** and the step counter. `New data` changes the seed; `Restart` replays that seed.

### Required

| Field | Purpose |
|---|---|
| `name` | Non-empty sim name. |
| `init(p, rand)` | Returns `{ state, note, done? }` for step 0. `p` has the current params and `rand()` is seeded. |
| `step(state, p, rand)` | Returns the next `{ state, note, done? }`. Return a new state instead of editing the old one, because Back replays history. Set `done: true` on the last frame. |

`note` is the text shown under the preview for that step.

### Optional blocks

Each block appears only when the sim defines it.

| Field | Purpose |
|---|---|
| `params` | Sliders: `{ key, label, min, max, step, value }`. Changing one resets the run. |
| `draw(state, ctx, view, p)` | Main canvas. |
| `drawSide(state, ctx, view, p)` | Second canvas beside the main one; stacked on narrow screens. Alone, it fills the stage. |
| `readout(state, p)` | Cards: `{ label, value }[]`. Hidden when empty. |
| `math(state, p)` | String or string array of plain-text formula lines. Unicode is fine; HTML is not rendered. Hidden when empty. |

A small sim:

```js
Engine.register({
  name: 'Doubling',
  init: () => ({ state: { n: 1 }, note: 'Press Step.' }),
  step: s => ({ state: { n: s.n * 2 }, note: `n = ${s.n * 2}`, done: s.n >= 32 }),
  readout: s => [{ label: 'n', value: s.n }]
});
```

### Animation and canvas

Add `animated: true` to redraw the canvases every frame. `draw` and `drawSide` then receive a fifth argument, `motion`:

- `motion.t`: seconds since this step appeared.
- `motion.prev`: the previous state, or `null` at step 0 and after Restart.
- `motion.reducedMotion`: true when the system asks for reduced motion. Draw the settled end state.

Play waits 1.1 s on animated sims.

`ctx` is a 2D canvas context in CSS pixels. `view` provides:

- `view.w`, `view.h`: canvas size.
- `view.x(v)`, `view.y(v)`: map `0..1` into the canvas with a 20 px margin. `y` points up.
- `view.color(name)`: a theme colour (`ink`, `line`, `a`, `b`, `c`, `paper`, `bg`, `muted`).

### Drawing helpers

Two optional globals are loaded before `engine.js`:

- **`Kit`** (`lib/kit.js`) draws in a 1000 x 625 design space that scales to the canvas. `Kit.pen(ctx, view, motion)` returns `card`, `circle`, `line`, `arrow`, `curve`, `pill`, `text`, `dotGrid` and `measure`. Motion helpers are `Kit.anim`, `Kit.stagger`, `Kit.breathe` and `Kit.phase`; colour helpers are `Kit.alpha` and `Kit.mix`. All colours come from the page theme, so light and dark both work.
- **`GitStory`** (`lib/git-story.js`) builds a git story from verbs: `edit`, `stage`, `commit`, `branch`, `switchTo`, `merge`, `resolve`. It models commits, branches and merges, writes the step notes, command lines and readout, and paints the commit graph and working/staging/repository panels. See `sims/version-control.js` for a 20-step example.

A small sim still only needs `Engine.register`. `sims/gradient.js`, `sims/kmeans.js` and `templates/starter.js` are complete examples.

## Files

| Path | Role |
|---|---|
| `server.js` | Local server and `/api/sims`. |
| `engine.js` | Sim format, run history, seeded random numbers and preview player. Also exports `Engine.core` for Node. |
| `editor.js` | Editor, live preview, drafts, Save and New sim. |
| `index.html`, `style.css` | Page shell and theme. |
| `lib/kit.js` | Drawing and motion helpers. |
| `lib/git-story.js` | Version-control story model and renderer. |
| `sims/` | Sims, including `gradient.js`, `kmeans.js` and `version-control.js`. |
| `templates/starter.js` | Starter for **New sim**. |
| `vendor/codemirror/` | CodeMirror 5.65.18 (MIT), vendored for offline use. Falls back to a textarea if missing. |
| `tests/` | Node tests and the headless browser smoke test. |

### Server API

JSON only, loopback only. Names must match `^[a-z][a-z0-9-]{0,39}$`.

- `GET /api/sims` returns `{ sims: [{ name, file }] }`
- `GET /api/sims/:name` returns `{ name, source }`
- `PUT /api/sims/:name` with `{ source }` writes `sims/:name.js`
- `POST /api/sims` with `{ name }` creates `sims/:name.js` from the template; `409` if it exists

## Tests

```sh
node --test tests/engine.test.js tests/git-story.test.js tests/server.test.js
node tests/smoke.mjs
```

The smoke test copies the project to a temp folder and drives Chrome or Edge headlessly. Set `CHROME_PATH` if the browser is in a non-standard place.
