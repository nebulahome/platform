/**
 * The panel of a scene's block, or of several chosen together: how it is now, how it will be, and
 * what is done to it.
 *
 * Several show only what all of them can be told, over what they say between them; a change sets
 * that one thing on all, and nothing else of theirs. While a block will be off it shows only that:
 * what else it had is kept, and comes back when it is on.
 */
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isAlreadySo,
  isOffStep,
  SCENE_SETTINGS,
  sceneMemberKey,
  sceneSettingOf,
  type CapabilityState,
  type CommandStep,
  type EntityView,
  type SceneMember,
  type SceneSettingKey,
} from '@nebulahome/contracts';
import {
  ActionTile,
  ActionTiles,
  AppIcon,
  CanvasPanelHead,
  CanvasPanelSection,
  Card,
  Menu,
  Note,
  StatusDot,
  type MenuItem,
} from '@nebulahome/ui';

import { runDayTime } from '@/lib/format-time';
import { keepFocus } from '@/lib/keep-focus';
import { namesText } from '@/library/scene-apply-toast';
import { captureOf, limitsOf } from '@/library/scene-draft';
import { useRunTrace } from '@/routes/library/editor/history/run-trace';
import { EntityTile } from '@/routes/library/entity-tile';
import { GroupFields } from '@/routes/library/scene-editor/panel/group-fields';
import { MissingFields } from '@/routes/library/scene-editor/panel/missing-fields';
import { useSceneActions } from '@/routes/library/scene-editor/scene-actions';
import { commonEntityOf, domainOf, faceOf } from '@/routes/library/scene-editor/scene-face';
import {
  useIsReachable,
  useSceneHouse,
  useStatesOf,
  type SceneHouse,
} from '@/routes/library/scene-editor/scene-house';
import { dropStep, memberById } from '@/routes/library/scene-editor/scene-ops';
import { onOffWords, ownedBy } from '@/routes/library/scene-editor/scene-rows';
import { useScene, useSceneStore } from '@/routes/library/scene-editor/scene-store';
import { SceneTile } from '@/routes/library/scene-editor/scene-tile';
import { cardDef } from '@/routes/library/set-entity/cards';
import { newStep, settingLabel, settingsOf } from '@/routes/library/set-entity/setting-choices';
import { SettingRow } from '@/routes/library/set-entity/setting-row';
import { mergeSteps } from '@/routes/library/set-entity/setting-value';
import { settingWords } from '@/routes/library/set-entity/setting-words';
import { domainIcon, domainLabel } from '@/routes/library/targets/target-words';

/** What every part of the panel needs: the blocks it is for. */
type BlocksProps = { readonly ids: ReadonlySet<string> };

/**
 * The members some blocks are.
 *
 * @param ids - The blocks.
 * @returns The members still in the scene.
 */
function useMembers(ids: ReadonlySet<string>): readonly SceneMember[] {
  const draft = useScene((state) => state.draft);

  return [...ids].flatMap((id) => memberById(draft, id) ?? []);
}

/**
 * Whether an entity already is as some commands want it: those it can take.
 *
 * @param entity - The entity.
 * @param state - Its state now.
 * @param commands - The commands.
 * @returns True when sending them would change nothing.
 */
function isAsSet(
  entity: EntityView,
  state: CapabilityState,
  commands: readonly CommandStep[],
): boolean {
  const limits = limitsOf(entity);

  return commands.every(
    (step) =>
      !entity.capabilities.some((entry) => entry.capability === step.capability) ||
      isAlreadySo(state, step, limits),
  );
}

/** How some entities are now, in words. */
type Now = { readonly words: string; readonly isSame: boolean };

/**
 * How some entities are now: the same words for all, how many are on, or that they differ.
 *
 * @param entities - The entities.
 * @param states - Their states.
 * @param words - The words for what cannot be said of one.
 * @param words.onOff - "2 on, 1 off".
 * @param words.differ - "Not all the same".
 * @param words.nothing - What one that says nothing reads.
 * @returns The words, and whether all read alike.
 */
function nowOf(
  entities: readonly EntityView[],
  states: readonly CapabilityState[],
  words: {
    readonly onOff: (on: number, off: number) => string;
    readonly differ: string;
    readonly nothing: string;
  },
): Now {
  const commands = entities.map((entity, index) => captureOf(entity, states[index] ?? {}));
  const said = entities.map((entity, index) => settingWords(commands[index] ?? [], entity));
  const off = commands.filter((steps) => steps.some((step) => isOffStep(step))).length;
  const [first = ''] = said;

  return new Set(said).size === 1
    ? { words: first === '' ? words.nothing : first, isSame: true }
    : { words: off > 0 ? words.onOff(said.length - off, off) : words.differ, isSame: false };
}

