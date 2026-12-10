import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="font-display text-4xl font-semibold">Page not found</h1>
      <p className="mt-3 text-muted-foreground">This page does not exist.</p>
      <Link href="/" className="mt-6 inline-block font-medium text-primary underline underline-offset-4">
        Back to search
      </Link>
    </main>
  );
}
