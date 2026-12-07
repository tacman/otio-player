# @tacman1123/otio-player

A browser player for OpenTimelineIO playback projections: photos with Ken Burns motion,
narration audio, captions (CC button, also in fullscreen) and a speed menu (0.75x to 2x).
Built on [Remotion](https://www.remotion.dev/)'s Player and shipped as one prebuilt ES module,
so a page loads it with an import map: no bundler and no Node on the server.

The projection JSON comes from `survos/otio-bundle` (`RemotionProjector::project()`), but any
producer of the same shape works.

## Use

With Symfony AssetMapper:

```bash
php bin/console importmap:require @tacman1123/otio-player
```

```js
import {mountOtioPlayer, PLAYBACK_RATES} from '@tacman1123/otio-player';

const player = mountOtioPlayer(document.getElementById('player'), projection);
// player.play(), player.pause(), player.seekTo(frame), player.unmount()
```

The element emits `otio:frame`, `otio:play`, `otio:pause` and `otio:captions` DOM events.

## Render to MP4

The same composition renders to video on a workstation with Node 20+:

```bash
npm install -g @tacman1123/otio-player
otio-render playback.json out.mp4 [--captions] [--scale=1.5] [--still=thumb.jpg]
```

Captions are off by default (publish them as a separate caption track). On macOS the installed
Google Chrome is used, because Remotion's downloaded headless shell crashes on macOS 27; override
with `--browser=<path>` or `REMOTION_BROWSER`.

## Develop

```bash
npm ci
npm run typecheck && npm test && npm run build
```

`npm publish` runs all three first (`prepublishOnly`). `dist/` is built, not committed.

## Licenses

Our code is MIT. The build bundles React and Remotion, which keep their own licenses (notices in
`dist/player.js.LEGAL.txt`); review Remotion's license for your use.
