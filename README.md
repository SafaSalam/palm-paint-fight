# Palm Paint Fight

Throw paint at your screen by pushing your palm toward the webcam.

## Play

Play it at https://safasalam.github.io/palm-paint-fight/ with a webcam.

## Run it yourself

You need [Node.js](https://nodejs.org) 20 or newer and a webcam. There is nothing to install.

```bash
npm start
```

Open http://localhost:8000 and choose **Start camera**.

## How to throw

1. Hold up an open hand. Dots on your fingertips show it was found, and paint gathers in your palm.
2. Push your palm at the camera to throw it.
3. Pull back and go again. Hold longer for a bigger splat.

It follows two hands, so use both or bring a friend. No camera? Choose **Play with the mouse**.

Hand tracking runs in the browser and all its files are in this repo. Your video stays on your device.

## Change how it feels

- `TUNING` in `src/gesture.js`: lower `pushGrowth` if throws are hard to trigger, raise it if they happen by accident.
- `COLORS` in `src/paint.js`: the paint colours.
- `splatRadius` in `src/main.js`: the splat size.

## Code

| File | Job |
| --- | --- |
| `src/hands.js` | Camera and hand tracking |
| `src/view.js` | Brightens and zooms frames so hands are easier to find |
| `src/gesture.js` | Decides when a palm is loaded and when it throws |
| `src/paint.js` | Splats and drips |
| `src/sound.js` | Splat sound |
| `src/main.js` | Connects it all to the page |

Run the tests with `npm test`.

`vendor/` holds [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0, including the hand photo used for the self-test) and the Bagel Fat One and Onest fonts (SIL OFL 1.1), with their licences.
