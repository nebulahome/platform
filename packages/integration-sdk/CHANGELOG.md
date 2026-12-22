# @nebulahome/integration-sdk

The SDK's version is the version of the integration contract the platform implements: a minor
version adds to the contract, a major one breaks it, and a patch leaves it as it is.

## 2.3.0

All of it is optional: a bundle built before loads as it is. One that uses it needs a platform that
has 2.3.0, and says so in its manifest (`"sdk": "^2.3.0"`).

- **`Loading`** in `/components` (interface contract 2.3): content being read for the first time, the
  way the whole interface waits. The Nebula mark turns in the place the content will take, after
  200 ms, so what answers quickly does not flash. `size` is `'page'`, `'panel'` (the default) or
  `'line'`; `label` says what is read, only when that is worth knowing. Use it while a hook says
  `isLoading`; for something being done, `isBusy` on the control.
- **Seen without a rebuild:** the mark a busy `Button` shows is now the interface's one arrow.

## 2.2.0

All of it is optional: a bundle built before loads as it is. One that uses it needs a platform that
has 2.2.0, and says so in its manifest (`"sdk": "^2.2.0"`).

- **`display` on an entity:** `{ unit?, decimals? }` has its number shown that way, where the usual unit
  or decimals of its class would mislead: `{ unit: 'V', decimals: 3 }` for a battery cell. The unit is
  its own or any of its class that converts: `validate` refuses another in a profile, and a code
  driver's is left out. The owner can still choose another, in the settings of the entity. A device
  already in the house keeps what it was registered with until it is identified again.
- **`displayPrecision`** counts only for a number without a class: the platform has the decimals of
  every class, so the same quantity reads the same whoever reports it. Use `display` to insist.
- **`useFormatReading()`** in `/ui` (interface contract 2.2): writes a reading as the whole interface
  does - `format(entity).text` is `1.5 GB` - in the closest unit, or what its owner chose, and in the
  units of the house. `format.change(entity, delta)` writes a difference, which a temperature needs.
  `EntityView.unitOfMeasurement` stays the stored unit, to compute with.
- **Fixed:** `EntityView.displayPrecision` was always null.

## 2.1.0

All of it is optional: a bundle built before loads as it is. One that uses it needs a platform that
has 2.1.0, and says so in its manifest (`"sdk": "^2.1.0"`).

- **A device's parts:** a `device` connection may have `children`, as a gateway does: the channels of
  a relay, each a device of its own added by itself under the device it is part of. The connection
  stays a device's - adding one that has no parts is as it was.
- **`children.drivers`:** the drivers that are the children's alone, on a `device` or a `gateway`
  connection. They are not proposed for what the connection itself finds, nor offered as a model to
  pick, and `context.gateways()` lists the devices without their children. Two drivers sharing a
  code stay possible beside them, as long as the connection probes.
- **`context.gateways()`** (`GatewayHandle`, now exported) says each one's `driverId` and the `name` its owner gave it, to know what
  its children can be and name them after it.
- **Parts follow their device:** a child at its parent's address, through the same connection, takes
  the parent's new address and credentials when the owner changes them. A parent that is removed
  takes its children with it, and they are not added back.

## 2.0.1

A patch that adds to the contract, an exception to the rule above. All of it is optional: a bundle
built before loads as it is, and one that uses it loads on a platform that has 2.0.0, which does not
show the buttons.

- **Actions on a question:** an `ask` step - an account module's or an identify module's - may carry
  `actions`, up to three `{ id, label }`, drawn as buttons under its fields: have another code sent.
  One pressed comes to `answer(pending, answers, context)` as `context.action`, with `answers` empty,
  and the fields are not checked. `ModuleAnswerContext` types the context.

## 2.0.0

Breaking: the vendor directory has a new layout, and a 1.x bundle does not load. Build it again
with this SDK after moving its files (FILES.md says each in full).

