"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";

// Shown when a page crashes unexpectedly. Must be a client component.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error); // keep the real error in the console for debugging
  }, [error]);

  return (
    <main className="wp-container flex min-h-[60vh] flex-col items-center justify-center gap-4 py-12 text-center">
      <TriangleAlert aria-hidden className="h-10 w-10 text-red-700" />
      <h1 className="wp-page-title">Something went wrong</h1>
      <p className="wp-page-description">
        An unexpected error happened. You can try again, or go back to the home page.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="wp-button wp-button-primary">
          Try again
        </button>
        <Link href="/" className="wp-button">
          Back to home
        </Link>
      </div>
    </main>
  );
}