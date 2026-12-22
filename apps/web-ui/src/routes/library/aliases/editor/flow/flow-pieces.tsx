/**
 * The three things the flow is made of - where a value comes from, the value itself, what it does -
 * each drawn the same whether the columns stand side by side or one under the other.
 */
import { useTranslation } from 'react-i18next';

import type { AliasAction, AliasPartDef } from '@nebulahome/contracts';
import {
  AppIcon,
  BlockPlate,
  cn,
  PlateHead,
  PlateLines,
  StatusDot,
  type BlockIssue,
  type BlockNodePoint,
} from '@nebulahome/ui';

import { runDayTime } from '@/lib/format-time';
import { runOutcome } from '@/lib/run-outcome';
import { partLabel } from '@/library/alias-model';
import { useAliasActions } from '@/routes/library/aliases/editor/alias-actions';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { actionKey, partId, useAlias } from '@/routes/library/aliases/editor/alias-store';
import {
  actionIssue,
  actionLines,
  actionTitle,
  inputFace,
  inputIssue,
  partIcon,
  type FlowIssue,
  type FlowSource,
} from '@/routes/library/aliases/editor/flow/flow-face';
import {
  PartChart,
  type ChartWindow,
  type PartTrack,
  type ChartMark,
} from '@/routes/library/aliases/editor/flow/part-chart';
import { PartPicture, PartValue } from '@/routes/library/aliases/editor/flow/part-value';
import { useTests } from '@/routes/library/tree/test/test-store';

/** A chart of a value, worked out once for the whole flow. */
export type PartTrace = {
  readonly track: PartTrack;
  readonly marks: readonly ChartMark[];
  readonly window: ChartWindow;
  readonly edited?: readonly { readonly at: number; readonly value: number }[] | undefined;
};

/**
 * Whether a value is drawn as large as its row: the picture an alias is.
 *
 * @param def - The value.
 * @returns True for one.
 */
export function isDrawnLarge(def: AliasPartDef): boolean {
  return def.kind === 'picture' && def.capability === 'image';
}

/**
 * The test, the light and the flash of a piece.
 *
 * @param id - What it is known by.
 * @returns How it looks.
 */
function useBlockLook(id: string) {
  const isLit = useTests((state) => state.lights.has(id));
  const flash = useTests((state) => state.flashes.get(id));
  const glow = useAlias((state) => (state.glow?.id === id ? state.glow.key : undefined));
  const isBorn = useAlias((state) => state.born.has(id));

  return {
    testLight: isLit,
    flash: flash ?? (glow === undefined ? null : ({ tone: 'warning', key: glow } as const)),
    isBorn,
  };
}

/**
 * What puts an input right, as the button on it.
 *
 * @returns Makes the block's issue from the flow's.
 */
export function useIssueFix(): (def: AliasPartDef, issue: FlowIssue | null) => BlockIssue | null {
  const { t } = useTranslation();
  const actions = useAliasActions();
  const { canWrite } = useAliasScope();
  const select = useAlias((state) => state.select);
  const parts = useAlias((state) => state.draft.parts);

  return (def, issue) => {
    if (issue === null) {
      return null;
    }

    const { fix, ...rest } = issue;

    if (fix === undefined || (!canWrite && fix !== 'code')) {
      return rest;
    }

    const config = parts[def.key];

    switch (fix) {
      case 'choose': {
        return {
          ...rest,
          action: {
            label: t('aliasEditor.issue.choose', 'Choose'),
            /** Opens the picker. */
            onPress: () => {
              actions.chooseInput(def);
            },
          },
        };
      }
      case 'formula': {
        return {
          ...rest,
          action: {
            label: t('aliasEditor.issue.fix', 'Fix'),
            /** Opens its panel, where the formula is. */
            onPress: () => {
              select(partId(def.key));
            },
          },
        };
      }
      case 'code': {
        return {
          ...rest,
          action: {
            label: t('aliasEditor.issue.open', 'Open'),
            /** Shows the code where it stops. */
            onPress: () => {
              actions.openCode(config?.from === 'code' ? config.function : undefined);
            },
          },
        };
      }
    }
  };
}