- **Connections:** `connections/<id>/connection.json` is one way the vendor's devices are reached -
  `device`, `gateway`, `service`, `cloud` or `broker` (Matter, Bluetooth, Modbus, MQTT, serial,
  infrared) - with what adding a device asks (`fields`), how its devices are found (`find`) and
  recognised (`identify`: `probe`, `match`, `identity` and the new `ask`, or a module), who adds
  them (`adopt`) and the transports and streams that carry them, the vendor's own declared there as
  `{ name, module, wires? }`. A driver belongs to every connection that lists its transport.
- **Removed:** `discovery.json` (now each connection's `find` and `identify`, a broker's `match`),
  the vendor's and the drivers' `setup.json` (now a connection's `fields`, `settings.json` and a
  driver's `options.json`), and the manifest's `transports`, `streams`, `account` and `setup`.
  `settings.json` and `account.json` are found by their names. `twinsPrefer` lists connection ids.
- **A profile's `discovery` block is gone** (`scan`, `probe`, `claim`, `identity`), and a profile
  that still has one is refused. The connection recognises the device (`identify`, `find`) and the
  driver's `modelCodes` choose a declarative driver, and its new `match` (conditions on the probe's
  answer) tells apart two that share a code; a code no driver maps goes to a declarative driver
  only by its `match`, or as its connection's only driver.
  A declarative driver's device is claimed through its connection - the probe's answer, or the
  device a module answered with, is its descriptor, and `describe` takes the name, model, firmware,
  MAC, serial, hardware version and parent from what the connection's `identity` read (`Claim.identity`,
  `ClaimIdentity`; `Integration.bindsThroughConnection`). `identify.identity.parent` and
  `ConnectionDevice.parent` say the device it is reached through or part of; `hwVersion` and `manufacturer` join both. Code drivers keep
  their own `discovery` and `claim`.
- **Heard devices:** an mDNS source of `find` may read its announcements with an `identity` of its
  own, proposed without a probe (an ESPHome node, a Nanoleaf before its token); heard without a
  probe, a code no driver maps goes to the connection's only driver. `identify()` reads the same.
- **Gateway children and accounts:** a children listener gets `context.gateways()` (each gateway in
  the house, `{ externalId, config }`, secrets opened) and a sighting may carry `secrets`, sealed
  into the child's configuration and never listed; a module's `values` are always sealed;
  `account.json` takes standard fields; a device added with an account has it as `account` in its
  configuration; `driverHarness` adds a `service` connection's device with the id it is given.
- **Connection modules:** `defineConnectionModule` types an identify module,
  `sdk.defineConnection({ identify, answer, poll? })`, answering `ask`, `link`, `connected` (the
  devices, with `externalId` and `modelCode`) or `failed`. New types: `ConnectionModule`,
  `ConnectionFactory`, `ConnectionModuleStep`, `ConnectionDevice`, `ConnectionStepContext`,
  `ModuleAskStep`, `ModuleLinkStep`.
- **Entity keys:** an entity has a `key`, an optional `index` (1-999) and `renamedFrom`, in place of
  `objectId` and `link.key`; a key appears once without an index or repeats with distinct indexes.
  `MappingContext.entities` is `get(key, index?)` (`EntityLookup`, `EntityPlace`). The build writes
  `keys.lock.json` with every key a driver declares, and a declarative driver's `keys.ts`; a code
  driver writes its own `keys.ts`. `validate` refuses a key of the lock a driver dropped unless an
  entity is `renamedFrom` it.
- **Fields:** standard fields by `use` (`host`, `port`, `username`, `password`, `token`, `apiKey`,
  `serial`, `unitId`, `latitude`, `longitude`), `fromAccount`, and `device` options for cards.
