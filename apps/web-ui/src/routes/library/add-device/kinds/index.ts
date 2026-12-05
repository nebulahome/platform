/**
 * The kinds of connection the Add device wizard knows, each with its steps (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.9). Adding a kind is adding its file and its line here.
 */
import type { ComponentType } from 'react';

import type { ConnectionKind } from '@nebulahome/contracts';

import { BrokerKind } from '@/routes/library/add-device/kinds/broker';
import { CloudKind } from '@/routes/library/add-device/kinds/cloud';
import { DeviceKind } from '@/routes/library/add-device/kinds/device';
import { GatewayKind } from '@/routes/library/add-device/kinds/gateway';
import type { KindProps } from '@/routes/library/add-device/kinds/kind';
import { ServiceKind } from '@/routes/library/add-device/kinds/service';

/** Each kind's steps. */
export const KINDS: Readonly<Record<ConnectionKind, ComponentType<KindProps>>> = {
  device: DeviceKind,
  gateway: GatewayKind,
  service: ServiceKind,
  cloud: CloudKind,
  broker: BrokerKind,
};
