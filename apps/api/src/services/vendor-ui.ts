/**
 * The browser files of an integration's cards (ROOT PLAN_INTEGRATIONS_V2.md §5.11), served from
 * the folder the hub names (`svc.hub.vendor_ui`): the installed build's `ui/`, or a development
 * vendor's own. Public, as a package's interface files are, and addressed by the build, so a file
 * is cached for good and a new build is a new address.
 */
import {
  busSubjects,
  HUB_SERVICE,
  HUB_VENDOR_UI_METHOD,
  NotFoundError,
  vendorUiReplySchema,
  type VendorUiReply,
} from '@nebulahome/contracts';

import { busOf, type IntegrationsContext } from './integrations.js';
import { FOLDER_TRUST_MS, readUiFile, REFUSED_BUILD_MS, type PackageFile } from './packages.js';

/** What the hub last said of a vendor's folder, and when. */
type Known = { readonly ui: VendorUiReply; readonly askedMs: number; readonly untilMs: number };

/** The folders, by vendor, trusted for a few seconds. */
const folders = new Map<string, Known>();

/**
 * Where a vendor's card files are, as the hub says.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param isFresh - Whether to ask again whatever was known: a build not yet seen was asked for.
 * @returns What the hub said, and when.
 */
async function folderOf(
  context: IntegrationsContext,
  vendorId: string,
  isFresh = false,
): Promise<Known> {
  const known = folders.get(vendorId);

  if (!isFresh && known !== undefined && known.untilMs > Date.now()) {
    return known;
  }

  const ui = await busOf(context).request(
    busSubjects.service(HUB_SERVICE, HUB_VENDOR_UI_METHOD),
    { vendorId },
    vendorUiReplySchema,
    { traceId: context.traceId, timeoutMs: context.timeoutMs },
  );
  const asked: Known = { ui, askedMs: Date.now(), untilMs: Date.now() + FOLDER_TRUST_MS };

  folders.set(vendorId, asked);

  return asked;
}

/**
 * One file of a vendor's cards.
 *
 * @param context - The request's collaborators.
 * @param vendorId - The vendor.
 * @param build - The build the address names: another one is not served.
 * @param file - The file, under the vendor's `ui/` folder.
 * @returns Its bytes and type.
 * @throws {NotFoundError} When the vendor has no cards, the build is not the one the hub has, or
 * there is no such file of a type it may serve.
 */
export async function readVendorUiFile(
  context: IntegrationsContext,
  vendorId: string,
  build: string,
  file: string,
): Promise<PackageFile> {
  const known = await folderOf(context, vendorId);
  // As a package's files (`readPackageUiFile`): a build just installed is asked about once, a
  // wrong one asked for again a moment later is not.
  const { ui } =
    known.ui?.build === build || Date.now() - known.askedMs < REFUSED_BUILD_MS
      ? known
      : await folderOf(context, vendorId, true);

  if (ui?.build !== build) {
    throw new NotFoundError('No such file', { details: { vendorId, build, file } });
  }

  return readUiFile(ui.root, file);
}
