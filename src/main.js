import { ThrowDetector } from './gesture.js';
import { readHands, startCamera, stopCamera, trackingDetails } from './hands.js';
import { COLORS, Paint } from './paint.js';
import { playSplat, unlockSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const video = $('camera');
const fxCanvas = $('fx');
const fx = fxCanvas.getContext('2d');
const hint = $('hint');
const details = $('details');
const message = $('message');
const startButton = $('start');
const soundButton = $('sound');

const paint = new Paint($('paint'), {
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
});

let mode = 'intro'; // intro, loading, camera or pointer
let detector = new ThrowDetector();
let hands = [];
let lastVideoTime = -1;
let lastFrameAt = performance.now();
let colorIndex = 0;
let hasThrown = false;
let searchingSince = 0;
let soundOn = true;
const handColors = new Map();

const HELP_AFTER_MS = 6000;
const DARK = 20; // percent

const nextColor = () => COLORS[colorIndex++ % COLORS.length];
const splatRadius = (power) => Math.min(innerWidth, innerHeight) * (0.1 + 0.17 * power);

function throwPaint(x, y, power, color) {
  paint.throwAt(x, y, splatRadius(power), color, performance.now(), () => {
    if (soundOn) playSplat(power);
  });
}

/** Camera point (0 to 1) to screen pixels, for a mirrored, cropped video. */
function toScreen(x, y) {
  const scale = Math.max(innerWidth / video.videoWidth, innerHeight / video.videoHeight);
  return {
    x: innerWidth / 2 - (x - 0.5) * video.videoWidth * scale,
    y: innerHeight / 2 + (y - 0.5) * video.videoHeight * scale,
    scale: video.videoWidth * scale,
  };
}

function colorOf(id) {
  if (!handColors.has(id)) handColors.set(id, nextColor());
  return handColors.get(id);
}

function trackHands(now) {
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const aspect = video.videoWidth / video.videoHeight;
  const result = detector.update(readHands(video, now), now, aspect);
  hands = result.hands;
  if (hands.length > 0) searchingSince = now;
  for (const thrown of result.throws) {
    const at = toScreen(thrown.x, thrown.y);
    throwPaint(at.x, at.y, thrown.power, colorOf(thrown.id));
    handColors.set(thrown.id, nextColor());
    hasThrown = true;
  }
  for (const id of handColors.keys()) {
    if (!hands.some((hand) => hand.id === id)) handColors.delete(id);
  }
}

/** Dots on the fingertips, so players can see their hand was found. */
function drawFingertips(hand) {
  fx.fillStyle = colorOf(hand.id).base;
  fx.strokeStyle = '#fff';
  fx.lineWidth = 3;
  for (const tip of [4, 8, 12, 16, 20]) {
    const at = toScreen(hand.points[tip].x, hand.points[tip].y);
    fx.beginPath();
    fx.arc(at.x, at.y, Math.max(6, hand.size * at.scale * 0.09), 0, Math.PI * 2);
    fx.fill();
    fx.stroke();
  }
}

/** Paint gathering in the palm: it grows as the throw gets stronger. */
function drawLoadedHand(hand, now) {
  if (!hand.open || hand.load === 0) return;
  const at = toScreen(hand.x, hand.y);
  const color = colorOf(hand.id);
  const radius = hand.size * at.scale * (0.18 + 0.4 * hand.load);
  const wobble = paint.reducedMotion ? 0 : 0.06;

  fx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    const r = radius * (1 + wobble * Math.sin(angle * 3 + now / 160) + wobble * Math.sin(angle * 5 - now / 210));
    fx.lineTo(at.x + Math.cos(angle) * r, at.y + Math.sin(angle) * r);
  }
  fx.fillStyle = color.base;
  fx.globalAlpha = hand.ready ? 1 : 0.55;
  fx.fill();
  fx.beginPath();
  fx.arc(at.x, at.y, radius * 0.68, Math.PI * 1.08, Math.PI * 1.42);
  fx.strokeStyle = color.light;
  fx.lineWidth = radius * 0.14;
  fx.lineCap = 'round';
  fx.stroke();
  fx.globalAlpha = 1;
}

function setHint(text) {
  if (hint.textContent !== text) hint.textContent = text;
}