/**
 * The line on how what a block sets is now.
 *
 * @param props - The block.
 * @param props.member - The block.
 * @param props.entities - The entities it sets.
 * @returns The line; none for a block that sets nothing in the house.
 */
function NowLine(props: {
  readonly member: SceneMember;
  readonly entities: readonly EntityView[];
}) {
  const { member, entities } = props;
  const { t } = useTranslation();
  const states = useStatesOf(entities);
  const [first] = entities;
  const isReachable = useIsReachable(member.target.kind === 'entity' ? first : undefined);

  if (entities.length === 0) {
    return null;
  }

  const now = nowOf(entities, states, {
    onOff: onOffWords,
    differ: t('sceneEditor.now.differ', 'Not all the same'),
    nothing: t('sceneEditor.now.nothing', 'Unknown'),
  });
  const isSo = entities.every((entity, index) =>
    isAsSet(entity, states[index] ?? {}, member.commands),
  );
  const line = !isReachable
    ? t('sceneEditor.unavailable', 'Unavailable now')
    : isSo
      ? t('sceneEditor.now.already', 'Already as in the scene')
      : t('sceneEditor.now.is', 'Right now: {{words}}', { words: now.words });

  return (
    <p className="flex items-center gap-2 px-4.5 pb-3 text-ui-sm text-foreground-muted">
      <StatusDot
        isBare
        tone={isReachable ? (isSo ? 'success' : 'neutral') : 'warning'}
        title={line}
      />
      {line}
    </p>
  );
}

/**
 * The panel's head: what is open, and how it is now.
 *
 * @param props - The blocks.
 * @returns The head.
 */
export function BlockHead(props: BlocksProps) {
  const { ids } = props;
  const { t } = useTranslation();
  const store = useSceneStore();
  const house = useSceneHouse();
  const members = useMembers(ids);
  const all = useScene((state) => state.draft.members);
  const [first] = members;
  const [firstId] = ids;

  if (first === undefined || firstId === undefined) {
    return null;
  }

  const face = faceOf(first.target, house);
  const isSeveral = members.length > 1;
  const isOff = members.every((member) => member.commands.some((step) => isOffStep(step)));
  const owned = isSeveral ? [] : (ownedBy(all, house.house).get(firstId) ?? []);
  const close = {
    closeLabel: t('editor.panel.close', 'Close (Esc)'),

    /** Closes the panel. */
    onClose: () => {
      store.getState().select(null);
    },
  };

  if (isSeveral) {
    const domain = domainOf(first.target, house);
    const kinds = domainLabel(domain);

    return (
      <>
        <CanvasPanelHead
          {...close}
          size="large"
          glyph={
            <EntityTile
              icon={undefined}
              kind={{ label: kinds, icon: domainIcon(domain), tone: 'derived' }}
              isActive={!isOff}
              isInLane
              size="head"
            />
          }
          kind={`${t('sceneEditor.several.kicker', 'Set together')} · ${kinds}`}
          title={t('sceneEditor.several.title', {
            count: members.length,
            defaultValue_one: '{{count}} selected',
            defaultValue_other: '{{count}} selected',
          })}
        />
        <p className="px-4.5 pb-3 text-ui-sm text-foreground-muted">
          {namesText(members.map((member) => faceOf(member.target, house).name))}
        </p>
      </>
    );
  }

  return (
    <>
      <CanvasPanelHead
        {...close}
        size="large"
        glyph={<SceneTile face={face} isOff={isOff && !face.isMissing} size="head" />}
        kind={face.kicker}
        title={
          face.isMissing ? <span className="text-mono-body font-mono">{face.name}</span> : face.name
        }
      />
      <NowLine
        member={first}
        entities={owned.flatMap((entityId) => house.entityOf(entityId) ?? [])}
      />
    </>
  );
}

/**
 * The settings some blocks can add: those all their entities take and none sets yet.
 *
 * @param common - What their entities have in common.
 * @param entities - Their entities.
 * @param used - What they already set.
 * @returns The settings.
 */
function addable(
  common: EntityView | undefined,
  entities: readonly EntityView[],
  used: readonly SceneSettingKey[],
): SceneSettingKey[] {
  return settingsOf(common, entities).filter((key) => !used.includes(key));
}

