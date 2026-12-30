# Palm Paint Fight

[![Play](https://img.shields.io/badge/Play-2EA44F)](https://safasalam.github.io/palm-paint-fight/)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![MediaPipe](https://img.shields.io/badge/MediaPipe-0097A7?logo=mediapipe&logoColor=white)
![HTML Canvas](https://img.shields.io/badge/HTML%20Canvas-E34F26?logo=html5&logoColor=white)

Throw paint at your screen by showing your palm to the webcam.

| Start screen | After a few throws |
| --- | --- |
| ![Start screen](docs/screenshots/title.jpg) | ![After a few throws](docs/screenshots/splats.jpg) |

## Play

Play it at https://safasalam.github.io/palm-paint-fight/ with a webcam.

## Run it yourself

You need [Node.js](https://nodejs.org) 20 or newer and a webcam. There is nothing to install.

```bash
npm start
```

Open http://localhost:8000 and choose **Start camera**.

## How to throw

1. Show an open palm to the camera. Dots on your fingertips show your hand was found, and the paint flies.
2. Close your hand, then open it to throw again. Pushing an open hand at the camera works too.
3. Wait longer between throws for a bigger splat. It lands on your hand, or right beside it if that spot was just painted.

It follows two hands, so use both or bring a friend. No camera? Choose **Play with the mouse**.

Hand tracking runs in the browser and all its files are in this repo. Your video stays on your device.

## Change how it feels

- `TUNING` in `src/gesture.js`: raise `closeBy` if it throws by accident, and lower `pushGrowth` to make pushing easier.
- `COLORS` in `src/paint.js`: the paint colours.
- `splatRadius` in `src/main.js`: the splat size.

## Code

| File | Job |
| --- | --- |
| `src/hands.js` | Camera, and sending frames to the worker |
| `src/tracker-worker.js` | Finds hands in the background |
| `src/view.js` | Brightens and zooms frames so hands are easier to find |
| `src/gesture.js` | Decides when a hand throws |
| `src/aim.js` | Decides where a splat lands |
| `src/paint.js` | Splats and drips |
| `src/sound.js` | Splat sound |
| `src/main.js` | Connects it all to the page |

Run the tests with `npm test`.

`vendor/` holds [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0, including the hand photo used for the self-test) and the Bagel Fat One and Onest fonts (SIL OFL 1.1), with their licences.
