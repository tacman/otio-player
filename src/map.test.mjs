import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {count, HOLD, labelSide, largest, project, radius, series, timing, valueAt, yearAt} from './map.ts';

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
