/**
 * Modal for uploading, pasting, inspecting, or removing an optional custom Root CA PEM bundle
 * used exclusively to validate TLS connections to the configured SSO provider.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SSO_CUSTOM_CA_MAX_BYTES, type CaCertificateInfo } from '@nebulahome/contracts';
import {
  AppIcon,
  Button,
  FactGrid,
  FileDrop,
  Modal,
  ModalActions,
  ModalMark,
  Pill,
  TextArea,
} from '@nebulahome/ui';

import { formatShortDate, hasPemCertificateBlock } from '@/routes/settings/sso/sso-helpers';

/** Props accepted by {@link CaCertModal}. */
export type CaCertModalProps = {
  readonly isOpen: boolean;
  readonly currentPem: string | null;
  readonly currentInfo?: CaCertificateInfo | null | undefined;
  readonly protocol: 'oidc' | 'ldap';
  readonly onClose: () => void;
  readonly onSave: (pem: string | null) => void;
};

/**
 * Renders the custom Root CA upload and inspection dialog.
 *
 * @param props - See {@link CaCertModalProps}.
 * @returns The modal dialog.
 */
export function CaCertModal(props: CaCertModalProps) {
  const { t, i18n } = useTranslation();
  const { isOpen, currentPem, currentInfo, protocol, onClose, onSave } = props;
  const [draft, setDraft] = useState(currentPem ?? '');
  const [chosenFile, setChosenFile] = useState<{
    readonly name: string;
    readonly detail: string;
  } | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);

  /**
   * Reads a dropped or selected `.pem`/`.crt` file into the PEM editor.
   *
   * @param file - User-selected certificate file.
   */
  const handleFile = (file: File): void => {
    setError(undefined);

    if (file.size > SSO_CUSTOM_CA_MAX_BYTES) {
      setError(t('settings.sso.ca.tooLarge', 'Certificate file exceeds the 64 KiB size limit.'));

      return;
    }

    void file.text().then(
      (contents) => {
        setDraft(contents);
        setChosenFile({
          name: file.name,
          detail: t('settings.sso.ca.fileSize', '{{kb}} KiB', {
            kb: Math.max(1, Math.round(file.size / 1024)),
          }),
        });
      },
      () => {
        setError(t('settings.sso.ca.readFailed', 'Could not read the selected file.'));
      },
    );
  };

  /** Validates basic PEM delimiters and passes the certificate bundle back to the caller. */
  const handleSave = (): void => {
    const trimmed = draft.trim();

    if (trimmed.length === 0) {
      setError(
        t('settings.sso.ca.emptyError', 'Paste a PEM certificate or drop a .pem / .crt file.'),
      );

      return;
    }

    if (trimmed.length > SSO_CUSTOM_CA_MAX_BYTES) {
      setError(t('settings.sso.ca.tooLarge', 'Certificate file exceeds the 64 KiB size limit.'));

      return;
    }

    if (!hasPemCertificateBlock(trimmed)) {
      setError(
        t(
          'settings.sso.ca.invalidPem',
          'Must include valid BEGIN CERTIFICATE and END CERTIFICATE markers.',
        ),
      );

      return;
    }

    setError(undefined);
    onSave(trimmed);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="large"
      layout="card"
      closesOnBackdrop={false}
      title={
        currentPem === null
          ? t('settings.sso.ca.titleAdd', 'Upload Root CA certificate')
          : t('settings.sso.ca.titleReplace', 'Replace Root CA certificate')
      }
      description={
        protocol === 'ldap'
          ? t(
              'settings.sso.ca.descLdap',
              'Validates LDAPS and StartTLS certificates signed by your internal CA.',
            )
          : t(
              'settings.sso.ca.descOidc',
              'Validates OIDC HTTPS endpoints signed by your private CA.',
            )
      }
      lead={
        <ModalMark tone="primary">
          <AppIcon id="file-text" size={20} />
        </ModalMark>
      }
      footer={
        <ModalActions>
          {currentPem === null ? null : (
            <Button
              variant="danger"
              size="compact"
              onClick={() => {
                onSave(null);
                onClose();
              }}
              className="mr-auto"
            >
              {t('settings.sso.ca.remove', 'Remove certificate')}
            </Button>
          )}
          <Button variant="bare" onClick={onClose}>
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button onClick={handleSave}>
            <AppIcon id="check" size={14} />
            {t('settings.sso.ca.save', 'Trust certificate')}
          </Button>
        </ModalActions>
      }
    >
      <div className="flex flex-col gap-4">
        {currentInfo === null || currentInfo === undefined ? null : (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-caption font-medium text-foreground-subtle">
                {t('settings.sso.ca.currentCert', 'Current trusted certificate')}
              </span>
              <Pill tone="success" size="small">
                {t('settings.sso.ca.trusted', 'Trusted')}
              </Pill>
            </div>
            <FactGrid
              facts={[
                {
                  label: t('settings.sso.ca.subject', 'Subject'),
                  value: currentInfo.subject,
                  isMono: true,
                },
                {
                  label: t('settings.sso.ca.validTo', 'Valid until'),
                  value: formatShortDate(currentInfo.validTo, i18n.language),
                },
                {
                  label: t('settings.sso.ca.fingerprint', 'SHA-256 fingerprint'),
                  value: `${currentInfo.fingerprintSha256.slice(0, 24)}...`,
                  isMono: true,
                },
              ]}
            />
          </div>
        )}

        <FileDrop
          accept=".pem,.crt,.cer,application/x-pem-file,text/plain"
          onFile={handleFile}
          hint={t('settings.sso.ca.dropHint', 'Drop a .pem or .crt Root CA file here')}
          overHint={t('settings.sso.ca.dropOver', 'Release to load certificate')}
          chosen={chosenFile}
        >
          <TextArea
            label={t('settings.sso.ca.pemLabel', 'PEM certificate chain')}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(undefined);
            }}
            rows={7}
            spellCheck={false}
            placeholder={t(
              'settings.sso.ca.pemPlaceholder',
              '-----BEGIN CERTIFICATE----- ... -----END CERTIFICATE-----',
            )}
            hint={t(
              'settings.sso.ca.pemHint',
              'X.509 PEM encoded. Pinned only for SSO connections; Nebula never skips TLS verification.',
            )}
            error={error}
            className="font-mono text-mono-caption"
          />
        </FileDrop>
      </div>
    </Modal>
  );
}
