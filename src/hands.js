// Camera and hand tracking. Every file is served with the game, and frames are
// processed in this browser: no video is sent anywhere.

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

/** Sends frames to the tracking worker, one at a time and always the newest. */
export class HandTracker {
  #worker;
  #busy = false;
  #lastVideoTime = -1;
  #round = 0;

  /** Load the tracker, or get it ready for a new round. */
  start() {
    this.#round++;
    this.#busy = false;
    this.#lastVideoTime = -1;
    this.#worker ??= new Worker(new URL('./tracker-worker.js', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      const fail = () => {
        this.#worker?.terminate();
        this.#worker = undefined;
        reject(new DOMException('Hand tracking could not start', 'NotSupportedError'));
      };
      this.#worker.onerror = fail;
      this.#worker.onmessage = ({ data }) => {
        if (data.type === 'ready') resolve();
        else if (data.type === 'error') fail();
      };
      this.#worker.postMessage({ type: 'load' });
    });
  }

  stop() {
    this.#round++;
  }

  /** Track the current video frame, unless it is old or one is in progress. */
  async track(video, onResult, onError) {
    if (this.#busy || video.readyState < 2 || video.currentTime === this.#lastVideoTime) return;
    this.#busy = true;
    this.#lastVideoTime = video.currentTime;
    const round = this.#round;
    const at = performance.now();
    try {
      const image = await createImageBitmap(video);
      if (round !== this.#round) {
        image.close();
        return;
      }
      this.#worker.onmessage = ({ data }) => {
        if (round !== this.#round) return;
        this.#busy = false;
        if (data.type === 'error') onError(new Error(data.message));
        else onResult(data);
      };
      this.#worker.postMessage({ type: 'frame', image, at }, [image]);
    } catch (error) {
      if (round === this.#round) onError(error);
    }
  }
}
