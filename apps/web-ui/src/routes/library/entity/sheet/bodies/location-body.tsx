/**
 * Where a tracked thing is - a phone, a car, a tag - or where an event happened, as the canvas
 * draws it (`N-Entity-Geo-Variants`). Only a GPS source has a position: it gets the map, home
 * with its zone, the dot with its accuracy round it. A router or a Bluetooth source says only home
 * or away, and its network facts. An event is told by its distance from the house.
 */
import { useTranslation } from 'react-i18next';

import { AppIcon, cn } from '@nebulahome/ui';

import { paramsOf } from '@/library/entity-control';
import { durationText } from '@/library/history-stats';
import { LocationMap } from '@/routes/library/entity/sheet/illustrations/location-map';
import { BatteryRing, useSinceLine } from '@/routes/library/entity/sheet/parts/sheet-controls';
import type { SheetBodyProps } from '@/routes/library/entity/sheet/sheet-types';

/**
 * A row of facts under the status: what it is, and its value in mono.
 *
 * @param props - The fact.
 * @param props.label - What it is.
 * @param props.value - Its value.
 * @returns The row.
 */
function Fact(props: { label: string; value: string }) {
  return (
    <div className="flex h-10 items-center justify-between gap-3 border-t border-border select-text">
      <span className="text-ui-sm text-foreground-muted">{props.label}</span>
      <span className="font-mono text-mono-caption text-foreground">{props.value}</span>
    </div>
  );
}

/**
 * The body of a tracker or an event.
 *
 * @param props - See {@link SheetBodyProps}.
 * @returns The body.
 */
export function LocationBody(props: SheetBodyProps) {
  const { t } = useTranslation();
  const { entity, state, battery, now } = props;
  const since = useSinceLine(entity);
  const source = paramsOf(entity, 'location')?.source ?? 'gps';
  const location = state.location;

  if (location === undefined) {
    return null;
  }

  const zone = location.zone;
  const isHome = zone === 'home';
  const isEvent = source === 'event';
  const hasPosition = location.latitude !== undefined && location.longitude !== undefined;
  const updated = durationText(Math.max(0, now - (entity.lastUpdated?.getTime() ?? now)));
  const sourceWords: Readonly<Record<string, string>> = {
    gps: t('entity.sheet.location.gps', 'GPS'),
    router: t('entity.sheet.location.router', 'Router'),
    bluetooth: t('entity.sheet.location.bluetooth', 'Bluetooth'),
    bluetooth_le: t('entity.sheet.location.bluetoothLe', 'Bluetooth LE'),
    event: t('entity.sheet.location.feed', 'Feed'),
  };
  const word =
    zone === null
      ? '—'
      : isHome
        ? t('entity.sheet.location.home', 'Home')
        : zone === 'away'
          ? t('entity.sheet.location.away', 'Away')
          : zone;
  // Where the dot goes, from its position: a stable fraction, enough for a picture of a map.
  const offset: [number, number] = hasPosition
    ? [
        Math.sin((location.longitude ?? 0) * 997) * 0.9,
        -Math.abs(Math.cos((location.latitude ?? 0) * 991)) * 0.9,
      ]
    : [0.5, -0.5];

  if (isEvent) {
    return (
      <div className="flex grow flex-col gap-4.5 pt-1">
        <LocationMap isHome={false} offset={offset} accuracy={null} label={null} isEvent />
        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-1.5 select-text">
            <span className="text-[48px] leading-none font-medium tracking-[-0.04em] tabular">
              {location.distanceKm === undefined ? '—' : Math.round(location.distanceKm)}
            </span>
            <span className="text-[18px] text-foreground-muted">
              {t('entity.sheet.location.kmAway', 'km away')}
            </span>
          </span>
          <span className="text-ui-sm text-foreground-subtle">
            {t('entity.sheet.location.reported', 'Reported {{ago}} ago', { ago: updated })}
          </span>
        </div>
        <div className="flex flex-col">
          <Fact
            label={t('entity.sheet.location.source', 'Source')}
            value={location.locationName ?? sourceWords[source] ?? source}
          />
          {hasPosition ? (
            <Fact
              label={t('entity.sheet.location.position', 'Position')}
              value={`${(location.latitude ?? 0).toFixed(2)}, ${(location.longitude ?? 0).toFixed(2)}`}
            />
          ) : null}
        </div>
      </div>
    );
  }

  const isNetwork = source !== 'gps';

  return (
    <div className="flex grow flex-col justify-center gap-4.5 pt-1">
      {hasPosition && !isNetwork ? (
        <LocationMap
          isHome={isHome}
          offset={offset}
          accuracy={location.accuracyMeters ?? null}
          label={location.locationName ?? null}
          isEvent={false}
        />
      ) : null}
      <div className="flex items-center gap-4">
        {isNetwork ? (
          <span
            className={cn(
              'flex size-15 shrink-0 items-center justify-center rounded-full border',
              isHome
                ? 'border-success/45 bg-success/10 text-success'
                : 'border-border-strong bg-surface-raised text-foreground-muted',
            )}
          >
            <AppIcon id={source === 'router' ? 'router' : 'radio-tower'} size={24} />
          </span>
        ) : (
          <BatteryRing level={battery} tone="cyan" icon="map-pin" />
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <span
            key={word}
            className="entity-tick text-[24px] font-medium tracking-[-0.02em] select-text"
          >
            {word}
          </span>
          <span className="text-ui-sm text-foreground-subtle">
            {isNetwork && isHome
              ? t('entity.sheet.location.connectedSince', 'Connected {{since}}', {
                  since: since.charAt(0).toLowerCase() + since.slice(1),
                })
              : !isHome && location.locationName !== undefined
                ? t('entity.sheet.location.near', 'Near {{place}} · {{since}}', {
                    place: location.locationName,
                    since: since.charAt(0).toLowerCase() + since.slice(1),
                  })
                : since}
          </span>
        </div>
      </div>
      <div className="flex flex-col">
        {isNetwork ? (
          <>
            <Fact
              label={t('entity.sheet.location.source', 'Source')}
              value={sourceWords[source] ?? source}
            />
            {location.hostName === undefined ? null : (
              <Fact
                label={t('entity.sheet.location.hostName', 'Host name')}
                value={location.hostName}
              />
            )}
            {location.ipAddress === undefined ? null : (
              <Fact
                label={t('entity.sheet.location.ipAddress', 'IP address')}
                value={location.ipAddress}
              />
            )}
            {location.macAddress === undefined ? null : (
              <Fact
                label={t('entity.sheet.location.macAddress', 'MAC address')}
                value={location.macAddress}
              />
            )}
          </>
        ) : (
          <>
            {location.accuracyMeters === undefined ? null : (
              <Fact
                label={t('entity.sheet.location.accuracy', 'Accuracy')}
                value={t('entity.sheet.location.metres', '{{value}} m', {
                  value: Math.round(location.accuracyMeters),
                })}
              />
            )}
            <Fact
              label={t('entity.sheet.location.updated', 'Updated')}
              value={t('entity.sheet.location.ago', '{{ago}} ago', { ago: updated })}
            />
            <Fact
              label={t('entity.sheet.location.source', 'Source')}
              value={sourceWords[source] ?? source}
            />
          </>
        )}
      </div>
    </div>
  );
}
