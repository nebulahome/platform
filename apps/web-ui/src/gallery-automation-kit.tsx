/**
 * The gallery's samples of the kit pieces the automation editor adds: its tree's nodes, its
 * panel's parts, its islands. Each draws every state the editor puts it in.
 */
import { useState } from 'react';

import {
  AppIcon,
  BlockLaneHead,
  BlockNode,
  BlockStatus,
  Button,
  DayStrip,
  laneClass,
  NowCard,
  ReadingBar,
} from '@nebulahome/ui';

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
