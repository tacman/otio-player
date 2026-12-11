/**
 * A map of U.S. counties with population dots that grow as a year counter steps through census decades.
 *
 * Counties are drawn grey; the named counties get a dot whose AREA is proportional to the count, so 21,147 →
 * 420,959 reads as twenty times bigger, not four hundred. There is no fill by value.
 *
 * Shapes come from us-atlas (TopoJSON, `objects.counties`, ids are 5-digit FIPS); counts from a county-population/1
 * file (`counties[FIPS].pop[year]`) or from each county's own `values`. Everything here is a pure function of the
 * data, the frame size and the time, so a frame renders the same in the player and the MP4.
 */
import {geoCentroid, geoConicEqualArea, geoContains, geoPath} from 'd3-geo';
import {feature} from 'topojson-client';
import type {Feature, FeatureCollection, Geometry} from 'geojson';
import type {GeometryCollection, Topology} from 'topojson-specification';

/** A county shown with a dot. `values` (year → count) wins over the data file; `label` over its name there. */
export type MapCounty = {fips: string; label?: string; values?: Record<string, number>; side?: 'left' | 'right'; perDot?: number};
/** A town or city marked as a point for orientation ("Washington"). */
export type MapPlace = {name: string; lon: number; lat: number};
export type MapSpec = {
  /** us-atlas counties TopoJSON. A `url` key, so a renderer's media base reaches it. */
  shapes: {url: string};
  /** county-population/1 JSON; optional when every county carries `values`. */
  data?: {url: string} | null;
  /** FIPS prefixes of the counties drawn: "51" is all of Virginia, "11001" one county. */
  area: string[];
  /**
   * `density` (the default): tiny dots scattered inside each named county, one per `perDot` people, filling it as
   * the count rises. `proportional`: one dot per county whose area is proportional to the count.
   */
  style?: 'density' | 'proportional' | null;
  /** People per dot in the density style; 1000 by default. A county's own `perDot` wins (a small county: 100). */
  perDot?: number | null;
  /** FIPS prefixes the frame is fitted to; the whole area when absent. */
  fit?: string[] | null;
  counties: MapCounty[];
  /** The census years the counter steps through, in order. */
  years: number[];
  /** When the counter leaves the first year and reaches the last, in seconds of the clip. */
  from?: number | null; to?: number | null;
  places?: MapPlace[] | null;
  /** Over the counter: "Population". */
  title?: string | null;
  /** Colour overrides, by CSS variable name without the leading dashes ("otio-map-dot": "#d9b071"). */
  palette?: Record<string, string> | null;
};
/** The county-population/1 file, as far as the map reads it. */
export type CountyPopulation = {counties: Record<string, {name: string; pop: Record<string, number>}>};

/** The film's dark palette, set as CSS variables on the map so the browser and the render agree. */
export const PALETTE: Record<string, string> = {
  'otio-map-bg': '#0f1317',
  'otio-map-land': '#262c33',
  'otio-map-edge': '#3b434c',
  'otio-map-context': '#1b2025',
  'otio-map-named': '#8d7b5c',
  'otio-map-dot': '#d9b071',
  'otio-map-dot-edge': '#fff3dc',
  'otio-map-text': '#fffaf1',
  'otio-map-muted': '#b9ae9b',
  'otio-map-place': '#e5dfd5',
};

/** Share of each decade's step the counter holds still before gliding to the next. */
export const HOLD = 0.35;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;

/** When the counter runs: by default from 1.5 s in to 2.5 s before the end, so the first and last years hold. */
export function timing(spec: Pick<MapSpec, 'from' | 'to'>, seconds: number): {from: number; to: number} {
  const from = spec.from ?? Math.min(1.5, seconds * 0.1);
  const to = spec.to ?? Math.max(from + 0.1, seconds - Math.min(2.5, seconds * 0.2));
  return {from, to: Math.max(from + 0.1, to)};
}

