/**
 * A Matter device just added that looks like one the house already reaches another way: the two
 * side by side, why they match, and (in the step's footer) the offer to link them.
 */
import { Trans, useTranslation } from 'react-i18next';

import type { LinkReason, LinkSuggestionView } from '@nebulahome/contracts';
import { AppIcon, cn, IconWell } from '@nebulahome/ui';

import { TransportMark, useVendorsById, wayName } from '@/routes/library/transport-marks';
import { FALLBACK_COLOR } from '@/routes/library/vendor-card';

/**
 * Says what matched, in a sentence a person reads.
 *
 * @returns What says it, for one thing that matched.
 */
function useReasonLine(): (reason: LinkReason) => string {
  const { t } = useTranslation();

  return (reason) =>
    reason.kind === 'mac'
      ? t('brokers.matter.twin.sameMac', 'Same MAC address · {{value}}', {
          value: reason.value.toUpperCase(),
        })
      : reason.kind === 'serial'
        ? t('brokers.matter.twin.sameSerial', 'Same serial number')
        : t('brokers.matter.twin.sameModel', 'Same model, {{value}}', { value: reason.value });
}

/**
 * The twin found: the device the house has, the one just added, and why they match.
 *
 * @param props - The suggestion.
 * @param props.suggestion - The offer to link the two.
 * @returns The body of the step.
 */
export function MatterTwin(props: { readonly suggestion: LinkSuggestionView }) {
  const { t } = useTranslation();
  const vendors = useVendorsById();
  const reasonLine = useReasonLine();
  const matter = t('library.matterTag', 'Matter');
  const { device, twin } = props.suggestion;
  const through = wayName(device, vendors, matter);

  return (
    <div className="flex flex-col gap-5">
      <span className="flex items-center gap-2.5 text-ui text-success">
        <AppIcon id="circle-check" size={18} />
        {t('brokers.matter.twin.onFabric', '{{product}} is on the fabric.', {
          product: twin.model ?? twin.name,
        })}
      </span>
      <p className="text-ui leading-relaxed text-foreground">
        <Trans
          i18nKey="brokers.matter.twin.looksLike"
          defaults="It looks like <0>{{name}}</0>, which the house already reaches through {{through}}. Link them, and it becomes one device with two ways in: if one is down, the other carries on."
          values={{ name: device.name, through }}
          components={[<b key="name" className="font-medium" />]}
        />
      </p>
      <div className="flex flex-col items-stretch sm:flex-row sm:items-center">
        <TwinCard name={device.name} chip={through} way={device} vendors={vendors} isNew={false} />
        <span
          aria-hidden="true"
          className="relative mx-auto h-8 w-0.5 shrink-0 sm:h-0.5 sm:w-16"
          /* eslint-disable-next-line react/forbid-dom-props -- from the vendor's own colour. */
          style={{
            backgroundImage: `linear-gradient(90deg, ${vendors.get(device.vendorId)?.color ?? FALLBACK_COLOR}, var(--color-violet))`,
          }}
        >
          <span className="link-glow absolute top-1/2 left-1/2 flex size-8.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary/60 bg-surface text-primary">
            <AppIcon id="link-2" size={16} />
          </span>
        </span>
        <TwinCard
          name={twin.model ?? twin.name}
          chip={t('brokers.matter.twin.justAdded', '{{way}} · just added', {
            way: wayName(twin, vendors, matter),
          })}
          way={twin}
          vendors={vendors}
          isNew
        />
      </div>
      <ul className="flex flex-col gap-2 rounded-inner border border-border bg-rail px-4 py-3.5">
        {props.suggestion.reasons.map((reason) => (
          <li
            key={reason.kind}
            className="flex items-center gap-2.5 text-ui-sm text-foreground-muted"
          >
            <AppIcon id="check" size={14} className="text-success" />
            {reasonLine(reason)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One device of the two. */
type TwinCardProps = {
  readonly name: string;
  readonly chip: string;
  readonly way: { readonly vendorId: string; readonly transport: string };
  readonly vendors: ReturnType<typeof useVendorsById>;
  readonly isNew: boolean;
};

/**
 * One of the two devices that look like one.
 *
 * @param props - See {@link TwinCardProps}.
 * @returns The card.
 */
function TwinCard(props: TwinCardProps) {
  const { name, chip, way, vendors, isNew } = props;

  return (
    <div
      className={cn(
        'flex min-w-0 grow basis-0 items-center gap-3 rounded-card border p-3.5',
        isNew ? 'border-violet/45 bg-violet/7' : 'border-border bg-rail',
      )}
    >
      <IconWell size={40}>
        <AppIcon id="plug" size={20} />
      </IconWell>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-ui font-medium text-foreground">{name}</span>
        <span className="inline-flex h-6 w-fit items-center gap-1.5 rounded-pill border border-border-strong bg-surface-raised pr-2.25 pl-1 text-label tracking-normal whitespace-nowrap text-foreground-muted">
          <TransportMark way={way} vendors={vendors} />
          {chip}
        </span>
      </span>
    </div>
  );
}
