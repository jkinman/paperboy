import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-4 px-4 py-16 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">paperboy</h1>
      <p className="text-muted-foreground">
        Server-rendered frames for an e-ink desk display.
      </p>
      <Link href="/dashboard" className="text-sm font-medium underline">
        Open the dashboard
      </Link>
    </main>
  );
}
