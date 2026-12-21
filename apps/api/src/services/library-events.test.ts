/**
 * Which part of the library an audited action changed.
 */
import { describe, expect, it } from 'vitest';

import { libraryKindOf } from './library-events.js';

describe('libraryKindOf', () => {
  it('names the part an edit changed', () => {
    expect(libraryKindOf('area.update')).toBe('areas');
    expect(libraryKindOf('device.link')).toBe('devices');
    expect(libraryKindOf('role.update')).toBe('people');
    expect(libraryKindOf('integration.configure')).toBe('vendors');
    expect(libraryKindOf('calendar.event.update')).toBe('calendar');
    expect(libraryKindOf('calendar.feed.create')).toBe('calendar');
    expect(libraryKindOf('user.merge')).toBe('people');
    expect(libraryKindOf('user.unlink')).toBe('people');
    expect(libraryKindOf('user.reset_password')).toBe('people');
    expect(libraryKindOf('user.reset_two_factor')).toBe('people');
    expect(libraryKindOf('automation.transfer')).toBe('automations');
  });

  it('announces no sign-in, token or command, which would only echo', () => {
    expect(libraryKindOf('auth.login')).toBeNull();
    expect(libraryKindOf('token.create')).toBeNull();
    expect(libraryKindOf('entity.command')).toBeNull();
    expect(libraryKindOf('scene.apply')).toBeNull();
    expect(libraryKindOf('package.install')).toBeNull();
    expect(libraryKindOf('calendar.ics_file.upload')).toBeNull();
    expect(libraryKindOf('sso.login')).toBeNull();
    expect(libraryKindOf('sso.sync')).toBeNull();
    expect(libraryKindOf('sso.provider_update')).toBeNull();
    expect(libraryKindOf('sso.unreachable')).toBeNull();
  });
});
