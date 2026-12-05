/**
 * The gallery's integration cards (`CARD-Picker`, `CARD-Settings`): the Add card picker opened on
 * "From integrations", where Acme's Duo card is offered for the house's two Duo plugs and its Bulb
 * card is left out, and the settings of a Duo card with its plug chosen among those two.
 * Development only.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';

import type { CardView, DashboardLayout } from '@nebulahome/contracts';
import { Button } from '@nebulahome/ui';

import { PACKAGE_QUERY_KEYS } from '@/extensions/api';
import { LIBRARY_QUERY_KEYS } from '@/library/api';
import { AddCardDialog } from '@/routes/dashboard/add-card-dialog';
import { sampleDashboardData } from '@/routes/dashboard/card-samples';
import { CardSettings } from '@/routes/dashboard/card-settings';
import { aDevice, aVendor } from '@/testing/fixtures';

/**
 * One of Acme's cards, asking for a device of one of its drivers.
 *
 * @param id - The card's id.
 * @param name - Its name.
 * @param driver - The driver its device must be.
 * @returns The card.
 */
function acmeCard(id: string, name: string, driver: string): CardView {
  return {
    id,
    name,
    description: null,
    icon: 'plug',
    sizes: ['small', 'wide'],
    padding: 'default',
    options: [
      { key: 'device', type: 'device', label: 'Plug', isRequired: true, drivers: [driver] },
    ],
    preview: null,
  };
}

/** Acme, with a card for its plug, which the house has, and one for its bulb, which it has not. */
const ACME = aVendor({
  id: 'acme',
  name: 'Acme',
  color: '#f5a524',
  cards: [acmeCard('duo', 'Acme Duo', 'duo'), acmeCard('bulb', 'Acme Bulb', 'bulb')],
});

/** The house's two Duo plugs. */
const DEVICES = [
  aDevice({
    id: 'studio-plug',
    name: 'Studio plug',
    vendorId: 'acme',
    driverId: 'duo',
    driverName: 'Duo',
    model: 'Duo',
    areaName: 'Studio',
  }),
  aDevice({
    id: 'kitchen-plug',
    name: 'Kitchen plug',
    vendorId: 'acme',
    driverId: 'duo',
    driverName: 'Duo',
    model: 'Duo',
    areaName: 'Kitchen',
  }),
];

/** What the picker and the settings read, without a hub behind them. */
const CACHE = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
});

CACHE.setQueryData(LIBRARY_QUERY_KEYS.vendors, [ACME]);
CACHE.setQueryData(LIBRARY_QUERY_KEYS.devices, DEVICES);
CACHE.setQueryData(PACKAGE_QUERY_KEYS.list, []);

/** The dashboard's data, with Acme installed. */
const DATA = { ...sampleDashboardData(), vendorById: new Map([[ACME.id, ACME]]) };

/** A dashboard with one Duo card, on the studio plug. */
const LAYOUT: DashboardLayout = {
  cards: [
    {
      id: 'duo-card',
      type: 'extension',
      x: 0,
      y: 0,
      w: 2,
      h: 1,
      source: { kind: 'integration', id: 'acme' },
      cardId: 'duo',
      title: null,
      options: { device: 'studio-plug' },
    },
  ],
};

/**
 * Does nothing: the samples are not edited.
 */
function ignore(): void {
  // Nothing to do.
}

/**
 * Renders the integration cards' samples: the picker is a dialog over the whole page, so it opens
 * from a button.
 *
 * @returns The button for the picker, then the settings.
 */
export function IntegrationCardsGallery() {
  const [isOpen, setOpen] = useState(false);

  return (
    <QueryClientProvider client={CACHE}>
      <MemoryRouter>
        <div className="flex w-full flex-col gap-6">
          <Button
            size="compact"
            variant="ghost"
            className="self-start"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open the Add card picker
          </Button>
          <AddCardDialog
            isOpen={isOpen}
            initialCategory="integrations"
            targetName="Home"
            isInGroup={false}
            data={DATA}
            scenes={[]}
            onClose={() => {
              setOpen(false);
            }}
            onAdd={() => {
              setOpen(false);
            }}
          />
          <div className="relative h-150 w-full">
            <CardSettings
              layout={LAYOUT}
              cardId="duo-card"
              pendingKind={null}
              data={DATA}
              scenes={[]}
              side="right"
              isCopied={false}
              onChange={ignore}
              onSettled={ignore}
              onRemove={ignore}
              onCopy={ignore}
              onClose={ignore}
            />
          </div>
        </div>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
