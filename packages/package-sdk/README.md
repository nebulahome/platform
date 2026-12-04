# @nebulahome/package-sdk

What a NebulaHome package is written with. A **package** is something an installation adds to
itself that is not a device brand - a broker, a recorder, a 3D view of the house, a music player.
It runs a Node process, containers or a compose file, or nothing, and may add a page of its own,
dashboard cards and views of its own kinds of entity to the interface.

Start from the template, [nebulahome/pkg-template](https://github.com/nebulahome/pkg-template):
a small package that uses each part of the SDK once. The full reference is `PACKAGES_DOCS.md` in
the NebulaHome documentation.

```bash
pnpm add @nebulahome/package-sdk
pnpm add -D vite typescript react @types/react @vitejs/plugin-react tailwindcss @tailwindcss/vite
```

## A package in three files

```ts
// nebula.config.ts - what the package is; the build writes the manifest from it
import { defineCard, definePackage, defineSettings, field } from '@nebulahome/package-sdk';

export const settings = defineSettings({
  city: field.text({ label: 'City', isRequired: true }),
  refreshMinutes: field.number({ label: 'Refresh every', unit: 'min', default: 30, isLive: true }),
});

export const forecast = defineCard({
  id: 'forecast',
  name: 'Forecast',
  icon: 'cloud-sun',
  sizes: ['wide'],
  options: { days: field.number({ label: 'Days', min: 1, max: 7, default: 3 }) },
});

export default definePackage({
  id: 'weather',
  name: 'Weather',
  description: 'Forecasts for where the house is.',
  category: 'climate',
  platform: '^1.0.0',
  server: './src/server/index.ts',
  settings,
  cards: [forecast],
  ui: { cards: { forecast: async () => import('./src/ui/forecast-card.js') } },
});
```

```ts
// src/server/index.ts - runs in a process of its own
import { defineServer } from '@nebulahome/package-sdk/server';

import { settings } from '../../nebula.config.js';

export default defineServer({
  settings,
  start(ctx) {
    ctx.rpc.method('forecast', { access: 'read' }, async () => fetchDays(ctx.settings.city));

    return undefined;
  },
});
```

```tsx
// src/ui/forecast-card.tsx - any React, any CSS; the interface draws only the frame
import { usePackageRpc, type CardProps } from '@nebulahome/package-sdk/ui';

import type { forecast } from '../../nebula.config.js';

export default function ForecastCard({ options, title, name }: CardProps<typeof forecast>) {
  const days = usePackageRpc<Day[]>('forecast');

  return <Strip title={title ?? name} days={days.data?.slice(0, options.days)} />;
}
```

```ts
// vite.config.ts
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { nebula } from '@nebulahome/package-sdk/vite';

export default defineConfig({ plugins: [react(), tailwindcss(), nebula()] });
```

## A card on a device

A card's options may ask for a device, and for an entity by what it can do. The card reads the
device live with `useDevice`, and its entities by the key and index its integration gives them:

```ts
export const plug = defineCard({
  id: 'plug',
  name: 'Plug',
  icon: 'plug',
  sizes: ['small', 'wide'],
  options: {
    device: field.device({ label: 'Plug', vendor: 'acme', drivers: ['duo'], isRequired: true }),
    meter: field.entity({ label: 'Meter', capabilities: ['sensor_numeric'] }),
  },
});
```

```tsx
import { useDevice, type CardProps } from '@nebulahome/package-sdk/ui';

export default function PlugCard({ options }: CardProps<typeof plug>) {
  const plug = useDevice(options.device);

  if (plug === undefined) {
    return null; // the interface draws its own placeholder for a removed device
  }

  return (
    <ul>
      {plug.entities('outlet').map((outlet) => (
        <li key={outlet.entityId}>{plug.entity('power', outlet.index ?? undefined)?.name}</li>
      ))}
    </ul>
  );
}
```

`CardProps.source` says whose card it is, `{ kind: 'package', id }`; a component is never handed
the package's id, `usePackage()` says it. `DeviceField` in `/components` asks a device the same
way in a form of the package's own.

## Translating the interface

The page, the cards and the entity views say their strings through `useTranslation()`, with the
English beside each key; a catalogue per language goes in `locales/` next to `nebula.config.ts`:

```tsx
// src/ui/forecast-card.tsx
import { useTranslation } from '@nebulahome/package-sdk/ui';

const { t } = useTranslation();

t('forecast.empty', 'No forecast yet');
t('forecast.days', { one: '{{count}} day', other: '{{count}} days' }, { count: days.length });
```

```json
// locales/it.json
{
  "forecast": {
    "empty": "Ancora nessuna previsione",
    "days_one": "{{count}} giorno",
    "days_other": "{{count}} giorni"
  }
}
```

A string a catalogue lacks is said in English, and `nebulahome-package build` lists them. What
`nebula.config.ts` declares (the package's name, its cards' and settings' names, its entity types)
stays English: the platform shows it the same way to everyone.

## The past, the areas and the sun

```tsx
// a sensor's chart: the last 6 hours, in minutes
const day = useTelemetry({ entityIds: [entityId], window: { lastMs: 6 * 3_600_000 } });
const points = day.series[entityId] ?? []; // oldest first: { time, value, min, max }

// what a door did today, and the rooms of the house
const today = useStateHistory({ entityIds: [door], window: { from: midnight, to: now } });
const rooms = useAreas().filter((area) => area.kind === 'room');
```

```ts
// on the server, with the house's authority
const { series } = await ctx.history.states({ entityIds, from: yesterday, to: new Date() });
```

```ts
// where the sun was, for a moment the sun entities did not report
import { sunPosition } from '@nebulahome/package-sdk/sun';

const { elevation, azimuth } = sunPosition(at, { latitude, longitude });
```

## Toasts

The interface's own toasts, for the outcome of something the viewer just did (since 1.4):

```tsx
const toast = useToast();
const save = usePackageMutation('rules.save');

try {
  await save.mutate(rules);
  toast.success({ title: t('save.done', 'Saved') });
} catch (error) {
  toast.error({ title: t('save.failed', "Couldn't save"), message: String(error) });
}
```

## The live channel

Messages between the server and its open interfaces over the interface's own socket, both ways,
with no polling and no HTTP rate limit (since 1.5). Whoever may read packages follows and sends.

```ts
// on the server: what every page and card draws, kept for whoever opens one later
ctx.live.publish('overview', overviewOf(), { isRetained: true });

// and what the interface sends, with who sent it
ctx.live.onMessage('player.report', { input: reportSchema }, (report, { caller }) => {
  ctx.live.publish(`player.${report.playerId}`, orderFor(report));
});
```

```tsx
const { data, isConnected } = usePackageLive<Overview>('overview'); // one subscription per page
const send = usePackageSend();

send('player.report', { playerId, position });
```

A topic is a letter, then letters, digits and `.`, `_`, `:`, `-`; a message from the server is at
most 1 MB as JSON, one from the interface 64 KB, and an interface sends at most 50 a second.
Nothing answers a message: a call that wants an answer or an error stays `usePackageCall`.

### Page presence

Since 1.18 the server also hears which of its interfaces are open. A page is one open interface in
one tab: the package's page, one card, its background, a floating window. It is `open` when it
mounts, and `closed` as soon as it unmounts or its socket closes (the tab closed, reloaded or lost
its network). The pages open when a handler subscribes are told to it at once as `open`, and the
platform says them again to a process that (re)starts, so a server learns them without asking.

```ts
// on the server: absent on a platform before 1.18, so check for it
if (typeof ctx.live.onPresence === 'function') {
  ctx.live.onPresence(({ pageId, state, caller }) => {
    if (state === 'closed') pauseWhatPlaysIn(pageId);
  });
}

// a live message says which page sent it
ctx.live.onMessage('player.report', (report, { pageId }) => {
  /* pageId: string | undefined */
});
```

```tsx
const pageId = usePageId(); // the id the server sees for this interface; '' before 1.18
```

A page's socket is replaced every few minutes, when its access token is refreshed: the server
then hears `closed` and `open` again for the same `pageId` within a moment, so wait a little
before acting on a `closed` that is costly to undo. In a test, `setPresence(pageId, state)` opens
and closes pages and `sendLive(topic, data, caller, pageId)` sends from one.

## The background and floating windows

A component drawn on every page for as long as somebody is signed in and the package runs, for
what must outlive a page, and a window floating over the pages (since 1.6):

```ts
// nebula.config.ts
ui: {
  background: defineBackground({
    component: () => import('./src/ui/background.js'),
    description: 'Keeps music playing in this browser when you leave the Music page.',
  }),
}
```

```tsx
// src/ui/background.tsx: every hook works here; start things in effects, the unmount stops them
export default function Background() {
  const { t } = useTranslation();

  return (
    <Floating open={isPlaying} label={t('mini.label', 'Now playing')}>
      <MiniPlayer />
    </Floating>
  );
}
```

The window rests in a corner of the page beside the rail and is thrown from corner to corner, or
flung right past the edge to tuck it away with a strip showing, until a click brings it back; it
tucks away by itself while toasts show over its bottom-right corner. Its place, tucked or not, is
kept across reloads. It is hidden on the package's own page and on a phone. `onClose` gives it a
close button. Its frame is glass with a border and no padding, at most 400 px wide: the content
pads itself and leaves room for the close button in the top-right corner.

## The page

A package's page is drawn under the platform's header (`Packages / Music`, the page's actions),
in a column the platform scrolls, with gutters of its own; the rail floats over its left edge.
How that frame is built is the platform's business and changes between releases, so a page keeps
to three rules:

1. **Stay inside your root.** Never walk up from your element (`parentElement`, `closest`) into
   the platform's, never read its styles (`getComputedStyle` on an element that is not yours),
   never query the document for what is not yours.
2. **Never style the platform's elements.**
3. **Assume none of its measures:** not the gutters, not the header's height, not its
   breakpoints. Fit your own width with container queries.

What a page used to measure for, it says instead (since 1.17), and the platform does it:

```tsx
import {
  PageBackdrop,
  PageBar,
  PageScroll,
  usePageLayout,
  usePageScheme,
  usePageScroller,
  useReducedMotion,
  useThemeColors,
  useUnsavedGuard,
} from '@nebulahome/package-sdk/ui';
```

- **`<PageBackdrop height={760}>`**: what the page draws behind itself - a glow, a picture. The
  platform lays it across the whole page, under the rail and behind the header, scrolling with the
  page (`attach="fixed"` keeps it put), its foot fading into the page's ground (`fade={false}` not).
  Never taller than the page shows. One at a time: the last one drawn is shown.
- **`usePageLayout('fill')`**: the page exactly as tall as the room under the header, at least
  320 px (on a shorter window the page scrolls). Whatever your page draws at its root stretches to
  that height. Said per screen: a screen that fills says so, and the page is `flow` - growing with
  what it holds - again when it is left.
- **`<PageScroll>`**: the part of a `fill` page that scrolls on its own - a list under tabs that
  stay put. Put it in a flex column; it takes the rest of the height, and its scrolling reaches
  the page's edges with the platform's scrollbar. `className` is yours: a mask to fade its top
  edge, a gap.
- **`usePageScroller()`**: `{ element, scrollTo }`, what scrolls the page where you are - the
  `PageScroll` around you, or else the page. To scroll to the top on arrival, or along a drag.
- **`<PageBar>`**: your buttons kept in view at the foot of the page, in the platform's bar - Save
  and Cancel, a count of changes. One at a time.
- **`usePageScheme('dark')`**: the page held in one theme whatever the viewer's - its header,
  backdrop, bar and your dialogs included; the rail stays in theirs. `light` the other way, `auto`
  (how a page starts) theirs.
- **`useThemeColors()`**: every `--color-*` token resolved to a colour, as drawn where you are, for
  a canvas or WebGL; read again when the theme changes. CSS uses the tokens themselves.
- **`useUnsavedGuard(isDirty)`**: closing or reloading the tab asks first while something is
  unsaved. Moving to another page does not ask, as in the platform's own editors: keep the draft.
- **`useReducedMotion()`**: whether the viewer asked for less motion, for an animation written in
  script.

On a card, an entity view or a background none of these draws or changes anything.

## Entry points

| Import                    | What                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@nebulahome/package-sdk` | `definePackage`, `defineSettings`, `defineCard`, `defineEntityType`, `definePage`, `defineBackground`, `defineContainer`, `defineCompose`, `field`, entity id helpers, `SDK_VERSION`, the value types.                                                                                                                                                                                                                   |
| `/server`                 | `defineServer`, and the context `start` is given: settings (live or restart), devices and entities, typed custom entities, the rest of the house and its past, methods and the live channel for the interface, services between packages.                                                                                                                                                                                |
| `/ui`                     | The props of a page, a background, a card and an entity view; `useDevice`; `Floating`; the page contract (`PageBackdrop`, `PageScroll`, `PageBar`, `usePageLayout`, `usePageScheme`, `usePageScroller`); hooks for the package, its methods and live topics, its settings, the house, its areas, its past and its pictures, the viewer, the theme, its strings; navigation inside the package's page and the platform's. |
| `/sun`                    | Where the sun is at any moment, by the platform's own formulas.                                                                                                                                                                                                                                                                                                                                                          |
| `/components`             | The part of the interface's design system a package may draw with, `DeviceField` among it.                                                                                                                                                                                                                                                                                                                               |
| `/vite`                   | `nebula()`, the Vite plugins that build both halves: the interface in chunks with its CSS scoped to `package:<id>`, the server bundled whole.                                                                                                                                                                                                                                                                            |
| `/testing`                | `createTestContext()`: run `start` in a unit test, every effect recorded.                                                                                                                                                                                                                                                                                                                                                |
| `/styles.css`             | The interface's Tailwind tokens, to `@reference`.                                                                                                                                                                                                                                                                                                                                                                        |

The `nebulahome-package` command checks, builds and packs a package:

```bash
nebulahome-package validate   # the declaration holds together, as the platform checks it
nebulahome-package build      # dist/: what an installation runs
nebulahome-package pack       # <id>-<version>.tgz and its entry for the package index
```

## Compatibility

The SDK follows SemVer, and its types are the contract: the platform implements them, so the
package and the platform cannot drift apart unnoticed. A package's manifest records the SDK it was
built with (`sdk: ^<major>.<minor>.0`), and the platform refuses to install or start a release it
does not implement: a platform that implements 2.x runs what was built with 2.x only. A minor of
the SDK is published only together with a platform release that implements it. React's major is
part of the contract.

The interface's half has a version of its own, the **interface contract** (`2.0`), which the
integration SDK's cards share: the hooks and components every extension draws with are lent under
`@nebulahome/ui/hooks@2` and `@nebulahome/ui/components@2`, the package's own under
`@nebulahome/package-sdk/ui@2`. A built interface says the contract it needs in its entry, and a
member the interface lacks names the contract version it needs when it is called.

## Releasing the SDK

For the platform's maintainers. The packet-manager reads the version it implements from this
`package.json`, so the version is raised by hand:

- **patch** - a fix, or a change to the command, the build, the tests' helpers or the
  documentation that leaves what a package can use as it is. Packages keep declaring
  `^<major>.<minor>.0`, so it is released whenever it is ready.
- **minor** - the API grows. Raise it in the first commit that grows it, so a package using the
  new part is never installed on a platform without it; release it with the platform that
  implements it.
- **major** - the API breaks: packages built before are refused until they are built again.

Every change of the release goes into `CHANGELOG.md`. Then, from the commit released:

```sh
git tag package-sdk@<version> && git push origin package-sdk@<version>
```

`.github/workflows/release-package-sdk.yml` checks the tag says the package's version, runs the
SDK's gates and keeps the archive npm will receive as the run's artifact; it makes no GitHub
release, npm is where the SDK is published. The maintainer downloads that artifact from the run
and publishes it, signed in to npm:

```sh
npm publish nebulahome-package-sdk-<version>.tgz
```
