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
import { Fragment, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';

import { Loading } from '@nebulahome/ui';

import { useSession, type SessionStatus } from '@/auth/session-store';
import { defineMessage, text, type Message } from '@/i18n/messages';
import { loadable } from '@/lib/loadable';
import { setPathOpener } from '@/lib/open-path';
import { AuthLayout } from '@/routes/auth-layout';
import { ChangePasswordFooter, ChangePasswordForm } from '@/routes/change-password';
import { FirstRun, useFirstRunFrame } from '@/routes/first-run';
import { knowPages } from '@/routes/pages';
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

// Every page's code is read when it is first opened, or ahead of it (`use-preload.ts`), so signing in
// does not wait for all of them.
const ComposePage = loadable(
  async () => (await import('@/routes/containers/compose-page')).ComposePage,
);
const ContainerPage = loadable(
  async () => (await import('@/routes/containers/container-page')).ContainerPage,
);
const ContainersPage = loadable(
  async () => (await import('@/routes/containers/containers-page')).ContainersPage,
);
const DashboardEditorPage = loadable(
  async () => (await import('@/routes/dashboard/dashboard-editor-page')).DashboardEditorPage,
);
const DashboardPage = loadable(
  async () => (await import('@/routes/dashboard/dashboard-page')).DashboardPage,
);
const CalendarPage = loadable(
  async () => (await import('@/routes/calendar/calendar-page')).CalendarPage,
);
const CalendarSettingsPage = loadable(
  async () =>
    (await import('@/routes/calendar/settings/calendar-settings-page')).CalendarSettingsPage,
);
const DashboardsManagePage = loadable(
  async () => (await import('@/routes/dashboard/dashboards-manage-page')).DashboardsManagePage,
);
const AliasPage = loadable(
  async () => (await import('@/routes/library/aliases/alias-page')).AliasPage,
);
const AliasesPage = loadable(
  async () => (await import('@/routes/library/aliases/aliases-page')).AliasesPage,
);
const AreasPage = loadable(async () => (await import('@/routes/library/areas-page')).AreasPage);
const TreeEditorPage = loadable(
  async () => (await import('@/routes/library/automation-tree/tree-editor-page')).TreeEditorPage,
  // It opens over the list, which stays: its wait is laid over it, not beside it.
  () => (
    <div className="pointer-events-none absolute inset-0 flex animate-loading-in bg-veil">
      <Loading size="page" />
    </div>
  ),
);
const AutomationsPage = loadable(
  async () => (await import('@/routes/library/automations-page')).AutomationsPage,
);
const BluetoothBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-bluetooth-page')).BluetoothBrokerPage,
);
const InfraredRemotePage = loadable(
  async () => (await import('@/routes/library/broker-infrared/remote-page')).InfraredRemotePage,
);
const InfraredBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-infrared-page')).InfraredBrokerPage,
);
const MatterBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-matter-page')).MatterBrokerPage,
);
const ModbusTemplatePage = loadable(
  async () =>
    (await import('@/routes/library/broker-modbus/template-editor/template-page'))
      .ModbusTemplatePage,
);
const ModbusBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-modbus-page')).ModbusBrokerPage,
);
const MqttBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-mqtt-page')).MqttBrokerPage,
);
const SerialBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-serial-page')).SerialBrokerPage,
);
const ThreadBrokerPage = loadable(
  async () => (await import('@/routes/library/broker-thread-page')).ThreadBrokerPage,
);
const BrokersPage = loadable(
  async () => (await import('@/routes/library/brokers-page')).BrokersPage,
);
const DevicePage = loadable(
  async () => (await import('@/routes/library/device/device-page')).DevicePage,
);
const DevicesPage = loadable(
  async () => (await import('@/routes/library/devices-page')).DevicesPage,
);
const IntegrationsPage = loadable(
  async () => (await import('@/routes/library/integrations-page')).IntegrationsPage,
);
const SceneEditorPage = loadable(
  async () => (await import('@/routes/library/scene-editor/scene-editor-page')).SceneEditorPage,
);
const ScenesPage = loadable(async () => (await import('@/routes/library/scenes-page')).ScenesPage);
const TagsPage = loadable(async () => (await import('@/routes/library/tags-page')).TagsPage);
const VendorPage = loadable(async () => (await import('@/routes/library/vendor-page')).VendorPage);
const PackageAppPage = loadable(
  async () => (await import('@/routes/packages/package-app-page')).PackageAppPage,
);
const PackagePage = loadable(
  async () => (await import('@/routes/packages/package-page')).PackagePage,
);
const PackagesPage = loadable(
  async () => (await import('@/routes/packages/packages-page')).PackagesPage,
);
const AccountSettings = loadable(
  async () => (await import('@/routes/settings/account-settings')).AccountSettings,
);
const BackupSettings = loadable(
  async () => (await import('@/routes/settings/backup-settings')).BackupSettings,
);
const DataAndRetention = loadable(
  async () => (await import('@/routes/settings/data-and-retention')).DataAndRetention,
);
const IconsPanel = loadable(async () => (await import('@/routes/settings/icons-panel')).IconsPanel);
const InterfaceSettings = loadable(
  async () => (await import('@/routes/settings/interface-settings')).InterfaceSettings,
);
const PeoplePanel = loadable(
  async () => (await import('@/routes/settings/people-panel')).PeoplePanel,
);
const ApprovalsQueuePage = loadable(
  async () => (await import('@/routes/settings/people/approvals-queue')).ApprovalsQueuePage,
);
const DeclinedPage = loadable(
  async () => (await import('@/routes/settings/people/declined-page')).DeclinedPage,
);
const PersonDetailPage = loadable(
  async () => (await import('@/routes/settings/people/person-detail-page')).PersonDetailPage,
);
const RolesPanel = loadable(async () => (await import('@/routes/settings/roles-panel')).RolesPanel);
const SsoAccessPage = loadable(
  async () => (await import('@/routes/settings/sso/sso-access-page')).SsoAccessPage,
);
const LogsPage = loadable(async () => (await import('@/routes/settings/logs/logs-page')).LogsPage);
const LogSettingsPage = loadable(
  async () => (await import('@/routes/settings/logs/log-settings-page')).LogSettingsPage,
);
const AuditPage = loadable(
  async () => (await import('@/routes/settings/audit/audit-page')).AuditPage,
);
const SsoActivityPage = loadable(
  async () => (await import('@/routes/settings/sso/sso-activity-page')).SsoActivityPage,
);
const SsoConnectionPage = loadable(
  async () => (await import('@/routes/settings/sso/sso-connection-page')).SsoConnectionPage,
);
const SsoPage = loadable(async () => (await import('@/routes/settings/sso/sso-page')).SsoPage);
const SsoRolesPage = loadable(
  async () => (await import('@/routes/settings/sso/sso-roles-page')).SsoRolesPage,
);
const SsoWizardPage = loadable(
  async () => (await import('@/routes/settings/sso/wizard/sso-wizard-page')).SsoWizardPage,
);
const SettingsLayout = loadable(
  async () => (await import('@/routes/settings/settings-layout')).SettingsLayout,
);
const SoftwareSettings = loadable(
  async () => (await import('@/routes/settings/software-settings')).SoftwareSettings,
);
const SystemMonitor = loadable(
  async () => (await import('@/routes/settings/system-monitor')).SystemMonitor,
);
const WebhookCalls = loadable(
  async () => (await import('@/routes/settings/webhooks-settings')).WebhookCalls,
);
const FirewallPage = loadable(
  async () => (await import('@/routes/firewall/firewall-page')).FirewallPage,
);
const AddressesPage = loadable(
  async () => (await import('@/routes/firewall/addresses-page')).AddressesPage,
);
const RequestsPage = loadable(
  async () => (await import('@/routes/firewall/requests-page')).RequestsPage,
);
const FirewallSettings = loadable(
  async () => (await import('@/routes/settings/firewall-settings')).FirewallSettings,
);
const WebhooksSettings = loadable(
  async () => (await import('@/routes/settings/webhooks-settings')).WebhooksSettings,
);

