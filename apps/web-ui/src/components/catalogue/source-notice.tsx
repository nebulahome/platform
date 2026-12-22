/**
 * What an install dialog says when the place it searches - the Community Hub, or Docker Hub - does
 * not answer, answers with an error, or is under maintenance.
 *
 * With nothing to list it takes the list's place: the house, the line to the server broken where
 * it is, what still works, and one button. Over a list it is a strip. Maintenance is only ever a
 * strip: the Hub is read-only then, and searches and installs go on. The technical reason is
 * folded, for who looks into it.
 */
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { HubNotice } from '@nebulahome/contracts';
import { AppIcon, Button, Callout, cn, Collapse, Logo } from '@nebulahome/ui';

import { defineMessage, text, translate, type Message } from '@/i18n/messages';
import { clockText, shortTime, startOfDay } from '@/lib/format-time';

/** Who is asked: whose mark is in the cloud, and what is said of it. */
type Source = 'community-hub' | 'docker-hub';

/** How it is. */
type State = HubNotice['state'];

/** What happens, for each. Docker Hub is always set, and says nothing of its maintenance. */
const TITLES: Readonly<
  Record<'community-hub', Readonly<Record<State, Message>>> &
    Record<'docker-hub', Readonly<Partial<Record<State, Message>>>>
> = {
  'community-hub': {
    unset: defineMessage('catalogue.notice.hubUnset', 'No Community Hub is set'),
    unreachable: defineMessage(
      'catalogue.notice.hubUnreachable',
      'The Community Hub is not answering',
    ),
    failing: defineMessage('catalogue.notice.hubFailing', 'The Community Hub has a problem'),
    maintenance: defineMessage(
      'catalogue.notice.hubMaintenance',
      'The Community Hub is under maintenance',
    ),
  },
  'docker-hub': {
    unreachable: defineMessage('catalogue.notice.dockerUnreachable', 'Docker Hub is not answering'),
    failing: defineMessage('catalogue.notice.dockerFailing', 'Docker Hub has a problem'),
  },
};

/** What to do about it. */
const ADVICE: Readonly<Partial<Record<State, Message>>> = {
  unreachable: defineMessage(
    'catalogue.notice.checkInternet',
    'Check that the house is connected to the internet, then try again.',
  ),
  failing: defineMessage(
    'catalogue.notice.answersWithError',
    'The house reaches it, but it answers with an error. Try again in a few minutes.',
  ),
};

/** How each state colours the cloud. */
const CLOUD_CLASSES: Readonly<Record<State, string>> = {
  unset: 'fill-surface-raised stroke-border-strong',
  unreachable: 'fill-surface-raised stroke-border-strong',
  failing: 'fill-warning-soft stroke-warning-line',
  maintenance: 'fill-primary-soft stroke-primary/35',
};

/**
 * When maintenance is meant to end: the time today, with the day on another one.
 *
 * @param at - The planned end.
 * @param now - What "today" is measured against.
 * @returns It; null when none is planned, or it is past.
 */
function endText(at: Date | null, now: Date = new Date()): string | null {
  if (at === null || at <= now) {
    return null;
  }

  return startOfDay(at) === startOfDay(now) ? clockText(at) : shortTime(at, now);
}

/**
 * What can be done meanwhile.
 *
 * @param source - Who is asked.
 * @param notice - How it is.
 * @param isOverList - Whether files of this machine are listed under it.
 * @returns A sentence.
 */
function meanwhile(source: Source, notice: HubNotice, isOverList: boolean): string {
  if (notice.state === 'maintenance') {
    const end = endText(notice.plannedEndAt);

    return end === null
      ? translate(
          'catalogue.notice.stillOpen',
          'You can search and install all the same. What is new arrives when it is over.',
        )
      : translate(
          'catalogue.notice.stillOpenUntil',
          'You can search and install all the same. What is new arrives around {{end}}.',
          { end },
        );
  }

  if (source === 'docker-hub') {
    return translate(
      'catalogue.notice.otherRegistries',
      'Images of other registries can be installed all the same: type the whole name, like {{example}}.',
      { example: 'ghcr.io/name/app:1.2' },
    );
  }

  return isOverList
    ? translate(
        'catalogue.notice.localFiles',
        'Meanwhile you can install the files of this machine.',
      )
    : translate('catalogue.notice.houseWorks', 'What is already in the house keeps working.');
}

