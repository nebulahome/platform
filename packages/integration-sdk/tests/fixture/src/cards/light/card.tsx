import './card.css';

import { CardHeading, StatusDot } from '@nebulahome/integration-sdk/components';
import { useDevice, useTranslation, type CardProps } from '@nebulahome/integration-sdk/ui';

import { KEYS } from '../../drivers/light/keys.js';

/**
 * One light: its name, and whether it is on.
 *
 * @param props - The card's props; `options.device` is the chosen light.
 * @returns The card.
 */
export default function LightCard({ options }: CardProps<{ device: string }>) {
  const light = useDevice(options.device);
  const { t } = useTranslation();

  if (light === undefined) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      <CardHeading title={light.name} subtitle={light.entity(KEYS.light)?.name ?? null} />
      <StatusDot tone={light.isAvailable ? 'success' : 'neutral'} title={t('cards.light.on', 'On')} />
    </div>
  );
}
