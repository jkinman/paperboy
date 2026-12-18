/**
 * The owner allow-list (web/SPEC.md → Stack → Auth, user story 63).
 *
 * GitHub sign-in is restricted to the owner: the only account that may open the
 * dashboard or the emulator. The allow-list lives in `OWNER_GITHUB_LOGIN`
 * (comma-separated, so a second account can be added without a code change) and
 * is matched against the login GitHub reports, case-insensitively like GitHub
 * itself. This module is deliberately pure, so the sign-in policy is testable
 * without Auth.js, a browser or the network; `signIn` in `./config` is its only
 * caller.
 */

/** The GitHub login of the account GitHub returned, as Auth.js hands it over. */
export interface GitHubIdentity {
  readonly login?: string | null;
}

/**
 * The allowed logins, parsed from the environment. A blank or missing variable
 * yields no allowed logins, so a misconfigured deployment locks everyone out
 * rather than letting anyone in.
 */
export function ownerLogins(
  env: Readonly<Record<string, string | undefined>> = process.env,
): readonly string[] {
  return (env.OWNER_GITHUB_LOGIN ?? '')
    .split(',')
    .map((login) => login.trim())
    .filter((login) => login !== '');
}

/** Whether the GitHub identity is on the allow-list. */
export function isAllowedOwner(
  identity: GitHubIdentity | null | undefined,
  allowed: readonly string[] = ownerLogins(),
): boolean {
  const login = identity?.login?.trim().toLowerCase();
  if (login === undefined || login === '') {
    return false;
  }
  return allowed.some((entry) => entry.toLowerCase() === login);
}
