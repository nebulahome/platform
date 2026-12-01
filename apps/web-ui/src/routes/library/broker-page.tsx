/**
 * What every broker's page opens with: the way back to Brokers, the broker's lit mark, its name
 * and its line, its state and facts, its actions and its tabs; and the note a broker that did
 * not start shows over its tab.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { BrokerId, BrokerState } from '@nebulahome/contracts';
import { AppIcon, Button, DetailHero, Note, Pill, Tabs, type TabsProps } from '@nebulahome/ui';

import { brokerStateOf, BrokerMark } from '@/routes/library/brokers-page';
import { BackLink, DetailFrame } from '@/routes/library/detail-page';

/** What a broker's page needs. */
export type BrokerPageProps<TTab extends string> = {
  /** The broker: its mark, and what ties its tabs to their panels. */
  readonly broker: BrokerId;

  /** Whether its status is still being read. */
  readonly isPending: boolean;

  /** Why its status could not be read. */
  readonly error: unknown;

  /** Its name: the page's heading, and what its tabs are called. */
  readonly title: string;

  /** What it is, in a line. */
  readonly description: string;

  /** How it stands; undefined until its status is read, and then it has no facts either. */
  readonly brokerState: BrokerState | undefined;

  /** After its state: {@link HeroFact}s. */
  readonly facts?: ReactNode;

  /** On the right: its buttons. */
  readonly actions?: ReactNode;

  /** Its tabs; none before it is set up. */
  readonly tabs?: Pick<TabsProps<TTab>, 'items' | 'value' | 'onChange'> | undefined;

  /** The open tab's panel, and the notes over it. */
  readonly children: ReactNode;
};

/**
 * Renders a broker's page.
 *
 * @param props - See {@link BrokerPageProps}.
 * @returns The page.
 */
export function BrokerPage<TTab extends string>(props: BrokerPageProps<TTab>) {
  const { t } = useTranslation();
  const { broker, title, brokerState, tabs } = props;
  const state = brokerState === undefined ? null : brokerStateOf(brokerState);

  return (
    <DetailFrame
      isPending={props.isPending}
      error={props.error}
      hero={
        <DetailHero
          back={<BackLink to="/brokers">{t('brokers.title', 'Brokers')}</BackLink>}
          mark={<BrokerMark broker={broker} size={56} isLit />}
          title={title}
          description={props.description}
          facts={
            state === null ? undefined : (
              <>
                <Pill tone={state.tone}>{state.label}</Pill>
                {props.facts}
              </>
            )
          }
          actions={props.actions}
          tabs={
            tabs === undefined ? undefined : (
              <Tabs
                label={title}
                idPrefix={broker}
                value={tabs.value}
                onChange={tabs.onChange}
                items={tabs.items}
              />
            )
          }
        />
      }
    >
      {props.children}
    </DetailFrame>
  );
}

/** What the failed note needs. */
export type BrokerFailedNoteProps = {
  /** The broker's status: its state, and its error when it failed. */
  readonly status: { readonly state: BrokerState; readonly error: string | null };

  /** The page's sentence round the error. */
  readonly message: (error: string) => string;
};

/**
 * The note over a broker's tab when it did not start, with what it said.
 *
 * @param props - See {@link BrokerFailedNoteProps}.
 * @returns The note, or nothing while it is not failed.
 */
export function BrokerFailedNote(props: BrokerFailedNoteProps) {
  const { state, error } = props.status;

  return state === 'failed' && error !== null ? (
    <Note tone="danger">{props.message(error)}</Note>
  ) : null;
}

/**
 * The ghost button that opens a broker's settings.
 *
 * @param props - What it says and does.
 * @param props.label - Its words: Settings.
 * @param props.onOpen - Opens the settings.
 * @returns The button.
 */
export function BrokerSettingsButton(props: {
  readonly label: string;
  readonly onOpen: () => void;
}) {
  return (
    <Button variant="ghost" onClick={props.onOpen}>
      <AppIcon id="settings" size={15} />
      {props.label}
    </Button>
  );
}