- **Cards:** `cards/<id>/card.json` declares a dashboard card and `card.tsx` its component,
  written with the new entry points `@nebulahome/integration-sdk/ui` (the hooks the interface
  lends, `useDevice` among them, and `CardProps`) and `/components` (its design system), the same
  a package's interface uses. `build` writes the cards for the browser into `dist/<vendor>/ui/` -
  `index.js`, `chunks/`, `index.css` scoped to the vendor's cards - running Vite and Tailwind
  itself, with the catalogues of `locales/`, which are no longer copied; `/styles.css` holds the
  interface's tokens for a card's stylesheet to `@reference`. `validate` checks that `card.tsx`
  default-exports the component and that the catalogues hold; a card may not import
  `@nebulahome/package-sdk` or `/testing`.
- **validate** says what a connection of its kind or a field gets wrong, rather than "Invalid
  input", and checks the account a connection leans on, a gateway's pairing keys, and each card's
  code and device options.
- **Tests:** `loadIntegration()`'s `connect(values, { connection, answer, answers, polls })` runs a
  connection's pairing flow and returns its steps; the `identify*` helpers take the connection to
  read. `driverHarness` claims a declarative driver's device through its connection, as the hub
  does, and takes `connection`, `isChild` and `vendor` to say which.
- **Schemas:** `manifest`, `settings`, `account`, `connection`, `driver`, `options`, `profile`,
  `card` and `modbus-template`; `discovery` and `setup` are gone.

## 1.18.0

- **A judge of who adds each device:** `discovery.json`'s `adopt` also takes
  `{ "module": "./adopt.js" }`, a module typed with `defineAdoptionModule` whose
  `judge(sighting, signal)` answers `{ adopt: 'owner' }` or `{ adopt: 'automatic', config? }` for
  every sighting that matches, before it is proposed. An automatic one is added at once with
  `config` - fields of the driver's setup, secrets stored sealed - merged over the sighting's own;
  `config` is never listed with the found device. A judge that fails counts as `owner` and is asked
  again soon. The vendor's page keeps **Add device** and the Found tab. New types: `AdoptionJudge`,
  `AdoptionJudgeFactory`, `AdoptionVerdict`.
- **The vendor's own containers:** `sdk.platform.container(id)` says where one of the containers
  the vendor's manifest declares serves its page - `{ url }`, or null while it is not running. Only
  a container with `ingress` answers. `fakeSdk({ platform })` takes the members it needs, and
  answers null for `container` when not said.

## 1.17.0

- **The state a command's answers say:** a code driver's new `fromAnswer(target, step, context)`
  reads what an answer to one of a command's requests says of the device - a plug that answers
  "on", a Bluetooth device asked for its info right after the action - and returns reports as
  `toState` does. The hub calls it on each answer before `continueCommand`, publishes the reports
  and keeps them as the entities' last state; a throw is logged and the command goes on.
  `driverHarness(...).converse()` returns the reports too, as `states` on the requests, and keeps
  them as each entity's last state.
- **A device's services, remembered:** `bluetooth-proxy.connect` takes `{ address, database? }`
  (`BluetoothProxyConnectArgs`) and answers `{ mtu?, database? }` (`BluetoothProxyConnectReply`).
  A proxy answers with the services it searched (`BluetoothGattDatabase`); the hub remembers them
  for the device and hands them to the next `connect`, through any proxy, which then skips the
  search. A proxy fails a request with the `code` `BLUETOOTH_GATT_STALE` when they do not match
  the device. They are trusted while the device's Database Hash reads the same, or 24 h without
  one. A proxy that ignores `database` keeps working as before.
- A Bluetooth driver's `activeEveryMinutes` refresh scans actively for a fixed 5 s, no longer
  until the device is heard again (30 s at most): the first advert heard may be a passive one, and
  the scan response comes after it.

## 1.16.0

