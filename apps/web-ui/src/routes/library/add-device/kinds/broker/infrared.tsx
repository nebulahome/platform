/**
 * Infrared's steps in the Add device wizard: Blaster, Type, Buttons, then Details.
 *
 * **Blaster** - which blaster sends the remote's codes: online ones to pick, an offline one
 * greyed. **Type** - what the remote is for, six tiles. **Buttons** - learn them from the remote,
 * import codes written down elsewhere, or later. **Details** names the remote and puts it in a
 * room; Add device makes it, and the wizard lands on its page with the learn or import dialog
 * already open when one was chosen.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import {
  INFRARED_REMOTE_KINDS,
  type InfraredRemote,
  type InfraredRemoteKind,
} from '@nebulahome/contracts';
import {
  AppIcon,
  ChoiceCard,
  ChoiceCards,
  cn,
  DeviceTag,
  IconWell,
  StatusDot,
  type UiIconId,
} from '@nebulahome/ui';

import { Loaded } from '@/components/loaded';
import { ContinueButton, StepFooter, StepHead } from '@/components/wizard-parts';
import { signalled } from '@/lib/signalled';
import { updateDevice } from '@/library/api';
import { BROKER_QUERY_KEYS } from '@/library/brokers-api';
import {
  fetchInfraredBlasters,
  fetchInfraredRemotes,
  INFRARED_QUERY_KEYS,
  saveInfraredRemote,
} from '@/library/infrared-api';
import { initialDetails } from '@/routes/library/add-device/details-step';
import {
  BrokerDetails,
  deviceArrived,
  useBrokerVendor,
  type DetailsInput,
} from '@/routes/library/add-device/kinds/broker/broker-details';
import type { BrokerFlowProps } from '@/routes/library/add-device/kinds/broker/props';
import {
  INFRARED_TEXT,
  KIND_ICONS,
  kindName,
} from '@/routes/library/broker-infrared/infrared-parts';
import { remotePath } from '@/routes/library/broker-infrared/infrared-tabs';
import { EmptyLine } from '@/routes/library/broker-parts';
import { useAreas } from '@/routes/library/use-areas';

/** What the remote's page opens with, once it is made. */
type FirstButtons = 'learn' | 'import' | 'later';

/** Where the flow stands. */
type Phase = 'blaster' | 'type' | 'buttons' | 'details';

/** The phases in order, as the stepper counts them. */
const PHASES: readonly Phase[] = ['blaster', 'type', 'buttons', 'details'];

/**
 * Renders Infrared's steps.
 *
 * @param props - See {@link BrokerFlowProps}.
 * @returns The current step.
 */
