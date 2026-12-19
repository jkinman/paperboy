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
