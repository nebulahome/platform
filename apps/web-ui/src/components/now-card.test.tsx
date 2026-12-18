/**
 * The "now" card and its pictures: the fact and its note, a threshold drawn as a sentence, a day
 * whose window crosses midnight.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AppIcon, DayStrip, NowCard, ReadingBar } from '@nebulahome/ui';

describe('NowCard', () => {
  it('says the fact under its label, the note under it, and tells a reader when it changes', () => {
    render(
      <NowCard
        tone="success"
        icon={<AppIcon id="circle-check" size={19} />}
        label="Right now"
        value="It holds"
        note="It is Thursday, 18:42."
        isLive
      />,
    );

    const card = screen.getByRole('region', { name: 'Right now' });

    expect(card.getAttribute('aria-live')).toBe('polite');
    expect(card.textContent).toContain('It holds');
    expect(card.textContent).toContain('It is Thursday, 18:42.');
  });
});

describe('ReadingBar', () => {
  it('is a picture named by its sentence, with its threshold and ends written', () => {
    render(
      <ReadingBar
        label="Lux is 32; it holds below 50"
        min={0}
        max={200}
        reading={32}
        line={{ at: 50, text: '50 lx' }}
        zones={[{ from: 0, to: 50, tone: 'lane' }]}
        ends={['0 lx', '200 lx']}
      />,
    );

    const bar = screen.getByRole('img', { name: 'Lux is 32; it holds below 50' });

    expect(bar.textContent).toContain('50 lx');
    expect(bar.textContent).toContain('200 lx');
  });
});

describe('DayStrip', () => {
  it('cuts a window across midnight into two pieces', () => {
    render(<DayStrip label="From 22:00 to 06:00" windows={[{ from: 1320, to: 360 }]} now={600} />);

    const strip = screen.getByRole('img', { name: 'From 22:00 to 06:00' });
    const pieces = [...strip.querySelectorAll<HTMLElement>('span[style]')].map(
      (piece) => piece.style.left,
    );

    expect(pieces).toEqual(['91.66666666666666%', '0%', '41.66666666666667%']);
    expect(strip.textContent).toContain('00061218' + '24');
  });
});
