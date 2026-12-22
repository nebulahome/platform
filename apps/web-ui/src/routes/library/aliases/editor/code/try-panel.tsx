/**
 * The panel beside an alias's code: trying a function with some of what it reads pretended, why it
 * stops, what it remembers, the cases kept from such trials; or the reference of what it may use.
 */
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { CODE_BUILTIN_GROUPS, CODE_BUILTINS, LANGUAGE_NOTES } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  Card,
  CanvasPanelSection,
  IconButton,
  Menu,
  Note,
  PanelRow,
  Segmented,
  SelectField,
  StatusDot,
  TextField,
} from '@nebulahome/ui';

import { pythonOf, readTyped, withSilentCheck } from '@/library/alias-trial';
import { Ent, PyLine } from '@/routes/library/aliases/alias-text';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import type { Trial, TrialInput } from '@/routes/library/aliases/editor/code/use-trial';

/** How much of what is remembered a row shows. */
const MEMORY_LENGTH = 40;

/**
 * Renders the panel.
 *
 * @param props - The trial.
 * @param props.trial - The trial.
 * @param props.onFunction - Shows a function in the code.
 * @returns The panel.
 */
export function TryPanel(props: {
  readonly trial: Trial;
  readonly onFunction: (name: string) => void;
}) {
  const { trial, onFunction } = props;
  const { t } = useTranslation();
  const [tab, setTab] = useState<'try' | 'reference'>('try');

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-float [--lane:var(--color-success)]">
      <div className="p-3.5">
        <Segmented
          label={t('aliasEditor.code.panel', 'Beside the code')}
          size="compact"
          isFilled
          options={[
            { value: 'try', label: t('aliasEditor.code.tryIt', 'Try it') },
            { value: 'reference', label: t('aliasEditor.code.reference', 'Reference') },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div className="min-h-0 grow scrollbar-stable overflow-y-auto border-t border-border pt-3.5">
        {tab === 'try' ? <TryBody trial={trial} onFunction={onFunction} /> : <Reference />}
      </div>
    </div>
  );
}

/**
 * Trying the code: what it reads, the run and its answer, why it stops, its memory, its cases.
 *
 * @param props - See {@link TryPanel}.
 * @param props.trial - The run, and what it reads.
 * @param props.onFunction - Shows a function in the code.
 * @returns The sections.
 */
function TryBody(props: { readonly trial: Trial; readonly onFunction: (name: string) => void }) {
  const { trial, onFunction } = props;
  const { t } = useTranslation();
  const { detail, check, canCode } = useAliasScope();
  const { lastError, memory } = detail.alias;
  const draft = useAlias((state) => state.draft);
  const edit = useAlias((state) => state.edit);
  const { functionName, result, inputs } = trial;
  const runnable = check.functions.filter((fn) => fn.params.length === 0);
  const silent = Object.entries(lastError?.inputs ?? {}).find(([, value]) => value === null)?.[0];
  const mended = silent === undefined ? null : withSilentCheck(draft.code, silent);
  const isFailing = result !== null && result.kind !== 'value';
  const passing = draft.cases.filter((entry) => trial.cases.get(entry.id)?.isPassing === true);

  return (
    <>
      {lastError?.line == null ? null : (
        <CanvasPanelSection look="plain">
          <Note
            tone="danger"
            action={
              <Button variant="bare" size="compact" onClick={trial.replay}>
                {t('library.aliasCode.replay', 'Replay')}
              </Button>
            }
          >
            {t('library.aliasPage.errorAtLine', '{{message}} · line {{line}}', {
              message: lastError.message,
              line: lastError.line,
            })}
          </Note>
          {mended === null || !canCode ? null : (
            <Button
              variant="ghost"
              size="compact"
              className="self-start"
              onClick={() => {
                edit((current) => ({ ...current, code: mended }));
              }}
            >
              <AppIcon id="plus" size={13} />
              {t('library.aliasCode.insertCheck', 'Insert the check')}
            </Button>
          )}
        </CanvasPanelSection>
      )}
      <CanvasPanelSection
        look="plain"
        title={t('aliasEditor.code.with', 'With these values')}
        note={inputs.length === 0 ? t('library.aliasCode.noInputs', 'It reads nothing') : undefined}
      >
        {inputs.length === 0 ? null : (
          <Card radius="inner" className="overflow-hidden">
            {inputs.map((input) => (
              <InputRow key={input.key} input={input} trial={trial} />
            ))}
          </Card>
        )}
      </CanvasPanelSection>
      <CanvasPanelSection look="plain" title={t('aliasEditor.code.run', 'Run')}>
        <div className="flex items-center gap-2">
          <span className="min-w-0 grow">
            <SelectField
              label={t('aliasEditor.code.function', 'Function')}
              isLabelHidden
              size="compact"
              options={runnable.map((fn) => ({ value: fn.name, label: `${fn.name}()` }))}
              value={functionName ?? ''}
              placeholder={t('aliasEditor.code.noFunction', 'No function yet')}
              onChange={onFunction}
            />
          </span>
          <Button
            size="compact"
            disabled={functionName === null}
            title={t('library.aliasCode.ctrlEnter', 'Ctrl ↵')}
            onClick={() => {
              if (functionName !== null) {
                trial.run(functionName);
              }
            }}
          >
            <AppIcon id="play" size={13} />
            {t('aliasEditor.code.run', 'Run')}
          </Button>
        </div>
        {result === null ? null : (
          <Card radius="inner" className="overflow-hidden">
            <PanelRow
              size="panel"
              title={t('library.aliasCode.result', 'Result')}
              note={
                isFailing
                  ? (result.error?.message ?? result.kind)
                  : t('library.aliasCode.duration', '{{ms}} ms', { ms: result.cpuMs })
              }
              control={
                <span
                  className={`truncate font-mono text-ui-sm font-medium ${isFailing ? 'text-danger' : 'text-success'}`}
                >
                  {result.kind === 'value'
                    ? pythonOf(result.value)
                    : result.error?.line === undefined
                      ? result.kind
                      : t('aliasEditor.code.line', 'line {{line}}', { line: result.error.line })}
                </span>
              }
            />
            {result.prints.map((line, index) => (
              <p
                // The lines of one run never change place.
                // eslint-disable-next-line react/no-array-index-key
                key={index}
                className="border-t border-border px-3.5 py-1.5 font-mono text-mono-caption text-foreground-muted"
              >
                <span className="text-foreground-subtle">{line.line} · </span>
                {line.text}
              </p>
            ))}
          </Card>
        )}
      </CanvasPanelSection>
      {Object.keys(memory).length === 0 ? null : (
        <CanvasPanelSection
          look="plain"
          title={t('aliasEditor.code.memory', 'It remembers')}
          note={
            draft.clearsMemory ? t('aliasEditor.code.clears', 'Forgotten as you save.') : undefined
          }
        >
          <Card radius="inner" className="overflow-hidden">
            {Object.entries(memory).map(([key, value]) => (
              <PanelRow
                key={key}
                size="panel"
                title={<span className="font-mono text-ui-sm">{key}</span>}
                control={
                  <span className="truncate font-mono text-mono-caption text-foreground-muted">
                    {JSON.stringify(value).slice(0, MEMORY_LENGTH)}
                  </span>
                }
              />
            ))}
          </Card>
          {canCode ? (
            <Button
              variant="ghost"
              size="compact"
              className="self-start"
              onClick={() => {
                edit((current) => ({ ...current, clearsMemory: !current.clearsMemory }));
              }}
            >
              <AppIcon id={draft.clearsMemory ? 'undo-2' : 'rotate-ccw'} size={13} />
              {draft.clearsMemory
                ? t('aliasEditor.code.keepMemory', 'Keep it')
                : t('aliasEditor.code.forget', 'Forget it')}
            </Button>
          ) : null}
        </CanvasPanelSection>
      )}
      <CanvasPanelSection
        look="plain"
        title={t('aliasEditor.code.cases', 'Cases')}
        aside={
          trial.cases.size === 0
            ? draft.cases.length === 0
              ? undefined
              : String(draft.cases.length)
            : t('aliasEditor.code.passing', '{{passing}} of {{count}} pass', {
                passing: passing.length,
                count: draft.cases.length,
              })
        }
        note={
          draft.cases.length === 0
            ? t(
                'aliasEditor.code.casesNote',
                'Keep a run as a case: each save runs it again, and asks when the answer changes.',
              )
            : undefined
        }
      >
        {draft.cases.length === 0 ? null : (
          <Card radius="inner" className="overflow-hidden">
            {draft.cases.map((entry) => {
              const ran = trial.cases.get(entry.id);

              return (
                <PanelRow
                  key={entry.id}
                  size="panel"
                  title={entry.name}
                  note={
                    ran === undefined || ran.isPassing
                      ? `${entry.function}() → ${pythonOf(entry.expected)}`
                      : ran.message
                  }
                  control={
                    <>
                      {ran === undefined ? null : (
                        <StatusDot
                          tone={ran.isPassing ? 'success' : 'danger'}
                          title={
                            ran.isPassing
                              ? t('automationTree.test.worked', 'Passed')
                              : t('automationTree.test.failed', 'Failed')
                          }
                          isBare
                        />
                      )}
                      <Menu
                        items={[
                          {
                            label: t('library.aliasCode.loadCase', 'Load into the trial'),
                            icon: 'upload',
                            /** Puts its values in the trial and runs it. */
                            onSelect: () => {
                              trial.loadCase(entry);
                            },
                          },
                          ...(canCode && result?.kind === 'value'
                            ? [
                                {
                                  label: t('library.aliasCode.updateExpected', 'Update expected'),
                                  icon: 'check' as const,
                                  /** Takes the last answer as the right one. */
                                  onSelect: () => {
                                    edit((current) => ({
                                      ...current,
                                      cases: current.cases.map((each) =>
                                        each.id === entry.id
                                          ? { ...each, expected: result.value }
                                          : each,
                                      ),
                                    }));
                                  },
                                },
                              ]
                            : []),
                          ...(canCode
                            ? [
                                {
                                  label: t('common.delete', 'Delete'),
                                  icon: 'trash-2' as const,
                                  tone: 'danger' as const,
                                  /** Takes it out. */
                                  onSelect: () => {
                                    edit((current) => ({
                                      ...current,
                                      cases: current.cases.filter((each) => each.id !== entry.id),
                                    }));
                                  },
                                },
                              ]
                            : []),
                        ]}
                        align="end"
                        trigger={({ isOpen, toggle, buttonRef }) => (
                          <IconButton
                            ref={buttonRef}
                            label={t('editor.view.more', 'More')}
                            size="small"
                            aria-haspopup="menu"
                            aria-expanded={isOpen}
                            onClick={toggle}
                          >
                            <AppIcon id="ellipsis-vertical" size={14} />
                          </IconButton>
                        )}
                      />
                    </>
                  }
                />
              );
            })}
          </Card>
        )}
        <div className="flex flex-wrap gap-2">
          {canCode ? (
            <Button
              variant="ghost"
              size="compact"
              disabled={result?.kind !== 'value'}
              onClick={trial.keepCase}
            >
              <AppIcon id="plus" size={13} />
              {t('aliasEditor.code.keep', 'Keep this run')}
            </Button>
          ) : null}
          {draft.cases.length === 0 ? null : (
            <Button variant="ghost" size="compact" onClick={trial.runCases}>
              <AppIcon id="play" size={13} />
              {t('library.aliasCode.runCases', 'Run the cases')}
            </Button>
          )}
        </div>
      </CanvasPanelSection>
    </>
  );
}

/**
 * One value the code reads, with what is pretended in its place.
 *
 * @param props - The value.
 * @param props.input - The value.
 * @param props.trial - The trial.
 * @returns The row.
 */
function InputRow(props: { readonly input: TrialInput; readonly trial: Trial }) {
  const { input, trial } = props;
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);

  return (
    <PanelRow
      size="panel"
      title={
        <span className="font-mono text-mono-ui break-all">
          {input.key.startsWith('part.') ? (
            <span className="text-violet">{input.key}</span>
          ) : (
            <Ent id={input.key} />
          )}
        </span>
      }
      control={
        <span className="w-24 shrink-0">
          <TextField
            label={t('library.aliasCode.pretend', 'Value of {{name}} for the trial', {
              name: input.key,
            })}
            isLabelHidden
            size="compact"
            autoComplete="off"
            className="font-mono"
            value={typed ?? pythonOf(input.value)}
            onChange={(event) => {
              setTyped(event.target.value);
              trial.pretend(input.key, readTyped(event.target.value));
            }}
            onBlur={() => {
              setTyped(null);
            }}
          />
        </span>
      }
      onRemove={
        input.isPretended
          ? () => {
              setTyped(null);
              trial.forget(input.key);
            }
          : undefined
      }
      removeLabel={t('library.aliasCode.backToNow', 'Back to the value now')}
    />
  );
}