- **Bluetooth connections through a proxy:** a proxy whose radio can hold links says so in
  `bluetooth-proxy.state` with `connections: { free, limit }`, and the hub then sends it the
  reserved `BLUETOOTH_PROXY_GATT_OPS` - `bluetooth-proxy.connect`, `disconnect`, `read`, `write`,
  `exchange` and `notify`, by address and UUID, typed `BluetoothProxyLinkArgs`,
  `BluetoothProxyReadArgs`, `BluetoothProxyWriteArgs`, `BluetoothProxyExchangeArgs` and
  `BluetoothProxyNotifyArgs` - to reach a device its drivers ask for. The proxy reports what
  happens unasked through its scanner's new `gatt(event)`: a notification, a link lost, its free
  connections (`BluetoothProxyGattEventInput`); the fake SDK keeps them as `gattEvents`. The hub
  picks the way - the server's adapter when it hears the device at -85 dBm or better, else the
  proxy that hears it best with a connection free - keeps a link 5 s after its last request, sends
  a device one request at a time, and gives a command to a Bluetooth device 10 s. A device's
  driver changes nothing.

## 1.15.0

- **Broker roles for code drivers:** a `kind: "code"` driver may say `bluetoothProxy` and
  `infrared` in its `driver.json`, as a declarative profile does, for a device whose entities are
  known only at runtime. A driver of any other kind is refused when it names them.
- **A text the house may write:** `sensor_text` takes `set_value` (`{ value }`, up to 512
  characters), and its params say `canSet` (read only without it), `minLength`, `maxLength`, a
  `pattern` the whole text must match and `isPassword` (masked in the interface and in history).
  No new domain: it stays a `sensor`.
- **Events:** the `event` domain in `ENTITY_DOMAINS` and the read-only `event` capability in
  `CAPABILITIES`: its state `{ eventType, at }` (the last event's type and the moment it came,
  ISO 8601 with its offset, both null before the first), its params `{ eventTypes }`. Report each
  occurrence with a fresh `at`; an automation's event trigger fires on each one.

## 1.14.0

- **The house's calendars:** the read-only `calendar` capability in `CAPABILITIES` and the state
  schemas (on while one of its events is, the current and the next event, whether its source is
  stale), and the `calendar` domain in `ENTITY_DOMAINS`. The platform makes these entities, one per
  calendar: a profile's entity and a setup's entity field do not take the domain.

## 1.13.0

- **A container's own page, through the platform:** a container in `manifest.json` may say
  `ingress: { "port": … }` - a number, or `{setup.<key>}` - for the web page it serves. The
  platform serves it to the house's users at `/api/ingress/<container>/`, to one who may configure
  the integration (`integration:read` and `integration:configure`), and never publishes the port;
  the integration's page gets a **Web page** button. The page shares the platform's origin: it
  works under that path with relative links, or reads the path from `X-Forwarded-Prefix` /
  `X-Ingress-Path`. One container of a manifest at most.
- A container with `ingress` runs on the containers' network even when the platform is on the
  host's. One that must hear the house's multicast (mDNS, SSDP) says `hostNetwork: true` and keeps
  the host's network, and its page must then listen on `{platform.ingress.host}` (`127.0.0.1`
  there, `0.0.0.0` on the containers' network), or the whole network reaches it past the
  platform. A manifest that says `ingress` does not load on a platform older than 1.13.0.

## 1.12.0

- **A device part of another:** a profile's `identity` takes `parent`, the path to the `externalId`
  of the device this one is part of (the inverter an EPS output belongs to), and a code driver's
  `DeviceDescriptor` takes `parentExternalId`. Same vendor, one level. The house shows the part
  under its parent on the vendor's page and on both devices' pages, gives it the parent's room when
  it has none, and removes it with the parent. A profile that says `parent` does not load on a
  platform older than 1.12.0.

## 1.11.1

- **Entities disabled at first:** a profile's entity, and a code driver's `EntityDescriptor`,
  may say `isEnabledByDefault: false` - a diagnostic, a raw register, a firmware version. It is
  created disabled, left out of pickers and of history until the owner enables it; the owner's
  choice is kept whenever the device registers again.

## 1.11.0

