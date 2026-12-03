/**
 * A `gateway` connection: one address, the gateway, then every device behind it (ROOT
 * PLAN_INTEGRATIONS_V2.md §5.3, D7, D25).
 *
 * The gateway itself is recognised as a device is - its rules or its module - and adopted as its
 * connection says. Its children are not paired here: once the gateway is in the house, its
 * `children.find` listeners report them, and discovery adds each by itself (a plan of their own,
 * `origin: gateway`; `discoveryVendorsOf`).
 */
export { deviceRunner as gatewayRunner } from './device.js';
