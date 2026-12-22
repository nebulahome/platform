import { beforeEach, describe, expect, it } from 'vitest';

import { blockIdOf } from '@/lib/block-ids';
import { draftFromScene } from '@/library/scene-draft';
import { removeMembers } from '@/routes/library/scene-editor/scene-ops';
import {
  createSceneStore,
  withPicked,
  type SceneStore,
} from '@/routes/library/scene-editor/scene-store';
import { MOVIE_NIGHT } from '@/testing/scene-samples';

let store: SceneStore;
let lights: string[];
let covers: string[];

beforeEach(() => {
  const draft = draftFromScene(MOVIE_NIGHT);
  const ids = draft.members.map((member) => blockIdOf(member));

  store = createSceneStore(draft);
  lights = ids.slice(0, 5);
  covers = ids.slice(5, 6);
});

/**
 * The blocks chosen together.
 *
 * @returns Their ids.
 */
const picked = (): string[] => [...store.getState().picked];

describe('choosing several', () => {
  it('counts the open block as the first', () => {
    const [a = '', b = ''] = lights;

    store.getState().select(a);
    store.getState().toggle(b, lights);

    expect(picked()).toEqual([a, b]);
    expect(store.getState().selectedId).toBe(b);
  });

  it('goes back to the others when the last one is let go, and to none', () => {
    const [a = '', b = ''] = lights;

    store.getState().toggle(a, lights);
    store.getState().toggle(b, lights);
    store.getState().toggle(b, lights);
    expect(picked()).toEqual([a]);
    expect(store.getState().selectedId).toBe(a);

    store.getState().toggle(a, lights);
    expect(picked()).toEqual([]);
    expect(store.getState().selectedId).toBeNull();
  });

  it('starts anew in another row', () => {
    store.getState().pickAll(lights);
    store.getState().toggle(covers[0] ?? '', covers);

    expect(picked()).toEqual(covers);
  });

  it('takes all between the last and this one with Shift', () => {
    store.getState().select(lights[1] ?? '');
    store.getState().pickTo(lights[3] ?? '', lights);

    expect(picked()).toEqual(lights.slice(1, 4));
  });

  it('is let go by opening one, by Details, and by an edit that takes the last away', () => {
    store.getState().pickAll(lights);
    store.getState().select(lights[0] ?? '');
    expect(picked()).toEqual([]);

    store.getState().pickAll(lights);
    store.getState().openOverlay('details');
    expect(picked()).toEqual([]);

    store.getState().pickAll(lights);
    store.getState().edit((draft) => removeMembers(draft, new Set(lights)), { select: null });
    expect(picked()).toEqual([]);
  });

  it('forgets one an edit takes away and keeps the others', () => {
    store.getState().pickAll(lights.slice(0, 3));
    store.getState().edit((draft) => removeMembers(draft, new Set([lights[0] ?? ''])));

    expect(picked()).toEqual(lights.slice(1, 3));
  });

  it('makes an action on one of them an action on all', () => {
    store.getState().pickAll(lights);

    expect(withPicked(store.getState(), lights[2] ?? '').size).toBe(5);
    expect([...withPicked(store.getState(), covers[0] ?? '')]).toEqual(covers);
  });
});

describe('setOn', () => {
  it('gives back what a block set when it is turned off and on again', () => {
    const id = new Set([lights[0] ?? '']);
    const before = store.getState().draft.members[0]?.commands;

    store.getState().setOn(id, { capability: 'on_off', params: { command: 'turn_off' } });
    expect(store.getState().draft.members[0]?.commands).toHaveLength(1);

    store.getState().setOn(id, { capability: 'on_off', params: { command: 'turn_on' } });
    expect(store.getState().draft.members[0]?.commands).toEqual(before);
  });

  it('makes a drag one step of Undo', () => {
    const id = new Set([lights[0] ?? '']);

    for (const level of [41, 42, 43]) {
      store
        .getState()
        .setOn(id, { capability: 'level', params: { command: 'set_level', level } }, 'level');
    }

    expect(store.getState().past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().draft.members[0]?.commands[1]?.params['level']).toBe(40);
  });
});

describe('marks', () => {
  it('leave with what went well, and do not come back on a scene edited since', () => {
    const [a = '', b = ''] = lights;
    const marks = new Map([
      [a, { tone: 'success', label: 'Done' } as const],
      [b, { tone: 'danger', label: 'It did not answer' } as const],
    ]);

    store.getState().mark(marks);

    const { key, draft } = store.getState().marks ?? {};

    store.getState().edit((current) => ({ ...current, name: 'Other' }));
    store.getState().fade(marks);
    expect([...(store.getState().marks?.byId.keys() ?? [])]).toEqual([b]);
    // The same send of the same scene: nothing flashes again, and the edited one shows none.
    expect(store.getState().marks).toMatchObject({ key, draft });
    expect(store.getState().marks?.draft).not.toBe(store.getState().draft);
  });

  it('are of the scene they were made for: an edit makes another', () => {
    store.getState().mark(new Map([[lights[0] ?? '', { tone: 'success', label: 'Done' }]]));
    expect(store.getState().marks?.draft).toBe(store.getState().draft);

    store.getState().edit((draft) => ({ ...draft, name: 'Other' }));
    expect(store.getState().marks?.draft).not.toBe(store.getState().draft);
  });
});
