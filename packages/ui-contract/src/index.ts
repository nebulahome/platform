/**
 * `@nebulahome/ui-contract`: what both SDKs' interfaces share - the package SDK's and the
 * integration SDK's - bundled into each, never published on its own.
 *
 * - `.`: the house's vocabulary (entities, capabilities, history, JSON), what a card is given,
 *   and the plumbing that reads what the interface lends;
 * - `./hooks`: the shared hooks and links, forwarders to the interface;
 * - `./components`: the shared components, forwarders to the interface;
 * - `./vite`: the browser build core, for Node.
 *
 * Each SDK re-exports what its authors use; the interface implements `UiHooksHost` and
 * `ComponentsHost` and lends them under {@link UI_HOOKS_MODULE} and {@link UI_COMPONENTS_MODULE}.
 */
export type {
  CalendarColor,
  CalendarEventSummary,
  CapabilityCommand,
  CapabilityCommands,
  CapabilityName,
  CapabilityParams,
  CapabilityState,
  CapabilityStates,
  CommandableCapability,
  CustomValue,
  DeclaredCapabilities,
  EntityStateClass,
  ImageContentType,
  LawnMowerActivity,
  PlaybackState,
  ReportedCapabilityState,
  ReportedStates,
  SelectOption,
  ThermostatAction,
  ThermostatMode,
  VacuumActivity,
  VacuumRoom,
} from './capabilities.js';
export type { CardProps, CardSize, DeviceFieldFilter, EntityFieldFilter } from './card.js';
export { englishOf, ENGLISH, interpolate } from './english.js';
export {
  ENTITY_DOMAINS,
  isEntityId,
  parseEntityId,
  type EntityDomain,
  type EntityId,
  type ParsedEntityId,
} from './entities.js';
export type {
  ChangeCause,
  HistorySeries,
  StateHistoryPoint,
  TelemetryPoint,
  TelemetryResolution,
} from './history.js';
export {
  hostContractVersion,
  hostMember,
  lentMember,
  UI_COMPONENTS_MODULE,
  UI_CONTRACT_BASE,
  UI_CONTRACT_VERSION,
  UI_HOOKS_MODULE,
  type NebulaGlobal,
} from './host.js';
export type { JsonObject, JsonPrimitive, JsonValue } from './json.js';
export { SCOPE_ATTRIBUTE, scopeOf, type ExtensionSource } from './scope.js';
