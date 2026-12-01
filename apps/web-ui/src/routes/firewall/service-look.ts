/**
 * How a part of Nebula looks on the firewall page: its icon and its colour, in the Traffic card's service pills and
 * in the Filter sheet. The computer's other programs (`other`) are only counted: dashed, grey, never a filter.
 */
import type { UiIconId } from '@nebulahome/ui';

/** A part's look: its icon and its chip. */
export type ServiceLook = { readonly icon: UiIconId; readonly chip: string; readonly text: string };

/**
 * A part of Nebula's icon and colour.
 *
 * @param service - The part.
 * @returns Its icon and its classes.
 */
export function lookOf(service: string): ServiceLook {
  if (service.startsWith('container:'))
    return { icon: 'container', chip: 'bg-tag-violet/14 text-tag-violet', text: 'text-tag-violet' };
  if (service.startsWith('package:'))
    return { icon: 'package', chip: 'bg-tag-pink/14 text-tag-pink', text: 'text-tag-pink' };
  switch (service) {
    case 'web':
      return { icon: 'monitor', chip: 'bg-primary/14 text-primary', text: 'text-primary' };
    case 'mqtt':
      return { icon: 'radio-tower', chip: 'bg-tag-teal/14 text-tag-teal', text: 'text-tag-teal' };
    case 'integrations':
      return { icon: 'cpu', chip: 'bg-tag-blue/14 text-tag-blue', text: 'text-tag-blue' };
    case 'updates':
    case 'cloud':
      return { icon: 'cloud', chip: 'bg-tag-cyan/14 text-tag-cyan', text: 'text-tag-cyan' };
    case 'other':
      return { icon: 'server', chip: 'text-foreground-subtle', text: 'text-foreground-subtle' };
    default:
      return { icon: 'network', chip: 'bg-tag-indigo/14 text-tag-indigo', text: 'text-tag-indigo' };
  }
}
