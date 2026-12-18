/**
 * The gallery's samples of the kit pieces the automation editor adds: its tree's nodes, its
 * panel's parts, its islands. Each draws every state the editor puts it in.
 */
import { useState } from 'react';

import type { DayOfWeek } from '@nebulahome/contracts';
import {
  ActionTile,
  ActionTiles,
  AppIcon,
  BlockGlyph,
  BlockLaneHead,
  BlockNode,
  BlockStatus,
  Button,
  CanvasPanel,
  CanvasPanelHead,
  CanvasPanelSection,
  Card,
  DayStrip,
  IconButton,
  IconWell,
  Island,
  IslandDivider,
  laneClass,
  NowCard,
  ReadingBar,
  RunStrip,
  SaveBar,
  Segmented,
  Switch,
  WeekdayPicker,
} from '@nebulahome/ui';

import { ColorPicker } from '@/components/color-picker';
import { DurationField } from '@/routes/library/duration-field';
import { ControlBlock } from '@/routes/library/entity/controls/control-block';

/**
 * Does nothing: the samples only show a press.
 *
 * @returns Nothing.
 */
const IGNORE = (): void => undefined;

/**
 * A node on the tree in every state: plain, selected, off, missing, under test, done, failed,
 * dimmed by a run, far away; a row of the start card and a nested row of a run.
 *
 * @returns The sample.
 */
export function BlockNodeSample() {
  const [flash, setFlash] = useState(1);
  const [selected, setSelected] = useState('ceiling');

  /**
   * Selects one of the sample's nodes.
   *
   * @param id - Which.
   * @returns What its press does.
   */
  const select = (id: string) => () => {
    setSelected(id);
  };

  const light = <AppIcon id="lightbulb" size={15} />;

  return (
    <div className="flex flex-col gap-4">
      <BlockLaneHead
        lane="then"
        glyph={<AppIcon id="play" size={20} />}
        title="Then"
        note="What it does, in order. Control blocks branch."
      />
      <div className="grid grid-cols-[repeat(auto-fill,20rem)] gap-4">
        <BlockNode
          lane="then"
          glyph={light}
          kind="Set entity"
          summary="Living room ceiling · brightness 70%, 2700 K"
          label="Set entity: Living room ceiling · brightness 70%, 2700 K"
          isSelected={selected === 'ceiling'}
          onSelect={select('ceiling')}
        />
        <BlockNode
          lane="control"
          glyph={<AppIcon id="git-branch" size={15} />}
          kind="If / else"
          summary="If Living room lux is below 50 lx"
          label="If / else: If Living room lux is below 50 lx"
          isSelected={selected === 'if'}
          onSelect={select('if')}
        />
        <BlockNode
          lane="then"
          glyph={light}
          kind="Set entity"
          summary="Hallway light · brightness 30%"
          label="Set entity: Hallway light · brightness 30%"
          isDisabled
          statuses={<BlockStatus tone="neutral">Off</BlockStatus>}
          onSelect={select('off')}
        />
        <BlockNode
          lane="then"
          glyph={light}
          kind="Set entity"
          summary="Porch light · turn on"
          label="Set entity: Porch light · turn on"
          statuses={<BlockStatus tone="danger">Missing</BlockStatus>}
          onSelect={select('missing')}
        />
        <BlockNode
          lane="then"
          glyph={<AppIcon id="layers" size={15} />}
          kind="Apply a scene"
          summary="Movie night"
          label="Apply a scene: Movie night"
          testLight
          statuses={<BlockStatus tone="running">Testing</BlockStatus>}
          onSelect={select('testing')}
        />
        <BlockNode
          lane="then"
          glyph={light}
          kind="Set entity"
          summary="Floor lamp · turn on, 2200 K"
          label="Set entity: Floor lamp · turn on, 2200 K"
          flash={{ tone: 'success', key: flash }}
          statuses={<BlockStatus tone="success">Worked</BlockStatus>}
          onSelect={select('worked')}
        />
        <BlockNode
          lane="then"
          glyph={<AppIcon id="speaker" size={15} />}
          kind="Set entity"
          summary="Kitchen speaker · play"
          label="Set entity: Kitchen speaker · play"
          flash={{ tone: 'danger', key: flash }}
          statuses={<BlockStatus tone="danger">Failed</BlockStatus>}
          onSelect={select('failed')}
        />
        <BlockNode
          lane="then"
          glyph={<AppIcon id="hourglass" size={15} />}
          kind="Wait a fixed time"
          summary="30 seconds"
          label="Wait a fixed time: 30 seconds"
          trace="dimmed"
          onSelect={select('dimmed')}
        />
        <BlockNode
          lane="then"
          glyph={light}
          kind="Set entity"
          summary="Living room ceiling · brightness 70%"
          farLabel="Living room ceiling"
          label="Set entity: Living room ceiling"
          isFar
          onSelect={select('far')}
        />
      </div>
      <Button
        variant="ghost"
        size="compact"
        className="self-start"
        onClick={() => {
          setFlash(flash + 1);
        }}
      >
        Flash again
      </Button>
      <div className="flex w-95 flex-col gap-2">
        <BlockNode
          lane="when"
          size="row"
          glyph={<AppIcon id="activity" size={15} />}
          kind="Entity state"
          summary="Front door opens"
          label="Entity state: Front door opens"
          statuses={<BlockStatus tone="success">Done</BlockStatus>}
          onSelect={IGNORE}
        />
        <BlockNode
          lane="then"
          size="row"
          isNested
          glyph={<AppIcon id="speaker" size={15} />}
          kind="Set entity"
          summary="Kitchen speaker · play"
          label="Set entity: Kitchen speaker · play"
          statuses={<BlockStatus tone="danger">No answer</BlockStatus>}
          onSelect={IGNORE}
        />
      </div>
    </div>
  );
}

