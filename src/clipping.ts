/**
 * Camera for a newspaper clipping scene: the whole article, then its headline, then the quote, with the
 * whole quote marked at once and lifted out as a pull quote.
 *
 * Coordinates are pixels of the clipping image; times are seconds from the start of the clip.
 * Everything here is a pure function of time, so a frame renders the same in the player and the MP4.
 */

/** x, y, width, height in clipping-image pixels. */
export type Box = [number, number, number, number];
/** A quote line: its box, and when the narrator starts and finishes reading it. */
export type QuoteLine = {box: Box; start: number; end: number};
/** Someone quoted in their own voice: their words and credit, with a portrait if there is one, while they speak. */
export type Speaker = {quote: string; attribution: string; portrait: string | null; at: number; end: number};
export type Clipping = {
  width: number; height: number;
  headline: Box[]; headlineAt: number | null;
  lines: QuoteLine[]; quote: string; pullAt: number; attribution: string;
  speaker?: Speaker | null;
};
/** Point of the image at the frame's focus (x, y), the frame point it sits on (cx, cy), and scale. */
export type Camera = {x: number; y: number; cx: number; cy: number; s: number};

/** Shortest and longest camera move, in seconds. A move arrives as the words it shows are spoken, and uses the
 * whole lead-in up to the longest, so the page never sits still and then lurches. */
export const GLIDE = 2.2;
export const MAX_GLIDE = 6;

export function union(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map(b => b[0])), y0 = Math.min(...boxes.map(b => b[1]));
  const x1 = Math.max(...boxes.map(b => b[0] + b[2])), y1 = Math.max(...boxes.map(b => b[1] + b[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

/** The three framings, for a frame of W × H. */
export function shots(c: Clipping, W: number, H: number): {article: Camera; headline: Camera | null; quote: Camera} {
  // The opening shot fills nearly the whole width, top of the page first, so the headline reads at once (a short,
  // wide page is centred instead). Capped, so a narrow column is not blown up past its scan's resolution.
  const fit = Math.min(0.92 * W / c.width, 1.5);
  const article = {x: c.width / 2, y: Math.min(c.height / 2, 0.46 * H / fit), cx: W / 2, cy: H / 2, s: fit};
  let headline: Camera | null = null;
  // The opening shot already reads a headline at the top of the page: punching in on it again only crops it.
  if (c.headline.length && union(c.headline)[1] + union(c.headline)[3] > (article.y + 0.5 * H / fit)) {
    const [x, y, w, h] = union(c.headline);
    // Never wider than the frame: on a wide, short clipping a big zoom cuts off the lines below the headline.
    headline = {x: x + w / 2, y: y + h / 2, cx: W / 2, cy: 0.42 * H, s: Math.min(0.82 * W / w, 1.6, 0.95 * W / c.width)};
  }
  // The article sits in the left half, centred on the quote, leaving the right for the pull quote.
  const [x, y, w, h] = c.lines.length ? union(c.lines.map(l => l.box)) : [0, 0, c.width, c.height];
  const quote = {x: x + w / 2, y: y + h / 2, cx: 0.29 * W, cy: H / 2, s: Math.min(1, 0.54 * W / c.width)};
  return {article, headline, quote};
}

// Sine in-out: soft at both ends and no steep middle, which a cubic gives a long move.
const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** Moves between framings: focus and frame point move together, scale geometrically, so the camera glides straight. */
export function between(a: Camera, b: Camera, k: number): Camera {
  const e = ease(Math.max(0, Math.min(1, k)));
  const mix = (p: number, q: number) => p + (q - p) * e;
  return {x: mix(a.x, b.x), y: mix(a.y, b.y), cx: mix(a.cx, b.cx), cy: mix(a.cy, b.cy), s: a.s * Math.pow(b.s / a.s, e)};
}

/** The camera at time t. Each move ends when its words are spoken, starting no earlier than the last one ended. */
export function cameraAt(c: Clipping, W: number, H: number, t: number): Camera {
  const {article, headline, quote} = shots(c, W, H);
  const stops: {at: number; cam: Camera}[] = [];
  if (headline && c.headlineAt !== null) stops.push({at: c.headlineAt, cam: headline});
  if (c.lines.length) stops.push({at: c.lines[0].start, cam: quote});
  let cam = article, free = 0.3;
  for (const stop of stops) {
    const start = Math.max(free, Math.min(stop.at - GLIDE, Math.max(free, stop.at - MAX_GLIDE)));
    const end = Math.max(start + 0.8, stop.at);
    if (t < start) return cam;
    if (t < end) return between(cam, stop.cam, (t - start) / (end - start));
    cam = stop.cam;
    free = end + 0.4;
  }
  return cam;
}

/** Seconds the whole quote takes to light up, all lines together. */
export const MARK = 0.6;

/** How strongly the quote is marked at time t, 0–1: every line at once as the narrator reaches it, not word by word. */
export function marked(c: Clipping, t: number): number {
  if (!c.lines.length) return 0;
  return Math.max(0, Math.min(1, (t - c.lines[0].start) / MARK));
}

/** When the pull quote appears: as the quote is marked, not after it has been read out; a speaker's, as they speak. */
export function pullAt(c: Clipping): number {
  const start = c.lines.length ? c.lines[0].start + MARK : c.pullAt;
  return c.speaker ? c.speaker.at : Math.min(c.pullAt, start);
}

/** The CSS transform that puts the camera's focus on its frame point (transform-origin 0 0). */
export function transform(cam: Camera): string {
  return `translate(${cam.cx - cam.s * cam.x}px, ${cam.cy - cam.s * cam.y}px) scale(${cam.s})`;
}

/** What the pull-quote panel shows: the speaker's own words once they speak, else the clipping's quote. */
export function pullQuote(c: Clipping): {quote: string; attribution: string; portrait: string | null} {
  return c.speaker ? {quote: c.speaker.quote, attribution: c.speaker.attribution, portrait: c.speaker.portrait} : {quote: c.quote, attribution: c.attribution, portrait: null};
}