/**
 * Where one or more values come from.
 *
 * @param props - The values, and how the block stands.
 * @param props.defs - The values that share it, the first the one it is known by.
 * @param props.source - What it is worked out from.
 * @param props.tint - Its colour.
 * @param props.lit - The colour of what is chosen, when it is on its path.
 * @param props.onMenu - Opens its menu.
 * @returns The block.
 */
export function InputBlock(props: {
  readonly defs: readonly AliasPartDef[];
  readonly source: FlowSource;
  readonly tint: string;
  readonly lit: string | null;
  readonly onMenu: (def: AliasPartDef, at: BlockNodePoint) => void;
}) {
  const { defs, source, tint, lit, onMenu } = props;
  const { t } = useTranslation();
  const select = useAlias((state) => state.select);
  const selectedId = useAlias((state) => state.selectedId);
  const fixed = useIssueFix();
  const [first] = defs;
  const def = defs.find((each) => partId(each.key) === selectedId) ?? first;

  if (def === undefined) {
    return null;
  }

  const face = inputFace(def, source, defs.length);
  const issue = defs.map((each) => inputIssue(each, source)).find((each) => each !== null) ?? null;

  return (
    <BlockPlate
      tint={issue?.tone === 'danger' ? 'var(--color-danger)' : tint}
      lit={lit}
      isStacked={face.isStacked}
      issue={fixed(def, issue)}
      label={`${t('aliasEditor.input.title', 'Input')}, ${face.note}: ${face.title}`}
      onSelect={() => {
        select(partId(def.key));
      }}
      onMenu={(at) => {
        onMenu(def, at);
      }}
    >
      <PlateHead
        icon={face.icon}
        kicker={t('aliasEditor.input.title', 'Input')}
        note={face.note}
        title={face.title}
        isMono={face.isMono}
      />
    </BlockPlate>
  );
}

/**
 * A value: its icon, its name, its last day, and what it is now.
 *
 * @param props - The value.
 * @param props.def - Which.
 * @param props.trace - Its last day.
 * @param props.isEdited - Whether it changed since the last save.
 * @param props.onMenu - Opens its menu.
 * @returns The row.
 */
