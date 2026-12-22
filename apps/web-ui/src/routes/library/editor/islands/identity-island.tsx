/**
 * The island at the top left of an editor: the way back, the document's icon and name, a line on
 * how it stands, and a control of its own beside it (an automation's On/Off switch).
 *
 * While there are unsaved changes the line says only how many, and opens their list. On a phone it
 * runs across the top.
 */
import { useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  IconButton,
  IconWell,
  Island,
  IslandDivider,
  playMotion,
  StatusDot,
  type StatusDotTone,
  type UiIconId,
} from '@nebulahome/ui';

import { DeviceIcon, useCatalogueIcons } from '@/routes/library/device-icon';
import { isDirty, useEditorShell } from '@/routes/library/editor/document-store';

/** How the document stands, in a line. */
export type EditorStatus = {
  readonly tone: StatusDotTone;
  readonly text: string;

  /** Going on now: the dot pulses. */
  readonly isBusy?: boolean;
};

/** What the island needs. */
export type IdentityIslandProps = {
  /** What it holds, to a screen reader: "Automation". */
  readonly label: string;

  /** What the way back says, and what it does. */
  readonly backLabel: string;
  readonly onBack: () => void;

  /** The document's icon, by its catalogue id, and what stands in for none. */
  readonly icon: string | null;
  readonly fallbackIcon: UiIconId;

  readonly name: string;

  readonly status: EditorStatus;

  /** The list of what changed, in place of the status while something has: a `ChangesMenu`. */
  readonly changes: ReactNode;

  /** A control of the document's own, after the name. */
  readonly trailing?: ReactNode;

  /** The island's element, which the actions island keeps clear of. */
  readonly ref?: Ref<HTMLDivElement> | undefined;
};

/**
 * Renders the island.
 *
 * @param props - See {@link IdentityIslandProps}.
 * @returns The island.
 */
export function IdentityIsland(props: IdentityIslandProps) {
  const { label, backLabel, onBack, icon, fallbackIcon, name, status, changes, trailing, ref } =
    props;
  const { t } = useTranslation();
  const hasChanges = useEditorShell(isDirty);
  const subtitle = useRef<HTMLElement>(null);
  const wasChanged = useRef(hasChanges);

  // The line fades in anew when it changes between how it stands and the changes.
  useLayoutEffect(() => {
    if (wasChanged.current !== hasChanges && subtitle.current !== null) {
      playMotion(
        subtitle.current,
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }

    wasChanged.current = hasChanges;
  }, [hasChanges]);
  const icons = useCatalogueIcons([icon]);
  const drawing = icon === null ? undefined : icons.get(icon);

  return (
    <Island
      ref={ref}
      label={label}
      // `--identity-most`: what the actions island leaves it, once it has folded all it can.
      className="absolute top-4 left-[calc(var(--rail-inset,0px)+16px)] z-10 max-w-(--identity-most) pr-2 max-sm:top-2.5 max-sm:right-2.5 max-sm:left-[calc(var(--rail-inset,0px)+10px)] max-sm:max-w-none"
    >
      <IconButton label={backLabel} title={backLabel} onClick={onBack}>
        <AppIcon id="chevron-left" size={16} />
      </IconButton>
      <IslandDivider />
      <IconWell size={32} tone="neutral" look="framed">
        {drawing === undefined ? (
          <AppIcon id={fallbackIcon} size={16} />
        ) : (
          <DeviceIcon icon={drawing} size={16} />
        )}
      </IconWell>
      <span className="flex min-w-0 flex-col overflow-x-clip pr-2 pl-1 leading-[1.2] max-sm:grow">
        <b className="truncate text-[15px] font-medium tracking-[-0.01em]">{name}</b>
        <small
          ref={subtitle}
          className="flex items-center gap-1.5 text-caption whitespace-nowrap text-foreground-subtle"
        >
          {hasChanges ? (
            <>
              <StatusDot
                isBare
                tone="warning"
                title={t('editor.changes.unsaved', 'Unsaved changes')}
              />
              {changes}
            </>
          ) : (
            <>
              <StatusDot
                isBare
                tone={status.tone}
                isBusy={status.isBusy ?? false}
                title={status.text}
              />
              <span className="truncate">{status.text}</span>
            </>
          )}
        </small>
      </span>
      {trailing === undefined ? null : (
        <>
          <IslandDivider />
          {trailing}
        </>
      )}
    </Island>
  );
}
