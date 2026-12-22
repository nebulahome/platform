/**
 * What stands in the place of the actions while blocks are being chosen on a phone: how many, a
 * way to let them go, and Set together, which opens their panel.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, IconButton, Island } from '@nebulahome/ui';

import { PHONE_BAR } from '@/routes/library/editor/islands/phone-bar';
import { useScene } from '@/routes/library/scene-editor/scene-store';

/**
 * Renders the bar.
 *
 * @returns The bar.
 */
export function HoldBar() {
  const { t } = useTranslation();
  const count = useScene((state) => state.picked.size);
  const settle = useScene((state) => state.settle);

  return (
    <Island label={t('sceneEditor.hold.label', 'Choosing')} className={`${PHONE_BAR} gap-2`}>
      <IconButton
        label={t('common.cancel', 'Cancel')}
        size="large"
        className="size-11"
        onClick={() => {
          settle(false);
        }}
      >
        <AppIcon id="x" size={16} />
      </IconButton>
      <b className="grow text-ui font-medium" role="status">
        {t('sceneEditor.several.title', {
          count,
          defaultValue_one: '{{count}} selected',
          defaultValue_other: '{{count}} selected',
        })}
      </b>
      <Button
        className="h-12 shrink-0 rounded-[14px]"
        onClick={() => {
          settle(true);
        }}
      >
        <AppIcon id="sliders-horizontal" size={15} />
        {t('sceneEditor.several.kicker', 'Set together')}
      </Button>
    </Island>
  );
}
