/**
 * What the containers pages share: the mark a container or a project is drawn with, the badges a
 * container carries, and the card that says Docker cannot be seen.
 */
import { Trans, useTranslation } from 'react-i18next';

import type { ContainerSummary, DockerStatus } from '@nebulahome/contracts';
import { Badge, Logo, Panel, type UiIconId } from '@nebulahome/ui';

import { BrandMark } from '@/components/brand-mark';
import { containerStanding } from '@/containers/container-health';
import type { ContainerOwner } from '@/containers/use-container-owners';
import { VendorLogo } from '@/routes/library/vendor-logo';
import { PackageLogo } from '@/routes/packages/package-tile';

/**
 * The tints a tile is drawn in, chosen by the name so a container keeps its colour: eight of the
 * tag colours, in the order the hash picks them.
 */
const TILE_COLORS = [
  'var(--color-tag-indigo)',
  'var(--color-tag-blue)',
  'var(--color-tag-teal)',
  'var(--color-tag-amber)',
  'var(--color-tag-red)',
  'var(--color-tag-violet)',
  'var(--color-tag-green)',
  'var(--color-tag-orange)',
] as const;

/**
 * The tint a name is drawn in: the same every time, different between most names.
 *
 * @param name - The name.
 * @returns A colour.
 */
export function tintOf(name: string): string {
  let hash = 0;

  for (const character of name) {
    hash = Math.trunc(hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
  }

  return TILE_COLORS[hash % TILE_COLORS.length] ?? TILE_COLORS[0];
}

/** What the mark needs. */
type ContainerMarkProps = {
  /** What decides its colour, for one with no logo to carry. */
  readonly name: string;

  /** The glyph of one with no logo to carry. */
  readonly icon: UiIconId;

  /** The side of the square, in pixels. */
  readonly size: number;

  /** The integration or the package that runs it, whose logo it carries. */
  readonly owner?: ContainerOwner | null;

  /** Whether it is the platform's own container: it carries the platform's mark. */
  readonly isSelf?: boolean;
};

/**
 * The square a container or a project is recognised by: the logo of what runs it, or a glyph on a
 * tint which follows its name.
 *
 * @param props - See {@link ContainerMarkProps}.
 * @returns The square.
 */
export function ContainerMark(props: ContainerMarkProps) {
  const { name, icon, size, owner = null, isSelf = false } = props;

  if (isSelf) {
    return (
      <BrandMark name={name} size={size}>
        <Logo size={Math.round(size * 0.6)} />
      </BrandMark>
    );
  }

  if (owner !== null) {
    return owner.kind === 'vendor' ? (
      <VendorLogo vendor={owner.vendor} size={size} />
    ) : (
      <PackageLogo found={owner.found} size={size} />
    );
  }

  return <BrandMark name={name} size={size} icon={icon} color={tintOf(name)} />;
}

/**
 * The colour of a container's mark, for what is washed in it.
 *
 * @param container - The container.
 * @param owner - What runs it, when something does.
 * @returns The colour; null for the accent.
 */
export function containerTintOf(
  container: Pick<ContainerSummary, 'name' | 'isSelf'>,
  owner: ContainerOwner | null,
): string | null {
  if (container.isSelf) {
    return null;
  }

  return owner === null
    ? tintOf(container.name)
    : ((owner.kind === 'vendor' ? owner.vendor.color : owner.found.color) ?? null);
}

/**
 * What Docker being out of reach means, and what to do about it.
 *
 * @param props - The status.
 * @param props.docker - Why Docker cannot be seen.
 * @returns The card.
 */
export function DockerUnavailable(props: { readonly docker: DockerStatus }) {
  const { t } = useTranslation();

  return (
    <Panel title={t('containers.containerParts.dockerCannotBeSeen', 'Docker cannot be seen')}>
      <div className="flex flex-col gap-3 px-4 py-3.5 text-ui text-foreground-muted">
        <p>
          {props.docker.reason ??
            t(
              'containers.containerParts.supervisorHasNotReached',
              'The supervisor has not reached Docker yet.',
            )}
        </p>
        <p>
          <Trans
            i18nKey="containers.containerParts.giveTheSocket"
            defaults="The platform reaches Docker through its socket. Give the container <0>-v /var/run/docker.sock:/var/run/docker.sock</0> - the compose file does - and it is asked again within half a minute. The socket is the machine's root: only the supervisor holds it."
            components={[<code key="socket" className="font-mono text-caption" translate="no" />]}
          />
        </p>
      </div>
    </Panel>
  );
}

/**
 * How a container stands, as a badge.
 *
 * @param props - The container.
 * @param props.container - It.
 * @returns The badge.
 */
export function StandingBadge(props: { readonly container: ContainerSummary }) {
  const { tone, label } = containerStanding(props.container);

  return (
    <Badge tone={tone} size="small">
      {label}
    </Badge>
  );
}

/**
 * The line of badges a container carries.
 *
 * @param props - The container, and whether to leave its state out - a card says it with a dot.
 * @param props.container - It.
 * @param props.isStateShown - Whether the state is a badge too.
 * @returns The badges.
 */
export function ContainerBadges(props: {
  readonly container: ContainerSummary;
  readonly isStateShown?: boolean;
}) {
  const { t } = useTranslation();

  const { container, isStateShown = true } = props;

  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {isStateShown ? <StandingBadge container={container} /> : null}
      {container.isSelf ? (
        <Badge tone="accent" size="small">
          {t('containers.containerParts.core', 'Core')}
        </Badge>
      ) : container.isSystem ? (
        <Badge tone="accent" size="small">
          {t('containers.containerParts.system', 'System')}
        </Badge>
      ) : null}
      {container.managedBy !== null && !container.managedBy.isReleased ? (
        <Badge tone="neutral" size="small">
          {container.managedBy.ownerKind === 'package'
            ? t('containers.containerParts.package', 'Package')
            : t('containers.containerParts.integration', 'Integration')}
        </Badge>
      ) : null}
      {container.update.isAvailable && !container.update.isInstalling ? (
        <Badge tone="accent" size="small">
          {t('containers.containerParts.update', 'Update')}
        </Badge>
      ) : null}
    </span>
  );
}
