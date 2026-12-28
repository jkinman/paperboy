const PUBLIC_PREFIXES = ['/api/', '/_next/', '/display/'] as const;

const PUBLIC_PATHS = [
  '/',
  '/api',
  '/favicon.ico',
  '/robots.txt',
  '/display',
] as const;

export function isProtectedPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname as (typeof PUBLIC_PATHS)[number])) {
    return false;
  }
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return false;
  }
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) {
    return false;
  }
  return true;
}
