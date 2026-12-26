// A wet slap made from filtered noise, so there are no audio files to load.
let context;

/** Browsers only allow sound after a click, so call this from one. */
export function unlockSound() {
  if (!window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume().catch(() => {});
}

export function playSplat(power) {
  if (context?.state !== 'running') return;
  const length = 0.16 + power * 0.16;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3;
  }

  const now = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 7;
  filter.frequency.setValueAtTime(2400 - power * 900, now);
  filter.frequency.exponentialRampToValueAtTime(160, now + length);
  const gain = context.createGain();
  gain.gain.value = 0.3 + power * 0.3;
  source.connect(filter).connect(gain).connect(context.destination);
  source.start();
}
