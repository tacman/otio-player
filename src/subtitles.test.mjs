import {test} from 'node:test';
import assert from 'node:assert/strict';
import {subtitleChunks, subtitleAt} from './subtitles.ts';

test('sentences become chunks; long sentences split at clause breaks, never above the limit', () => {
  const chunks = subtitleChunks('On the evening of December 4, 1871, carriage after carriage pulled up in front of a rather inconspicuous red brick building in downtown Providence. Well-dressed theatre-goers entered.');
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.at(-1), 'Well-dressed theatre-goers entered.');
  for (const chunk of chunks) assert.ok(chunk.split(' ').length <= 14, chunk);
  assert.equal(chunks.join(' '), 'On the evening of December 4, 1871, carriage after carriage pulled up in front of a rather inconspicuous red brick building in downtown Providence. Well-dressed theatre-goers entered.');
});
test('the shown chunk follows progress through the clip', () => {
  const chunks = ['First part here.', 'Second part.'];
  assert.equal(subtitleAt(chunks, 0), 'First part here.');
  assert.equal(subtitleAt(chunks, 0.99), 'Second part.');
  assert.equal(subtitleAt([], 0.5), '');
});
test('initials do not end a sentence', () => {
  assert.deepEqual(subtitleChunks('Around 1900, druggist A. A. Broadie built his drugstore.'), ['Around 1900, druggist A. A. Broadie built his drugstore.']);
});
test('a short clause rides with the next one', () => {
  const chunks = subtitleChunks('Inside, Mayor Thomas Doyle faced more than 1,400 seats and opened the newest stage with Fashion, a comedy.');
  assert.ok(!chunks.includes('Inside,'), chunks.join(' | '));
});

test('timed cues: each shows from its start until the next one starts, the last a moment past its end', async () => {
  const {cueAt} = await import('./subtitles.ts');
  const cues = [{text: 'One.', start: 0.8, end: 2.0}, {text: 'Two.', start: 2.4, end: 4.0}];
  assert.equal(cueAt(cues, 0.5), '');
  assert.equal(cueAt(cues, 2.2), 'One.', 'held through the pause');
  assert.equal(cueAt(cues, 4.3), 'Two.');
  assert.equal(cueAt(cues, 4.7), '');
});
