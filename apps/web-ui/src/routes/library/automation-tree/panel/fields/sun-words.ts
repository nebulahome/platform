/**
 * The sun as the panels say it (Appendix C §10.1, §10.2): its sixteen moments in their groups, each
 * with a glyph and a line, and the nine phases a condition can ask about.
 */
import type { SunEvent, SunPhase } from '@nebulahome/contracts';
import type { UiIconId } from '@nebulahome/ui';

import { defineMessage, text, type Message } from '@/i18n/messages';
import type { ChoiceOption } from '@/routes/library/automation-tree/panel/fields/one-of';

/** The groups the moments are listed under. */
const GROUPS = {
  riseSet: defineMessage('automationPanels.sun.groups.riseSet', 'Sunrise and sunset'),
  twilight: defineMessage('automationPanels.sun.groups.twilight', 'Twilight'),
  highLow: defineMessage('automationPanels.sun.groups.highLow', 'Highest and lowest'),
  golden: defineMessage('automationPanels.sun.groups.golden', 'Golden hour'),
  blue: defineMessage('automationPanels.sun.groups.blue', 'Blue hour'),
  poles: defineMessage('automationPanels.sun.groups.poles', 'Near the poles'),
  elevation: defineMessage('automationPanels.sun.groups.elevation', 'By elevation'),
} as const;

/** One moment: its words, its glyph, its line and its group. */
type Moment = {
  readonly label: Message;
  readonly icon: UiIconId;
  readonly note: Message;
  readonly group: keyof typeof GROUPS;
};

/** The moments, in the order of a day. */
export const SUN_MOMENTS: Readonly<Record<SunEvent, Moment>> = {
  sunrise: {
    label: defineMessage('automationPanels.sun.sunrise', 'Sunrise'),
    icon: 'sunrise',
    note: defineMessage('automationPanels.sun.sunriseNote', 'The sun clears the horizon'),
    group: 'riseSet',
  },
  sunset: {
    label: defineMessage('automationPanels.sun.sunset', 'Sunset'),
    icon: 'sunset',
    note: defineMessage('automationPanels.sun.sunsetNote', 'The sun goes under'),
    group: 'riseSet',
  },
  dawn: {
    label: defineMessage('automationPanels.sun.dawn', 'Dawn'),
    icon: 'sun-dim',
    note: defineMessage('automationPanels.sun.dawnNote', 'First light, sun at −6°'),
    group: 'twilight',
  },
  dusk: {
    label: defineMessage('automationPanels.sun.dusk', 'Dusk'),
    icon: 'moon',
    note: defineMessage('automationPanels.sun.duskNote', 'Last light, sun at −6°'),
    group: 'twilight',
  },
  solar_noon: {
    label: defineMessage('automationPanels.sun.noon', 'Solar noon'),
    icon: 'sun',
    note: defineMessage('automationPanels.sun.noonNote', 'The sun at its highest'),
    group: 'highLow',
  },
  solar_midnight: {
    label: defineMessage('automationPanels.sun.midnight', 'Solar midnight'),
    icon: 'moon-star',
    note: defineMessage('automationPanels.sun.midnightNote', 'The sun at its lowest'),
    group: 'highLow',
  },
  golden_hour_start: {
    label: defineMessage('automationPanels.sun.goldenStart', 'Golden hour starts'),
    icon: 'sun-medium',
    note: defineMessage('automationPanels.sun.goldenStartNote', 'Warm low light begins'),
    group: 'golden',
  },
  golden_hour_end: {
    label: defineMessage('automationPanels.sun.goldenEnd', 'Golden hour ends'),
    icon: 'sun-medium',
    note: defineMessage('automationPanels.sun.goldenEndNote', 'Warm low light ends'),
    group: 'golden',
  },
  blue_hour_start: {
    label: defineMessage('automationPanels.sun.blueStart', 'Blue hour starts'),
    icon: 'cloud-moon',
    note: defineMessage('automationPanels.sun.blueStartNote', 'Deep blue sky begins'),
    group: 'blue',
  },
  blue_hour_end: {
    label: defineMessage('automationPanels.sun.blueEnd', 'Blue hour ends'),
    icon: 'cloud-moon',
    note: defineMessage('automationPanels.sun.blueEndNote', 'Deep blue sky ends'),
    group: 'blue',
  },
  midnight_sun_start: {
    label: defineMessage('automationPanels.sun.midnightSunStart', 'Midnight sun starts'),
    icon: 'sun',
    note: defineMessage('automationPanels.sun.midnightSunStartNote', 'The sun stops setting'),
    group: 'poles',
  },
  midnight_sun_end: {
    label: defineMessage('automationPanels.sun.midnightSunEnd', 'Midnight sun ends'),
    icon: 'sun',
    note: defineMessage('automationPanels.sun.midnightSunEndNote', 'The sun sets again'),
    group: 'poles',
  },
  polar_night_start: {
    label: defineMessage('automationPanels.sun.polarNightStart', 'Polar night starts'),
    icon: 'moon',
    note: defineMessage('automationPanels.sun.polarNightStartNote', 'The sun stops rising'),
    group: 'poles',
  },
  polar_night_end: {
    label: defineMessage('automationPanels.sun.polarNightEnd', 'Polar night ends'),
    icon: 'moon',
    note: defineMessage('automationPanels.sun.polarNightEndNote', 'The sun rises again'),
    group: 'poles',
  },
  elevation_crossed: {
    label: defineMessage('automationPanels.sun.crossed', 'Crosses an elevation'),
    icon: 'move-vertical',
    note: defineMessage('automationPanels.sun.crossedNote', 'The sun passes an angle you set'),
    group: 'elevation',
  },
  elevation_changed: {
    label: defineMessage('automationPanels.sun.changed', 'Elevation changes'),
    icon: 'activity',
    note: defineMessage('automationPanels.sun.changedNote', 'About once a minute'),
    group: 'elevation',
  },
};

