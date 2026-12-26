// Camera and hand tracking. Every file is served with the game, and frames are
// processed in this tab: no video is sent anywhere.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.js';
import { readHand } from './gesture.js';

const asset = (name) => new URL(`../vendor/mediapipe/${name}`, import.meta.url).href;

let landmarker;

async function loadLandmarker() {
  const files = {
    wasmLoaderPath: asset('vision_wasm_internal.js'),
    wasmBinaryPath: asset('vision_wasm_internal.wasm'),
  };
  const create = (delegate) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: asset('hand_landmarker.task'), delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    });
  try {
    return await create('GPU');
  } catch (error) {
    console.warn('GPU hand tracking is unavailable, using the CPU.', error);
    return create('CPU');
  }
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
  const { landmarks, handedness } = landmarker.detectForVideo(video, now);
  return landmarks.map((points, i) => readHand(points, handedness[i][0].categoryName, aspect));
}
