import { describe, expect, it } from 'vitest';

import { createLogger } from '@nebulahome/logging';

import { AUTO_LADDER_MS, FirewallAuto, type AutoBlock, type AutoStore } from './firewall-auto.js';
import { AddressJudge, type ActiveRule } from './firewall-judge.js';
import type { FirewallSettings } from './firewall-settings.js';

const logger = createLogger({ service: 'api', version: '0.0.0', level: 'fatal' });

const SETTINGS: FirewallSettings = {
  enabled: true,
  offUntil: null,
  internet: 'everyone',
  countries: [],
  geoipAuto: true,
  geoipSchedule: { mode: 'quietest', time: '04:00', timezone: 'UTC' },
  autoPasswords: { enabled: true, threshold: 5 },
  autoRequests: { enabled: true },
  autoMqtt: { enabled: true },
  proxies: [],
};

/**
 * A reading of the rules.
 *
 * @param rules - The rules in force.
 * @param settings - What differs from the settings above.
 * @returns The reading.
 */
function judgeWith(
  rules: ActiveRule[] = [],
  settings: Partial<FirewallSettings> = {},
): AddressJudge {
  return new AddressJudge({
    rules,
    settings: { ...SETTINGS, ...settings },
    trusted: [
      {
        kind: 'session',
        id: '00000000-0000-4000-8000-0000000000aa',
        ip: '93.41.200.18',
        name: 'bobby',
      },
    ],
    home: ['192.168.1.0/24'],
    hasGeoip: true,
    geo: { country: () => null, network: () => null },
  });
}

/**
 * An automatic blocker over a store in memory and a clock moved by hand.
 *
 * @param judge - The reading of the rules.
 * @returns The blocker, its blocks, its steps and the clock.
 */
function blocker(judge = judgeWith()) {
  const clock = { now: 1_000_000_000_000 };
  const steps = new Map<string, { level: number; lastAt: Date }>();
  const blocks: AutoBlock[] = [];
  const store: AutoStore = {
    readStep: (key) => Promise.resolve(steps.get(key) ?? null),
    writeStep: (key, level, at) => {
      steps.set(key, { level, lastAt: at });
      return Promise.resolve();
    },
    countActive: () => Promise.resolve(blocks.length),
    addBlock: () =>
      Promise.resolve(`00000000-0000-4000-8000-${String(blocks.length).padStart(12, '0')}`),
  };
  const auto = new FirewallAuto({
    store,
    judge: () => judge,
    isPaused: () => false,
    onBlocked: (block) => {
      blocks.push(block);
      return Promise.resolve();
    },
    logger,
    now: () => clock.now,
  });
  return { auto, blocks, steps, clock };
}

