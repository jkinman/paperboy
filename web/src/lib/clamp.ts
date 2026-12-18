/**
 * A tiny numeric helper shared across the model, sources, widgets and the
 * dashboard grid (web/SPEC.md → Modules). Kept free of imports so the browser
 * layout canvas can use it too.
 */

/** Restricts `value` to the inclusive range `low…high`. */
export function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
