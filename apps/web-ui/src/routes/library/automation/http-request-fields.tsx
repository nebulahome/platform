/**
 * The fields of an HTTP request (board N-Blocks-Actions): the method and the address, the
 * parameters, the headers, the body and how long to wait for an answer.
 *
 * A parameter is an entity's reading under a name, as an expression's variables are, and is put
 * into the address or the body where `{{ name }}` is written - drawn there in its colour, the way
 * an alias's formula draws its sources (`alias-formula-field.tsx`). Renaming one rewrites its
 * uses. A header named Authorization is a password field: the server seals it on save and only
 * says it is kept from then on.
 */
import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  aliasScalarFromState,
  expressionVariableNameSchema,
  HTTP_METHODS,
  type AutomationAction,
  type HttpBodyKind,
  type HttpHeader,
  type HttpMethod,
  type TagColor,
} from '@nebulahome/contracts';
import {
  AppIcon,
  Badge,
  Button,
  CanvasPanelSection,
  cn,
  FormMessage,
  IconButton,
  Segmented,
  SelectField,
  TextField,
} from '@nebulahome/ui';

import { numberFormat } from '@/i18n/formatters';
import { blockIdOf, carryBlockId, useRowIds } from '@/lib/block-ids';
import { METHOD_TONES } from '@/lib/http-methods';
import { formatJsonTemplate } from '@/lib/json-template';
import { partialEntityId } from '@/library/automation-draft';
import { sourceColors, VARIABLE_PATTERN } from '@/library/parameter-colors';
import {
  AliasFormulaField,
  SOURCE_COLOR_CLASSES,
  templateSegments,
  VARIABLE_TEXT,
} from '@/routes/library/alias-formula-field';
import { useEditorHouse } from '@/routes/library/automation/editor-house';
import { DurationField } from '@/routes/library/duration-field';
import { EntityField } from '@/routes/library/entity-field';

/** An HTTP request action. */
type HttpRequestAction = Extract<AutomationAction, { type: 'http_request' }>;

/** What the address field shows while empty. */
const URL_EXAMPLE = 'https://hooks.example.com/house/{{ door }}/state';

/** What a JSON body shows while empty. */
const BODY_EXAMPLE = '{ "power_w": {{ power }} }';

/** What a header's name shows while empty: a header name, never translated. */
const HEADER_EXAMPLE = 'Content-Type';

/** What a parameter's hint shows as one, in braces. */
const TOKEN_EXAMPLE = '{{ power }}';

/** The columns of a parameter's row: name, entity, reading, remove. */
const PARAMETER_COLUMNS = 'grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5rem_auto] gap-2';

/**
 * A text with one parameter's uses renamed.
 *
 * @param text - The address or the body.
 * @param from - The old name.
 * @param to - The new one.
 * @returns The text with `{{ from }}` written `{{ to }}`; unchanged while either is no name.
 */
function renamed(text: string, from: string, to: string): string {
  return VARIABLE_PATTERN.test(from) && VARIABLE_PATTERN.test(to)
    ? text.replaceAll(new RegExp(`\\{\\{\\s*${from}\\s*\\}\\}`, 'gu'), `{{ ${to} }}`)
    : text;
}

/**
 * The name a new parameter gets: `p1`, `p2`, the first one not taken.
 *
 * @param taken - The names already used.
 * @returns The name.
 */
export function freeName(taken: readonly string[]): string {
  let number = 1;

  while (taken.includes(`p${String(number)}`)) {
    number += 1;
  }

  return `p${String(number)}`;
}

/**
 * Lets a parameter being dragged land only in the address or the body (`data-parameter-drop`):
 * left alone, the browser would drop its text into any field it is let go over.
 */
function dropOnlyIntoTemplates(): void {
  /**
   * Refuses the drag anywhere else.
   *
   * @param event - The drag over or the drop.
   */
  const refuse = (event: DragEvent): void => {
    if (event.target instanceof Element && event.target.closest('[data-parameter-drop]') !== null) {
      return;
    }

    event.preventDefault();

    if (event.dataTransfer !== null) {
      event.dataTransfer.dropEffect = 'none';
    }
  };

  /** Lets drags be again, once this one is over. */
  const stop = (): void => {
    document.removeEventListener('dragover', refuse, true);
    document.removeEventListener('drop', refuse, true);
    document.removeEventListener('dragend', stop, true);
  };

  document.addEventListener('dragover', refuse, true);
  document.addEventListener('drop', refuse, true);
  document.addEventListener('dragend', stop, true);
}

