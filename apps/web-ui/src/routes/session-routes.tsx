/**
 * Which screen is on, and what the address bar says about it.
 *
 * There are two regimes here and the boundary between them is the session.
 *
 * **Signed in, the address is the authority.** Which page you are looking at is a thing you
 * chose, it belongs in the url, and `Routes` reads it.
 *
 * **Signed out, the session is the authority and the address follows it.** Which screen you see
 * is not a thing you chose - it is a fact about your credentials. An address is a request, and a
 * request to see the dashboard without a session has to be refused. So the status decides the
 * screen, and an effect writes the matching address; the two cannot disagree because only one of
 * them is ever deciding.
 *
 * That is also why the two-factor screen has an address at all but cannot be reached by typing
 * it: arriving there without a challenge sends you back to the password step, because there is
 * nothing to complete.
 *
 * The frame is rendered here rather than by each screen, and that is load-bearing. React
 * replaces a subtree when the element type at a position changes, so a screen that brought its
 * own `AuthLayout` got a brand new one every time the screen changed - and a card that has just
 * been created has nothing to animate from. One frame, changing children, is what lets the mark
 * travel instead of jumping.
 */
import { Fragment, lazy, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';

import { SetupSteps } from '@nebulahome/ui';

import { useSession, type SessionStatus } from '@/auth/session-store';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { setPathOpener } from '@/lib/open-path';
import { AuthLayout } from '@/routes/auth-layout';
import { ChangePasswordFooter, ChangePasswordForm } from '@/routes/change-password';
import {
  FIRST_RUN_STEP_COUNT,
  FirstRunForm,
  firstRunHeading,
  firstRunSteps,
  useFirstRunStep,
} from '@/routes/first-run';
import { RETURN_TO_PARAM, safeReturnTo } from '@/routes/return-to';
import { RequiresOwner, RequiresPermission } from '@/routes/settings/requires-permission';
import { DEFAULT_SETTINGS_PAGE } from '@/routes/settings/settings-tree';
import { PagePlaceholder, Shell } from '@/routes/shell';
import { SignInForm } from '@/routes/sign-in';
import {
  SSO_CALLBACK_PATH,
  SsoCallback,
  ssoCallbackHeading,
  ssoCallbackLead,
  useSsoCallbackStore,
} from '@/routes/sso-callback';
import { TwoFactorFooter, TwoFactorForm } from '@/routes/two-factor';
import { useIntroHold } from '@/routes/use-intro-hold';
import { usePreferences } from '@/settings/preferences';

// Every page is read when it is first opened, so signing in does not wait for all of them; the
// shell holds the one place that waits (see `shell.tsx`).
const ComposePage = lazy(async () =>
  import('@/routes/containers/compose-page').then((module) => ({ default: module.ComposePage })),
);
const ContainerPage = lazy(async () =>
  import('@/routes/containers/container-page').then((module) => ({
    default: module.ContainerPage,
  })),
);
const ContainersPage = lazy(async () =>
  import('@/routes/containers/containers-page').then((module) => ({
    default: module.ContainersPage,
  })),
);
const DashboardEditorPage = lazy(async () =>
  import('@/routes/dashboard/dashboard-editor-page').then((module) => ({
    default: module.DashboardEditorPage,
  })),
);
const DashboardPage = lazy(async () =>
  import('@/routes/dashboard/dashboard-page').then((module) => ({ default: module.DashboardPage })),
);
const CalendarPage = lazy(async () =>
  import('@/routes/calendar/calendar-page').then((module) => ({ default: module.CalendarPage })),
);
const CalendarSettingsPage = lazy(async () =>
  import('@/routes/calendar/settings/calendar-settings-page').then((module) => ({
    default: module.CalendarSettingsPage,
  })),
);
const DashboardsManagePage = lazy(async () =>
  import('@/routes/dashboard/dashboards-manage-page').then((module) => ({
    default: module.DashboardsManagePage,
  })),
);
const AliasPage = lazy(async () =>
  import('@/routes/library/aliases/alias-page').then((module) => ({ default: module.AliasPage })),
);
const AliasesPage = lazy(async () =>
  import('@/routes/library/aliases/aliases-page').then((module) => ({
    default: module.AliasesPage,
  })),
);
const AreasPage = lazy(async () =>
  import('@/routes/library/areas-page').then((module) => ({ default: module.AreasPage })),
);
const TreeEditorPage = lazy(async () =>
  import('@/routes/library/automation-tree/tree-editor-page').then((module) => ({
    default: module.TreeEditorPage,
  })),
);
const AutomationsPage = lazy(async () =>
  import('@/routes/library/automations-page').then((module) => ({
    default: module.AutomationsPage,
  })),
);
const BluetoothBrokerPage = lazy(async () =>
  import('@/routes/library/broker-bluetooth-page').then((module) => ({
    default: module.BluetoothBrokerPage,
  })),
);
const InfraredRemotePage = lazy(async () =>
  import('@/routes/library/broker-infrared/remote-page').then((module) => ({
    default: module.InfraredRemotePage,
  })),
);
const InfraredBrokerPage = lazy(async () =>
  import('@/routes/library/broker-infrared-page').then((module) => ({
    default: module.InfraredBrokerPage,
  })),
);
const MatterBrokerPage = lazy(async () =>
  import('@/routes/library/broker-matter-page').then((module) => ({
    default: module.MatterBrokerPage,
  })),
);
const ModbusTemplatePage = lazy(async () =>
  import('@/routes/library/broker-modbus/template-editor/template-page').then((module) => ({
    default: module.ModbusTemplatePage,
  })),
);
const ModbusBrokerPage = lazy(async () =>
  import('@/routes/library/broker-modbus-page').then((module) => ({
    default: module.ModbusBrokerPage,
  })),
);
const MqttBrokerPage = lazy(async () =>
  import('@/routes/library/broker-mqtt-page').then((module) => ({
    default: module.MqttBrokerPage,
  })),
);
const SerialBrokerPage = lazy(async () =>
  import('@/routes/library/broker-serial-page').then((module) => ({
    default: module.SerialBrokerPage,
  })),
);
const ThreadBrokerPage = lazy(async () =>
  import('@/routes/library/broker-thread-page').then((module) => ({
    default: module.ThreadBrokerPage,
  })),
);
const BrokersPage = lazy(async () =>
  import('@/routes/library/brokers-page').then((module) => ({ default: module.BrokersPage })),
);
const DevicePage = lazy(async () =>
  import('@/routes/library/device/device-page').then((module) => ({ default: module.DevicePage })),
);
const DevicesPage = lazy(async () =>
  import('@/routes/library/devices-page').then((module) => ({ default: module.DevicesPage })),
);
const IntegrationsPage = lazy(async () =>
  import('@/routes/library/integrations-page').then((module) => ({
    default: module.IntegrationsPage,
  })),
);
const SceneEditorPage = lazy(async () =>
  import('@/routes/library/scene-editor/scene-editor-page').then((module) => ({
    default: module.SceneEditorPage,
  })),
);
const ScenesPage = lazy(async () =>
  import('@/routes/library/scenes-page').then((module) => ({ default: module.ScenesPage })),
);
const TagsPage = lazy(async () =>
  import('@/routes/library/tags-page').then((module) => ({ default: module.TagsPage })),
);
const VendorPage = lazy(async () =>
  import('@/routes/library/vendor-page').then((module) => ({ default: module.VendorPage })),
);
const PackageAppPage = lazy(async () =>
  import('@/routes/packages/package-app-page').then((module) => ({
    default: module.PackageAppPage,
  })),
);
const PackagePage = lazy(async () =>
  import('@/routes/packages/package-page').then((module) => ({ default: module.PackagePage })),
);
const PackagesPage = lazy(async () =>
  import('@/routes/packages/packages-page').then((module) => ({ default: module.PackagesPage })),
);
const AccountSettings = lazy(async () =>
  import('@/routes/settings/account-settings').then((module) => ({
    default: module.AccountSettings,
  })),
);
const BackupSettings = lazy(async () =>
  import('@/routes/settings/backup-settings').then((module) => ({
    default: module.BackupSettings,
  })),
);
const DataAndRetention = lazy(async () =>
  import('@/routes/settings/data-and-retention').then((module) => ({
    default: module.DataAndRetention,
  })),
);
const IconsPanel = lazy(async () =>
  import('@/routes/settings/icons-panel').then((module) => ({ default: module.IconsPanel })),
);
const InterfaceSettings = lazy(async () =>
  import('@/routes/settings/interface-settings').then((module) => ({
    default: module.InterfaceSettings,
  })),
);
const PeoplePanel = lazy(async () =>
  import('@/routes/settings/people-panel').then((module) => ({ default: module.PeoplePanel })),
);
const ApprovalsQueuePage = lazy(async () =>
  import('@/routes/settings/people/approvals-queue').then((module) => ({
    default: module.ApprovalsQueuePage,
  })),
);
const DeclinedPage = lazy(async () =>
  import('@/routes/settings/people/declined-page').then((module) => ({
    default: module.DeclinedPage,
  })),
);
const PersonDetailPage = lazy(async () =>
  import('@/routes/settings/people/person-detail-page').then((module) => ({
    default: module.PersonDetailPage,
  })),
);
const RolesPanel = lazy(async () =>
  import('@/routes/settings/roles-panel').then((module) => ({ default: module.RolesPanel })),
);
const SsoAccessPage = lazy(async () =>
  import('@/routes/settings/sso/sso-access-page').then((module) => ({
    default: module.SsoAccessPage,
  })),
);
const LogsPage = lazy(async () =>
  import('@/routes/settings/logs/logs-page').then((module) => ({ default: module.LogsPage })),
);
const LogSettingsPage = lazy(async () =>
  import('@/routes/settings/logs/log-settings-page').then((module) => ({
    default: module.LogSettingsPage,
  })),
);
const AuditPage = lazy(async () =>
  import('@/routes/settings/audit/audit-page').then((module) => ({ default: module.AuditPage })),
);
const SsoActivityPage = lazy(async () =>
  import('@/routes/settings/sso/sso-activity-page').then((module) => ({
    default: module.SsoActivityPage,
  })),
);
const SsoConnectionPage = lazy(async () =>
  import('@/routes/settings/sso/sso-connection-page').then((module) => ({
    default: module.SsoConnectionPage,
  })),
);
const SsoPage = lazy(async () =>
  import('@/routes/settings/sso/sso-page').then((module) => ({ default: module.SsoPage })),
);
const SsoRolesPage = lazy(async () =>
  import('@/routes/settings/sso/sso-roles-page').then((module) => ({
    default: module.SsoRolesPage,
  })),
);
const SsoWizardPage = lazy(async () =>
  import('@/routes/settings/sso/wizard/sso-wizard-page').then((module) => ({
    default: module.SsoWizardPage,
  })),
);
const SettingsLayout = lazy(async () =>
  import('@/routes/settings/settings-layout').then((module) => ({
    default: module.SettingsLayout,
  })),
);
const SoftwareSettings = lazy(async () =>
  import('@/routes/settings/software-settings').then((module) => ({
    default: module.SoftwareSettings,
  })),
);
const SystemMonitor = lazy(async () =>
  import('@/routes/settings/system-monitor').then((module) => ({ default: module.SystemMonitor })),
);
const WebhookCalls = lazy(async () =>
  import('@/routes/settings/webhooks-settings').then((module) => ({
    default: module.WebhookCalls,
  })),
);
const FirewallPage = lazy(async () =>
  import('@/routes/firewall/firewall-page').then((module) => ({ default: module.FirewallPage })),
);
const AddressesPage = lazy(async () =>
  import('@/routes/firewall/addresses-page').then((module) => ({ default: module.AddressesPage })),
);
const RequestsPage = lazy(async () =>
  import('@/routes/firewall/requests-page').then((module) => ({ default: module.RequestsPage })),
);
const FirewallSettings = lazy(async () =>
  import('@/routes/settings/firewall-settings').then((module) => ({
    default: module.FirewallSettings,
  })),
);
const WebhooksSettings = lazy(async () =>
  import('@/routes/settings/webhooks-settings').then((module) => ({
    default: module.WebhooksSettings,
  })),
);

/** A status that means nobody is signed in yet. */
type UnauthenticatedStatus = Exclude<SessionStatus, 'starting' | 'signed-in'>;

/** What one unauthenticated screen is, and where it lives. */
type Screen = {
  /** Its address. */
  readonly path: string;

  /** Optional eyebrow above the heading. */
  readonly eyebrow?: Message;

  /** The heading on the card. */
  readonly title: Message;

  /** The line under it. */
  readonly subtitle: Message;

  /** The form. */
  readonly form: ReactNode;

  /** Anything below the card. */
  readonly footer?: ReactNode;
};

/**
 * The unauthenticated and gate screens, by the status that produces them.
 *
 * One table, so that the address, the heading and the form cannot be changed independently of
 * each other - which is exactly how a url comes to say one thing while the page says another.
 */
const SCREENS: Readonly<Record<UnauthenticatedStatus, Screen>> = {
  'setup-required': {
    path: '/setup',
    title: defineMessage('auth.setup.title', 'Set up Nebula Home'),
    subtitle: defineMessage(
      'auth.setup.subtitle',
      'This home has no accounts yet. The first one is yours, and it owns everything.',
    ),
    form: <FirstRunForm />,
  },
  'signed-out': {
    path: '/sign-in',
    title: defineMessage('auth.signIn.title', 'Sign in'),
    subtitle: defineMessage('auth.signIn.subtitle', 'Welcome back to your home.'),
    form: <SignInForm />,
  },
  'awaiting-second-factor': {
    path: '/sign-in/two-factor',
    title: defineMessage('auth.twoFactor.title', 'One more step'),
    subtitle: defineMessage(
      'auth.twoFactor.subtitle',
      'Enter the code from your authenticator, or one of your recovery codes.',
    ),
    form: <TwoFactorForm />,
    footer: <TwoFactorFooter />,
  },
  'password-change-required': {
    path: '/sign-in/change-password',
    eyebrow: defineMessage('auth.changePassword.eyebrow', 'Action required'),
    title: defineMessage('auth.changePassword.title', 'Choose a new password'),
    subtitle: defineMessage(
      'auth.changePassword.subtitle',
      'Your temporary password must be replaced before entering Nebula.',
    ),
    form: <ChangePasswordForm />,
    footer: <ChangePasswordFooter />,
  },
};

/** Every address an unauthenticated or gate screen occupies. */
const AUTH_PATHS = new Set([
  ...Object.values(SCREENS).map((screen) => screen.path),
  SSO_CALLBACK_PATH,
]);

/**
 * Reads the screen a status calls for.
 *
 * @param status - Where the session is.
 * @returns The screen, or undefined when the session is not in an unauthenticated state.
 */
function screenFor(status: SessionStatus): Screen | undefined {
  return status === 'starting' || status === 'signed-in' ? undefined : SCREENS[status];
}

/**
 * Keeps the address in step with the session.
 *
 * Runs as an effect rather than by rendering a `Navigate`, for one reason: the address has to be
 * corrected even when the screen is already right. Somebody who is signed out and types
 * `/devices` should end up at `/sign-in` whether or not anything re-renders in between.
 *
 * @param status - Where the session is.
 * @param startPage - Where somebody with no particular destination ends up. A preference rather
 * than a constant: "open on Devices" is a thing this browser was told, and being sent to the
 * sign-in form should not quietly forget it.
 * @param pendingReturnTo - Post-SSO destination returned by `/auth/sso/complete`, when waiting.
 * @param clearPendingReturnTo - Clears `pendingReturnTo` once the router has left auth screens.
 */
function useAddressFollowsSession(
  status: SessionStatus,
  startPage: string,
  pendingReturnTo: string | null,
  clearPendingReturnTo: () => void,
): void {
  const navigate = useNavigate();
  const location = useLocation();

  // What is drawn outside the router - a toast - opens a page through it all the same.
  useEffect(() => {
    setPathOpener((path) => {
      void navigate(path);
    });
  }, [navigate]);

  useEffect(() => {
    if (status === 'starting') {
      return;
    }

    const screen = screenFor(status);

    if (screen === undefined) {
      // Signed in, and standing on a sign-in screen. Go where they were headed before they were
      // asked to sign in, or to the dashboard when they came here of their own accord.
      if (AUTH_PATHS.has(location.pathname)) {
        const requested =
          new URLSearchParams(location.search).get(RETURN_TO_PARAM) ?? pendingReturnTo;

        // No destination at all is not the same as a destination that turned out to be no good.
        // The first goes wherever this browser was told to open; the second is caller input that
        // failed, and it lands on the dashboard rather than on anything a link could choose.
        void navigate(requested === null ? startPage : safeReturnTo(requested), { replace: true });
      } else if (pendingReturnTo !== null) {
        // Clear only once the router has committed a non-auth route, avoiding a race where
        // clearing inside the navigating render re-runs this effect with `pendingReturnTo === null`.
        clearPendingReturnTo();
      }

      return;
    }

    // Leave `/sign-in/sso?flow=...` intact while signed out so the callback screen can consume
    // the single-use flow identifier before moving onward.
    if (
      location.pathname === screen.path ||
      (status === 'signed-out' && location.pathname === SSO_CALLBACK_PATH)
    ) {
      if (location.pathname === screen.path && pendingReturnTo !== null) {
        clearPendingReturnTo();
      }

      return;
    }

    // Where they were trying to go, kept so they land there rather than on the dashboard. A
    // sign-in address carries the destination it was already given (or the post-SSO return path
    // returned by `/auth/sso/complete`); anywhere else *is* the destination.
    const intended = AUTH_PATHS.has(location.pathname)
      ? (new URLSearchParams(location.search).get(RETURN_TO_PARAM) ?? pendingReturnTo)
      : `${location.pathname}${location.search}`;
    const destination = safeReturnTo(intended);
    const query =
      destination === startPage ? '' : `?${RETURN_TO_PARAM}=${encodeURIComponent(destination)}`;

    // Replace, not push: being sent to the sign-in screen is a correction, and a correction
    // that lands in the history means the back button walks into the page you cannot see.
    void navigate(`${screen.path}${query}`, { replace: true });
  }, [
    status,
    startPage,
    pendingReturnTo,
    clearPendingReturnTo,
    location.pathname,
    location.search,
    navigate,
  ]);
}

/**
 * Renders whichever half of the application the session calls for.
 *
 * @returns The tree.
 */
export function SessionRoutes() {
  const status = useSession((state) => state.status);
  const initialise = useSession((state) => state.initialise);
  const isWaitingForApi = useSession((state) => state.isWaitingForApi);
  const pendingReturnTo = useSession((state) => state.pendingReturnTo);
  const clearPendingReturnTo = useSession((state) => state.clearPendingReturnTo);
  const isHeld = useIntroHold(status !== 'starting');
  const startPage = usePreferences((state) => state.startPage);
  const setupStep = useFirstRunStep((state) => state.step);
  const ssoView = useSsoCallbackStore((state) => state.view);
  const ssoProviderLabel = useSsoCallbackStore((state) => state.providerLabel);
  const location = useLocation();

  // What is drawn below is drawn again whole when the language changes, keyed by it: a label
  // worked out once and kept - in a memo, a table, a query's selection - cannot then stay in the
  // language before. This component itself is not, so the session is not decided twice.
  const { t, i18n } = useTranslation();

  useAddressFollowsSession(status, startPage, pendingReturnTo, clearPendingReturnTo);

  useEffect(() => {
    void initialise();
  }, [initialise]);

  const screen = screenFor(status);
  const isIntro = status === 'starting' || isHeld;

  if (isIntro || screen !== undefined) {
    // The first run is two steps in one card: the card is titled by the step, and the steps
    // stand above it. The OIDC callback keeps the same frame while updating its outcome heading.
    const isSetup = status === 'setup-required' && !isIntro;
    const isSsoCallback =
      status === 'signed-out' && !isIntro && location.pathname === SSO_CALLBACK_PATH;
    const heading = isSetup
      ? firstRunHeading(setupStep)
      : isSsoCallback
        ? ssoCallbackHeading(ssoView, ssoProviderLabel)
        : undefined;
    const eyebrow = isSetup
      ? i18n.t('firstRun.stepOf', 'Step {{step}} of {{count}}', {
          step: setupStep + 1,
          count: FIRST_RUN_STEP_COUNT,
        })
      : isSsoCallback || screen?.eyebrow === undefined
        ? undefined
        : text(screen.eyebrow);
    const form = isSsoCallback ? <SsoCallback /> : screen?.form;
    const footer = isSsoCallback ? undefined : screen?.footer;
    const lead = isSsoCallback ? ssoCallbackLead(ssoView) : undefined;
    const headerAlign = isSsoCallback ? 'center' : undefined;

    return (
      <AuthLayout
        isLoading={isIntro}
        loadingNote={
          isWaitingForApi ? i18n.t('auth.waiting', 'Waiting for Nebula to answer…') : undefined
        }
        eyebrow={eyebrow}
        title={heading?.title ?? (screen === undefined ? '' : text(screen.title))}
        subtitle={heading?.subtitle ?? (screen === undefined ? '' : text(screen.subtitle))}
        isWide={isSetup}
        {...(lead === undefined ? {} : { lead })}
        {...(headerAlign === undefined ? {} : { headerAlign })}
        {...(isSetup ? { steps: <SetupSteps steps={firstRunSteps()} current={setupStep} /> } : {})}
        {...(footer === undefined ? {} : { footer })}
      >
        <Fragment key={i18n.language}>{form}</Fragment>
      </AuthLayout>
    );
  }

  return (
    <Routes key={i18n.language}>
      <Route element={<Shell />}>
        <Route index element={<Navigate to={startPage} replace />} />
        <Route path="/dashboards" element={<DashboardPage />} />
        <Route path="/dashboards/:dashboardId" element={<DashboardPage />} />
        <Route
          path="/calendar"
          element={
            <RequiresPermission permission="calendar:read" section={t('nav.calendar', 'Calendar')}>
              <CalendarPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/calendar/settings"
          element={
            <RequiresPermission permission="calendar:read" section={t('nav.calendar', 'Calendar')}>
              <CalendarSettingsPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/configuration/dashboards"
          element={
            <RequiresPermission
              permission="dashboard:manage"
              section={t('nav.dashboards', 'Dashboards')}
            >
              <DashboardsManagePage />
            </RequiresPermission>
          }
        />
        <Route
          path="/configuration/dashboards/:dashboardId/edit"
          element={
            <RequiresPermission
              permission="dashboard:manage"
              section={t('nav.dashboards', 'Dashboards')}
            >
              <DashboardEditorPage />
            </RequiresPermission>
          }
        />
        {/* The editor opens over the list, which stays mounted under it (AT1). */}
        <Route path="/automations" element={<AutomationsPage />}>
          <Route path="new" element={<TreeEditorPage />} />
          <Route path=":automationId" element={<TreeEditorPage />} />
        </Route>
        <Route path="/scenes" element={<ScenesPage />} />
        <Route path="/scenes/new" element={<SceneEditorPage />} />
        <Route path="/scenes/:sceneId" element={<SceneEditorPage />} />
        <Route path="/devices" element={<DevicesPage />} />
        <Route path="/devices/:deviceId" element={<DevicePage />} />
        <Route path="/aliases" element={<AliasesPage />} />
        <Route path="/aliases/new" element={<AliasesPage isCreating />} />
        <Route path="/aliases/:aliasId" element={<AliasPage />} />
        <Route
          path="/tags"
          element={
            <RequiresPermission permission="tag:read" section={t('nav.tags', 'Tags')}>
              <TagsPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/areas"
          element={
            <RequiresPermission permission="area:read" section={t('nav.areas', 'Areas')}>
              <AreasPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/integrations"
          element={
            <RequiresPermission
              permission="integration:read"
              section={t('nav.integrations', 'Integrations')}
            >
              <IntegrationsPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/integrations/:vendorId"
          element={
            <RequiresPermission
              permission="integration:read"
              section={t('nav.integrations', 'Integrations')}
            >
              <VendorPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <BrokersPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/matter"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <MatterBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/mqtt"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <MqttBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/modbus"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <ModbusBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/modbus/templates/:templateId"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <ModbusTemplatePage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/infrared"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <InfraredBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/infrared/remotes/:remoteId"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <InfraredRemotePage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/serial"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <SerialBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/bluetooth"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <BluetoothBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/brokers/thread"
          element={
            <RequiresPermission permission="device:read" section={t('nav.brokers', 'Brokers')}>
              <ThreadBrokerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/packages"
          element={
            <RequiresPermission permission="package:read" section={t('nav.packages', 'Packages')}>
              <PackagesPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/packages/:packageId"
          element={
            <RequiresPermission permission="package:read" section={t('nav.packages', 'Packages')}>
              <PackagePage />
            </RequiresPermission>
          }
        />
        <Route
          path="/packages/:packageId/app/*"
          element={
            <RequiresPermission permission="package:read" section={t('nav.packages', 'Packages')}>
              <PackageAppPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/containers"
          element={
            <RequiresPermission
              permission="container:read"
              section={t('nav.containers', 'Containers')}
            >
              <ContainersPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/containers/compose/:project"
          element={
            <RequiresPermission
              permission="container:read"
              section={t('nav.containers', 'Containers')}
            >
              <ComposePage />
            </RequiresPermission>
          }
        />
        <Route
          path="/containers/:name"
          element={
            <RequiresPermission
              permission="container:read"
              section={t('nav.containers', 'Containers')}
            >
              <ContainerPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/firewall"
          element={
            <RequiresPermission permission="firewall:read" section={t('nav.firewall', 'Firewall')}>
              <FirewallPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/firewall/addresses"
          element={
            <RequiresPermission permission="firewall:read" section={t('nav.firewall', 'Firewall')}>
              <AddressesPage />
            </RequiresPermission>
          }
        />
        <Route
          path="/firewall/addresses/:ip"
          element={
            <RequiresPermission permission="firewall:read" section={t('nav.firewall', 'Firewall')}>
              <RequestsPage />
            </RequiresPermission>
          }
        />

        <Route path="/settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to={DEFAULT_SETTINGS_PAGE} replace />} />
          <Route path="account" element={<AccountSettings />} />
          <Route path="interface" element={<InterfaceSettings />} />
          <Route
            path="people/users"
            element={
              <RequiresPermission
                permission="user:read"
                section={t('settings.sections.users', 'Users')}
              >
                <PeoplePanel />
              </RequiresPermission>
            }
          />
          <Route
            path="people/users/approvals"
            element={
              <RequiresOwner section={t('people.approvals.title', 'Approvals')}>
                <ApprovalsQueuePage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/users/declined"
            element={
              <RequiresOwner section={t('people.declined.title', 'Declined')}>
                <DeclinedPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/users/:userId"
            element={
              <RequiresPermission
                permission="user:read"
                section={t('settings.sections.users', 'Users')}
              >
                <PersonDetailPage />
              </RequiresPermission>
            }
          />
          <Route
            path="people/roles"
            element={
              <RequiresPermission
                permission="user:read"
                section={t('settings.sections.roles', 'Roles')}
              >
                <RolesPanel />
              </RequiresPermission>
            }
          />
          <Route
            path="people/audit"
            element={
              <RequiresPermission permission="audit:read" section={t('audit.title', 'Audit trail')}>
                <AuditPage />
              </RequiresPermission>
            }
          />
          <Route
            path="people/sso"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/sso/setup"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoWizardPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/sso/connection"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoConnectionPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/sso/access"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoAccessPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/sso/roles"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoRolesPage />
              </RequiresOwner>
            }
          />
          <Route
            path="people/sso/activity"
            element={
              <RequiresOwner section={t('settings.sso.label', 'Single sign-on')}>
                <SsoActivityPage />
              </RequiresOwner>
            }
          />
          <Route
            path="system/monitor"
            element={
              <RequiresPermission
                permission="system:read"
                section={t('settings.sections.monitor', 'Monitor')}
              >
                <SystemMonitor />
              </RequiresPermission>
            }
          />
          <Route
            path="system/logs"
            element={
              <RequiresPermission permission="logs:read" section={t('logs.title', 'Logs')}>
                <LogsPage />
              </RequiresPermission>
            }
          />
          <Route
            path="system/logs/settings"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('logs.settings.title', 'Log settings')}
              >
                <LogSettingsPage />
              </RequiresPermission>
            }
          />
          <Route
            path="system/software"
            element={
              <RequiresPermission
                permission="system:read"
                section={t('settings.sections.software', 'Software')}
              >
                <SoftwareSettings />
              </RequiresPermission>
            }
          />
          <Route
            path="system/backup"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('settings.sections.backup', 'Backup')}
              >
                <BackupSettings />
              </RequiresPermission>
            }
          />
          <Route
            path="data/retention"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('settings.sections.retention', 'Retention')}
              >
                <DataAndRetention />
              </RequiresPermission>
            }
          />
          <Route
            path="network/webhooks"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('settings.sections.webhooks', 'Webhooks')}
              >
                <WebhooksSettings />
              </RequiresPermission>
            }
          />
          <Route
            path="network/firewall"
            element={
              <RequiresPermission
                permission="firewall:read"
                section={t('settings.sections.firewall', 'Firewall')}
              >
                <FirewallSettings />
              </RequiresPermission>
            }
          />
          <Route
            path="network/webhooks/calls"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('settings.sections.webhooks', 'Webhooks')}
              >
                <WebhookCalls />
              </RequiresPermission>
            }
          />
          <Route
            path="customise/icons"
            element={
              <RequiresPermission
                permission="settings:read"
                section={t('settings.sections.icons', 'Icons')}
              >
                <IconsPanel />
              </RequiresPermission>
            }
          />
          <Route path="*" element={<Navigate to={DEFAULT_SETTINGS_PAGE} replace />} />
        </Route>
        <Route path="*" element={<PagePlaceholder />} />
      </Route>
    </Routes>
  );
}
