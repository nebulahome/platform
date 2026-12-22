/**
 * The alias pages on sample data, for the gallery: the list, what needs a look, an empty house, and
 * an alias open - a thermostat with values from every source, a light made of five lamps, a stored
 * value, one whose code fails and one that lost its input - with a value picked, an action's own
 * page, and at a phone's width. Each frame is the list with the editor over it, as the app has it.
 */
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';

import { AliasesPage } from '@/routes/library/aliases/aliases-page';
import { AliasEditorPage } from '@/routes/library/aliases/editor/alias-editor-page';
import {
  GARAGE_POWER,
  GUEST_MODE,
  LIGHTS,
  sampleAliasCache,
  THERMOSTAT,
  WASHER,
} from '@/testing/alias-samples';

const FULL = sampleAliasCache(false);
const EMPTY = sampleAliasCache(true);
const READ_ONLY = sampleAliasCache(false, false);

/**
 * The aliases' own routes, on a cache.
 *
 * @param props - Where they start, and what they read.
 * @param props.at - The address.
 * @param props.cache - The cache; the full house without one.
 * @returns The pages.
 */
export function AliasPages(props: { readonly at: string; readonly cache?: QueryClient }) {
  return (
    <QueryClientProvider client={props.cache ?? FULL}>
      <MemoryRouter initialEntries={[props.at]}>
        <Routes>
          <Route path="/aliases/new" element={<AliasesPage isCreating />} />
          <Route path="/aliases" element={<AliasesPage />}>
            <Route path=":aliasId" element={<AliasEditorPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/**
 * A page of the application, framed the way the shell frames it.
 *
 * @param props - The page.
 * @param props.at - The address.
 * @param props.cache - The cache it reads.
 * @param props.isPhone - Whether it is as narrow as a phone.
 * @returns The framed page.
 */
function Frame(props: {
  readonly at: string;
  readonly cache?: QueryClient;
  readonly isPhone?: boolean;
}) {
  const { at, isPhone = false } = props;

  return (
    <div
      data-sample={at}
      className={`relative flex shrink-0 overflow-hidden rounded-panel border border-border bg-canvas ${
        isPhone ? 'h-[48rem] w-[24rem]' : 'left-1/2 h-[54rem] w-[min(94vw,90rem)] -translate-x-1/2'
      }`}
    >
      <AliasPages at={at} {...(props.cache === undefined ? {} : { cache: props.cache })} />
    </div>
  );
}

/**
 * The list, full, with what needs a look, and empty. New alias is a dialog over the whole page, so
 * the list's own button opens it here.
 *
 * @returns The pages.
 */
export function AliasListSamples() {
  return (
    <div className="flex w-full flex-col gap-6">
      <Frame at="/aliases" />
      <Frame at="/aliases?show=problems" />
      <Frame at="/aliases" cache={EMPTY} />
      <Frame at="/aliases" isPhone />
    </div>
  );
}

/**
 * An alias open, in each of its states.
 *
 * @returns The pages.
 */
export function AliasPageSamples() {
  const thermostat = `/aliases/${THERMOSTAT.id}`;

  return (
    <div className="flex w-full flex-col gap-6">
      <Frame at={thermostat} />
      <Frame at={`${thermostat}?tab=code`} />
      <Frame at={`${thermostat}?tab=file`} />
      <Frame at={`${thermostat}?tab=history`} />
      <Frame at={`/aliases/${LIGHTS.id}`} />
      <Frame at={`/aliases/${LIGHTS.id}?part=brightness&action=level`} />
      <Frame at={`/aliases/${GUEST_MODE.id}`} />
      <Frame at={`/aliases/${WASHER.id}`} />
      <Frame at={`/aliases/${GARAGE_POWER.id}`} />
      <Frame at={`${thermostat}?tab=code`} cache={READ_ONLY} />
      <Frame at={thermostat} isPhone />
    </div>
  );
}
