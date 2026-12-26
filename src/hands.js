// Camera and hand tracking. Every file is served with the game, and frames are
// processed in this tab: no video is sent anywhere.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.js';
import { readHand } from './gesture.js';
import { FrameReader, ViewPicker, toFrame } from './view.js';

const asset = (name) => new URL(`../vendor/mediapipe/${name}`, import.meta.url).href;

// Lower than the default 0.5, which misses hands in dim or blurry video.
const CONFIDENCE = 0.3;

let landmarker;
let engine = '';
let picker = new ViewPicker();
const reader = new FrameReader();

function createLandmarker(delegate) {
  const files = {
    wasmLoaderPath: asset('vision_wasm_internal.js'),
    wasmBinaryPath: asset('vision_wasm_internal.wasm'),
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

/**
 * Load the tracker and prove it works on a photo of a hand. Some graphics
 * drivers run it but never find anything, without reporting an error.
 */
async function loadLandmarker() {
  const photo = new Image();
  photo.src = asset('hand-test.jpg');
  await photo.decode();

  for (const delegate of ['GPU', 'CPU']) {
    let candidate;
    try {
      candidate = await createLandmarker(delegate);
      const { width, height } = photo;
      const { landmarks } = candidate.detectForVideo(reader.read(photo, width, height), performance.now());
      if (landmarks.some((points) => readHand(points, width / height).open)) {
        // Show it an empty picture so it forgets the photo.
        candidate.detectForVideo(new ImageData(width, height), performance.now() + 1);
        engine = delegate;
        return candidate;
      }
      console.warn(`${delegate} hand tracking failed its self-test.`);
    } catch (error) {
      console.warn(`${delegate} hand tracking is unavailable.`, error);
    }
    candidate?.close();
  }
  throw new DOMException('Hand tracking failed its self-test', 'NotSupportedError');
}

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Camera needs https or localhost', 'SecurityError');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  });
  try {
    video.srcObject = stream;
    await video.play();
    landmarker ??= await loadLandmarker();
    picker = new ViewPicker();
  } catch (error) {
    stopCamera(video);
    throw error;
  }
  return stream;
}

export function stopCamera(video) {
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}

/** Read the hands in the current video frame. */
export function readHands(video, now) {
  const { videoWidth: width, videoHeight: height } = video;
  const view = picker.current;
  const { landmarks } = landmarker.detectForVideo(reader.read(video, width, height, view), now);
  const readings = landmarks.map((points) =>
    readHand(points.map((point) => toFrame(view, point)), width / height),
  );
  picker.update(readings.map((reading) => reading.size));
  return readings;
}

/** What the tracker is working with, for when it finds nothing. */
export function trackingDetails(video) {
  return {
    engine,
    width: video.videoWidth,
    height: video.videoHeight,
    brightness: Math.round((reader.brightness / 255) * 100),
  };
}
