import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CheckList } from './check-list.js';

describe('CheckList', () => {
  it('lists each check with how it went, in words a screen reader hears as they change', () => {
    render(
      <CheckList
        title="The check did not pass"
        tone="danger"
        items={[
          { id: 'reach', label: 'Reached nas', status: 'ok', detail: '4 ms' },
          { id: 'authenticate', label: 'Sign in as robin', status: 'failed', detail: 'refused' },
          { id: 'write', label: 'Write a small file', status: 'pending' },
        ]}
        footer="1.2 TB free"
      />,
    );

    const list = screen.getByRole('list');

    expect(list.getAttribute('aria-live')).toBe('polite');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'passedReached nas4 ms',
      'failedSign in as robinrefused',
      'not triedWrite a small file',
    ]);
    expect(screen.getByText('The check did not pass').className).toContain('text-danger');
    expect(screen.getByText('refused').className).toContain('text-danger');
    expect(screen.getByText('1.2 TB free')).toBeTruthy();
  });

  it('spins the mark of the check that runs', () => {
    render(
      <CheckList
        title="Checking…"
        items={[{ id: 'reach', label: 'Reach nas', status: 'running' }]}
      />,
    );

    expect(screen.getByText('running')).toBeTruthy();
    expect(document.querySelector('.animate-orbit')).not.toBeNull();
  });
});
