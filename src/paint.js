// Draws the paint. Finished paint is baked onto one canvas and never redrawn,
// so the thousandth splat costs the same as the first.

export const COLORS = [
  { name: 'pink', base: '#ee1c74', dark: '#a80a50', light: '#ff8fbd' },
  { name: 'yellow', base: '#ffc60a', dark: '#d18a00', light: '#fff0a3' },
  { name: 'blue', base: '#1f55e0', dark: '#0f3199', light: '#8eb0ff' },
  { name: 'green', base: '#0aa65b', dark: '#046a3b', light: '#7fe3b0' },
  { name: 'orange', base: '#ff5f1a', dark: '#bd3a00', light: '#ffb48c' },
];

const TAU = Math.PI * 2;
export const FLIGHT_MS = 70;
const SPREAD_MS = 90;
const random = (min, max) => min + Math.random() * (max - min);

function circle(path, x, y, r) {
  path.moveTo(x + r, y);
  path.arc(x, y, r, 0, TAU);
}

/** Blob with uneven arms, plus thrown-off drops, centred on 0,0. */
function splatShape(radius) {
  const path = new Path2D();
  const arms = Math.round(random(11, 16));
  const points = [];
  for (let i = 0; i < arms; i++) {
    const angle = ((i + random(-0.25, 0.25)) / arms) * TAU;
    const long = Math.random() < 0.4;
    const reach = radius * (long ? random(0.95, 1.4) : random(0.68, 0.85));
    const half = (TAU / arms) * random(0.14, 0.2);
    points.push([angle - half, reach], [angle + half, reach]);
    points.push([angle + TAU / arms / 2, radius * random(0.48, 0.6)]);

    if (long) {
      // Drops fly outward in line with the long arms.
      let distance = reach * random(1.12, 1.25);
      let size = radius * random(0.05, 0.11);
      for (let d = 0; d < random(1, 4); d++) {
        circle(path, Math.cos(angle) * distance, Math.sin(angle) * distance, size);
        distance += size * random(2.4, 5);
        size *= random(0.4, 0.8);
      }
    }
  }

  // Smooth closed curve through the midpoints.
  const xy = points.map(([a, r]) => [Math.cos(a) * r, Math.sin(a) * r]);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  path.moveTo(...mid(xy.at(-1), xy[0]));
  xy.forEach((point, i) => {
    path.quadraticCurveTo(...point, ...mid(point, xy[(i + 1) % xy.length]));
  });
  path.closePath();
  return path;
}

/** Render a splat once, with a lit top-left edge and a shaded bottom-right. */
function makeStamp(radius, color) {
  const half = Math.ceil(radius * 2.3);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = half * 2;
  const ctx = canvas.getContext('2d');
  const shape = splatShape(radius);

  ctx.save();
  ctx.translate(half, half);
  ctx.fillStyle = color.base;
  ctx.fill(shape);

  // Everything outside the shape casts a shadow inward. Shadow offsets ignore
  // the transform, which suits us: the light stays top-left.
  const outside = new Path2D();
  outside.rect(-half * 2, -half * 2, half * 4, half * 4);
  outside.addPath(shape);
  ctx.globalCompositeOperation = 'source-atop';
  const edge = Math.max(2, radius * 0.05);
  for (const [tone, offset, blur] of [
    [color.dark, -edge, edge * 1.6],
    [color.light, edge * 0.8, edge * 0.7],
  ]) {
    ctx.shadowColor = tone;
    ctx.shadowOffsetX = ctx.shadowOffsetY = offset;
    ctx.shadowBlur = blur;
    ctx.fillStyle = color.base;
    ctx.save();
    ctx.clip(shape);
    ctx.fill(outside, 'evenodd');
    ctx.restore();
  }
  ctx.restore();
  return { canvas, half };
}

