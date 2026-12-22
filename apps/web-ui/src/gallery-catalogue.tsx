/**
 * The gallery's install dialog: its rows, an item's page, its models. Development only.
 */
import { AppIcon } from '@nebulahome/ui';

import { CatalogueAction } from '@/components/catalogue/catalogue-action';
import { CatalogueItem } from '@/components/catalogue/catalogue-item';
import { CATALOGUE_ROWS } from '@/components/catalogue/catalogue-results';
import { CatalogueRow, Installs, Stars } from '@/components/catalogue/catalogue-row';
import { InstallEffectsList } from '@/components/catalogue/install-effects-list';
import { ListingLogo } from '@/components/catalogue/listing-logo';
import { ModelList } from '@/components/catalogue/model-list';

/**
 * Nothing: the gallery installs nothing.
 *
 * @returns Nothing.
 */
const IGNORE = (): void => undefined;

/** A listing as far as its logo reads it. */
const HUE = { name: 'Philips Hue', color: '#3b9dff', logo: null };

/** As many models as a real integration names. */
const MODELS = Array.from({ length: 131 }, (unused, index) => `Model ${String(index + 1)}`);

/**
 * The parts of the install dialog.
 *
 * @returns The sample.
 */
export function CatalogueSample() {
  return (
    <div className="flex w-full flex-col gap-4">
      <ul id="gallery-catalogue-rows" className={CATALOGUE_ROWS}>
        <CatalogueRow
          logo={<ListingLogo listing={HUE} size={48} />}
          name="Philips Hue"
          tint={HUE.color}
          officialLabel="Official"
          description="Lights, switches and motion sensors through the Hue bridge, all local."
          facts={
            <>
              <Stars count={1240} />
              <Installs count={41_800} />
              <span className="font-mono">3.1.0</span>
              <span>by nebulahome</span>
            </>
          }
          onOpen={IGNORE}
        />
        <CatalogueRow
          logo={<ListingLogo listing={{ name: 'Black', color: '#141414', logo: null }} size={48} />}
          name="A name that goes on for longer than the row has room for, whatever the window"
          tint="#141414"
          description="A description long enough to take the two lines it has and to be cut at the end of the second one, so that a row is never taller than its neighbours whatever somebody wrote in it when they published it to the Hub."
          facts={<Stars count={0} />}
          onOpen={IGNORE}
        />
      </ul>
      <ul className="grid gap-2 sm:grid-cols-2">
        {['Installed', 'With an update'].map((name, index) => (
          <CatalogueRow
            key={name}
            size="compact"
            logo={<ListingLogo listing={{ ...HUE, name }} size={34} />}
            name={name}
            tint={HUE.color}
            facts={<span className="font-mono">3.0.0</span>}
            trail={
              <AppIcon
                id={index === 0 ? 'check' : 'circle-arrow-up'}
                size={15}
                className={index === 0 ? 'text-success' : 'text-primary'}
              />
            }
            onOpen={IGNORE}
          />
        ))}
      </ul>
      <div
        id="gallery-catalogue-item"
        className="w-full rounded-dialog border border-border-strong bg-surface px-6 py-5.5"
      >
        <CatalogueItem
          logo={<ListingLogo listing={HUE} size={80} />}
          name="Philips Hue"
          by="by nebulahome"
          isActionShown
          action={
            <CatalogueAction
              icon="download"
              label="Install Philips Hue"
              problems={['The Hub did not answer in time']}
              onRun={IGNORE}
            />
          }
          facts={[
            { label: 'Stars', value: '1.2K' },
            { label: 'Installs', value: '41.8K' },
            { label: 'Version', value: '3.1.0', note: '12 days ago' },
          ]}
          description="Lights, switches and motion sensors through the Hue bridge, all local."
        >
          <ModelList models={MODELS} />
          <ModelList models={['Hue Bridge v2', 'White and colour bulbs', 'Lightstrips']} />
          <InstallEffectsList
            effects={[
              {
                icon: 'cable',
                title: 'Talks to its devices over HTTP',
                note: 'On your network. Nothing leaves the house.',
              },
              {
                icon: 'triangle-alert',
                tone: 'warning',
                title: 'Contains code',
                note: 'It runs inside Nebula Home, and nobody has reviewed it.',
              },
            ]}
          />
        </CatalogueItem>
      </div>
    </div>
  );
}
