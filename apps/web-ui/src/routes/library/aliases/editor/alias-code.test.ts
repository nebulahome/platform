import { describe, expect, it } from 'vitest';

import { blockIdOf } from '@/lib/block-ids';
import { draftFromAlias } from '@/library/alias-draft';
import {
  aliasToCode,
  draftFromEntry,
  readAliasCode,
} from '@/routes/library/aliases/editor/alias-code';
import { LIGHTS, THERMOSTAT } from '@/testing/alias-samples';

const draft = draftFromAlias(LIGHTS);
const { text } = aliasToCode(LIGHTS, draft);

/**
 * What the text says once something in it changed.
 *
 * @param from - What is there.
 * @param to - What takes its place.
 * @returns The check.
 */
const changed = (from: string, to: string) =>
  readAliasCode(text.replace(from, to), LIGHTS, undefined);

describe('an alias as JSON', () => {
  it('comes back as it went, its blocks the same ones', () => {
    const read = readAliasCode(text, LIGHTS, undefined);

    expect(read.ok).toBe(true);

    const back = read.ok ? draftFromEntry(read.entry, draft) : draft;
    const steps = (from: typeof draft) => from.parts['brightness']?.actions?.[0]?.then ?? [];

    expect(back).toEqual(draft);
    expect(steps(back).map(blockIdOf)).toEqual(steps(draft).map(blockIdOf));
  });

  it('says which place is wrong, and refuses what is not changed here', () => {
    const problem = (from: string, to: string) => {
      const check = changed(from, to);

      return check.ok ? null : check.message;
    };

    expect(problem('"average"', '"middle"')).toContain('parts.brightness');
    expect(problem('"key": "downstairs_lights"', '"key": "other"')).toBe(
      'The key stays downstairs_lights',
    );
    expect(problem('"behavesAs": "light"', '"behavesAs": "switch"')).not.toBeNull();
    expect(problem('"isEnabled": true', '"isEnabled": false')).toContain('its switch');
    expect(readAliasCode('{ "format": ', LIGHTS, undefined).ok).toBe(false);
  });

  it('leaves what a stored value holds to its panel', () => {
    const code = aliasToCode(THERMOSTAT, draftFromAlias(THERMOSTAT)).text;
    const check = readAliasCode(
      code.replace('"values": {}', '"values": { "mode": "off" }'),
      THERMOSTAT,
      undefined,
    );

    expect(check).toMatchObject({ ok: false });
    expect(check.ok ? '' : check.message).toContain('set in its panel');
  });
});
