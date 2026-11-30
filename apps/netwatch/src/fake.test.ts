import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { classify, TrafficAggregator, wayOf } from './aggregate.js';
import { parseFlowLine } from './conntrack/parse.js';
import { parseFakeCapture, withPass } from './fake.js';
import { rangeSet } from './proc/home.js';

describe('the fake source', () => {
  it('reads its surroundings and gives each pass its own ids', () => {
    const capture = parseFakeCapture(
      '# local 192.168.1.10\n# home 192.168.1.0/24\n# listen tcp 8443 proxy\n# publish tcp 8099 z2m\n# opener 51000 hub\n# listen tcp x bad\n[NEW] ipv4 2 tcp 6 120 SYN_SENT src=1.2.3.4 dst=192.168.1.10 sport=1 dport=8443 id=7\n',
    );
    expect(capture.local).toEqual(['192.168.1.10']);
    expect(capture.perimeter.listening.get('tcp:8443')).toBe('proxy');
    expect(capture.perimeter.published.get('tcp:8099')).toBe('container:z2m');
    expect(capture.openers.get(51000)).toBe('hub');
    expect(capture.lines).toHaveLength(1);
    expect(withPass(capture.lines[0] ?? '', 2)).toMatch(/id=2000007$/);
  });

  it('replays the demo into Nebula’s traffic and a count of the rest', async () => {
    const capture = parseFakeCapture(
      await readFile(new URL('../fixtures/demo.conntrack', import.meta.url), 'utf8'),
    );
    const around = {
      perimeter: capture.perimeter,
      local: new Set(capture.local),
      home: rangeSet(capture.home),
    };
    const aggregator = new TrafficAggregator();
    for (const line of capture.lines) {
      const flow = parseFlowLine(line);
      if (!flow) throw new Error(`unreadable: ${line}`);
      if (flow.event === 'destroy') aggregator.measure(flow, null);
      else {
        const opener =
          wayOf(flow, around) === 'out' ? (capture.openers.get(flow.orig.sport) ?? null) : null;
        const what = classify(flow, around, opener);
        if (what) aggregator.count(flow, what);
      }
    }
    const summary = aggregator.flush(new Date(), 5);
    const outcomes = new Set(summary?.rows.map((row) => row.outcome));
    expect(outcomes).toEqual(new Set(['let_in', 'lan', 'out']));
    expect(summary?.rows.some((row) => row.owner === 'container:zigbee2mqtt')).toBe(true);
    expect(summary?.rows.some((row) => row.owner === 'package:music')).toBe(true);
    expect(summary?.other.map((each) => each.port).sort()).toEqual([22, 53]);
    expect(summary?.rows.reduce((sum, row) => sum + row.bytesIn + row.bytesOut, 0)).toBeGreaterThan(
      0,
    );
  });
});
