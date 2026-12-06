# @nebulahome/integration-sdk

Write a NebulaHome integration: check it, build it, test it and release it for the platform.

An integration teaches the platform a brand of devices. It is a **vendor directory** - the same
files the hub loads - in a repository of its own, `integration-<vendor>`, started from
[`integration-template`](https://github.com/nebulahome/integration-template), which already
depends on this package; anywhere else:

```sh
npm install --save-dev @nebulahome/integration-sdk
```

```
integration-acme/
├── package.json             the release's version
├── keys.lock.json           every entity key a release shipped (written by build)
├── src/                     the vendor directory, as the hub loads it
│   ├── manifest.json        who the vendor is
│   ├── logo.svg
│   ├── settings.json        what every device shares             (optional)
│   ├── account.json         a cloud account or an API key        (optional)
│   ├── connections/lan/     one folder per way devices are reached
│   │   ├── connection.json  what adding asks, how devices are found and recognised
│   │   └── transport.ts     a module it names, in TypeScript     (optional)
│   ├── drivers/duo/         one folder per driver
│   │   ├── driver.json      the models it drives, the transport it speaks
│   │   ├── options.json     what the owner may set on a device   (optional)
│   │   ├── profile.json     what the device means                (or index.ts, code)
│   │   └── keys.ts          its entity keys                      (written by build)
│   ├── cards/duo/card.json  a dashboard card, and its card.tsx   (optional)
│   └── locales/it.json      the cards' translations              (optional)
└── tests/
```

Every JSON file names its schema, so the editor checks it as it is typed:

```json
{ "$schema": "../node_modules/@nebulahome/integration-sdk/schemas/manifest.schema.json" }
```

The schemas are `manifest`, `settings`, `account`, `connection`, `driver`, `options`, `profile`,
`card` and `modbus-template`. `FILES.md`, beside this file, says what each file holds in full -
connections of every kind, recognition and pairing, fields, the profile's grammar and its limits,
entity keys and `keys.lock.json`, cards, firmware updates, serial and Bluetooth devices, IR
blasters and Bluetooth proxies, cameras and pictures.

## The command

```sh
nebulahome-integration validate   # src/ holds together, the way the hub reads a bundle
nebulahome-integration build      # validate, build src/ into dist/<vendor>/, load it back
nebulahome-integration pack       # dist/<vendor>/ into <vendor>-<version>.tgz
```

`validate` runs the hub's own loader over `src/` - every file's schema and the rules across files
(a driver no connection reaches, `twinsPrefer`, a service connection of one driver, `ask` fields,
standard field ids) - then checks what a release has to keep: entity keys against
`keys.lock.json` (a key the lock has and the driver dropped is refused, unless an entity is
`renamedFrom` it), each driver's `keys.ts`, a gateway's pairing keys, the account a connection
leans on, each card's `card.tsx` and device options.

`build` writes each declarative driver's `keys.ts` and `keys.lock.json`, copies every file the
hub reads - the JSON without its `$schema`, the manifest with `version` (from `package.json`) and
`sdk` (this SDK's range) written in, each card's `card.json` - and builds every module the bundle
names, where it names it, in one go: `./transport.js` from `src/connections/lan/transport.ts`,
what they import bundled in, zod refused (a module uses `sdk.z`). Then it builds the cards for
the browser into `dist/<vendor>/ui/`, with the translations of `locales/`. `pack` writes the
archive a GitHub release carries.

## Code

A module default-exports a function of the SDK the hub hands over; the helpers only type it:

```ts
import { defineConnectionModule } from '@nebulahome/integration-sdk';

export default defineConnectionModule((sdk) =>
  sdk.defineConnection({
    identify: async (values, { signal }) => {
      const info = await askInfo(values.host, signal); // null when nothing answers

      return info === null
        ? {
            kind: 'failed',
            message: 'Nothing answered at this address.',
            field: 'host',
            canAddAnyway: true,
          }
        : { kind: 'connected', devices: [{ externalId: info.id, modelCode: info.model }] };
    },
    answer: async (pending, answers, context) => {
      /* … the device asked for more */
    },
  }),
);
```

`defineTransportModule`, `defineStreamModule`, `defineDiscoveryModule` (a connection's `find`
listener), `defineAdoptionModule`, `defineAccountModule` and `defineDriverModule` type the other
modules the same way.

## Cards

A card is `card.json` and its component, `card.tsx`, written with two entry points the interface
lends at run time - React included:

```tsx
import { useDevice, type CardProps } from '@nebulahome/integration-sdk/ui';
import { Panel } from '@nebulahome/integration-sdk/components';

export default function DuoCard({ options }: CardProps<{ device: string }>) {
  const duo = useDevice(options.device); // the device the card's `device` option picked

  return duo === undefined ? null : <Panel title={duo.name}>…</Panel>;
}
```

The build runs Vite and Tailwind itself: a card's stylesheet `@reference`s
`@nebulahome/integration-sdk/styles.css` for the interface's tokens (FILES.md, cards). The
repository needs `react` and `@types/react` only to type-check its cards.

## Tests

```ts
import { driverHarness, loadIntegration } from '@nebulahome/integration-sdk/testing';

const integration = await loadIntegration(); // src/, as the hub loads it
const light = driverHarness(integration.driver('panels'));

light.add({ deviceKey: '192.168.1.40', payload: infoJson });
light.receive(stateJson); // → state reports
light.command('light.device', 'on_off', { command: 'turn_on' }); // → the HTTP request
```

A declarative driver claims nothing itself, so `add` claims its device the way the hub does,
through the connection that reaches it: `payload` is the probe's answer (or the device an identify
module answered with), read by the connection's `identity`, and the model code must name the
driver. A driver reached by several connections is told which by `{ connection }`; a gateway's
children by `{ connection, isChild: true }`; a driver changed in the test, not the one
`loadIntegration` loaded, by `{ vendor: integration.vendor }`.

`integration.connect(values, { connection, answer, answers })` runs a connection's pairing flow
the way the wizard's Recognition step does - its identify rules, the probe answered by `answer`, a
question answered with the next of `answers`; or its identify module - and returns every step:

```ts
await integration.connect({ host: '192.0.2.7' }, { answer: infoJson });
// → [{ kind: 'connected', devices: [{ externalId: 'ac-1', modelCode: 'AP-D2', name: 'Studio' }] }]
```

`identify` says what discovery makes of a device heard by a connection's rules, `identifyMatter`
what the vendor's `matter` connection makes of one of the house's Matter devices, `identifyMqtt`
what its `mqtt` rules make of a device the house's MQTT broker hears, `identifyModbus`,
`identifySerial` and `identifyBluetooth` the same of a Modbus server, a serial port and a Bluetooth
advertisement - each takes the connection's id when the vendor has several - and `createFakeSdk`
is the SDK handed to the code, recording what it logged and sent: its UDP sockets, WebSockets and
serial ports connect to nothing, and a test opens, delivers to and drops them; a proxy's Bluetooth
scanner keeps what it reported.

## Releasing

Raise `version` in `package.json` and push the tag `v<version>`: the template's workflow
validates, tests, builds, packs and publishes a GitHub release with `<vendor>-<version>.tgz`, which
the Community Hub imports from the repository `integration-<vendor>`. To try a build on a running
platform before it is released, copy the archive into the platform's local folder
(`infra/local-integrations`) and install it from **Integrations → Install integration**.

The SDK's version is the version of the integration contract the platform implements; a bundle
built with it declares `^<major>.<minor>.0`: `^2.0.0` for this one.

## Releasing the SDK

For the platform's maintainers. The hub reads the contract's version from this `package.json`, so
the version is raised by hand:

- **patch** - a fix, or a change to the command, the tests' helpers or the documentation that
  leaves what a bundle can use as it is. Bundles keep declaring `^<major>.<minor>.0`, so it is
  released whenever it is ready.
- **minor** - the contract grows. Raise it in the first commit that grows it, so a bundle using
  the new part is never loaded by a platform without it; release it with the platform that
  implements it.
- **major** - the contract breaks: bundles built before are refused until they are built again.

Every change of the release goes into `CHANGELOG.md`. Then, from the commit released:

```sh
git tag integration-sdk@<version> && git push origin integration-sdk@<version>
```

`.github/workflows/release-integration-sdk.yml` checks the tag says the package's version, runs the
SDK's gates and keeps the archive npm will receive as the run's artifact; it makes no GitHub
release, npm is where the SDK is published. The maintainer downloads that artifact from the run
and publishes it, signed in to npm:

```sh
npm publish nebulahome-integration-sdk-<version>.tgz
```
