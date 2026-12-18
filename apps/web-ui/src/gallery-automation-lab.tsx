/**
 * The automation blocks lab (`pnpm preview:automation`, development only): one block at a time,
 * picked from every kind the editor's pickers offer - When, If, Then and Control - with what it
 * depends on as controls on the left (the entity it names, the house's time and sun, whether it is
 * off or its entity is missing, how a test of it goes, how a run went at it) and the block on the
 * right as the editor draws it, beside the editor's own panel for it.
 *
 * Nothing here lists a kind or a card: the kinds are `editor-choices.ts`, a Set entity block's
 * cards are `cards.ts`, the entity is built from the contracts by the entity lab's model. A test
 * is answered in the page, after the time set, the way the engine would answer it.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';

import {
  ENTITY_DOMAINS,
  automationTestRequestSchema,
  type EntityDomain,
} from '@nebulahome/contracts';
import { AppIcon, Button, Segmented, SelectField, Switch, Toaster } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { applyLanguage } from '@/i18n/language';
import { blockIdOf } from '@/lib/block-ids';
import { EditorHouseProvider } from '@/routes/library/automation/editor-house';
import { createEditorStore } from '@/routes/library/automation-tree/editor-store';
import { useTests } from '@/routes/library/automation-tree/test/test-store';
import { traceOf } from '@/routes/library/automation-tree/trace/use-run-trace';
import {
  LAB_PLACES,
  domainFor,
  labBlock,
  labDraft,
  labKinds,
  labReply,
  labRun,
  seedLabHouse,
  type LabAnswer,
  type LabRunNote,
} from '@/testing/automation-lab/lab-blocks';
import { LabStage } from '@/testing/automation-lab/lab-stage';
import { fullRow } from '@/testing/automation-samples';
import { INPUT, LabCapabilities, Panel } from '@/testing/entity-lab/lab-fields';
import { buildRow, type LabRow } from '@/testing/entity-lab/lab-model';

import './styles/globals.css';

/** Every kind of block, in the pickers' order. */
const KINDS = labKinds();

/** The domains an entity of the lab may be: every one but `alias`, which only copies another. */
const DOMAINS: readonly EntityDomain[] = ENTITY_DOMAINS.filter((domain) => domain !== 'alias');

/** The clock the page started with. */
const RealDate = Date;

/** When the page opened. */
const OPENED = RealDate.now();

/** How far the house's clock is moved from the real one, in milliseconds. */
let clockOffset = 0;

/** The page's clock: the real one, moved by the House panel. */
class LabDate extends RealDate {
  /**
   * A moment: now on the lab's clock when none is given.
   *
   * @param args - What a Date takes.
   */
  public constructor(...args: ConstructorParameters<typeof Date> | []) {
    if (args.length === 0) {
      super(RealDate.now() + clockOffset);
    } else {
      super(...args);
    }
  }

  /**
   * Now on the lab's clock.
   *
   * @returns The time.
   */
  public static override now(): number {
    return RealDate.now() + clockOffset;
  }
}

globalThis.Date = LabDate as DateConstructor;

/**
 * Moves the house's clock.
 *
 * @param offset - How far from the real one, in milliseconds.
 */
function moveClock(offset: number): void {
  clockOffset = offset;
}

/** How a test asked for now is answered. */
const answering = { answer: 'worked' as LabAnswer, takesMs: 1200 };

/** The fetch the page started with. */
const networkFetch = globalThis.fetch.bind(globalThis);

/**
 * Answers a block test, and its Stop, the way the engine would; every other request goes out.
 *
 * @param input - What is fetched.
 * @param init - How.
 * @returns The answer.
 */
async function labFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  if (/\/automations\/test\/[^/]+\/cancel$/u.test(url)) {
    return Response.json({ wasRunning: true });
  }

  if (!url.endsWith('/automations/test') || typeof init?.body !== 'string') {
    return networkFetch(input, init);
  }

  const request = automationTestRequestSchema.parse(JSON.parse(init.body));
  const { answer, takesMs } = answering;

  await new Promise((resolve) => {
    globalThis.setTimeout(resolve, takesMs);
  });

  return Response.json(labReply(request.target, answer, takesMs));
}

