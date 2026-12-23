# SimLab

Open `index.html` in a browser. No install or build step.

## Add a concept

1. Create `sims/yourname.js` and call `Engine.register({...})`.
2. Add a `<script>` tag for it in `index.html`, above `Engine.start()`.

A sim needs `name`, `params`, `init`, `step` and `draw`. Keep `step` pure (return a new state) so Back keeps working.
