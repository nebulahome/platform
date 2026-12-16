/**
 * What recognition may end in besides a new device (ROOT PLAN_INTEGRATIONS_V2.md §5.8): the device
 * is already in the house on this connection; it is in the house another way (a twin); or nothing
 * answered, and the device may only be asleep. Each has one next step, and a device already in
 * the house is never added twice.
 */
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { DiscoveredDevice } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  buttonFace,
  Callout,
  ChoiceCard,
  ChoiceCards,
  ListRow,
  RowList,
} from '@nebulahome/ui';

import { devicePath } from '@/routes/library/device/device-path';

/** What the "already added" body needs. */
export type AlreadyAddedProps = {
  /** The device recognised; its `existingDevice` is set. */
  readonly candidate: DiscoveredDevice;
};

/**
 * The device at this address is already in the house on this connection: open it, or try
 * another address.
 *
 * @param props - See {@link AlreadyAddedProps}.
 * @returns The body.
 */
export function AlreadyAdded(props: AlreadyAddedProps) {
  const { t } = useTranslation();
  const existing = props.candidate.existingDevice;

  if (existing === null) {
    return null;
  }

  return (
    <RowList>
      <ListRow
        icon={<AppIcon id="plug" size={16} />}
        title={existing.name}
        subtitle={[props.candidate.model, props.candidate.address].filter(Boolean).join(' · ')}
        trailing={
          <Link
            to={devicePath(existing.deviceId)}
            className={buttonFace({ variant: 'ghost', size: 'compact' })}
          >
            {t('library.addDevice.open', 'Open')}
            <AppIcon id="arrow-up-right" size={14} />
          </Link>
        }
      />
    </RowList>
  );
}

/** What the twin choice needs. */
export type TwinChoiceProps = {
  /** The device recognised; its `twinOf` is set. */
  readonly candidate: DiscoveredDevice;

  /** Whether it joins the device in the house as a second way. */
  readonly isSecondWay: boolean;

  /**
   * Called when the choice changes.
   *
   * @param isSecondWay - Whether it is a second way now.
   */
  readonly onChange: (isSecondWay: boolean) => void;
};

/**
 * The same hardware is already in the house through another connection: add this as a second
 * way into it (the default), or as a device of its own.
 *
 * @param props - See {@link TwinChoiceProps}.
 * @returns The body.
 */
export function TwinChoice(props: TwinChoiceProps) {
  const { t } = useTranslation();
  const twin = props.candidate.twinOf;

  if (twin === null) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4">
      <Callout
        tone="info"
        icon="link-2"
        title={t('library.addDevice.sameHardwareAs', 'Same hardware as {{name}}', {
          name: twin.name,
        })}
      >
        <p className="text-ui-sm text-foreground-muted">
          {props.candidate.mac === null
            ? t(
                'library.addDevice.itsSerialMatches',
                'Its serial number matches the one the other way reported.',
              )
            : t(
                'library.addDevice.itsMacMatches',
                'Its MAC address, {{mac}}, matches the one the other way reported.',
                { mac: props.candidate.mac },
              )}
        </p>
      </Callout>

      <ChoiceCards
        label={t('library.addDevice.alreadyInTheHouse', 'Already in the house another way')}
      >
        <ChoiceCard
          isChosen={props.isSecondWay}
          onSelect={() => {
            props.onChange(true);
          }}
          className="py-3.5"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-ui font-medium text-foreground">
              {t('library.addDevice.addAsSecondWay', 'Add it as a second way into {{name}}', {
                name: twin.name,
              })}
            </span>
            <span className="text-ui-sm text-foreground-muted">
              {t(
                'library.addDevice.secondWayNote',
                'One device with two ways in. Nebula reads it through whichever answers best and keeps working if one stops.',
              )}
            </span>
          </span>
        </ChoiceCard>
        <ChoiceCard
          isChosen={!props.isSecondWay}
          onSelect={() => {
            props.onChange(false);
          }}
          className="py-3.5"
        >
          <span className="flex flex-col gap-0.5">
            <span className="text-ui font-medium text-foreground">
              {t('library.addDevice.addAsSeparate', 'Add it as a separate device')}
            </span>
            <span className="text-ui-sm text-foreground-muted">
              {t(
                'library.addDevice.separateNote',
                'Two devices in the list, each with its own controls and readings.',
              )}
            </span>
          </span>
        </ChoiceCard>
      </ChoiceCards>
    </div>
  );
}

/** What the "no answer" body needs. */
export type NoAnswerProps = {
  /** Asks again, with the same fields. */
  readonly onTryAgain: () => void;

  /** Adds the device without an answer: Details with the model to pick. */
  readonly onAddAnyway: () => void;

  /** Whether it is asking again. */
  readonly isBusy: boolean;
};

/**
 * Nothing answered: the device may be asleep. Ask again, or add it now and let it be recognised
 * when it wakes.
 *
 * @param props - See {@link NoAnswerProps}.
 * @returns The body.
 */
export function NoAnswer(props: NoAnswerProps) {
  const { t } = useTranslation();

  return (
    <Callout
      tone="warning"
      icon="moon"
      title={t('library.addDevice.mayBeAsleep', 'It may be asleep')}
    >
      <p className="text-ui-sm leading-relaxed text-foreground-muted">
        {t(
          'library.addDevice.asleepNote',
          'Battery devices sleep between readings: wake it and try again, or add it now and Nebula recognises it the next time it wakes.',
        )}
      </p>
      <span className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="compact" isBusy={props.isBusy} onClick={props.onTryAgain}>
          <AppIcon id="refresh-cw" size={14} />
          {t('library.addDevice.tryAgain', 'Try again')}
        </Button>
        <Button variant="bare" size="compact" disabled={props.isBusy} onClick={props.onAddAnyway}>
          {t('library.addDevice.addItAnyway', 'Add it anyway')}
        </Button>
      </span>
    </Callout>
  );
}
