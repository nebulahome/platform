import { AppIcon, ModalMark } from '@nebulahome/ui';

/**
 * The alias mark: the tile before a dialog's title.
 *
 * @param props - The mark's tone.
 * @param props.tone - Danger for a deletion.
 * @returns The mark.
 */
export function AliasMark(props: { readonly tone?: 'danger' }) {
  return (
    <ModalMark tone={props.tone ?? 'primary'}>
      <AppIcon id={props.tone === 'danger' ? 'trash-2' : 'sigma'} size={20} />
    </ModalMark>
  );
}