/**
 * Whether a header is the one kept secret.
 *
 * @param header - The header.
 * @returns True for Authorization, in any case.
 */
function isSecret(header: HttpHeader): boolean {
  return header.name.toLowerCase() === 'authorization';
}

/**
 * Checks a candidate parameter name against the contract schema and existing sibling names.
 *
 * @param candidate - Lower-cased input string.
 * @param taken - Names already used by other rows.
 * @param t - Translation function.
 * @returns Error message when invalid or duplicate, otherwise undefined.
 */
function parameterNameIssue(
  candidate: string,
  taken: ReadonlySet<string>,
  t: ReturnType<typeof useTranslation>['t'],
): string | undefined {
  if (candidate === '') {
    return t(
      'library.httpRequestFields.nameEmpty',
      'Name must start with a letter and cannot be empty.',
    );
  }

  if (candidate === 'true' || candidate === 'false') {
    return t('library.httpRequestFields.nameReserved', '"{{name}}" is a reserved word.', {
      name: candidate,
    });
  }

  if (!expressionVariableNameSchema.safeParse(candidate).success) {
    return t(
      'library.httpRequestFields.nameInvalid',
      'Use lower-case letters, digits, and underscores (max 32), starting with a letter.',
    );
  }

  if (taken.has(candidate)) {
    return t('library.httpRequestFields.nameTaken', 'Another parameter already uses "{{name}}".', {
      name: candidate,
    });
  }

  return undefined;
}

/**
 * One parameter row with local buffering for invalid intermediate variable names.
 *
 * @param props - Row data and callbacks.
 * @param props.name - Committed variable name.
 * @param props.entityId - Selected entity id.
 * @param props.taken - Variable names used by sibling rows.
 * @param props.color - Palette color assigned to this parameter.
 * @param props.reading - Live reading value for display.
 * @param props.onRename - Called only with valid, non-duplicate names.
 * @param props.onEntityChange - Called when the entity changes.
 * @param props.onRemove - Called when removing this row.
 * @returns The row and any inline validation message beneath it.
 */
function ParameterRow(props: {
  readonly name: string;
  readonly entityId: string;
  readonly taken: ReadonlySet<string>;
  readonly color: TagColor;
  readonly reading: ReturnType<typeof aliasScalarFromState>;
  readonly onRename: (next: string) => void;
  readonly onEntityChange: (entityId: string) => void;
  readonly onRemove: () => void;
}) {
  const { name, entityId, taken, color, reading, onRename, onEntityChange, onRemove } = props;
  const { t } = useTranslation();
  const [draftName, setDraftName] = useState<string | null>(null);
  const shown = draftName ?? name;
  const issue = draftName === null ? undefined : parameterNameIssue(draftName, taken, t);

  return (
    <div className="flex flex-col gap-1">
      <div className={cn(PARAMETER_COLUMNS, 'items-center')}>
        <span className="relative">
          {/* shortcut: HTML5 drag, so no touch screen; there the name is typed in braces. */}
          <span
            aria-hidden="true"
            draggable
            title={t('library.httpRequestFields.dragIntoText', 'Drag into address or body')}
            className={cn(
              'absolute inset-y-0 left-1.5 z-10 flex cursor-grab items-center active:cursor-grabbing',
              VARIABLE_TEXT[color],
            )}
            onDragStart={(event) => {
              // The browser drops the text where it is let go and tells React.
              event.dataTransfer.setData('text/plain', `{{ ${name} }}`);
              event.dataTransfer.effectAllowed = 'copy';
              dropOnlyIntoTemplates();

              if (event.currentTarget.parentElement !== null) {
                event.dataTransfer.setDragImage(event.currentTarget.parentElement, 12, 12);
              }
            }}
          >
            <AppIcon id="grip-vertical" size={14} />
          </span>
          <TextField
            label={t('library.httpRequestFields.name', 'Name')}
            isLabelHidden
            size="compact"
            aria-invalid={issue !== undefined}
            className={cn(
              'pl-6 font-mono',
              SOURCE_COLOR_CLASSES[color],
              issue !== undefined ? 'border-danger focus-visible:border-danger' : undefined,
            )}
            value={shown}
            onChange={(event) => {
              const next = event.target.value.toLowerCase();

              if (parameterNameIssue(next, taken, t) !== undefined) {
                setDraftName(next);

                return;
              }

              setDraftName(null);

              if (next !== name) {
                onRename(next);
              }
            }}
            onBlur={() => {
              setDraftName(null);
            }}
          />
        </span>
        <EntityField
          label={t('library.httpRequestFields.entityForName', 'Entity for {{name}}', {
            name,
          })}
          isLabelHidden
          size="compact"
          value={entityId}
          onChange={onEntityChange}
        />
        <span className="truncate text-right font-mono text-caption text-foreground-muted">
          {reading === undefined
            ? '-'
            : typeof reading === 'number'
              ? numberFormat({ maximumFractionDigits: 2 }).format(reading)
              : String(reading)}
        </span>
        <IconButton
          label={t('library.httpRequestFields.removeName', 'Remove {{name}}', { name })}
          variant="danger"
          size="small"
          onClick={onRemove}
        >
          <AppIcon id="x" size={13} />
        </IconButton>
      </div>
      {issue === undefined ? null : <FormMessage tone="danger">{issue}</FormMessage>}
    </div>
  );
}

