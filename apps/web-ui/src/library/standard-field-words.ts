/**
 * The platform's words for its standard fields (ROOT PLAN_INTEGRATIONS_V2.md D18, §5.6): an
 * integration that asks `{ "use": "host" }` gets the platform's label, help, placeholder and
 * pattern message, which the interface translates. A help the integration wrote itself stays its
 * own, in English, like every other word an integration writes.
 *
 * The interval of a polled device is the platform's field too, though nobody asks for it by `use`:
 * the contracts make it from the integration's `polling`.
 */
import {
  POLL_INTERVAL_KEY,
  STANDARD_FIELDS,
  type SetupField,
  type StandardFieldId,
} from '@nebulahome/contracts';

import { defineMessage, text, translate, type Message } from '@/i18n/messages';

/** The words of one standard field. */
type Words = {
  readonly label: Message;
  readonly help?: Message;
  readonly placeholder?: Message;
  readonly patternMessage?: Message;
};

/** Every standard field's words, with the English the contracts give them. */
const WORDS: Readonly<Record<StandardFieldId, Words>> = {
  host: {
    label: defineMessage('fields.standard.host.label', 'Address'),
    help: defineMessage(
      'fields.standard.host.help',
      'An IP address or a name, with :port when it isn’t the default one.',
    ),
    placeholder: defineMessage('fields.standard.host.placeholder', '192.168.1.60'),
    patternMessage: defineMessage(
      'fields.standard.host.patternMessage',
      'An IP address or a name, with :port. No http:// and no path.',
    ),
  },
  port: { label: defineMessage('fields.standard.port.label', 'Port') },
  username: { label: defineMessage('fields.standard.username.label', 'User') },
  password: { label: defineMessage('fields.standard.password.label', 'Password') },
  token: { label: defineMessage('fields.standard.token.label', 'Token') },
  apiKey: { label: defineMessage('fields.standard.apiKey.label', 'API key') },
  serial: { label: defineMessage('fields.standard.serial.label', 'Serial number') },
  unitId: { label: defineMessage('fields.standard.unitId.label', 'Unit id') },
  latitude: { label: defineMessage('fields.standard.latitude.label', 'Latitude') },
  longitude: { label: defineMessage('fields.standard.longitude.label', 'Longitude') },
};

/**
 * A field with the platform's words translated, when it is a standard one; as it is otherwise.
 *
 * @param field - The field, as the server spelled it out.
 * @returns The same field, its standard words in the person's language.
 */
export function translatedField<TField extends SetupField>(field: TField): TField {
  // Told by its English: an integration may have an option of its own under the same key.
  if (
    field.key === POLL_INTERVAL_KEY &&
    field.type === 'number' &&
    field.label === 'Update every'
  ) {
    return {
      ...field,
      label: translate('fields.standard.pollInterval.label', 'Update every'),
      help: translate(
        'fields.standard.pollInterval.help',
        'How often the hub asks the device for its state.',
      ),
      ...(field.warnBelow === undefined
        ? {}
        : {
            warning: translate(
              'fields.standard.pollInterval.warning',
              'More often than every {{seconds}} s loads the device and the network.',
              { seconds: field.warnBelow },
            ),
          }),
    };
  }

  if (field.use === undefined) {
    return field;
  }

  const words = WORDS[field.use];
  const standard = STANDARD_FIELDS[field.use];
  // The platform's own help is translated; one the integration wrote stays as it wrote it.
  const isOwnHelp =
    field.help !== undefined && field.help !== ('help' in standard ? standard.help : undefined);

  return {
    ...field,
    label: text(words.label),
    ...(words.help === undefined || isOwnHelp || field.help === undefined
      ? {}
      : { help: text(words.help) }),
    ...(words.placeholder === undefined || !('placeholder' in field)
      ? {}
      : { placeholder: text(words.placeholder) }),
    ...(words.patternMessage === undefined || !('patternMessage' in field)
      ? {}
      : { patternMessage: text(words.patternMessage) }),
  };
}

/**
 * Every field of a group translated where it is a standard one.
 *
 * @param fields - The fields.
 * @returns The same fields, translated.
 */
export function translatedFields<TField extends SetupField>(fields: readonly TField[]): TField[] {
  return fields.map(translatedField);
}
