import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Disclosure } from './disclosure.js';

describe('Disclosure', () => {
  it('opens and closes from its line, saying so to a screen reader', () => {
    render(
      <Disclosure label="Why">
        <p>The share was full</p>
      </Disclosure>,
    );

    const button = screen.getByRole('button', { name: 'Why' });

    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('The share was full')).toBeNull();

    fireEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('The share was full')).toBeTruthy();
    expect(document.getElementById(button.getAttribute('aria-controls') ?? '')).not.toBeNull();

    fireEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('starts open when asked to', () => {
    render(
      <Disclosure label="Why" isDefaultOpen>
        <p>Open</p>
      </Disclosure>,
    );

    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('true');
  });
});
