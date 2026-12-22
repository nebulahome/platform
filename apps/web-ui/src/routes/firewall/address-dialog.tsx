/**
 * An address's dialog (HANDOFF_FIREWALL.md §10.3, board FW-Address), opened by `?address=` on the firewall's
 * pages: what the firewall does with it and the action that makes sense, its facts, its last two hours, its
 * latest requests, the other addresses of its network, and Copy address.
 */
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';

import type { FirewallAddressDetail } from '@nebulahome/contracts';
import { AppIcon, Button, Modal, toast } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { Loaded } from '@/components/loaded';
import { FIREWALL_QUERY_KEYS, fetchFirewallAddress } from '@/firewall/api';
import { shortAddress } from '@/firewall/firewall-text';
import { toMessage } from '@/lib/error-message';
import { shortCount } from '@/lib/format-count';
import { clockText, relativeTime } from '@/lib/format-time';
import { regionName } from '@/lib/region-names';

import { AddressBars, AddressStatusCard, RequestItemLine } from './address-parts';
import { BlockDialog } from './block-dialog';

/** The search parameter that opens an address's dialog. */
const ADDRESS_PARAM = 'address';

/**
 * Opens and closes an address's dialog through the page's address.
 *
 * @returns The address open, and how to open and close one.
 */
export function useAddressParam(): {
  readonly address: string | null;
  readonly open: (address: string) => void;
  readonly close: () => void;
} {
  const [params, setParams] = useSearchParams();
  return {
    address: params.get(ADDRESS_PARAM),
    /**
     * Opens an address's dialog.
     *
     * @param address - The address.
     */
    open: (address) => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.set(ADDRESS_PARAM, address);
        return next;
      });
    },
    /**
     * Closes the dialog.
     */
    close: () => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete(ADDRESS_PARAM);
        return next;
      });
    },
  };
}

/**
 * The address's line under its title: its network, country and AS number.
 *
 * @param detail - What the firewall knows of it.
 * @returns The line.
 */