/**
 * The "now" card in each of its tones, with each picture it carries: a threshold, a day.
 *
 * @returns The sample.
 */
export function NowCardSample() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,22.5rem)] gap-4">
      <div
        className={`${laneClass('when')} rounded-[18px] border border-border-strong bg-surface py-3`}
      >
        <NowCard
          tone="lane"
          icon={<AppIcon id="gauge" size={19} />}
          label="Right now"
          value="32 lx"
          note="It wakes when it drops below 50 lx and stays there 5 min."
        >
          <ReadingBar
            label="Living room lux is 32; it wakes below 50"
            min={0}
            max={200}
            reading={32}
            line={{ at: 50, text: '50 lx' }}
            zones={[{ from: 0, to: 50, tone: 'lane' }]}
            ends={['0 lx', '200 lx']}
          />
        </NowCard>
      </div>
      <div
        className={`${laneClass('if')} rounded-[18px] border border-border-strong bg-surface py-3`}
      >
        <NowCard
          tone="success"
          icon={<AppIcon id="circle-check" size={19} />}
          label="Right now"
          value="It holds"
          note="It is Thursday, 18:42."
        >
          <DayStrip
            label="From 17:00 to 23:30; now 18:42"
            windows={[{ from: 1020, to: 1410 }]}
            now={1122}
          />
        </NowCard>
      </div>
      <div
        className={`${laneClass('if')} rounded-[18px] border border-border-strong bg-surface py-3`}
      >
        <NowCard
          tone="neutral"
          icon={<AppIcon id="circle-minus" size={19} />}
          label="Right now"
          value="It does not hold"
          note="It is Thursday, 18:42."
        >
          <DayStrip
            label="From 22:00 to 06:00; now 18:42"
            windows={[{ from: 1320, to: 360 }]}
            now={1122}
          />
        </NowCard>
      </div>
      <div
        className={`${laneClass('then')} rounded-[18px] border border-border-strong bg-surface py-3`}
      >
        <NowCard
          tone="warning"
          icon={<AppIcon id="triangle-alert" size={19} />}
          label="It is off"
          value="Goodnight"
          note="When this block runs it is skipped, and the run goes on."
        />
      </div>
      <div
        className={`${laneClass('when')} rounded-[18px] border border-border-strong bg-surface py-3`}
      >
        <NowCard
          tone="danger"
          icon={<AppIcon id="triangle-alert" size={19} />}
          label="Cron cannot read this"
          value="Not a schedule"
          note="It needs five or six fields."
        />
      </div>
      <div
        className={`${laneClass('then')} w-90 rounded-[18px] border border-border-strong bg-surface p-4`}
      >
        <ReadingBar
          label="Heat below 19 °C, cool above 24 °C; now 20.5 °C"
          min={7}
          max={30}
          reading={20.5}
          zones={[
            { from: 7, to: 19, tone: 'heat' },
            { from: 24, to: 30, tone: 'cyan' },
          ]}
          ends={['7 °C', '30 °C']}
          middle="now 20.5 °C"
        />
      </div>
    </div>
  );
}

/**
 * The editor's stage in small: its islands over a dotted canvas, its panel sliding in from the
 * right with a block, the details or the history, and the save bar rising at the bottom.
 *
 * @returns The sample.
 */
