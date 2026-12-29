export default function VideoDetailLoading() {
  return (
    <div className="space-y-7 sm:space-y-9" role="status" aria-busy="true" aria-label="视频加载中">
      <div className="skeleton-block h-7 w-24 rounded-full" />

      <div className="-mx-2.5 sm:mx-0">
        <div className="skeleton-block aspect-video w-full sm:rounded-[14px]" />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start lg:gap-10">
        <div className="space-y-5 lg:col-span-8">
          <div className="space-y-3">
            <div className="skeleton-block h-4 w-44 rounded-full" />
            <div className="skeleton-block h-8 w-4/5 rounded-[8px]" />
            <div className="skeleton-block h-4 w-2/3 rounded-[6px]" />
          </div>
          <div className="skeleton-block h-11 w-full rounded-[14px]" />
          <div className="skeleton-block h-16 w-full rounded-[14px]" />
        </div>

        <aside className="space-y-3 lg:col-span-4 lg:border-l lg:pl-8" style={{ borderColor: 'var(--border)' }}>
          <div className="skeleton-block h-5 w-24 rounded" />
          <div className="skeleton-block h-20 w-full rounded-[10px]" />
          <div className="skeleton-block h-20 w-full rounded-[10px]" />
          <div className="skeleton-block h-20 w-full rounded-[10px]" />
        </aside>
      </div>
    </div>
  )
}
