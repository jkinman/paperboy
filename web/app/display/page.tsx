/**
 * The public browser display page (web/SPEC.md → Browser display; ticket #130,
 * ADR 0013).
 *
 * `/display` sits outside the dashboard session. It is a plain directory now:
 * it lists the Devices this browser holds a view link for and links each to its
 * full-screen view at `/display/<deviceId>`. It never pairs, never mints a
 * `display-…` hardware id and is not installable as an app, unlike a view; the
 * list itself is in `./display-links`.
 */

import type { Metadata } from 'next';

import { DisplayLinks } from './display-links';

export const metadata: Metadata = {
  title: 'paperboy',
};

export default function DisplayPage() {
  return <DisplayLinks />;
}