describe('FirewallAuto', () => {
  it('blocks an address at the threshold of wrong passwords in 10 minutes', async () => {
    const { auto, blocks, clock } = blocker();
    for (let i = 0; i < 4; i += 1) {
      await auto.note('sign_in_failed', '46.37.14.9');
      clock.now += 60_000;
    }
    expect(blocks).toHaveLength(0);
    await auto.note('sign_in_failed', '46.37.14.9');
    expect(blocks).toEqual([
      expect.objectContaining({
        target: '46.37.14.9',
        level: 0,
        reason: '5 wrong passwords in 10 minutes',
      }),
    ]);
    expect(blocks[0]?.until.getTime()).toBe(clock.now + AUTO_LADDER_MS[0]);
  });

  it('forgets wrong passwords older than 10 minutes', async () => {
    const { auto, blocks, clock } = blocker();
    for (let i = 0; i < 8; i += 1) {
      await auto.note('sign_in_failed', '46.37.14.9');
      clock.now += 180_000;
    }
    expect(blocks).toHaveLength(0);
  });

  it('blocks an address still sending after being slowed down for 5 minutes', async () => {
    const { auto, blocks, clock } = blocker();
    for (let i = 0; i <= 10; i += 1) {
      await auto.note('slowed_down', '5.6.7.8');
      clock.now += 30_000;
    }
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.reason).toContain('slowed down for 5 minutes');
  });

  it('starts a burst of 429s again after a pause', async () => {
    const { auto, blocks, clock } = blocker();
    for (let i = 0; i < 4; i += 1) {
      await auto.note('slowed_down', '5.6.7.8');
      clock.now += 120_000;
    }
    expect(blocks).toHaveLength(0);
  });

  it('blocks after 20 failed MQTT sign-ins, and an IPv6 address as its /64', async () => {
    const { auto, blocks } = blocker();
    for (let i = 0; i < 20; i += 1)
      await auto.note('mqtt_sign_in_failed', `2001:db8:1:2::${String(i + 1)}`);
    expect(blocks).toEqual([expect.objectContaining({ target: '2001:db8:1:2::/64' })]);
  });

  it('climbs the ladder each time, and starts again after 30 days', async () => {
    const { auto, blocks, clock } = blocker();
    /** Five wrong passwords. */
    const attack = async (): Promise<void> => {
      for (let i = 0; i < 5; i += 1) await auto.note('sign_in_failed', '46.37.14.9');
    };
    await attack();
    clock.now += 86_400_000;
    await attack();
    clock.now += 86_400_000;
    await attack();
    clock.now += 86_400_000;
    await attack();
    clock.now += 86_400_000;
    await attack();
    expect(blocks.map((block) => block.level)).toEqual([0, 1, 2, 3, 3]);
    clock.now += 31 * 86_400_000;
    await attack();
    expect(blocks.at(-1)?.level).toBe(0);
  });

  it('never blocks your network, an allowed address, a trusted session or an address already blocked', async () => {
    const rule = (target: string, kind: ActiveRule['kind']): ActiveRule => ({
      id: '00000000-0000-4000-8000-000000000001',
      kind,
      target,
      asn: null,
      scope: 'nebula',
      until: null,
      note: '',
    });
    const { auto, blocks } = blocker(
      judgeWith([rule('81.2.69.160/32', 'allow'), rule('2.228.10.0/24', 'block')]),
    );
    for (const remote of ['192.168.1.30', '81.2.69.160', '93.41.200.18', '2.228.10.44']) {
      for (let i = 0; i < 10; i += 1) await auto.note('sign_in_failed', remote);
    }
    expect(blocks).toHaveLength(0);
  });

  it('blocks nothing with the firewall off or the switch off', async () => {
    for (const settings of [
      { enabled: false },
      { autoPasswords: { enabled: false, threshold: 5 } },
    ] as Partial<FirewallSettings>[]) {
      const { auto, blocks } = blocker(judgeWith([], settings));
      for (let i = 0; i < 10; i += 1) await auto.note('sign_in_failed', '46.37.14.9');
      expect(blocks).toHaveLength(0);
    }
  });
});

describe('FirewallAuto, what it never does', () => {
  it('spares a /64 a trusted session was last seen in', async () => {
    const judge = new AddressJudge({
      rules: [],
      settings: SETTINGS,
      trusted: [
        {
          kind: 'session',
          id: '00000000-0000-4000-8000-0000000000aa',
          ip: '2001:db8:5:6::99',
          name: 'bobby',
        },
      ],
      home: [],
      hasGeoip: true,
      geo: { country: () => null, network: () => null },
    });
    const { auto, blocks } = blocker(judge);
    for (let i = 0; i < 10; i += 1) await auto.note('sign_in_failed', '2001:db8:5:6::1');
    expect(blocks).toHaveLength(0);
  });

  it('does not count a socket whose first message failed', async () => {
    const { auto, blocks } = blocker();
    for (let i = 0; i < 10; i += 1) {
      await auto.note('sign_in_failed', '46.37.14.9', { via: 'websocket' });
    }
    expect(blocks).toHaveLength(0);
  });
});
