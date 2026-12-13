# Marp rendering

## Contents

- Setup
- Render commands
- Layout check
- Theme rules
- Video
- Troubleshooting

## Setup

- Never add Marp to the product repository's dependencies. Run the CLI ephemerally with the
  repo's package runner (`npx`, `yarn dlx`, `pnpm dlx`).
- Keep one config next to the decks so every deck renders the same way:

  ```yaml
  # .marprc.yml
  themeSet: ./<theme>.css     # registers the theme only; each deck sets `theme: <name>`
  allowLocalFiles: true
  html: true
  engine: ./marp-engine.ts    # only when slides have video; see "Video"
  ```

- Each deck's front matter must say `theme: <name>`, the name in the CSS's
  `/* @theme <name> */` comment; otherwise it renders with Marp's default theme.
- Marp CLI reads `.marprc.yml` only from the current directory, never from a parent. Run
  every command from the folder that holds it, with the deck's path, or pass
  `--config-file <path>` (`-c`). Otherwise the config is skipped without a warning: default
  theme, no engine, and videos lose `data-autoplay`.
- One folder per deck; keep media under it and reference it with relative paths.

## Render commands

Always pass `--no-stdin`: without it the CLI waits for standard input and hangs when run
from a script or in the background.

```sh
# from the folder that holds .marprc.yml
marp --no-stdin sprint-N/deck.md --pdf --pdf-notes -o sprint-N/deck.pdf   # notes as PDF annotations
marp --no-stdin sprint-N/deck.md -o sprint-N/deck.html                    # presenter view with p
marp --no-stdin sprint-N/deck.md --notes -o sprint-N/deck-notes.txt       # script for paper
marp --no-stdin sprint-N/deck.md --images png -o /tmp/check/s.png         # per-slide images
```

Prefix `marp` with the package runner, e.g. `npx @marp-team/marp-cli`. `allowLocalFiles` in
the config covers local media; pass `--allow-local-files` when rendering without it.
Re-render all three outputs after every edit unless the user asked to batch renders.

## Layout check

After each render, read back every slide you touched (the PDF page or the PNG):

- no text touches the footer line, the page number or the slide edge; no table sits on the
  bottom edge;
- emoji sit inline with the text, not on a line of their own;
- each bullet wraps where you expect; a bullet that wraps by one or two words can usually be
  brought back to one line;
- on a grid, every card fits its box, with at most 3 per row, all at one text size.

When a slide overflows, fix it in this order:

- **Before/Now slide**: trim your own wording, shorten the longest bullet by a word or two,
  then restructure (for example, move a cause into one short bullet). Never shrink the font
  globally; a slide-scoped font size is a last resort, and only with the user's agreement.
- **Grid slide**: trim your own wording, shorten the longest card, then split the cards onto
  a second "Also this sprint" slide and balance them between the two. Never shrink the font.

## Theme rules

The slide patterns need three things from the theme:

- Emoji stay inline at text size.
- A card grid: a list whose items each start with an `###` line, at most 3 per row.
- Slide videos are centred and no wider than the slide.

The Aurora theme (`beautifoo/marp-theme-aurora`) does all three. With another theme, add
them to the theme, not to a deck.

Card markup: one list item per card, which starts with its `###` type line, then a blank
line and the card text, indented under the item. The full slide is in `slide-patterns.md`.
When a card's name wraps just before its repo chip, the "(" can be left alone at the end of
the line: wrap the chip with its brackets and colon so they move together,
`` <span style="white-space:nowrap">(`repo`):</span> ``.

## Video

With the engine from the Aurora theme (`beautifoo/marp-theme-aurora`): copy `marp-engine.ts`
and `marp-slide-video.ts` next to `.marprc.yml` and set `engine:`. It needs Node 22.18 or
later, which imports a `.ts` file without a build step: older Node cannot load the engine.
Node prints one harmless `ExperimentalWarning` per run.

```html
<video data-autoplay src="./media/demo.mp4" poster="./media/demo-still.png" muted playsinline style="height:360px;"></video>
```

- Size: `height:360px` fits a one-line title, the video and a two-line caption above the
  footer, at any aspect ratio. With a two-line title, use `height:300px`. The video keeps its
  ratio, and the theme centres it.
- `data-autoplay`: plays muted from the start when its slide becomes current, pauses when
  the deck moves on. Only in the audience window, never in the presenter view or its
  next-slide preview.
- Click: opens a full-window player with native controls, in the clicked window only, so
  click the video on the audience screen. Escape or a click on the backdrop closes it.

Long demo recordings: cut the waiting, keep every moment where something happens, and show
a "» N s later" badge for about two seconds at each cut. Captions inside the video keep the
real elapsed times, so the shorter clip doesn't misstate durations. Keep the uncut version
next to it.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| video doesn't load in the HTML | the HTML was moved away from its media | present from the deck folder |
| presenter view doesn't open | pop-up blocked; Caps Lock on (only a lowercase `p` opens it); or the browser blocks site storage for the page | allow pop-ups, turn Caps Lock off, allow site data, press p again |