globalThis.fetch = labFetch;

/**
 * Says how the next tests are answered.
 *
 * @param answer - Worked, failed or skipped.
 * @param takesMs - After how long.
 */
function answerTestsWith(answer: LabAnswer, takesMs: number): void {
  answering.answer = answer;
  answering.takesMs = takesMs;
}

/** The kind the page opens on: the one in the address, or the first. */
const FIRST_KIND = KINDS.find((kind) => kind.key === globalThis.location.hash.slice(1)) ?? KINDS[0];

/** The run notes a family can have. */
const RUN_NOTES: Readonly<Record<string, readonly LabRunNote[]>> = {
  trigger: ['none', 'ran', 'missed'],
  condition: ['none', 'ran', 'stopped', 'missed'],
  action: ['none', 'ran', 'failed', 'missed'],
};

/** How each run note is said. */
const RUN_NOTE_LABELS: Readonly<Record<LabRunNote, string>> = {
  none: 'None',
  ran: 'Ran',
  failed: 'Failed here',
  stopped: 'Stopped here',
  missed: 'Not reached',
};

/**
 * One line of a panel: a name and its control.
 *
 * @param props - What it shows.
 * @param props.label - Its name.
 * @param props.children - Its control.
 * @returns The line.
 */
function Line(props: { readonly label: string; readonly children: React.ReactNode }) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3 border-t border-border/60 py-1 font-mono text-caption">
      {props.label}
      {props.children}
    </label>
  );
}

/**
 * The lab.
 *
 * @returns The page.
 * @throws {Error} When the editor offers no kinds of block.
 */
