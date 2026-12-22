# @nebulahome/package-sdk

The SDK's version is the version of the package API the platform implements: a minor version adds
to it, a major one breaks it, and a patch leaves it as it is.

## 2.2.0

All of it is optional: a package built before loads as it is. One that uses it needs a platform that
has 2.2.0, and says so in its manifest (`"sdk": "^2.2.0"`).

- **`Loading`** in `/components` (interface contract 2.3): content being read for the first time, the
  way the whole interface waits. The Nebula mark turns in the place the content will take, after
  200 ms, so what answers quickly does not flash. `size` is `'page'`, `'panel'` (the default) or
  `'line'`; `label` says what is read, only when that is worth knowing. Use it while a hook says
  `isLoading`; for something being done, `isBusy` on the control.
- **Seen without a rebuild:** the mark a busy `Button` shows is now the interface's one arrow.

## 2.1.0

All of it is optional: a package built before loads as it is. One that uses it needs a platform that
has 2.1.0, and says so in its manifest (`"sdk": "^2.1.0"`).

- **`display` on an entity:** `{ unit?, decimals? }` has its number shown that way, where the usual unit
  or decimals of its class would mislead: `{ unit: 'V', decimals: 3 }` for a battery cell. The unit is
  its own or any of its class that converts; another is left out, with a warning in the log. The owner
  can still choose another, in the settings of the entity.
- **`displayPrecision`** counts only for a number without a class: the platform has the decimals of
  every class, so the same quantity reads the same whoever reports it. Use `display` to insist.
- **`useFormatReading()`** in `/ui` (interface contract 2.2): writes a reading as the whole interface
  does - `format(entity).text` is `1.5 GB` - in the closest unit, or what its owner chose, and in the
  units of the house. `format.change(entity, delta)` writes a difference, which a temperature needs.
  `EntityView.unitOfMeasurement` stays the stored unit, to compute with.
- **Fixed:** `EntityView.displayPrecision` was always null.

## 2.0.0

Breaking: a package built with 1.x is refused by a platform that implements 2.x, and is built
again with 2.0. The platform implements 2.x only.

- **The interface contract:** the hooks, links and components every extension draws with are now
  shared with the integration SDK's cards, versioned on their own as the interface contract
  (`2.0`), and lent under `@nebulahome/ui/hooks@2` and `@nebulahome/ui/components@2`; the
  package's own part of `/ui` under `@nebulahome/package-sdk/ui@2`. `globalThis.__nebula` says
  `contract` (it said `sdk`), and the built entry says the `contract` it needs (it said `sdk`). A
  member the interface lacks says `<name> needs a newer NebulaHome interface (contract <since>;
this one implements <version>)`. Every member is since 2.0.
- **Cards:** `CardProps.packageId` is gone; `CardProps.source` says whose card it is,
  `{ kind: 'package', id }`. `PageProps`, `BackgroundProps` and `EntityViewProps` lose
  `packageId` too: `usePackage()` says it.
- **Devices:** `useDevice(deviceId)` in `/ui` → `DeviceView | undefined` (`id`, `name`, `icon`,
  `areaId`, `vendorId`, `driverId`, `model`, `isAvailable`, `entity(key, index?)`,
  `entities(key)`); `field.device({ label, vendor?, drivers?, models? })` for a card's options,
  never the settings; `DeviceField` in `/components`.
- **Entities:** `EntityView` gains `key` and `index`, what it is on its device. `field.entity`,
  `EntityField` and `EntityPicker` take `capabilities`: only entities with every one of them.
- **Links:** `PlatformTarget` in `/ui` keeps `{ kind: 'package' }`; the shared one has no package
  case. `UiHost` is gone: the interface implements `UiHooksHost` (the shared hooks) and
  `PackageUiHost` (the package's own).
- **The build:** an extension's element is marked `data-nebula-extension="package:<id>"` (it was
  `data-nebula-package="<id>"`), and the stylesheet is scoped to it. `nebula()` returns two
  plugins, the server's and the interface's; `plugins: [react(), tailwindcss(), nebula()]` is
  written as before.

