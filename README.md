# Zen Typer

A typing app with the pressure taken out. [Try it](https://zentype.jonathanrreed.com).

![Quote Mode in the Void theme. A passage from Montaigne's Essays is partly typed over a night sky of violet cloud and stars.](docs/quote-mode.jpg)

Quote Mode tests short passages. Zen Mode lets finished words drift off the screen while your draft stays saved. Daily Passage gives everyone the same passage each day. No account or application backend is required; typed content stays in the browser.

Built by [Jonathan R. Reed](https://jonathanrreed.com/).

## Modes and progress

Quote Mode has 322 passages from 21 writers and a few proverbs, each shown with its book, translator, and year. The clock starts on the first keystroke and stops on the final character. Backspace returns to the earliest uncorrected mistake, and Enter brings the next quote once one is finished. Results show WPM, accuracy, time, mistakes sorted into wrong keys, early spaces, and missed spaces, and the rhythm of the run word by word. Click a word in the rhythm to drill that phrase, race your last run as a ghost, or keep a passage for later.

Filter quotes by length or subject, paste your own passage (line breaks and typographic quotes are converted to what a keyboard can type), set a target pace, or save a PNG of the result. Quote Mode handles on-screen keyboards and composed input.

Zen Mode saves drafts that you can reopen, rename, copy, or export as Markdown. Space and Enter finish a word; Backspace edits the current one, or brings back the last word if the line is empty. Each day it offers a writing prompt with a 100-word goal, and reaching it shows the rarest word you used. An optional timer of 3, 5, or 10 minutes ends with a summary, and a chime if sound is on. Zen Mode is desktop-first.

Daily Passage (`/daily/`) picks one passage per local date from a fixed rotation, so everyone gets the same one. The writer stays hidden until you finish, and you get three guesses with a clue after each miss. On Thursdays one word is blank and you type your own before the writer's appears. The share text is a two-row rhythm grid and a dated link, with speed left out unless you add it. Past days open from the calendar.

Progress tracks days practiced, best WPM, average accuracy, the writers you have met, kept passages, and the last 500 sessions. The consecutive-day count counts calendar days, not rolling 24-hour periods, and it only appears once it reaches two.

## Type, sound, themes, and storage

The site ships its own fonts (see `src/assets/fonts/`): Newsreader for the passage, headings, and numerals, and Hanken Grotesk for controls. The typing font can be switched to Literata, Hanken Grotesk, Atkinson Hyperlegible, JetBrains Mono, or the system font; a font file is fetched only when its family is used.

Sound starts off, and the synthesizer is not downloaded until it is turned on. Six keyboard profiles and four ambient sounds use Web Audio rather than audio files.

Ten themes have WebGL2 backgrounds that respond to the cursor and typing. Eight dark themes use the Rosé Pine palette. The two light themes are Washi, with ink on paper, and Clay, with afternoon light and the rings of a pottery wheel. Reduced motion freezes the scene. Low-power mode stops it.

Settings and statistics use `localStorage`; drafts use IndexedDB. Export everything to JSON before clearing browser storage or moving devices. Settings also provides restore, reset-statistics, and delete-everything controls.

## Shortcuts

| Key | Action |
| --- | --- |
| `Tab` | Switch mode from the typing area |
| `Shift + Tab` | Move back to the header |
| `Esc` | Open the menu: settings, drafts, progress, shortcuts, about |
| `Enter` | Next quote, once one is finished |
| `Ctrl / Cmd + D` | Drafts |
| `Ctrl / Cmd + M` | Toggle sound |
| `Ctrl / Cmd + P` | Progress |
| `Ctrl + H` | Help |

## Develop and verify

```bash
bun install
bun run dev
```

The server uses port 4321. `bun run build` writes static output to `dist/`.

```bash
bunx playwright install chromium
bun run verify
```

Verification runs type checks, lint, unit tests, and browser tests. Playwright builds and serves `dist/` through a small Bun server, then tests desktop and Pixel 7 projects. Individual steps are `check`, `lint`, `test:run`, and `test:e2e` through `bun run`.

Set `E2E_SKIP_BUILD=1` only to test an existing `dist/`. `bun run health` adds dependency audits, Knip, oxlint, and React Doctor.

The Verify GitHub Actions workflow runs full and production dependency audits plus these checks on pull requests and pushes to `main`, using pinned Node and Bun versions. Run verification before pushing too; pushes to `main` deploy.

## Code guide

Astro 7 renders static pages; React 19 islands use separate `client:only` roots and communicate through window events. Shared settings in `src/utils/storage.ts` use `useSyncExternalStore`.

Quote Mode's reducer (`src/utils/typingEngine.ts`) applies each keystroke to the latest state, including key repeats and composed input. The passage is rendered as a few text runs rather than one element per character, and the caret is a single element moved with a transform. Ambient scenes share `src/lib/ambient/shader.ts` and a capped, reduced-resolution renderer in `src/lib/ambient/renderer.ts`.

Styles are plain CSS in `src/styles/`, layered over Tailwind 4: `tokens.css` (fonts, palette, the ink scale), `themes.css`, `app.css` (the typing stage and dialogs), `controls.css` (native selects, switches, and sliders, restyled), `zen.css`, `pages.css`, `drafts.css`, and the files for newer surfaces such as `daily.css`, `progress.css`, and the `feel-*.css` set. Every color is a CSS variable, so a theme is a block of variables plus a scene in the shader.

Components, hooks, layouts, pages, and styles live in their matching `src/` directories. `src/layouts/AppLayout.astro` is the shell for the three app routes and `PageLayout.astro` is the reading pages. `src/lib/` also holds the Dexie draft store; `src/utils/` holds quotes, audio, backup, sharing, and statistics helpers. Browser tests are in `e2e/`.

## Quote sources

`scripts/quotes/build_quotes.py` generates `public/quotes.json` from a hand-picked list. `scripts/quotes/extract.py` gathers candidates from Project Gutenberg editions. Preserve each quote's author and source when editing the catalog.

Suggest additions through the [contact page](https://zentype.jonathanrreed.com/contact/) with the exact quote, author, and edition.

## Social image

`public/og-image.png` is rendered from `scripts/og/og.html` with `bun scripts/og/render.ts`.

## License

[MIT](LICENSE). Palette by [Rosé Pine](https://rosepinetheme.com/). Fonts are under the SIL Open Font License; their notices are in `src/assets/fonts/licenses/`. The word list in `public/word-lists/` is derived from [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer under CC BY-SA 4.0; see its `NOTICE.txt`.
