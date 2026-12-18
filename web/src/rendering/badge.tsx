/**
 * The cycling/pinned badge, drawn by the compositor on every frame
 * (web/SPEC.md → Frame renderer → 1; protocol/SPEC.md → Rotation, cycling and
 * pinned).
 *
 * Every frame carries a small badge: a circular arrow (`↻`) while the device is
 * cycling, a pin (`📌`) while it is pinned. The owner can turn it off per device,
 * so a unit used as a clean display has no clutter (#17).
 *
 * The glyphs are inline SVG rather than emoji or a text character: the bundled
 * font has neither, and SVG keeps the badge identical whatever fonts a host
 * happens to have. `render` draws this over the layout as an overlay.
 */

/** Which badge a frame carries, matching the device's mode. */
export type BadgeMode = 'cycling' | 'pinned';

/** The badge overlay, in the panel's top-right corner. */
export function Badge({ mode }: { readonly mode: BadgeMode }) {
  return (
    <div
      style={{
        position: 'absolute',
        top: 8,
        right: 8,
        width: 34,
        height: 34,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        border: '2px solid #000000',
        borderRadius: 8,
      }}
    >
      {mode === 'cycling' ? <CyclingGlyph /> : <PinnedGlyph />}
    </div>
  );
}

/** A circular arrow: the device is cycling through its rotation. */
function CyclingGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24">
      <g
        fill="none"
        stroke="#000000"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="21 5 21 10 16 10" />
        <polyline points="3 19 3 14 8 14" />
        <path d="M4.5 9.5a8 8 0 0 1 13.2-3.2L21 9.5" />
        <path d="M19.5 14.5a8 8 0 0 1-13.2 3.2L3 14.5" />
      </g>
    </svg>
  );
}

/** A pin: the device is pinned on one layout. */
function PinnedGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24">
      <path
        d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"
        fill="#000000"
      />
      <circle cx="12" cy="10" r="3.2" fill="#ffffff" />
    </svg>
  );
}