/** A run of paint ending in a heavier bead, lit from the left. */
function drawDrip(ctx, { x, y, width: w, length, shadeFrom, color }) {
  const end = y + length;
  const line = (tone, thickness, shift, from, to) => {
    if (to <= from) return;
    ctx.strokeStyle = tone;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x + shift, from);
    ctx.lineTo(x + shift, to);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  line(color.base, w * 1.6, 0, y, end);
  line(color.dark, w * 0.4, w * 0.6, y + shadeFrom, end);
  ctx.fillStyle = color.dark;
  ctx.beginPath();
  ctx.ellipse(x, end, w * 1.1, w * 1.4, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = color.base;
  ctx.beginPath();
  ctx.ellipse(x - w * 0.15, end - w * 0.15, w * 0.95, w * 1.25, 0, 0, TAU);
  ctx.fill();
  line(color.light, w * 0.25, -w * 0.45, y + shadeFrom, end + w * 0.2);
}

export class Paint {
  #canvas;
  #ctx;
  #flying = [];
  #drips = [];

  constructor(canvas, { reducedMotion = false } = {}) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d');
    this.reducedMotion = reducedMotion;
    this.resize();
  }

  /** Match the canvas to its size on screen, keeping the paint on it. */
  resize() {
    const canvas = this.#canvas;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * scale);
    const height = Math.round(canvas.clientHeight * scale);
    if (!width || !height || (width === canvas.width && height === canvas.height)) return;
    let old = null;
    if (canvas.width && canvas.height) {
      old = document.createElement('canvas');
      old.width = canvas.width;
      old.height = canvas.height;
      old.getContext('2d').drawImage(canvas, 0, 0);
    }
    canvas.width = width;
    canvas.height = height;
    this.scale = scale;
    if (old) this.#ctx.drawImage(old, 0, 0, width, height);
  }

  /** Throw paint at a point given in CSS pixels. onLand fires on impact. */
  throwAt(x, y, radius, color, now, onLand) {
    const r = radius * this.scale;
    this.#flying.push({
      x: x * this.scale,
      y: y * this.scale,
      radius: r,
      color,
      stamp: makeStamp(r, color),
      landsAt: now + (this.reducedMotion ? 0 : FLIGHT_MS),
      onLand,
      landed: false,
    });
  }

  clear() {
    this.#flying = [];
    this.#drips = [];
    this.#ctx.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }

  /** Advance the paint, and draw anything still moving onto `fx`. */
  frame(now, seconds, fx) {
    this.#flying = this.#flying.filter((splat) => {
      if (now < splat.landsAt) {
        // In the air: a wobbling ball coming at the glass.
        const t = 1 - (splat.landsAt - now) / FLIGHT_MS;
        const r = (splat.radius * (0.15 + 0.4 * t * t)) / this.scale;
        fx.fillStyle = splat.color.base;
        fx.beginPath();
        fx.ellipse(splat.x / this.scale, splat.y / this.scale, r, r * (1.15 - 0.15 * t), 0, 0, TAU);
        fx.fill();
        return true;
      }
      if (!splat.landed) {
        splat.landed = true;
        splat.onLand?.();
      }
      const t = this.reducedMotion ? 1 : Math.min(1, (now - splat.landsAt) / SPREAD_MS);
      const { canvas, half } = splat.stamp;
      if (t < 1) {
        const size = half * (0.45 + 0.55 * (1 - (1 - t) ** 3)) / this.scale;
        fx.drawImage(canvas, splat.x / this.scale - size, splat.y / this.scale - size, size * 2, size * 2);
        return true;
      }
      this.#settleDripsUnder(splat);
      this.#ctx.drawImage(canvas, splat.x - half, splat.y - half);
      this.#startDrips(splat);
      return false;
    });

    this.#drips = this.#drips.filter((drip) => this.#runDrip(drip, seconds, fx));
  }

  /** Finish drips a new splat covers, so old paint never runs over new. */
  #settleDripsUnder({ x, y, radius }) {
    this.#drips = this.#drips.filter((drip) => {
      const beside = Math.abs(drip.x - x) > radius * 1.5;
      const above = drip.y + drip.goal < y - radius * 1.5;
      if (beside || above || drip.y > y + radius * 1.5) return true;
      if (drip.length > 0) drawDrip(this.#ctx, drip);
      return false;
    });
  }

  #startDrips({ x, y, radius, color }) {
    const count = Math.round(random(2, 5));
    for (let i = 0; i < count; i++) {
      const width = radius * random(0.04, 0.085);
      this.#drips.push({
        x: x + random(-0.45, 0.45) * radius,
        y: y + radius * 0.2,
        width,
        // Shading starts here, below the body of the splat, so they blend.
        shadeFrom: radius * 0.45,
        length: 0,
        goal: radius * random(0.7, 2.4),
        speed: radius * random(0.5, 1.3),
        wait: this.reducedMotion ? 0 : random(0.05, 0.6),
        color,
      });
    }
  }

  /** Extend one drip. Returns false once it has run dry and been baked. */
  #runDrip(drip, seconds, fx) {
    if (drip.wait > 0) {
      drip.wait -= seconds;
      return true;
    }
    // Slow down as the paint runs out.
    const left = drip.goal - drip.length;
    drip.length += Math.min(left, drip.speed * seconds * Math.min(1, 0.15 + left / drip.speed));
    if (this.reducedMotion) drip.length = drip.goal;

    if (drip.goal - drip.length < 0.5) {
      drawDrip(this.#ctx, drip);
      return false;
    }
    fx.save();
    fx.scale(1 / this.scale, 1 / this.scale);
    drawDrip(fx, drip);
    fx.restore();
    return true;
  }
}
