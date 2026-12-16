/**
 * The tag mockups' sample tags, for the gallery: the "few" set (ten tags, three of them empty and
 * one carried by a role).
 */
import type { TagView } from '@nebulahome/contracts';

/**
 * A sample tag.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param color - Its colour.
 * @param icon - Its icon, or null.
 * @param deviceCount - How many devices carry it.
 * @param entityCount - How many entities carry it.
 * @returns The tag.
 */
function sample(
  id: string,
  name: string,
  color: TagView['color'],
  icon: string | null,
  deviceCount: number,
  entityCount: number,
): TagView {
  return {
    id,
    key: name.toLowerCase().replaceAll(' ', '_'),
    name,
    color,
    icon,
    deviceCount,
    entityCount,
  };
}

/** Esterno, the first of the "few" set. */
export const ESTERNO_TAG = sample('t1', 'Esterno', 'green', 'trees', 4, 1);

/** The "few" set. */
export const FEW_TAGS: readonly TagView[] = [
  ESTERNO_TAG,
  sample('t2', 'Batteria', 'amber', 'battery-medium', 6, 4),
  sample('t3', 'Luci notte', 'indigo', 'moon', 3, 0),
  sample('t4', 'Consumi', 'orange', 'zap', 0, 4),
  sample('t5', 'Sicurezza', 'red', 'shield', 4, 1),
  sample('t6', 'Vacanza', 'cyan', 'plane', 5, 0),
  sample('t7', 'Clima', 'teal', 'thermometer', 2, 3),
  sample('t8', 'Ospiti', 'pink', 'users', 4, 0),
  sample('t9', 'aaa', 'red', null, 0, 0),
  sample('t10', 'Natale', 'yellow', 'gift', 0, 0),
];
