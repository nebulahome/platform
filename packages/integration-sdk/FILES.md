# The vendor directory, file by file

What every file of an integration's `src/` says, in full: the grammar the hub's loader holds a
vendor to, with the reasons behind its limits. This is the 2.0 layout; a 1.x bundle
(`discovery.json`, `setup.json`, transports in the manifest, a profile's `discovery`) does not
load. `README.md` is the short version and the commands; `schemas/*.schema.json` are the same
rules for an editor. Examples
come from the vendors written with the platform - Shelly, Bambu Lab, Sonoff, Zigbee2MQTT, ECOVACS,
SolaX Power - each in its repository `integration-<vendor>`, and from Acme, the reference
integration of the template.

Loaded means present and offering to connect to devices; nothing is connected until somebody
adds one. A vendor's devices are reached through its **connections** - the local network, a
cloud account, one of the platform's brokers - and each connection says what adding a device
through it asks, how its devices are found and recognised, and which transports carry them. Its
**drivers** say what a device of a model is: its entities, and how its state and commands map. A
driver belongs to every connection that lists its transport.

```
integration-acme/
├── keys.lock.json            every entity key a release shipped        ← written by build
└── src/                      the vendor acme
    ├── manifest.json         who the vendor is                         ← always
    ├── logo.svg              the mark the interface shows              ← always
    ├── settings.json         what every device of the vendor shares    ← optional
    ├── account.json          a cloud account or an API key             ← optional
    ├── connections/
    │   └── lan/
    │       ├── connection.json   how devices are reached and added     ← one per connection
    │       └── *.ts              modules it names (transport, identify…)
    ├── drivers/
    │   └── duo/
    │       ├── driver.json   transport, models, which file holds it    ← always
    │       ├── options.json  what the owner may set on one device      ← optional
    │       ├── profile.json  the declarative mapping                   ← or index.ts, code
    │       └── keys.ts       its entity keys: written by build, or by hand for code
    ├── cards/
    │   └── duo/
    │       ├── card.json     a dashboard card                          ← one per card
    │       ├── card.tsx      its component
    │       └── *.css         its stylesheets                           ← optional
    └── locales/
        └── <lang>.json       the cards' translations                   ← optional
```

The repository's `README.md` says what the devices are and what is unverified; it stays out of
`src/`, which the build packs whole.

The directory names are the ids: `acme` must say `"id": "acme"` in its manifest, and a
connection, a driver or a card says the id of its folder (a connection or a card
`^[a-z][a-z0-9-]{0,31}$`, a driver `^[a-z0-9][a-z0-9-]{1,63}$`), or the loader
refuses it and says which two names disagree. The vendor and the driver make the driver's
**kind**, `acme/duo`, which is what a device row references. A connection, a driver or a card that
does not hold is left out and named; the rest of the vendor loads without it. `validate` refuses
them all.

Every JSON file may carry a relative `$schema` - `../../../node_modules/@nebulahome/integration-sdk/schemas/connection.schema.json` -
for an editor; the build drops it.

## `manifest.json` - who the vendor is

```json
{
  "$schema": "../node_modules/@nebulahome/integration-sdk/schemas/manifest.schema.json",
  "id": "shelly",
  "name": "Shelly",
  "description": "Shelly devices of every generation on your own network: Gen2, Gen3 and Gen4 spoken to over their RPC interface, Gen1 over its HTTP API and the CoIoT packets it sends on every change.",
  "url": "https://shelly.com",
  "color": "#3B9DFF",
  "logo": { "path": "./logo.svg", "padding": 4 },
  "internetRequired": false,
  "twins": ["mac"],
  "twinsPrefer": ["lan", "matter", "bluetooth"]
}
```

The manifest says who the vendor is and nothing about how its devices are reached: the
transports, the stream sources, the account and the settings it once named are now implied by the
folders - `connections/*/connection.json` declares the vendor's own transports and streams, and
`settings.json` and `account.json` are found by their names. `version` and `sdk` are the build's
to write, from `package.json` and the SDK's version: a manifest that says them is refused.

`logo` is a path relative to the bundle, either bare - `"logo": "./logo.svg"` - or, as above,
with `padding` (0 to 16, default 0): extra room, in pixels, the interface leaves around the logo
inside its tile. Every logo already gets a small margin; this is on top of it, for a mark drawn
to the very edge of its file. It cannot ask for less than the margin, only for more.

The logo rides inside the catalogue the hub serves, as a data URL, so it must be an `.svg` or a
`.png` and at most 64 KiB; anything else fails the vendor at startup. Draw a monogram in the
vendor's colour - nobody's trademark -; the interface draws the same monogram itself for a vendor
that ships no logo at all.

`twins` says what makes two of the vendor's devices **one device reached two ways**: `["mac"]`,
or `["mac", "serial"]` for both to agree. A Shelly added over its RPC and again through the Matter
broker is the same plug; with `twins`, the house compares what each said - the MAC and the serial
its `identity` reads, and its Matter identity's - and offers the owner to link them, when the
Matter node is added and as a suggestion on the vendor's page. Linked, it is one device with two
ways in: its readings come the way the owner prefers, and the other way carries them while that
one is silent. A vendor without `twins` is never offered a link. Each entity's `link` (below) says
which of its readings is which in Matter, or, between two ways of the vendor's own - its cloud and
its Bluetooth, say - which of them read the same thing.

`twinsPrefer` says which way into a linked device is read first, by **connection id**, best
first: `["matter", "bluetooth", "cloud"]` reads a SwitchBot through its Matter connection while
Matter answers, then through Bluetooth, and through the cloud last. When twins are linked, the way
whose connection comes earliest is the one preferred, and the dialog says so before the owner
confirms; the owner may pick another on the device's page. Without it, the device the house had
first is read first. Commands go the same way, and to the next way when one cannot reach the
device - a Bluetooth device only proxies hear, a cloud that does not answer. An id that is not one
of the vendor's connections is refused.

`requires` says what the vendor's devices need besides the hub, in the grammar a
package's manifest uses (PACKAGES.md §8, Dependencies):
`{ "services": ["mqtt-broker"] }` for Zigbee2MQTT, which talks through the house's broker - one
the platform runs itself, so it is always met - or a package by id and range. Until what it needs
runs, the vendor waits: its instances fail with the
sentence that names the package, `api` refuses its devices with `409 needs-package`, and its page
says so first. The hub follows the packages at every `pkg.*` event and starts only that vendor's
instances again when its standing changes. A container that speaks to the broker names its topics
in `mqttTopics`, and is given a username of its own held to them.

## `settings.json` - what every device of the vendor shares

A vendor may ship a `settings.json` for what is the same for all its devices - a coordinator, a
region, a choice every device follows. The interface asks it once, from the vendor's page, and
refuses to add a device until it has been given; the hub puts the answers under every instance it
starts, lowest first: the vendor's settings, then the connection's and the driver's constants,
then what the owner typed for that device. A setting must therefore be a key the transport
understands, like a connection's field.

```json
{
  "$schema": "../node_modules/@nebulahome/integration-sdk/schemas/settings.schema.json",
  "constants": { "region": "eu" },
  "fields": [
    {
      "key": "baseTopic",
      "type": "text",
      "label": "Base topic",
      "default": "zigbee2mqtt",
      "isRequired": true
    }
  ]
}
```

`constants` and `fields` follow the [fields grammar](#fields). Credentials and API keys never go
here: a cloud's sign-in or a key is `account.json`'s.

## `account.json` - the account the devices are reached through

A vendor whose devices are reached through an account - a cloud's, an app's, an API key - ships an
`account.json` beside its manifest, and a `cloud` connection (or one that says `"account"`) leans
on it:

```json
{
  "name": "ECOVACS HOME account",
  "help": "The account the ECOVACS HOME app signs in with.",
  "fields": {
    "fields": [
      { "key": "email", "type": "text", "label": "Email", "isRequired": true },
      { "key": "password", "type": "secret", "label": "Password", "isRequired": true }
    ]
  },
  "identity": "email",
  "module": "./cloud/sign-in.js"
}
```

`fields` is a setup group - constants and fields, `shownWhen` and all, a standard field by its
`use` as in a connection (`{ "key": "apiKey", "use": "apiKey", "isRequired": true }`) - and `identity` the field
the account's card is named by, which may not be a secret. The vendor's page shows an **Account**
card: each account signed in to, where it stands, **Sign in again** and **Remove**, and **Add
account** - a vendor holds as many as the house has. There is no Configure for an account.

The module default-exports a function of the SDK returning `sdk.defineAccount({ signIn, answer,
poll?, signOut? })`. Each is handed a `{ signal }` it must honour - a step has a minute - and
answers a step:

- `{ kind: 'connected', identity: { id, label }, session }` - signed in: `id` is the account's own
  at its cloud, the one a device names; `session` what to keep for the next start - tokens, a user
  id - sealed by the hub;
- `{ kind: 'ask', message, fields, actions?, pending }` - the cloud wants more: a code it emailed, a
  second factor. `fields` are setup fields; `pending` is anything the module needs to carry on,
  handed back to `answer(pending, answers, context)` - kept in the hub's memory only, for fifteen
  minutes. `actions` are up to three buttons under the fields, `{ id, label }`, for what the owner may
  do instead of answering - have another code sent: the one pressed comes as `context.action`, with no
  answers and the fields unchecked. Never a `boolean` field for that;
- `{ kind: 'link', message, url, code?, pollMs, pending }` - the owner approves on the cloud's
  page; `poll(pending)` is called every `pollMs` until it answers something else;
- `{ kind: 'failed', message, field? }` - it did not work; `field` names the one to correct.

A throw is a `failed` step with the error's message. What the owner typed reaches `signIn` with
its secrets opened; the hub keeps it sealed with the account, so a transport can sign in again
when the session expires.

**At run time**, a device of the account names it in its configuration (`transportConfig.account`,
which the listener's sighting says), and its transport is handed `context.account`: `{ id, label,
status, credentials, session, update(session), needsSignIn(message) }`. Keep a renewed session with
`update`; when the cloud wants the owner again - a new code - call `needsSignIn` with a sentence,
and the card asks. A listener gets `context.accounts()`, every account signed in to, read at every
pass. Signing in or out starts the vendor's instances again and asks its listener to look now
(`scan`), so a cloud's devices appear the moment the account is connected.

## `connections/<id>/connection.json` - how devices are reached and added

A connection is one way the vendor's devices are reached: the **Add device** wizard asks which,
then its fields, then recognises the device. Its `kind` fixes what else it has:

| `kind`    | What it is                                                                 | Its own fields                                          |
| --------- | -------------------------------------------------------------------------- | ------------------------------------------------------- |
| `device`  | one address, one device, and its parts when it has any                     | `transports`, `streams`, `find`, `identify`, `children` |
| `gateway` | one address: the gateway, then every device behind it, added by themselves | as `device`, plus `children` and `pairing`              |
| `service` | no address and no recognition: a weather service, a price feed             | `transports`, `streams`                                 |
| `cloud`   | a signed-in account, and every device on it, added by themselves           | `transports`, `streams`, `find` (the account's)         |
| `broker`  | one of the platform's brokers runs the steps; the vendor recognises        | `use`, `match` (and `transports` for `serial`)          |

Every kind has:

- `id` - the folder's name.
- `name` - in English; absent, the interface names it after its kind ("Local network").
- `isAddable` - `true` unless said; `false` for a connection whose devices only arrive by
  themselves (Zigbee2MQTT's devices, through its gateway).
- `fields` - what the wizard asks, at most 16, in the [fields grammar](#fields). What the owner
  types is the device's transport configuration. A `broker` connection asks nothing.
- `constants` - values every device of the connection has beside the fields: a printer that only
  ever logs in as `bblp` says so here, and nobody can type another user.
- `account` - `"required"` or `"optional"`: whether the vendor's `account.json` is needed, or may
  be used. The account the owner picks fills the `fromAccount` fields and is the device's: its
  configuration names it as `account`, and the transport is handed it as `context.account`. A
  `cloud` connection always needs it. A connection that names it,
  or has a `fromAccount` field, in a vendor without `account.json` is refused.
- `adopt` - who adds what is found: `"owner"` (the default) proposes it on the vendor's page;
  `"automatic"` adds it as soon as it is heard; `{ "module": "./adopt.js" }` is a judge of the
  vendor's own (below). A cloud's devices and a gateway's children are always added by themselves.

A **device** connection, Acme's `lan`:

```json
{
  "$schema": "../../../node_modules/@nebulahome/integration-sdk/schemas/connection.schema.json",
  "id": "lan",
  "kind": "device",
  "fields": [
    { "key": "host", "use": "host", "isRequired": true },
    { "key": "password", "use": "password", "help": "Only when the plug asks for one." }
  ],
  "transports": ["http"],
  "find": [{ "mdns": "_acme._tcp" }],
  "identify": {
    "probe": { "transport": "http", "op": "get", "args": { "path": "/info" } },
    "match": [{ "path": "vendor", "equals": "Acme" }],
    "identity": {
      "externalId": "id",
      "mac": "mac",
      "name": "name",
      "model": "model",
      "swVersion": "fw"
    },
    "ask": [
      {
        "when": { "path": "auth", "equals": true },
        "fields": ["password"],
        "message": "This plug is protected by a password."
      }
    ]
  },
  "adopt": "owner"
}
```

### `transports` and `streams`

`transports` lists what carries the connection's devices, one to eight: a platform transport
(`http`, `mqtt`, `udp`…), one of the vendor's own declared by some connection (`acme/lan`), or one
declared here - `{ "name": "lan", "module": "./transport.js", "wires": ["udp"] }` - registered as
`<vendor>/<name>` (see [a transport of the vendor's own](#a-transport-of-the-vendors-own)). A
transport of the vendor's own is declared once; another connection that carries devices over it
names it by its id. Never another vendor's: vendors load in no particular order.

A connection may list several transports - Shelly's `lan` carries `shelly/rpc` and `shelly/gen1`,
recognised by its one probe - and several connections may list one transport: SolaX's
inverter driver is reached both by `modbus` and by `dongle`. A driver no connection reaches is
refused: nothing could add a device of it.

`streams` declares a camera's stream sources the same way, `[{ "name": "camera", "module":
"./stream.js" }]` (see [a camera's picture](#a-cameras-picture)). Module paths are relative to the
connection's folder, and name what the build writes: `./transport.js` is built from
`transport.ts`.

### `identify` - how the device at an address is recognised

An addable `device` or `gateway` connection recognises the device at the address the owner typed,
as rules or as a module. There is no exception: a device that cannot be recognised gets a module
that answers `connected` with `modelCode: null`, and the wizard then asks the model. The whole
Recognition step has 20 s; past them it fails, offering to add the device anyway.

**Rules** are what the hub asks and reads:

- `identify.match` - conditions in the claim's grammar, all of which must hold of the announcement:
  for a service other vendors announce too. `startsWith` is a prefix compared without regard to
  case - what Shelly needs on `_http._tcp`, which every printer and NAS announces as well.
- `identify.probe` - a request, in a transport's words - the vendor's own or a platform one -
  asked of the announced (or typed) address with the vendor's saved settings beneath it. Its
  answer is what `identity` reads, and what a declarative driver's device is claimed with once it
  is added (see **Save** under [fields](#fields)), which the profile's templates read.
  Without one, `identity` reads the announcement. `timeoutMs` (0.5 to 30 s, four when absent)
  gives slow devices longer and is handed to the transport as its own `timeoutMs`: a Shelly on a
  weak Wi-Fi link took eight seconds to answer its first request after a silence.
- `identify.identity` - paths to the model code, the id, the name, the firmware and hardware versions
  and the `manufacturer` (for a vendor whose devices carry another make; the vendor's name otherwise). A
  field may be a list of paths, tried in order, for generations that answer in different words: a
  Shelly Gen1 says `type`, `mac` and `fw` where later ones say `model`, `id` and `ver`. `mac` and
  `serialNumber` are what the Found tab shows and a twin is told by (`twins`), and `auth` is where
  the device says it is behind a password - `["auth_en", "auth"]` on a Shelly - which its row
  shows before anyone tries to add it. `parent` reads the `externalId` of the device it is part of
  or reached through - an inverter, a gateway - which the house shows it under once it is added
  (see `profile.json`, below); the Found tab lists every device flat. What `identity` reads is
  what a declarative driver's device is described with: its name, model, firmware and hardware
  versions, MAC, serial and parent.
- `ask` - up to eight questions: when `when` holds of the probe's answer and one of `fields` (keys
  of the connection's own fields) has no value, the wizard asks those fields with `message`, and
  the device is probed again with the answers. A key that is not one of the connection's fields is
  refused.

An addable connection's rules must `probe`: a typed address has no announcement to read. A
connection that listens and does not probe must say where the announcement names the model
(`identity.model`).

**A module** - `"identify": { "module": "./identify.js" }` - writes the steps for a device the
rules cannot read: one that wants a button pressed, a code typed, or that has no model to report.
It default-exports, typed with `defineConnectionModule`, a function of the SDK returning
`sdk.defineConnection({ identify, answer, poll? })`. Each is handed a `{ signal }` it must honour,
and answers a step - the same step names an account's sign-in answers:

- `{ kind: 'connected', devices: [{ externalId, modelCode, name?, mac?, serialNumber?, swVersion?, hwVersion?, manufacturer?, parent?, values? }] }` -
  recognised: `externalId` is what makes it the same device next time, `modelCode` is looked up
  in the drivers' `modelCodes` (null when it does not say), `parent` the `externalId` of the
  gateway it is reached through, `values` what the device is added with beyond what was typed - a
  key the device handed over, always sealed and never listed. The device as answered is a
  declarative driver's claim: what it is
  described with, and what the profile's templates read;
- `{ kind: 'ask', message, fields, actions?, pending }` - the device wants more: `fields` are setup
  fields; `pending` is anything the module needs to carry on, handed back to
  `answer(pending, answers, context)` - kept in the hub's memory only, since it may hold a password;
  `actions` are buttons for what may be done instead of answering, as [an
  account's](#accountjson---the-account-the-devices-are-reached-through) are;
- `{ kind: 'link', message, url?, code?, pollMs, pending }` - something to do elsewhere: press the
  bridge's button; `poll(pending)` is called every `pollMs` until it answers something else;
- `{ kind: 'failed', message, field?, canAddAnyway }` - it did not work; `field` names the one to
  correct, `canAddAnyway` when the device did not answer and may only be asleep.

```ts
import { defineConnectionModule } from '@nebulahome/integration-sdk';

export default defineConnectionModule((sdk) => {
  const identify = async (values, { signal }) => {
    const info = await askInfo(sdk, values.host, signal); // null when nothing answers
    if (info === null) {
      return {
        kind: 'failed',
        message: 'Nothing answered at this address.',
        field: 'host',
        canAddAnyway: true,
      };
    }
    return {
      kind: 'connected',
      devices: [{ externalId: info.id, mac: info.mac, modelCode: info.model, name: info.name }],
    };
  };

  return sdk.defineConnection({
    identify,
    answer: (pending, answers, options) => identify({ ...pending, ...answers }, options),
  });
});
```

### `find` - how devices are found unasked

A connection whose devices announce themselves says where, and the hub does the same steps for
every one: **listen**, **match**, **probe**, **identify**, then the two that are the hub's -
**associate** the model with a driver through its `modelCodes`, and **propose** the device on the
integrations page. No address is swept and no port scanned: the hub hears announcements, asks the
question the protocol exists for, and probes an address only because a device announced it there.

- `find` - up to four sources: `{ "mdns": "_name._tcp" }`, a service the platform browses for,
  or `{ "module": "./find.js" }`, a listener of the vendor's own (below). An mDNS announcement is
  read as `{ service, instance, host, address, port, txt: { … } }`, and the device is reached at
  `address`, with `:port` when it is not 80. An mDNS source may say its own `identity` (the paths
  of `identify.identity`, read from the announcement: `{ "mdns": "_esphomelib._tcp", "identity": {
"externalId": "txt.mac", "name": "instance" } }`) for a connection whose recognition cannot run
  on a device merely heard - a module, or a probe behind a key the owner types when adding it: a
  device heard there is proposed from its announcement and not probed. Heard without a probe, a
  device whose code no driver maps goes to the connection's only driver.
- `adopt` - `automatic` has `api` add a device found as soon as the hub proposes it, named as it
  named itself - for devices the owner already chose somewhere else: a Zigbee device paired with
  Zigbee2MQTT, a mower bound to an ECOVACS account. `{ "module": "./adopt.js" }` decides device by
  device: for a vendor some of whose devices were chosen somewhere else and others not - an ESPHome
  node written in the vendor's own Device Builder, among others on the network.

The hub asks mDNS from every network interface of the machine, one question a packet, when it
starts - at 0, 1, 3, 8, 15, 30 and 60 seconds, since a question over multicast is easily lost - and
again every `HUB_DISCOVERY_QUERY_INTERVAL_MS`; an answer that names a device without its SRV, TXT
or A record is completed by asking for that record by name. An address that did not answer its
probe is asked again on a timer - after five seconds, then thirty, then sixty - rather than at the
next announcement, and an address already added is not probed at all. An owner can have it look
**now**: **Discover devices** on a vendor's page asks that vendor again every second or two for
thirty seconds (`POST /api/v1/discovery/scan`, the hub's `discover` method, which answers how long
it looks), and the page then says what it found. A vendor with no connection that finds offers
no button, and its devices are added by address. What is found is shown on the vendor's own page,
above its devices.

The model code is looked up in every driver's `modelCodes`. A profile claims nothing: with a
probe, a declarative driver's `match` (in its `driver.json`) must hold on what the probe returned,
and a code driver's own claim must take it - a Pro 3EM reports one code in both its profiles and
only the triphase one is the `3em` driver's. Two drivers may map one code only when the connection
probes - a Shelly 2PM reports one code as relays or as a cover, and each driver's `match` (or
claim) reads the answer's `profile`. When no driver maps the code, the first driver in load order
that takes the answer has it - a code driver by its claim, a declarative one by its `match` - or,
with no such `match`, the connection's only driver; never the first of several declarative
drivers. The owner then picks the model. A device no driver takes is not proposed, and the hub logs its model
once at info: it is the answer to "why is my device not found". A connection that does not load
leaves the vendor loaded without it, and the failure names its folder.

### `gateway`, `service` and `cloud` connections

A **gateway** is added like a device, and then every device behind it is added by itself:
`children.find` lists where the gateway's devices are heard once it is in the house - a listener
reporting each child as `{ externalId, modelCode, name?, mac?, serialNumber?, swVersion?, hwVersion?, parent? }`,
`parent` the gateway's `externalId`. A child is reached through the gateway by its `externalId`.
The children's listener gets `context.gateways()`: the vendor's gateways in the house added
through that connection, each `{ externalId, driverId, name, config }` with its secrets opened, to
ask each for its children: `driverId` is its driver's folder, `name` what its owner called it. What a child is reached with that must stay secret - the gateway's key - goes in the
sighting's `secrets`, not its `config`: the hub seals it into the child's configuration and never
lists it, where `config` is shown on the Found tab.
`pairing` names, by entity [key](#keys-index-and-renamedfrom), the entities of one of the vendor's
drivers pairing is run by - `{ "driver": "bridge", "open": "permit_join", "close":
"permit_join_stop", "state": "pairing" }`: the button that opens it, the one that closes it, and
the text sensor saying `enabled` while it is open, with when it closes in its `endsAt` attribute.
The vendor's page offers them as **Pair devices** / **Stop**. A key the driver does not declare is
refused.

```json
{
  "id": "bridge",
  "kind": "gateway",
  "fields": [{ "key": "host", "use": "host", "isRequired": true }],
  "transports": ["zigbee2mqtt/bridge"],
  "identify": { "module": "./identify.js" },
  "children": { "find": [{ "module": "./children.js" }] },
  "pairing": {
    "driver": "bridge",
    "open": "permit_join",
    "close": "permit_join_stop",
    "state": "pairing"
  }
}
```

A **device** connection may have `children` too, for a device whose parts are devices of their own:
the channels of a relay, each with its name, its room and its meter. The listener and what it reports
are a gateway's, `context.gateways()` listing the connection's devices, and a device with no parts
reports none - adding it is as it is without `children`.

```json
"children": {
  "find": [{ "module": "./channels.js", "lan": false }],
  "drivers": ["channel-switch", "channel-meter"]
}
```

`children.drivers` names, by folder, the drivers that are the children's alone. Those are never
proposed for what the connection itself finds, never offered as a model to pick, and their devices
are not in `context.gateways()`; the others are never a child's. A children's listener has no probe,
so each of these drivers has model codes of its own. Without `drivers`, every driver of the
connection is for both sides.

A child that has its parent's `host` (or `url`) in its `config` is reached at its parent's address:
when the owner changes the parent's address or password, the child is given the same ones. One with
an address of its own keeps it.

A **service** has no address and recognises nothing: its fields go to its one driver, and a
service connection that reaches more than one driver is refused - nothing would say which a
device is.

```json
{
  "id": "feed",
  "kind": "service",
  "fields": [{ "key": "apiKey", "use": "apiKey", "isRequired": true }],
  "transports": ["http"]
}
```

A **cloud** connection needs the account (`account.json`) and adds every device on it: `find`
lists the account's listener, which reports each device in the shape a connection module's
`connected` lists.

```json
{
  "id": "cloud",
  "kind": "cloud",
  "transports": [{ "name": "cloud", "module": "./transport.js" }],
  "find": [{ "module": "./devices.js" }]
}
```

### `broker` connections

A `broker` connection hands the steps to one of the platform's brokers - `use`: `matter`,
`bluetooth`, `modbus`, `mqtt`, `serial` or `infrared` - and adds only the vendor's recognition
rules, as `match`. It asks nothing (`fields` must be empty). It reaches the vendor's drivers of
that broker's kind: `"kind": "matter"`, `"mqtt"`, `"modbus"`, those on the `bluetooth` transport,
`"serial"` and `"infrared"`.

**Matter devices.** The house's Matter devices are commissioned on the platform's Brokers page,
with the code the maker's app - or Google Home, Apple Home, Alexa - shares, and each is then added
at once to the vendor whose `matter` rules take it:

```json
{
  "id": "matter",
  "kind": "broker",
  "use": "matter",
  "match": {
    "match": [{ "path": "vendorId", "equals": 5264 }],
    "model": "productId"
  }
}
```

- `match` - at least one condition, all of which must hold of who the device says it is: its
  `vendorId` and `productId` (numbers), `vendorName`, `productName`, `productLabel`, `nodeLabel`,
  `serialNumber`, `uniqueId`, `hardwareVersion`, `softwareVersion` (numbers) and their `…String`
  texts, `macAddresses` (a list of `aa:bb:cc:dd:ee:ff`), `deviceTypes` and `clusters` (lists of
  numbers), `isBridge` and `isBridged`. A field the device does not say is `null`. The vendor id is
  the one to rule on: the CSA assigns it to the maker, and it does not change with a name.
- `model` - where the device says its model, looked up in the `modelCodes` of the vendor's drivers
  that say `"kind": "matter"`; `productId` when absent. A model no driver maps goes to the vendor's
  Matter driver when it has only one. Matter devices are added on their own, with no one to pick a
  model: a Matter driver that lists models must map every product in `modelCodes`, or a product
  it misses is never added. A driver that lists none takes them all, under its own name.

**MQTT devices.** The house's MQTT broker, which the platform runs on port 1883, hears every device
that announces itself the way the MQTT discovery convention says - a retained JSON document on
`<prefix>/<component>/[<node>/]<object>/config`, which Tasmota, ESPHome, OpenMQTTGateway and most
others publish - and each device the owner maps by hand on the Brokers page.
Each is added at once to the vendor whose `mqtt` rules take it:

```json
{
  "id": "mqtt",
  "kind": "broker",
  "use": "mqtt",
  "match": {
    "match": [{ "path": "originName", "equals": "Tasmota" }],
    "model": "model"
  }
}
```

- `match` - at least one condition, all of which must hold of who the device says it is: its
  `deviceKey` (its first identifier), `source` (`announced`, `mapped` or `broker`), `name`,
  `manufacturer`, `model`, `modelId`, `swVersion`, `hwVersion`, `serialNumber`, `identifiers` and
  `macAddresses` (lists), `viaDevice`, `originName` and `originSwVersion` (the firmware or program
  that announced it) and `components` (a list: `switch`, `sensor`, `light`…). A field the device
  does not say is `null`.
- `model` - where the device says its model, looked up in the `modelCodes` of the vendor's drivers
  that say `"kind": "mqtt"`; `model` when absent. A model no driver maps goes to the vendor's MQTT
  driver when it has only one, as with Matter.

**Modbus servers.** The house's Modbus client searches the network, when the owner turns the search
on: every address of the ranges the owner gives - or of the networks the hub is on - on port 502.
It recognises nothing on its own: a server is the vendor's when its `modbus` rules take it, and the
owner adds it from the Brokers page with the vendor's template. Whenever a vendor is installed or
removed, the servers found are asked again.

```json
{
  "id": "modbus",
  "kind": "broker",
  "use": "modbus",
  "match": {
    "unitId": 1,
    "read": { "serial": { "function": 3, "address": "0x0000", "type": "string", "count": 7 } },
    "match": [{ "path": "values.serial", "startsWith": "H3" }],
    "model": "values.model"
  }
}
```

- `read` - at most eight values, by the name the rules use, each read as a template's `read` is,
  from `unitId` (1 unless said); one the server refuses is `null`.
- `match` - at least one condition, all of which must hold of `values.<name>`, `host`, `port` and
  `unitId`.
- `model` - where the server says its model, looked up in the `modelCodes` of the vendor's drivers
  that say `"kind": "modbus"`; `values.model` when absent.

**Serial ports.** The server sees every serial port plugged into it - by the strings its USB
adapter gives - and every port on the network the owner added. A port is the vendor's when its
`serial` rules take it, and the Serial broker's page then suggests it, "Use with …?": the owner adds
the device, nothing is taken on its own. A port recognised as a Thread radio is suggested as one by
the platform.

```json
{
  "id": "serial",
  "kind": "broker",
  "use": "serial",
  "match": {
    "match": [
      { "path": "vendorId", "equals": "0665" },
      { "path": "product", "startsWith": "USB to Serial" }
    ],
    "model": "product"
  },
  "transports": [{ "name": "line", "module": "./line.js" }]
}
```

- `match` - at least one condition, all of which must hold of the adapter: `vendorId` and
  `productId` (four lower-case hex digits, `10c4`), `manufacturer`, `product` and `serialNumber`
  (`null` when the adapter does not say).
- `model` - where the adapter says its model, looked up in the `modelCodes` of the vendor's drivers
  that say `"kind": "serial"`; `product` when absent.
- `transports` - a `serial` connection also lists the vendor's transport spoken over the port the
  broker hands a device, declared there, as a device connection declares one.

**Bluetooth devices.** The house hears every device advertising near the server's adapter and its
Bluetooth proxies. One is the vendor's when its `bluetooth` rules take an advertisement of it, and
it is listed for the vendor on the Bluetooth broker's Found tab; the owner adds it - a neighbour's
sensor is heard as well as the house's own. The platform recognises BTHome sensors itself.

```json
{
  "id": "bluetooth",
  "kind": "broker",
  "use": "bluetooth",
  "match": {
    "match": [{ "path": "manufacturerData.'2985'", "startsWith": "0a" }],
    "model": "name"
  }
}
```

- `match` - at least one condition, all of which must hold of one advertisement: `address` (upper
  case), `addressType` (`public`, `random`), `rssi`, `name`, `manufacturerData.'<company id>'` -
  the id in decimal, the bytes after it in lower-case hex, read with `startsWith` or `exists` -
  `serviceUuids` (a list, read with `contains`) and `serviceData.'<uuid>'` (read with `exists`).
  UUIDs are lower case, a 16-bit one short: `fcd2`.
- `model` - where the advertisement says its model, looked up in the `modelCodes` of the vendor's
  drivers on the `bluetooth` transport; `name` when absent. A model kept in a byte of the data is
  read as `{ "path", "bytes": [start, length], "mask" }`: the bytes from `start` - counted from the
  end when below zero - each ANDed with `mask` (0-255) when given, written in lower-case hex: the
  letter `H` with its top bit set reads `48` with `"mask": 127`. Data shorter than the bytes reads
  nothing. A list of up to four places is tried in order, and the first that reads a code one of
  the drivers maps is the model.

Devices that advertise in more than one way take a **list of up to four rule sets**; the first
whose `match` holds is the one whose `model` is read:

```json
{
  "id": "bluetooth",
  "kind": "broker",
  "use": "bluetooth",
  "match": [
    {
      "match": [{ "path": "serviceData.'fd3d'", "exists": true }],
      "model": [
        { "path": "serviceData.'fd3d'", "bytes": [-4, 4] },
        { "path": "serviceData.'fd3d'", "bytes": [0, 1], "mask": 127 }
      ]
    },
    {
      "match": [{ "path": "serviceData.'0d00'", "exists": true }],
      "model": { "path": "serviceData.'0d00'", "bytes": [0, 1], "mask": 127 }
    }
  ]
}
```

A device that more than one vendor's rules take,
and one that none takes, is added as the platform's own MQTT device, and one added so before the
vendor was installed becomes the vendor's once it is.

A device behind a Matter bridge is a device of its own, ruled on by what the bridge says of it. A
device that more than one vendor's rules take, and one that none takes, is added as the platform's own Matter device, and the Brokers page says
which vendors want it. One added as the platform's before the vendor was installed becomes the
vendor's once it is, with its entities. Removing a Matter device from the house takes it off the
house's fabric; it stays in the other apps it was shared from.

**Infrared remotes** are learnt, not recognised: `{ "id": "ir", "kind": "broker", "use":
"infrared" }` has no `match`.

### A listener and a judge of the vendor's own

**A listener of the vendor's own** (`find: [{ "module": "./find.js" }]`, typed with
`defineDiscoveryModule`) is a module - handed the same SDK as a transport - whose default export
returns `{ listen(signal, context), scan?() }`: an async iterable of sightings, `{ config: { host
}, payload }`, reported as they happen until the signal ends it, and, optionally, a way to ask the
network again now, which the owner's scan calls - its answers arrive through `listen` like every
other. `context.settings()` reads what the owner saved for the vendor, secrets opened; read it at
every pass and a change is heard without the listener being started again. It listens and
reports; which driver a device belongs to stays the connection's rules'. A sighting at a public
address is not followed.

The context also takes two things the vendor's page shows, both optional for the hub to
offer, so a listener calls them as `context.status?.(…)`:

- `status({ level, message })` - how listening goes: `ok`, `warning` (listening, and hearing
  nothing it should - Zigbee2MQTT silent on the broker), `error` (it cannot listen - the broker
  refuses). The last one said stands; anything but `ok` is a callout on the vendor's page, with the
  way to the vendor's container log.
- `passedOver([{ id, name, model, reason }])` - every device it heard and does not report, the
  whole list each time: one still being paired, one its program does not support. The page lists
  them under **Seen but not added**, with the reason, beside the devices the hub heard that no
  driver takes, which the hub adds on its own.

**A judge of the vendor's own** (`"adopt": { "module": "./adopt.js" }`, typed with
`defineAdoptionModule`) is a module whose default export returns `{ judge(sighting, signal) }`.
The hub asks it of every sighting that matches, from every source - an mDNS announcement, a
listener's report - **before** the device is proposed, and it answers
`{ adopt: 'owner' }` or `{ adopt: 'automatic', config? }`:

- `automatic` has `api` add the device at once, as for a vendor that says `"adopt": "automatic"`,
  with `config` merged over the sighting's own - the key the vendor's container holds for it.
  `config` may hold only fields the connection declares; the ones declared `secret` are
  stored sealed. It is never listed with the found device: the hub keeps it apart and hands it
  over, sealed, only when the device is added.
- `owner` proposes it on the vendor's page, like any other.

A sighting is not shown while it is judged, so a device the judge adopts is never offered to adopt
by hand. A verdict is trusted for a minute, however often the device announces itself, and a
device already added is not judged. A judge that throws, takes longer than 15 seconds (`signal`
ends then) or answers something else counts as `owner`: the device is proposed to the owner
meanwhile and judged again after 5, 15, 30 and 60 seconds - what the judge asks may still be
starting. `sdk.platform.container(id)` is where it finds the vendor's own container.

## Fields

Every file that asks the owner something - a connection, `settings.json`, `options.json`,
`account.json`, a card's options - asks it in one grammar: `constants`, values the bundle fixes
and the form never shows, and `fields`, what the form asks, in this order. The interface builds
the form from it, the API checks what was typed against it, and the hub never reads it for
anything else - so a driver that needs a new field adds a line and nothing else changes.

**Standard fields.** Most of what a device asks is one of the platform's: `{ "key": "host",
"use": "host", "isRequired": true }`. The platform supplies the type, the label, the placeholder,
the pattern and its message and the help, all translated; the bundle may add an English `help` and
`isRequired`, and may not override the type or the pattern.

| `use`       | Type   | Rule                                              |
| ----------- | ------ | ------------------------------------------------- |
| `host`      | text   | an IP address or a name, with an optional `:port` |
| `port`      | number | an integer, 1 to 65535                            |
| `username`  | text   | at most 128                                       |
| `password`  | secret | at most 512                                       |
| `token`     | secret | at most 512                                       |
| `apiKey`    | secret | at most 512                                       |
| `serial`    | text   | at most 64                                        |
| `unitId`    | number | an integer, 1 to 247                              |
| `latitude`  | number | -90 to 90                                         |
| `longitude` | number | -180 to 180                                       |

Any other `use` is refused, with the ids it may be. `fromAccount: true` on a connection's `text`
or `secret` field offers "Type it" or "From my account": a field the owner may fill from the
vendor's signed-in account instead of typing it. It needs `account.json`, and is refused on any
other type.

**Spelled-out fields.** Every field has a `key` (a camelCase identifier, the JSON key it is stored
under), a `label`, an optional `help` line and `isRequired`; `isAdvanced: true` folds an option
under "Advanced". The `type` decides the control and the checks:

| Type      | Control              | Checks                                                                                |
| --------- | -------------------- | ------------------------------------------------------------------------------------- |
| `text`    | text field           | `minLength`, `maxLength` (512), `pattern`, `patternMessage`, `default`, `placeholder` |
| `secret`  | password field       | as `text`; **sealed** before it is stored, never served back                          |
| `number`  | number field         | `min`, `max`, `isInteger`, `unit`, `default`, `warnBelow` + `warning`                 |
| `boolean` | on/off switch        | `default`                                                                             |
| `choice`  | select               | `choices: [{ value, label }]`, `default`                                              |
| `list`    | comma-separated text | `minItems`, `maxItems` (64), `pattern` and `patternMessage` per item                  |

A `number` with `warnBelow` accepts a smaller value but says, under the field, what it costs - the
bundle's `warning`, or that it is below what is advised.

A card's options may also pick a device - `{ "key": "device", "type": "device", "label": "Plug",
"drivers": ["duo"], "isRequired": true }`, narrowed by `drivers` or `models` - or an entity, by
`domains` and `capabilities` (all of which it must have).

**A field asked only after a choice.** `shownWhen: { "key": "connection", "equals": ["dongle"] }`
shows a field only while an earlier `choice` or `boolean` of the same group holds one of the
values - the choice's `default` counting when nothing was picked. The field it names must come
first, must itself be always asked, and must be able to hold every value listed; the bundle fails
to load otherwise. A field a choice hides is neither shown, required, defaulted nor sent, and the
API drops its value from a new configuration, so a SolaX inverter read over Modbus is never asked
for its dongle's password:

```json
{
  "fields": [
    {
      "key": "connection",
      "type": "choice",
      "label": "Connection",
      "choices": [
        { "value": "modbus", "label": "Modbus TCP" },
        { "value": "dongle", "label": "Web API" }
      ],
      "default": "modbus"
    },
    {
      "key": "unitId",
      "type": "number",
      "label": "Modbus unit ID",
      "default": 1,
      "shownWhen": { "key": "connection", "equals": ["modbus"] }
    },
    {
      "key": "password",
      "type": "secret",
      "label": "Web page password",
      "shownWhen": { "key": "connection", "equals": ["dongle"] }
    }
  ]
}
```

When discovery filled the choice, the wizard does not ask it, nor the fields its answer hides.

A `secret` value is encrypted with `NEBULA_SECRETS_KEY` by the API before it reaches the
database and decrypted by the hub when the instance starts; the interface only ever learns that
one is kept. A `pattern` is a regular expression source and must compile, or the bundle fails to
load - which is the point: a typo here is found at startup rather than on somebody's form. Give
it a `patternMessage` whenever the pattern encodes a fact about the device: the form shows that
sentence under the field, where the pattern itself would tell a person nothing.

There is no separate test of what was typed: adding a device recognises it through its
connection (`identify`), and a failure is said in the transport's own words, so `Not authorized`
and `ECONNREFUSED` send an owner to different places. A device that does not answer may still be
added anyway, with the model the owner picks.

**What the `http` transport takes.** A request template's `op` is the verb - `get`, `post`,
`put`, `patch`, `delete` - with `path`, `query` and a `body` sent as JSON; a `poll` names its verb
in `method`. Beyond `host`, `isSecure`, `timeoutMs` and basic auth (`username`, `password`), the
transport configuration takes what a connection's fields fill and the profile never sees: a `token` (a secret
field), sent in the header `tokenHeader` names (with `tokenPrefix` in front, `Bearer ` for one) or
put into the path by `pathPrefix`, where `{token}` stands for it - `/api/v1/{token}` - and
`shouldVerifyCertificate: false` for a device that signs its own certificate. The bundle fixes
the header, the prefix and the certificate check as constants; the owner types the token.

**Save** creates the device and starts it, `identifying` until the hub has a claim for it - how
the transport reaches it (`deviceKey`), the id that makes it the same device next time, and what
it was recognised from (`descriptor`). A **declarative** driver's device is claimed through its
connection: with what recognised it moments before - the probe's answer in the wizard, what
discovery heard - else by asking the connection's probe again at the address it was added with,
else, for a connection with no probe (an identify module, a gateway's or a cloud's devices), with
the id it was added with, reached at its `host` or by that id, and an empty descriptor. A device
that answers as another id than the one it was added with is refused. A **code** driver's device is
listened for with the driver's own `discovery` - the MQTT subscription, the probe of the address -
until its `claim` takes what answers. Either way the hub then asks `core` to complete the device's
row with the serial, the claim and the entities, and the instance is `running`. The claim stays on
the row, so the next start binds the device without listening again. A device that stays
`identifying` is one the hub cannot hear, one its connection does not recognise, or one no driver
claims: the hub logs what answered and what it said of itself, and each bundle below says what to
look at.

## `drivers/<id>/driver.json` - what a driver is

`driver.json` says how one profile is loaded and **which models it drives**. The list is what the
owner picks from when adding a device: Bambu Lab's `printer-p1-a1` driver lists five printers, so
the form offers five choices and the row remembers the one picked, though all five run the same
profile. A driver that lists no model offers its own name. Strict, and without the vendor's
fields on purpose - a driver repeating the vendor's name would be a second copy to keep in step:

```json
{
  "id": "dimmer-pm",
  "name": "Dimmer with power metering",
  "transport": "shelly/rpc",
  "models": ["Dimmer 0/1-10V PM Gen3", "Dimmer 0/1-10V PM Gen4", "Dimmer Gen3", "Dimmer Gen4"],
  "modelCodes": {
    "S3DM-0010WW": "Dimmer 0/1-10V PM Gen3",
    "S4DM-0010WW": "Dimmer 0/1-10V PM Gen4",
    "S3DM-0A101WWL": "Dimmer Gen3",
    "S4DM-0A101WWL": "Dimmer Gen4"
  },
  "defaultIcon": "light",
  "webPagePort": 80,
  "kind": "declarative",
  "profile": "./profile.json",
  "options": "./options.json"
}
```

`webPagePort` says the device serves a web page of its own, and on which port: a device of a
driver that names one gets a **Web page** link in the header of its page, to
`http://<host>:<port><webPagePath>`. `webPagePath` is optional and starts with `/` - Plex Web is at
`/web`. When the address the owner typed carries a port, that port wins: the device answers the
platform and the browser from the same server. A driver whose devices have no page to look at -
an API port answering JSON, a UDP protocol - names no port and gets no link.

A code driver whose device can be a Bluetooth proxy or an IR blaster says so here, with
`bluetoothProxy` or `infrared` (see [A device that plays a broker's role](#a-device-that-plays-a-brokers-role)).

`modelCodes` maps what the hardware calls itself onto the model on the box, and it is how
discovery knows which driver a device it heard belongs to and which model to adopt it as - for a
declarative driver, the only thing that chooses it. A code
may name a list when the hardware says its family but not which of it it is - a Sonoff in DIY mode
announces `diy_plug` whether it is a BASICR3 or a MINI - and the owner then picks among those.
Every model named must be in `models`, and a driver that lists none maps no codes.

`match` (at most 8 conditions, the grammar of a connection's `identify.match`) is what the answer
to the connection's probe must say for a declarative driver to take a device: how two drivers
sharing a model code are told apart - `[{ "path": "profile", "equals": "cover" }]` on a 2PM's
cover driver - and how a driver takes a device whose code no driver maps. Without a probe it is
not read.

`modelSeries` puts each model in the series the vendor sells it as, for a vendor whose
drivers follow what the hardware needs rather than how the owner knows it: Bambu Lab's X1C and
X2D are both `"X series"`, run by two drivers because their entities differ. The form then groups
the vendor's models by series, across its drivers - the series by name, the models in each in
counting order - and a device's page says its series where it would say the driver's name. A
model given no series is grouped under its driver. Every model named must be in `models`.

`transport` is a platform transport - `http`, `mqtt`, `matter`, `mqtt-house`, `modbus`, `bluetooth` - or one the driver's own vendor
ships, declared by one of its connections and named after the vendor: `shelly/rpc`. Never another vendor's: vendors load in no particular
order, and a driver leaning on another's transport would load or not by luck.

A driver of the vendor's **Matter devices** is `"transport": "matter"` with `"kind": "matter"` and
neither a profile nor an entry: the platform's own Matter mapping runs it - lights, switches,
covers, locks, thermostats, the usual sensors, power and energy, the firmware - so the vendor's
Matter devices are its own, on its page, without code. Which devices those are its
`broker` connection says (above), and `modelCodes` maps what they call their model - their product id,
unless the vendor says another field - onto the models it lists.

A driver of the vendor's devices that **announce themselves on the house's MQTT broker** is
`"transport": "mqtt-house"` with `"kind": "mqtt"`, likewise with neither a profile nor an entry:
the platform's own MQTT mapping runs it - sensors, binary sensors, switches, lights, covers,
buttons, numbers, selects and locks, as each announces itself - and `modelCodes` maps the model
the device announces onto the models it lists.

A driver of the vendor's **Modbus devices** is `"transport": "modbus"` with `"kind": "modbus"` and a
`template` - `"template": "./template.json"` - instead of a profile or an entry: the platform reads
the device through the template, over the house's one connection to its server. The template is
the format the owner writes on the Brokers page, and the vendor's show there for the owner to
duplicate:

```json
{
  "$schema": "../../node_modules/@nebulahome/integration-sdk/schemas/modbus-template.schema.json",
  "name": "SDM630",
  "device": "Eastron SDM630",
  "wordOrder": "high",
  "pollSeconds": 10,
  "entities": [
    {
      "id": "power",
      "name": "Power",
      "domain": "sensor",
      "capabilities": {
        "sensor_numeric": {
          "read": { "function": 4, "address": "0x0034", "type": "f32", "unit": "W" }
        }
      }
    },
    {
      "id": "relay_1",
      "name": "Relay 1",
      "domain": "switch",
      "capabilities": {
        "on_off": {
          "read": { "function": 1, "address": "0x0000" },
          "write": { "function": 5, "on": "0xFF00", "off": "0x0000" }
        }
      }
    }
  ]
}
```

- `port` (502) and `unitId` (1) are what adding a device offers; `wordOrder` says which register
  of a 32-bit value holds its high word; `pollSeconds` how often the device is read.
- Each entity is a `domain` - `sensor`, `binary_sensor`, `switch`, `light`, `number`, `select`,
  `button` - and its capabilities: a sensor `sensor_numeric` or `sensor_text`, a binary sensor
  `sensor_binary`, a switch `on_off`, a light `on_off` and maybe `level`, the others their own.
  `id` is what the entity stays when it is renamed; give every one. `icon`, a catalogue icon id,
  is the one it starts with - the domain's when left out.
- `read`: `function` 1 (coils), 2 (discrete inputs), 3 (holding registers) or 4 (input registers);
  `address`, a number or `"0x…"`; for registers a `type` - `u16` (the default), `s16`, `u32`, `s32`,
  `f32`, or `string` with a `count` of registers - a `bit` for an on/off value, a `scale` (`0.1`
  for tenths), a `unit` the platform knows (`W`, `kWh`, `°C`: those of the sensor classes, an
  unknown one is refused), and `options` naming what each raw number means (`{ "0": "Off" }`, which
  a select needs).
- `write`: `function` 5 (one coil), 6 (one register), 15 (coils) or 16 (registers - a 32-bit value
  needs it); `address`, the read's when left out; `on` and `off` for a switch; `min`, `max` and
  `step` for a number, refused outside before anything is sent; `value` for a button.

The rules that tie these together - a number is not read from coils, a coil is not written with
06, a table read with 02 or 04 cannot be written back without an address - are checked when the
bundle loads, with the words the editor uses.

A driver of the vendor's **serial devices** - a UPS on a USB cable, a meter on an RS485 adapter -
is code (`"kind": "serial"` with an `entry`) on a transport of the vendor's own, and says how its
port is spoken:

```json
{
  "id": "ups",
  "name": "UPS",
  "transport": "acme/line",
  "kind": "serial",
  "serial": { "baudRate": 2400 },
  "entry": "./index.js",
  "options": "./options.json"
}
```

- `serial` - `baudRate`, then `dataBits` (5 to 8, 8 unless said), `parity` (`none`, `even`, `odd`,
  `mark`, `space`; `none`), `stopBits` (1, 1.5 or 2; 1) and `flowControl` (`none`, `rtscts`,
  `xonxoff`; `none`): `9600 8N1` is `{ "baudRate": 9600 }`. Required of a serial driver, refused on
  any other.
- Adding a device asks for the port - the free ones, those the vendor's `serial` rules recognise
  first (above) - and the line, the driver's preselected, before the driver's own fields. The
  device's transport configuration then carries `serial: { portId, line }` beside what its
  connection asks: the transport's `configSchema` takes it, its `sessionKey` is the port, and
  it opens it with `sdk.openSerial(config.serial.portId, config.serial.line)`.
- A port has one holder - a device, the Thread broker, the owner's console, a container - and the
  hub gives the device its port when its instance starts. One another holder has stays with it:
  `openSerial` rejects with an error named `SerialPortHeld`, and the Brokers page shows the two as
  a conflict. No such port, or one unplugged, is `SerialPortMissing`. A port is open once:
  opening it again while it is open is `SerialPortHeld` too.
- The session hands over bytes as the port reads them - a chunk is not a message, so a protocol
  framed by lines or lengths puts them together itself - and `onClose` hears the port go,
  unplugged or taken back; a write after that rejects with `SerialClosed`. A port on the network
  (raw TCP, RFC 2217) is opened the same way.

A driver of the vendor's **Bluetooth devices** is code (`"kind": "bluetooth"` with an `entry`) on
the platform's `bluetooth` transport, `"transport": "bluetooth"`. Its devices are never added by
address: the owner adds one from the Bluetooth broker's Found or Nearby, and its device key is its
address, upper case. Its claim reads `{ deviceKey, kind, name, advert }`, the advertisement it was
recognised from; it follows its address with the subscription `{ "op": "follow", "args": {
"address": "…" } }` and is delivered each advertisement heard from it, by the server's adapter or
any proxy - one carrying the same name, maker's and service data at most once a minute. A device
that says some of what it knows only when asked - in a scan response - adds `"activeEveryMinutes":
N` (1 to 1440): proxies rest passive, and every N minutes the hub asks the proxy hearing it best to
scan actively for 5 s. Its requests are GATT: `gatt.read { service, characteristic }` answers `{ data }`, `gatt.write {
service, characteristic, data, withResponse }`, `gatt.exchange { service, characteristic, notify,
data, withResponse, timeoutMs }` - a request written to `characteristic`, answered `{ data }` with
the first value `notify` notifies after it (`withResponse` false and 5 s unless said, 10 s at
most) - and `gatt.notify { service, characteristic, isOn }`, whose values are delivered as `{
service, characteristic, data }` - hex throughout. `BLUETOOTH_GATT_OPS` names them. The driver does
not say how the device is reached: the hub connects through the server's adapter when it hears the
device at -85 dBm or better, otherwise through the proxy that hears it best of those that connect
and have a connection free, the next way tried when one fails to connect. It keeps a link 5 s
after its last request, and while notifications are on, so a conversation's steps and a second
command soon after find it open, and sends a device one request at a time. A command to a
Bluetooth device has 10 s, every step included. A request is refused when nothing that hears the
device can connect - no usable adapter, and no proxy that connects hears it - and a command to a
device linked to another way then goes that way (`twinsPrefer`, above). A followed characteristic
is not turned on again after its link was lost: ask again with the next command.

A device spoken to in a **conversation** - a lock that hands out a session first and takes the
command sealed with it, a blind that wants two frames - is a code driver with `continueCommand(
target, { request, answer, index }, context)` beside `toCommand`: the hub sends the request
`toCommand` built, hands the driver what the transport answered, and sends the request it returns,
until it returns null - eight requests at most, all within the command's deadline. Each step is a
pure function of the answers, as `toCommand` is; a throw fails the command with its message. A
command whose deadline passes is reported unanswered, and is never sent another way, since the
device may still carry it out.

An answer may also say what the device is now - a plug that answers "on" to "turn on", a Bluetooth
switch asked for its info right after the action. A driver reads it with `fromAnswer(target, {
request, answer, index }, context)`, which returns reports as `toState` does: the hub hands it each
answer before `continueCommand`, publishes what it returns and keeps it as the entities' last
state, so the next step and the next command see it. A throw there is logged and the command goes
on, since the device did what it was asked. Without `fromAnswer` the state changes only when the
device next reports. `driverHarness(...).converse(entityId, capability, command, answers)` runs a
conversation in a test: it returns the requests, and the reports `fromAnswer` made as `states`.

`defaultIcon` names the icon a device of this driver starts with, by its id in the platform's
icon catalogue (`packages/icons/catalogue.json` lists the platform's own ids - `light`,
`relay`, `printer`, `sensor`… - and every lucide icon is there under its own name). The owner
may pick another per device. The hub does not check the id; the API does when a device is
added, and falls back to no icon with a warning rather than refusing the device, so a typo in
somebody's bundle costs a blank tile and not the device.

## `options.json` - what the owner may set on one device

A driver's `options.json` is what the owner may change on one of its devices - after it is added,
from its page: `{ constants?, fields, polling? }` in the [fields grammar](#fields). `driver.json`
names it (`"options": "./options.json"`), and what the owner sets is the instance's `options`,
handed to the integration as `context.options`, checked against its `optionsSchema`.

```json
{
  "$schema": "../../../node_modules/@nebulahome/integration-sdk/schemas/options.schema.json",
  "fields": [
    { "key": "ledOff", "type": "boolean", "label": "Turn the status light off", "default": false }
  ],
  "polling": { "default": 10, "min": 2, "warnBelow": 5 }
}
```

**How often a polled device is read** is the owner's choice. A driver whose profile reads the
device on a timer - a subscription with `op: "poll"` and `everyMs` - declares `polling`, in whole
seconds.

The hub turns it into the option `pollInterval`, "Update every … s": required, never 0 (`min` is
at least 1), up to `max` (a day when absent), filled with `default`, and warning below
`warnBelow`. The API stores and changes it like any option, and a change restarts the instance. At
runtime the chosen interval replaces `everyMs` in every subscription of the profile that has one; a
subscription without `everyMs` - a topic, a push - is left alone, and the transport's own floor
still holds. `default × 1000` must be the profile's `everyMs` (what a device added before the option
existed is read at), and a driver that does not poll must not declare it - a vendor's tests should
check both, as every vendor written with the platform does. Never declare a field called `pollInterval` yourself. A push transport's periodic full
re-read (Shelly's `status`) is a safety net, not a poll, and has no `polling`.

## `profile.json` - what a device of a declarative driver means

A declarative driver's `profile.json` lists the device's entities, each with its state - paths
into what the device reports - and its commands - requests in the transport's words. It says
nothing about finding or recognising a device: its connection does (`find`, `identify`), the
driver's `modelCodes` choose it, and a profile that still has a 1.x `discovery` block is refused.
Its subscriptions read what the device was recognised from - the probe's answer, or the device an
identify module answered with - and its commands read it as `device`:

```json
{
  "$schema": "../../../node_modules/@nebulahome/integration-sdk/schemas/profile.schema.json",
  "subscriptions": [{ "op": "poll", "args": { "path": "/state", "everyMs": 10000 } }],
  "entities": [
    {
      "key": "outlet",
      "index": 1,
      "domain": "switch",
      "name": "Outlet 1",
      "capabilities": { "on_off": {} },
      "state": { "on_off": { "isOn": "outlets.0.on" } },
      "commands": {
        "on_off.turn_on": { "op": "post", "args": { "path": "/outlet/0", "body": { "on": true } } },
        "on_off.turn_off": {
          "op": "post",
          "args": { "path": "/outlet/0", "body": { "on": false } }
        }
      },
      "link": { "matter": { "endpoint": 1, "cluster": 6, "attribute": 0 } }
    },
    {
      "key": "temperature",
      "domain": "sensor",
      "name": "Temperature",
      "deviceClass": "temperature",
      "unitOfMeasurement": "°C",
      "capabilities": { "sensor_numeric": {} },
      "state": { "sensor_numeric": { "value": "temp" } }
    }
  ]
}
```

### Keys, index and `renamedFrom`

Every entity - in a profile, and in a code driver's `describe()` - says what it is within its
device:

- `key` - required: lower-case letters, digits and underscores, beginning with a letter, at most
  32, and never ending in `_<digits>`, so it cannot be mistaken for an index. The device's main
  entity usually takes its domain's name: a light's `light`.
- `index` - which repetition of the key, from 1 to 999: the human channel number (a Shelly's
  `switch:0` is index 1).
- `renamedFrom` - the keys the entity had before.

A key appears **once without an index**, or **two or more times, all with distinct indexes** -
never both. Keys are unique per device, whatever the domain. A driver whose models differ in
channel count uses no index on its single-channel models and 1..n on the others.

The entity's id is composed once, when the house adds it, from the device's id (the vendor and
the name the owner gave it), the key and the index - `switch.acme_presa_studio_outlet_1`,
`sensor.acme_presa_studio_temperature`, and `light.acme_hall` for a `light` keyed `light` - and
never again: renaming the device keeps it. When a release renames a
key, the entity lists the old one in `renamedFrom`, and the house moves its entity - id, history
and references - to the new key.

Each entity in `profile.json` may name its own `icon` the same way - `"icon": "thermometer"` on
a temperature sensor - and it is the bundle's first word only: the owner may rename an entity
or pick another icon from the devices page, and identifying the hardware again does not put the
bundle's back. An entity that names none shows a blank tile until the owner picks one.

The format is `packages/package-runtime` and the ceiling it enforces is deliberate: every object
is strict and every expression is a path, so a profile cannot become a program one feature at a
time. A device whose entities are not known in advance needs a code driver instead. Two forms go
as far as the ceiling allows, and no further: a condition may ask that a path be **one of** a
list of values - `{ "path": "type", "oneOf": ["relay", "plug"] }` - and a state may be **looked up
in a table** -
`{ "path": "'cover:0'.state", "map": { "opening": "opening" }, "default": "stopped" }`, which
renames what a device says into what a capability accepts. A list is membership, not an `or`
between paths; a table renames and cannot compute.

A condition, in a connection's rules or a state, may also ask that a text **start** or **end** with
something (`startsWith`, `endsWith`, without regard to case - a MAC address's maker is its first
three bytes), that a text or a list **contain** something (`contains`: a part of a text, without
regard to case, or one item of a list - `{ "path": "deviceTypes", "contains": 266 }`), or that a
number lie **in a range** (`{ "path": "softwareVersion", "min": 10 }`, both ends included). There
is no regular expression, on purpose: one written badly holds the hub's thread for as long as it
backtracks, and the grammar is what keeps a bundle of data from doing that.

A third form reads whether something is **there** -
`{ "path": "sys.available_updates.stable", "present": true }` - true when the path names a value,
false when the object that would hold it is there without it. It is the one read that turns an
absence into an answer, and only where the report carries the holder: a report without `sys` at
all still says nothing.

A fourth reads **part of a number** - `{ "path": "device.bed.info.temp", "bits": [16, 16] }`, the
bits from the 16th, 16 of them - for firmware that packs two readings into one integer or a set
of flags into one word, and may be compared or looked up like any value:
`{ "path": "stat", "bits": [23, 1], "base": 16, "equals": 1 }` is a door, read out of a flags word
the printer writes as hexadecimal text. `base` alone reads a number written as text -
`{ "path": "humidity_raw", "base": 10 }` - and text that is no number yields nothing. It is
indexing into a number, as a path indexes into a list, and nothing more.

Finally a field may name **up to four places**, tried in order, the first that yields a value
being the one read - `[{ "path": "device.bed.info.temp", "bits": [0, 16] }, "bed_temper"]` -
for firmware that moved a reading and still sends it in either place.

An entity with the **`button`** capability (domain `button`) holds no state: it is reported, empty,
on anything its device says, so it is available exactly when the device is, and its one command is
`button.press`. A profile gives it `"state": {}` and the request pressing it sends. With
`"deviceClass": "restart"` the interface asks before pressing, since the device goes away for a
while.

An entity of the **`time`** domain is a time the device keeps, one of three capabilities:
`time_of_day` (`"07:30"` or `"07:30:15"`, 24 hours, on the house's clock), `date`
(`"2026-11-24"`) or `datetime` (`"2026-11-24T07:30:00+01:00"`, with its offset). Each has one
state field, `value`, which must arrive in that form - a profile maps it, it does not convert it,
so a device that counts minutes from midnight is read by a code driver. Its params say whether the
house may change it, `"canSet": true` (read only without it), and for a time of day and a moment
the steps in seconds, `"step": 900` for quarters of an hour (60 without it), and the earliest and
latest it takes, `"min"` and `"max"` in the same form. One that can be set gives the request of
`time_of_day.set_value` (or `date.`, `datetime.`), whose `command.value` is the new value; the
platform has already refused one outside the limits or off a step. A moment the device measured -
the last time it ran - is a sensor with the `timestamp` class, not this.

A **text the house may write** - a message on a display, a device's name, a keypad code - stays a
`sensor` with `sensor_text`, its state `{ "value": "…" }` (512 characters at most). Its params say
so, `"canSet": true` (read only without it, as every text sensor before), and may bound what it
takes: `"minLength"` and `"maxLength"` in characters, and a `"pattern"` the whole text must match,
a JavaScript regular expression with the `u` flag, written as the device gives it. One that can be
set gives the request of `sensor_text.set_value`, whose `command.value` is the new text; the
platform has already refused one too short, too long or off its pattern. `"isPassword": true`
marks a secret: the interface shows eight dots and an eye, and the history keeps only that it
changed, never the text.

An **event** - a button pressed twice, the doorbell - is an entity of the `event` domain with the
`event` capability, its params the types it may report, `{ "eventTypes": ["single", "double"] }`,
in the device's order. It is reported as any state is, `{ "event": { "eventType": "double", "at":
"2026-11-23T18:42:07.120Z" } }`, with a fresh `at` - the moment it came, with its milliseconds - for
each occurrence: the same type twice in a row is then two events, and an automation's event trigger
fires on each, while the same state reported again (on a reconnection) is none. Nothing can be sent
to it, and a device class of `button`, `doorbell` or `motion` picks its glyph.

An entity few houses want - a diagnostic, a raw register, a firmware version - says
**`"isEnabledByDefault": false`**: it is created disabled, left out of the pickers and of the
history, and listed apart on its device's page until the owner enables it. Only a new entity reads
it: one the owner has enabled or disabled keeps that choice whenever the device is heard again or a
newer bundle describes it. A code driver's `EntityDescriptor` takes the same field.

An entity may carry **`link`**, for a vendor whose devices the house may also reach through the
Matter broker (`twins`, above): `"link": { "matter": { "endpoint": 1, "cluster": 6, "attribute": 0
} }` - where the same reading sits in Matter: the endpoint, the cluster and the attribute the
platform's Matter mapping reads it from (the first cluster and attribute of an entity it reads from
several: 0 for a light). When the device is linked, an entity whose `matter` names a Matter entity
of the twin is linked to it at once, whatever it is; a sensor without one is linked when exactly one
Matter sensor reads the same thing, and a control never without one. Between two ways of the
vendor's own, neither of them Matter, two entities with the same key and index in the same domain
are linked at once - a cloud's `cover` and the same device's Bluetooth `cover` - so a vendor
reaching a device both ways gives each reading the same key on both. The `mac` and
`serialNumber` its connection's `identity` reads are what the twin is found by -
`"identity": { "externalId": "id", "mac": "mac" }`, written any way the device writes it; a code
driver says them in its `describe`.

A device may be **part of another** of the vendor's devices: the EPS output and the dry contact of an
inverter, each its own device at the inverter's address. Its connection's `identity.parent` reads
the parent's `externalId` - `"identity": { "externalId": "partId", "parent": "parent" }` - an
identify module or a listener says it as the device's `parent`, and a code driver sets
`parentExternalId` in its `describe`. The house then shows the part under its parent on the vendor's
page and on both devices' pages, puts it in the parent's room when it has none, and removes it with
the parent. One level only and the same vendor: a parent that is itself a part is not followed, and a
`parent` naming the device itself is ignored. The parent may arrive before or after its parts; until
it is added, a part is a device like any other.

An entity may report **attributes** beside its state: `"attributes": { "endsAt":
"pairing.endsAt" }`, each a camelCase key read the way a state field is, into a scalar. They are
for what a page needs of the entity and the entity itself is not - the Zigbee2MQTT bridge's
_Pairing_ sensor says `enabled` and carries when pairing closes as `endsAt`, which the vendor's
page counts down. Every report carries all of them, and one whose source names nothing is left
out, so an attribute that stopped being said is gone rather than stale.

A command's request carries values out of the command as **references** -
`{ "$": "command.level" }`. A device that counts in other units says so: `scale`
multiplies a number, `decimals` rounds it, `min` and `max` clamp it, in that order, and
`"optional": true` leaves the key out of the request when the command does not carry the value,
instead of sending `null`. That is how a level reaches a lamp that counts brightness from 0 to 255:
`"brightness": { "$": "command.level", "scale": 2.55, "decimals": 0, "max": 255 }`. A reference
is still a path and nothing more; anything it does not name is a literal.

### Firmware updates

A driver whose devices say which firmware they run and what is on offer exposes one entity of domain
`update` with the `update` capability: `installedVersion`, `latestVersion` (absent - null - when
nothing newer is offered), `isInstalling` and, for a device that says, `progress`; its one command
is `update.install`. `canInstall: false` in its params says the platform cannot install it, only
tell. The hub refuses an install while the entity reads `isInstalling`, for every vendor: a device
fetching its firmware still offers it until it reboots, and an automation installing whatever is
offered must not start it again.

The Shelly drivers read `device_info.ver` (the transport asks `Shelly.GetDeviceInfo` on every
connection and lays it beside the status), `sys.available_updates.stable.version`, and
`ota.isInstalling` / `ota.progress`, which the transport keeps from the device's `NotifyEvent`s
(`ota_begin`, `ota_progress`, `ota_success`, `ota_error`) and from the moment `Shelly.Update` was
accepted, until the device is back on another version; a second `Shelly.Update` meanwhile is not
sent. The Gen1 drivers read `update.old_version`, `update.new_version` and `update.status`
(`updating`) and install through `/ota?update=true`. The device checks for updates itself, over
the internet; one that cannot reach the internet never offers one.

A profile may also say where its reports carry the firmware the device runs now -
`"device": { "swVersion": "device_info.ver" }` - and the hub then writes a changed version on the
device's row as it hears it, so the device page follows an update without the device being added
again.

A device whose entities depend on how it is set up - a Bot that is a switch in switch mode and a
button in press mode, a relay that is two switches or one cover - says so through a code driver's
`deviceInfo(message, context)`: `descriptor` is what the device is now. Return the claim's own
descriptor (`context.claim.descriptor`) while the message shows it is still set up that way, a new
descriptor once it shows otherwise, and leave `descriptor` out when the message does not say. A
new one is taken when the device still says it thirty seconds later; one message saying the
claim's own again drops it, so a misread advertisement changes nothing. The hub then describes
the device again from the new descriptor and keeps it as the claim: entities described both times
stay, with their history and the owner's names; one no longer described is removed, with its
history, and an automation using it says so; one described only now is added. The device's
Activity says what was removed and added, and on a linked device the readings of the same `key`
are linked again. Keep an entity's `key` the same in every setup where it is the same thing
(a battery), so it is never removed for nothing.

## `keys.ts` and `keys.lock.json` - entity keys across releases

A key a release shipped is an entity in somebody's house. So the build records every key each
driver declares in **`keys.lock.json`**, at the repository's root, committed:

```json
{ "duo": ["outlet#1", "outlet#2", "power#1", "power#2", "temperature"] }
```

Each entry is `key`, or `key#<index>`. `validate` refuses a key of the lock the driver no longer
declares, unless an entity lists it in `renamedFrom`; the build adds new keys and keeps the old
ones an entity is still renamed from. A driver that leaves the bundle is refused too while the
lock names it: remove it from the lock by hand only when the driver is gone for good. A Matter,
MQTT or infrared driver's keys come from the device and are not locked; a Modbus driver's are its
template's entity ids (`relay_1` is `relay` 1). A code driver whose keys come from the device - a
Tuya data point, an ESPHome entity - lists in its `keys.ts` only the keys it always writes; the
others are the device's own ids, not locked, and keep their meaning as long as the device keeps
them.

**`keys.ts`** spells a driver's keys for code and cards to import - `KEYS.outlet` rather than a
string that a typo turns into nothing:

```ts
// generated by nebulahome-integration, do not edit
export const KEYS = {
  outlet: 'outlet',
  power: 'power',
  temperature: 'temperature',
} as const;
```

The build writes it for a declarative driver, from its profile; commit it, and `validate`
refuses one that is not current. A code driver writes its own - `export const KEYS = { name:
'key', … } as const`, each value a quoted key - and it is the one place its keys are spelled:
`validate` reads it, without running it, and refuses a driver without one, a value that is not a
key, or a lock key it no longer has. To rename a key of a code driver, keep the old one in `KEYS`
and name it in the new entity's `renamedFrom`.

## `cards/<id>/card.json` - a dashboard card

A vendor may ship up to 16 dashboard cards, each a folder with its `card.json` and its component,
`card.tsx`:

```json
{
  "$schema": "../../../node_modules/@nebulahome/integration-sdk/schemas/card.schema.json",
  "id": "duo",
  "name": "Acme Duo",
  "description": "Both outlets with their power, and the plug's temperature.",
  "icon": "plug",
  "sizes": ["small", "wide"],
  "options": [
    { "key": "device", "type": "device", "label": "Plug", "drivers": ["duo"], "isRequired": true }
  ],
  "component": "./card.js"
}
```

- `sizes` - at least one of `small`, `wide`, `medium`, `large`; `padding` `default` or `none`.
- `options` - at most 16, in the [fields grammar](#fields); a `device` option picks one of the
  vendor's own devices - its `vendor` may not name another vendor, and its `drivers` must be the
  vendor's.
- `preview` - `{ options }` the card picker previews it with.
- `component` - always `./card.js`, built from `card.tsx`.

`card.tsx` default-exports the card's component, written with `@nebulahome/integration-sdk/ui`
(the hooks: `useDevice`, `useEntity`, `useCommand`, `useTranslation`…, and `CardProps`) and
`@nebulahome/integration-sdk/components` (the interface's `Panel`, `Button`, `Figure`…), which
forward to the interface at run time; React is the interface's own:

```tsx
import { useDevice, type CardProps } from '@nebulahome/integration-sdk/ui';
import { Panel, Figure } from '@nebulahome/integration-sdk/components';
import { KEYS } from '../../drivers/duo/keys.js';

export default function DuoCard({ options }: CardProps<{ device: string }>) {
  const duo = useDevice(options.device);

  if (duo === undefined) {
    return null; // the interface draws the "device removed" placeholder
  }

  const temperature = duo.entity(KEYS.temperature)?.state.sensor_numeric?.value;

  return (
    <Panel title={duo.name}>
      <Figure value={temperature === undefined ? '-' : String(temperature)} unit="°C" />
    </Panel>
  );
}
```

`useDevice(id)` reads the device an option picked, and its entities by their key and index
(`duo.entity(KEYS.power, 2)`, `duo.entities(KEYS.outlet)`). A card may not import
`@nebulahome/package-sdk`, nor `/testing`.

**Tailwind:** a card's stylesheet, imported by its component (`import './card.css'`), may use
Tailwind's utilities in the interface's tokens; the build writes only those the cards use:

```css
@reference '@nebulahome/integration-sdk/styles.css';
@import 'tailwindcss/utilities.css' layer(utilities) source(none);
@source './';
```

Tailwind and Vite are the SDK's own: the vendor's repository installs neither, and has no Vite
config.

`validate` checks `card.json`, and that `card.tsx` is there and default-exports something. The
build writes the cards for the browser into the vendor's `ui/` - `index.js`, a chunk per card and
per catalogue in `ui/chunks/`, and `ui/index.css`, every rule applying only inside the vendor's
cards - and copies `card.json`, which the hub reads; a vendor without cards has no `ui/`.

## `locales/<lang>.json` - the cards' translations

The cards' words in other languages, one file per language (`it.json`), in the format a
package's locales use: a JSON object of strings nested as the keys are dotted -
`{ "duo": { "title": "Presa" } }` for `t('duo.title', 'Plug')` - with i18next's plural suffixes
(`_one`, `_other`) and `{{placeholders}}`. English needs no file: it is each string's own
fallback. `validate` refuses a catalogue that does not hold; the build bundles each into the
cards' `ui/`, loaded only for a viewer who reads that language, and says the strings a catalogue
lacks and the keys no card says. The vendor's own files - connections, drivers, fields - are
written in English, and the platform translates its standard fields.

## A transport of the vendor's own

A vendor whose devices speak a protocol the hub does not may ship the transport itself. The
connection declares it in its `transports` - `{ "name": "rpc", "module": "./transport.js" }` - and
the hub loads the module when it loads the vendor, before the drivers, and registers what it builds as
`<vendor>/<name>`: `shelly/rpc`. Its drivers then say `"transport": "shelly/rpc"`, and nothing
else about them changes: they stay declarative, and the profile's requests are in the new
transport's own words.

A transport of the vendor's own is named nowhere a person would recognise - `shelly/rpc` means
nothing on the vendor's card - so the entry may say which **wires** it goes over: `"wires":
["http"]`. The card shows one mark
per wire, beside the marks of the platform's own transports the drivers speak (`http`, `mqtt`,
`ble`, `zigbee`). The wires are `http`, `mqtt`, `ble`, `zigbee`, `udp` (a protocol of the
device's own in plain datagrams on the network, as Govee's LAN API) and `modbus` (Modbus TCP).
zigbee2mqtt's transport says `["mqtt", "zigbee"]`: it listens on the broker, and its devices are
Zigbee. An entry without `wires` declares none, and the card shows no mark for that transport.

The module is TypeScript in `src/`, built by `nebulahome-integration build` into the JavaScript
the connection names, and its default export - typed with `defineTransportModule` - is a function
the hub calls with the **SDK**, the runtime's pieces a transport needs, since the bundle cannot
import them:

| `sdk.`               | What                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------- |
| `version`            | the runtime version, the one `manifest.sdk` was matched against                       |
| `z`                  | the runtime's zod, so the transport's settings validate as the hub's do               |
| `defineTransport`    | the contract the platform's own transports are written against                        |
| `openWebSocket`      | a WebSocket the hub keeps open: reconnection with a doubling pause, resets            |
| `openUdpSocket`      | a UDP socket the hub binds, joins to a multicast group, and closes with the vendor    |
| `openMqtt`           | an MQTT session with a client certificate, for a vendor's own broker                  |
| `openModbus`         | a Modbus session through the hub's one connection to a server, closed with the vendor |
| `openSerial`         | a serial port a device of the vendor holds, through the Serial broker                 |
| `bluetooth.scanner`  | a Bluetooth proxy's channel to the Bluetooth broker: what it hears, and its links     |
| `defineStreamSource` | the contract a camera's stream source is written against                              |
| `openRtsp`           | an RTSP(S) session over TCP, yielding a camera's H.264 as it comes                    |
| `platform.mqtt`      | the house's MQTT broker the hub runs, with the hub's username; null if it cannot      |
| `platform.container` | `(id) => { url } \| null`: where one of the vendor's own containers serves its page   |
| `defineAccount`      | the contract an account's sign-in module is written against                           |
| `defineConnection`   | the contract a connection's identify module is written against                        |
| `codecs.lzma`        | unpacks an LZMA stream in the alone format, as some clouds pack maps                  |
| `codecs.infrared`    | infrared and radio codes: Broadlink, Pronto, raw timings, Flipper `.ir`, protocols    |
| `images.png`         | encodes a picture of a palette as a PNG, for an image entity                          |
| `logger`             | the hub's logger, for what happens outside a connection                               |

`openWebSocket` also takes `headers` - sent on every handshake and never logged, or a
function called before each attempt, for a token that expires - `ping: { everyMs, timeoutMs }`,
which drops and reopens a socket whose peer stopped answering, and `tls: { rejectUnauthorized }`;
and `onClose` is told the close code and, for a handshake the server refused, its HTTP `status`,
so a vendor whose credentials are turned down can close the socket and ask for a new sign-in
rather than retry for ever.

The transport it returns is the one the platform's `http` and `mqtt` are:
`sessionKey`, `connect`, `scan`, `probe`, and a `configSchema` for what the
connection's fields ask. `scan` and `probe` take a last argument, `{ account }`: the account
the configuration names, as `connect` is handed it in `context.account`. Its `id` must be `<vendor>/<name>`, or the loader refuses the vendor naming
both. It is **code**, so the vendor sits at the tier a code driver does - reviewed before a
catalogue carries it; `verifyVendor` is where the hub asks. Its types come from
`@nebulahome/integration-sdk`, and `pnpm typecheck` holds it to them.

## A device that plays a broker's role

A device of the vendor may work for one of the platform's brokers: an **IR blaster** sends the
codes of the remotes the Infrared broker keeps, a **Bluetooth proxy** listens for the Bluetooth
broker and, when its radio can, connects to devices for it. A declarative driver says so in its
profile, a code driver (`"kind": "code"`) in its `driver.json`, with the same fields; a driver of
any other kind cannot. The vendor's page shows the role:

```json
{
  "entities": [ … ],
  "infrared": { "signals": ["ir", "rf"], "receives": true },
  "bluetoothProxy": { "modes": ["passive", "active"] }
}
```

```json
{
  "id": "node",
  "name": "Node",
  "transport": "acme/api",
  "kind": "code",
  "entry": "./index.js",
  "options": "./options.json",
  "bluetoothProxy": { "modes": ["passive", "active"] }
}
```

The broker then sends the device **reserved ops** over its instance's own connection, as a command
would go: `connection.send({ deviceKey, op, args }, signal)`, `deviceKey` the instance's first bound
claim's and `signal` aborted at the op's timeout. The vendor's transport answers them in `send`:
it resolves with the answer, or throws an error whose message is a sentence the page shows. The
names are reserved - a vendor uses them for nothing else - and exported as `INFRARED_OPS`,
`BLUETOOTH_PROXY_OPS` and `BLUETOOTH_PROXY_GATT_OPS`, their arguments' types beside them:

```ts
send: async (request, signal) => {
  switch (request.op) {
    case BLUETOOTH_PROXY_OPS.state:
      return proxyState(request.deviceKey, signal); // BluetoothProxyState
    case BLUETOOTH_PROXY_OPS.filter:
      return forward(request.deviceKey, request.args as BluetoothProxyFilterArgs);
    // … the device's own requests
  }
},
```

**An IR blaster** declares `infrared: { signals: ["ir"] | ["ir", "rf"], receives }` - the signals it
sends, and whether it can learn. It is online while its instance is running. Codes cross the ops in
the platform's shape, `InfraredCode` - `{ signal, carrierHz, frequencyHz?, pulses, protocol? }`, the
pulses in microseconds, a mark then a space in turn, starting with a mark; an RF code's `carrierHz`
is 0 and its `frequencyHz` says the band - and the vendor converts to and from its own format with
`sdk.codecs.infrared`: `decodeBroadlink` / `encodeBroadlink`, `decodePronto` / `encodePronto`
(learned Pronto hex; `null` for RF), `decodeRawTimings` / `encodeRawTimings`, `parseFlipperIr` (a
Flipper Zero `.ir` file, its parsed and raw entries), `decodeInfraredProtocol`,
`encodeInfraredProtocol` and `withInfraredProtocol` (NEC and its extended form, Samsung32, Sony SIRC
12/15/20, RC5). A code that does not hold throws a `ValidationError`.

| Op                | Arguments               | The hub waits     | Answer                                                |
| ----------------- | ----------------------- | ----------------- | ----------------------------------------------------- |
| `infrared.send`   | `{ code }`              | 10 s              | resolve once sent                                     |
| `infrared.learn`  | `{ signal, timeoutMs }` | `timeoutMs` + 5 s | a code of that signal; reject when nothing came       |
| `infrared.sweep`  | `{ timeoutMs }`         | `timeoutMs` + 5 s | `{ frequencyHz }`, RF only, asked before an RF learn  |
| `infrared.cancel` | `{}`                    | 10 s              | stop the learn or sweep under way, which then rejects |

A learned code needs no protocol, nor an RF one its frequency: the hub adds what it recognises and
what the sweep found. A learn that rejects with an error named `TimeoutError` or `AbortError`, or
at or after `timeoutMs`, reads "Nothing reached the blaster in 30 s." on the page; any other shows
its message.

**A Bluetooth proxy** declares `bluetoothProxy: { modes }`, the scan modes its radio can run,
`passive` and `active`, each once. The owner does not choose one: the hub does. A proxy rests
passive when it can, and the hub asks it to scan actively only while the house needs more than
adverts - while somebody has Nearby open (every proxy), while a device is being added (the proxies
hearing it), and when a followed device's `activeEveryMinutes` falls due (the proxy hearing it
best).

| Op                        | Arguments                | The hub waits | Answer                                                    |
| ------------------------- | ------------------------ | ------------- | --------------------------------------------------------- |
| `bluetooth-proxy.state`   | `{}`                     | 10 s          | `BluetoothProxyState`; anything else counts as no answer  |
| `bluetooth-proxy.install` | `{ mode }`               | 60 s          | install the script, or update it, resting in that mode    |
| `bluetooth-proxy.remove`  | `{}`                     | 10 s          | stop the script and remove it; throw to refuse            |
| `bluetooth-proxy.filter`  | `{ addresses, active? }` | 10 s          | forward those addresses, scanning actively while `active` |

- `state` answers `{ eligible: true, installed, version?, shipped, running }` - the script on the
  device, the one the vendor ships now, whether it runs - or `{ eligible: false, reason, update? }`,
  the reason `gen1`, `battery`, `firmware`, `no-bluetooth` or `unsupported` - a model that cannot
  run the script, or whose radio is busy with something else - and `update` whether a firmware
  update the device offers would make it eligible. The hub asks it for the list of devices that could be
  proxies, when the device's scanner opens, and after an install, a second apart until it says
  `running`. The script is outdated when `version` and `shipped` are both strict semver and
  `version` is the lower, otherwise whenever they differ.
- `install` is also how the script is updated. `mode` is the one it rests in, which the hub picks:
  `passive` when the profile lists it, else `active`. A throw fails the job with its message.
- `filter` is `"all"` while somebody has Nearby open, otherwise the house's devices, those being
  added and those a rule recognises - upper case, sorted, 4096 at most. `active: true` asks it to
  scan actively until a filter says otherwise; absent or false, it goes back to the mode it rests
  in. A proxy whose profile does not list `active` is never asked. It comes at the hub's start,
  when the scanner opens, on every change and again every five minutes. Keep only the last one; a
  script that restarted forwards nothing, and rests, until it is told again.

What the proxy hears reaches the house through `sdk.bluetooth.scanner({ key, deviceKey })`: `key`
is the instance connection's key and `deviceKey` the device's on it, or the hub cannot tell which
proxy reports. Open it when the connection comes up, close it with the connection; opening it again
replaces the first. `report(adverts)` takes 1024 `BluetoothAdvertInput`s at most a call, each `{
address, addressType, rssi, name?, manufacturerData?, serviceData?, serviceUuids?, at }` - the
address in either case, `rssi` a whole number of dBm, the company ids in decimal, hex in either
case, a 128-bit UUID on the Bluetooth base shortened by the hub. One that does not hold is dropped.
`report([])` says the proxy is alive: report at least every two minutes, or it shows offline. A
device the owner did not make a proxy is not listened to.

**A proxy that connects** - one whose radio can hold links to devices, an ESPHome node with
`bluetooth_proxy: active: true` - says so in `state`: `connections: { free, limit }`. Absent, it
only listens and is never asked to connect. The hub decides everything else - which way a device is
reached, when to connect and when to let go, one request at a time per device - and the proxy
carries out what it is sent on its own radio:

| Op                           | Arguments                                                                     | Answer                                                      |
| ---------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `bluetooth-proxy.connect`    | `{ address, database? }`                                                      | `{ mtu?, database? }` once connected; throw when it cannot  |
| `bluetooth-proxy.disconnect` | `{ address }`                                                                 | null; never throws                                          |
| `bluetooth-proxy.read`       | `{ address, service, characteristic }`                                        | `{ data }`                                                  |
| `bluetooth-proxy.write`      | `{ address, service, characteristic, data, withResponse }`                    | null, once written                                          |
| `bluetooth-proxy.exchange`   | `{ address, service, characteristic, notify, data, withResponse, timeoutMs }` | `{ data }`, the first value `notify` notifies after writing |
| `bluetooth-proxy.notify`     | `{ address, service, characteristic, isOn }`                                  | null; each value then comes through `gatt`                  |

- `address` is upper case and carries no type: use the one the proxy last heard the address
  advertise with. Services and characteristics are UUIDs, as the driver asked them - 16-bit
  (`fee7`), 32-bit or 128-bit, lower case - for the proxy to find on the device; hex throughout. The
  types are `BluetoothProxyConnectArgs`, `BluetoothProxyLinkArgs` (disconnect),
  `BluetoothProxyReadArgs`, `BluetoothProxyWriteArgs`, `BluetoothProxyExchangeArgs` and
  `BluetoothProxyNotifyArgs`; `connect` answers a `BluetoothProxyConnectReply`.
- **The device's services** (`BluetoothGattDatabase`: services, their characteristics with their
  properties, and the descriptors, each with its handle): a `connect` without `database` searches
  them and answers with them; the hub remembers them for the device, whichever proxy reaches it.
  A `connect` with `database` connects without searching and finds characteristics among them.
  A proxy that cannot do without searching ignores them and answers with what it found. When
  they do not match the device - a characteristic not among them, a handle the device refuses -
  fail the request with an error whose `code` is `BLUETOOTH_GATT_STALE`: the hub forgets them and,
  when nothing was answered on the link yet, connects again searching and sends the request once
  more. The hub trusts them while the device's Database Hash (`2b2a`) reads the same at each
  connect, or 24 h for a device without one, and forgets them on any failure on such a link.
- The ops of a command go with its deadline - 10 s for the whole command, every step of a
  conversation included - as their `signal`: stop when it aborts. A `disconnect` the hub sends on
  its own, 5 s after a link's last request, has 10 s. After a `connect` that failed or ran out of
  time the hub sends `disconnect` too, in case the device connected after all.
- The hub connects only through a proxy that heard the device in the last five minutes and has a
  connection free, as it last said, one taken at once on each `connect`.
- What happens unasked goes through the scanner's `gatt(event)`, a `BluetoothProxyGattEventInput`:
  `{ kind: "notification", address, service, characteristic, data }` for each value of a
  characteristic turned on; `{ kind: "disconnected", address, reason? }` for a link lost - one for
  each link when the session with the device ends - which fails the requests waiting for it;
  `{ kind: "slots", free, limit }` whenever its free connections change, another client of the
  device taking one too. One that does not hold is dropped.

## A camera's picture

A camera's live picture is not state and goes through no transport: it is frames, for as long
as somebody watches, over a connection of its own. So a vendor with cameras ships a **stream
source** beside its transports - `"streams": [{ "name": "camera", "module": "./stream.js" }]` in
the connection that reaches the cameras, registered as `<vendor>/<name>` - and a profile's camera entity names it and says what
to read:

```json
{
  "domain": "camera",
  "key": "chamber_camera",
  "capabilities": { "camera": { "hasSnapshot": false, "hasStream": true } },
  "state": {
    "camera": {
      "isStreamAvailable": {
        "path": "ipcam.rtsp_url",
        "map": { "disable": false },
        "default": true
      }
    }
  },
  "stream": { "source": "bambulab/camera", "args": { "kind": "rtsp" } }
}
```

The module's default export takes the SDK and returns `sdk.defineStreamSource({ id,
configSchema, open })`. `open(config, args, sink, signal)` is handed the instance's transport
settings, secrets opened, and the profile's `args`; it says once what the stream carries -
`sink.describe({ kind: "jpeg" })` or `{ kind: "h264", codec: "avc1.640028" }` - then hands
over each frame with `sink.frame({ data, isKey, timestampUs })`: a JPEG, or an H.264 access unit
in Annex B with its parameter sets before a key frame. `sdk.openRtsp` does the RTSP for a camera
that speaks it. Nothing is decoded or transcoded on the hub: the frames go to the browser, which
decodes them (WebCodecs for H.264), and a stream runs only while a viewer keeps asking for it.

## A picture that changes

A robot's map, a printer's plate: a picture the device's state carries, drawn again
when it changes. A profile's `image` entity says where in the payload it is and what it is:

```json
{
  "domain": "image",
  "key": "map",
  "capabilities": { "image": {} },
  "state": {},
  "image": {
    "path": "mapSvg",
    "contentType": "image/svg+xml",
    "encoding": "utf8",
    "minIntervalMs": 5000
  }
}
```

`contentType` is `image/svg+xml`, `image/png` or `image/jpeg`; `encoding` is `utf8` for an SVG's
text or `base64` for bytes. The hub keeps the picture in memory - at most 700 KB - and publishes
only which one it is, `{ contentType, revision }`, the revision a digest of the bytes, at most
every `minIntervalMs` (2 s when not said) however often the payload changes. The interface reads
the bytes from `GET /api/v1/entities/:id/image`, and draws them again when the revision moves. A
picture's changes are not written to the state history.

An SVG is shown in an `<img>`: nothing in it runs, and nothing outside it is fetched - a raster
goes in as a `data:` URI. `sdk.images.png` makes one out of cells and a palette, and
`sdk.codecs.lzma` unpacks what a cloud packed; ECOVACS's `src/cloud/map.ts` does both.

**A command may be several messages.** On the `mqtt` transport, `"payloads": [ … ]` in place of
`"payload"` publishes each in order on the one topic - a device whose one switch is two nodes to
its firmware, like a Bambu H2's two chamber lights, is switched by one command.

## A device's past

A device that can tell its past numeric readings - prices already published, a meter's stored
records - hands them over when it is added, so its charts do not start empty. A code driver says
how, with `history`:

```ts
history: {
  days: 7,
  request: (range, context) => ({
    deviceKey: context.claim.deviceKey,
    op: 'history',
    args: { from: range.from, to: range.to },
  }),
  toReadings: (answer, context) => [
    { entityId: context.entities.get('price_hourly')!, readings: [{ at: '2026-11-02T13:00:00.000Z', value: 0.21 }] },
  ],
},
```

Right after the device's entities are registered for the first time - the device added by hand
or adopted from those found - the hub sends `request` once through the transport, as it sends a
command - so the transport's `send` answers the op - with `range.to` the moment it asks and
`range.from` `days` before it. What `toReadings` reads from the answer goes into those entities'
history, never into their state: the current value, the state history and the automations see
nothing of it. The charts show it as the hub's summaries catch up: by minute within minutes, by
hour within the hour, by day - the longest spans - within a day.

- At most 7 days: bringing the hub's summaries up to date over the stretch an import covers
  recomputes them for the whole house, not the device alone, and takes longer the further back
  it goes - minutes on small hardware for four weeks.
- Left out: readings of an entity that is not a numeric sensor (`sensor_numeric`), is linked to
  another or was registered before; a reading whose `at` is not ISO 8601 with its zone or whose
  value is not a finite number; one at or after its entity was registered, or older than 7 days.
- It is asked once. A device that was not reachable then, or a hub that stopped meanwhile, does
  not ask again, and a device set up differently later does not either. Stopping the device
  stops the import.

`driverHarness(...).importHistory(range, answer)` gives the request and the readings, to test both.