- **A time the device keeps:** the `time` domain, an entity being one of three capabilities -
  `time_of_day` (`HH:MM` or `HH:MM:SS`, 24 hours, the house's clock: a wake-up time, the start of a
  charging window), `date` (`YYYY-MM-DD`) or `datetime` (ISO 8601 with its offset). Each reports
  `{ value }`, null until the device says, and takes `set_value` with a value in the same form. Its
  params say whether the house may set it (`canSet`, false by default: read only), the steps in
  seconds (`step`, 60 by default; not for a `date`) and the earliest and latest it takes (`min`,
  `max`); `core` refuses a value outside them, off a step, or sent to one that cannot be set. A
  profile maps it as any other field - `"state": { "time_of_day": { "value": "values.start" } }`,
  `"commands": { "time_of_day.set_value": … }` - and the value must arrive in its form already.
  A moment measured rather than kept stays a sensor with the `timestamp` class.

## 1.10.2

- `history` reaches 7 days back at most, no longer 28: bringing the hub's summaries up to date over
  the stretch an import covers recomputes them for the whole house, about four times longer for
  four weeks than for one, and minutes on small hardware.

## 1.10.1

The documentation of `history` says what the hub does.

- The past is asked for once the device's entities are first registered, whether the device was
  added by hand or adopted from those found, and only for those entities.
- `range.to` is when the hub asks; readings are kept back to 28 days whatever `days` says, and a
  reading whose time has no zone, or whose value is not a finite number, is left out alone.

## 1.10.0

A device's past readings, imported when it is added.

- A code driver's `history` says how far back a device can tell its numeric readings (at most 28
  days), the request asking for them, and how its answer reads as readings per entity. The hub
  asks once, right after the device is first added, and writes the readings into the entities'
  history and the charts' summaries, leaving their state alone.
- `driverHarness(...).importHistory(range, answer)` tests it.

Also in the contract since 1.9.0:

- The capabilities `effect`, `fan` and `location`, and the domains `fan`, `device_tracker` and
  `geo_location`.
- `entity` and `icon` fields in `setup.json`: pick one of the house's entities, or an icon.

## 1.9.0

A device whose entities depend on how it is set up.