/**
 * Where the counter is at `t`: a position along `years` (0 is the first, n-1 the last; fractions are between two
 * censuses), and the year on screen, which flips when the dots are halfway to the next census.
 */
export function yearAt(years: number[], t: number, from: number, to: number): {pos: number; year: number; index: number} {
  const n = years.length;
  if (n < 2) return {pos: 0, year: years[0] ?? 0, index: 0};
  const p = clamp01((t - from) / (to - from)) * (n - 1);
  const k = Math.min(n - 2, Math.floor(p));
  const f = p - k;
  const pos = k + (f <= HOLD ? 0 : ease((f - HOLD) / (1 - HOLD)));
  const index = Math.round(pos);
  return {pos, year: years[index], index};
}

/** A county's count at a counter position, between two censuses by straight line; null before it existed. */
export function valueAt(series: Record<string, number>, years: number[], pos: number): number | null {
  const k = Math.max(0, Math.min(years.length - 1, Math.floor(pos)));
  const a = series[String(years[k])];
  const b = series[String(years[Math.min(years.length - 1, k + 1)])];
  if (a == null) return b == null || pos - k < 0.5 ? null : b;
  if (b == null) return a;
  return a + (b - a) * (pos - k);
}

/** Dot radius with area proportional to value: the largest count in the clip gets `max` pixels. */
export function radius(value: number, largest: number, max: number): number {
  return largest > 0 && value > 0 ? max * Math.sqrt(value / largest) : 0;
}

/** Each named county's counts by year, from its own values or the data file, and the name to show. */
export function series(spec: MapSpec, data: CountyPopulation | null): {fips: string; label: string; values: Record<string, number>; side?: 'left' | 'right'; perDot: number}[] {
  return spec.counties.map(c => {
    const row = data?.counties[c.fips];
    const perDot = c.perDot ?? spec.perDot ?? DEFAULT_PER_DOT;
    return {fips: c.fips, label: c.label ?? (row?.name ?? c.fips).replace(/ County$/, ''), values: c.values ?? row?.pop ?? {}, side: c.side, perDot: perDot > 0 ? perDot : DEFAULT_PER_DOT};
  });
}

/** People per dot when neither the map nor the county says. */
export const DEFAULT_PER_DOT = 1000;

/** How many dots a count fills: whole dots only, so a dot always stands for `perDot` people. */
export const dotsFor = (value: number | null, perDot: number) => value == null || value <= 0 ? 0 : Math.floor(value / perDot);

/** The most dots a county needs over the years shown: how many places to scatter for it. */
export function mostDots(row: {values: Record<string, number>; perDot: number}, years: number[]): number {
  return Math.max(0, ...years.map(y => dotsFor(row.values[String(y)] ?? null, row.perDot)));
}

