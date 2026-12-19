/**
 * The public browser display page (web/SPEC.md → Browser display; ticket #98).
 *
 * `/display` sits outside the dashboard session (ADR 0011): it pairs as a
 * Device with a code like firmware and shows the server's Frames full-screen.
 * The device's behaviour lives in `@/display/device`; the panel renders it.
 */

import type { Metadata } from 'next';

import { DisplayPanel } from './display-panel';

export const metadata: Metadata = { title: 'Display · paperboy' };

export default function DisplayPage() {
  return <DisplayPanel />;
}