export function CanvasStageSample() {
  const [view, setView] = useState<'block' | 'details' | 'history' | null>('block');
  const [isDirty, setDirty] = useState(true);
  const [isOn, setOn] = useState(true);
  const [mode, setMode] = useState('tree');

  /**
   * Opens a view of the panel, or closes it when it is the one open.
   *
   * @param next - Which.
   * @returns What the press does.
   */
  const toggle = (next: 'details' | 'history') => () => {
    setView(view === next ? null : next);
  };

  return (
    <div className="relative h-130 w-full overflow-hidden rounded-[20px] border border-border-strong bg-well bg-[radial-gradient(circle_at_1px_1px,rgb(128_132_166/0.15)_1px,transparent_0)] bg-size-[22px_22px]">
      <Island label="Automation" className="absolute top-4 left-4 pr-2">
        <IconButton label="Back to Automations">
          <AppIcon id="chevron-left" size={16} />
        </IconButton>
        <IslandDivider />
        <span className="flex size-8 items-center justify-center rounded-field border border-border-strong bg-surface-raised text-foreground-muted">
          <AppIcon id="moon" size={16} />
        </span>
        <span className="flex flex-col pr-2 pl-1 leading-tight">
          <b className="text-title font-medium whitespace-nowrap">Evening arrival</b>
          <small className="text-caption text-foreground-subtle">
            Last run today 18:42 · 20 blocks
          </small>
        </span>
        <IslandDivider />
        <Switch label="Enabled" size="small" isOn={isOn} onChange={setOn} />
        <span className="min-w-5.5 text-ui-sm text-foreground-muted">{isOn ? 'On' : 'Off'}</span>
      </Island>
      <Island label="Views" className="absolute top-4 right-4">
        <Segmented
          label="View"
          size="toolbar"
          options={[
            { value: 'tree', label: 'Tree', icon: 'workflow' },
            { value: 'code', label: 'Code', icon: 'code-xml' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <IslandDivider />
        <Button
          variant="bare"
          size="compact"
          isPressed={view === 'history'}
          onClick={toggle('history')}
        >
          <AppIcon id="rotate-ccw-clock" size={14} />
          History
        </Button>
        <Button
          variant="bare"
          size="compact"
          isPressed={view === 'details'}
          onClick={toggle('details')}
        >
          <AppIcon id="sliders-horizontal" size={14} />
          Details
        </Button>
        <IslandDivider />
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            setView('block');
          }}
        >
          <AppIcon id="play" size={14} />
          Run now
        </Button>
      </Island>
      <CanvasPanel
        isOpen={view !== null}
        label={view ?? 'Panel'}
        viewKey={view ?? 'none'}
        className="absolute top-20 right-4 bottom-4 z-12"
        head={
          view === 'block' ? (
            <CanvasPanelHead
              glyph={
                <BlockGlyph lane="then" size="large" glyph={<AppIcon id="lightbulb" size={17} />} />
              }
              kind="Set entity"
              title="Living room ceiling · brightness 70%, 2700 K"
              closeLabel="Close (Esc)"
              onClose={() => {
                setView(null);
              }}
            />
          ) : (
            <CanvasPanelHead
              title={view === 'history' ? 'History' : 'Details'}
              closeLabel="Close (Esc)"
              onClose={() => {
                setView(null);
              }}
            />
          )
        }
        foot={
          view === 'block' ? (
            <>
              <Button variant="ghost" size="compact">
                <AppIcon id="power-off" size={14} />
                Turn off
              </Button>
              <span className="grow" />
              <Button variant="danger" size="compact">
                <AppIcon id="trash-2" size={14} />
                Remove block
              </Button>
            </>
          ) : undefined
        }
      >
        <div className={laneClass('then')}>
          <NowCard
            tone="lane"
            icon={<AppIcon id="lightbulb" size={19} />}
            label="Right now"
            value="On · 70 %"
            note="The lamp is on."
          />
          <CanvasPanelSection title="Entity">
            <span className="text-ui text-foreground-muted">The entity field goes here.</span>
          </CanvasPanelSection>
          <CanvasPanelSection
            title="What to set"
            aside="2 of 5"
            note="Cards are listed in the order they are sent."
          >
            <span className="text-ui text-foreground-muted">The capability cards go here.</span>
          </CanvasPanelSection>
        </div>
      </CanvasPanel>
      {isDirty ? (
        <SaveBar
          placement="canvas"
          count={1}
          label="Unsaved changes"
          history={{ canUndo: true, canRedo: false, onUndo: IGNORE, onRedo: IGNORE }}
          onDiscard={() => {
            setDirty(false);
          }}
          onSave={() => {
            setDirty(false);
          }}
        />
      ) : (
        <Button
          variant="ghost"
          size="compact"
          className="absolute bottom-4 left-1/2 -translate-x-1/2"
          onClick={() => {
            setDirty(true);
          }}
        >
          Make a change
        </Button>
      )}
    </div>
  );
}

/** The runs the strip samples show, oldest first. */
const RUNS = [
  'success',
  'success',
  'condition_not_met',
  'success',
  'failed',
  'success',
  'success',
  'condition_not_met',
  'success',
] as const;

/**
 * A block panel's tiles (one at work), the weekday picker with its presets, and the run strip in
 * a row (a few runs, one running, a run arriving) and in the dock (one drawn on the tree).
 *
 * @returns The sample.
 */
export function TilesAndStripsSample() {
  const [isTesting, setTesting] = useState(false);
  const [days, setDays] = useState<DayOfWeek[]>([
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
  ]);
  const [count, setCount] = useState<number>(RUNS.length);
  const [current, setCurrent] = useState(`run-${String(RUNS.length - 1)}`);
  const runs = Array.from({ length: count }, (unused, index) => ({
    id: `run-${String(index)}`,
    result: RUNS[index % RUNS.length] ?? 'success',
    title: `Run ${String(index + 1)}`,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div
        className={`${laneClass('then')} w-90 rounded-[18px] border border-border-strong bg-surface pt-3`}
      >
        <ActionTiles>
          <ActionTile
            icon="play"
            label={isTesting ? 'Testing…' : 'Test'}
            title="Run only this block, now"
            isBusy={isTesting}
            onPress={() => {
              setTesting(true);
              setTimeout(() => {
                setTesting(false);
              }, 1600);
            }}
          />
          <ActionTile
            icon="copy-plus"
            label="Duplicate"
            title="Duplicate (Ctrl+D)"
            onPress={IGNORE}
          />
          <ActionTile icon="copy" label="Copy" title="Copy (Ctrl+C)" onPress={IGNORE} />
        </ActionTiles>
      </div>
      <div className={`${laneClass('when')} w-90`}>
        <WeekdayPicker label="Days" value={days} onChange={setDays} hasPresets />
      </div>
      <div className="flex items-center gap-6">
        <RunStrip label="Last runs of Goodnight" runs={runs} />
        <RunStrip
          label="Last runs of Heating off with a window open"
          runs={[
            ...runs.slice(-6),
            { id: 'now', result: 'running', title: 'Running · since 16:02' },
          ]}
        />
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            setCount(count + 1);
          }}
        >
          A run arrives
        </Button>
      </div>
      <div className="w-fit rounded-[18px] border border-border-strong bg-glass p-1.5">
        <RunStrip
          label="Last runs"
          size="dock"
          runs={runs}
          currentId={current}
          onPick={setCurrent}
        />
      </div>
    </div>
  );
}

/**
 * The fields a block's panel adds to the kit: the colour card, a duration with presets, a control
 * block with its glyph, and a running automation's icon.
 *
 * @returns The sample.
 */
export function PanelFieldsSample() {
  const [colour, setColour] = useState({ hue: 30, saturation: 100 });
  const [hold, setHold] = useState<number | null>(30_000);

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className={`${laneClass('then')} w-90`}>
        <Card radius="inner" padding="none">
          <ControlBlock
            icon="palette"
            title="Colour"
            value="Orange"
            action={
              <IconButton label="Remove Colour" size="small">
                <AppIcon id="x" size={13} />
              </IconButton>
            }
          >
            <ColorPicker look="card" value={colour} onChange={setColour} onCommit={setColour} />
          </ControlBlock>
        </Card>
      </div>
      <div className="flex w-72 flex-col gap-4">
        <DurationField
          label="For at least"
          value={hold}
          isOptional
          presets={[null, 5_000, 30_000, 60_000, 300_000, 900_000]}
          hint="It must stay like this before the automation wakes."
          onChange={setHold}
        />
        <div className="flex items-center gap-4">
          <IconWell size={36} tone="cyan" isBusy>
            <AppIcon id="thermometer" size={16} />
          </IconWell>
          <IconWell size={36} tone="primary">
            <AppIcon id="moon" size={16} />
          </IconWell>
        </div>
      </div>
    </div>
  );
}
