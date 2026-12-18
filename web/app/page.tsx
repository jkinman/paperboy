/**
 * The app's root page. The dashboard and emulator arrive in later tickets; for
 * now this only confirms the server is up and points at the device endpoint.
 */
export default function Home() {
  return (
    <main>
      <h1>paperboy</h1>
      <p>
        The server is running. Devices poll <code>GET /api/v1/frame</code> with a
        bearer token.
      </p>
    </main>
  );
}
