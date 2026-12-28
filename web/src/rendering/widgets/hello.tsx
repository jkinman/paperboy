import type { Widget } from '../types';
import { DARK, DISPLAY, Panel } from './kit';

export const helloWidget: Widget = (_data, size) => {
  const narrow = size.width <= 200;
  const short = size.height <= 160;
  const big = narrow || short ? 52 : size.width >= 600 && size.height >= 320 ? 132 : 88;
  return (
    <Panel label="Paperboy" meta={narrow ? null : 'online'} size={size}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexGrow: 1,
          justifyContent: 'center',
          alignItems: 'center',
          gap: short ? 6 : 14,
        }}
      >
        <div style={{ fontFamily: DISPLAY, fontSize: big, fontWeight: 900, lineHeight: 1, letterSpacing: -2 }}>
          hello
        </div>
        <div style={{ fontSize: narrow ? 13 : 18, fontWeight: 600, color: DARK }}>
          {narrow ? 'rendering frames' : 'paperboy is rendering frames'}
        </div>
      </div>
    </Panel>
  );
};
