/**
 * Follows a topic of the live channel while the component that calls it is mounted.
 */
import { useEffect, useRef } from 'react';

import type { WsServerMessage, WsTopic } from '@nebulahome/contracts';

import { pageTopics } from './page-topics';

/**
 * Follows a topic while mounted.
 *
 * @param topic - The topic.
 * @param onMessage - Told of each of its messages; the latest one is called, without following again.
 */
export function useLiveTopic(topic: WsTopic, onMessage: (message: WsServerMessage) => void): void {
  const latest = useRef(onMessage);
  useEffect(() => {
    latest.current = onMessage;
  });
  useEffect(
    () =>
      pageTopics.follow(topic, (message) => {
        latest.current(message);
      }),
    [topic],
  );
}
