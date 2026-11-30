# Contributing to gif4mcu

Thanks for helping! gif4mcu is small on purpose: one dependency-free file (`src/index.js`), a CLI and a static web page.

## Getting started

    git clone https://github.com/martinadrien-boop/gif4mcu
    cd gif4mcu
    npm test                     # Node 18+
    python3 -m http.server       # then open http://localhost:8000 for the web tool

## Ground rules

- **No runtime dependencies.** The library must keep working in browsers, Node, Deno, Bun and workers.
- **Add a test** in `test/gif4mcu.test.mjs` for any behaviour change. Decoder changes should be checked against a reference decoder (the fixtures were made with Pillow).
- **Keep the web tool a single static page** that also works as one offline file (`node tools/bundle.mjs`).

## Good first issues

These are open and well-scoped. Comment on the issue before starting so two people don't do the same one.

- **Dithering** (ordered and/or Floyd–Steinberg) as an option, with a note on how it affects file size.
- **LVGL export**: write an `lv_img_dsc_t` / LVGL 9 image descriptor next to the C header.
- **Raw RGB565 export** for displays without a GIF decoder (one frame per array, plus timings).
- **More display presets**: open a PR with the panel name, resolution and a link to its datasheet.
- **CLI batch mode**: convert a whole folder in one command.
- **Faster palette mapping** for large GIFs (e.g. a k-d tree or caching across frames).
- **Example for LovyanGFX** and **one for the Arduino GFX library**, next to the TFT_eSPI one.

## Tested on hardware?

If you run a GIF from gif4mcu on a real board, please add a line to the "Tested on" table in the README with the board, display and library. That table is the most useful thing for new users.
