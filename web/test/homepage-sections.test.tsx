import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Hanken_Grotesk: () => ({ className: 'font-body', variable: '--font-body' }),
  Inter_Tight: () => ({ className: 'font-heading', variable: '--font-heading' }),
}));

import HomePage from '../app/page';

const html = renderToStaticMarkup(<HomePage />);

describe('the AI budget, shopping list and widget sections', () => {
  it('explains the week arrow on the full AI usage render', () => {
    expect(html).toContain('Know your AI budget');
    expect(html).toContain('how much of the week is left');
    expect(html).toContain('past the arrow, you have budget to spare');
    expect(html).toContain('ai-usage-full.png');
  });

  it('shows the fridge photo with portrait screens on the roadmap', () => {
    expect(html).toContain('Shopping list');
    expect(html).toContain(
      'Portrait screens such as the shopping list are on the roadmap',
    );
    expect(html).toContain('paperboy-fridge.jpg');
  });

  it('says it is open source and shows a real widget excerpt', () => {
    expect(html).toContain('Make it yours');
    expect(html).toContain('open source under the MIT license');
    expect(html).toContain('helloWidget');
    expect(html).toContain('docs/widgets.md');
  });
});
