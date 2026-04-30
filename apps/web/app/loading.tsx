export default function Loading() {
  return (
    <div className="space-y-8 animate-pulse" role="status" aria-label="Loading">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-2 w-1/2">
          <div className="h-10 bg-white/5 rounded-lg w-48" />
          <div className="h-4 bg-white/5 rounded w-64" />
        </div>
        <div className="h-10 bg-white/5 rounded-lg w-32" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="glass h-32 rounded-2xl" />
        ))}
      </div>

      <div className="glass rounded-2xl p-6 h-64">
        <div className="h-6 bg-white/5 rounded w-32 mb-6" />
        <div className="space-y-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-16 bg-white/5 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
