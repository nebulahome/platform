/**
 * Countries by name, in the interface's language: `IT` is "Italy" in English and "Italia" in Italian. The names
 * come from the browser's own tables (`Intl.DisplayNames`), so nothing is shipped or fetched for them.
 */
import { formattingLocale } from '@/i18n/formatters';

/** One table per locale, made once. */
const TABLES = new Map<string, Intl.DisplayNames>();

/**
 * A country's name.
 *
 * @param code - ISO 3166-1 alpha-2, such as `IT`.
 * @param locale - The locale to name it in; the interface's by default.
 * @returns The name, or the code when the browser has none.
 */
export function regionName(code: string, locale: string = formattingLocale()): string {
  let table = TABLES.get(locale);
  if (table === undefined) {
    table = new Intl.DisplayNames([locale], { type: 'region', fallback: 'code' });
    TABLES.set(locale, table);
  }
  try {
    return table.of(code) ?? code;
  } catch {
    return code;
  }
}
