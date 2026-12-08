/**
 * Narration as subtitles: short chunks (sentences, split at clause breaks when long), each shown
 * for its share of the clip by word count, so a paragraph never fills the frame at once.
 */
// Initials ("A. A. Broadie") don't end a sentence.
export function subtitleChunks(text: string, maxWords = 14, minWords = 4): string[] {
  const chunks: string[] = [];
  for (const sentence of text.trim().split(/(?<=[.!?…])(?<!\b[A-Z]\.)\s+/u).filter(Boolean)) {
    let current: string[] = [];
    for (const piece of sentence.split(/(?<=[,;:—])\s+/u)) {
      const words = piece.split(/\s+/u).filter(Boolean);
      // A short clause ("Inside,") rides with the next one rather than flashing up alone.
      if (current.length >= minWords && current.length + words.length > maxWords) {
        chunks.push(current.join(' '));
        current = [];
      }
      current.push(...words);
      while (current.length > maxWords) chunks.push(current.splice(0, maxWords).join(' '));
    }
    if (current.length) chunks.push(current.join(' '));
  }
  return chunks;
}

/** The chunk showing at `progress` (0–1 through the clip), weighted by each chunk's length. */
export function subtitleAt(chunks: string[], progress: number): string {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  let edge = 0;
  for (const chunk of chunks) {
    edge += chunk.length / total;
    if (progress < edge) return chunk;
  }
  return chunks[chunks.length - 1] ?? '';
}

export type Cue = {text: string; start: number; end: number};

/**
 * The timed cue showing at `t` seconds into the clip: from its start until the next one starts (so the text
 * does not flicker off in the pauses between sentences), the last until a moment after it ends.
 */
export function cueAt(cues: Cue[], t: number): string {
  let shown = '';
  for (let i = 0; i < cues.length; i++) {
    const next = cues[i + 1];
    if (t >= cues[i].start && (next ? t < next.start : t < cues[i].end + 0.6)) shown = cues[i].text;
  }
  return shown;
}
