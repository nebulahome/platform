/**
 * A copy button, and a snippet to paste elsewhere with one in its corner.
 *
 * The text is always on screen beside the button, so a clipboard that refuses costs only selecting
 * it by hand.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { copyText } from '../lib/clipboard.js';
import { cn } from '../lib/cn.js';

import { AppIcon } from './app-icon.js';
import { Button } from './button.js';
import { IconButton } from './icon-button.js';

/** How long a copy button shows its tick before it can be pressed again. */
const COPIED_MS = 1600;

/** What the copy button needs. */
export type CopyButtonProps = {
  /** The text. */
  readonly value: string;

  /** What the button says; Copy when not said. */
  readonly label?: string;

  /** A small ghost button, for a line. */
  readonly isCompact?: boolean;

  /** Extra classes, for the compact button. */
  readonly className?: string;
};

/**
 * A copy button: the text is always on screen beside it, so a clipboard that refuses costs only
 * selecting it by hand.
 *
 * @param props - See {@link CopyButtonProps}.
 * @returns The button.
 */
export function CopyButton(props: CopyButtonProps) {
  const { t } = useTranslation();
  const [isCopied, setCopied] = useState(false);

  // The tick says it worked, then gives the glyph back for another copy.
  useEffect(() => {
    if (!isCopied) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [isCopied]);

  /** Puts the text on the clipboard. */
  const copy = (): void => {
    void copyText(props.value).then(setCopied);
  };
  const glyph = (
    <AppIcon
      key={String(isCopied)}
      id={isCopied ? 'check' : 'copy'}
      size={14}
      className={cn(isCopied && 'copy-done text-success')}
    />
  );

  if (props.isCompact === true) {
    return (
      <IconButton
        label={
          isCopied
            ? t('brokers.parts.copied', 'Copied')
            : (props.label ?? t('brokers.parts.copy', 'Copy'))
        }
        onClick={copy}
        {...(props.className === undefined ? {} : { className: props.className })}
      >
        {glyph}
      </IconButton>
    );
  }

  return (
    <Button variant="ghost" size="compact" onClick={copy}>
      {glyph}
      {isCopied
        ? t('brokers.parts.copied', 'Copied')
        : (props.label ?? t('brokers.parts.copy', 'Copy'))}
    </Button>
  );
}

/** What the snippet needs. */
export type SnippetProps = {
  /** The text, as it is pasted. */
  readonly code: string;
};

/**
 * A snippet to paste elsewhere: a compose file's lines, a host setting. Mono on the rail, with
 * its copy button in its corner.
 *
 * @param props - See {@link SnippetProps}.
 * @returns The block.
 */
export function Snippet(props: SnippetProps) {
  return (
    <div className="relative rounded-inner border border-border bg-rail">
      <pre className="overflow-x-auto px-4 py-3.5 pr-24 font-mono text-mono-caption leading-relaxed text-foreground">
        {props.code}
      </pre>
      <span className="absolute top-2 right-2">
        <CopyButton value={props.code} />
      </span>
    </div>
  );
}
