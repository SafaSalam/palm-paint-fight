// Camera and hand tracking. Every file is served with the game, and frames are
// processed in this tab: no video is sent anywhere.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.js';
import { readHand } from './gesture.js';

const asset = (name) => new URL(`../vendor/mediapipe/${name}`, import.meta.url).href;

// Lower than the default 0.5, which misses hands in dim or blurry video.
const CONFIDENCE = 0.3;

let landmarker;
let usingGpu = false;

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

async function loadLandmarker() {
  try {
    const created = await createLandmarker('GPU');
    usingGpu = true;
    return created;
  } catch (error) {
    console.warn('GPU hand tracking is unavailable, using the CPU.', error);
    return createLandmarker('CPU');
  }
}

/**
 * Some graphics drivers run the tracker but never find a hand, without any
 * error. Swap to the CPU, which is slower but dependable.
 */
export async function switchToCpu() {
  if (!usingGpu) return;
  usingGpu = false;
  const old = landmarker;
  landmarker = await createLandmarker('CPU');
  old.close();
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
  const aspect = video.videoWidth / video.videoHeight;
  const { landmarks } = landmarker.detectForVideo(video, now);
  return landmarks.map((points) => readHand(points, aspect));
}
