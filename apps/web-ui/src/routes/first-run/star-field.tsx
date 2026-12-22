/**
 * The stars of the first run, in place of the picture's: scattered as in a sky, moving together.
 *
 * Decorative canvas art (RULES.md 15.3): its colours are the stylesheet's, beside the sky's own; it
 * draws nothing while the page is hidden and next to nothing once it is at rest - a wall tablet may
 * stay on this page for days - and with reduced motion it is drawn once and left alone. How it moves
 * is `star-motion.ts`.
 */
import { useEffect, useRef } from 'react';

import { isMotionReduced } from '@nebulahome/ui';

import {
  clamp,
  isAtRest,
  placeAt,
  skyAt,
  TURN_SECONDS,
  type Star,
} from '@/routes/first-run/star-motion';

/** How many stars there are, and on a window narrower than {@link NARROW_PX}. */
const STARS = 330;
const STARS_NARROW = 130;
const NARROW_PX = 720;

/** How long a trail a star leaves, in seconds of its own way. */
const TRAIL_SECONDS = 0.09;

/** How often the stars twinkle once the sky is at rest, in milliseconds: twelve times a second. */
const REST_FRAME_MS = 83;

/** When a sky that never moves settled: always. */
const LONG_AGO = Number.NEGATIVE_INFINITY;

/** The stylesheet's colours for a star, commonest last (`styles/globals.css`). */
const INKS = ['--sky-star-warm', '--sky-star-cool', '--sky-star'] as const;

/** One star, and how it looks. */
type DrawnStar = Star & {
  readonly size: number;
  readonly light: number;

  /** Where in its twinkle it is. */
  readonly phase: number;

  /** Which of {@link INKS} it has. */
  readonly ink: number;
};

/** What the stars need. */
export type StarFieldProps = {
  /** Whether the application is still working out what to show: the sky turns round the logo. */
  readonly isLoading: boolean;

  /** How far in one is: each step is one further, going back one less. */
  readonly depth: number;

  /** Whether one is passing through, into the application. */
  readonly isLeaving: boolean;
};

/**
 * Scatters the stars, evenly over the disc the sky turns in, so no corner is ever empty.
 *
 * @param count - How many.
 * @returns The stars.
 */
function scatter(count: number): DrawnStar[] {
  return Array.from({ length: count }, () => {
    const size = 0.48 + Math.random() ** 3.2 * 1.1;
    const tint = Math.random();

    return {
      angle: Math.random() * Math.PI * 2,
      radius: Math.sqrt(Math.random()),
      near: Math.random(),
      size,
      light: 0.34 + Math.random() * 0.34 + size * 0.2,
      phase: Math.random() * 7,
      ink: tint < 0.14 ? 0 : tint < 0.4 ? 1 : 2,
    };
  });
}

/**
 * Renders the stars.
 *
 * @param props - See {@link StarFieldProps}.
 * @returns The canvas, over the clouds and out of reach of the pointer and screen readers.
 */
