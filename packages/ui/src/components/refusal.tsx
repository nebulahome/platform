/**
 * The panel a page shows when the read failed.
 *
 * A failure is a fact with a heading, unlike an empty room: it names what went wrong, and a
 * person reading it should be able to tell at a glance that it is not the page's normal state.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Panel } from './panel.js';

/** What the notice needs. */
export type RefusalProps = {
  /** What went wrong. */
  readonly children: ReactNode;
};

/**
 * Renders the notice.
 *
 * @param props - See {@link RefusalProps}.
 * @returns The notice.
 */
export function Refusal(props: RefusalProps) {
  const { t } = useTranslation();

  return (
    <Panel title={t('library.library.couldNotRead', 'Could not read')}>
      <p role="alert" className="border-t border-border px-5.5 py-3.5 text-ui text-danger">
        {props.children}
      </p>
    </Panel>
  );
}
