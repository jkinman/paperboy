/**
 * `GET|POST /api/auth/*`: Auth.js's own endpoints (web/SPEC.md → Stack → Auth).
 *
 * The GitHub OAuth callback and the built-in sign-in page live here. These
 * routes are public — the gate's {@link isProtectedPath} leaves `/api/*`
 * open — since signing in is how an owner gets a session in the first place.
 */

import { handlers } from '../../../../src/auth';

export const runtime = 'nodejs';

export const { GET, POST } = handlers;