/** A small seeded random generator (mulberry32), seeded from a string, so a county's dots never move. */
export function random(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The largest count any named county reaches in the years shown: the size of the biggest dot. */
export function largest(rows: {values: Record<string, number>}[], years: number[]): number {
  return Math.max(0, ...rows.flatMap(r => years.map(y => r.values[String(y)] ?? 0)));
}

const inArea = (id: string, prefixes: string[]) => prefixes.some(p => id.startsWith(p));

export type MapFrame = {
  /** Every county drawn: its SVG path and whether it is one of the named ones. */
  shapes: {id: string; d: string; named: boolean; context: boolean}[];
  /** Named counties' centres in frame pixels. */
  centres: Record<string, [number, number]>;
  places: {name: string; x: number; y: number}[];
  /** Named counties' bounds in frame pixels, [[left, top], [right, bottom]]: density labels sit beside them. */
  boxes: Record<string, [[number, number], [number, number]]>;
  /** Dot-density places by county, in the order dots appear: the first n are the county's n dots. */
  dots: Record<string, [number, number][]>;
};

/**
 * The counties projected into a W × H frame: an equal-area conic centred on the fitted counties, fitted with a
 * margin; `top` keeps clear of the counter. Counties outside `fit` but inside `area` are drawn as context.
 */
export function project(topology: Topology, spec: MapSpec, W: number, H: number, margin = {top: 0.14, right: 0.06, bottom: 0.1, left: 0.06},
  dotCounts: Record<string, number> = {}, dotRadius = 1.6): MapFrame {
  const all = feature(topology, topology.objects.counties as GeometryCollection) as unknown as FeatureCollection<Geometry>;
  const id = (f: Feature) => String(f.id ?? '').padStart(5, '0');
  const drawn = all.features.filter(f => inArea(id(f), spec.area));
  const fitted = spec.fit?.length ? drawn.filter(f => inArea(id(f), spec.fit!)) : drawn;
  const target: FeatureCollection<Geometry> = {type: 'FeatureCollection', features: fitted.length ? fitted : drawn};
  const [lon, lat] = geoCentroid(target);
  const projection = geoConicEqualArea().parallels([lat - 3, lat + 3]).rotate([-lon, 0]).center([0, lat])
    .fitExtent([[W * margin.left, H * margin.top], [W * (1 - margin.right), H * (1 - margin.bottom)]], target);
  const path = geoPath(projection);
  const named = new Set(spec.counties.map(c => c.fips));
  const fitIds = new Set(target.features.map(id));
  const centres: Record<string, [number, number]> = {};
  const dots: Record<string, [number, number][]> = {};
  const boxes: Record<string, [[number, number], [number, number]]> = {};
  const shapes = drawn.map(f => {
    const fips = id(f);
    if (named.has(fips)) {
      centres[fips] = path.centroid(f) as [number, number];
      boxes[fips] = path.bounds(f) as [[number, number], [number, number]];
    }
    if (named.has(fips) && dotCounts[fips] > 0) dots[fips] = scatter(f, projection, path.bounds(f), dotCounts[fips], dotRadius, fips);
    return {id: fips, d: path(f) ?? '', named: named.has(fips), context: !fitIds.has(fips)};
  });
  const places = (spec.places ?? []).map(p => {
    const xy = projection([p.lon, p.lat]);
    return xy ? {name: p.name, x: xy[0], y: xy[1]} : null;
  }).filter((p): p is {name: string; x: number; y: number} => p !== null);
  return {shapes, centres, places, dots, boxes};
}

/**
 * `n` places inside a county, by seeded rejection sampling in frame pixels: a place is kept only when the dot drawn
 * there, its whole radius, lies inside the boundary. Uniform on screen, which with an equal-area projection is
 * uniform on the ground. The same county always gets the same places, in the same order.
 */
export function scatter(f: Feature<Geometry>, projection: {invert?: ((p: [number, number]) => [number, number] | null) | null}, bounds: [[number, number], [number, number]], n: number, r: number, seed: string): [number, number][] {
  const rand = random(seed);
  const [[x0, y0], [x1, y1]] = bounds;
  const inside = (x: number, y: number) => {
    const p = projection.invert?.([x, y]);
    return !!p && geoContains(f, p);
  };
  const edge = r + 0.5;
  const out: [number, number][] = [];
  for (let tries = 0; out.length < n && tries < n * 400; tries++) {
    const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
    if (inside(x, y) && inside(x - edge, y) && inside(x + edge, y) && inside(x, y - edge) && inside(x, y + edge)) out.push([x, y]);
  }
  return out;
}

/** Which side of its dot a county's label goes: away from the other named counties, unless the spec says. */
export function labelSide(fips: string, centres: Record<string, [number, number]>, side?: 'left' | 'right'): 'left' | 'right' {
  if (side) return side;
  const others = Object.entries(centres).filter(([k]) => k !== fips).map(([, c]) => c[0]);
  if (!others.length) return 'right';
  const mean = others.reduce((a, b) => a + b, 0) / others.length;
  return centres[fips][0] < mean ? 'left' : 'right';
}

/** A count as printed: 420,959. */
export const count = (n: number) => Math.round(n).toLocaleString('en-US');
