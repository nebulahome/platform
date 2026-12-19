/**
 * Tests for domain words, counts, short target labels, and kind family icons.
 */
import { describe, expect, it } from 'vitest';

import { entityIdSchema, TARGET_DOMAINS } from '@nebulahome/contracts';

import { ENTITY_FAMILIES } from '@/library/entity-kind';
import {
  countWords,
  DOMAIN_ORDER,
  DOMAIN_WORDS,
  domainLabel,
  domainNoun,
  FAMILY_ICONS,
  targetShort,
} from '@/routes/library/targets/target-words';

describe('target-words', () => {
  it('covers every non-alias target domain in binding tie-break order', () => {
    expect([...DOMAIN_ORDER].sort()).toEqual([...TARGET_DOMAINS].sort());
    expect(DOMAIN_ORDER[0]).toBe('light');
    expect(DOMAIN_ORDER.at(-1)).toBe('custom');
    for (const domain of TARGET_DOMAINS) {
      expect(DOMAIN_WORDS[domain]).toBeDefined();
    }
  });

  it('maps every entity family to an icon id', () => {
    for (const family of ENTITY_FAMILIES) {
      expect(FAMILY_ICONS[family]).toBeTruthy();
    }
  });

  it('formats labels, singular and plural nouns, and domain counts', () => {
    expect(domainLabel('light')).toBe('Lights');
    expect(domainLabel('media_player')).toBe('Media players');
    expect(domainLabel('future_kind')).toBe('Future kind');
    expect(domainNoun('light', 1)).toBe('light');
    expect(domainNoun('light', 3)).toBe('lights');
    expect(domainNoun('climate', 1)).toBe('thermostat');
    expect(countWords(1)).toBe('1 entity');
    expect(countWords(4)).toBe('4 entities');
    expect(countWords(1, 'light')).toBe('1 light');
    expect(countWords(2, 'light')).toBe('2 lights');
  });

  it('formats short target names with fallbacks when lookup misses', () => {
    const names = {
      entity: (id: string) => (id === 'light.desk' ? 'Desk lamp' : undefined),
      area: (key: string) => (key === 'kitchen' ? 'Kitchen' : undefined),
      tag: (key: string) => (key === 'night' ? 'Night' : undefined),
    };

    expect(
      targetShort({ kind: 'entity', entityId: entityIdSchema.parse('light.desk') }, names),
    ).toBe('Desk lamp');
    expect(
      targetShort({ kind: 'entity', entityId: entityIdSchema.parse('light.gone') }, names),
    ).toBe('light.gone');
    expect(
      targetShort(
        {
          kind: 'entities',
          entityIds: [entityIdSchema.parse('light.a'), entityIdSchema.parse('light.b')],
          domain: 'light',
        },
        names,
      ),
    ).toBe('2 lights');
    expect(targetShort({ kind: 'entities', entityIds: ['light.a', 'switch.b'] }, names)).toBe(
      '2 entities',
    );
    expect(targetShort({ kind: 'area', areaKey: 'kitchen', exclude: [] }, names)).toBe('Kitchen');
    expect(targetShort({ kind: 'tag', tagKey: 'night', exclude: [] }, names)).toBe('Night');
    expect(targetShort({ kind: 'area', areaKey: 'old', exclude: [] }, names)).toBe('old');
  });
});