/** The moments near the poles: they happen a few times a year, far north or south. */
export const POLAR_MOMENTS: ReadonlySet<SunEvent> = new Set<SunEvent>([
  'midnight_sun_start',
  'midnight_sun_end',
  'polar_night_start',
  'polar_night_end',
]);

/**
 * The moments as a menu offers them.
 *
 * @returns The options, in the language spoken now.
 */
export function sunMomentOptions(): ChoiceOption[] {
  return (Object.entries(SUN_MOMENTS) as [SunEvent, Moment][]).map(([value, moment]) => ({
    value,
    label: text(moment.label),
    icon: moment.icon,
    note: text(moment.note),
    group: text(GROUPS[moment.group]),
  }));
}

/** One phase: its words, its glyph, its line. */
type Phase = { readonly label: Message; readonly icon: UiIconId; readonly note: Message };

/** The phases a condition can ask about. */
export const SUN_PHASE_WORDS: Readonly<Record<SunPhase, Phase>> = {
  day: {
    label: defineMessage('automationPanels.sun.phases.day', 'Day'),
    icon: 'sun',
    note: defineMessage('automationPanels.sun.phases.dayNote', 'Above the horizon'),
  },
  twilight: {
    label: defineMessage('automationPanels.sun.phases.twilight', 'Twilight'),
    icon: 'sunset',
    note: defineMessage('automationPanels.sun.phases.twilightNote', 'Between −6° and the horizon'),
  },
  night: {
    label: defineMessage('automationPanels.sun.phases.night', 'Night'),
    icon: 'moon',
    note: defineMessage('automationPanels.sun.phases.nightNote', 'Below −6°'),
  },
  golden_hour: {
    label: defineMessage('automationPanels.sun.phases.golden', 'Golden hour'),
    icon: 'sun-medium',
    note: defineMessage('automationPanels.sun.phases.goldenNote', 'Low warm light, −4° to 6°'),
  },
  blue_hour: {
    label: defineMessage('automationPanels.sun.phases.blue', 'Blue hour'),
    icon: 'cloud-moon',
    note: defineMessage('automationPanels.sun.phases.blueNote', 'Deep blue, −6° to −4°'),
  },
  midnight_sun: {
    label: defineMessage('automationPanels.sun.phases.midnightSun', 'Midnight sun'),
    icon: 'sun',
    note: defineMessage('automationPanels.sun.phases.polarNote', 'All day, near the poles'),
  },
  polar_night: {
    label: defineMessage('automationPanels.sun.phases.polarNight', 'Polar night'),
    icon: 'moon-star',
    note: defineMessage('automationPanels.sun.phases.polarNote', 'All day, near the poles'),
  },
  above: {
    label: defineMessage('automationPanels.sun.phases.above', 'Above an elevation'),
    icon: 'arrow-up',
    note: defineMessage('automationPanels.sun.phases.aboveNote', 'Higher than an angle you set'),
  },
  below: {
    label: defineMessage('automationPanels.sun.phases.below', 'Below an elevation'),
    icon: 'arrow-down',
    note: defineMessage('automationPanels.sun.phases.belowNote', 'Lower than an angle you set'),
  },
};

/** The phases a part of the day can narrow: all but the whole-day ones near the poles. */
export const PERIOD_PHASES: ReadonlySet<SunPhase> = new Set<SunPhase>([
  'day',
  'twilight',
  'night',
  'golden_hour',
  'blue_hour',
  'above',
  'below',
]);
