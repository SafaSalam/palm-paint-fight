// Runs hand tracking off the main thread, so a slow search never freezes the
// picture. Receives video frames and answers with the hands in them.
import { HandLandmarker } from '../vendor/mediapipe/vision_bundle.js';
import { readHand } from './gesture.js';
import { FrameReader, ViewPicker, toFrame } from './view.js';

const asset = (name) => new URL(`../vendor/mediapipe/${name}`, import.meta.url).href;

// Lower than the default 0.5, which misses hands in dim or blurry video.
const CONFIDENCE = 0.3;

const reader = new FrameReader();
let picker = new ViewPicker();
let landmarker;
let engine = '';

function createLandmarker(delegate) {
  const files = {
    wasmLoaderPath: asset('vision_wasm_module_internal.js'),
    wasmBinaryPath: asset('vision_wasm_module_internal.wasm'),
  };
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: asset('hand_landmarker.task'), delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: CONFIDENCE,
    minHandPresenceConfidence: CONFIDENCE,
    minTrackingConfidence: CONFIDENCE,
  });
}

function detect(tracker, image, view) {
  const { width, height } = image;
  const frame = reader.read(image, width, height, view);
  const { landmarks, worldLandmarks } = tracker.detectForVideo(frame, performance.now());
  return landmarks.map((points, i) =>
    readHand(points.map((point) => toFrame(view, point)), worldLandmarks[i], width / height),
  );
}

/**
 * Load the tracker and prove it works on a photo of a hand. Some graphics
 * drivers run it but never find anything, without reporting an error.
 */
async function load() {
  const response = await fetch(asset('hand-test.jpg'));
  const photo = await createImageBitmap(await response.blob());

  for (const delegate of ['GPU', 'CPU']) {
    let candidate;
    try {
      candidate = await createLandmarker(delegate);
      if (detect(candidate, photo, picker.current).length > 0) {
        // Show it an empty picture so it forgets the photo.
        candidate.detectForVideo(new ImageData(photo.width, photo.height), performance.now() + 1);
        landmarker = candidate;
        engine = delegate;
        return;
      }
      console.warn(`${delegate} hand tracking failed its self-test.`);
    } catch (error) {
      console.warn(`${delegate} hand tracking is unavailable.`, error);
    }
    candidate?.close();
  }
  throw new Error('Hand tracking failed its self-test');
}

self.addEventListener('message', async ({ data }) => {
  try {
    if (data.type === 'load') {
      if (!landmarker) await load();
      picker = new ViewPicker();
      self.postMessage({ type: 'ready' });
      return;
    }
    const { image, at } = data;
    const readings = detect(landmarker, image, picker.current);
    image.close();
    picker.update(readings.map((reading) => reading.size));
    self.postMessage({ type: 'hands', readings, at, engine, brightness: reader.brightness / 255 });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  }
});