## 1.18.0

- **Page presence:** the server hears which of its interfaces are open. A page is one open
  interface in one tab - its page, a card, its background, a floating window.
  - `ctx.live.onPresence(handler)` → `Unsubscribe`: the handler hears `PagePresence`
    (`{ pageId, state, caller }`, `state` being `open` or `closed`), `closed` as soon as the page
    unmounts or its socket closes. The pages open when it subscribes are told at once as `open`,
    and the platform says them again to a process that (re)starts. Optional in `ServerContext['live']`: absent on an older platform, so a package
    checks `typeof ctx.live.onPresence === 'function'`.
  - `LiveCall.pageId`: the page a live message came from.
  - `usePageId()` in `/ui`: the id the server sees for this interface; `''` on an older interface.
  - `/testing`: `setPresence(pageId, state, caller?)`, and `sendLive` takes a `pageId`.

## 1.17.0

- **The page contract:** what a package's page needs from the page it is drawn in, said rather
  than measured. A package never reads or styles the interface's elements; these do it for it.
  - `PageBackdrop`: drawn behind the page across its whole width - under the rail, behind the
    header - scrolling with it or `fixed`, its foot fading into the page's ground (`height`,
    `attach`, `fade`).
  - `usePageLayout('fill')`: the page exactly as tall as the room under the header (at least
    320 px), and `PageScroll` for the part of it that scrolls, to the page's edges.
  - `usePageScroller()`: what scrolls the page where the caller is, to scroll to the top or along
    a drag.
  - `PageBar`: the package's buttons kept in view at the foot of the page.
  - `usePageScheme('dark' | 'light' | 'auto')`: the page held in one theme, its header, backdrop,
    bar and dialogs included.
  - `useThemeColors()`: every `--color-*` token resolved to a colour, for a canvas or WebGL.
  - `useUnsavedGuard(isDirty)`: closing or reloading the tab asks first while something is unsaved.
  - `useReducedMotion()`: whether the viewer asked for less motion.

## 1.16.0

- **A text the house may write:** `sensor_text` takes `set_value` (`{ value }`, up to 512
  characters) in `CapabilityCommands`, and its `CapabilityParams` say `canSet` (read only without
  it), `minLength`, `maxLength`, a `pattern` the whole text must match, and `isPassword` (the
  interface masks it, and its history keeps only that it changed).