/**
 * Renders the fields of an HTTP request.
 *
 * @param props - The action and its change handler.
 * @param props.action - The HTTP request.
 * @param props.onChange - Called with it as it now stands.
 * @param props.layout - In a card, or as sections of the tree editor's panel.
 * @returns The fields.
 */
export function HttpRequestFields(props: {
  readonly action: HttpRequestAction;
  readonly onChange: (action: AutomationAction) => void;

  /** In a block's card (the default), or in the tree editor's panel, each part a titled section. */
  readonly layout?: 'card' | 'panel';
}) {
  const { t } = useTranslation();

  const { action, onChange } = props;
  const isPanel = props.layout === 'panel';

  /**
   * One part of the fields: as it is in a card, or a titled section in the panel.
   *
   * @param title - The section's title.
   * @param body - The part.
   * @param extra - What else the section shows: its aside, its note.
   * @param extra.aside - What sits right of its title.
   * @param extra.note - A line under it.
   * @returns The part.
   */
  const part = (
    title: string,
    body: ReactNode,
    extra: { readonly aside?: string; readonly note?: string } = {},
  ): ReactNode =>
    isPanel ? (
      <CanvasPanelSection title={title} {...extra}>
        {body}
      </CanvasPanelSection>
    ) : (
      body
    );
  const house = useEditorHouse();
  const variables = Object.entries(action.variables ?? {});
  const rows = useRowIds(variables.length);
  const colors = sourceColors(
    variables.map(([name, entityId], index) => ({
      rowKey: String(index),
      variableName: name,
      entityId,
    })),
  );
  const sources = variables.map(([name], index) => ({
    variableName: name,
    color: colors.get(String(index)) ?? 'blue',
  }));
  const headers = action.headers ?? [];
  const body = action.body ?? { kind: 'none', text: '' };
  const hasBody = action.method !== 'GET' && action.method !== 'HEAD';
  const tidied = body.kind === 'json' ? formatJsonTemplate(body.text) : null;

  /**
   * Writes the parameters back, and a renamed one's uses with them.
   *
   * @param entries - Name and entity, in order.
   * @param rename - The old name and the new, when one was renamed.
   */
  const setVariables = (
    entries: readonly (readonly [string, string])[],
    rename?: readonly [string, string],
  ): void => {
    /**
     * Renames the uses in one text.
     *
     * @param text - The address or the body.
     * @returns It renamed.
     */
    const follow = (text: string): string =>
      rename === undefined ? text : renamed(text, rename[0], rename[1]);

    onChange({
      ...action,
      url: follow(action.url),
      variables: Object.fromEntries(entries),
      ...(action.body === undefined
        ? {}
        : { body: { ...action.body, text: follow(action.body.text) } }),
    });
  };

  /**
   * Writes the headers back.
   *
   * @param next - The headers, in order.
   */
  const setHeaders = (next: readonly HttpHeader[]): void => {
    onChange({ ...action, headers: [...next] });
  };

  /**
   * Writes the body back.
   *
   * @param next - What changes.
   */
  const setBody = (next: Partial<{ kind: HttpBodyKind; text: string }>): void => {
    onChange({ ...action, body: { ...body, ...next } });
  };

  return (
    <>
      {part(
        t('automationPanels.http.request', 'Request'),
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-2">
          <SelectField
            label={t('library.httpRequestFields.method', 'Method')}
            isLabelHidden
            options={HTTP_METHODS.map((method) => ({
              value: method,
              label: method,
              leading: (
                <span className={cn('size-2 rounded-full bg-current', METHOD_TONES[method])} />
              ),
            }))}
            value={action.method}
            onChange={(method) => {
              onChange({ ...action, method: method as HttpMethod });
            }}
          />
          <div data-parameter-drop>
            <AliasFormulaField
              label={t('library.httpRequestFields.address', 'Address')}
              isLabelHidden
              required
              minRows={1}
              placeholder={URL_EXAMPLE}
              paint={templateSegments}
              sources={sources}
              value={action.url}
              onChange={(url) => {
                onChange({ ...action, url: url.replaceAll(/[\r\n]/gu, '') });
              }}
            />
          </div>
        </div>,
        {
          note: t('automationPanels.http.requestHint', 'Insert a reading using {{ example }}.', {
            example: TOKEN_EXAMPLE,
          }),
        },
      )}

      {part(
        t('automationPanels.http.readings', 'Readings'),
        <div className="flex flex-col gap-2">
          {isPanel ? null : (
            <span className="text-caption font-medium text-foreground-muted">
              {t('library.httpRequestFields.parameters', 'Parameters')}
            </span>
          )}
          {variables.length === 0 ? null : (
            <div
              className={cn(
                PARAMETER_COLUMNS,
                'font-mono text-label text-foreground-subtle uppercase',
              )}
            >
              <span>{t('library.httpRequestFields.name', 'Name')}</span>
              <span>{t('library.httpRequestFields.entity', 'Entity')}</span>
              <span className="text-right">{t('library.httpRequestFields.now', 'Now')}</span>
              <span />
            </div>
          )}
          {variables.map(([name, entityId], index) => {
            const reading =
              entityId === '' ? undefined : aliasScalarFromState(house.stateOf(entityId));
            const taken = new Set(
              variables.filter((unused, at) => at !== index).map(([each]) => each),
            );

            return (
              <Fragment key={rows.keyOf(index)}>
                <ParameterRow
                  name={name}
                  entityId={entityId}
                  taken={taken}
                  color={sources[index]?.color ?? 'blue'}
                  reading={reading}
                  onRename={(next) => {
                    setVariables(
                      variables.map((entry, at) => (at === index ? [next, entry[1]] : entry)),
                      [name, next],
                    );
                  }}
                  onEntityChange={(next) => {
                    setVariables(
                      variables.map((entry, at) =>
                        at === index ? [entry[0], partialEntityId(next)] : entry,
                      ),
                    );
                  }}
                  onRemove={() => {
                    rows.removed(index);
                    setVariables(variables.filter((entry) => entry !== variables[index]));
                  }}
                />
              </Fragment>
            );
          })}
          <Button
            variant="ghost"
            size="compact"
            className="self-start"
            disabled={variables.length >= 16}
            onClick={() => {
              rows.added();
              setVariables([...variables, [freeName(variables.map(([each]) => each)), '']]);
            }}
          >
            <AppIcon id="plus" size={13} />
            {t('library.httpRequestFields.addAParameter', 'Add a parameter')}
          </Button>
          <span className="text-caption text-foreground-subtle">
            {t(
              'library.httpRequestFields.parametersHint',
              'Insert a parameter into the address or body by dragging its handle or typing {{example}}. Renaming it updates every use.',
              { example: TOKEN_EXAMPLE },
            )}
          </span>
        </div>,
        {
          aside: t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
            n: variables.length,
            max: 16,
          }),
        },
      )}

      {part(
        t('automationPanels.http.headers', 'Headers'),
        <div className="flex flex-col gap-2">
          {isPanel ? null : (
            <span className="text-caption font-medium text-foreground-muted">
              {t('library.httpRequestFields.headers', 'Headers')}
            </span>
          )}
          {headers.map((header, index) => (
            <div
              key={blockIdOf(header)}
              className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-2"
            >
              <TextField
                label={t('library.httpRequestFields.headerName', 'Header name')}
                isLabelHidden
                size="compact"
                className="font-mono"
                placeholder={HEADER_EXAMPLE}
                value={header.name}
                onChange={(event) => {
                  setHeaders(
                    headers.map((entry, at) =>
                      at === index
                        ? carryBlockId(entry, { ...entry, name: event.target.value })
                        : entry,
                    ),
                  );
                }}
              />
              <div className="relative">
                <TextField
                  label={t('library.httpRequestFields.headerValue', 'Value of {{name}}', {
                    name: header.name,
                  })}
                  isLabelHidden
                  size="compact"
                  className={cn('font-mono', isSecret(header) ? 'pr-24' : undefined)}
                  type={isSecret(header) ? 'password' : 'text'}
                  autoComplete={isSecret(header) ? 'new-password' : 'off'}
                  placeholder={typeof header.value === 'string' ? undefined : '••••••••••••'}
                  value={typeof header.value === 'string' ? header.value : ''}
                  onChange={(event) => {
                    setHeaders(
                      headers.map((entry, at) =>
                        at === index
                          ? carryBlockId(entry, { ...entry, value: event.target.value })
                          : entry,
                      ),
                    );
                  }}
                />
                {isSecret(header) ? (
                  <Badge
                    size="small"
                    icon={<AppIcon id="lock" size={11} />}
                    className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
                  >
                    {t('library.httpRequestFields.secret', 'Secret')}
                  </Badge>
                ) : null}
              </div>
              <IconButton
                label={t('library.httpRequestFields.removeHeader', 'Remove {{name}}', {
                  name: header.name,
                })}
                variant="danger"
                size="small"
                onClick={() => {
                  setHeaders(headers.filter((entry) => entry !== header));
                }}
              >
                <AppIcon id="x" size={13} />
              </IconButton>
            </div>
          ))}
          <Button
            variant="ghost"
            size="compact"
            className="self-start"
            disabled={headers.length >= 20}
            onClick={() => {
              setHeaders([...headers, { name: '', value: '' }]);
            }}
          >
            <AppIcon id="plus" size={13} />
            {t('library.httpRequestFields.addAHeader', 'Add a header')}
          </Button>
          <span className="text-caption text-foreground-subtle">
            {t(
              'library.httpRequestFields.secretHint',
              'Authorization headers are automatically encrypted and hidden.',
            )}
          </span>
        </div>,
        {
          aside: t('automationPanels.formula.readingsCount', '{{n}} of {{max}}', {
            n: headers.length,
            max: 20,
          }),
        },
      )}

      {hasBody
        ? part(
            t('automationPanels.http.body', 'Body'),
            <div className="flex flex-col gap-2">
              {isPanel ? null : (
                <span className="text-caption font-medium text-foreground-muted">
                  {t('library.httpRequestFields.body', 'Body')}
                </span>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  label={t('library.httpRequestFields.body', 'Body')}
                  size="compact"
                  options={[
                    { value: 'none', label: t('library.httpRequestFields.none', 'None') },
                    { value: 'json', label: 'JSON' },
                    { value: 'form', label: t('library.httpRequestFields.form', 'Form') },
                    { value: 'text', label: t('library.httpRequestFields.text', 'Text') },
                  ]}
                  value={body.kind}
                  onChange={(kind) => {
                    setBody({ kind });
                  }}
                />
                {body.kind === 'json' && body.text.trim() !== '' ? (
                  <span className="flex items-center gap-3 text-caption">
                    <span
                      className={cn(
                        'flex items-center gap-1.5',
                        tidied === null ? 'text-warning' : 'text-success',
                      )}
                    >
                      <AppIcon id={tidied === null ? 'triangle-alert' : 'check'} size={12} />
                      {tidied === null
                        ? t('library.httpRequestFields.notJson', 'Not valid JSON')
                        : t('library.httpRequestFields.validJson', 'Valid JSON')}
                    </span>
                    <Button
                      variant="ghost"
                      size="compact"
                      disabled={tidied === null}
                      onClick={() => {
                        setBody({ text: tidied ?? body.text });
                      }}
                    >
                      <AppIcon id="braces" size={13} />
                      {t('library.httpRequestFields.format', 'Format')}
                    </Button>
                  </span>
                ) : null}
              </div>
              {body.kind === 'none' ? null : (
                <div data-parameter-drop>
                  <AliasFormulaField
                    label={t('library.httpRequestFields.body', 'Body')}
                    isLabelHidden
                    minRows={4}
                    placeholder={body.kind === 'json' ? BODY_EXAMPLE : ''}
                    paint={templateSegments}
                    sources={sources}
                    value={body.text}
                    hint={t(
                      'library.httpRequestFields.bodyHint',
                      'Format adjusts indentation. Parameters keep their entity type (number, text, or boolean).',
                    )}
                    onChange={(text) => {
                      setBody({ text });
                    }}
                  />
                </div>
              )}
            </div>,
            {},
          )
        : null}

      {part(
        t('automationPanels.http.timeout', 'Timeout'),
        <div className="grid gap-3 sm:grid-cols-2">
          <DurationField
            label={t('library.httpRequestFields.timeOutAfter', 'Timeout')}
            maxMs={60_000}
            value={action.timeoutMs}
            onChange={(timeoutMs) => {
              onChange({ ...action, timeoutMs: timeoutMs ?? 10_000 });
            }}
          />
        </div>,
        {},
      )}
    </>
  );
}
