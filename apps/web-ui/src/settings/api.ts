/**
 * Every call the settings section makes, one function per endpoint.
 *
 * As in `auth/api.ts`, each names the contract schema its answer must satisfy rather than
 * declaring a response type here. A type written in this file could agree with the server today
 * and stop agreeing after a deployment, and nothing would say so.
 *
 * The endpoints that answer `204` are validated against `z.undefined()`. That is not ceremony:
 * it is the assertion that they still answer with nothing, so an endpoint that starts returning
 * a body fails here rather than having it silently dropped.
 */
import { z } from 'zod';

import {
  accessTokenViewSchema,
  createAccessTokenResponseSchema,
  resetPasswordResponseSchema,
  roleViewSchema,
  sessionViewSchema,
  settingsResponseSchema,
  ssoAccessViewSchema,
  ssoActivityResponseSchema,
  ssoApprovalsPageSchema,
  ssoBulkApprovalsResponseSchema,
  ssoConnectionViewSchema,
  ssoDeclinedListResponseSchema,
  ssoLastSyncResultSchema,
  ssoLdapPreviewResponseSchema,
  ssoMatchPreviewResponseSchema,
  ssoMergePreviewResponseSchema,
  ssoMergeResponseSchema,
  ssoOverviewResponseSchema,
  ssoProviderOverviewSchema,
  ssoRelinkPreviewResponseSchema,
  ssoRolesViewSchema,
  ssoTestConnectionResponseSchema,
  ssoTestSignInResultSchema,
  ssoTestSignInStartResponseSchema,
  ssoTurnOffPreviewResponseSchema,
  ssoTurnOffResponseSchema,
  ssoUnlinkUserResponseSchema,
  transferAutomationsResponseSchema,
  twoFactorConfirmResponseSchema,
  twoFactorSetupResponseSchema,
  userViewSchema,
  type AccessTokenView,
  type ConfirmPasswordBody,
  type CreateAccessTokenRequest,
  type CreateAccessTokenResponse,
  type CreateUserRequest,
  type JsonValue,
  type ResetPasswordRequest,
  type ResetPasswordResponse,
  type RoleCreate,
  type RoleUpdate,
  type RoleView,
  type SessionView,
  type SetAvatarRequest,
  type SettingsResponse,
  type SsoAccessView,
  type SsoActivateRequest,
  type SsoActivityQuery,
  type SsoActivityResponse,
  type SsoApprovalsPage,
  type SsoApprovalsQuery,
  type SsoApproveIdentityRequest,
  type SsoBulkApprovalsRequest,
  type SsoBulkApprovalsResponse,
  type SsoConnectionView,
  type SsoDeclinedListResponse,
  type SsoHybridUpdate,
  type SsoLastSyncResult,
  type SsoLdapPreviewRequest,
  type SsoLdapPreviewResponse,
  type SsoLinkUserRequest,
  type SsoMatchPreviewRequest,
  type SsoMatchPreviewResponse,
  type SsoMergePreviewRequest,
  type SsoMergePreviewResponse,
  type SsoMergeRequest,
  type SsoMergeResponse,
  type SsoOverviewResponse,
  type SsoProviderOverview,
  type SsoRelinkApplyRequest,
  type SsoRelinkPreviewResponse,
  type SsoRolesView,
  type SsoSwitchRequest,
  type SsoTestConnectionRequest,
  type SsoTestConnectionResponse,
  type SsoTestSignInResult,
  type SsoTestSignInStartResponse,
  type SsoTurnOffPreviewResponse,
  type SsoTurnOffRequest,
  type SsoTurnOffResponse,
  type SsoUnlinkUserRequest,
  type SsoUnlinkUserResponse,
  type TransferAutomationsRequest,
  type TransferAutomationsResponse,
  type TwoFactorConfirmResponse,
  type TwoFactorSetupResponse,
  type UpdateSsoAccess,
  type UpdateSsoConnection,
  type UpdateSsoRoles,
  type UpdateUserRequest,
  type UserView,
} from '@nebulahome/contracts';

