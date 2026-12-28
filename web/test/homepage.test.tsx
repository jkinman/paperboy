import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Hanken_Grotesk: () => ({ className: 'font-body', variable: '--font-body' }),
  Inter_Tight: () => ({ className: 'font-heading', variable: '--font-heading' }),
}));

import HomePage, { dynamic, metadata } from '../app/page';

const SECTIONS = ['Hardware', 'Case', 'Firmware', 'Software', 'Widgets'];

describe('Homepage', () => {
  it('renders the headline and the five build sections', () => {
    const html = renderToStaticMarkup(<HomePage />);

    expect(html).toContain('Track your agent usage across all your accounts.');
    expect(html).toContain('Or anything else you want.');
    for (const title of SECTIONS) {
      expect(html).toContain(`>${title}</span>`);
    }
  });

  it('is static and points its Open Graph image at the desk photo', () => {
    expect(dynamic).toBe('force-static');
    expect(metadata.openGraph?.images).toContainEqual(
      expect.objectContaining({ url: '/home/paperboy-desk.jpg' }),
    );
  });
});