/**
 * The server's cloud, with whose it is inside: dim when nobody answers, amber when it is unwell,
 * its mark at work under maintenance.
 *
 * @param props - The cloud's.
 * @param props.source - Whose it is.
 * @param props.state - How it is.
 * @param props.isSmall - Whether it is a strip's.
 * @returns The cloud.
 */
function ServerCloud(props: {
  readonly source: Source;
  readonly state: State;
  readonly isSmall?: boolean;
}) {
  const { source, state, isSmall = false } = props;
  const isAway = state === 'unreachable' || state === 'unset';

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative flex shrink-0 justify-center',
        isSmall ? 'h-8.5 w-13 pt-2.5' : 'h-14 w-21.5 pt-4.25',
      )}
    >
      <svg
        viewBox="3 3 86 54"
        className={cn(
          'absolute inset-0 size-full overflow-visible',
          // A strip about it is amber: a dim cloud is lost there.
          CLOUD_CLASSES[isAway && isSmall ? 'failing' : state],
        )}
      >
        <path
          d="M22 56A18 18 0 1 1 23.36 20.05A24 24 0 0 1 68.64 20.05A18 18 0 1 1 70 56Z"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className={cn(
          'relative flex',
          state === 'failing' ? 'text-warning' : 'text-foreground-muted',
          isAway && cn('grayscale', isSmall ? 'opacity-80' : 'opacity-50'),
        )}
      >
        {source === 'community-hub' ? (
          <Logo size={isSmall ? 15 : 28} isWorking={state === 'maintenance'} />
        ) : (
          <AppIcon id="container" size={isSmall ? 14 : 24} />
        )}
      </span>
    </span>
  );
}

/** Dashes of five pixels, five apart. */
const DASHES =
  'h-0.5 bg-[repeating-linear-gradient(90deg,var(--color-border-strong)_0_5px,transparent_5px_10px)]';

/**
 * The house, the line and the cloud: cut half-way when nobody answers, whole when the trouble is
 * at the other end. While it is asked again a light leaves the house.
 *
 * @param props - The drawing's.
 * @param props.source - Who is asked.
 * @param props.state - How it is.
 * @param props.isAsking - Whether it is asked again now.
 * @returns The drawing.
 */
function Line(props: {
  readonly source: Source;
  readonly state: State;
  readonly isAsking: boolean;
}) {
  const { source, state, isAsking } = props;
  const isCut = state !== 'failing';

  return (
    <div aria-hidden="true" className="flex items-center gap-2.5">
      <span className="flex size-14 items-center justify-center rounded-card border border-primary/35 bg-primary-soft text-primary">
        <AppIcon id="house" size={24} />
      </span>
      <span className="relative flex w-18.75 items-center justify-between">
        {isCut ? (
          <>
            <span className={cn(DASHES, 'w-6.25')} />
            <AppIcon id="x" size={15} className="text-warning" />
            <span className={cn(DASHES, 'w-6.25')} />
          </>
        ) : (
          <span className={cn(DASHES, 'w-full')} />
        )}
        {isAsking ? (
          <span
            className={cn(
              'absolute left-0 size-1.5 animate-signal rounded-full bg-primary shadow-[0_0_10px_2px_color-mix(in_srgb,var(--color-primary)_55%,transparent)]',
              isCut ? '[--reach:20px]' : '[--reach:69px]',
            )}
          />
        ) : null}
      </span>
      <ServerCloud source={source} state={state} />
    </div>
  );
}

/** What the notice needs. */
export type SourceNoticeProps = {
  readonly source: Source;
  readonly notice: HubNotice;

  /** Whether something is listed under it all the same: it is then a strip. */
  readonly isOverList: boolean;

  /** Whether it is being asked now. */
  readonly isAsking: boolean;

  /** Asks again. */
  readonly onRetry: () => void;
};

