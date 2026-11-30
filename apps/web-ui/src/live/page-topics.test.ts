import { describe, expect, it, vi } from 'vitest';

import type { WsClientMessage, WsServerMessage } from '@nebulahome/contracts';

import { PageTopics } from './page-topics';

const live: WsServerMessage = {
  type: 'firewall_live',
  live: { at: new Date(), isFull: true, rows: [], removed: [] },
};

describe('PageTopics', () => {
  it('subscribes for the first listener and leaves after the last', () => {
    const topics = new PageTopics();
    const sent: WsClientMessage[] = [];
    topics.attach((message) => sent.push(message));

    const a = vi.fn();
    const b = vi.fn();
    const stopA = topics.follow('firewall', a);
    const stopB = topics.follow('firewall', b);
    expect(sent).toEqual([{ type: 'subscribe', topic: 'firewall' }]);

    topics.apply(live);
    expect(a).toHaveBeenCalledWith(live);
    expect(b).toHaveBeenCalledWith(live);

    stopA();
    expect(sent).toHaveLength(1);
    stopB();
    expect(sent.at(-1)).toEqual({ type: 'unsubscribe', topic: 'firewall' });

    topics.apply(live);
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('follows again on a new socket what is still followed', () => {
    const topics = new PageTopics();
    topics.follow('firewall', vi.fn());
    const sent: WsClientMessage[] = [];
    topics.attach((message) => sent.push(message));
    expect(sent).toEqual([{ type: 'subscribe', topic: 'firewall' }]);
    topics.detach();
    topics.attach((message) => sent.push(message));
    expect(sent).toHaveLength(2);
  });

  it('ignores the messages of other topics', () => {
    const topics = new PageTopics();
    const listener = vi.fn();
    topics.follow('firewall', listener);
    topics.apply({ type: 'library_event', kind: 'people' });
    expect(listener).not.toHaveBeenCalled();
  });
});