- A code driver's `deviceInfo` may say `descriptor`: what the device is now - the claim's own
  descriptor while it still is that, a new one once it was set up differently (a Bot switched from
  press to switch mode in its vendor's app). When the device still says the new one thirty seconds
  later, the hub describes it again from it: an entity described both times stays with its
  history, one no longer described is removed with its history, one described only now is added.
  The device's Activity says so, and the readings of a linked device are linked again.

## 1.8.0

One device reached more than one way.

- The twins of a vendor - its devices on different transports with the same `mac` or serial - link
  their entities of the same `link.key` and domain when the owner links them, whichever ways they
  are; until now an entity was linked by key only to a Matter one.
- `manifest.json` may say `twinsPrefer`: transports in order, the first the linked device is read
  and commanded through while it answers - `["matter", "bluetooth", "acme/cloud"]`.
- A command on a linked entity that cannot reach the device one way - its transport down, the
  device out of reach - goes the next way. One that timed out is not sent again: it may have been
  done.
- The `bluetooth` transport answers `gatt.exchange`: a write, then the first notification on
  another characteristic, for devices that answer each command.
- A code driver's `continueCommand(target, step, context)` carries a command through a
  conversation with the device: handed each answer (`CommandStep`), it returns the next request, or
  null when done; at most 8 steps in the command's one deadline. `driverHarness(...).converse()`
  plays one against answers a test gives.
- `discovery.json` `bluetooth` may list up to four rule sets, the first that holds read; a model may
  be some bytes of the advertisement's data - `{ "path", "bytes": [start, length], "mask" }` - and
  of several places for it the first that reads a code the drivers map is the model.

## 1.7.0

Bluetooth proxies scan as the hub decides.

- The owner no longer picks a proxy's scan mode. `bluetooth-proxy.install`'s `mode` is the one the
  proxy rests in, which the hub picks: `passive` when the profile lists it, else `active`.
- `bluetooth-proxy.filter` carries `active`: the hub asks a proxy to scan actively while somebody
  has Nearby open, while a device it hears is being added, and when a followed device's refresh
  falls due; absent or false, the proxy goes back to rest.
- A Bluetooth driver's `follow` subscription may say `activeEveryMinutes` (1 to 1440): every so
  often the proxy hearing the device best scans actively until it hears it again, 30 s at most, for
  what the device says only in a scan response.
- `bluetooth-proxy.state` may answer the reason `unsupported`: a model that cannot run the script,
  or whose radio is busy with something else.

## 1.6.1

- `sdk.codecs.infrared`: a Broadlink tick is 8192/269 µs, about 30.45 µs, as measured against real
  firmware (broadlink-async), not 32.84 µs. Codes imported from other formats went out about 7 %
  short; a code learned and sent again by the same Broadlink was right either way.
  `BROADLINK_TICK_US` says the new value.

## 1.6.0

Serial ports, Bluetooth, IR blasters and Bluetooth proxies.

- A driver may be `"kind": "serial"`: code on a transport of the vendor's own, with a `serial`
  block saying how its port is spoken (`{ "baudRate": 2400 }`, 8N1 unless said). Adding a device
  asks for the port, and `sdk.openSerial(portId, line)` opens it through the platform's Serial
  broker, which gives every port one holder.
- A driver may be `"kind": "bluetooth"`: code on the platform's `bluetooth` transport, its devices
  the addresses the house hears, added from the Bluetooth broker's Found or Nearby; its requests
  are GATT on the server's own adapter (`BLUETOOTH_GATT_OPS`).
- `discovery.json` may say which serial ports (`serial`, rules on the USB adapter's strings) and
  which Bluetooth devices (`bluetooth`, rules on an advertisement) are the vendor's; `listen` may
  then be left out.
- A declarative profile may say its device is an IR blaster (`infrared: { signals, receives }`) or
  a Bluetooth proxy (`bluetoothProxy: { modes }`), and the vendor's transport then answers the
  reserved ops the brokers send over the device's connection: `INFRARED_OPS` and
  `BLUETOOTH_PROXY_OPS`, exported with their arguments' and answers' types.
- `sdk.bluetooth.scanner({ key, deviceKey })` is a proxy's channel to the Bluetooth broker for the
  advertisements it hears, and `sdk.codecs.infrared` is the platform's infrared codec: Broadlink,
  Pronto, raw timings, Flipper Zero `.ir` files, and NEC, Samsung32, Sony SIRC and RC5.
- `identifySerial` and `identifyBluetooth` in `@nebulahome/integration-sdk/testing` say what the
  vendor's rules take; `createFakeSdk()` opens serial ports a test feeds and reads
  (`serialPorts`), keeps what a proxy's scanner reports (`bluetoothScanners`) and hands over the
  real infrared codec.

## 1.5.0

A Modbus template's entities say their icon, and its units are the platform's.

- An entity of a Modbus template may name its `icon`, a catalogue icon id; the domain's is used
  when it does not.
- A read's `unit` must be one the platform knows - a unit of one of its sensor classes (`W`,
  `kWh`, `°C`) - and a template with another is refused when it is checked.

## 1.4.0

The house's Modbus client is the platform's.

- The platform runs the house's Modbus TCP client in the hub, the way it runs the MQTT broker:
  one connection per server, one request at a time, shared by everything in the hub that speaks
  Modbus - over MBAP, or RTU frames a transparent RS485 adapter carries over TCP.
- A driver may run on the platform's `modbus` transport with `"kind": "modbus"` and a `template`:
  the platform reads the device through the template - each entity's capabilities mapped to the
  register it is read from (functions 01-04) and the command it is written with (05, 06, 15, 16) -
  with neither a profile nor code. The template is the one the owner writes on the Brokers page,
  and the integration's show there, read-only, for the owner to duplicate.
- `discovery.json` may say which of the Modbus servers the network search finds are the vendor's,
  in a `modbus` block: the values to read - registers, as a template reads them - and conditions on
  `values.<name>`; `listen` may then be left out. The platform recognises no server on its own.
- `sdk.openModbus({ host, port, framing })` opens a session through the hub's one connection to a
  server, for a transport of the vendor's own: its requests wait their turn with the platform's,
  so a gateway that takes one client at a time is never asked twice at once.
- `identifyModbus(vendor, identity)` in `@nebulahome/integration-sdk/testing` says whether the
  vendor's `modbus` rules take a server, and `schemas/modbus-template.schema.json` checks a
  template in the editor.

## 1.3.0

The house's MQTT broker is the platform's.

- The platform runs the house's MQTT broker in the hub, the way it runs the Matter fabric:
  `requires: { "services": ["mqtt-broker"] }` is always met, and `sdk.platform.mqtt` is the hub's
  own username on it.
- A driver may run on the platform's `mqtt-house` transport with `"kind": "mqtt"`: the platform's
  MQTT mapping is its driver, with neither a profile nor code, for the devices that announce
  themselves on the broker the way the MQTT discovery convention says, and those the owner maps
  by hand.
- `discovery.json` may say which of those devices are the vendor's, in an `mqtt` block of
  conditions on who each says it is - `manufacturer`, `model`, `originName` and the rest; `listen`
  may then be left out.
- `identifyMqtt(vendor, identity)` in `@nebulahome/integration-sdk/testing` says whether the
  vendor's `mqtt` rules take such a device, and as which driver and model.

## 1.2.0

One device reached two ways.

- The manifest may say what makes two of the vendor's devices one, `"twins": ["mac"]` (or
  `["mac", "serial"]`): a device added over the vendor's own transport and again through the
  Matter broker is then offered to the owner to link, and becomes one device with two ways in.