export function addressFacts(
  detail: Pick<FirewallAddressDetail, 'org' | 'country' | 'asn'>,
): string {
  return [
    detail.org,
    detail.country === null ? null : regionName(detail.country),
    detail.asn === null ? null : `AS${String(detail.asn)}`,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
}

/**
 * Copies an address, saying so.
 *
 * @param address - The address.
 * @param t - The translator.
 */
export function copyAddress(address: string, t: ReturnType<typeof useTranslation>['t']): void {
  navigator.clipboard.writeText(address).then(
    () => {
      toast.success({ title: t('firewall.toast.copied', 'Address copied') });
    },
    (error: unknown) => {
      toast.error({
        title: t('firewall.toast.copyFailed', 'Could not copy it'),
        message: toMessage(error),
      });
    },
  );
}

/**
 * One fact of the address.
 *
 * @param props - Its label, value and line.
 * @param props.label - What it is.
 * @param props.value - Its value.
 * @param props.sub - A line under it.
 * @returns The tile.
 */
function Fact(props: { readonly label: string; readonly value: ReactNode; readonly sub?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-card border border-border px-3.5 py-3">
      <span className="text-caption text-foreground-subtle">{props.label}</span>
      <span className="font-mono text-ui break-words text-foreground">{props.value}</span>
      {props.sub === undefined ? null : (
        <span className="text-caption text-foreground-subtle">{props.sub}</span>
      )}
    </div>
  );
}

/**
 * The dialog of the address in the page's address, when there is one.
 *
 * @returns The dialog, or nothing.
 */
export function AddressDialogHost() {
  const { address, close } = useAddressParam();
  return address === null ? null : <AddressDialog address={address} onClose={close} />;
}

/**
 * An address's dialog.
 *
 * @param props - The address and how to close.
 * @param props.address - The address.
 * @param props.onClose - Closes the dialog.
 * @returns The dialog.
 */
function AddressDialog(props: { readonly address: string; readonly onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const can = useSession((state) => state.can);
  const [isBlocking, setBlocking] = useState(false);
  const query = useQuery<FirewallAddressDetail>({
    queryKey: [...FIREWALL_QUERY_KEYS.address, props.address],
    /**
     * Reads it.
     *
     * @param context - What TanStack Query provides.
     * @param context.signal - Cancels the request.
     * @returns What it read.
     */
    queryFn: async ({ signal }) => fetchFirewallAddress(props.address, signal),
    refetchInterval: 15_000,
  });
  const known = query.data;

  if (known !== undefined && isBlocking) {
    return (
      <BlockDialog
        detail={known}
        onClose={() => {
          setBlocking(false);
        }}
      />
    );
  }

  const isStopped = known?.status.state === 'rule' || known?.status.state === 'auto';
  return (
    <Modal
      isOpen
      onClose={props.onClose}
      size="large"
      layout="card"
      lead={
        <span
          className={
            isStopped
              ? 'inline-flex size-11 items-center justify-center rounded-tile bg-tag-orange/12 text-tag-orange'
              : 'inline-flex size-11 items-center justify-center rounded-tile bg-primary/12 text-primary'
          }
        >
          <AppIcon
            id={known === undefined ? 'shield' : isStopped ? 'shield-x' : 'shield-check'}
            className="size-5"
          />
        </span>
      }
      title={shortAddress(props.address)}
      description={known === undefined ? '' : addressFacts(known)}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button
            variant="bare"
            onClick={() => {
              copyAddress(props.address, t);
            }}
          >
            <AppIcon id="copy" className="size-4" />
            {t('firewall.address.copy', 'Copy address')}
          </Button>
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.close', 'Close')}
          </Button>
        </div>
      }
    >
      <Loaded query={query}>
        {(detail) => (
          <div className="flex flex-col gap-5">
            <AddressStatusCard
              detail={detail}
              canWrite={can('firewall:write')}
              onBlock={() => {
                setBlocking(true);
              }}
            />

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <Fact
                label={t('firewall.address.firstSeen', 'First seen')}
                value={detail.firstAt === null ? '–' : clockText(detail.firstAt)}
                {...(detail.firstAt === null ? {} : { sub: relativeTime(detail.firstAt) })}
              />
              <Fact
                label={t('firewall.address.lastSeen', 'Last seen')}
                value={detail.lastAt === null ? '–' : relativeTime(detail.lastAt)}
              />
              <Fact
                label={t('firewall.address.requests', 'Requests')}
                value={shortCount(detail.requests)}
                sub={t('firewall.address.stoppedCount', '{{n}} stopped', {
                  n: shortCount(detail.stopped),
                })}
              />
              <Fact
                label={t('firewall.address.ports', 'Ports')}
                value={detail.ports.length === 0 ? '–' : detail.ports.join(' · ')}
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-ui-sm text-foreground-muted">
                {t('firewall.address.bars', 'Every 5 minutes, the last 2 hours')}
              </span>
              <AddressBars bars={detail.bars} />
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-ui-sm text-foreground-muted">
                {t('firewall.address.latest', 'Latest requests')}
              </span>
              <div className="overflow-hidden rounded-card border border-border">
                {detail.latest.length === 0 ? (
                  <p className="m-0 px-4 py-3 text-ui-sm text-foreground-subtle">
                    {t('firewall.address.noRequests', 'No request to the API in the last 7 days.')}
                  </p>
                ) : (
                  <div className="divide-y divide-border">
                    {detail.latest.map((item) => (
                      <RequestItemLine
                        key={`${item.kind}-${String(item.time.getTime())}`}
                        item={item}
                      />
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  className="flex w-full items-center gap-2.5 border-t border-border px-4 py-3 text-left text-ui-sm text-primary hover:bg-surface-raised"
                  onClick={() => {
                    void navigate(`/firewall/addresses/${encodeURIComponent(detail.remote)}`);
                  }}
                >
                  <AppIcon id="list" className="size-4" />
                  <span className="flex-1">
                    {t('firewall.address.allRequests', 'All {{n}} requests', {
                      n: shortCount(detail.requests + detail.stopped),
                    })}
                  </span>
                  <AppIcon id="chevron-right" className="size-4" />
                </button>
              </div>
            </div>

            {detail.network === null || detail.network.others === 0 ? null : (
              <button
                type="button"
                className="flex items-center gap-2.5 rounded-card border border-border px-4 py-3 text-left text-ui-sm text-foreground-muted hover:bg-surface-raised"
                onClick={() => {
                  if (detail.network !== null) {
                    void navigate(`/firewall/addresses?asn=${String(detail.network.asn)}`);
                  }
                }}
              >
                <AppIcon id="network" className="size-4" />
                <span className="flex-1">
                  {t(
                    'firewall.address.moreOfNetwork',
                    '{{n}} more addresses of {{org}} tried today',
                    {
                      n: detail.network.others,
                      org: detail.network.org,
                    },
                  )}
                </span>
                <AppIcon id="chevron-right" className="size-4" />
              </button>
            )}
          </div>
        )}
      </Loaded>
    </Modal>
  );
}
