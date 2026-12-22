/**
 * The dashed "Drop a file here · Choose a file" zone a file is brought in through: an aliases
 * file, a remote's codes, a calendar's `.ics`.
 *
 * It only hands the file over; reading it (`file.text()`), its size and what is wrong with it are
 * the caller's, which knows what the file should be. What the zone holds (`children`, a text area
 * to paste into) takes a drop too, so "anywhere here" stays true.
 *
 * `strip` is one line; `zone` is the big centred box a dialog opens on while nothing is chosen
 * yet (a backup to upload): an upload well, the hint as its title, a note under it. Once a file
 * is chosen both show the same strip. `tile` is a file's own place among others (a backup and its
 * key): one large button that says which file goes there, then what was found in it, or what is
 * wrong with it - always the same height, so nothing beside it moves.
 */
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { UiIconId } from '../icons/ui-set.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Button } from './button.js';
import { IconWell } from './icon-well.js';

/** What the zone needs. */
export type FileDropProps = {
  /** The file types the chooser offers, as an input's `accept`: `.ics,text/calendar`. */
  readonly accept: string;

  /** Called with the file dropped or chosen. */
  readonly onFile: (file: File) => void;

  /** The line while nothing is chosen: "Drop an aliases file here". */
  readonly hint: string;

  /** The line while a file is dragged over it; the hint when absent. */
  readonly overHint?: string;

  /**
   * A strip of one line, a big centred zone while nothing is chosen, or a tile of its own; a strip
   * when absent.
   */
  readonly size?: 'strip' | 'zone' | 'tile';

  /** The `tile`'s: the glyph and the name of the file that goes there. */
  readonly icon?: UiIconId;
  readonly title?: string;

  /** The `tile`'s: what was found in the file, a line each; the hint while there is none. */
  readonly found?: readonly string[] | null;

  /** The `tile`'s: what is wrong with the file, in place of what was found. */
  readonly problem?: string | null;

  /** The `zone`'s line under its title: what happens to the file. */
  readonly note?: string;

  /** The file taken, in place of the hint: its name, and a word about it (its size, a count). */
  readonly chosen?: { readonly name: string; readonly detail: string } | null;

  /** While the file is being read or tested: the chooser waits. */
  readonly isBusy?: boolean;

  /** Drawn above the dashed line, and taking a drop too. */
  readonly children?: ReactNode;

  readonly className?: string;
};

/**
 * Renders the zone.
 *
 * @param props - See {@link FileDropProps}.
 * @returns The zone.
 */
export function FileDrop(props: FileDropProps) {
  const { t } = useTranslation();
  const {
    accept,
    onFile,
    hint,
    overHint,
    size = 'strip',
    icon = 'file',
    title,
    found = null,
    problem = null,
    note,
    chosen,
    isBusy = false,
    children,
    className,
  } = props;
  const input = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);

  /**
   * Takes a dropped file.
   *
   * @param event - The drop.
   */
  const drop = (event: DragEvent<HTMLDivElement>): void => {
    const [file] = event.dataTransfer.files;
    setIsOver(false);

    if (file === undefined) {
      return;
    }

    event.preventDefault();
    onFile(file);
  };

  return (
    <div
      className={cn('flex flex-col gap-2.5', className)}
      onDragOver={(event) => {
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        // Leaving for a child is not leaving.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOver(false);
        }
      }}
      onDrop={drop}
    >
      {children}
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          const [file] = event.target.files ?? [];

          if (file !== undefined) {
            onFile(file);
          }

          // The same file chosen again is a change too.
          event.target.value = '';
        }}
      />
      {/* Outside the button, whose own words a reader takes as its name and does not follow. */}
      {size === 'tile' ? (
        <span role="status" className="sr-only">
          {[title, ...(problem === null ? (found ?? []) : [problem])].join(', ')}
        </span>
      ) : null}
      {size === 'tile' ? (
        <button
          type="button"
          aria-busy={isBusy || undefined}
          className={cn(
            'press flex min-h-52 w-full flex-col items-center justify-center gap-3.5 rounded-inner border px-4 py-6 text-center',
            isOver
              ? 'border-primary bg-primary-soft'
              : problem !== null
                ? 'border-danger-line bg-danger-soft'
                : found === null
                  ? 'border-dashed border-border-strong hover:border-primary/60'
                  : 'border-primary/50 bg-primary/8',
          )}
          onClick={() => {
            input.current?.click();
          }}
        >
          <IconWell
            size={48}
            tone={problem !== null ? 'danger' : found === null ? 'neutral' : 'primary'}
          >
            <AppIcon id={problem !== null ? 'x' : found === null ? icon : 'check'} size={22} />
          </IconWell>
          {/* Room for the three lines a problem takes, whatever is said. */}
          <span className="flex min-h-15 w-full min-w-0 flex-col gap-1">
            <span className="text-title font-medium text-foreground">{title}</span>
            <span className="flex flex-col gap-1">
              {(problem === null ? (found ?? [hint]) : [problem]).map((line) => (
                <span
                  key={line}
                  className={cn(
                    'text-ui-sm break-words',
                    problem === null ? 'text-foreground-muted' : 'text-danger',
                  )}
                >
                  {line}
                </span>
              ))}
            </span>
          </span>
        </button>
      ) : size === 'zone' && (chosen === undefined || chosen === null) ? (
        <div
          className={cn(
            'flex flex-col items-center gap-3 rounded-inner border border-dashed px-5 py-8 text-center',
            isOver ? 'border-primary bg-primary-soft' : 'border-border-strong',
          )}
        >
          <IconWell size={40} tone="primary">
            <AppIcon id="upload" size={20} />
          </IconWell>
          <div className="flex flex-col gap-1">
            <span className="text-title font-medium text-foreground">{hint}</span>
            {isOver && overHint !== undefined ? (
              <span className="text-ui-sm text-foreground-subtle">{overHint}</span>
            ) : note === undefined ? null : (
              <span className="text-ui-sm text-foreground-subtle">{note}</span>
            )}
          </div>
          <Button
            variant="bare"
            size="compact"
            isBusy={isBusy}
            onClick={() => {
              input.current?.click();
            }}
          >
            {t('fileDrop.choose', 'Choose a file')}
          </Button>
        </div>
      ) : (
        <div
          className={cn(
            'flex min-w-0 flex-wrap items-center justify-center gap-2 rounded-inner border border-dashed px-4 py-3 text-ui-sm text-foreground-muted',
            isOver ? 'border-primary bg-primary-soft text-foreground' : 'border-border-strong',
          )}
        >
          <AppIcon id="file" size={15} className="shrink-0 text-primary" />
          {isOver ? (
            (overHint ?? hint)
          ) : chosen === undefined || chosen === null ? (
            hint
          ) : (
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono text-foreground">{chosen.name}</span>
              <span className="shrink-0 text-foreground-subtle">· {chosen.detail}</span>
            </span>
          )}
          <Button
            variant="bare"
            size="compact"
            isBusy={isBusy}
            onClick={() => {
              input.current?.click();
            }}
          >
            {chosen === undefined || chosen === null
              ? t('fileDrop.choose', 'Choose a file')
              : t('fileDrop.another', 'Another file')}
          </Button>
        </div>
      )}
    </div>
  );
}
