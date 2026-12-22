/**
 * The alias's code: the editor with what the checker finds and the path of the last run, and the
 * panel that tries it. Without the right to change it, or with developer mode off, it is only
 * read, and says which.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { CODE_BUILTINS, formatCode } from '@nebulahome/contracts';
import { AppIcon, Button, Note, Loading } from '@nebulahome/ui';

import { loadable } from '@/lib/loadable';
import { pythonOf } from '@/library/alias-trial';
import { readingOf } from '@/library/entity-reading';
import { useLive } from '@/live/live-store';
import { useAliasScope } from '@/routes/library/aliases/editor/alias-scope';
import { useAlias } from '@/routes/library/aliases/editor/alias-store';
import { TryPanel } from '@/routes/library/aliases/editor/code/try-panel';
import { useTrial } from '@/routes/library/aliases/editor/code/use-trial';

/** The editor, read when the code is first shown. */
const AliasCodeEditor = loadable(
  async () => (await import('@/routes/library/aliases/alias-code-editor')).default,
  () => <Loading className="h-full" />,
);

/**
 * Renders the code.
 *
 * @param props - Where it opens.
 * @param props.functionName - The function to bring into sight; null for the top.
 * @param props.onFunction - Called with the function the panel is about.
 * @param props.onSave - Saves the alias.
 * @returns The view.
 */
export function AliasCodeView(props: {
  readonly functionName: string | null;
  readonly onFunction: (name: string) => void;
  readonly onSave: () => void;
}) {
  const { functionName, onFunction, onSave } = props;
  const { t } = useTranslation();
  const { check, house, canWrite, canCode, detail } = useAliasScope();
  const readings = useLive((state) => state.readings);
  const code = useAlias((state) => state.draft.code);
  const parts = useAlias((state) => state.draft.parts);
  const edit = useAlias((state) => state.edit);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const trial = useTrial(functionName);
  const [problem] = check.problems;

  return (
    <div className="alias-code absolute inset-0 grid min-h-0 gap-4 overflow-y-auto pt-20 pr-4 pb-4 pl-[calc(var(--rail-inset,0px)+16px)] max-sm:pb-22 lg:grid-cols-[minmax(0,1fr)_380px] lg:overflow-hidden">
      <div className="flex min-h-120 min-w-0 flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-float lg:min-h-0">
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border px-4">
          <AppIcon id="braces" size={15} className="text-success" />
          <span className="truncate text-ui font-medium text-foreground">
            {t('aliasEditor.code.title', 'Code')}
          </span>
          <span className="truncate text-caption text-foreground-subtle">
            {t('library.aliasCode.subset', 'Python · subset')}
          </span>
          <span className="grow" />
          {canCode ? (
            <Button
              variant="bare"
              size="compact"
              onClick={() => {
                edit((draft) => ({ ...draft, code: formatCode(draft.code) }));
              }}
            >
              <AppIcon id="text-align-start" size={13} />
              {t('library.aliasCode.format', 'Format')}
            </Button>
          ) : null}
        </div>
        {canCode ? null : (
          <div className="p-3">
            <Note tone="accent">
              {canWrite
                ? t(
                    'library.aliasCode.readOnly',
                    'This alias keeps running. Turn on developer mode in Settings › Software to edit its code.',
                  )
                : t('aliasEditor.code.denied', 'You may read this code, not change it.')}
            </Note>
          </div>
        )}
        <div className="min-h-0 grow overflow-auto">
          <AliasCodeEditor
            label={t('aliasEditor.code.title', 'Code')}
            value={code}
            onChange={(next) => {
              // The editor says back what it is given, by Undo or Discard: that is no edit.
              edit((draft) => (draft.code === next ? draft : { ...draft, code: next }), {
                coalesce: 'code',
              });
              trial.clear();
            }}
            isReadOnly={!canCode}
            problems={check.problems}
            entities={house.entities.map((entity) => ({
              id: entity.entityId,
              name: entity.name,
            }))}
            parts={Object.keys(parts)}
            describe={(word) => {
              const entity = house.entityOf(word);

              if (entity !== undefined) {
                return {
                  title: word,
                  body: `${entity.name}\n${readingOf(entity, readings[word]).text}`,
                };
              }

              const builtin = CODE_BUILTINS.find((entry) => entry.name === word);

              return builtin === undefined
                ? null
                : { title: builtin.signature, body: `${builtin.summary}\n${builtin.example}` };
            }}
            trace={trial.result?.trace ?? null}
            onRun={trial.run}
            onSave={onSave}
            onCursor={(line, column) => {
              setCursor({ line, column });
            }}
            focus={functionName}
          />
        </div>
        <div className="flex h-9 shrink-0 items-center gap-4 border-t border-border px-4 text-caption text-foreground-subtle">
          {problem === undefined ? (
            <span className="flex items-center gap-1.5 text-success">
              <AppIcon id="check" size={12} />
              {t('library.aliasCode.noProblems', 'No problems')}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 text-danger" title={problem.message}>
              <AppIcon id="triangle-alert" size={12} />
              <span className="truncate">
                {t('aliasEditor.code.problem', 'Line {{line}}: {{message}}', {
                  line: problem.line,
                  message: problem.message,
                })}
              </span>
            </span>
          )}
          <span className="grow" />
          {trial.result?.kind === 'value' ? (
            <span className="font-mono">{pythonOf(trial.result.value)}</span>
          ) : null}
          <span className="shrink-0">
            {t('library.aliasCode.position', 'Ln {{line}}, Col {{column}}', cursor)}
          </span>
        </div>
      </div>
      <TryPanel key={detail.alias.id} trial={trial} onFunction={onFunction} />
    </div>
  );
}
