import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import {
  CopyButton,
  CopyPromptButton,
  SETUP_PROMPT,
  copyPrompt,
} from '../app/copy-prompt-button';
import { GetStarted } from '../app/get-started';

describe('the Get started section', () => {
  it('lists the three steps and links the setup guide', () => {
    const html = renderToStaticMarkup(
      <GetStarted headingClassName="font-heading" />,
    );

    expect(html).toContain('Get started');
    expect(html).toContain('Deploy the server');
    expect(html).toContain('Show it on an iPad or build the device');
    expect(html).toContain('Arrange your widgets');
    expect(html).toContain('docs/getting-started.md');
  });

  it('holds the ready-to-paste prompt and a Copy button', () => {
    const html = renderToStaticMarkup(
      <GetStarted headingClassName="font-heading" />,
    );

    expect(html).toContain(SETUP_PROMPT);
    expect(html).toContain('<button');
    expect(html).toContain('>Copy<');
  });
});

describe('the Copy button', () => {
  it('shows Copy, then Copied', () => {
    const before = renderToStaticMarkup(
      <CopyButton copied={false} onCopy={() => {}} />,
    );
    const after = renderToStaticMarkup(
      <CopyButton copied={true} onCopy={() => {}} />,
    );

    expect(before).toContain('>Copy<');
    expect(before).not.toContain('Copied');
    expect(after).toContain('Copied');
  });

  it('renders uncopied until the clipboard write succeeds', () => {
    const html = renderToStaticMarkup(<CopyPromptButton />);

    expect(html).toContain('>Copy<');
    expect(html).not.toContain('Copied');
  });

  it('writes the prompt to the clipboard', async () => {
    const writeText = vi.fn(async () => {});

    await expect(copyPrompt({ writeText }, 'hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('reports a clipboard write that is refused', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('clipboard denied');
    });

    await expect(copyPrompt({ writeText }, 'hello')).resolves.toBe(false);
  });
});
