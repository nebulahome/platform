/**
 * `@nebulahome/integration-sdk/testing`: an integration under test, loaded and driven the way
 * `hub` loads and drives it.
 *
 * - {@link loadIntegration} reads the sources - or the build - with the hub's own loader and
 *   hands the code a fake SDK; its `connect` runs a connection's pairing flow;
 * - {@link driverHarness} claims, describes, maps what a device sends and builds commands;
 * - {@link identify} says what discovery makes of a device heard, by one connection's rules;
 * - {@link identifyMatter} says what it makes of one of the house's Matter devices;
 * - {@link identifyMqtt} says what it makes of a device the house's MQTT broker hears;
 * - {@link identifyModbus} says what it makes of a Modbus server the network search found;
 * - {@link identifySerial} says whether the Serial broker suggests a port for the vendor;
 * - {@link identifyBluetooth} says what it makes of an advertisement the house heard;
 * - {@link createFakeSdk} is the SDK a test hands a module, recording what it logged and sent.
 */

export {
  createFakeSdk,
  type FakeSdk,
  type FakeBluetoothScanner,
  type FakeSdkOptions,
  type FakeSerialPort,
  type FakeUdpSocket,
  type FakeWebSocket,
  type LogLevel,
  type LogRecord,
  type SentDatagram,
} from './fake-sdk.js';
export {
  driverHarness,
  type DriverHarness,
  type DriverHarnessOptions,
  type HarnessDevice,
} from './harness.js';
export {
  identify,
  identifyBluetooth,
  identifyMatter,
  identifyModbus,
  identifyMqtt,
  identifySerial,
  type BluetoothIdentification,
  type Identification,
  type MatterIdentification,
  type ModbusIdentification,
  type MqttIdentification,
  type SerialIdentification,
} from './identify.js';
export { loadIntegration, type LoadedIntegration, type LoadIntegrationOptions } from './load.js';
export type { ConnectOptions } from './connect.js';
export { IntegrationError } from '../project.js';

export type {
  Association,
  BundleFailure,
  ConnectionDevice,
  ConnectionModuleStep,
  LoadedAccount,
  LoadedBundle,
  LoadedConnection,
  LoadedListenSource,
  LoadedVendor,
  SightingIdentity,
} from '@nebulahome/package-runtime';