/** A status that means nobody is signed in yet. */
type UnauthenticatedStatus = Exclude<SessionStatus, 'starting' | 'signed-in'>;

/** What one unauthenticated screen is, and where it lives. */
type Screen = {
  /** Its address. */
  readonly path: string;

  /** Optional eyebrow above the heading. */
  readonly eyebrow?: Message;

  /** The heading on the card. The first run says its own, screen by screen. */
  readonly title?: Message;

  /** The line under it. */
  readonly subtitle?: Message;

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
    form: <FirstRun />,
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
  const isIntroHeld = useIntroHold(status !== 'starting');
  const startPage = usePreferences((state) => state.startPage);
  const isIntro = status === 'starting' || isIntroHeld;
  const firstRun = useFirstRunFrame(status, isIntro);
  const ssoView = useSsoCallbackStore((state) => state.view);
  const ssoProviderLabel = useSsoCallbackStore((state) => state.providerLabel);
  const location = useLocation();

  // What is drawn below is drawn again whole when the language changes, keyed by it: a label
  // worked out once and kept - in a memo, a table, a query's selection - cannot then stay in the
  // language before. This component itself is not, so the session is not decided twice.
  const { i18n } = useTranslation();

  // The account the first run made signs in at once; its last screen stays until somebody comes in.
  const shown: SessionStatus = firstRun === null ? status : 'setup-required';

  useAddressFollowsSession(shown, startPage, pendingReturnTo, clearPendingReturnTo);

  useEffect(() => {
    void initialise();
  }, [initialise]);

  const screen = screenFor(shown);

  if (isIntro || screen !== undefined) {
    // The first run titles the frame screen by screen. The OIDC callback keeps the same frame
    // while updating its outcome heading.
    const isSsoCallback =
      status === 'signed-out' && !isIntro && location.pathname === SSO_CALLBACK_PATH;
    const heading = isSsoCallback ? ssoCallbackHeading(ssoView, ssoProviderLabel) : undefined;
    const eyebrow =
      isSsoCallback || screen?.eyebrow === undefined ? undefined : text(screen.eyebrow);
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
        title={heading?.title ?? (screen?.title === undefined ? '' : text(screen.title))}
        subtitle={
          heading?.subtitle ?? (screen?.subtitle === undefined ? '' : text(screen.subtitle))
        }
        {...firstRun}
        {...(lead === undefined ? {} : { lead })}
        {...(headerAlign === undefined ? {} : { headerAlign })}
        {...(footer === undefined ? {} : { footer })}
      >
        <Fragment key={i18n.language}>{form}</Fragment>
      </AuthLayout>
    );
  }

  return <Pages key={i18n.language} startPage={startPage} />;
}

/** What the signed-in half needs. */
type PagesProps = {
  /** Where somebody with no particular destination ends up. */
  readonly startPage: string;
};

/**
 * Every page, in the shell, at its address.
 *
 * @param props - See {@link PagesProps}.
 * @returns The page the address names.
 */
function Pages(props: PagesProps) {
  const { t } = useTranslation();
  const { startPage } = props;
  const pages = (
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
  );

  // Asked which page an address opens before it is opened, to read it ahead.
  useEffect(() => {
    knowPages(pages);
  });

  return <Routes>{pages}</Routes>;
}
