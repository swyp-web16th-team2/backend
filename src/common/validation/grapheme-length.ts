const graphemeSegmenter = new Intl.Segmenter('ko', {
  granularity: 'grapheme',
});

export function countGraphemes(value: string): number {
  let count = 0;
  for (const _segment of graphemeSegmenter.segment(value)) {
    count++;
  }
  return count;
}
