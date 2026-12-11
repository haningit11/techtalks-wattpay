import Link from "next/link";
import { SearchX } from "lucide-react";

// Shown when someone opens an address that does not exist
export default function NotFound() {
  return (
    <main className="wp-container flex min-h-[60vh] flex-col items-center justify-center gap-4 py-12 text-center">
      <SearchX aria-hidden className="wp-text-secondary h-10 w-10" />
      <h1 className="wp-page-title">Page not found</h1>
      <p className="wp-page-description">The page you are looking for does not exist or has moved.</p>
      <Link href="/" className="wp-button wp-button-primary">
        Back to home
      </Link>
    </main>
  );
}