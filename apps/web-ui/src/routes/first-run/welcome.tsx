/**
 * The first screen of a machine without an account: a new house, or one brought back from a
 * backup. The language stands under the two, quiet: the screen opens in the browser's, choosing
 * another changes it at once, and the one it ends in becomes the house's.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { LOCALE_NAMES, SUPPORTED_LOCALES } from '@nebulahome/contracts';
import { AppIcon, Button, ListRow, Menu, type UiIconId } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { findRestore, goTo, type FirstRunScreen } from '@/routes/first-run/store';

/**
 * Renders one of the two ways.
 *
 * @param props - The way.
 * @param props.icon - Its glyph.
 * @param props.title - What it is.
 * @param props.note - What it starts from.
 * @param props.to - Its first screen.
 * @returns The card.
 */
function Way(props: {
  readonly icon: UiIconId;
  readonly title: string;
  readonly note: string;
  readonly to: FirstRunScreen;
}) {
  const { icon, title, note, to } = props;

  return (
    <ListRow
      look="card"
      icon={<AppIcon id={icon} size={23} />}
      title={title}
      subtitle={note}
      hasChevron
      wrap={(className, parts) => (
        <button
          type="button"
          className={className}
          onClick={() => {
            goTo(to);
          }}
        >
          {parts}
        </button>
      )}
    />
  );
}

/**
 * Renders the language, and the list it opens.
 *
 * @returns The button.
 */
function Language() {
  const { t } = useTranslation();
  const language = useSession((state) => state.language);
  const choose = useSession((state) => state.chooseSetupLanguage);

  return (
    <Menu
      align="center"
      items={SUPPORTED_LOCALES.map((locale) => ({
        id: locale,
        label: LOCALE_NAMES[locale],
        isChosen: locale === language,

        /** Speaks it from now on. */
        onSelect: () => {
          choose(locale);
        },
      }))}
      trigger={({ isOpen, toggle, buttonRef }) => (
        <Button
          ref={buttonRef}
          variant="bare"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={`${t('firstRun.account.language', 'Language')}: ${LOCALE_NAMES[language]}`}
          onClick={toggle}
        >
          <AppIcon id="globe" size={16} />
          {LOCALE_NAMES[language]}
          <AppIcon id="chevron-down" size={14} />
        </Button>
      )}
    />
  );
}

/**
 * Renders the screen.
 *
 * @returns The two ways and the language.
 */
export function Welcome() {
  const { t } = useTranslation();

  // The page may have been closed while a house was being brought back: it opens on that.
  useEffect(() => {
    void findRestore();
  }, []);

  return (
    <div className="flex flex-col gap-3">
      <Way
        icon="house"
        title={t('firstRun.welcome.new', 'New house')}
        note={t('firstRun.welcome.newNote', 'Start from scratch')}
        to="account"
      />
      <Way
        icon="rotate-ccw-clock"
        title={t('firstRun.welcome.restore', 'Restore')}
        note={t('firstRun.welcome.restoreNote', 'From a backup')}
        to="files"
      />
      <div className="mt-2 flex justify-center">
        <Language />
      </div>
    </div>
  );
}
