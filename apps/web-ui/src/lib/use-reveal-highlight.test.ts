/**
 * The pointer's light: a surface inside the radius is lit at the pointer, in its own coordinates
 * when it is scaled; one outside is not; the pointer leaving darkens everything; unmounting stops
 * listening and leaves nothing lit.
 */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { lightSurfaces, useRevealHighlight } from './use-reveal-highlight';

/**
 * A surface laid out at a box, drawn at a scale.
 *
 * @param left - Its left edge in the window.
 * @param top - Its top edge.
 * @param width - Its laid-out width.
 * @param scale - How much bigger it is drawn.
 * @returns The element, in the document.
 */
function surface(left: number, top: number, width: number, scale = 1): HTMLElement {
  const element = document.createElement('div');

  element.className = 'reveal';
  Object.defineProperty(element, 'offsetWidth', { value: width });
  element.getBoundingClientRect = () =>
    DOMRect.fromRect({ x: left, y: top, width: width * scale, height: 100 * scale });
  document.body.append(element);

  return element;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the light on a surface', () => {
  it('is on near the pointer, at the pointer, and off far from it', () => {
    const near = surface(100, 100, 200);
    const far = surface(900, 900, 200);

    lightSurfaces(document, 150, 120);

    expect(near.style.getPropertyValue('--reveal-on')).toBe('1');
    expect(near.style.getPropertyValue('--reveal-x')).toBe('50.0px');
    expect(near.style.getPropertyValue('--reveal-y')).toBe('20.0px');
    expect(far.style.getPropertyValue('--reveal-on')).toBe('0');
  });

  it('reaches a border up to the radius away', () => {
    const element = surface(0, 0, 100);

    lightSurfaces(document, 260, 50);
    expect(element.style.getPropertyValue('--reveal-on')).toBe('1');
    lightSurfaces(document, 280, 50);
    expect(element.style.getPropertyValue('--reveal-on')).toBe('0');
  });

  it('follows a scaled surface in its own coordinates', () => {
    const element = surface(0, 0, 200, 1.25);

    lightSurfaces(document, 125, 50);

    expect(element.style.getPropertyValue('--reveal-x')).toBe('100.0px');
    expect(element.style.getPropertyValue('--reveal-y')).toBe('40.0px');
  });

  it('goes out everywhere when the pointer is gone', () => {
    const element = surface(0, 0, 200);

    lightSurfaces(document, 10, 10);
    lightSurfaces(document, null, 0);

    expect(element.style.getPropertyValue('--reveal-on')).toBe('0');
  });
});

/**
 * Makes the page report a pointer that can hover, or not.
 *
 * @param canHover - Whether it can.
 * @returns The spy, to restore.
 */
function hovering(canHover: boolean) {
  const real = globalThis.matchMedia;

  return vi.spyOn(globalThis, 'matchMedia').mockImplementation((media) => {
    const list = real(media);

    Object.defineProperty(list, 'matches', { value: canHover && media === '(hover: hover)' });

    return list;
  });
}

describe('the listener', () => {
  it('does not listen for a finger', () => {
    const media = hovering(false);
    const listen = vi.spyOn(document, 'addEventListener');

    renderHook(() => {
      useRevealHighlight();
    });

    expect(listen).not.toHaveBeenCalledWith('pointermove', expect.any(Function), expect.anything());
    listen.mockRestore();
    media.mockRestore();
  });

  it('stops listening and leaves nothing lit when it goes', () => {
    const media = hovering(true);
    const element = surface(0, 0, 200);
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => {
      useRevealHighlight();
    });

    element.style.setProperty('--reveal-on', '1');
    unmount();

    expect(remove).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(element.style.getPropertyValue('--reveal-on')).toBe('0');
    remove.mockRestore();
    media.mockRestore();
  });
});
