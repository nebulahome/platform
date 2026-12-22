/**
 * The top of the alias's card: what it is, what it says now, and the controls everyone looks for
 * on such a thing. A press here is a command like one from a dashboard: its actions answer it.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, type BlockNodePoint } from '@nebulahome/ui';

import { headActions } from '@/library/alias-head-actions';
import { typeLabel, typeOf, uiIcon } from '@/library/alias-model';
import { NO_READING, readingOf } from '@/library/entity-reading';
import { useLive } from '@/live/live-store';
import { AliasIcon } from '@/routes/library/aliases/alias-text';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { LaneTile } from '@/routes/library/aliases/editor/flow/lane-tile';
import { useEntityCommand } from '@/routes/library/entity/use-entity-command';

/**
 * Renders the head.
 *
 * @param props - What the right button does.
 * @param props.onMenu - Opens the alias's menu at a point.
 * @returns The head.
 */
export function AliasHead(props: { readonly onMenu: (at: BlockNodePoint) => void }) {
  const { onMenu } = props;
  const { t } = useTranslation();
  const { detail, defs, entity, valueOf, house, canControl } = useAliasScope();
  const { alias } = detail;
  const { name, icon, area } = useAlias((state) => state.draft);
  const live = useLive((state) => state.readings[alias.entityId]);
  const commander = useEntityCommand(alias.entityId);
  const type = typeOf(alias.behavesAs);
  const says = entity === undefined ? NO_READING : readingOf(entity, live).text;
  const room = area === null ? null : (house.names.area?.(area) ?? null);
  const place = [room, typeLabel(type)].filter((part) => part !== null).join(' · ');
  const controls = alias.isEnabled && canControl ? headActions(defs, alias.parts, valueOf) : [];

  return (
    <div
      className="alias-flow-head flex min-h-19.5 items-center gap-3 border-b border-border px-4"
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <LaneTile>
        {icon === null ? (
          <AppIcon id={uiIcon(type.icon)} size={18} />
        ) : (
          <AliasIcon id={icon} size={18} />
        )}
      </LaneTile>
      <span className="flex min-w-0 grow flex-col">
        <span className="text-body truncate font-medium text-foreground">
          {alias.isEnabled
            ? says === NO_READING
              ? name
              : says
            : t('aliasEditor.identity.disabled', 'Disabled')}
        </span>
        <span className="truncate text-caption text-foreground-muted">
          {alias.isEnabled ? place : t('aliasEditor.head.kept', 'Last values kept')}
        </span>
      </span>
      {controls.length === 0 ? null : (
        <span className="flex shrink-0 items-center gap-1.5">
          {controls.map((control) => (
            <button
              key={control.id}
              type="button"
              aria-label={control.label}
              title={control.label}
              aria-pressed={control.isOn}
              disabled={commander.busy.has(control.send.capability)}
              className="alias-round"
              onClick={() => {
                commander.send(control.send.capability, control.send.command);
              }}
            >
              <AppIcon id={control.icon} size={17} />
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
