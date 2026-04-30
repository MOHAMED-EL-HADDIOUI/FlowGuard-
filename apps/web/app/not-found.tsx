import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="glass p-12 rounded-2xl text-center max-w-md">
        <AlertTriangle className="mx-auto h-16 w-16 text-yellow-500 mb-6" aria-hidden="true" />
        <h1 className="text-3xl font-extrabold mb-2">Page Not Found</h1>
        <p className="text-muted-foreground mb-6">
          The page you are looking for does not exist or has been moved.
        </p>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 bg-white text-black px-6 py-3 rounded-lg font-bold hover:bg-slate-200 transition-colors"
        >
          Go to Dashboard
        </Link>
      </div>
    </div>
  );
}
