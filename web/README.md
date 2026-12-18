# web

The paperboy web app: a single Next.js app on Vercel that is the **server** (sources, rendering, the device and ingest APIs, cron), the **dashboard** (devices, layouts, rotations, schedules), and the **device emulator** (`/emulator`).

- Spec: [SPEC.md](SPEC.md)
- Kickoff and decision log: [KICKOFF.md](KICKOFF.md)

| Folder | What lives there |
|---|---|
| `src/` | Next.js app source (layout decided when the workspace is scaffolded) |
| `test/` | Vitest tests and golden frames |
| `public/` | Static assets (fonts for Satori, icons) |
| `notes/` | Working notes and prototypes |
