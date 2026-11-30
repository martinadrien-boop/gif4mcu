// Play a GIF made with gif4mcu on any TFT_eSPI display (ESP32, RP2040, STM32...).
//
// 1. Make the header:   npx gif4mcu demo.gif --size 240x240 --max-kb 200 --header demo_gif
// 2. Put demo_gif.h next to this sketch (a 160x128 demo is included).
// 3. Install the libraries "TFT_eSPI" (Bodmer) and "AnimatedGIF" (Larry Bank),
//    and set up your display in TFT_eSPI's User_Setup.h as usual.

#include <TFT_eSPI.h>
#include <AnimatedGIF.h>
#include "demo_gif.h"

TFT_eSPI tft;
AnimatedGIF gif;
static int xOff = 0, yOff = 0;            // centre the GIF on the screen
static uint16_t line[480];                 // one line of pixels (widest supported GIF)

// AnimatedGIF calls this for every line of every frame.
void GIFDraw(GIFDRAW *d) {
  int y = d->iY + d->y + yOff;
  if (y < 0 || y >= tft.height()) return;
  int w = min(d->iWidth, 480);
  uint8_t *src = d->pPixels;
  uint16_t *pal = d->pPalette;
  if (!d->ucHasTransparency) {               // gif4mcu output: full opaque frames, the fast path
    for (int x = 0; x < w; x++) line[x] = pal[src[x]];
    tft.setAddrWindow(d->iX + xOff, y, w, 1);
    tft.pushPixels(line, w);
    return;
  }
  // Other GIFs: draw the opaque runs and leave transparent pixels untouched.
  int x = 0;
  while (x < w) {
    while (x < w && src[x] == d->ucTransparent) x++;
    int start = x, n = 0;
    while (x < w && src[x] != d->ucTransparent) line[n++] = pal[src[x++]];
    if (n) { tft.setAddrWindow(d->iX + xOff + start, y, n, 1); tft.pushPixels(line, n); }
  }
}

void setup() {
  tft.begin();
  tft.setRotation(0);
  tft.fillScreen(TFT_BLACK);
  gif.begin(BIG_ENDIAN_PIXELS);              // TFT_eSPI wants big-endian RGB565
}

void loop() {
  if (gif.open((uint8_t *)demo_gif, demo_gif_len, GIFDraw)) {
    xOff = (tft.width() - gif.getCanvasWidth()) / 2;
    yOff = (tft.height() - gif.getCanvasHeight()) / 2;
    tft.startWrite();
    while (gif.playFrame(true, NULL)) { }    // true = wait the frame's delay
    tft.endWrite();
    gif.close();
  }
}
