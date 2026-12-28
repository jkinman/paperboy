import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Hanken_Grotesk: () => ({ className: 'font-body', variable: '--font-body' }),
  Inter_Tight: () => ({ className: 'font-heading', variable: '--font-heading' }),
}));

import HomePage from '../app/page';
import { PARTS } from '../src/components/home/parts-list';

const html = renderToStaticMarkup(<HomePage />);

describe('the parts list on the homepage', () => {
  it('names what paperboy is made with', () => {
    expect(html).toContain('What it&#x27;s made with');
    for (const part of PARTS) {
      expect(html).toContain(part.href);
    }
  });

  it('links each shop in a new tab', () => {
    const links = html.match(/<a [^>]*href="https:\/\/www\.seeedstudio\.com[^"]*"[^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain('target="_blank"');
      expect(link).toContain('rel="noopener noreferrer"');
    }
  });

  it('links the full bill of materials', () => {
    expect(html).toContain('hardware/bom.md');
    expect(html).toContain('adafruit.com/product/328');
  });
});
