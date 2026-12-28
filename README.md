# Lowbeam

Live visuals for the music playing in your car. Prop up a phone or tablet, play music through the car, tap **Listen to the car**. It runs in the browser: no install, no account, no server.

## Using it

- **Tap** for controls, **swipe left or right** for another scene, **swipe up or down** for other colours.
- **Auto-change** moves to a new scene about every 40 seconds, on a beat.
- **Lean** tilts the picture as the car turns, using the motion sensor (phones and tablets).
- **Message** shows a QR code. Scan it, and your phone becomes a remote: type words that glow on the screen, send emoji reactions, change scene and colours.
- On a computer: arrow keys change scene, `c` changes colours, `f` is full screen.

Sound is analysed on the device. No audio is recorded or uploaded. Typed messages pass through free public MQTT relays (EMQX and HiveMQ) on a random code per screen, so don't type anything private.

**Best setup:** play music from one phone and run Lowbeam on another device. If one phone does both over Bluetooth, opening the microphone can pause the music or switch the car to call mode.

For passengers, or when parked. The visuals move and pulse, so skip them if flashing light affects you.

## Run it locally

    npx serve public

Browsers only allow the microphone on `https://` or `localhost`.

## Deploy on Render

New > Blueprint, pick this repo, Apply. `render.yaml` has the settings. (Or New > Static Site with publish directory `public` and no build command.)

## Code

| File | What it does |
| --- | --- |
| `public/audio.js` | Sound to 128 bands, road-noise removal, auto gain, beats |
| `public/scenes.js` | The eight scenes, the glow (GLSL) and colour sets. Add a scene here |
| `public/app.js` | Drawing, controls, start and stop |
| `public/sign.js`, `public/type.html` | Live messages from a phone |
| `public/sw.js` | Keeps it working without signal |

Fonts: Michroma and Barlow, SIL Open Font License.