- A profile's `identity` and `discovery.json`'s `identity` take `mac` and `serialNumber`, written
  any way the device writes them; `discovery.json`'s `identity` also takes `auth`, where the device
  says it is behind a password, which its row on the Found tab shows.
- An entity of a profile may carry `link`: its key in the transport's terms (`"switch:0"`), shown
  beside the transport's name, and where the same reading sits in Matter
  (`{ "endpoint": 1, "cluster": 6, "attribute": 0 }`), which links the two at once when the device
  is linked.

## 1.1.0

Matter, and a wider grammar for conditions.

- A driver may run on the platform's `matter` transport with `"kind": "matter"`: the platform's
  Matter mapping is its driver, with neither a profile nor code.
- `discovery.json` may say which of the house's Matter devices are the vendor's, in a `matter`
  block of conditions on who each device says it is; `listen` may then be left out.
- Conditions, in claims and in `discovery.json`, take `endsWith`, `contains` (a part of a text, or
  an item of a list) and `min` / `max` (a number in a range) beside `equals`, `exists`, `oneOf`
  and `startsWith`.
- `identifyMatter(vendor, identity)` in `@nebulahome/integration-sdk/testing` says whether the
  vendor's `matter` rules take a Matter device, and as which driver and model.

## 1.0.0

The first public release.

- `nebulahome-integration validate`, `build` and `pack`: check `src/` the way the hub reads a
  bundle, build it into `dist/<vendor>/` with its code bundled and the manifest's `version` and
  `sdk` written in, and pack it into the `<vendor>-<version>.tgz` a GitHub release carries.
- `defineTransportModule`, `defineDriverModule`, `defineDiscoveryModule`, `defineAccountModule`
  and `defineStreamModule`, which type a bundle's modules, and the types of the contract they are
  written against.
- `@nebulahome/integration-sdk/testing`: `loadIntegration`, `driverHarness`, `identify` and
  `createFakeSdk`, to test a bundle as the hub runs it.
- `@nebulahome/integration-sdk/schemas/*`: the JSON schemas of `manifest.json`, `driver.json`,
  `setup.json`, `profile.json`, `discovery.json` and `account.json`.
