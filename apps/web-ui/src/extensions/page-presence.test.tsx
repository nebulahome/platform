/**
 * A package's interface as one page its server hears of: open while its scope is drawn, closed
 * when it goes, and its id on what it sends.
 */
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import type { WsClientMessage } from '@nebulahome/contracts';

import { PACKAGE_UI_HOST, ExtensionScope } from '@/extensions/sdk-ui';
import { packageLive } from '@/live/package-live';

afterEach(() => {
  packageLive.reset();
});

/**
 * Draws inside the music package's scope.
 *
 * @param props - What is drawn.
 * @param props.children - It.
 * @returns It, as the music package's.
 */
function Music(props: { readonly children: ReactNode }) {
  return (
    <ExtensionScope
      value={{ kind: 'package', id: 'music', version: '1.0.0', name: 'Music' }}
      portal={null}
    >
      {props.children}
    </ExtensionScope>
  );
}

describe('a package’s page', () => {
  it('is open while its scope is drawn, and its id goes with what it sends', () => {
    const sent: WsClientMessage[] = [];

    packageLive.attach((message) => {
      sent.push(message);
    });

    const { result, unmount } = renderHook(
      () => ({ pageId: PACKAGE_UI_HOST.usePageId(), send: PACKAGE_UI_HOST.usePackageSend() }),
      { wrapper: Music },
    );
    const { pageId, send } = result.current;

    send('browser', { playback: 'paused' });
    unmount();

    expect(pageId).toMatch(/^[0-9a-f]{24}$/);
    expect(sent).toEqual([
      { type: 'package_page', packageId: 'music', pageId, state: 'open' },
      {
        type: 'package_send',
        packageId: 'music',
        topic: 'browser',
        data: { playback: 'paused' },
        pageId,
      },
      { type: 'package_page', packageId: 'music', pageId, state: 'closed' },
    ]);
  });

  it('is another page in another scope', () => {
    const first = renderHook(() => PACKAGE_UI_HOST.usePageId(), { wrapper: Music });
    const second = renderHook(() => PACKAGE_UI_HOST.usePageId(), { wrapper: Music });

    expect(first.result.current).not.toBe(second.result.current);
  });
});