import { apiRequest, collectionSchema } from '@/lib/api-client';

/**
 * Lists everyone with an account.
 *
 * @param signal - Cancels the request.
 * @returns Every living account.
 */
export async function fetchUsers(signal?: AbortSignal): Promise<UserView[]> {
  const { items } = await apiRequest('/users', collectionSchema(userViewSchema), {
    signal,
  });

  return items;
}

/**
 * Creates an account.
 *
 * @param request - The account to create.
 * @returns The new account.
 */
export async function createUser(request: CreateUserRequest): Promise<UserView> {
  return apiRequest('/users', userViewSchema, { method: 'POST', body: request });
}

/**
 * Changes an account.
 *
 * @param userId - Whose.
 * @param request - What to change.
 * @returns The account as it now stands.
 */
export async function updateUser(userId: string, request: UpdateUserRequest): Promise<UserView> {
  return apiRequest(`/users/${userId}`, userViewSchema, { method: 'PATCH', body: request });
}

/**
 * Deletes an account.
 *
 * @param userId - Whose.
 */
export async function deleteUser(userId: string): Promise<void> {
  await apiRequest(`/users/${userId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Stores a picture for an account.
 *
 * @param userId - Whose.
 * @param upload - The resized image and its format.
 * @returns The account as it now stands.
 */
export async function setAvatar(userId: string, upload: SetAvatarRequest): Promise<UserView> {
  return apiRequest(`/users/${userId}/avatar`, userViewSchema, { method: 'PUT', body: upload });
}

/**
 * Removes the picture from an account.
 *
 * @param userId - Whose.
 */
export async function removeAvatar(userId: string): Promise<void> {
  await apiRequest(`/users/${userId}/avatar`, z.undefined(), { method: 'DELETE' });
}

/**
 * Lists the roles and what each one grants.
 *
 * @param signal - Cancels the request.
 * @returns Every role.
 */
export async function fetchRoles(signal?: AbortSignal): Promise<RoleView[]> {
  const { items } = await apiRequest('/roles', collectionSchema(roleViewSchema), {
    signal,
  });

  return items;
}

/**
 * Makes a custom role, perhaps from another role's permissions.
 *
 * @param request - Its name, description, icon and the role to start from.
 * @returns The role.
 */
export async function createRole(request: RoleCreate): Promise<RoleView> {
  return apiRequest('/roles', roleViewSchema, { method: 'POST', body: request });
}

/**
 * Changes a custom role's details or its whole set of permissions.
 *
 * @param roleId - Which.
 * @param request - What to change.
 * @returns The role as it now stands.
 */
export async function updateRole(roleId: string, request: RoleUpdate): Promise<RoleView> {
  return apiRequest(`/roles/${roleId}`, roleViewSchema, { method: 'PATCH', body: request });
}

/**
 * Deletes a custom role.
 *
 * @param roleId - Which.
 * @param moveTo - The key of the role its people move to; needed when it has any.
 */
export async function deleteRole(roleId: string, moveTo?: string): Promise<void> {
  const query = moveTo === undefined ? '' : `?moveTo=${encodeURIComponent(moveTo)}`;

  await apiRequest(`/roles/${roleId}${query}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Changes your own password.
 *
 * @param currentPassword - The one in use now, which the endpoint requires even though the
 * caller is already authenticated.
 * @param newPassword - The new one.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await apiRequest('/users/me/password', z.undefined(), {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
}

/**
 * Lists your own signed-in browsers and apps.
 *
 * @param signal - Cancels the request.
 * @returns Every session, the current one marked.
 */
export async function fetchSessions(signal?: AbortSignal): Promise<SessionView[]> {
  const { items } = await apiRequest('/users/me/sessions', collectionSchema(sessionViewSchema), {
    signal,
  });

  return items;
}

/**
 * Ends one of your own sessions.
 *
 * @param sessionId - Which one.
 */
export async function revokeSession(sessionId: string): Promise<void> {
  await apiRequest(`/users/me/sessions/${sessionId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Lists your own personal access tokens.
 *
 * @param signal - Cancels the request.
 * @returns Every token, without its secret.
 */
export async function fetchAccessTokens(signal?: AbortSignal): Promise<AccessTokenView[]> {
  const { items } = await apiRequest('/users/me/tokens', collectionSchema(accessTokenViewSchema), {
    signal,
  });

  return items;
}

/**
 * Issues a personal access token.
 *
 * @param request - What to call it and what it may do.
 * @returns The token and its secret, which is the only time the secret exists.
 */
export async function createAccessToken(
  request: CreateAccessTokenRequest,
): Promise<CreateAccessTokenResponse> {
  return apiRequest('/users/me/tokens', createAccessTokenResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Revokes one of your own personal access tokens.
 *
 * @param tokenId - Which one.
 */
export async function revokeAccessToken(tokenId: string): Promise<void> {
  await apiRequest(`/users/me/tokens/${tokenId}`, z.undefined(), { method: 'DELETE' });
}

/**
 * Begins two-factor enrolment.
 *
 * Nothing is enforced yet at this point: the secret is stored unconfirmed, and only confirming
 * a generated code turns it on.
 *
 * @returns The secret and the `otpauth://` URI.
 */
export async function beginTwoFactorEnrolment(): Promise<TwoFactorSetupResponse> {
  return apiRequest('/users/me/two-factor', twoFactorSetupResponseSchema, { method: 'POST' });
}

/**
 * Confirms two-factor enrolment.
 *
 * @param code - A code from the authenticator, proving it was set up correctly.
 * @returns The recovery codes, shown exactly once.
 */
export async function confirmTwoFactorEnrolment(code: string): Promise<TwoFactorConfirmResponse> {
  return apiRequest('/users/me/two-factor/confirm', twoFactorConfirmResponseSchema, {
    method: 'POST',
    body: { code },
  });
}

/**
 * Turns two-factor authentication off.
 */
export async function disableTwoFactor(): Promise<void> {
  await apiRequest('/users/me/two-factor', z.undefined(), { method: 'DELETE' });
}

/**
 * Reads the settings the server holds.
 *
 * @param signal - Cancels the request.
 * @returns Every setting, its default, and who last changed it.
 */
export async function fetchServerSettings(signal?: AbortSignal): Promise<SettingsResponse> {
  return apiRequest('/settings', settingsResponseSchema, {
    signal,
  });
}

/**
 * Changes settings the server holds.
 *
 * @param changes - The settings to change, by key. Sent as a partial map so that two people
 * editing different settings at the same time do not overwrite each other.
 * @returns Every setting as it now stands, which is not necessarily what was asked for: one key
 * can be refused because of another.
 */
export async function updateServerSettings(
  changes: Readonly<Record<string, JsonValue>>,
): Promise<SettingsResponse> {
  return apiRequest('/settings', settingsResponseSchema, { method: 'PATCH', body: { changes } });
}

/**
 * Builds a URL query string omitting unset or empty values.
 *
 * @param params - Query parameters keyed by name.
 * @returns Encoded query string starting with `?`, or an empty string.
 */
function toQuery(params: Readonly<Record<string, string | number | undefined>>): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }

  const encoded = search.toString();

  return encoded === '' ? '' : `?${encoded}`;
}

/**
 * Fetches one account in detail, including sign-in sources and automation counts.
 *
 * @param userId - Whose account.
 * @param signal - Cancels the request.
 * @returns The account.
 */
export async function fetchUser(userId: string, signal?: AbortSignal): Promise<UserView> {
  return apiRequest(`/users/${encodeURIComponent(userId)}`, userViewSchema, { signal });
}

/**
 * Links an existing external SSO identity to a local account (owner-only).
 *
 * @param userId - Target local account.
 * @param request - Identity to link, directory sync preference, and optional password confirmation.
 * @returns The updated account.
 */
export async function linkUserSso(userId: string, request: SsoLinkUserRequest): Promise<UserView> {
  return apiRequest(`/users/${encodeURIComponent(userId)}/link-sso`, userViewSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Unlinks a user's SSO identity while keeping them active locally (owner-only).
 *
 * @param userId - Target account.
 * @param request - Optional owner password confirmation.
 * @returns Conversion summary including any one-time password shown once.
 */
export async function unlinkUserSso(
  userId: string,
  request: SsoUnlinkUserRequest = {},
): Promise<SsoUnlinkUserResponse> {
  return apiRequest(
    `/users/${encodeURIComponent(userId)}/unlink-sso`,
    ssoUnlinkUserResponseSchema,
    {
      method: 'POST',
      body: request,
    },
  );
}

/**
 * Resets a local or hybrid user's password to a generated one-time value (owner-only).
 *
 * @param userId - Target account.
 * @param request - Optional owner password confirmation.
 * @returns The generated one-time password, shown once.
 */
export async function resetUserPassword(
  userId: string,
  request: ResetPasswordRequest = {},
): Promise<ResetPasswordResponse> {
  return apiRequest(
    `/users/${encodeURIComponent(userId)}/reset-password`,
    resetPasswordResponseSchema,
    { method: 'POST', body: request },
  );
}

/**
 * Removes a single SSO user's hybrid backup local password (owner-only).
 *
 * @param userId - Target account.
 * @param request - Optional owner password confirmation.
 */
export async function removeUserLocalPassword(
  userId: string,
  request: ConfirmPasswordBody = {},
): Promise<void> {
  await apiRequest(`/users/${encodeURIComponent(userId)}/local-password`, z.undefined(), {
    method: 'DELETE',
    body: request,
  });
}

/**
 * Resets another user's two-factor enrolment (owner-only).
 *
 * @param userId - Target account.
 * @param request - Optional owner password confirmation.
 */
export async function resetUserTwoFactor(
  userId: string,
  request: ConfirmPasswordBody = {},
): Promise<void> {
  await apiRequest(`/users/${encodeURIComponent(userId)}/two-factor`, z.undefined(), {
    method: 'DELETE',
    body: request,
  });
}

/**
 * Revokes all sessions and active sockets for another user (owner-only).
 *
 * @param userId - Target account.
 */
export async function signOutUserEverywhere(userId: string): Promise<void> {
  await apiRequest(`/users/${encodeURIComponent(userId)}/sign-out`, z.undefined(), {
    method: 'POST',
  });
}

/**
 * Transfers ownership of a user's automations to another account (owner-only).
 *
 * @param userId - Current creator account.
 * @param request - Target owner and transfer scope.
 * @returns Summary of transferred automations.
 */
export async function transferUserAutomations(
  userId: string,
  request: TransferAutomationsRequest,
): Promise<TransferAutomationsResponse> {
  return apiRequest(
    `/users/${encodeURIComponent(userId)}/transfer-automations`,
    transferAutomationsResponseSchema,
    { method: 'POST', body: request },
  );
}

/**
 * Previews resources that will move when merging an SSO account and a local account.
 *
 * @param request - Accounts to merge and chosen winner.
 * @returns Impact preview.
 */
export async function previewUserMerge(
  request: SsoMergePreviewRequest,
): Promise<SsoMergePreviewResponse> {
  return apiRequest('/users/merge/preview', ssoMergePreviewResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Executes a transactional merge of an SSO account and a local account (owner-only).
 *
 * @param request - Accounts to merge, chosen winner, and optional password confirmation.
 * @returns Summary of reassigned resources.
 */
export async function mergeUsers(request: SsoMergeRequest): Promise<SsoMergeResponse> {
  return apiRequest('/users/merge', ssoMergeResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Fetches the SSO overview, health rollup, and pending/conflict/relink counts (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Overview payload (`provider` is null before setup).
 */
export async function fetchSsoOverview(signal?: AbortSignal): Promise<SsoOverviewResponse> {
  return apiRequest('/sso', ssoOverviewResponseSchema, { signal });
}

/**
 * Fetches the SSO connection configuration with masked secrets (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Connection settings.
 */
export async function fetchSsoConnection(signal?: AbortSignal): Promise<SsoConnectionView> {
  return apiRequest('/sso/connection', ssoConnectionViewSchema, { signal });
}

/**
 * Updates the SSO provider label, public URL, or connection settings (owner-only).
 *
 * @param request - Changes and optional owner password confirmation.
 * @returns Updated connection view.
 */
export async function updateSsoConnection(
  request: UpdateSsoConnection,
): Promise<SsoConnectionView> {
  return apiRequest('/sso/connection', ssoConnectionViewSchema, {
    method: 'PUT',
    body: request,
  });
}

/**
 * Probes an OIDC discovery document or LDAP TLS service bind (owner-only).
 *
 * @param request - Candidate provider settings to verify.
 * @returns Diagnostic result and TLS certificate metadata.
 */
export async function testSsoConnection(
  request: SsoTestConnectionRequest,
): Promise<SsoTestConnectionResponse> {
  return apiRequest('/sso/test-connection', ssoTestConnectionResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Starts a dry-run OIDC diagnostic sign-in flow (owner-only).
 *
 * @returns Authorization URL and flow id to poll.
 */
export async function startSsoTestSignIn(): Promise<SsoTestSignInStartResponse> {
  return apiRequest('/sso/test-sign-in/start', ssoTestSignInStartResponseSchema, {
    method: 'POST',
  });
}

/**
 * Polls the result of a dry-run OIDC diagnostic sign-in flow (owner-only).
 *
 * @param flowId - Diagnostic flow id returned by {@link startSsoTestSignIn}.
 * @param signal - Cancels the request.
 * @returns Diagnostic outcome and claim summary.
 */
export async function fetchSsoTestSignInResult(
  flowId: string,
  signal?: AbortSignal,
): Promise<SsoTestSignInResult> {
  return apiRequest(`/sso/test-sign-in/${encodeURIComponent(flowId)}`, ssoTestSignInResultSchema, {
    signal,
  });
}

/**
 * Samples organizational units, users, and groups from an LDAP directory (owner-only).
 *
 * @param request - Candidate LDAP config and sample limit.
 * @returns Preview payload for wizard Step 3.
 */
export async function previewSsoLdap(
  request: SsoLdapPreviewRequest,
): Promise<SsoLdapPreviewResponse> {
  return apiRequest('/sso/ldap/preview', ssoLdapPreviewResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Previews local accounts that match external identities before activation or switch (owner-only).
 *
 * @param request - Candidate provider config and access policy.
 * @returns Match candidates and account counts.
 */
export async function previewSsoMatches(
  request: SsoMatchPreviewRequest,
): Promise<SsoMatchPreviewResponse> {
  return apiRequest('/sso/match-preview', ssoMatchPreviewResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Activates initial SSO configuration (owner-only).
 *
 * @param request - Full provider config, access matrix, role defaults, and confirmation password.
 * @returns Active provider overview.
 */
export async function activateSso(request: SsoActivateRequest): Promise<SsoProviderOverview> {
  return apiRequest('/sso/activate', ssoProviderOverviewSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Atomically switches the active SSO provider to a new configuration (owner-only).
 *
 * @param request - Replacement provider config, access matrix, and confirmation password.
 * @returns Newly active provider overview.
 */
export async function switchSsoProvider(request: SsoSwitchRequest): Promise<SsoProviderOverview> {
  return apiRequest('/sso/switch', ssoProviderOverviewSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Toggles hybrid local backup passwords for SSO-linked users (owner-only).
 *
 * @param request - Desired flag and optional owner password confirmation.
 * @returns Updated provider overview.
 */
export async function updateSsoHybrid(request: SsoHybridUpdate): Promise<SsoProviderOverview> {
  return apiRequest('/sso/hybrid', ssoProviderOverviewSchema, {
    method: 'PUT',
    body: request,
  });
}

/**
 * Triggers an immediate LDAP directory sync or OIDC refresh-token check (owner-only).
 *
 * @returns Sync outcome summary.
 */
export async function syncSso(): Promise<SsoLastSyncResult> {
  return apiRequest('/sso/sync', ssoLastSyncResultSchema, { method: 'POST' });
}

/**
 * Fetches the multi-group SSO access matrix and known provider groups (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Access policy configuration.
 */
export async function fetchSsoAccess(signal?: AbortSignal): Promise<SsoAccessView> {
  return apiRequest('/sso/access', ssoAccessViewSchema, { signal });
}

/**
 * Saves the multi-group SSO access matrix (owner-only).
 *
 * @param request - Updated access policy rules and optional confirmation password.
 * @returns Updated access policy view.
 */
export async function updateSsoAccess(request: UpdateSsoAccess): Promise<SsoAccessView> {
  return apiRequest('/sso/access', ssoAccessViewSchema, {
    method: 'PUT',
    body: request,
  });
}

/**
 * Fetches SSO group-to-role mappings and eligible roles (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Role mappings view.
 */
export async function fetchSsoRoles(signal?: AbortSignal): Promise<SsoRolesView> {
  return apiRequest('/sso/roles', ssoRolesViewSchema, { signal });
}

/**
 * Saves SSO group-to-role mappings and default role (owner-only).
 *
 * @param request - Updated role mappings and optional confirmation password.
 * @returns Updated role mappings view.
 */
export async function updateSsoRoles(request: UpdateSsoRoles): Promise<SsoRolesView> {
  return apiRequest('/sso/roles', ssoRolesViewSchema, {
    method: 'PUT',
    body: request,
  });
}

/**
 * Fetches 24-hour reachability samples and sanitized SSO activity entries (owner-only).
 *
 * @param params - Optional filter and cursor parameters.
 * @param signal - Cancels the request.
 * @returns Health buckets and activity page.
 */
export async function fetchSsoActivity(
  params: Partial<SsoActivityQuery> = {},
  signal?: AbortSignal,
): Promise<SsoActivityResponse> {
  const query = toQuery({
    filter: params.filter,
    limit: params.limit,
    cursor: params.cursor,
  });

  return apiRequest(`/sso/activity${query}`, ssoActivityResponseSchema, { signal });
}

/**
 * Previews how linked users convert to local accounts if SSO is turned off (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Per-user conversion preview.
 */
export async function fetchSsoTurnOffPreview(
  signal?: AbortSignal,
): Promise<SsoTurnOffPreviewResponse> {
  return apiRequest('/sso/turn-off/preview', ssoTurnOffPreviewResponseSchema, { signal });
}

/**
 * Disables SSO and converts selected users to local accounts (owner-only).
 *
 * @param request - Users to keep active and optional owner password confirmation.
 * @returns Counts and any generated one-time passwords returned once.
 */
export async function turnOffSso(request: SsoTurnOffRequest): Promise<SsoTurnOffResponse> {
  return apiRequest('/sso/turn-off', ssoTurnOffResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Fetches a cursor-paginated page of pending and conflicting SSO identities (owner-only).
 *
 * @param params - Search query, status filter, group filter, limit, and cursor.
 * @param signal - Cancels the request.
 * @returns Approvals queue page and counts.
 */
export async function fetchSsoApprovals(
  params: Partial<SsoApprovalsQuery> = {},
  signal?: AbortSignal,
): Promise<SsoApprovalsPage> {
  const query = toQuery({
    q: params.q,
    status: params.status,
    group: params.group,
    limit: params.limit,
    cursor: params.cursor,
  });

  return apiRequest(`/sso/approvals${query}`, ssoApprovalsPageSchema, { signal });
}

/**
 * Approves a pending identity or resolves a conflict (owner-only).
 *
 * @param identityId - Pending external identity id.
 * @param request - Optional username override, conflict choice, role override, or password.
 * @returns The created or linked account.
 */
export async function approveSsoIdentity(
  identityId: string,
  request: SsoApproveIdentityRequest = {},
): Promise<UserView> {
  return apiRequest(`/sso/approvals/${encodeURIComponent(identityId)}/approve`, userViewSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Declines a pending external identity (owner-only).
 *
 * @param identityId - Pending external identity id.
 */
export async function declineSsoIdentity(identityId: string): Promise<void> {
  await apiRequest(`/sso/approvals/${encodeURIComponent(identityId)}/decline`, z.undefined(), {
    method: 'POST',
  });
}

/**
 * Bulk approves (non-conflicting only) or declines pending identities (owner-only).
 *
 * @param request - Action and target identity ids.
 * @returns Processed and skipped identity summaries.
 */
export async function bulkSsoApprovals(
  request: SsoBulkApprovalsRequest,
): Promise<SsoBulkApprovalsResponse> {
  return apiRequest('/sso/approvals/bulk', ssoBulkApprovalsResponseSchema, {
    method: 'POST',
    body: request,
  });
}

/**
 * Lists declined and deleted external identities eligible for Allow again (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Declined identities list.
 */
export async function fetchSsoDeclined(signal?: AbortSignal): Promise<SsoDeclinedListResponse> {
  return apiRequest('/sso/declined', ssoDeclinedListResponseSchema, { signal });
}

/**
 * Removes an identity from the declined list so it may request access again (owner-only).
 *
 * @param identityId - Declined external identity id.
 */
export async function allowSsoDeclinedAgain(identityId: string): Promise<void> {
  await apiRequest(`/sso/declined/${encodeURIComponent(identityId)}`, z.undefined(), {
    method: 'DELETE',
  });
}

/**
 * Fetches identities awaiting relink after switching providers (owner-only).
 *
 * @param signal - Cancels the request.
 * @returns Relink candidates and match suggestions.
 */
export async function fetchSsoRelink(signal?: AbortSignal): Promise<SsoRelinkPreviewResponse> {
  return apiRequest('/sso/relink', ssoRelinkPreviewResponseSchema, { signal });
}

/**
 * Applies bulk relinking of previously linked accounts to the new provider (owner-only).
 *
 * @param request - Identity-to-user pairs, profile retention flag, and confirmation password.
 */
export async function applySsoRelink(request: SsoRelinkApplyRequest): Promise<void> {
  await apiRequest('/sso/relink', z.undefined(), {
    method: 'POST',
    body: request,
  });
}

/**
 * The keys the settings section caches under.
 *
 * Collected here rather than written at each call site, because the pages that read a list and
 * the ones that change it are different files - and a mutation that invalidates a key nobody
 * caches under is a screen that silently shows stale rows.
 */
export const SETTINGS_QUERY_KEYS = {
  /** Everyone with an account. */
  users: ['settings', 'users'] as const,

  /**
   * One user's detail view.
   *
   * @param userId - Whose account.
   * @returns Query key for that user.
   */
  user: (userId: string) => ['settings', 'users', userId] as const,

  /** The roles and what they grant. */
  roles: ['settings', 'roles'] as const,

  /** Your own signed-in browsers and apps. */
  sessions: ['settings', 'sessions'] as const,

  /** Your own personal access tokens. */
  accessTokens: ['settings', 'access-tokens'] as const,

  /** The settings the server holds. */
  server: ['settings', 'server'] as const,

  /** SSO overview, health rollup, and queue counts. */
  sso: ['settings', 'sso'] as const,

  /** SSO provider connection configuration. */
  ssoConnection: ['settings', 'sso', 'connection'] as const,

  /** SSO multi-group access matrix. */
  ssoAccess: ['settings', 'sso', 'access'] as const,

  /** SSO group-to-role mappings and defaults. */
  ssoRoles: ['settings', 'sso', 'roles'] as const,

  /** SSO 24-hour health buckets and activity feed. */
  ssoActivity: ['settings', 'sso', 'activity'] as const,

  /** Pending and conflicting SSO identities queue. */
  ssoApprovals: ['settings', 'sso', 'approvals'] as const,

  /** Declined SSO identities list. */
  ssoDeclined: ['settings', 'sso', 'declined'] as const,

  /** Identities awaiting relink after switching providers. */
  ssoRelink: ['settings', 'sso', 'relink'] as const,
} as const;
