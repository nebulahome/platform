/**
 * One integration in the grid: who it is, how it stands, and what has come in through it.
 *
 * The strip shows one glyph for each kind of device it brought, the commonest first, and how many
 * more there are. An integration that is still missing something shows that instead: its account,
 * its settings, its first device - a button that opens the app's own dialog over the page, for
 * somebody who may do it. Without the right the line under the name still says what is missing.
 *
 * At the top right, only what is worth a glance: it needs the internet, a release is out, the hub
 * has found devices of it that nobody has added - its page is where they are adopted.
 */
import { useTranslation } from 'react-i18next';

import type { DeviceView, IntegrationVendorView } from '@nebulahome/contracts';
import { TileAction, TileFact, type UiIconId } from '@nebulahome/ui';

import { BrandTile } from '@/components/brand-tile';
import { vendorStatusOf, type VendorStep } from '@/library/vendor-status';
import type { DeviceIcons } from '@/routes/library/device-icon';
import { deviceMembersOf } from '@/routes/library/device-members';
import { VendorLogo } from '@/routes/library/vendor-logo';

/** The glyph of each step. */
const STEP_ICONS: Readonly<Record<VendorStep['kind'], UiIconId>> = {
  'sign-in': 'user-round',
  'set-up': 'settings',
  'add-device': 'plus',
};

/** What the next step's button needs. */
type StepButtonProps = {
  readonly step: VendorStep;
  readonly onStep: (step: VendorStep) => void;
};

/**
 * The button of what is missing.
 *
 * @param props - See {@link StepButtonProps}.
 * @returns The button.
 */
function StepButton(props: StepButtonProps) {
  const { t } = useTranslation();

  const { step, onStep } = props;

  return (
    <TileAction
      isLabelShown
      icon={STEP_ICONS[step.kind]}
      label={
        step.kind === 'set-up'
          ? t('library.vendorContainers.setUp', 'Set up')
          : step.kind === 'add-device'
            ? t('library.vendorCard.addADevice', 'Add a device')
            : step.again === undefined
              ? t('library.vendorAccounts.signIn', 'Sign in')
              : t('library.vendorAccounts.signInAgain', 'Sign in again')
      }
      {...(step.kind === 'add-device' ? { shortLabel: t('library.vendorCard.add', 'Add') } : {})}
      onPress={() => {
        onStep(step);
      }}
    />
  );
}

/** What the card needs. */
export type VendorCardProps = {
  readonly vendor: IntegrationVendorView;

  /** Its devices; none for somebody who may not see them. */
  readonly devices?: readonly DeviceView[];

  /** The icons the devices carry. */
  readonly icons: DeviceIcons;

  /** How many of its devices were found on the network and not added; none when absent. */
  readonly foundCount?: number;

  /** What it is missing, when whoever looks may do something about it. */
  readonly step?: VendorStep | null;

  /** Opens the dialog of the step. */
  readonly onStep?: (step: VendorStep) => void;

  /** Rings once: it was just changed from here. */
  readonly isHighlighted?: boolean;
};

/**
 * Renders one vendor's card. The whole card is the link to the vendor's page.
 *
 * @param props - See {@link VendorCardProps}.
 * @returns The card.
 */
export function VendorCard(props: VendorCardProps) {
  const { t } = useTranslation();

  const {
    vendor,
    devices = [],
    icons,
    foundCount = 0,
    step = null,
    onStep,
    isHighlighted = false,
  } = props;
  const status = vendorStatusOf(vendor);
  const { update } = vendor;
  const hasStep = step !== null && onStep !== undefined;

  return (
    <BrandTile
      name={vendor.name}
      to={`/integrations/${vendor.id}`}
      mark={<VendorLogo vendor={vendor} size={40} />}
      tint={vendor.color ?? null}
      standing={{
        tone: status.tone,
        label: status.label,
        ...(vendor.deviceCount === 0
          ? {}
          : {
              detail: t('library.vendorCard.devices', {
                count: vendor.deviceCount,
                defaultValue_one: '{{count}} device',
                defaultValue_other: '{{count}} devices',
              }),
            }),
      }}
      facts={
        <>
          {vendor.internetRequired ? (
            <TileFact
              icon="globe"
              title={t('library.vendorCard.needsTheInternet', 'Needs the internet')}
            />
          ) : null}
          {update?.hasUpdate === true || update?.hasNewBuild === true ? (
            <TileFact
              icon="circle-arrow-up"
              tone="primary"
              title={
                update.hasUpdate && update.latestVersion !== null
                  ? t('packages.packageTile.versionUpdateIsOut', 'Version {{update}} is out', {
                      update: update.latestVersion,
                    })
                  : t('library.vendorCard.newBuild', 'A new build is ready')
              }
            />
          ) : null}
          {foundCount > 0 ? (
            <TileFact
              icon="radio"
              tone="cyan"
              title={t(
                'library.vendorCard.foundcountFoundOnThe',
                '{{foundCount}} found on the network',
                { foundCount: String(foundCount) },
              )}
            >
              {foundCount}
            </TileFact>
          ) : null}
        </>
      }
      members={deviceMembersOf(devices, icons)}
      membersTotal={devices.length}
      {...(hasStep ? { strip: <StepButton step={step} onStep={onStep} /> } : {})}
      isStripKept={hasStep}
      isIdle={vendor.deviceCount === 0}
      isHighlighted={isHighlighted}
    />
  );
}
