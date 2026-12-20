import type { Metadata } from 'next';

import { DisplayLinks } from './display-links';

export const metadata: Metadata = {
  title: 'paperboy',
};

export default function DisplayPage() {
  return <DisplayLinks />;
}
