'use client';

import { useState } from 'react';

export const SETUP_PROMPT =
  'Set up paperboy for me. Clone https://github.com/jkinman/paperboy and follow docs/getting-started.md. Stop and ask me whenever a step needs my accounts or secrets.';

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

export async function copyPrompt(
  clipboard: ClipboardLike,
  text: string = SETUP_PROMPT,
): Promise<boolean> {
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function CopyButton({
  copied,
  onCopy,
}: {
  readonly copied: boolean;
  readonly onCopy: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onCopy}
      aria-live="polite"
      className="rounded-full border border-white/40 px-4 py-1.5 text-sm font-medium text-white transition-colors hover:bg-white/10 motion-reduce:transition-none"
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function CopyPromptButton() {
  const [copied, setCopied] = useState(false);

  return (
    <CopyButton
      copied={copied}
      onCopy={() => {
        void copyPrompt(navigator.clipboard).then((ok) => {
          if (ok) {
            setCopied(true);
          }
        });
      }}
    />
  );
}