/**
 * The setting another would take the place of.
 *
 * @param key - The setting to add.
 * @param used - What is already set.
 * @returns The one of its group already set, if any.
 */
function replacedBy(
  key: SceneSettingKey,
  used: readonly SceneSettingKey[],
): SceneSettingKey | undefined {
  const group = SCENE_SETTINGS.find((setting) => setting.key === key)?.group ?? null;

  return group === null
    ? undefined
    : SCENE_SETTINGS.find((setting) => setting.group === group && used.includes(setting.key))?.key;
}

/** What the box of settings needs. */
type SettingsProps = BlocksProps & {
  readonly members: readonly SceneMember[];
  readonly house: SceneHouse;
};

/**
 * How the blocks will be: a row for each thing they set, and the way to set one more.
 *
 * @param props - See {@link SettingsProps}.
 * @returns The box.
 */
function Settings(props: SettingsProps) {
  const { ids, members, house } = props;
  const { t } = useTranslation();
  const store = useSceneStore();
  const kept = useScene((state) => state.kept);
  const adder = useRef<HTMLButtonElement>(null);
  const entities = members.flatMap((member) => house.entitiesOf(member.target));
  const common = commonEntityOf(members, house);
  const isSeveral = members.length > 1;
  const isOff = members.every((member) => member.commands.some((step) => isOffStep(step)));
  const taken = settingsOf(common, entities);
  const set = SCENE_SETTINGS.map((setting) => setting.key).filter((key) =>
    members.some((member) => member.commands.some((step) => sceneSettingOf(step)?.key === key)),
  );

  // Several show only what all of them can be told.
  const shown = isSeveral ? set.filter((key) => taken.includes(key)) : set;
  const [only] = entities;
  const isGroup = isSeveral || members[0]?.target.kind !== 'entity';
  const hasKept =
    isOff && members.some(({ target }) => (kept.get(sceneMemberKey(target))?.length ?? 0) > 1);
  const subject = common ?? only;

  if (subject === undefined) {
    return null;
  }

  const adding: MenuItem[] = (isOff ? [] : addable(common, entities, set)).map((key) => {
    const instead = replacedBy(key, set);

    return {
      id: key,
      label: settingLabel(key, common),
      icon: cardDef(key).icon,
      ...(instead === undefined
        ? {}
        : {
            description: t('sceneEditor.settings.instead', 'In place of {{setting}}', {
              setting: settingLabel(instead, common).toLocaleLowerCase(),
            }),
          }),

      /** Sets it: as the entity is now, when it is one. */
      onSelect: () => {
        store
          .getState()
          .setOn(
            ids,
            newStep(key, common, isGroup || only === undefined ? undefined : house.stateOf(only)),
          );
      },
    };
  });

  return (
    <CanvasPanelSection
      look="plain"
      title={
        isSeveral
          ? t('sceneEditor.settings.several', {
              count: members.length,
              defaultValue_one: 'Set on all {{count}}',
              defaultValue_other: 'Set on all {{count}}',
            })
          : isGroup
            ? t('sceneEditor.settings.group', 'How they will be')
            : t('sceneEditor.settings.one', 'How it will be')
      }
      note={
        hasKept
          ? isGroup
            ? t(
                'sceneEditor.settings.keptMany',
                'What else they had is kept, and comes back when they are on.',
              )
            : t(
                'sceneEditor.settings.keptOne',
                'What else it had is kept, and comes back when it is on.',
              )
          : undefined
      }
    >
      <Card radius="inner" padding="none">
        {shown.map((key) => {
          // What turns it on is not something to leave alone; the last thing set has to stay.
          const canRemove =
            key !== 'power' &&
            members.some(
              (member) =>
                member.commands.length > 1 &&
                member.commands.some((step) => sceneSettingOf(step)?.key === key),
            );

          return (
            <SettingRow
              key={key}
              settingKey={key}
              value={mergeSteps(
                members.map((member) => member.commands),
                key,
              )}
              entity={subject}
              onChange={(step, field) => {
                store.getState().setOn(ids, step, field);
              }}
              onRemove={
                canRemove
                  ? () => {
                      store.getState().edit((draft) => dropStep(draft, ids, key));
                      keepFocus(() => adder.current);
                    }
                  : undefined
              }
            />
          );
        })}
        {adding.length === 0 ? null : (
          <Menu
            items={adding}
            align="start"
            className="border-t border-border first:border-t-0"
            trigger={({ isOpen, toggle, buttonRef }) => (
              <button
                ref={(button) => {
                  buttonRef.current = button;
                  adder.current = button;
                }}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={toggle}
                className="flex min-h-12 w-full items-center gap-3 rounded-b-inner px-3.5 text-left text-ui text-foreground-muted transition-colors hover:bg-surface-raised hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none"
              >
                <AppIcon id="plus" size={16} className="text-[var(--lane)]" />
                {t('sceneEditor.settings.add', 'Add something to set')}
              </button>
            )}
          />
        )}
      </Card>
    </CanvasPanelSection>
  );
}