function updateHint() {
  if (mode === 'pointer') setHint(hasThrown ? '' : 'Click or tap anywhere to throw paint');
  if (mode !== 'camera') return;

  const stuck = hands.length === 0 && performance.now() - searchingSince > HELP_AFTER_MS;
  details.hidden = !stuck;
  if (stuck) {
    const { engine, width, height, brightness } = trackingDetails(video);
    setHint(
      brightness < DARK
        ? 'The picture is dark. Turn on a light and show your whole hand'
        : 'No hand found. Show your whole hand, an arm’s length away',
    );
    details.textContent = `Hand tracking passed its self-test on the ${engine}. Camera ${width} × ${height}, brightness ${brightness}%.`;
  } else if (hands.length === 0) setHint('Hold your palm up to the camera');
  else if (hasThrown) setHint('');
  else if (hands.some((hand) => hand.ready)) setHint('Now push your palm at the camera');
  else setHint('Spread your fingers');
}

function frame(now) {
  requestAnimationFrame(frame);
  const seconds = Math.min(0.1, (now - lastFrameAt) / 1000);
  lastFrameAt = now;

  if (mode === 'camera') trackHands(performance.now());
  fx.clearRect(0, 0, innerWidth, innerHeight);
  if (mode === 'camera') {
    for (const hand of hands) {
      drawFingertips(hand);
      drawLoadedHand(hand, now);
    }
  }
  paint.frame(performance.now(), seconds, fx);
  updateHint();
}

function resize() {
  const scale = Math.min(devicePixelRatio || 1, 2);
  fxCanvas.width = Math.round(innerWidth * scale);
  fxCanvas.height = Math.round(innerHeight * scale);
  fx.setTransform(scale, 0, 0, scale, 0, 0);
  paint.resize();
}

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  startButton.disabled = next === 'loading';
  startButton.textContent = next === 'loading' ? 'Starting camera' : 'Start camera';
}

function beginRound(next) {
  detector = new ThrowDetector();
  hands = [];
  handColors.clear();
  hasThrown = false;
  searchingSince = performance.now();
  lastVideoTime = -1;
  message.textContent = '';
  paint.clear();
  setMode(next);
}

/** The title is white on a white wall: paint is what makes it readable. */
function paintTitle() {
  paint.clear();
  const small = Math.min(innerWidth, innerHeight);
  for (const line of document.querySelectorAll('h1 span')) {
    const box = line.getBoundingClientRect();
    const count = Math.max(3, Math.ceil(box.width / (box.height * 0.8)));
    for (let i = 0; i < count; i++) {
      const x = box.left + (box.width * (i + 0.5)) / count;
      const y = box.top + box.height * (0.5 + (Math.random() - 0.5) * 0.15);
      const delay = paint.reducedMotion ? 0 : Math.random() * 700;
      const color = nextColor();
      setTimeout(() => {
        if (mode !== 'intro' && mode !== 'loading') return;
        paint.throwAt(x, y, Math.max(box.height * 0.95, small * 0.1), color, performance.now());
      }, delay);
    }
  }
}

function explain(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'The camera is blocked. Allow it from the icon in the address bar, then start again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera found. Plug one in and start again, or play with the mouse.';
    case 'NotReadableError':
      return 'Another app is using the camera. Close it, then start again.';
    case 'SecurityError':
      return 'The camera only works on https or localhost. Run npm start and open the address it prints.';
    case 'NotSupportedError':
      return 'Hand tracking does not work in this browser. In Chrome settings, under System, switch graphics acceleration on or off and restart, or try another browser.';
    default:
      return 'Hand tracking could not start. Reload the page, or play with the mouse.';
  }
}

function endRound(text = '') {
  stopCamera(video);
  hands = [];
  setHint('');
  details.hidden = true;
  setMode('intro');
  message.textContent = text;
  paintTitle();
  startButton.focus({ preventScroll: true });
}

startButton.addEventListener('click', async () => {
  unlockSound();
  message.textContent = '';
  setMode('loading');
  try {
    const stream = await startCamera(video);
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (mode === 'camera') endRound('The camera was disconnected. Plug it in and start again.');
    });
    beginRound('camera');
  } catch (error) {
    console.error(error);
    setMode('intro');
    message.textContent = explain(error);
  }
});

$('pointer').addEventListener('click', () => {
  unlockSound();
  beginRound('pointer');
});

$('wipe').addEventListener('click', () => paint.clear());
$('quit').addEventListener('click', () => endRound());
soundButton.addEventListener('click', () => {
  soundOn = !soundOn;
  soundButton.textContent = soundOn ? 'Mute' : 'Unmute';
});

fxCanvas.addEventListener('pointerdown', (event) => {
  if (mode === 'loading') return;
  throwPaint(event.clientX, event.clientY, 0.4 + Math.random() * 0.6, nextColor());
  if (mode === 'pointer') hasThrown = true;
});

addEventListener('resize', resize);
resize();
setMode('intro');
requestAnimationFrame(frame);
document.fonts.ready.then(() => {
  if (mode === 'intro') paintTitle();
});