export function StarField(props: StarFieldProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);

  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext('2d') ?? null;

    if (element === null || pen === null) {
      return undefined;
    }

    const isStill = isMotionReduced();
    const stars = scatter(globalThis.innerWidth < NARROW_PX ? STARS_NARROW : STARS);
    const turns: { at: number; way: number }[] = [];
    let { depth } = latest.current;
    let settledAt: number | null = isStill || !latest.current.isLoading ? LONG_AGO : null;
    let leftAt: number | null = null;
    let turned = 0;
    let before = performance.now();
    let frame = 0;
    let timer = 0;
    let inks: readonly string[] = [];

    /** Reads the stars' colours off the theme there is now. */
    const readInks = (): void => {
      const style = getComputedStyle(element);

      inks = INKS.map((name) => style.getPropertyValue(name).trim());
    };

    /**
     * Draws a star, its trail when it moves, and the soft halo of the brightest.
     *
     * @param star - The star.
     * @param now - The moment, for its twinkle.
     * @param moment - How the sky moves.
     * @param width - The window's width.
     * @param height - Its height.
     */
    const drawStar = (
      star: DrawnStar,
      now: number,
      moment: ReturnType<typeof skyAt>,
      width: number,
      height: number,
    ): void => {
      const reach = (Math.hypot(width, height) / 2) * 1.12;
      /**
       * Where it is in the window, or was a moment before.
       *
       * @param secondsAgo - How long before.
       * @returns The point.
       */
      const at = (secondsAgo: number): readonly [number, number] => {
        const place = placeAt(star, moment, turned, secondsAgo);

        return [
          width / 2 + Math.cos(place.angle) * place.distance * reach,
          height / 2 + Math.sin(place.angle) * place.distance * reach,
        ];
      };
      const [x, y] = at(0);

      if (x < -60 || x > width + 60 || y < -60 || y > height + 60) {
        return;
      }

      const ink = inks[star.ink] ?? '';
      // Fainter near the middle, where the words are.
      const away = clamp((Math.hypot(x - width / 2, y - height / 2) - 110) / 240);
      const twinkle = isStill ? 1 : 0.86 + 0.14 * Math.sin(now / 1100 + star.phase);
      const alpha = clamp(
        (star.light * 0.78 + moment.glow) *
          twinkle *
          (0.4 + 0.6 * away) *
          (1 - clamp((moment.passed - 0.55) / 0.45)),
      );
      const tail = at(TRAIL_SECONDS);

      if (Math.hypot(x - tail[0], y - tail[1]) > 1.5) {
        const middle = at(TRAIL_SECONDS / 2);

        // Two lengths, the older one fainter: a trail that goes out behind the star.
        pen.lineWidth = star.size * 1.5;

        for (const [from, to, share] of [
          [tail, middle, 0.07],
          [middle, [x, y], 0.2],
        ] as const) {
          pen.beginPath();
          pen.moveTo(from[0], from[1]);
          pen.lineTo(to[0], to[1]);
          pen.strokeStyle = `rgb(${ink} / ${String(alpha * share)})`;
          pen.stroke();
        }
      }

      const halo = (star.size - 1) * 14;

      if (halo > 1) {
        const glow = pen.createRadialGradient(x, y, 0, x, y, halo);

        glow.addColorStop(0, `rgb(${ink} / ${String(alpha * 0.4)})`);
        glow.addColorStop(0.35, `rgb(${ink} / ${String(alpha * 0.1)})`);
        glow.addColorStop(1, `rgb(${ink} / 0)`);
        pen.fillStyle = glow;
        pen.fillRect(x - halo, y - halo, halo * 2, halo * 2);
      }

      pen.beginPath();
      pen.arc(x, y, star.size, 0, Math.PI * 2);
      pen.fillStyle = `rgb(${ink} / ${String(alpha)})`;
      pen.fill();
    };

    /**
     * Draws the sky as it is now, and says when to draw it next: at once while it moves, now and
     * then once it is at rest, never when motion is reduced.
     *
     * @param now - The moment, as `requestAnimationFrame` gives it.
     */
    const draw = (now: number): void => {
      const { isLoading, isLeaving, depth: wanted } = latest.current;
      const scale = Math.min(2, globalThis.devicePixelRatio);
      const width = element.clientWidth;
      const height = element.clientHeight;

      if (!isStill) {
        settledAt ??= isLoading ? null : now;
        leftAt = isLeaving ? (leftAt ?? now) : null;

        if (wanted !== depth) {
          turns.push({ at: now, way: wanted - depth });
          depth = wanted;
        }

        while (turns[0] !== undefined && now - turns[0].at > TURN_SECONDS * 1000) {
          turns.shift();
        }
      }

      const state = { settledAt, turns, leftAt };
      const moment = skyAt(now, state);

      // A page that was away for a while does not leap: a twentieth of a second at most.
      turned = (turned + moment.speed * Math.min(0.05, (now - before) / 1000)) % (Math.PI * 2);
      before = now;

      if (
        element.width !== Math.round(width * scale) ||
        element.height !== Math.round(height * scale)
      ) {
        element.width = Math.round(width * scale);
        element.height = Math.round(height * scale);
      }

      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.lineCap = 'round';

      for (const star of stars) {
        drawStar(star, now, moment, width, height);
      }

      if (isStill) {
        return;
      }

      if (isAtRest(now, state)) {
        timer = window.setTimeout(() => {
          frame = requestAnimationFrame(draw);
        }, REST_FRAME_MS);
      } else {
        frame = requestAnimationFrame(draw);
      }
    };

    /** Takes the theme's colours again, and draws the sky that would not draw itself. */
    const refresh = (): void => {
      readInks();

      if (isStill) {
        draw(performance.now());
      }
    };

    const theme = new MutationObserver(refresh);
    const system = globalThis.matchMedia('(prefers-color-scheme: light)');

    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    system.addEventListener('change', refresh);
    globalThis.addEventListener('resize', refresh);
    readInks();
    draw(before);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      theme.disconnect();
      system.removeEventListener('change', refresh);
      globalThis.removeEventListener('resize', refresh);
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      className="sky-star-field pointer-events-none fixed inset-0 size-full animate-fade-in [animation-duration:400ms]"
    />
  );
}