/**
 * How the open block went in the run drawn over the grid.
 *
 * @param props - The block.
 * @param props.id - The block.
 * @returns The note; none while no run is drawn.
 */
function TraceNote(props: { readonly id: string }) {
  const { t } = useTranslation();
  const trace = useRunTrace();

  if (trace === null) {
    return null;
  }

  const tag = trace.tags.get(props.id);
  const when = runDayTime(trace.time);

  return (
    <CanvasPanelSection look="plain">
      <Note tone={tag === undefined || tag.tone === 'running' ? 'neutral' : tag.tone}>
        {tag === undefined
          ? t('sceneEditor.history.notYet', 'Not in the scene yet, {{when}}.', { when })
          : `${tag.label} · ${when}`}
      </Note>
    </CanvasPanelSection>
  );
}

/**
 * The panel's body.
 *
 * @param props - The blocks.
 * @returns The body.
 */
export function BlockBody(props: BlocksProps) {
  const { ids } = props;
  const house = useSceneHouse();
  const members = useMembers(ids);
  const [first] = members;
  const [firstId] = ids;

  if (first === undefined || firstId === undefined) {
    return null;
  }

  if (members.length === 1 && !house.has(first.target)) {
    return <MissingFields id={firstId} member={first} />;
  }

  return (
    <>
      {members.length === 1 ? <TraceNote id={firstId} /> : null}
      {members.length === 1 && first.target.kind !== 'entity' ? (
        <GroupFields id={firstId} member={first} />
      ) : null}
      <Settings ids={ids} members={members} house={house} />
    </>
  );
}

/**
 * The panel's foot: Try, Use current, Remove.
 *
 * @param props - The blocks.
 * @returns The tiles.
 */
export function BlockFoot(props: BlocksProps) {
  const { ids } = props;
  const { t } = useTranslation();
  const house = useSceneHouse();
  const actions = useSceneActions();
  const members = useMembers(ids);
  const sending = useScene((state) => state.sending);
  const isTrying = useScene(
    (state) =>
      state.sending === 'try' &&
      [...ids].some((id) => state.marks?.byId.get(id)?.tone === 'running'),
  );
  const all = useScene((state) => state.draft.members);
  const isMissing = members.some((member) => !house.has(member.target));
  const owned = ownedBy(all, house.house);
  const isNothing = [...ids].every((id) => (owned.get(id)?.length ?? 0) === 0);

  // A room is many things: what they are "now" is not one thing to take.
  const canCapture = members.every((member) => member.target.kind === 'entity');

  return (
    <ActionTiles isFoot columns={canCapture ? 3 : 2}>
      <ActionTile
        icon="play"
        label={
          isTrying ? t('sceneEditor.foot.trying', 'Trying…') : t('sceneEditor.foot.try', 'Try')
        }
        title={
          actions.canTry
            ? t('sceneEditor.foot.tryTitle', 'Send only this to the house, now')
            : t('sceneEditor.apply.denied', 'You may not apply scenes')
        }
        disabled={isMissing || isNothing || sending !== null || !actions.canTry}
        isBusy={isTrying}
        onPress={() => {
          actions.tryBlocks(ids);
        }}
      />
      {canCapture ? (
        <ActionTile
          icon="scan-line"
          label={t('sceneEditor.foot.capture', 'Use current')}
          title={t('sceneEditor.foot.captureTitle', 'Set it as it is right now')}
          disabled={isMissing}
          onPress={() => {
            actions.capture(ids);
          }}
        />
      ) : null}
      <ActionTile
        icon="trash-2"
        label={t('sceneEditor.foot.remove', 'Remove')}
        title={t('sceneEditor.foot.removeTitle', 'Take it out of the scene (Del)')}
        onPress={() => {
          actions.remove(ids);
        }}
      />
    </ActionTiles>
  );
}
