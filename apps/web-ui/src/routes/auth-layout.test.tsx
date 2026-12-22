/**
 * The entrance.
 *
 * Written as assertions rather than checked by eye, because the state being tested is the one
 * nobody can see: on a local machine the session resolves in about ten milliseconds, so the
 * loading frame is on screen for less than a frame and a screenshot will never catch it. It is
 * still the frame every cold start passes through, and on a slow connection it is the first
 * thing anybody sees.
 *
 * What matters is that the mark is *the same element* in both states. That is the whole
 * mechanism: a node that survives the transition can move, and two nodes that swap can only
 * fade.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AuthLayout } from '@/routes/auth-layout';

describe('AuthLayout', () => {
  it('turns the mark while it is deciding what to show', () => {
    const { container } = render(<AuthLayout isLoading />);

    expect(container.querySelector('.animate-orbit')).not.toBeNull();
  });

  it('stops turning it once there is something to show', () => {
    const { container } = render(<AuthLayout title="Sign in" subtitle="Welcome back." />);

    expect(container.querySelector('.animate-orbit')).toBeNull();
  });

  it('collapses the card rather than removing it', () => {
    // Collapsed, not unmounted: a card that is not in the tree cannot animate open, and the
    // height it opens to is one nobody has measured.
    const { container } = render(
      <AuthLayout isLoading title="Sign in" subtitle="Welcome back.">
        <button type="button">Sign in</button>
      </AuthLayout>,
    );

    expect(container.querySelector('.grid-rows-\\[0fr\\]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('opens the card when it has something to say', () => {
    const { container } = render(
      <AuthLayout title="Sign in" subtitle="Welcome back.">
        <button type="button">Sign in</button>
      </AuthLayout>,
    );

    expect(container.querySelector('.grid-rows-\\[1fr\\]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
  });

  it('keeps the mark on screen in both states, so it can move between them', () => {
    const loading = render(<AuthLayout isLoading />);
    const loadingMark = loading.container.querySelector('svg[role="img"]');

    expect(loadingMark).not.toBeNull();
    loading.unmount();

    const settled = render(<AuthLayout title="Sign in" subtitle="Welcome back." />);

    expect(settled.container.querySelector('svg[role="img"]')).not.toBeNull();
  });

  it('keeps the word beside the mark from the first frame', () => {
    // The two are one lockup and they travel together. A mark that spins alone and is then
    // joined by its own name is a logo assembling itself, which draws the eye to the assembly.
    const { container } = render(<AuthLayout isLoading />);
    const wordmark = [...container.querySelectorAll('span')].find(
      (node) => node.textContent === 'Nebula Home',
    );

    expect(wordmark).toBeDefined();
    expect(wordmark?.className).not.toContain('opacity-0');
  });

  it('holds the form back until the lockup has started moving', () => {
    // The height opens immediately - that is what pushes the lockup up - but the form itself
    // waits, so it appears into a space that already exists rather than making its own.
    const { container } = render(
      <AuthLayout title="Sign in" subtitle="Welcome back.">
        <button type="button">Sign in</button>
      </AuthLayout>,
    );
    const form = container.querySelector('.delay-300');

    expect(form?.className).toContain('scale-x-100');
    expect(form?.className).toContain('opacity-100');
  });

  it('has the form widen rather than simply appear', () => {
    const { container } = render(
      <AuthLayout isLoading title="Sign in" subtitle="Welcome back.">
        <button type="button">Sign in</button>
      </AuthLayout>,
    );

    expect(container.querySelector('[class*="scale-x-86"]')).not.toBeNull();
  });

  it('puts the sky behind everything, and hides it from a reader', () => {
    const { container } = render(<AuthLayout isLoading />);
    const sky = container.querySelector('[aria-hidden="true"]');

    expect(sky).not.toBeNull();
    // Far clouds, near clouds and stars, each a picture with nothing to say.
    expect(sky?.querySelectorAll('img[alt=""]')).toHaveLength(3);
    expect(sky?.className).toContain('pointer-events-none');
  });

  it('centers lead, eyebrow, title and subtitle when headerAlign is center', () => {
    const { container } = render(
      <AuthLayout
        lead={<span data-testid="lead-icon" />}
        headerAlign="center"
        eyebrow="SSO"
        title="Waiting for approval"
        subtitle="Check back soon."
      />,
    );

    expect(screen.getByTestId('lead-icon')).toBeTruthy();
    const heading = screen.getByRole('heading', { name: 'Waiting for approval' });

    expect(heading.parentElement?.className).toContain('items-center');
    expect(heading.parentElement?.className).toContain('text-center');
    expect(container.querySelector('.justify-center')).not.toBeNull();
  });

  it('takes stars of its own in place of the picture, over the clouds', () => {
    const { container } = render(
      <AuthLayout stars={<i data-testid="stars" />} depth={2} title="Your house" view="house" />,
    );

    expect(container.querySelectorAll('.sky img')).toHaveLength(2);
    expect(screen.getByTestId('stars')).toBeTruthy();
    expect(
      container.querySelector<HTMLElement>('.sky')?.style.getPropertyValue('--sky-depth'),
    ).toBe('2');
  });

  it('stands without a card where there is nothing to fill in', () => {
    const { container, rerender } = render(<AuthLayout title="Sign in" />);

    expect(container.querySelector('.bg-glass')).not.toBeNull();

    rerender(<AuthLayout look="open" view="welcome" title="Let’s begin" />);

    expect(container.querySelector('.bg-glass')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Let’s begin' })).toBeTruthy();
  });
});
