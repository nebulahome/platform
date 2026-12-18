/**
 * Every kind of block the editor's pickers offer opens its panel in the blocks lab: its tile row,
 * its sections and its footer, beside the block drawn as a node, a row and from far away.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { useSession } from '@/auth/session-store';
import { blockIdOf } from '@/lib/block-ids';
import { EditorHouseProvider } from '@/routes/library/automation/editor-house';
import { createEditorStore } from '@/routes/library/automation-tree/editor-store';
import {
  LAB_PLACES,
  domainFor,
  labBlock,
  labDraft,
  labKinds,
  seedLabHouse,
} from '@/testing/automation-lab/lab-blocks';
import { LabStage } from '@/testing/automation-lab/lab-stage';
import { fullRow } from '@/testing/automation-samples';
import { buildRow } from '@/testing/entity-lab/lab-model';

/** Measures nothing: jsdom has no layout. */
class NoResize {
  /** Observes nothing. */
  public observe(): void {
    // jsdom lays nothing out.
  }

  /** Stops observing nothing. */
  public unobserve(): void {
    // jsdom lays nothing out.
  }

  /** Lets go of nothing. */
  public disconnect(): void {
    // jsdom lays nothing out.
  }
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', NoResize);
  useSession.setState({ can: () => true });
});

afterEach(() => {
  cleanup();
});

describe('the blocks lab', () => {
  const now = Date.now();
  const [place] = LAB_PLACES;

  it.each(labKinds().map((kind) => [kind.key, kind] as const))('opens %s', (key, kind) => {
    const build = buildRow(fullRow(domainFor(kind)), now);
    const block = labBlock(
      kind,
      { entity: build.entity, state: build.state, timeZone: 'Europe/Rome', now },
      { isDisabled: false, isMissing: false },
    );
    const store = createEditorStore(labDraft(kind, block));
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });

    if (place !== undefined) {
      seedLabHouse(client, [build.entity], place);
    }

    store.getState().select(blockIdOf(block));

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <EditorHouseProvider>
            <LabStage store={store} trace={null} />
          </EditorHouseProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: /^(Test|Check now)$/u })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: new RegExp(`^${kind.label}`, 'u') })).toHaveLength(
      3,
    );
  });
});
