import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center px-6 text-center">
      <div className="label">404</div>
      <h1 className="display mt-3 text-[44px] leading-none">This page is not in the ledger.</h1>
      <p className="mt-4 text-sm text-muted">The address may be mistyped, or the page has moved.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
        <Link href="/" className="underline underline-offset-4">Talentify home</Link>
        <Link href="/ledger" className="underline underline-offset-4">Public ledger</Link>
      </div>
    </main>
  );
}
