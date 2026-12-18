/**
 * The fields of a command of a package's own entity type: its id and its arguments, as the
 * package's manifest lists them. The web interface does not read the manifest, so both are
 * written in; the save names what is wrong with them.
 */
import { useTranslation } from 'react-i18next';

import type { JsonObject } from '@nebulahome/contracts';
import { TextArea, TextField } from '@nebulahome/ui';

/** What the fields need. */
export type CustomCommandFieldsProps = {
  /** The body: `{ command, args }`. */
  readonly params: Readonly<Record<string, unknown>>;

  /** Called with it as it now stands. */
  readonly onChange: (params: JsonObject) => void;
};

/**
 * Renders the fields.
 *
 * @param props - See {@link CustomCommandFieldsProps}.
 * @returns The fields.
 */
export function CustomCommandFields(props: CustomCommandFieldsProps) {
  const { t } = useTranslation();

  const { params, onChange } = props;
  const args = params['args'];

  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <TextField
        label={t('library.actionFields.commandId', 'Command')}
        size="compact"
        className="font-mono"
        placeholder={t('library.actionFields.commandIdExample', 'start_recording')}
        hint={t('library.actionFields.asItsPackageNames', 'As its package names it.')}
        value={typeof params['command'] === 'string' ? params['command'] : ''}
        onChange={(event) => {
          onChange({ ...(params as JsonObject), command: event.target.value });
        }}
      />
      <TextArea
        label={t('library.actionFields.arguments', 'Arguments')}
        className="font-mono text-mono-ui"
        hint={t('library.actionFields.jsonObjectOptional', 'A JSON object; empty for none.')}
        defaultValue={args === undefined ? '' : JSON.stringify(args, null, 2)}
        onBlur={(event) => {
          try {
            const parsed: unknown = JSON.parse(
              event.target.value === '' ? '{}' : event.target.value,
            );

            if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
              onChange({ ...(params as JsonObject), args: parsed as JsonObject });
            }
          } catch {
            // Left as typed: the save names what is wrong with it.
          }
        }}
      />
    </div>
  );
}
