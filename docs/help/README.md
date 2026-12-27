# Help pages: how they are made

Each file here is one page of the help that ships at `/help/`. `npm run help` puts them into the shared
layout and writes `help/`, which is committed, so the source tree still runs without a build step.

- The first lines are `key: value` settings: `title`, `nav` (short name), `group`, `order`, `lead`.
- `{{shot id | alt text | caption}}` places a screenshot. `{{fig id | alt text | caption}}` places a drawing from
  `tools/help/figures.mjs`. `{{v name}}` places a number worked out by the app's own engine, so an example cannot
  go out of date unnoticed: `tests/help.test.js` fails until `npm run help` is run again.
- `npm run help:shots` retakes every screenshot from the built app, on a phone and on a laptop. The list of
  screenshots is in `tools/help/shots.mjs`. Add an entry there when a shape or screen is added.
- A screenshot that does not exist yet is left out and reported by `npm run help`.
