import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {count, dotsFor, HOLD, labelSide, largest, mostDots, project, radius, series, timing, valueAt, yearAt} from './map.ts';

const years = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const data = {counties: {
  '51157': {name: 'Rappahannock County', pop: {1950: 6112, 1960: 5368, 1970: 5199, 1980: 6093, 1990: 6622, 2000: 6983, 2010: 7373, 2020: 7348}},
  '51107': {name: 'Loudoun County', pop: {1950: 21147, 1960: 24549, 1970: 37150, 1980: 57427, 1990: 86129, 2000: 169599, 2010: 312311, 2020: 420959}},
}};
const spec = {shapes: {url: 'x'}, area: ['51', '11', '24'], fit: ['51'], counties: [{fips: '51157'}, {fips: '51107'}], years,
  places: [{name: 'Washington', lon: -77.0365, lat: 38.8977}]};

test('the counter holds the first year, steps through each census, and holds the last', () => {
  assert.deepEqual(yearAt(years, 0, 1, 15), {pos: 0, year: 1950, index: 0});
  assert.equal(yearAt(years, 15, 1, 15).year, 2020);
  assert.equal(yearAt(years, 40, 1, 15).pos, 7);
  // Each decade's step: hold, then glide; the year flips when the dots are halfway.
  const step = 14 / 7;
  assert.equal(yearAt(years, 1 + step * HOLD * 0.9, 1, 15).pos, 0);
  assert.equal(yearAt(years, 1 + step * 0.99, 1, 15).year, 1960);
  for (let t = 0; t < 16; t += 0.1) assert.ok(yearAt(years, t + 0.1, 1, 15).pos >= yearAt(years, t, 1, 15).pos, 'never runs backwards');
});

test('default timing leaves the first and last years on screen', () => {
  assert.deepEqual(timing({}, 20), {from: 1.5, to: 17.5});
  assert.deepEqual(timing({from: 3, to: 12}, 20), {from: 3, to: 12});
  const short = timing({}, 4);
  assert.ok(short.from < short.to && short.to < 4);
});

test('values move in a straight line between censuses; a county not yet formed has none', () => {
  assert.equal(valueAt(data.counties['51107'].pop, years, 0), 21147);
  assert.equal(valueAt(data.counties['51107'].pop, years, 7), 420959);
  assert.equal(valueAt(data.counties['51107'].pop, years, 6.5), (312311 + 420959) / 2);
  assert.equal(valueAt({2000: 10}, years, 1), null);
  assert.equal(valueAt({2000: 10}, years, 4.6), 10);
});

test('dot area, not radius, is proportional to the count', () => {
  const big = radius(420959, 420959, 80), small = radius(21147, 420959, 80);
  assert.equal(big, 80);
  assert.ok(Math.abs((big * big) / (small * small) - 420959 / 21147) < 1e-9);
  assert.equal(radius(0, 100, 80), 0);
});

test('names and counts come from the data file unless the script gives its own', () => {
  const rows = series({...spec, counties: [{fips: '51157'}, {fips: '51107', label: 'Loudoun Co.', values: {1950: 1}}]}, data);
  assert.deepEqual(rows.map(r => r.label), ['Rappahannock', 'Loudoun Co.']);
  assert.deepEqual(rows[1].values, {1950: 1});
  assert.equal(largest(series(spec, data), years), 420959);
  assert.equal(count(420959), '420,959');
});

test('Virginia fits the frame; Loudoun is north-east of Rappahannock, Washington east of Loudoun', () => {
  const topology = JSON.parse(readFileSync(new URL('../node_modules/us-atlas/counties-10m.json', import.meta.url), 'utf8'));
  const frame = project(topology, spec, 1280, 720);
  const virginia = frame.shapes.filter(s => !s.context);
  assert.ok(virginia.length > 120 && virginia.every(s => s.id.startsWith('51')));
  assert.ok(frame.shapes.some(s => s.id === '11001' && s.context), 'DC is drawn as context');
  assert.deepEqual(frame.shapes.filter(s => s.named).map(s => s.id).sort(), ['51107', '51157']);
  const [rx, ry] = frame.centres['51157'], [lx, ly] = frame.centres['51107'];
  assert.ok(lx > rx && ly < ry);
  const dc = frame.places[0];
  assert.ok(dc.x > lx && dc.x < 1280 && dc.y > 0);
  for (const [x, y] of Object.values(frame.centres)) assert.ok(x > 0 && x < 1280 && y > 0 && y < 720);
  assert.equal(labelSide('51157', frame.centres), 'left');
  assert.equal(labelSide('51107', frame.centres), 'right');
  assert.equal(labelSide('51107', frame.centres, 'left'), 'left');
});

/** Rings of an SVG path from d3-geo (M…L…Z), for an independent point-in-polygon check. */
function rings(d) {
  return d.split('M').filter(Boolean).map(part => part.replace(/Z/g, '').split('L').map(pt => pt.split(',').map(Number)));
}
function inPath(d, x, y) {
  let inside = false;
  for (const ring of rings(d)) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

test('density dots: one per perDot people, a county may set its own, whole dots only', () => {
  const rows = series({...spec, perDot: 1000, counties: [{fips: '51157', perDot: 100}, {fips: '51107'}]}, data);
  assert.deepEqual(rows.map(r => r.perDot), [100, 1000]);
  assert.equal(mostDots(rows[0], years), 73);
  assert.equal(mostDots(rows[1], years), 420);
  assert.equal(dotsFor(21147, 1000), 21);
  assert.equal(dotsFor(null, 1000), 0);
  assert.equal(series(spec, data)[0].perDot, 1000, 'default');
});

test('density dots fall inside their county, the same every time, and grow by adding to the end', () => {
  const topology = JSON.parse(readFileSync(new URL('../node_modules/us-atlas/counties-10m.json', import.meta.url), 'utf8'));
  const a = project(topology, spec, 1280, 720, undefined, {'51157': 73, '51107': 420});
  const b = project(topology, spec, 1280, 720, undefined, {'51157': 73, '51107': 420});
  assert.deepEqual(a.dots, b.dots, 'seeded: same places on every render');
  assert.equal(a.dots['51157'].length, 73);
  assert.equal(a.dots['51107'].length, 420);
  for (const fips of ['51157', '51107']) {
    const d = a.shapes.find(s => s.id === fips).d;
    for (const [x, y] of a.dots[fips]) for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) assert.ok(inPath(d, x + dx, y + dy), `${fips} dot at ${x},${y} is inside`);
  }
  const fewer = project(topology, spec, 1280, 720, undefined, {'51107': 21});
  assert.deepEqual(fewer.dots['51107'], a.dots['51107'].slice(0, 21), 'the first dots are always the same ones');
});
