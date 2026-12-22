import { describe, expect, it } from 'vitest';

import type { LogRecord } from '../record.js';

import { ContainerOutput, renderLines } from './console.js';
import { fingerprintOf, isSaved } from './database.js';

/**
 * A line.
 *
 * @param over - What a test changes.
 * @returns It.
 */
function record(over: Partial<LogRecord> = {}): LogRecord {
  return {
    time: new Date('2026-12-22T10:00:00.000Z'),
    id: '00000000-0000-8000-a000-000000000000',
    level: 40,
    sourceKind: 'integration',
    sourceId: 'shelly',
    instanceId: null,
    message: 'Socket did not open',
    traceId: null,
    context: {},
    ...over,
  };
}

const ALL = { dockerLevel: 'everything', hidden: [] } as const;

describe('renderLines', () => {
  it('writes who, how grave, what, and what it carried', () => {
    expect(renderLines([record({ instanceId: 'garage', context: { port: 80 } })], ALL)).toBe(
      '[2026-12-22T10:00:00.000Z][shelly][WARN] Socket did not open {"instanceId":"garage","port":80}\n',
    );
  });

  it('keeps a record on one line, so nobody writes a line in the name of another', () => {
    const text = renderLines([record({ message: 'fine\n[now][core][FATAL] fake\u001B[2J' })], ALL);

    expect(text.trimEnd().split('\n')).toHaveLength(1);
    expect(text).toContain(String.raw`fine\n[now][core][FATAL] fake\u001b[2J`);
  });

  it('lets out what the owner chose', () => {
    const lines = [30, 40, 50].map((level) => record({ level }));

    expect(
      (['errors', 'problems', 'everything'] as const).map(
        (dockerLevel) => renderLines(lines, { dockerLevel, hidden: [] }).split('\n').length - 1,
      ),
    ).toEqual([1, 2, 3]);
  });

  it('leaves out the names of the kinds hidden, in the message and beside it, and no other', () => {
    const line = record({
      message: 'lock.front_door is jammed, light.hall is on',
      context: { entityId: 'camera.garden' },
    });

    expect(
      renderLines([line], { dockerLevel: 'everything', hidden: ['lock', 'camera'] }),
    ).toContain('lock.[hidden] is jammed, light.hall is on {"entityId":"camera.[hidden]"}');
    expect(renderLines([line], ALL)).toContain('lock.front_door');
  });
});

describe('ContainerOutput', () => {
  it('writes all of it, in order, through partial writes and a full pipe', async () => {
    let written = '';
    let calls = 0;
    const output = new ContainerOutput((bytes) => {
      calls += 1;

      if (calls % 3 === 0) {
        throw Object.assign(new Error('full'), { code: 'EAGAIN' });
      }

      written += Buffer.from(bytes.subarray(0, 4)).toString();

      return Math.min(4, bytes.length);
    });

    await Promise.all([output.print('first line\n'), output.print('second line\n')]);
    expect(written).toBe('first line\nsecond line\n');
  });

  it('writes what fits before it returns', () => {
    let written = '';
    const output = new ContainerOutput((bytes) => {
      written += Buffer.from(bytes).toString();

      return bytes.length;
    });

    void output.print('last word\n');
    expect(written).toBe('last word\n');
  });
});

describe('fingerprintOf', () => {
  it('is the same for the same problem at another address, another for another device', () => {
    const at = (message: string, instanceId = 'garage'): string | null =>
      fingerprintOf(record({ message, instanceId }));

    expect(at('No answer from 192.168.1.60 in 3000 ms')).toBe(
      at('No answer from 192.168.1.61 in 5000 ms'),
    );
    expect(at('Lost AA:BB:CC:DD:EE:01')).toBe(at('Lost aa:bb:cc:dd:ee:ff'));
    expect(at('No answer')).not.toBe(at('No answer', 'kitchen'));
    expect(at('No answer')).not.toBe(at('Answer refused'));
    expect(fingerprintOf(record({ level: 30 }))).toBeNull();
  });
});

describe('isSaved', () => {
  it('saves from the level chosen, and every step somebody asked for', () => {
    expect([10, 20, 30, 40, 50].map((level) => isSaved(record({ level }), 40))).toEqual([
      true,
      true,
      false,
      true,
      true,
    ]);
  });
});
