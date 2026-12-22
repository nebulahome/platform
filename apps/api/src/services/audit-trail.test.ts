import { describe, expect, it } from 'vitest';

import { askedChanges, changesOf } from './audit-trail.js';

describe('changesOf', () => {
  it('reads what changed, before and after', () => {
    expect(changesOf({ changes: [{ field: 'role', from: 'Resident', to: 'Admin' }] })).toEqual([
      { field: 'role', from: 'Resident', to: 'Admin' },
    ]);
  });

  it('reads the settings, those written before there was a "from" included', () => {
    expect(
      changesOf({
        changes: [
          { key: 'history.logs.retention_days', from: 7, value: 14 },
          { key: 'system.audit_log.retention_days', value: null },
        ],
      }),
    ).toEqual([
      { field: 'history.logs.retention_days', from: '7', to: '14' },
      { field: 'system.audit_log.retention_days', from: null, to: null },
    ]);
  });

  it('reads the names alone, where nothing else was kept', () => {
    expect(changesOf({ changed: ['triggers', 'mode'] })).toEqual([
      { field: 'triggers', from: null, to: null },
      { field: 'mode', from: null, to: null },
    ]);
  });

  it('cuts a long value and leaves out what it cannot read', () => {
    const [change] = changesOf({ changes: [{ field: 'x', to: 'a'.repeat(400) }, 3, null, {}] });

    expect(change?.to).toHaveLength(200);
    expect(changesOf({ changes: 'nothing' })).toEqual([]);
    expect(changesOf({})).toEqual([]);
  });
});

describe('askedChanges', () => {
  it('keeps both names of a rename, and only the name of the other parts', () => {
    expect(askedChanges({ name: 'Garage', icon: 'plug' }, 'Shed')).toEqual([
      { field: 'name', from: 'Shed', to: 'Garage' },
      { field: 'icon' },
    ]);
  });
});
