import { auth } from './src/auth';
import { isProtectedPath } from './src/auth/paths';

export default auth((request) => {
  if (request.auth != null || !isProtectedPath(request.nextUrl.pathname)) {
    return;
  }

  const signIn = new URL('/api/auth/signin', request.nextUrl.origin);
  signIn.searchParams.set(
    'callbackUrl',
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  return Response.redirect(signIn);
});

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
