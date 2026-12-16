/**
 * An icon chosen for a thing from its name - "Kitchen" a pot, "Bedroom" a bed - until somebody
 * picks one: the room and tag forms. The rules are the caller's (a room's are not a tag's); the
 * name is folded (`foldForSearch`) before it is tested, so case and accents do not matter.
 */
import { useState } from 'react';

import { foldForSearch } from '@/lib/search-text';

/** A pattern the folded name is tested against, and the icon it stands for. */
export type IconRule = readonly [pattern: RegExp, icon: string];

/**
 * The first rule whose pattern the folded name matches, or the fallback.
 *
 * @param name - As typed.
 * @param rules - In order: the first that matches wins.
 * @param fallback - The icon of a name no rule knows.
 * @returns The icon id.
 */
export function suggestIconByName(
  name: string,
  rules: readonly IconRule[],
  fallback: string,
): string {
  const folded = foldForSearch(name);

  return rules.find(([pattern]) => pattern.test(folded))?.[1] ?? fallback;
}

/** What the icon that follows a name needs. */
export type IconFollowsNameOptions = {
  readonly rules: readonly IconRule[];
  readonly fallback: string;

  /** The thing's icon as it stands; null for none. */
  readonly initialIcon: string | null;

  /** Whether the thing is being made: only then does the icon follow the name. */
  readonly isNew: boolean;
};

/** The icon that follows a name, and how to tell it about the name and a pick. */
export type IconFollowsName = {
  readonly icon: string;

  /** Whether it still follows the name. */
  readonly isAuto: boolean;

  /** Call with every typed name. */
  readonly onNameChange: (name: string) => void;

  /** Call from `NameIconField`'s `onIconChange`: the icon stops following. */
  readonly onPick: (icon: string) => void;
};

/**
 * An icon that follows the name until one is picked: `isAuto` turns false on a pick and stays
 * false. Editing an existing thing starts with `isAuto` false.
 *
 * @param options - See {@link IconFollowsNameOptions}.
 * @returns See {@link IconFollowsName}.
 */
export function useIconFollowsName(options: IconFollowsNameOptions): IconFollowsName {
  const { rules, fallback, initialIcon, isNew } = options;
  const [isAuto, setAuto] = useState(isNew);
  const [icon, setIcon] = useState(initialIcon ?? fallback);

  /**
   * Follows a typed name, while nothing has been picked.
   *
   * @param name - As typed.
   */
  const onNameChange = (name: string): void => {
    if (isAuto) {
      setIcon(suggestIconByName(name, rules, fallback));
    }
  };

  /**
   * Takes a picked icon, and stops following.
   *
   * @param picked - The icon id.
   */
  const onPick = (picked: string): void => {
    setAuto(false);
    setIcon(picked);
  };

  return { icon, isAuto, onNameChange, onPick };
}
