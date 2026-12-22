/* eslint-disable jsx-a11y/no-autofocus -- The step exists to be typed into: its first field is
   above the fold and there is nothing else to do on the page. A screen reader announces the label
   as focus lands, which is the harm the rule guards against. */
/**
 * The owner's account: a name, a username suggested from it, a password.
 *
 * Nothing here is a default. A shipped administrator password is how appliances end up on the
 * public internet with `admin`/`admin`, and the whole point of this step is that nobody ever has
 * one to change. The password's only rule is its length, which is the API's: it is said in the
 * empty field, and again once the field is left too short.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { AppIcon, Button, TextField } from '@nebulahome/ui';

import { PasswordField } from '@/components/password-field';
import { isPasswordAcceptable, PASSWORD_MINIMUM_LENGTH } from '@/lib/password-rules';
import { loadHouseMap } from '@/routes/first-run/ready-map';
import { StepFoot } from '@/routes/first-run/step-foot';
import { edit, goTo, toUsername, useFirstRun } from '@/routes/first-run/store';

/** The characters the API takes in a username. */
const USERNAME_LETTERS = /^[a-z0-9._-]*$/u;

/** The fewest and the most of them. */
const USERNAME_MINIMUM = 2;
const USERNAME_MAXIMUM = 64;

/**
 * Renders the step.
 *
 * @returns The form.
 */
export function AccountStep() {
  const { t } = useTranslation();
  const draft = useFirstRun((state) => state.draft);
  const [hasLeftNames, setLeftNames] = useState(false);

  // The next step's map: its code is here by the time somebody gets there.
  useEffect(() => {
    void loadHouseMap();
  }, []);

  const [hasLeftPassword, setLeftPassword] = useState(false);
  const isLongEnough = isPasswordAcceptable(draft.password);
  const isUsernameShort = draft.username.length < USERNAME_MINIMUM;
  const hasUsernameLetters = USERNAME_LETTERS.test(draft.username);
  const isDone =
    draft.displayName.trim() !== '' && hasUsernameLetters && !isUsernameShort && isLongEnough;
  const atLeast = t('password.atLeast', 'At least {{count}} characters', {
    count: PASSWORD_MINIMUM_LENGTH,
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();

        if (isDone) {
          goTo('house');
        }
      }}
    >
      <div
        className="grid items-start gap-5 sm:grid-cols-2"
        onBlur={() => {
          setLeftNames(true);
        }}
      >
        <TextField
          label={t('firstRun.account.name', 'Your name')}
          name="name"
          autoComplete="name"
          autoFocus
          required
          value={draft.displayName}
          onChange={(event) => {
            edit({
              displayName: event.target.value,
              ...(draft.isUsernameEdited ? {} : { username: toUsername(event.target.value) }),
            });
          }}
        />
        <TextField
          label={t('firstRun.account.username', 'Username')}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          required
          maxLength={USERNAME_MAXIMUM}
          value={draft.username}
          error={
            hasUsernameLetters
              ? hasLeftNames && isUsernameShort && draft.username !== ''
                ? t('password.atLeast', 'At least {{count}} characters', {
                    count: USERNAME_MINIMUM,
                  })
                : undefined
              : t('firstRun.account.usernameWrong', 'Only lower case, digits, dot and dashes')
          }
          onChange={(event) => {
            edit({ username: event.target.value, isUsernameEdited: true });
          }}
        />
      </div>
      <div
        onBlur={() => {
          setLeftPassword(true);
        }}
      >
        <PasswordField
          label={t('firstRun.account.password', 'Password')}
          autoComplete="new-password"
          required
          hasRules={false}
          placeholder={atLeast}
          error={hasLeftPassword && !isLongEnough && draft.password !== '' ? atLeast : undefined}
          value={draft.password}
          onChange={(password) => {
            edit({ password });
          }}
        />
      </div>
      <StepFoot back="welcome">
        <Button type="submit" disabled={!isDone}>
          {t('firstRun.continue', 'Continue')}
          <AppIcon id="arrow-right" size={15} />
        </Button>
      </StepFoot>
    </form>
  );
}