/**
 * What the code may use: the language in a few lines, and every function there is.
 *
 * @returns The sections.
 */
function Reference() {
  const { t } = useTranslation();
  const { canCode } = useAliasScope();
  const edit = useAlias((state) => state.edit);
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const notes = LANGUAGE_NOTES.filter((note) => note.toLowerCase().includes(wanted));
  const found = CODE_BUILTINS.filter(
    (entry) =>
      entry.name.toLowerCase().includes(wanted) || entry.summary.toLowerCase().includes(wanted),
  );

  return (
    <>
      <div className="px-3.5 pb-3.5">
        <TextField
          label={t('library.aliasCode.searchDocs', 'Search the docs')}
          isLabelHidden
          size="compact"
          placeholder={t('library.aliases.search', 'Search')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
      </div>
      {wanted === '' ? (
        <ReferenceSection title={t('library.aliasCode.entityAccess', 'Entity access')}>
          <pre className="m-0 px-3.5 py-3 font-mono text-mono-caption leading-4.75 whitespace-pre">
            <PyLine text="room = sensor.office_temperature" />
            {'\n'}
            <PyLine text="if room is None:" />
            {'\n'}
            <PyLine text="    return None" />
          </pre>
        </ReferenceSection>
      ) : null}
      {notes.length === 0 ? null : (
        <ReferenceSection title={t('library.aliasCode.language', 'Language')}>
          {notes.map((note) => (
            <p
              key={note}
              className="border-t border-border px-3.5 py-2 text-caption text-foreground-muted first:border-t-0"
            >
              {note}
            </p>
          ))}
        </ReferenceSection>
      )}
      {CODE_BUILTIN_GROUPS.map((group) => {
        const entries = found.filter((entry) => entry.group === group);

        return entries.length === 0 ? null : (
          <ReferenceSection key={group} title={group}>
            {entries.map((entry) => (
              <div
                key={entry.name}
                className="flex flex-col gap-0.5 border-t border-border px-3.5 py-2 first:border-t-0"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-mono-caption text-primary-hover">
                    {entry.signature}
                  </span>
                  {canCode ? (
                    <Button
                      variant="bare"
                      size="compact"
                      onClick={() => {
                        edit((current) => ({
                          ...current,
                          code: `${current.code.replace(/\n*$/u, '')}\n    ${entry.example}\n`,
                        }));
                      }}
                    >
                      {t('library.aliasCode.insert', 'Insert')}
                    </Button>
                  ) : null}
                </span>
                <span className="text-caption text-foreground-muted">{entry.summary}</span>
                <span className="font-mono text-mono-caption text-foreground-subtle">
                  <PyLine text={entry.example} />
                </span>
              </div>
            ))}
          </ReferenceSection>
        );
      })}
    </>
  );
}

/**
 * A box of the reference, under its title.
 *
 * @param props - The box.
 * @param props.title - Its title.
 * @param props.children - What is in it.
 * @returns The section.
 */
function ReferenceSection(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <CanvasPanelSection look="plain" title={props.title}>
      <Card radius="inner" className="overflow-hidden">
        {props.children}
      </Card>
    </CanvasPanelSection>
  );
}
