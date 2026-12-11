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

## Layouts

A clip's `layout` picks how it is drawn: `editorial`, `lower-third` (a picture with a Ken Burns move and a
small source line), `title`, `credits`, `chat`, `clipping` (a newspaper page: camera moves, quote highlight and
pull quote) and `map`.

A `map` clip draws U.S. counties and a year counter stepping through the census years. In the default `density`
style each named county fills with tiny dots, one per `perDot` people (1000 by default; a county may set its own),
placed by seeded rejection sampling inside the boundary, so every render and scrub shows the same dots; a rising
count adds dots and a falling one removes the newest. The `proportional` style draws one dot per county with its
**area** proportional to the count. No colour fill by value.

```json
{"layout": "map", "map": {
  "shapes": {"url": "/maps/us-counties-10m.json"},
  "data": {"url": "/maps/census/counties-51.json"},
  "area": ["51", "24", "11"], "fit": ["51"],
  "style": "density", "perDot": 1000,
  "counties": [{"fips": "51157", "perDot": 100}, {"fips": "51107", "side": "right"}],
  "years": [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020],
  "places": [{"name": "Washington", "lon": -77.0365, "lat": 38.8977}],
  "from": 1.5, "to": 12
}}
```

`shapes` is [us-atlas](https://github.com/topojson/us-atlas) counties TopoJSON (ids are 5-digit FIPS); `data` is
`{"counties": {"51157": {"name": "Rappahannock County", "pop": {"1950": 6112}}}}`, or give each county its own
`values`. Colours are CSS variables (`--otio-map-bg`, `--otio-map-land`, `--otio-map-dot`, …) set on the map from
the film's dark palette, overridable with `palette`, so the player and the render agree. `otio-render` fetches a
map's JSON itself and passes it inline, so the media server needs no CORS headers; site-relative map URLs
(`/maps/…`) are read from `--public=<the site's public dir>` or fetched from `--base=<site url>`.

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