- **Events:** the `event` domain in `ENTITY_DOMAINS` and the read-only `event` capability in
  `CapabilityName`, `CapabilityStates` (`eventType` and `at`, the last event's type and moment,
  both null before the first) and `CapabilityParams` (`eventTypes`, in the device's order).

## 1.15.0

- **The house's calendars:** the `calendar` domain in `ENTITY_DOMAINS` and the read-only `calendar`
  capability in `CapabilityName`, `CapabilityStates` (`isActive`, the `current` and `next` event as a
  `CalendarEventSummary`, `isStale`) and `CapabilityParams` (`calendarId`, `color` as a `CalendarColor`).
  The platform makes these entities, one per calendar; a package reads them and declares none.

## 1.14.0

- **Cards drawn in the Add card catalogue:** `defineCard({ preview: { options } })` asks the
  platform to draw the card itself on its tile in the catalogue, with those option values, and
  `CardProps.isPreview` tells the card it is that sample: it draws sample values and opens no
  stream, no subscription, sends no command. A card without `preview` is shown by its name and
  sizes only.

## 1.13.0

- **A time the device keeps:** the `time` domain and its three capabilities, `time_of_day`
  (`HH:MM` or `HH:MM:SS`), `date` (`YYYY-MM-DD`) and `datetime` (ISO 8601 with its offset), in
  `CapabilityName`, `CapabilityStates`, `CapabilityParams` (`canSet`, `step`, `min`, `max`) and
  `CapabilityCommands` (`set_value`), and `time` in `ENTITY_DOMAINS`.

## 1.12.0

- **Where a package's containers stand:** `ctx.containers.status()` answers, for each container
  the package declares with `defineContainer`, its `id`, its `state` (`pulling` while the image
  downloads, `missing` before it is made or when its download or start failed, else Docker's own),
  the release installed and, when it is not running, why. It rejects when the supervisor does not
  answer within 5 seconds. The test context answers what `containers` or `setContainers` gave it.
- **Something before a choice's name:** `<SelectField>`'s options are `SelectOption`s, which may
  carry `leading` - a currency's symbol, a swatch - drawn in the list and on the button.

## 1.11.0

- **Narrower entity pickers:** `<EntityField>` and `<EntityPicker>` take `accept`, a test each
  entity must pass to be offered, on top of `domains` - a power sensor in W, a counter in kWh - so
  a picker lists only what fits instead of every sensor of the house.

## 1.10.0

- **More of the design system**, in `/components`: `<Checkbox>` (a box ticked on a form saved
  later, with `note`, `count`, `isMixed` and a `warning` tone) and `<RadioGroup>` (one of a few,
  each with a line saying what it means); `<Tooltip text>` around a control, shown on hover and on
  focus; `<NameIconField>`, the interface's name with its icon button and picker under one label,
  handing back the name and the icon's id.
- **Dates.** `<Calendar>` is a month of days to pick one from, and `<DateField>` the labelled
  field that opens it. A day is a plain `2026-06-21` - no time, no zone - and `min` and `max`
  bound what may be picked. `mode="range"` picks a run of days instead, as `{ from, to }`: the first
  day pressed stays its start, each press after it moves the other end, and pressing the start
  again clears it (`onChange(null)`). `maxDays` caps how many days it may hold.
- **Three small hooks**, in `/ui`: `useClickOutside(ref | refs, onOutside, isEnabled?)`,
  `useEscape(onEscape, isEnabled?)` and `useNow(everyMs?)`, the time read again at an interval.

## 1.9.0

- **New capabilities:** `effect` (a lamp's effects, by the device's own names), `fan` (speeds,
  presets, oscillation, direction; whether it is on stays `on_off`) and `location` (where a tracked
  thing or an event is, read only), with the domains `fan`, `device_tracker` and `geo_location`.
- **More of what devices say, all optional:** a lamp's white channel and which of colour or white
  it shows; a lock that pulls its latch (`open`), its code length and moving states; a thermostat
  without a room reading, with a low/high range, a humidity target, presets, fan modes and both
  swings (and the actions `preheating`, `defrosting`); a player's stop/skip flags, volume steps,
  sound modes, shuffle, repeat, album and artwork; a camera's motion detection; firmware notes and
  title; a robot's spot clean, suction, clean mode, water level and room outlines; a text sensor's
  list of values; a number's slider or box. Every new param defaults to what a device meant before.
- **Lights no longer fade:** the lighting commands lose their transition, and `on_off`, `level`
  and `color_hs` lose the param that said a lamp could fade. A command that still carries one has
  it dropped by `core` before it reaches the package.
- **Entity cards:** an entity has no page any more - it opens as its card, the dialog the platform
  draws for every entity, over the page that is open. `useEntityCard()` opens one by id, with
  `view: 'settings' | 'history'` to raise that sheet; `PlatformLink` and `usePlatformNavigate` to
  `{ kind: 'entity' }` open the same card and take the same `view`.

## 1.8.0

- **`ctx.entities.command(entityId, capability, command)`**: a package that acts for the house -
  a bridge to a voice assistant - commands any entity, checked by `core` as a person's command is,
  and resolved once the entity's owner has accepted it. Nothing records the package as the cause
  yet.
- **`ctx.house.read()`**: the house as the owner arranged it, whole - floors and rooms, devices
  (manufacturer, model, serial, room, who brought them) and enabled entities with their names, rooms,
  device classes, hidden flag and declared capabilities with the device's own limits. Linked
  devices and entities are read through the one they are linked to.
- **Testing**: `createTestContext({ house, onEntityCommand })`, `entityCommands` and `setHouse`.

## 1.7.0

- **The interface's pickers.** `<IconField>` is the 44 px icon button that opens the interface's
  searchable icon picker, and hands back the icon's id. `<EntityField>` shows one entity of the
  house and opens the interface's entity picker - by floor, room and device, or by typing - and
  hands back its address; `isOptional` lets it be cleared. `<EntityPicker>` is that picker on its
  own, for one entity or several (`isMultiple`). `domains` limits what may be chosen; any entity
  of the house when not said.
- **`field.entity` and `field.icon`**, for settings and card options: asked with those pickers,
  held as the entity's address and the icon's id. `field.entity` takes `domains` and no `default`,
  and the platform refuses an address of another domain. Neither is an entity's field.

## 1.6.0

- **The background.** `ui.background: defineBackground({ component, description })` is a
  component the interface draws on every page, out of sight, for as long as somebody is signed in
  and the package runs - for what must outlive a page, sound playing in the browser above all. It
  is unmounted when the package stops, is turned off or removed, and mounted afresh by an update,
  so what it starts belongs in effects. Its `description` (1-256 characters) is shown on the
  package's page; the manifest records it as `ui.background`.
- **`<Floating open label onClose?>`** draws a window of the package over the interface's pages,
  from its background, page or card: in a corner of the page beside the rail, thrown from corner to
  corner with a small bounce, one a package, hidden on the package's own page and on a phone.
  `onClose` gives it a close button and says what closing does.

## 1.5.0

- **The live channel.** A package's server and its open interfaces talk over the interface's own
  socket, both ways, with no polling and no HTTP rate limit. On the server
  `ctx.live.publish(topic, data, { isRetained })` sends to every interface following the topic -
  a retained message is handed at once to whoever follows it later - and
  `ctx.live.onMessage(topic, { input }, handler)` hears what they send, with who sent it. In the
  interface `usePackageLive(topic)` follows a topic (one subscription however many components
  follow it) and `usePackageSend()` sends. Whoever may read packages may follow and send. Topics
  are a letter, then letters, digits and `.`, `_`, `:`, `-`; a message is at most 1 MB from the
  server, 64 KB from an interface, which sends at most 50 a second.
- `createTestContext()` records what is published (`published`) and sends a message as the
  interface would (`sendLive`).

## 1.4.0

- **Toasts.** `useToast()` from `@nebulahome/package-sdk/ui` shows the interface's own toasts -
  `success`, `warning`, `error`, `info`, each with a title, a line or two and at most one action -
  for the outcome of something the viewer just did.

## 1.3.0

- **The page's actions in its header.** `<PageActions>` from `@nebulahome/package-sdk/ui` draws
  its children in the header of the package's page, beside the title, in place of the platform's
  own "Details": the buttons a page would otherwise give a row of their own. On a card or an
  entity view it draws nothing.
- **Changing the areas.** `useAreaActions()` adds a floor or a room to the house, renames one,
  moves a floor to another storey or removes an area, with the viewer's permissions (`area:write`,
  which `canEdit` says): a package that draws the house keeps its floors and rooms the house's own.

## 1.2.0

- **The past of the house.** `ctx.history.states()` and `ctx.history.telemetry()` on the server
  read the recorded changes and the numeric readings of up to 64 entities over a window, with the
  house's authority as `ctx.entities` has; `useStateHistory()` and `useTelemetry()` in
  `@nebulahome/package-sdk/ui` read them with the viewer's, for a chart, an activity list or a
  replay. Each entity's points come oldest first; a window that holds more than a read returns
  loses its oldest points and names the entity in `truncated`. A window is two moments, or in the
  interface the last so many milliseconds, which moves with each read; telemetry is read raw, or
  in buckets of a minute, an hour or a day, `auto` picking by the window's length.
  `createTestContext({ history })` and `test.setHistory()` give a unit test a past.
- **The areas.** `useAreas()` lists the house, its floors (with their storey) and its rooms, each
  naming its parent by key - the key `EntityView.areaId` holds - and the house its position.
- **What an entity can do.** `EntityView.capabilities` holds the capabilities an entity declares,
  with the device's limits: a cover's tilt, a thermostat's range and modes, a select's options.
- **Pictures.** `useEntityPicture()` gives a camera's latest still, fetched again every so often,
  or an image entity's picture, as an address an `<img>` shows.
- **The sun.** `@nebulahome/package-sdk/sun`: `sunPosition`, `sunTimes`, `sunState` and
  `sunPhaseLabel`, the platform's own formulas, for a moment the sun entities did not report.
- A package's id may start with a digit (`3d-home`); its entities' object ids then do too.
- **The MQTT broker is the platform's.** The hub runs the house's broker: `requires.services:
["mqtt-broker"]` is always met, `{platform.mqtt.*}` and `NEBULA_PLATFORM_MQTT_*` name it, and a
  package that `provides` `mqtt-broker` is refused at install.

## 1.1.0

- `useTranslation()` in `@nebulahome/package-sdk/ui`: a package's page, cards and entity views
  say their strings with `t('clients.title', 'Clients')`, in the viewer's language. The English
  is the fallback, and a plural takes `{ one, other }` with `count`; outside the interface - a
  component's unit test - every string is its English.
- Catalogues: `locales/<language>.json` beside `nebula.config.ts` (`it.json`, `pt-BR.json`), JSON
  objects of strings nested as the keys are dotted, with i18next's plural suffixes and
  `{{placeholders}}`. `nebula()` bundles each as a chunk of the interface, loaded only for a viewer
  who reads that language; `validate` checks them (a language for a name, strings only, plurals
  with their `_other`, at most 256 KB); `build` warns which strings a catalogue says in English
  and which of its keys no string uses.
- What `nebula.config.ts` declares - names, settings, entity types - stays English, as the
  platform shows it everywhere.

## 1.0.1

- `nebulahome-package --help`, and a mistyped command, work where Vite is not installed -
  `npx -p @nebulahome/package-sdk nebulahome-package --help` in an empty folder. `validate`,
  `build` and `pack` run without it say what to install in the package's folder, instead of
  failing with `ERR_MODULE_NOT_FOUND`.

## 1.0.0

The first public release.

- `nebula.config.ts`: `definePackage`, `defineSettings`, `defineCard`, `defineEntityType`,
  `definePage`, `defineContainer`, `defineCompose` and `field` declare a package, from which the
  build writes `nebula.package.json` and `setup.json`.
- `@nebulahome/package-sdk/server`: `defineServer`, and the context `start` is given - settings,
  devices and entities, the package's own kinds of entity, methods for the interface and services
  between packages.
- `@nebulahome/package-sdk/ui`: the props of a page, a card and an entity view, and the hooks for
  the package, its methods and settings, the house, the viewer, the theme and navigation.
- `@nebulahome/package-sdk/components` and `/styles.css`: the part of the interface's design
  system a package may draw with, and its Tailwind tokens.
- `@nebulahome/package-sdk/vite`: `nebula()`, the Vite plugin that builds the interface with its
  CSS scoped to the package and bundles the server.
- `nebulahome-package validate`, `build` and `pack`: check the declaration the way the platform
  does, build the release into `dist/`, and pack it into the `<id>-<version>.tgz` a GitHub release
  carries with its entry for the package index.
- `@nebulahome/package-sdk/testing`: `createTestContext`, to run `start` in a unit test with every
  effect recorded.