function AutomationLab() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [language, setLanguage] = useState<'en' | 'it'>('en');
  const [cache] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } }),
  );
  const [kindKey, setKindKey] = useState(FIRST_KIND?.key ?? '');
  const kind = KINDS.find((each) => each.key === kindKey) ?? FIRST_KIND;
  // Each domain keeps its entity while another is looked at.
  const [rowsOf, setRowsOf] = useState<Partial<Record<EntityDomain, LabRow>>>({});
  const [domainOf, setDomainOf] = useState<Partial<Record<string, EntityDomain>>>({});
  const [placeIndex, setPlaceIndex] = useState(0);
  const [hours, setHours] = useState(0);
  const [days, setDays] = useState(0);
  const [isDisabled, setDisabled] = useState(false);
  const [isMissing, setMissing] = useState(false);
  const [answer, setAnswer] = useState<LabAnswer>('worked');
  const [takesMs, setTakesMs] = useState(1200);
  const [runNote, setRunNote] = useState<LabRunNote>('none');
  const place = LAB_PLACES[placeIndex] ?? LAB_PLACES[0];

  if (kind === undefined || place === undefined) {
    throw new Error('The editor offers no kinds of block');
  }

  const domain = domainOf[kind.key] ?? domainFor(kind);
  const row = rowsOf[domain] ?? fullRow(domain);
  const offset = (hours + days * 24) * 3_600_000;

  const rowKey = JSON.stringify(row);
  // A new block, store and house whenever what it is made from changes; edits in the panel stay
  // until then.
  const lab = useMemo(() => {
    moveClock(offset);

    const now = OPENED + offset;
    const build = buildRow(row, now);
    const block = labBlock(
      kind,
      { entity: build.entity, state: build.state, timeZone: place.timeZone, now },
      { isDisabled, isMissing },
    );
    const draft = labDraft(kind, block);
    const store = createEditorStore(draft);

    store.getState().select(blockIdOf(block));

    return { build, block, draft, store };
    // The row is compared by its JSON: a new object with the same values is the same entity.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- row is read through rowKey
  }, [kind, rowKey, isDisabled, isMissing, place, offset]);
  const names = 'entityId' in lab.block;
  const trace =
    runNote === 'none' ? null : traceOf(labRun(kind.family, kind.value, runNote), 0, lab.draft);

  // The house the editor reads, before the stage reads it.
  useLayoutEffect(() => {
    seedLabHouse(cache, [lab.build.entity], place);
  }, [cache, lab, place]);

  // A test asked for from now on is answered this way.
  useEffect(() => {
    answerTestsWith(answer, takesMs);
  }, [answer, takesMs]);

  // A new block starts with no test said about it.
  useEffect(() => {
    useTests.getState().reset();
  }, [lab]);

  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
  }, [theme]);

  useEffect(() => {
    void applyLanguage(language);
  }, [language]);

  // The kind shown is kept in the address, so a reload stays on it.
  useEffect(() => {
    globalThis.history.replaceState(null, '', `#${kind.key}`);
  }, [kind]);

  const at = KINDS.indexOf(kind);
  const houseTime = new Intl.DateTimeFormat(language, {
    timeZone: place.timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  /**
   * Moves to the kind before or after this one.
   *
   * @param by - Back one, or on one.
   */
  const step = (by: -1 | 1): void => {
    const next = KINDS[(at + by + KINDS.length) % KINDS.length];

    if (next !== undefined) {
      setKindKey(next.key);
      setRunNote('none');
    }
  };

  return (
    <QueryClientProvider client={cache}>
      <MemoryRouter>
        <div className="min-h-screen bg-canvas text-foreground">
          <header className="sticky top-0 z-20 border-b border-border bg-canvas/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-[1440px] items-center gap-5 px-8 py-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-primary/35 bg-primary/12 text-primary">
                <AppIcon id="git-branch" size={19} />
              </span>
              <div className="flex shrink-0 flex-col">
                <span className="text-title font-medium">Blocks lab</span>
                <span className="text-caption text-foreground-subtle">
                  Development only · built from the editor&apos;s pickers
                </span>
              </div>
              <div className="ml-4 flex min-w-0 grow items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous kind"
                  className="press-scale flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-strong text-foreground-muted transition-colors hover:text-foreground"
                  onClick={() => {
                    step(-1);
                  }}
                >
                  <AppIcon id="chevron-left" size={16} />
                </button>
                <div className="w-80">
                  <SelectField
                    label="Kind of block"
                    isLabelHidden
                    options={KINDS.map((each) => ({
                      value: each.key,
                      label: `${each.group} · ${each.label}`,
                    }))}
                    value={kind.key}
                    onChange={(value) => {
                      setKindKey(value);
                      setRunNote('none');
                    }}
                  />
                </div>
                <button
                  type="button"
                  aria-label="Next kind"
                  className="press-scale flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-strong text-foreground-muted transition-colors hover:text-foreground"
                  onClick={() => {
                    step(1);
                  }}
                >
                  <AppIcon id="chevron-right" size={16} />
                </button>
                <span className="ml-2 font-mono text-caption text-foreground-subtle tabular">
                  {at + 1} / {KINDS.length}
                </span>
              </div>
              <Segmented
                label="Language"
                options={[
                  { value: 'en', label: 'EN' },
                  { value: 'it', label: 'IT' },
                ]}
                value={language}
                onChange={(value) => {
                  setLanguage(value === 'it' ? 'it' : 'en');
                }}
              />
              <Segmented
                label="Theme"
                options={[
                  { value: 'dark', label: 'Dark' },
                  { value: 'light', label: 'Light' },
                ]}
                value={theme}
                onChange={(value) => {
                  setTheme(value === 'light' ? 'light' : 'dark');
                }}
              />
            </div>
          </header>

          <main className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,360px)_minmax(0,1fr)] items-start gap-8 px-8 py-8">
            <div className="flex flex-col gap-3">
              {names ? (
                <>
                  <Panel title="Entity" aside={String(lab.build.entity.entityId)}>
                    <Line label="domain">
                      <select
                        className={INPUT}
                        value={domain}
                        onChange={(event) => {
                          const next = DOMAINS.find((each) => each === event.target.value);

                          if (next !== undefined) {
                            setDomainOf({ ...domainOf, [kind.key]: next });
                          }
                        }}
                      >
                        {DOMAINS.map((each) => (
                          <option key={each} value={each}>
                            {each}
                          </option>
                        ))}
                      </select>
                    </Line>
                    <Line label="Every limit and capability">
                      <Button
                        variant="ghost"
                        size="compact"
                        onClick={() => {
                          setRowsOf({ ...rowsOf, [domain]: fullRow(domain) });
                        }}
                      >
                        Reset
                      </Button>
                    </Line>
                  </Panel>
                  <LabCapabilities
                    row={row}
                    onChange={(next) => {
                      setRowsOf({ ...rowsOf, [domain]: next });
                    }}
                  />
                </>
              ) : null}

              <Panel title="House" aside={houseTime}>
                <Line label="Where">
                  <Segmented
                    label="Where"
                    options={LAB_PLACES.map((each, index) => ({
                      value: String(index),
                      label: each.label,
                    }))}
                    value={String(placeIndex)}
                    onChange={(value) => {
                      setPlaceIndex(Number(value));
                    }}
                  />
                </Line>
                <Line label={`Hours from now · ${String(hours)}`}>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    value={hours}
                    className="w-40 accent-primary"
                    onChange={(event) => {
                      setHours(Number(event.target.value));
                    }}
                  />
                </Line>
                <Line label={`Days from today · ${String(days)}`}>
                  <input
                    type="range"
                    min={0}
                    max={364}
                    value={days}
                    className="w-40 accent-primary"
                    onChange={(event) => {
                      setDays(Number(event.target.value));
                    }}
                  />
                </Line>
              </Panel>

              <Panel title="Block">
                <Line label="Off">
                  <Switch label="Disabled" size="small" isOn={isDisabled} onChange={setDisabled} />
                </Line>
                {names ? (
                  <Line label="Entity missing">
                    <Switch
                      label="Entity missing"
                      size="small"
                      isOn={isMissing}
                      onChange={setMissing}
                    />
                  </Line>
                ) : null}
              </Panel>

              <Panel title="Test" aside="Test or Check now in the panel">
                <Line label="The engine says">
                  <Segmented
                    label="The engine says"
                    options={[
                      { value: 'worked', label: kind.family === 'action' ? 'Worked' : 'Holds' },
                      { value: 'failed', label: kind.family === 'action' ? 'Failed' : 'Not now' },
                      ...(kind.family === 'action' ? [{ value: 'skipped', label: 'Skipped' }] : []),
                    ]}
                    value={kind.family !== 'action' && answer === 'skipped' ? 'worked' : answer}
                    onChange={(value) => {
                      setAnswer(
                        value === 'failed' ? 'failed' : value === 'skipped' ? 'skipped' : 'worked',
                      );
                    }}
                  />
                </Line>
                <Line label={`Takes · ${(takesMs / 1000).toFixed(1)} s`}>
                  <input
                    type="range"
                    min={200}
                    max={5000}
                    step={100}
                    value={takesMs}
                    className="w-40 accent-primary"
                    onChange={(event) => {
                      setTakesMs(Number(event.target.value));
                    }}
                  />
                </Line>
                <Line label="Tags, lights, notes">
                  <Button
                    variant="ghost"
                    size="compact"
                    onClick={() => {
                      useTests.getState().reset();
                    }}
                  >
                    Clear
                  </Button>
                </Line>
              </Panel>

              <Panel title="Run on the tree">
                <Segmented
                  label="Run on the tree"
                  options={(RUN_NOTES[kind.family] ?? []).map((note) => ({
                    value: note,
                    label: RUN_NOTE_LABELS[note],
                  }))}
                  value={runNote}
                  onChange={(value) => {
                    setRunNote(
                      (RUN_NOTES[kind.family] ?? []).find((note) => note === value) ?? 'none',
                    );
                  }}
                />
              </Panel>
            </div>

            <div className="sticky top-24 overflow-hidden rounded-[28px] border border-border bg-well">
              <EditorHouseProvider>
                <LabStage key={blockIdOf(lab.block)} store={lab.store} trace={trace} />
              </EditorHouseProvider>
            </div>
          </main>
        </div>
        <Toaster />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

// The panel's tiles and footer ask for the right to write automations.
useSession.setState({
  /**
   * Grants everything.
   *
   * @returns Yes.
   */
  can: () => true,
});

const root = document.getElementById('root');

if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <AutomationLab />
    </StrictMode>,
  );
}
