/**
 * Bytes on their way through a stream, gathered until there are enough of them.
 *
 * They are joined once, when they are taken, not each time one arrives: an archive of small files
 * comes in pieces of a few hundred bytes, and joining each to the mebibyte before it copied that
 * mebibyte thousands of times over.
 */
import { Transform, type TransformCallback } from 'node:stream';

/** Pieces of a stream, in the order they came. */
export class Pieces {
  #parts: Buffer[] = [];
  #length = 0;

  /**
   * How much there is.
   *
   * @returns The bytes.
   */
  public get length(): number {
    return this.#length;
  }

  /**
   * Adds a piece.
   *
   * @param piece - The piece, kept as it is: not to be written over by whoever gives it.
   */
  public push(piece: Buffer): void {
    if (piece.length > 0) {
      this.#parts.push(piece);
      this.#length += piece.length;
    }
  }

  /**
   * Takes everything out, joined.
   *
   * @returns The bytes; none are left.
   */
  public take(): Buffer {
    const [first] = this.#parts;
    const joined =
      first !== undefined && this.#parts.length === 1
        ? first
        : Buffer.concat(this.#parts, this.#length);

    this.#parts = [];
    this.#length = 0;

    return joined;
  }
}

/**
 * A stream that passes on what goes through it in larger pieces: what comes after it is asked once
 * for many files instead of a few times for each.
 *
 * @param size - How large a piece is at least, but for the last.
 * @returns The stream.
 */
export function createGatherStream(size: number): Transform {
  const pieces = new Pieces();

  return new Transform({
    /**
     * Keeps a piece until there are enough.
     *
     * @param data - The piece.
     * @param encoding - Unused: bytes.
     * @param callback - Called when done.
     */
    transform(data: Buffer, encoding: BufferEncoding, callback: TransformCallback): void {
      pieces.push(data);

      if (pieces.length >= size) {
        this.push(pieces.take());
      }

      callback();
    },

    /**
     * Passes on what is left.
     *
     * @param callback - Called when done.
     */
    flush(callback: TransformCallback): void {
      if (pieces.length > 0) {
        this.push(pieces.take());
      }

      callback();
    },
  });
}
