/**
 * The one thing to do on an item's page - install, update, reinstall, open - with what there is to
 * say of it under the button: what is going on, or why it cannot be done.
 */
import type { ReactNode } from 'react';

import { AppIcon, Button, FormMessage, type UiIconId } from '@nebulahome/ui';

/** What the action needs. */
export type CatalogueActionProps = {
  readonly icon: UiIconId;

  /** The words on the button: "Install Shelly". */
  readonly label: string;

  /** Does it. */
  readonly onRun: () => void;

  /** Quieter: there is nothing to install, only its page to open. */
  readonly isQuiet?: boolean;

  readonly isBusy?: boolean;
  readonly isDisabled?: boolean;

  /** What is going on, while it is. */
  readonly progress?: string | undefined;

  /** What went wrong, or stands in the way. */
  readonly problems?: readonly string[];

  /** Something to know that stops nothing. */
  readonly note?: ReactNode;
};

/**
 * Renders the button and the line under it.
 *
 * @param props - See {@link CatalogueActionProps}.
 * @returns The action.
 */
export function CatalogueAction(props: CatalogueActionProps) {
  const {
    icon,
    label,
    onRun,
    isQuiet = false,
    isBusy = false,
    isDisabled = false,
    progress,
    problems = [],
    note,
  } = props;

  return (
    <div className="flex w-full flex-col gap-2.5">
      <Button
        variant={isQuiet ? 'ghost' : 'primary'}
        className="h-control-lg w-full"
        isBusy={isBusy}
        disabled={isDisabled}
        onClick={onRun}
      >
        {isBusy ? null : <AppIcon id={icon} size={16} />}
        <span className="truncate">{label}</span>
      </Button>
      {isBusy && progress !== undefined ? (
        <p role="status" className="text-center text-caption text-balance text-foreground-muted">
          {progress}
        </p>
      ) : problems.length > 0 ? (
        problems.map((problem) => <FormMessage key={problem}>{problem}</FormMessage>)
      ) : note === undefined || note === null ? null : (
        <p role="status" className="text-center text-caption text-balance text-foreground-muted">
          {note}
        </p>
      )}
    </div>
  );
}
