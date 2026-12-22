/**
 * The dialog something is installed from - an integration, a package, a container: a search and
 * what it found; one item's own page, with what installing it does; and, for code nobody reviewed,
 * one question. The three take each other's place in the same card, which moves to the size of the
 * one it shows.
 *
 * It draws them and knows nothing of what is listed: the results and the item are the caller's, its
 * data the hooks'. Escape goes back one view, then clears the search, then shuts it; nothing shuts
 * it nor goes back while something is being installed.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  Modal,
  ModalActions,
  ModalMark,
  PHONE_QUERY,
  SearchField,
  type UiIconId,
} from '@nebulahome/ui';

import { useMediaQuery } from '@/lib/use-media-query';
import type { TrustQuestion } from '@/routes/library/trust-prompt';

import { CatalogueItem, type CatalogueItemProps } from './catalogue-item';

/** The item open in the dialog. */
export type CatalogueDialogItem = Omit<CatalogueItemProps, 'isActionShown'> & {
  /** What tells it from another: its page fades in when it changes. */
  readonly id: string;

  /** Its colour, which washes the card; null for the accent. */
  readonly tint: string | null;

  /** Whether it is being installed: the dialog stays. */
  readonly isBusy: boolean;

  /** Goes back to the results. */
  readonly onBack: () => void;
};

/** What the dialog needs. */
export type CatalogueDialogProps = {
  readonly isOpen: boolean;

  /** Shuts it. */
  readonly onClose: () => void;

  /** The glyph beside the title. */
  readonly icon: UiIconId;

  /** "Install an integration". */
  readonly title: string;

  /** Where the results come from. */
  readonly subtitle: string;

  /** What is typed, and what the search looks for. */
  readonly search: string;
  readonly onSearch: (search: string) => void;
  readonly searchPlaceholder: string;

  /** What the search found. */
  readonly results: ReactNode;

  /** The item open; null while choosing. */
  readonly item: CatalogueDialogItem | null;

  /** What is asked before going on; null when nothing is. */
  readonly question?: TrustQuestion | null;
};

/**
 * Renders the dialog.
 *
 * @param props - See {@link CatalogueDialogProps}.
 * @returns The dialog.
 */
export function CatalogueDialog(props: CatalogueDialogProps) {
  const { t } = useTranslation();
  const {
    isOpen,
    onClose,
    icon,
    title,
    subtitle,
    search,
    onSearch,
    searchPlaceholder,
    results,
    item,
    question = null,
  } = props;
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isBusy = item?.isBusy === true;

  /** Shuts it, unless something is being installed. */
  const close = (): void => {
    if (!isBusy) {
      onClose();
    }
  };

  /** One view back, or shut. */
  const back = (): void => {
    if (question !== null) {
      question.onBack();
    } else if (item === null) {
      close();
    } else if (!isBusy) {
      item.onBack();
    }
  };

  const shared = {
    isOpen,
    onClose: close,
    onEscape: back,
    layout: 'card',
    isSheetOnPhone: true,
  } as const;

  if (question !== null) {
    return (
      <Modal
        {...shared}
        view="question"
        size="medium"
        title={question.title}
        description={question.description}
        lead={
          <ModalMark tone="warning">
            <AppIcon id="shield-alert" size={20} />
          </ModalMark>
        }
        footer={
          <ModalActions
            start={
              // eslint-disable-next-line jsx-a11y/no-autofocus -- the button pressed is gone: the way back takes the keys
              <Button autoFocus variant="ghost" onClick={question.onBack}>
                {t('common.back', 'Back')}
              </Button>
            }
          >
            <Button onClick={question.onConfirm}>{question.confirmLabel}</Button>
          </ModalActions>
        }
      >
        {question.body}
      </Modal>
    );
  }

  if (item !== null) {
    const { id, tint, onBack, ...page } = item;

    return (
      <Modal
        {...shared}
        view={`item:${id}`}
        size="xlarge"
        head="bare"
        tint={tint}
        title={page.name}
        lead={
          <Button
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the row pressed is gone: the way back takes the keys
            autoFocus
            variant="ghost"
            size="compact"
            className="pl-2"
            disabled={isBusy}
            onClick={onBack}
          >
            <AppIcon id="chevron-left" size={15} />
            {t('catalogue.results', 'Results')}
          </Button>
        }
        {...(isPhone ? { footer: <div className="w-full">{page.action}</div> } : {})}
      >
        <CatalogueItem {...page} isActionShown={!isPhone} />
      </Modal>
    );
  }

  return (
    <Modal
      {...shared}
      view="list"
      size="xlarge"
      height="tall"
      title={title}
      description={subtitle}
      lead={
        <ModalMark>
          <AppIcon id={icon} size={20} />
        </ModalMark>
      }
    >
      <SearchField
        isSticky
        isAutoFocused
        look="box"
        label={searchPlaceholder}
        placeholder={searchPlaceholder}
        value={search}
        onChange={onSearch}
      />
      {results}
    </Modal>
  );
}
