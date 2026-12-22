/* eslint-disable jsx-a11y/no-autofocus -- The step exists to be typed into: its first field is
   above the fold and there is nothing else to do on the page. A screen reader announces the label
   as focus lands, which is the harm the rule guards against. */
/**
 * The house: its name, where it stands and how far it reaches, the time it keeps and its units.
 *
 * Its button makes the account and the house in one request, so a setup abandoned before it leaves
 * nothing behind. The position is required: sunrise and sunset, the sun's elevation and the solar
 * forecast start from it, and in Italy the house's holidays.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AppIcon,
  Button,
  FIELD_LABEL_CLASSES,
  Note,
  Segmented,
  SelectField,
  TextField,
} from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { isApiError } from '@/lib/api-error';
import { toMessage } from '@/lib/error-message';
import { BROWSER_ZONE, timeZoneChoices } from '@/lib/time-zones';
import { Coordinates, PlaceMap, RadiusSlider, TownField } from '@/routes/first-run/house-place';
import { StepFoot } from '@/routes/first-run/step-foot';
import { edit, resetFirstRun, useFirstRun } from '@/routes/first-run/store';

/**
 * Whether somebody else set the house up while this page was open.
 *
 * @param error - Why it could not be made.
 * @returns True then; not when it is only being restored.
 */
function isTaken(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.details['reason'] !== 'restoring';
}

/**
 * Renders the step.
 *
 * @returns The form.
 */
export function HouseStep() {
  const { t } = useTranslation();
  const draft = useFirstRun((state) => state.draft);
  const language = useSession((state) => state.language);
  const createFirstOwner = useSession((state) => state.createFirstOwner);
  const initialise = useSession((state) => state.initialise);
  const [zones] = useState(timeZoneChoices);
  const [error, setError] = useState<unknown>(undefined);
  const [isBusy, setBusy] = useState(false);
  const { position } = draft;
  const isDone = draft.homeName.trim() !== '' && position !== null;

  /** Makes the account and the house. */
  const make = async (): Promise<void> => {
    if (position === null) {
      return;
    }

    setError(undefined);
    setBusy(true);
    // The account signs in as soon as it exists: this page stays for its last screen.
    useFirstRun.setState({ isHeld: true });

    try {
      await createFirstOwner({
        username: draft.username,
        displayName: draft.displayName.trim(),
        password: draft.password,

        // The language the setup was read in is the house's.
        locale: language,

        // The browser knows this and the person should not have to be asked. It is editable
        // later in settings, which is where a wrong guess gets corrected.
        timezone: BROWSER_ZONE,
        home: {
          name: draft.homeName.trim(),
          latitude: position.latitude,
          longitude: position.longitude,
          radius: draft.radius,
          timeZone: draft.timeZone,
          temperatureUnit: draft.units === 'imperial' ? 'fahrenheit' : 'celsius',
          unitSystem: draft.units,
        },
      });
      edit({ password: '' });
      useFirstRun.setState({ screen: 'ready' });
    } catch (cause: unknown) {
      useFirstRun.setState({ isHeld: false });
      setError(cause);
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();

        if (isDone && !isBusy) {
          void make();
        }
      }}
    >
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <TextField
          label={t('firstRun.home.name', 'Name of the house')}
          name="home-name"
          autoFocus
          required
          placeholder={t('firstRun.home.namePlaceholder', 'The Rossi house')}
          value={draft.homeName}
          onChange={(event) => {
            edit({ homeName: event.target.value });
          }}
        />
        <TownField />
      </div>
      <PlaceMap />
      <RadiusSlider />
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <SelectField
          label={t('firstRun.home.timeZone', 'Time zone')}
          options={zones}
          value={draft.timeZone}
          onChange={(timeZone) => {
            edit({ timeZone });
          }}
        />
        <div className="flex flex-col gap-2">
          <span className={FIELD_LABEL_CLASSES}>{t('firstRun.home.units', 'Units')}</span>
          <Segmented
            isFilled
            label={t('firstRun.home.units', 'Units')}
            options={[
              { value: 'metric', label: t('firstRun.home.metric', 'Metric') },
              { value: 'imperial', label: t('firstRun.home.imperial', 'Imperial') },
            ]}
            value={draft.units}
            onChange={(units) => {
              edit({ units });
            }}
          />
        </div>
      </div>
      <Coordinates />
      {error === undefined ? null : isTaken(error) ? (
        <Note
          tone="danger"
          action={
            <Button
              variant="bare"
              size="compact"
              onClick={() => {
                void initialise().finally(resetFirstRun);
              }}
            >
              {t('maintenance.signIn', 'Sign in')}
            </Button>
          }
        >
          {t('firstRun.taken', 'This house has already been set up.')}
        </Note>
      ) : (
        <Note tone="danger">{toMessage(error)}</Note>
      )}
      <StepFoot back="account">
        <Button type="submit" isBusy={isBusy} disabled={!isDone}>
          {t('firstRun.create', 'Create my home')}
          <AppIcon id="arrow-right" size={15} />
        </Button>
      </StepFoot>
    </form>
  );
}
