/**
 * The alias as its editor shows it: where each value comes from at the left, the alias alive in
 * the middle, a row for each value, and what it does at the right (the mock-up's three columns).
 *
 * Every height is known before anything is drawn (`flow-layout.ts`), so the wires are right in the
 * first frame. With little room the columns stand one under the other: a card for each value.
 */
import { Fragment, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { AliasPartDef } from '@nebulahome/contracts';
import {
  AppIcon,
  BlockAdd,
  cn,
  ContextMenu,
  copyText,
  Menu,
  toast,
  type BlockNodePoint,
  type MenuItem,
} from '@nebulahome/ui';

import { partGroupLabel, partLabel, typeLabel, typeOf } from '@/library/alias-model';
import { useAliasActions } from '@/routes/library/aliases/editor/alias-actions';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { partId, useAlias } from '@/routes/library/aliases/editor/alias-store';
import { AliasHead } from '@/routes/library/aliases/editor/flow/alias-head';
import {
  actionIssue,
  actionLines,
  aliasTint,
  freeParts,
  inputIssue,
  partIcon,
  sourceKey,
} from '@/routes/library/aliases/editor/flow/flow-face';
import { layoutFlow } from '@/routes/library/aliases/editor/flow/flow-layout';
import {
  actionItems,
  inputItems,
  partItems,
  startItems,
  type FlowMenuActions,
} from '@/routes/library/aliases/editor/flow/flow-menu';
import {
  ActionBlock,
  InputBlock,
  isDrawnLarge,
  PartRow,
} from '@/routes/library/aliases/editor/flow/flow-pieces';
import { FlowDash, FlowWires } from '@/routes/library/aliases/editor/flow/flow-wires';
import { useFlow, type Flow } from '@/routes/library/aliases/editor/flow/use-flow';
import { useTests } from '@/routes/library/tree/test/test-store';
import { useFlip } from '@/routes/library/use-flip';

/** How long what moves takes to its new place. */
const MOVE_MS = 420;

/** A menu open on something of the flow. */
type OpenMenu = {
  readonly at: BlockNodePoint;
  readonly heading: string;
  readonly items: readonly MenuItem[];
};

/** Opens a menu on something of the flow. */
type MenuOpener = {
  readonly part: (def: AliasPartDef, at: BlockNodePoint) => void;
  readonly input: (def: AliasPartDef, at: BlockNodePoint) => void;
  readonly action: (def: AliasPartDef, id: string, at: BlockNodePoint) => void;
  readonly alias: (at: BlockNodePoint) => void;
};

/**
 * Puts words on the system's clipboard and says whether it took them.
 *
 * @param words - The words.
 * @param t - The translator.
 */
export function sayCopied(words: string, t: ReturnType<typeof useTranslation>['t']): void {
  void copyText(words).then((isCopied) => {
    if (isCopied) {
      toast.success({ title: t('automationTree.block.copied', 'Copied'), message: words });
    } else {
      toast.warning({
        title: t('aliasEditor.copy.refused', 'The browser refused the clipboard'),
        message: words,
      });
    }
  });
}

/**
 * The menus of the right button, one open at a time.
 *
 * @param flow - The flow.
 * @returns What opens them, and the one open.
 */
function useFlowMenus(flow: Flow): { readonly open: MenuOpener; readonly menu: ReactNode } {
  const { t } = useTranslation();
  const [shown, setShown] = useState<OpenMenu | null>(null);
  const actions = useAliasActions();
  const { detail, canWrite } = useAliasScope();
  const select = useAlias((state) => state.select);
  const { parts } = flow.source.draft;
  const does: FlowMenuActions = {
    ...actions,
    canWrite,
    /**
     * Opens a value.
     *
     * @param part - Its key.
     */
    openPart: (part) => {
      select(partId(part));
    },
    /**
     * Copies some text, and says so.
     *
     * @param words - The text.
     */
    copyText: (words) => {
      sayCopied(words, t);
    },
  };

  /**
   * Opens what can start an action of a value, where a menu was.
   *
   * @param def - The value.
   * @param at - Where.
   */
  const openStarts = (def: AliasPartDef, at: BlockNodePoint): void => {
    // Once the menu it was chosen from has closed and given the focus back.
    globalThis.setTimeout(() => {
      setShown({
        at,
        heading: partLabel(def),
        items: startItems(actions.startsOf(def), (start) => {
          const id = actions.addAction(def, start);

          if (id !== null) {
            actions.openAction(def.key, id, true);
          }
        }),
      });
    }, 0);
  };

  return {
    open: {
      /**
       * Opens the menu of a value.
       *
       * @param def - The value.
       * @param at - Where.
       */
      part: (def, at) => {
        setShown({
          at,
          heading: partLabel(def),
          items: partItems(
            def,
            `${detail.alias.entityId}.${def.key}`,
            typeLabel(typeOf(detail.alias.behavesAs)),
            () => {
              openStarts(def, at);
            },
            does,
          ),
        });
      },
      /**
       * Opens the menu of an input.
       *
       * @param def - The value it feeds.
       * @param at - Where.
       */
      input: (def, at) => {
        const config = parts[def.key];

        if (config !== undefined) {
          setShown({ at, heading: partLabel(def), items: inputItems(def, config, does) });
        }
      },
      /**
       * Opens the menu of an action.
       *
       * @param def - The value it is of.
       * @param id - Its id.
       * @param at - Where.
       */
      action: (def, id, at) => {
        const action = parts[def.key]?.actions?.find((each) => each.id === id);

        if (action !== undefined) {
          const [line] = actionLines(def, action, flow.source);
          const run = useTests.getState().run;

          setShown({
            at,
            heading: line?.text ?? partLabel(def),
            items: actionItems(def, action, run?.isRunning === true, does),
          });
        }
      },
      /**
       * Opens the menu of the alias.
       *
       * @param at - Where.
       */
      alias: (at) => {
        setShown({ at, heading: flow.source.draft.name, items: actions.aliasMenu });
      },
    },
    menu: (
      <ContextMenu
        label={t('aliasEditor.menu.label', 'Actions')}
        heading={shown?.heading}
        items={shown?.items ?? []}
        at={shown?.at ?? null}
        onClose={() => {
          setShown(null);
        }}
      />
    ),
  };
}

/**
 * The button that adds an action, with what can start one.
 *
 * @param props - The value.
 * @param props.def - Which.
 * @param props.placement - At the end of a dashed wire, or under the others in a card.
 * @returns The button.
 */
function AddAction(props: { readonly def: AliasPartDef; readonly placement: 'wire' | 'lane' }) {
  const { def, placement } = props;
  const { t } = useTranslation();
  const actions = useAliasActions();

  return (
    <Menu
      align="start"
      width="wide"
      items={startItems(actions.startsOf(def), (start) => {
        const id = actions.addAction(def, start);

        if (id !== null) {
          actions.openAction(def.key, id, true);
        }
      })}
      trigger={({ isOpen, toggle, buttonRef }) => (
        <BlockAdd
          ref={buttonRef}
          placement={placement}
          size="small"
          isExpanded={isOpen}
          label={t('aliasEditor.addActionTo', 'Add an action to {{part}}', {
            part: partLabel(def),
          })}
          onClick={toggle}
        >
          {t('aliasEditor.addAction', 'Add an action')}
        </BlockAdd>
      )}
    />
  );
}

/**
 * The last row of the card: the values the alias could still have.
 *
 * @param props - How it stands.
 * @param props.className - Anything extra.
 * @returns The row, or nothing when it has them all.
 */
function AddPart(props: { readonly className?: string }) {
  const { t } = useTranslation();
  const actions = useAliasActions();
  const { defs } = useAliasScope();
  const draft = useAlias((state) => state.draft);
  const free = freeParts(defs, draft);

  if (free.length === 0) {
    return null;
  }

  const [first, second] = free.map((def) => partGroupLabel(def).toLowerCase());
  const more = free.length - 2;

  return (
    <Menu
      align="center"
      width="wide"
      className={cn('flex', props.className)}
      items={free.map((def) => ({
        id: def.key,
        label: partGroupLabel(def),
        icon: partIcon(def),
        /** Adds it. */
        onSelect: () => {
          actions.addPart(def);
        },
      }))}
      trigger={({ isOpen, toggle, buttonRef }) => (
        <button
          ref={buttonRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          className="alias-more"
          onClick={toggle}
        >
          <AppIcon id="plus" size={15} className="text-primary" />
          <span className="truncate">
            {second === undefined
              ? t('aliasEditor.addPart.one', 'Add {{first}}', { first })
              : more < 1
                ? t('aliasEditor.addPart.two', 'Add {{first}} or {{second}}', { first, second })
                : t('aliasEditor.addPart.more', 'Add {{first}}, {{second}} or {{count}} more', {
                    first,
                    second,
                    count: more,
                  })}
          </span>
        </button>
      )}
    />
  );
}

/**
 * A box of the flow's grid.
 *
 * @param props - Where it stands and what is in it.
 * @param props.column - Its column, from 1.
 * @param props.row - Its row, from 1, and how many it spans.
 * @param props.span - How many rows.
 * @param props.lane - Its colour.
 * @param props.flipKey - What a motion knows it by.
 * @param props.isLit - Whether its value is the one chosen.
 * @param props.className - Anything extra.
 * @param props.children - What is in it.
 * @returns The box.
 */
function Cell(props: {
  readonly column: number;
  readonly row: number;
  readonly span?: number;
  readonly lane?: string;
  readonly flipKey?: string;
  readonly isLit?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  const { column, row, span = 1, lane, flipKey, isLit = false, className, children } = props;
  const style: CSSProperties & Record<`--${string}`, string> = {
    gridColumn: column,
    gridRow: `${String(row)} / span ${String(span)}`,
    ...(lane === undefined ? {} : { '--lane': lane }),
  };

  return (
    <div
      data-flip={flipKey}
      data-lit={isLit ? '' : undefined}
      // eslint-disable-next-line react/forbid-dom-props -- its place, worked out from the values there are
      style={style}
      className={className}
    >
      {children}
    </div>
  );
}

/**
 * Renders the flow.
 *
 * @param props - How much room there is.
 * @param props.isNarrow - Whether the columns stand one under the other.
 * @returns The flow.
 */
export function FlowView(props: { readonly isNarrow: boolean }) {
  const { isNarrow } = props;
  const flow = useFlow();
  const { open, menu } = useFlowMenus(flow);
  const box = useRef<HTMLDivElement>(null);
  const { detail, canWrite } = useAliasScope();
  const { source, parts, chosen, tintOf } = flow;

  useFlip(box, MOVE_MS);

  const chosenDef = parts.find((def) => def.key === chosen);
  const lit = chosenDef === undefined ? '' : tintOf(chosenDef);
  const isOff = !detail.alias.isEnabled;
  const tint = aliasTint(source.entity?.domain ?? '');
  const shape = {
    ref: box,
    'data-off': isOff ? '' : undefined,
  };

  if (isNarrow) {
    return (
      <div {...shape} className="alias-cards">
        <Cards flow={flow} open={open} tint={tint} />
        {menu}
      </div>
    );
  }

  const layout = layoutFlow(
    parts.map((def) => ({
      key: def.key,
      source: sourceKey(source.draft.parts[def.key]),
      hasIssue: inputIssue(def, source) !== null,
      isPicture: isDrawnLarge(def),
      actions: (source.draft.parts[def.key]?.actions ?? []).map((action) => ({
        id: action.id,
        lines: actionLines(def, action, source).length,
        hasIssue:
          actionIssue(def, action, source, flow.isActionEdited(def.key, action.id)) !== null,
      })),
    })),
  );
  const canAdd = canWrite && freeParts(source.defs, source.draft).length > 0;

  return (
    <div
      {...shape}
      // eslint-disable-next-line react/forbid-dom-props -- a row as tall as what each value holds
      style={{
        gridTemplateRows: `auto ${layout.rows.map((row) => `${String(row.height)}px`).join(' ')}`,
      }}
      className="alias-flow"
    >
      <Cell column={3} row={1} span={parts.length + (canAdd ? 2 : 1)} className="alias-flow-card" />
      <Cell column={3} row={1} lane={tint}>
        <AliasHead onMenu={open.alias} />
      </Cell>
      {layout.inputs.map((input) => {
        const defs = parts.filter((def) => input.keys.includes(def.key));
        const [first] = defs;
        const isLit = chosen !== null && input.keys.includes(chosen);

        return first === undefined ? null : (
          <Fragment key={`in:${first.key}`}>
            <Cell
              column={1}
              row={input.row + 2}
              span={input.keys.length}
              flipKey={`in:${first.key}`}
              className="flex flex-col justify-center"
            >
              <InputBlock
                defs={defs}
                source={source}
                tint={tintOf(chosenDef !== undefined && isLit ? chosenDef : first)}
                lit={isLit ? lit : null}
                onMenu={open.input}
              />
            </Cell>
            <Cell column={2} row={input.row + 2} span={input.keys.length} className="alias-wire">
              <FlowWires
                height={input.height}
                from={input.from}
                ends={input.ends}
                isLit={(key) => key === chosen}
                tint={lit}
              />
            </Cell>
          </Fragment>
        );
      })}
      {layout.rows.map((row, index) => {
        const def = parts[index];

        if (def === undefined) {
          return null;
        }

        const isLit = def.key === chosen;
        const actions = source.draft.parts[def.key]?.actions ?? [];
        const isEmpty = actions.length === 0;

        return (
          <Fragment key={`row:${def.key}`}>
            <Cell
              column={3}
              row={index + 2}
              lane={tintOf(def)}
              flipKey={`part:${def.key}`}
              isLit={isLit}
              className="alias-flow-row"
            >
              <PartRow
                def={def}
                trace={flow.traceOf(def)}
                isEdited={flow.isPartEdited(def.key)}
                onMenu={(at) => {
                  open.part(def, at);
                }}
              />
            </Cell>
            {isEmpty && !canWrite ? null : (
              <Cell column={4} row={index + 2} className="alias-wire">
                {isEmpty ? (
                  <FlowDash height={row.height} isLit={isLit} tint={lit} />
                ) : (
                  <FlowWires
                    height={row.height}
                    from={row.height / 2}
                    ends={row.ends}
                    isLit={() => isLit}
                    tint={lit}
                  />
                )}
              </Cell>
            )}
            <Cell
              column={5}
              row={index + 2}
              flipKey={`out:${def.key}`}
              className="flex flex-col justify-center gap-3"
            >
              {isEmpty ? (
                canWrite ? (
                  <AddAction def={def} placement="wire" />
                ) : null
              ) : (
                actions.map((action) => (
                  <ActionBlock
                    key={action.id}
                    def={def}
                    action={action}
                    source={source}
                    lit={isLit ? lit : null}
                    isEdited={flow.isActionEdited(def.key, action.id)}
                    onMenu={(at) => {
                      open.action(def, action.id, at);
                    }}
                  />
                ))
              )}
            </Cell>
          </Fragment>
        );
      })}
      {canAdd ? (
        <Cell column={3} row={parts.length + 2} flipKey="more">
          <AddPart />
        </Cell>
      ) : null}
      {menu}
    </div>
  );
}

/**
 * The flow with little room: a card for each value, its input under it, then its actions.
 *
 * @param props - The flow.
 * @param props.flow - What it draws.
 * @param props.open - Opens the menus.
 * @param props.tint - The alias's colour.
 * @returns The cards.
 */
function Cards(props: { readonly flow: Flow; readonly open: MenuOpener; readonly tint: string }) {
  const { flow, open, tint } = props;
  const { source, parts, chosen, tintOf } = flow;
  const { canWrite } = useAliasScope();

  return (
    <>
      <Card tint={tint} flipKey="head">
        <AliasHead onMenu={open.alias} />
      </Card>
      {parts.map((def) => {
        const isLit = def.key === chosen;
        const lit = isLit ? tintOf(def) : null;

        return (
          <Card key={def.key} tint={tintOf(def)} flipKey={def.key} isLit={isLit}>
            <div className={cn('alias-flow-row', isDrawnLarge(def) ? 'h-49' : 'h-16.5')}>
              <PartRow
                def={def}
                trace={flow.traceOf(def)}
                isEdited={flow.isPartEdited(def.key)}
                onMenu={(at) => {
                  open.part(def, at);
                }}
              />
            </div>
            <div className="flex flex-col gap-2 px-2.5 pb-2.5">
              <InputBlock
                defs={[def]}
                source={source}
                tint={tintOf(def)}
                lit={lit}
                onMenu={open.input}
              />
              {(source.draft.parts[def.key]?.actions ?? []).map((action) => (
                <ActionBlock
                  key={action.id}
                  def={def}
                  action={action}
                  source={source}
                  lit={lit}
                  isEdited={flow.isActionEdited(def.key, action.id)}
                  onMenu={(at) => {
                    open.action(def, action.id, at);
                  }}
                />
              ))}
              {canWrite ? <AddAction def={def} placement="lane" /> : null}
            </div>
          </Card>
        );
      })}
      {canWrite ? <AddPart className="alias-more-card" /> : null}
    </>
  );
}

/**
 * A card of the narrow flow.
 *
 * @param props - Its colour and what is in it.
 * @param props.tint - Its colour.
 * @param props.flipKey - What a motion knows it by.
 * @param props.isLit - Whether its value is the one chosen.
 * @param props.children - What is in it.
 * @returns The card.
 */
function Card(props: {
  readonly tint: string;
  readonly flipKey: string;
  readonly isLit?: boolean;
  readonly children: ReactNode;
}) {
  const { tint, flipKey, isLit = false, children } = props;
  const lane: Record<string, string> = { '--lane': tint };

  return (
    <div
      data-flip={flipKey}
      data-lit={isLit ? '' : undefined}
      // eslint-disable-next-line react/forbid-dom-props -- what the value is, known at run time
      style={lane}
      className="alias-card"
    >
      {children}
    </div>
  );
}
