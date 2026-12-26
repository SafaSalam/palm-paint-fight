// Prepares camera frames for the hand tracker, which on its own misses hands
// in a dim picture, and hands that are far away or very close.

const WIDTH = 960;
const TARGET_BRIGHTNESS = 220; // out of 255
const MAX_GAIN = 12;

// Ways of looking at the frame. zoom below 1 adds a border, which helps when a
// hand fills the picture. boost multiplies the automatic brightening: 3 helps
// when a window behind you darkens the hand, and 0 leaves the picture alone.
export const VIEWS = [
  { x: 0.5, y: 0.5, zoom: 1, boost: 1 },
  { x: 0.5, y: 0.5, zoom: 1, boost: 0 },
  { x: 0.5, y: 0.45, zoom: 2, boost: 1 },
  { x: 0.5, y: 0.5, zoom: 1, boost: 3 },
  { x: 0.25, y: 0.45, zoom: 2, boost: 1 },
  { x: 0.5, y: 0.5, zoom: 0.6, boost: 1 },
  { x: 0.75, y: 0.45, zoom: 2, boost: 1 },
];

/** Convert a point in a view (0 to 1) back to the full frame. */
export function toFrame(view, { x, y }) {
  return { x: view.x + (x - 0.5) / view.zoom, y: view.y + (y - 0.5) / view.zoom };
}

/** Try each view in turn until one finds a hand, then stay with it. */
export class ViewPicker {
  #index = 0;
  #hadHand = false;

  get current() {
    return VIEWS[this.#index];
  }

  /** @param sizes palm sizes just found, in full-frame widths */
  update(sizes) {
    if (sizes.length === 0) {
      // A hand that was just lost is most likely still in the full frame.
      this.#index = this.#hadHand ? 0 : (this.#index + 1) % VIEWS.length;
      this.#hadHand = false;
      return;
    }
    this.#hadHand = true;
    // The full frame sees both players, so return to it once it will do.
    const { zoom } = this.current;
    const size = Math.max(...sizes);
    if ((zoom > 1 && size > 0.085) || (zoom < 1 && size < 0.25)) this.#index = 0;
  }
}

/**
 * How bright the brightest parts are, 0 to 255: 99% of pixels are darker. An
 * average would overexpose a well-lit hand in front of a dark room.
 */
export function brightnessOf(pixels) {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < pixels.length; i += 64) {
    counts[Math.round(pixels[i] * 0.3 + pixels[i + 1] * 0.59 + pixels[i + 2] * 0.11)]++;
    total++;
  }
  let level = 255;
  for (let above = counts[255]; level > 0 && above < total * 0.01; above += counts[level]) level--;
  return level;
}

export function brighten(pixels, brightness, boost = 1) {
  if (boost === 0) return;
  const gain = Math.min(MAX_GAIN, Math.max(1, TARGET_BRIGHTNESS / Math.max(1, brightness)) * boost);
  if (gain < 1.05) return;
  // Uint8ClampedArray caps the result at 255 for us.
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] *= gain;
    pixels[i + 1] *= gain;
    pixels[i + 2] *= gain;
  }
}

export class FrameReader {
  #canvas = new OffscreenCanvas(WIDTH, WIDTH);
  // Reading pixels on the CPU also avoids drivers that hand the tracker blank
  // video frames.
  #ctx = this.#canvas.getContext('2d', { willReadFrequently: true });
  brightness = 0;

  read(source, sourceWidth, sourceHeight, view = VIEWS[0]) {
    const width = WIDTH;
    const height = Math.round((WIDTH * sourceHeight) / sourceWidth);
    if (this.#canvas.width !== width || this.#canvas.height !== height) {
      this.#canvas.width = width;
      this.#canvas.height = height;
    }
    const { x, y, zoom, boost } = view;
    this.#ctx.fillStyle = '#000';
    this.#ctx.fillRect(0, 0, width, height);
    this.#ctx.drawImage(
      source,
      width * (0.5 - x * zoom),
      height * (0.5 - y * zoom),
      width * zoom,
      height * zoom,
    );
    const image = this.#ctx.getImageData(0, 0, width, height);
    const measured = brightnessOf(image.data);
    if (view === VIEWS[0]) this.brightness = measured;
    brighten(image.data, measured, boost);
    return image;
  }
}
