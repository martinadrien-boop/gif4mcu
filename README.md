# gif4mcu

**Fit any animated GIF onto a tiny microcontroller screen.** Exact pixel size, cropped or letterboxed, rounded corners (or a full circle for round displays), squeezed under your flash budget, and exported as a C header ready for [AnimatedGIF](https://github.com/bitbank2/AnimatedGIF).

<p align="center"><img src="docs/demo-round-240.gif" width="240" alt="A sample animation converted for a 240×240 round display"></p>

**[Open the web tool](https://martinadrien-boop.github.io/gif4mcu/)**: drop a GIF, pick your screen, download the `.gif` and the `.h`. It runs entirely in your browser, so nothing is uploaded.

## Why

Putting a GIF on an ESP32 or RP2040 screen usually means a chain of chores. You find an online resizer, crop by hand, fight the file size until it fits in flash, round the corners in an image editor, then convert to a C array with yet another script. Each step loses quality, and none of them knows your display.

gif4mcu does the whole chain in one step:

- **Exact size** for your panel, with *crop to fill*, *letterbox* or *stretch*
- **Proper down-sampling** (area-weighted, no aliasing), so thin lines and text stay readable
- **Rounded corners or a circle**, anti-aliased into the background colour
- **A byte budget**: it lowers colours, then frame rate, until the file fits, and keeps the total duration
- **A per-frame palette** (median cut), so colours stay faithful when the scene changes
- **C header export** that compiles on Arduino, ESP-IDF and PlatformIO (`PROGMEM` on AVR)
- **Zero dependencies**: one ES module that runs in browsers, Node 18+, Deno, Bun and workers

## Use it

### In the browser

Open the [web tool](https://martinadrien-boop.github.io/gif4mcu/), or download `gif4mcu.html` from the latest release and open it offline.

### From the command line

    npx gif4mcu cat.gif --display gc9a01 --max-kb 150 --header
    # cat-240x240.gif: 240x240, 18 frames, 64 colours, 148.2 KB
    # cat_240x240_gif.h: const uint8_t cat_240x240_gif[], size_t cat_240x240_gif_len

    npx gif4mcu cat.gif --size 320x170 --fit contain --radius 12 --bg #101010 -o cat.gif
    npx gif4mcu --list        # display presets

### As a library

```js
import { fitToScreen, toCHeader } from "gif4mcu";

const result = await fitToScreen(gifBytes, {
  width: 240, height: 240,
  fit: "cover",            // "cover" | "contain" | "fill"
  radius: 120,             // circle for a round 240×240 screen
  maxBytes: 150 * 1024,
});
// result: { bytes, width, height, frames, colors, frameStep, fits }
const header = toCHeader(result.bytes, "cat_gif", { width: 240, height: 240 });
```

Lower-level building blocks are exported too: `decode`, `encode`, `resize`, `roundCorners`, `dropFrames` and `DISPLAYS`. TypeScript types are included.

### On the device

```cpp
#include <TFT_eSPI.h>
#include <AnimatedGIF.h>
#include "cat_gif.h"

TFT_eSPI tft;
AnimatedGIF gif;
uint16_t line[480];

void GIFDraw(GIFDRAW *d) {
  for (int x = 0; x < d->iWidth; x++) line[x] = d->pPalette[d->pPixels[x]];
  tft.setAddrWindow(d->iX, d->iY + d->y, d->iWidth, 1);
  tft.pushPixels(line, d->iWidth);
}

void setup() { tft.begin(); gif.begin(BIG_ENDIAN_PIXELS); }

void loop() {
  if (gif.open((uint8_t *)cat_gif, cat_gif_len, GIFDraw)) {
    tft.startWrite();
    while (gif.playFrame(true, NULL)) {}
    tft.endWrite();
    gif.close();
  }
}
```

A complete sketch (centring, transparency, demo header included) is in [`examples/arduino-tft_espi`](examples/arduino-tft_espi).

## Display presets

| Preset | Size | Typical boards |
|---|---|---|
| `gc9a01` | 240×240 round | ESP32-C3/S3 round displays |
| `st7789-240` | 240×240 | 1.3" / 1.54" modules |
| `ili9341` | 320×240 | CYD "Cheap Yellow Display", 2.4"/2.8" |
| `st7789-tdisplay` | 240×135 | TTGO T-Display |
| `t-display-s3` | 320×170 | LilyGO T-Display S3 |
| `st7789-172` | 172×320 | 1.47" modules |
| `ssd1351` | 128×128 | 1.5" colour OLED |
| `ili9488` | 480×320 | 3.5" modules |
| `amoled-466` | 466×466 round | 1.43" AMOLED |
| `rgb-800` | 800×480 | 4.3" / 5" RGB panels |

Missing yours? A PR adding a preset is a perfect first contribution.

## Tested on

| Board | Display | Library | By |
|---|---|---|---|
| *your board here* | | | |

## How it works

1. **Decode**: a complete GIF decoder (interlacing, transparency, all disposal modes). It is checked pixel-for-pixel against Pillow in the tests.
2. **Resize**: a separable tent filter whose support grows with the scale factor, so shrinking averages pixels instead of skipping them.
3. **Round**: corner coverage is computed per pixel and blended into the background.
4. **Encode**: a median-cut palette per frame and LZW. If the file is over budget, it steps down the colours (256 → 8) and keeps one frame in *n*, merging delays so the speed doesn't change.

## Contributing

Issues and PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the good first issues (dithering, LVGL export, RGB565 export, more presets…).

## License

MIT