export function InfraredFlow(props: BrokerFlowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { roomOf } = useAreas();
  const owner = useBrokerVendor('infrared', props.vendor, props.connection);
  const blasters = useQuery({
    queryKey: INFRARED_QUERY_KEYS.blasters,
    queryFn: signalled(fetchInfraredBlasters),
  });
  const blasterList = blasters.data ?? [];
  const [phase, setPhase] = useState<Phase>('blaster');
  const [picked, setPicked] = useState<string | null>(null);
  const blasterId = picked ?? blasterList.find((each) => each.isOnline)?.deviceId ?? null;
  const blaster = blasterList.find((each) => each.deviceId === blasterId);
  const [kind, setKind] = useState<InfraredRemoteKind>('tv');
  const [first, setFirst] = useState<FirstButtons>('learn');
  // The remote, once made: a second try saves it again rather than twice.
  const saved = useRef<InfraredRemote | undefined>(undefined);
  const { onLine } = props;
  const through =
    phase === 'blaster' || blaster === undefined
      ? t('library.addDevice.broker.infraredLine', 'Which blaster sends its codes')
      : t('brokers.infrared.add.through', 'Through {{blaster}}', { blaster: blaster.name });

  useEffect(() => {
    onLine?.(through);
  }, [onLine, through]);

  const steps = [
    ...props.leading,
    t('brokers.infrared.add.blaster', 'Blaster'),
    t('library.addDevice.broker.type', 'Type'),
    t('library.addDevice.broker.buttons', 'Buttons'),
    t('library.addDevice.stepDetails', 'Details'),
  ];
  const at = props.leading.length + PHASES.indexOf(phase);

  /**
   * Makes the remote, and puts the icon, the tags and the room on its device.
   *
   * @param input - What Details holds.
   */
  const save = async (input: DetailsInput): Promise<void> => {
    const remote = await saveInfraredRemote({
      ...(saved.current === undefined ? {} : { id: saved.current.id }),
      name: input.name,
      kind,
      blasterId,
      areaId: input.areaId,
    });

    saved.current = remote;

    const deviceId =
      remote.deviceId ??
      (await deviceArrived(
        async () =>
          (await fetchInfraredRemotes()).find((each) => each.id === remote.id)?.deviceId ?? null,
      ));

    await updateDevice(deviceId, {
      ...(input.icon === null ? {} : { icon: input.icon }),
      areaId: input.areaId,
      tagIds: [...input.tagIds],
    });
    void queryClient.invalidateQueries({ queryKey: BROKER_QUERY_KEYS.brokers });
    void queryClient.invalidateQueries({ queryKey: INFRARED_QUERY_KEYS.remotes });
  };

  if (phase === 'details' && owner !== undefined) {
    return (
      <BrokerDetails
        vendor={owner.vendor}
        connection={owner.connection}
        initial={{ ...initialDetails(null, undefined), name: kindName(kind) }}
        steps={steps}
        footer={props.footer}
        onBack={() => {
          setPhase('buttons');
        }}
        canCreateTags={props.canCreateTags}
        save={save}
        onDone={() => {
          const remote = saved.current;

          props.onDone();

          if (remote !== undefined) {
            void navigate(
              first === 'later' ? remotePath(remote) : `${remotePath(remote)}?open=${first}`,
            );
          }
        }}
      />
    );
  }

  const firsts: readonly {
    readonly id: FirstButtons;
    readonly icon: UiIconId;
    readonly title: string;
    readonly line: string;
  }[] = [
    {
      id: 'learn',
      icon: 'radio',
      title: t('brokers.infrared.add.learn', 'Learn from the remote'),
      line: t(
        'brokers.infrared.add.learnLine',
        'Point the remote at {{blaster}} and press each button once. Takes about a minute for a TV.',
        { blaster: blaster?.name ?? '' },
      ),
    },
    {
      id: 'import',
      icon: 'upload',
      title: t('brokers.infrared.add.import', 'Import codes'),
      line: t(
        'brokers.infrared.add.importLine',
        'Paste Broadlink, Pronto or raw codes, or drop a Flipper Zero .ir file.',
      ),
    },
    {
      id: 'later',
      icon: 'clock',
      title: t('brokers.infrared.add.later', 'Later'),
      line: t(
        'brokers.infrared.add.laterLine',
        'Make the remote now, and add its buttons from its page.',
      ),
    },
  ];
  const back =
    phase === 'blaster'
      ? props.onBack
      : () => {
          setPhase(PHASES[PHASES.indexOf(phase) - 1] ?? 'blaster');
        };

  return (
    <>
      <StepHead
        steps={steps}
        current={at}
        title={
          phase === 'blaster'
            ? t('brokers.infrared.add.blaster', 'Blaster')
            : phase === 'type'
              ? t('library.addDevice.broker.remoteType', 'Remote type')
              : t('brokers.infrared.add.firstButtons', 'First buttons')
        }
        description={
          phase === 'blaster'
            ? t('brokers.infrared.add.line', 'Which blaster sends its codes')
            : phase === 'type'
              ? t(
                  'library.addDevice.broker.remoteTypeNote',
                  'Nebula suggests the first buttons to learn.',
                )
              : t(
                  'library.addDevice.broker.firstButtonsNote',
                  'The remote’s page opens on what you pick.',
                )
        }
      />

      {phase === 'blaster' ? (
        <Loaded query={blasters}>
          {() =>
            blasterList.length === 0 ? (
              <EmptyLine>
                {t('brokers.infrared.addBlasterFirst', 'Add an IR blaster first')}
              </EmptyLine>
            ) : (
              <ChoiceCards label={t('brokers.infrared.add.blaster', 'Blaster')}>
                {blasterList.map((each) => (
                  <ChoiceCard
                    key={each.deviceId}
                    isChosen={each.deviceId === blasterId}
                    isDisabled={!each.isOnline}
                    onSelect={() => {
                      setPicked(each.deviceId);
                    }}
                    trailing={
                      each.isOnline ? (
                        <span className="flex items-center gap-1.5 text-success">
                          <StatusDot
                            isBare
                            tone="success"
                            title={t('brokers.infrared.online', 'Online')}
                          />
                          {t('brokers.infrared.online', 'Online')}
                        </span>
                      ) : (
                        t('brokers.infrared.offline', 'Offline')
                      )
                    }
                  >
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-ui font-medium text-foreground">{each.name}</span>
                        <DeviceTag name={each.vendorName} />
                      </span>
                      <span className="text-ui-sm text-foreground-muted">
                        {[
                          roomOf(each.areaId),
                          each.signals.includes('rf')
                            ? t('brokers.infrared.irAndRf', 'IR and RF 433')
                            : t('brokers.infrared.irOnly', 'IR'),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </ChoiceCard>
                ))}
              </ChoiceCards>
            )
          }
        </Loaded>
      ) : null}

      {phase === 'type' ? (
        <ChoiceCards
          label={t('library.addDevice.broker.remoteType', 'Remote type')}
          className="grid grid-cols-3"
        >
          {INFRARED_REMOTE_KINDS.map((each) => (
            <button
              key={each}
              type="button"
              role="radio"
              aria-checked={each === kind}
              onClick={() => {
                setKind(each);
              }}
              className={cn(
                'flex h-19 flex-col items-center justify-center gap-2 rounded-inner border text-caption focus-visible:shadow-focus focus-visible:outline-none',
                each === kind
                  ? 'border-primary/70 bg-primary/8 font-medium text-foreground'
                  : 'border-border text-foreground-muted hover:border-border-strong',
              )}
            >
              <AppIcon
                id={KIND_ICONS[each]}
                size={18}
                className={each === kind ? INFRARED_TEXT : undefined}
              />
              {kindName(each)}
            </button>
          ))}
        </ChoiceCards>
      ) : null}

      {phase === 'buttons' ? (
        <ChoiceCards label={t('brokers.infrared.add.firstButtons', 'First buttons')}>
          {firsts.map((each) => (
            <ChoiceCard
              key={each.id}
              isChosen={each.id === first}
              onSelect={() => {
                setFirst(each.id);
              }}
              className="py-4"
            >
              <IconWell size={44} tone="infrared">
                <AppIcon id={each.icon} size={19} />
              </IconWell>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-ui font-medium text-foreground">{each.title}</span>
                <span className="text-ui-sm leading-normal text-foreground-muted">{each.line}</span>
              </span>
            </ChoiceCard>
          ))}
        </ChoiceCards>
      ) : null}

      <StepFooter host={props.footer} onBack={back}>
        <ContinueButton
          disabled={
            phase === 'blaster' ? blaster === undefined : phase === 'buttons' && owner === undefined
          }
          onClick={() => {
            setPhase(PHASES[PHASES.indexOf(phase) + 1] ?? 'details');
          }}
        />
      </StepFooter>
    </>
  );
}
