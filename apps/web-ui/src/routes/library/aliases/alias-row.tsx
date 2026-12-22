/**
 * One alias in the list: what it is called and what kind of thing it is - or what is wrong with it -
 * what it says now, its device, its switch and its menu, which the right button opens too. The
 * whole row opens the alias; the editor grows out of it and closes back onto it.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AliasListItem, IconView } from '@nebulahome/contracts';
import {
  AppIcon,
  cn,
  ContextMenu,
  IconWell,
  OverflowMenu,
  Switch,
  type MenuItem,
} from '@nebulahome/ui';

import { hasProblem, typeLabel, typeOf, uiIcon, type AliasLine } from '@/library/alias-model';
import { rectOf, type MorphRect } from '@/routes/library/automation-row';
import { DeviceIcon } from '@/routes/library/device-icon';

/** The list's columns, shared by its head and its rows. */
export const ALIAS_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-4 ' +
  'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_72px_32px]';

/** What the row needs. */
export type AliasRowProps = {
  readonly line: AliasLine;

  /** Its icon's drawing, when it has an icon the catalogue knows. */
  readonly icon: IconView | undefined;
  readonly canWrite: boolean;

  /** Whether it is being enabled or disabled. */
  readonly isBusy: boolean;

  /** Whether the editor has just closed onto it. */
  readonly isFlashing: boolean;
  readonly menu: readonly MenuItem[];

  /** Opens it, growing out of a box. */
  readonly onOpen: (from: MorphRect) => void;
  readonly onToggle: (isEnabled: boolean) => void;
};

/**
 * The line under a name: what is wrong with the alias, or what it is and where.
 *
 * @param props - The alias.
 * @param props.item - The alias.
 * @returns The line.
 */
function UnderName(props: { readonly item: AliasListItem }) {
  const { item } = props;

  if (hasProblem(item)) {
    const words = item.problem ?? item.health;

    return (
      <span
        className={cn(
          'flex min-w-0 items-center gap-1 text-[12.5px]/[1.4]',
          item.health === 'failing' ? 'text-danger' : 'text-warning',
        )}
        title={words}
      >
        <AppIcon id="triangle-alert" size={13} className="shrink-0" />
        <span className="truncate">{words}</span>
      </span>
    );
  }

  return (
    <span className="truncate text-[12.5px]/[1.4] text-foreground-muted">
      {[typeLabel(typeOf(item.behavesAs)), item.area?.name]
        .filter((part) => part !== undefined)
        .join(' · ')}
    </span>
  );
}

/**
 * Renders the row.
 *
 * @param props - See {@link AliasRowProps}.
 * @returns The row.
 */
export function AliasRow(props: AliasRowProps) {
  const { line, icon, canWrite, isBusy, isFlashing, menu, onOpen, onToggle } = props;
  const { item, value } = line;
  const { t } = useTranslation();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [row, setRow] = useState<HTMLLIElement | null>(null);
  const device = item.device.isShared
    ? t('library.aliases.aliasesDevice', 'Aliases')
    : item.device.name;

  return (
    <li
      ref={setRow}
      // What the editor closes back onto.
      data-editor-row={item.id}
      data-flip={item.id}
      onContextMenu={(event) => {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest('button:not([data-row-cover]), [role="switch"]') === null
        ) {
          event.preventDefault();
          setMenuAt({ x: event.clientX, y: event.clientY });
        }
      }}
      className={cn(
        ALIAS_COLUMNS,
        'relative min-h-16 border-t border-border py-2.5 pr-3 pl-5 transition-colors hover:bg-surface-raised/55',
        isFlashing && 'animate-tile-pulse',
      )}
    >
      <button
        type="button"
        data-row-cover=""
        aria-label={t('library.automationRow.openName', 'Open {{name}}', { name: item.name })}
        className="absolute inset-0 z-1 cursor-pointer focus-visible:outline-offset-[-2px]"
        onClick={() => {
          onOpen(row === null ? { left: 0, top: 0, width: 0, height: 0 } : rectOf(row));
        }}
        onKeyDown={(event) => {
          if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
            event.preventDefault();

            const box = event.currentTarget.getBoundingClientRect();

            setMenuAt({ x: box.left + 24, y: box.bottom - 6 });
          }
        }}
      />
      <span className="flex min-w-0 items-center gap-3">
        <IconWell
          size={36}
          tone={
            !item.isEnabled
              ? 'neutral'
              : item.health === 'failing'
                ? 'danger'
                : item.health === 'unavailable'
                  ? 'warning'
                  : 'primary'
          }
          {...(item.isEnabled ? {} : { look: 'framed' as const })}
          className={item.isEnabled ? undefined : 'text-foreground-subtle'}
        >
          {icon === undefined ? (
            <AppIcon id={uiIcon(typeOf(item.behavesAs).icon)} size={16} />
          ) : (
            <DeviceIcon icon={icon} size={16} />
          )}
        </IconWell>
        <span className="flex min-w-0 flex-col gap-px">
          <b className="truncate text-ui font-medium">{item.name}</b>
          <UnderName item={item} />
        </span>
      </span>
      <span
        className={cn(
          'hidden min-w-0 truncate text-ui tabular-nums md:block',
          item.health === 'ok' ? 'text-foreground' : 'text-foreground-subtle',
        )}
        title={value}
      >
        {value}
      </span>
      <span className="hidden min-w-0 truncate text-ui-sm text-foreground-muted md:block">
        {device}
      </span>
      <span className="relative z-2 flex">
        <Switch
          label={t('library.aliases.nameEnabled', '{{name}} enabled', { name: item.name })}
          size="small"
          isOn={item.isEnabled}
          isBusy={isBusy}
          disabled={!canWrite}
          onChange={onToggle}
        />
      </span>
      <span className="relative z-2">
        <OverflowMenu
          label={t('library.aliases.moreFor', 'More for {{name}}', { name: item.name })}
          items={menu}
        />
      </span>
      <ContextMenu
        label={t('library.aliases.moreFor', 'More for {{name}}', { name: item.name })}
        heading={item.name}
        items={menu}
        at={menuAt}
        onClose={() => {
          setMenuAt(null);
        }}
      />
    </li>
  );
}
