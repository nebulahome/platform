/** Following a kernel tool: what it says while it runs, and what it says when it is told to stop. */
import { expect, it, vi } from 'vitest';

import type { PlatformLogger } from '@nebulahome/logging';

import { LineFollower } from './runner.js';

/** Complains once, shows a line, and counts what it showed when it is told to stop. */
const TOOL = `
  process.stderr.write('a complaint');
  process.once('SIGTERM', () => {
    process.stderr.write('1 flow events have been shown', () => {
      process.stdout.write('stopped\\n', () => process.exit(0));
    });
  });
  setTimeout(() => console.log('ready'), 50);
  setInterval(() => undefined, 1000);
`;

// Windows ends a process without telling it.
it.skipIf(process.platform === 'win32')(
  'passes a complaint on, but not the count of a tool told to stop',
  async () => {
    const warn = vi.fn();
    const lines: string[] = [];
    const follower = new LineFollower({
      command: process.execPath,
      args: ['-e', TOOL],
      onLine: (line) => lines.push(line),
      logger: { warn } as unknown as PlatformLogger,
    });

    follower.start();
    await vi.waitFor(() => {
      expect(lines).toEqual(['ready']);
    });

    follower.stop();
    await vi.waitFor(() => {
      expect(lines).toEqual(['ready', 'stopped']);
    });

    expect(warn.mock.calls.map(([context]) => (context as { output: string }).output)).toEqual([
      'a complaint',
    ]);
  },
);
