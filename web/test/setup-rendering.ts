/**
 * Vitest setup: warm the frame renderer before a test file runs.
 *
 * The bundled fonts are read and parsed lazily on the first render, and Satori
 * initialises cold; on a loaded CI worker that first render can be slow enough
 * to blow the default per-test timeout even though every warm render is quick.
 * Rendering one tiny frame here moves that one-off cost out of any test's
 * measured time, so the first run is reliable.
 */

import { helloLayout, render } from '../src/rendering';

await render(helloLayout);
