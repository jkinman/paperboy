export interface GitHubIdentity {
  readonly login?: string | null;
}

export function ownerLogins(
  env: Readonly<Record<string, string | undefined>> = process.env,
): readonly string[] {
  return (env.OWNER_GITHUB_LOGIN ?? '')
    .split(',')
    .map((login) => login.trim())
    .filter((login) => login !== '');
}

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
