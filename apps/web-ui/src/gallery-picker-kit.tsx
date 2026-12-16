/**
 * The gallery's picker kit: the parts the Areas and Tags pages and their pickers are built from,
 * each in every state it has. Development only.
 */
import { useState } from 'react';

import { TAG_COLORS, type TagColor } from '@nebulahome/contracts';
import {
  AppIcon,
  CheckMark,
  cn,
  ColorSwatches,
  IconWell,
  NEUTRAL_HUE_CLASS,
  TAG_HUE_CLASSES,
} from '@nebulahome/ui';

/** Every size an icon well comes in. */
const WELL_SIZES = [28, 32, 36, 40, 44, 48] as const;

/**
 * The box of a checkbox, without a checkbox: empty, ticked, partly ticked, and as a warning.
 *
 * @returns The sample.
 */
export function CheckMarkSample() {
  return (
    <div className="flex items-center gap-4">
      <CheckMark state={false} />
      <CheckMark state />
      <CheckMark state="mixed" />
      <CheckMark state tone="warning" />
      <CheckMark state="mixed" tone="warning" />
    </div>
  );
}

/**
 * Icon wells in every size, neutral, solid, dashed, in a tag colour and round.
 *
 * @returns The sample.
 */
export function IconWellVariantsSample() {
  return (
    <div className="flex flex-col gap-3">
      {WELL_SIZES.map((size) => (
        <div key={size} className="flex items-center gap-3">
          <IconWell size={size}>
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} tone="solid">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} look="dashed">
            <AppIcon id="map-pin" size={16} />
          </IconWell>
          <IconWell size={size} tagColor="teal">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} tagColor="teal" look="framed">
            <AppIcon id="house" size={16} />
          </IconWell>
          <IconWell size={size} shape="round">
            <AppIcon id="house" size={16} />
          </IconWell>
        </div>
      ))}
    </div>
  );
}

/**
 * The hue each palette colour sets for a wash, and the neutral grey, each as a small washed square.
 *
 * @returns The sample.
 */
export function HueClassesSample() {
  return (
    <div className="flex flex-wrap gap-2">
      {TAG_COLORS.map((color) => (
        <span
          key={color}
          title={color}
          className={cn(
            'size-10 rounded-tile border border-border bg-[radial-gradient(120%_90%_at_0_0,color-mix(in_srgb,var(--hue)_35%,transparent),transparent_70%)]',
            TAG_HUE_CLASSES[color],
          )}
        />
      ))}
      <span
        title="neutral"
        className={cn(
          'size-10 rounded-tile border border-border bg-[radial-gradient(120%_90%_at_0_0,color-mix(in_srgb,var(--hue)_35%,transparent),transparent_70%)]',
          NEUTRAL_HUE_CLASS,
        )}
      />
    </div>
  );
}

/** The eight colours a room offers. */
const ROOM_COLORS: readonly TagColor[] = [
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'violet',
  'pink',
];

/**
 * The palette as a room offers it: Auto and eight colours, small and medium.
 *
 * @returns The sample.
 */
export function ColorSwatchesVariantsSample() {
  const [color, setColor] = useState<TagColor | null>(null);
  const [autoColor, setAutoColor] = useState<TagColor | null>('amber');
  const auto = {
    label: 'Auto',
    color: autoColor,
    /** Chooses Auto: no colour of its own. */
    onChoose: (): void => {
      setColor(null);
    },
  };

  return (
    <div className="flex flex-col gap-4">
      <ColorSwatches
        label="Colour (small)"
        value={color}
        colors={ROOM_COLORS}
        auto={auto}
        onChange={setColor}
      />
      <ColorSwatches
        label="Colour (medium)"
        size="medium"
        value={color}
        colors={ROOM_COLORS}
        auto={auto}
        onChange={setColor}
      />
      <button
        type="button"
        className="w-fit text-ui-sm text-primary"
        onClick={() => {
          setAutoColor(autoColor === 'amber' ? null : 'amber');
        }}
      >
        Toggle what Auto stands for (amber / none)
      </button>
    </div>
  );
}
