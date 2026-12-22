/**
 * The house's Infrared broker: the remotes learned through IR blasters, each button a button of
 * the house, and the blasters integrations provide.
 *
 * As the boards draw a broker: the way back, the lit mark, the name and its line, the state and
 * how many blasters, **Add remote** top right (disabled, with why, until there is a blaster), then
 * Overview, Remotes and Blasters. A remote's keypad is a page of its own
 * (`broker-infrared/remote-page`).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, HeroFact, TabPanel } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import { signalled } from '@/lib/signalled';
import { useTab } from '@/lib/use-tab';
import { BROKER_FALLBACK_MS } from '@/library/brokers-api';
import {
  fetchInfraredBlasters,
  fetchInfraredRemotes,
  fetchInfraredStatus,
  INFRARED_QUERY_KEYS,
} from '@/library/infrared-api';
import { AddDeviceWizard } from '@/routes/library/add-device/add-device-wizard';
import {
  InfraredBlasters,
  InfraredOverview,
  InfraredRemotes,
} from '@/routes/library/broker-infrared/infrared-tabs';
import { BrokerFailedNote, BrokerPage } from '@/routes/library/broker-page';
import { TabReads } from '@/routes/library/broker-parts';
import { useAreas } from '@/routes/library/use-areas';

/** The tabs of the page; the first is the page itself. */
const TABS = ['overview', 'remotes', 'blasters'] as const;

/** One tab. */
type InfraredTab = (typeof TABS)[number];

/**
 * Renders the Infrared broker's page.
 *
 * @returns The page.
 */
export function InfraredBrokerPage() {
  const { t } = useTranslation();
  const can = useSession((state) => state.can);
  const canWrite = can('device:write');
  const [tab, setTab] = useTab<InfraredTab>(TABS);
  const [isAdding, setAdding] = useState(false);

  const status = useQuery({
    queryKey: INFRARED_QUERY_KEYS.status,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchInfraredStatus),
  });
  const remotes = useQuery({
    queryKey: INFRARED_QUERY_KEYS.remotes,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchInfraredRemotes),
  });
  const blasters = useQuery({
    queryKey: INFRARED_QUERY_KEYS.blasters,
    refetchInterval: BROKER_FALLBACK_MS,
    queryFn: signalled(fetchInfraredBlasters),
  });
  const { roomOf } = useAreas();

  const current = status.data;
  // Counted by the status, which is there before the list of them.
  const hasBlaster = current !== undefined && current.blasters.online > 0;

  return (
    <BrokerPage
      broker="infrared"
      isPending={status.isPending}
      error={status.error}
      title={t('brokers.infrared.name', 'Infrared')}
      description={t(
        'brokers.infrared.description',
        'Remotes the house has learned: each button becomes a button of the house, sent through an IR blaster.',
      )}
      brokerState={current?.state}
      facts={
        current === undefined ? undefined : (
          <HeroFact icon="radio">
            {t('brokers.infrared.blasterCount', {
              count: current.blasters.total,
              defaultValue_one: '{{count}} blaster',
              defaultValue_other: '{{count}} blasters',
            })}
          </HeroFact>
        )
      }
      actions={
        current === undefined || !canWrite ? undefined : (
          <>
            {hasBlaster ? null : (
              <span className="text-caption text-foreground-subtle">
                {t('brokers.infrared.addBlasterFirst', 'Add an IR blaster first')}
              </span>
            )}
            <Button
              disabled={!hasBlaster}
              onClick={() => {
                setAdding(true);
              }}
            >
              <AppIcon id="plus" size={15} />
              {t('brokers.infrared.addRemote', 'Add remote')}
            </Button>
          </>
        )
      }
      tabs={{
        value: tab,
        onChange: setTab,
        items: [
          { id: 'overview', label: t('brokers.infrared.overview', 'Overview') },
          {
            id: 'remotes',
            label: t('brokers.infrared.remotes', 'Remotes'),
            count: remotes.data?.length,
          },
          {
            id: 'blasters',
            label: t('brokers.infrared.blasters', 'Blasters'),
            count: blasters.data?.length,
          },
        ],
      }}
    >
      {current === undefined ? null : (
        <>
          <BrokerFailedNote
            status={current}
            message={(error) =>
              t('brokers.infrared.failed', 'The Infrared broker is not running: {{error}}', {
                error,
              })
            }
          />

          {tab === 'overview' ? (
            <TabPanel idPrefix="infrared" id="overview">
              <TabReads queries={[remotes, blasters]}>
                <InfraredOverview
                  status={current}
                  remotes={remotes.data}
                  blasters={blasters.data ?? []}
                  roomOf={roomOf}
                  onTab={setTab}
                />
              </TabReads>
            </TabPanel>
          ) : null}

          {tab === 'remotes' ? (
            <TabPanel idPrefix="infrared" id="remotes">
              <Loaded query={remotes}>
                {(list) => (
                  <InfraredRemotes remotes={list} blasters={blasters.data ?? []} roomOf={roomOf} />
                )}
              </Loaded>
            </TabPanel>
          ) : null}

          {tab === 'blasters' ? (
            <TabPanel idPrefix="infrared" id="blasters">
              <Loaded query={blasters}>
                {(list) => <InfraredBlasters blasters={list} roomOf={roomOf} />}
              </Loaded>
            </TabPanel>
          ) : null}

          {isAdding ? (
            <AddDeviceWizard
              vendor={null}
              broker={{ broker: 'infrared' }}
              canCreateTags={can('tag:write')}
              onClose={() => {
                setAdding(false);
              }}
            />
          ) : null}
        </>
      )}
    </BrokerPage>
  );
}
