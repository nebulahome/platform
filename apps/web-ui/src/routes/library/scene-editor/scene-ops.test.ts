import { describe, expect, it } from 'vitest';

import type { CommandStep, SceneMember } from '@nebulahome/contracts';

import { blockIdOf } from '@/lib/block-ids';
import {
  carryMemberIds,
  draftFromScene,
  sceneMemberOf,
  type SceneDraft,
} from '@/library/scene-draft';
import {
  addMembers,
  dropStep,
  mergeMembers,
  removeMembers,
  retarget,
  setStep,
  withStep,
} from '@/routes/library/scene-editor/scene-ops';
import { MOVIE_NIGHT } from '@/testing/scene-samples';

const DRAFT: SceneDraft = draftFromScene(MOVIE_NIGHT);
const [LAMP, SIDE] = DRAFT.members as [SceneMember, SceneMember];
const NONE = new Map();

const level = (value: number): CommandStep => ({
  capability: 'level',
  params: { command: 'set_level', level: value },
});
const OFF: CommandStep = { capability: 'on_off', params: { command: 'turn_off' } };
const ON: CommandStep = { capability: 'on_off', params: { command: 'turn_on' } };
const WHITE: CommandStep = {
  capability: 'color_temp',
  params: { command: 'set_color_temp', mireds: 370 },
};

/**
 * The names of some commands.
 *
 * @param steps - The commands.
 * @returns Their names.
 */
const names = (steps: readonly CommandStep[] = []): unknown[] =>
  steps.map((step) => step.params['command']);

describe('withStep', () => {
  it('takes the place of the other settings of its group, in sending order', () => {
    expect(names(withStep(LAMP.commands, WHITE))).toEqual([
      'turn_on',
      'set_level',
      'set_color_temp',
    ]);
  });

  it('sets nothing else once off, and gives back what was kept once on', () => {
    const off = withStep(LAMP.commands, OFF);

    expect(names(off)).toEqual(['turn_off']);
    expect(withStep(off, ON, LAMP.commands)).toEqual(LAMP.commands);
  });
});

describe('setStep', () => {
  it('changes that one thing on every block, which stay the blocks they were', () => {
    const ids = new Set([blockIdOf(LAMP), blockIdOf(SIDE)]);
    const next = setStep(DRAFT, ids, level(75), NONE);

    expect(next.members.slice(0, 2).map((member) => member.commands[1]?.params['level'])).toEqual([
      75, 75,
    ]);
    expect(next.members.map((member) => blockIdOf(member))).toEqual(
      DRAFT.members.map((member) => blockIdOf(member)),
    );
    // The others are the same objects, so nothing else is drawn again.
    expect(next.members[2]).toBe(DRAFT.members[2]);
  });

  it('is the same scene when nothing changes', () => {
    expect(setStep(DRAFT, new Set([blockIdOf(LAMP)]), level(40), NONE)).toBe(DRAFT);
  });
});

describe('dropStep', () => {
  it('leaves a setting alone, but never the last one', () => {
    const id = new Set([blockIdOf(LAMP)]);
    const without = dropStep(dropStep(DRAFT, id, 'level'), id, 'color');

    expect(names(without.members[0]?.commands)).toEqual(['turn_on']);
    expect(dropStep(without, id, 'power')).toBe(without);
  });
});

describe('adding and removing', () => {
  it('does not add twice what the scene has', () => {
    expect(addMembers(DRAFT, [{ ...LAMP }])).toBe(DRAFT);
  });

  it('takes blocks out', () => {
    const next = removeMembers(DRAFT, new Set([blockIdOf(LAMP)]));

    expect(next.members).toHaveLength(DRAFT.members.length - 1);
  });

  it('brings a file in beside what is here, in place of the same target', () => {
    const fromFile = sceneMemberOf(LAMP.target, [ON]);
    const other = sceneMemberOf(
      { kind: 'area', areaKey: 'bedroom', domain: 'light', exclude: [] },
      [OFF],
    );
    const next = mergeMembers(DRAFT, [fromFile, other]);

    expect(next.members).toHaveLength(DRAFT.members.length + 1);
    expect(next.members[0]?.commands).toEqual([ON]);
    expect(blockIdOf(next.members[0] ?? {})).toBe(blockIdOf(LAMP));
  });
});

describe('retarget', () => {
  it('refuses a target another block stands for', () => {
    expect(retarget(DRAFT, blockIdOf(LAMP), SIDE.target)).toBe(DRAFT);
  });

  it('keeps the block and refits what it sets', () => {
    const next = retarget(
      DRAFT,
      blockIdOf(LAMP),
      { kind: 'area', areaKey: 'hall', domain: 'light', exclude: [] },
      (commands) => commands.slice(0, 1),
    );

    expect(names(next.members[0]?.commands)).toEqual(['turn_on']);
    expect(blockIdOf(next.members[0] ?? {})).toBe(blockIdOf(LAMP));
  });
});

describe('carryMemberIds', () => {
  it('gives members that came back the ids of those they were', () => {
    const back = structuredClone(DRAFT.members) as SceneMember[];

    expect(carryMemberIds(DRAFT.members, back).map((member) => blockIdOf(member))).toEqual(
      DRAFT.members.map((member) => blockIdOf(member)),
    );
  });
});
