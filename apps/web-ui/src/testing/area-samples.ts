/**
 * The areas mockups' sample house, for the gallery: Casa on two floors (Piano Terra and Secondo
 * Piano, each with a Bagno), and a taller house whose floors fill a list.
 */
import type { AreaView } from '@nebulahome/contracts';

import { anArea } from '@/testing/fixtures';

/** The sample house's areas: two floors, five rooms, two of them called Bagno. */
export const AREA_SAMPLE_AREAS: readonly AreaView[] = [
  anArea('casa', 'house', null, {
    name: 'Casa',
    icon: 'house',
    latitude: 45.3452,
    longitude: 10.7368,
    radius: 250,
  }),
  anArea('piano_terra', 'floor', 'casa', { name: 'Piano Terra', level: 0 }),
  anArea('secondo_piano', 'floor', 'casa', { name: 'Secondo Piano', level: 1 }),
  anArea('cucina', 'room', 'piano_terra', {
    name: 'Cucina',
    icon: 'cooking-pot',
    sortOrder: 10,
    deviceCount: 4,
  }),
  anArea('bagno', 'room', 'piano_terra', {
    name: 'Bagno',
    icon: 'bath',
    sortOrder: 20,
    deviceCount: 1,
  }),
  anArea('sala', 'room', 'piano_terra', {
    name: 'Sala',
    icon: 'sofa',
    sortOrder: 30,
    deviceCount: 14,
  }),
  anArea('camera', 'room', 'secondo_piano', {
    name: 'Camera',
    icon: 'bed-double',
    sortOrder: 10,
    deviceCount: 3,
  }),
  anArea('bagno_2', 'room', 'secondo_piano', { name: 'Bagno', icon: 'bath', sortOrder: 20 }),
];

/** A house of six floors and a few more rooms: lists that scroll, recents that show. */
export const TALL_AREA_SAMPLES: readonly AreaView[] = [
  ...AREA_SAMPLE_AREAS,
  anArea('cantina', 'floor', 'casa', { name: 'Cantina', level: -1 }),
  anArea('terzo_piano', 'floor', 'casa', { name: 'Terzo Piano', level: 2 }),
  anArea('quarto_piano', 'floor', 'casa', { name: 'Quarto Piano', level: 3 }),
  anArea('mansarda', 'floor', 'casa', { name: 'Mansarda', level: 4 }),
  anArea('studio', 'room', 'terzo_piano', { name: 'Studio', icon: 'briefcase', deviceCount: 2 }),
  anArea('lavanderia', 'room', 'cantina', { name: 'Lavanderia', icon: 'washing-machine' }),
  anArea('garage', 'room', 'cantina', { name: 'Garage', icon: 'car', color: 'blue' }),
];
