// Shown automatically by Next.js while a page is loading
export default function Loading() {
  return (
    <main className="wp-container flex min-h-[60vh] items-center justify-center py-12">
      <div role="status" aria-live="polite" className="wp-text-secondary flex items-center gap-3">
        <span
          aria-hidden
          className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
        Loading…
      </div>
    </main>
  );
}