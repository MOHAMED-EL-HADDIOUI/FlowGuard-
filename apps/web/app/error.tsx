'use client';

import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="glass p-8 rounded-2xl text-center max-w-md">
        <AlertTriangle className="mx-auto h-12 w-12 text-yellow-500 mb-4" aria-hidden="true" />
        <h2 className="text-xl font-bold mb-2">Something went wrong</h2>
        <p className="text-muted-foreground mb-6">{error.message || 'An unexpected error occurred.'}</p>
        <button
          onClick={reset}
          className="bg-white text-black px-4 py-2 rounded-lg font-bold hover:bg-slate-200 transition-colors"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