export function PartRow(props: {
  readonly def: AliasPartDef;
  readonly trace: PartTrace | null;
  readonly isEdited: boolean;
  readonly onMenu: (at: BlockNodePoint) => void;
}) {
  const { def, trace, isEdited, onMenu } = props;
  const { t } = useTranslation();
  const { valueOf, reading, state, detail } = useAliasScope();
  const { openPart } = usePartOpening();
  const isSelected = useAlias((each) => each.selectedId === partId(def.key));
  const { flash } = useBlockLook(partId(def.key));
  const value = valueOf(def);
  const isPicture = isDrawnLarge(def);
  // A day not read yet, or with nothing in it, takes no room: the name stands in the middle.
  const hasChart = trace !== null && (trace.track.kind !== 'none' || trace.edited !== undefined);

  return (
    <button
      type="button"
      data-part={def.key}
      aria-pressed={isSelected}
      className={cn(
        'alias-part relative flex size-full min-w-0 gap-3 rounded-inner px-3 text-left transition-colors hover:bg-foreground/3',
        'focus-visible:shadow-focus focus-visible:outline-none',
        isPicture ? 'items-start pt-3' : 'items-center',
      )}
      onClick={() => {
        openPart(def.key);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
      onKeyDown={(event) => {
        if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
          event.preventDefault();

          const box = event.currentTarget.getBoundingClientRect();

          onMenu({ x: box.left + 24, y: box.bottom - 6 });
        }
      }}
    >
      <AppIcon id={partIcon(def)} size={18} className="shrink-0 text-[var(--lane)]" />
      <span className="flex min-w-0 grow flex-col">
        <span className="flex items-center gap-1.75 text-ui text-foreground">
          <span className="truncate">{partLabel(def)}</span>
          {isEdited ? (
            <span
              role="img"
              aria-label={t('aliasEditor.part.edited', 'Not saved yet')}
              title={t('aliasEditor.part.edited', 'Not saved yet')}
              className="size-1.75 shrink-0 rounded-full bg-warning"
            />
          ) : null}
        </span>
        {isPicture ? (
          <PartPicture
            entityId={detail.alias.entityId}
            revision={state?.image?.revision ?? null}
            contentType={state?.image?.contentType ?? 'image/jpeg'}
          />
        ) : (
          <span
            className={cn(
              'relative block w-full max-w-37.5 transition-[height,margin] duration-300 ease-out',
              hasChart ? 'mt-1.25 h-5.5' : 'h-0',
            )}
          >
            {hasChart ? <PartChart {...trace} /> : null}
          </span>
        )}
      </span>
      {isPicture ? null : <PartValue def={def} value={value} reading={reading} />}
      {flash === null ? null : (
        <span
          key={`${flash.tone}${String(flash.key)}`}
          aria-hidden="true"
          data-tone={flash.tone}
          className="block-node-flash"
        />
      )}
    </button>
  );
}

/**
 * Opens a value's panel, or closes it when it is the one open.
 *
 * @returns What a press on a value does.
 */
function usePartOpening(): { readonly openPart: (part: string) => void } {
  const select = useAlias((state) => state.select);
  const selectedId = useAlias((state) => state.selectedId);

  return {
    /**
     * Opens the value, or closes it when it is open.
     *
     * @param part - Its key.
     */
    openPart: (part) => {
      select(selectedId === partId(part) ? null : partId(part));
    },
  };
}

/**
 * An action, as an automation in small.
 *
 * @param props - The action.
 * @param props.def - The value it is of.
 * @param props.action - The action.
 * @param props.source - What it is worked out from.
 * @param props.lit - The colour of what is chosen, when it is on its path.
 * @param props.isEdited - Whether it changed since the last save.
 * @param props.onMenu - Opens its menu.
 * @returns The block.
 */
export function ActionBlock(props: {
  readonly def: AliasPartDef;
  readonly action: AliasAction;
  readonly source: FlowSource;
  readonly lit: string | null;
  readonly isEdited: boolean;
  readonly onMenu: (at: BlockNodePoint) => void;
}) {
  const { def, action, source, lit, isEdited, onMenu } = props;
  const { t } = useTranslation();
  const actions = useAliasActions();
  const id = actionKey(def.key, action.id);
  const look = useBlockLook(id);
  const last = source.lastRun(def.key, action.id);
  const issue = look.testLight ? null : actionIssue(def, action, source, isEdited);
  const isDisabled = action.isEnabled === false;
  const outcome = last === undefined ? null : runOutcome(last.result);

  return (
    <BlockPlate
      {...look}
      tint="var(--color-cyan)"
      lit={lit}
      isDisabled={isDisabled}
      issue={issue}
      marks={{ 'data-action': `${def.key}/${action.id}` }}
      label={[
        `${t('aliasEditor.action.title', 'Action')}: ${actionTitle(def, action, source)}`,
        ...(isDisabled ? [t('automationTree.tags.disabled', 'Disabled')] : []),
      ].join(', ')}
      onSelect={() => {
        actions.openAction(def.key, action.id);
      }}
      onMenu={onMenu}
    >
      <PlateLines
        lines={actionLines(def, action, source)}
        status={
          isDisabled ? (
            <span className="shrink-0 text-caption font-normal text-foreground-subtle">
              {t('automationTree.tags.disabled', 'Disabled')}
            </span>
          ) : isEdited ? (
            <span
              role="img"
              aria-label={t('aliasEditor.part.edited', 'Not saved yet')}
              title={t('aliasEditor.part.edited', 'Not saved yet')}
              className="size-1.75 shrink-0 rounded-full bg-warning"
            />
          ) : outcome === null || last === undefined ? undefined : (
            <span key={last.at.getTime()} className="alias-ran shrink-0">
              <StatusDot
                tone={outcome.tone}
                title={`${outcome.label} · ${runDayTime(last.at)}`}
                isBare
              />
            </span>
          )
        }
      />
    </BlockPlate>
  );
}