/**
 * Renders the notice.
 *
 * @param props - See {@link SourceNoticeProps}.
 * @returns The notice.
 */
export function SourceNotice(props: SourceNoticeProps) {
  const { t } = useTranslation();
  const { source, notice, isOverList, isAsking, onRetry } = props;
  const { state } = notice;
  const [isUnfolded, setUnfolded] = useState(false);
  const [hasRetried, setRetried] = useState(false);
  const reasonId = useId();
  const isMaintenance = state === 'maintenance';
  const isStrip = isOverList || isMaintenance;
  const reason = isMaintenance ? notice.message : notice.reason;
  const title = TITLES[source][state];
  const still = meanwhile(source, notice, isOverList);
  const outcome =
    hasRetried && !isAsking
      ? t('catalogue.notice.stillNoAnswer', 'Tried just now: nothing has changed yet.')
      : '';

  const retry =
    isMaintenance || state === 'unset' ? null : (
      <Button
        size={isStrip ? 'compact' : 'medium'}
        variant={isStrip ? 'ghost' : 'primary'}
        isBusy={isAsking}
        onClick={() => {
          setRetried(true);
          onRetry();
        }}
      >
        {isAsking ? null : <AppIcon id="refresh-cw" size={15} />}
        {t('catalogue.notice.tryAgain', 'Try again')}
      </Button>
    );

  const details =
    reason === null ? null : (
      <Button
        size={isStrip ? 'compact' : 'medium'}
        variant="bare"
        // On its own under the words of a strip, it starts where they do.
        className={cn(isStrip && retry === null && 'max-sm:-ml-3')}
        aria-expanded={isUnfolded}
        aria-controls={reasonId}
        onClick={() => {
          setUnfolded(!isUnfolded);
        }}
      >
        {t('catalogue.notice.details', 'Details')}
        <AppIcon
          id="chevron-down"
          size={14}
          className={cn('transition-transform duration-200', isUnfolded && 'rotate-180')}
        />
      </Button>
    );

  const technical = (
    <Collapse isOpen={isUnfolded} id={reasonId}>
      <div className="mt-3 rounded-field border border-border bg-surface-raised px-3 py-2 text-left text-foreground-muted">
        {isMaintenance ? (
          <>
            <p className="mb-0.5 text-caption text-foreground-subtle">
              {t('catalogue.notice.fromTheTeam', "From the Community Hub's team")}
            </p>
            <p className="text-ui-sm break-words">{reason}</p>
          </>
        ) : (
          <p className="font-mono text-mono-caption break-words select-all">{reason}</p>
        )}
      </div>
    </Collapse>
  );

  if (isStrip) {
    return (
      <Callout
        tone={isMaintenance ? 'primary' : 'warning'}
        mark={<ServerCloud isSmall source={source} state={state} />}
        title={title === undefined ? null : text(title)}
        {...(retry === null && details === null
          ? {}
          : {
              action: (
                <>
                  {retry}
                  {details}
                </>
              ),
            })}
        footer={technical}
      >
        <span className="text-ui-sm text-foreground-muted">{outcome === '' ? still : outcome}</span>
      </Callout>
    );
  }

  const advice = ADVICE[state];

  return (
    <section
      role="status"
      aria-busy={isAsking}
      className="flex grow animate-rise flex-col items-center justify-center py-16 text-center"
    >
      <Line source={source} state={state} isAsking={isAsking} />
      <h3 className="mt-7 text-subhead font-medium">{title === undefined ? null : text(title)}</h3>
      <p className="mt-2 max-w-108 text-ui leading-relaxed text-foreground-muted">
        {advice === undefined ? still : `${text(advice)} ${still}`}
      </p>
      <div className="mt-5 w-full max-w-108">
        <div className="flex items-center justify-center gap-1">
          {retry}
          {details}
        </div>
        <p className="mt-2.5 min-h-5 text-ui-sm text-foreground-subtle">{outcome}</p>
        {technical}
      </div>
    </section>
  );
}
