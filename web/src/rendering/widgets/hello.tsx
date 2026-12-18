/**
 * The hello widget: the first deliverable's walking skeleton. It proves the
 * render pipeline end to end (Satori → SVG → PNG → 4 grays → packed bytes) and
 * doubles as the prototype for crisp 4-gray text.
 */

import type { Widget } from '../types';

export const helloWidget: Widget = () => (
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      height: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      gap: 28,
    }}
  >
    <div style={{ fontSize: 96, fontWeight: 600, lineHeight: 1, color: '#000000' }}>
      hello
    </div>
    <div style={{ fontSize: 30, fontWeight: 400, color: '#000000' }}>
      paperboy is rendering frames
    </div>
  </div>
);
