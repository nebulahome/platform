import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createGatherStream, Pieces } from './pieces.js';

describe('Pieces', () => {
  it('gives back what it was given, in order, and starts over', () => {
    const pieces = new Pieces();

    for (const text of ['one ', '', 'two ', 'three']) {
      pieces.push(Buffer.from(text));
    }

    expect(pieces.length).toBe(13);
    expect(pieces.take().toString()).toBe('one two three');
    expect(pieces.length).toBe(0);
    expect(pieces.take()).toHaveLength(0);
  });
});

describe('createGatherStream', () => {
  it('passes on the same bytes in larger pieces', async () => {
    const small = Array.from({ length: 1000 }, (nothing, index) =>
      Buffer.from(`${String(index)},`),
    );
    const out: Buffer[] = [];

    for await (const piece of Readable.from(small).pipe(createGatherStream(1024))) {
      out.push(piece as Buffer);
    }

    expect(Buffer.concat(out).equals(Buffer.concat(small))).toBe(true);
    expect(out.length).toBeLessThan(5);
    expect(out.slice(0, -1).every((piece) => piece.length >= 1024)).toBe(true);
  });
});
