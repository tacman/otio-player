import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cameraAt, marked, pullAt, shots, between, pullQuote, MARK} from './clipping.ts';

const clip = {
  width: 947, height: 853,
  headline: [[80, 48, 848, 50], [28, 104, 222, 54]], headlineAt: 5.9,
  lines: [{box: [510, 493, 404, 49], start: 14.4, end: 15.6}, {box: [28, 553, 884, 49], start: 15.6, end: 18.9}],
  quote: 'Two boats already up for this river', pullAt: 19.4, attribution: 'Des Moines Courier, March 3, 1853',
};

test('a headline the opening shot already reads gets no punch-in: article, then the quote', () => {
  const {article, headline, quote} = shots(clip, 1280, 720);
  assert.equal(headline, null);
  assert.deepEqual(cameraAt(clip, 1280, 720, 5.9), article);
  assert.deepEqual(cameraAt(clip, 1280, 720, 14.4), quote);
  assert.deepEqual(cameraAt(clip, 1280, 720, 30), quote);
});

test('a headline below the opening view gets its own stop, as it is spoken, then the quote', () => {
  const tall = {...clip, width: 900, height: 2400, headline: [[100, 1500, 700, 80]], lines: [{box: [50, 1900, 800, 50], start: 14.4, end: 15.6}]};
  const {headline, quote} = shots(tall, 1280, 720);
  assert.ok(headline);
  assert.ok(headline.s * tall.width <= 0.95 * 1280 + 1e-9);
  assert.deepEqual(cameraAt(tall, 1280, 720, 5.9), headline);
  assert.deepEqual(cameraAt(tall, 1280, 720, 14.4), quote);
});

test('a glide moves focus and scale together and ends exactly on its target', () => {
  const a = {x: 0, y: 0, cx: 0, cy: 0, s: 1}, b = {x: 100, y: 50, cx: 10, cy: 20, s: 4};
  assert.deepEqual(between(a, b, 1), b);
  assert.ok(Math.abs(between(a, b, 0.5).s - 2) < 1e-9);
});

test('without a headline the camera goes from the article straight to the quote', () => {
  const plain = {...clip, headline: [], headlineAt: null};
  const {article, quote} = shots(plain, 1280, 720);
  // A long lead-in: hold, then a move of MAX_GLIDE seconds that arrives as the quote is spoken.
  assert.deepEqual(cameraAt(plain, 1280, 720, 8.4), article);
  assert.notDeepEqual(cameraAt(plain, 1280, 720, 9), article);
  assert.deepEqual(cameraAt(plain, 1280, 720, 14.4), quote);
});

test('a short lead-in moves the whole time, so the page never sits still and then lurches', () => {
  // Harris's letter: the quote is spoken 5.57 s in.
  const harris = {...clip, headline: [], headlineAt: null, lines: [{box: [607, 263, 617, 56], start: 5.57, end: 7.89}]};
  const {article, quote} = shots(harris, 1280, 720);
  assert.deepEqual(cameraAt(harris, 1280, 720, 0.3), article);
  assert.notDeepEqual(cameraAt(harris, 1280, 720, 1), article);
  assert.deepEqual(cameraAt(harris, 1280, 720, 5.57), quote);
});

test('the whole quote is marked at once as the narrator reaches it, not line by line', () => {
  assert.equal(marked(clip, 14), 0);
  assert.ok(Math.abs(marked(clip, 14.4 + MARK / 2) - 0.5) < 1e-9);
  assert.equal(marked(clip, 15.1), 1);
});

test('the pull quote comes up with the mark, and a speaker\'s when they speak', () => {
  assert.equal(pullAt(clip), 14.4 + MARK);
  const speaker = {quote: 'q', attribution: 'a', portrait: null, at: 22, end: 28};
  assert.equal(pullAt({...clip, speaker}), 22);
});

test("a speaker's own words, credit and portrait take the pull quote", () => {
  const speaker = {quote: 'In my judgment every year\'s delay', attribution: 'Gov. William M. Stone, January 14, 1868', portrait: 'https://example.org/stone.gif', at: 19, end: 26};
  assert.deepEqual(pullQuote({...clip, speaker}), {quote: speaker.quote, attribution: speaker.attribution, portrait: speaker.portrait});
  assert.deepEqual(pullQuote(clip), {quote: clip.quote, attribution: clip.attribution, portrait: null});
});
