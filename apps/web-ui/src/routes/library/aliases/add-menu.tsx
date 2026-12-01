/**
 * The "Add a part", "Add an action" button of the alias editor, and the menu of what can be
 * added that it opens.
 */
import { AppIcon, Button, Menu, type MenuItem } from '@nebulahome/ui';

/** What the button needs. */
export type AddMenuProps = {
  /** What it says: "Add a part". */
  readonly label: string;

  /** What can be added. */
  readonly items: readonly MenuItem[];
};

/**
 * Renders the button and its menu.
 *
 * @param props - See {@link AddMenuProps}.
 * @returns The button.
 */
export function AddMenu(props: AddMenuProps) {
  const { label, items } = props;

  return (
    <Menu
      items={items}
      width="wide"
      align="start"
      trigger={({ isOpen, toggle, buttonRef }) => (
        <Button
          ref={buttonRef}
          variant="ghost"
          size="compact"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onClick={toggle}
        >
          <AppIcon id="plus" size={13} />
          {label}
          <AppIcon id="chevron-down" size={13} className="text-foreground-subtle" />
        </Button>
      )}
    />
  );
}
