export default function GalleryDetailLoading() {
  return (
    <div className="space-y-9 sm:space-y-11" role="status" aria-busy="true" aria-label="图集加载中">
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-start lg:gap-10">
        <div className="space-y-3 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <div className="skeleton-block h-7 w-24 rounded-full" />
            <div className="flex items-center gap-1.5">
              <div className="skeleton-block h-8 w-24 rounded-full" />
              <div className="skeleton-block h-8 w-8 rounded-full" />
            </div>
          </div>

          <div className="-mx-2.5 sm:mx-0">
            <div className="skeleton-block aspect-[3/4] w-full sm:aspect-[16/11] sm:rounded-[14px]" />
          </div>

          <div className="flex items-center gap-2 overflow-hidden py-2">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className="skeleton-block h-[60px] w-[45px] shrink-0 rounded-[7px] sm:h-[66px] sm:w-[49px]"
              />
            ))}
          </div>
        </div>

        <aside className="space-y-5 lg:col-span-4 lg:border-l lg:pl-8" style={{ borderColor: 'var(--border)' }}>
          <div className="space-y-3">
            <div className="skeleton-block h-4 w-36 rounded-full" />
            <div className="skeleton-block h-7 w-11/12 rounded-[8px]" />
            <div className="skeleton-block h-4 w-2/3 rounded-[6px]" />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <div className="skeleton-block h-7 w-16 rounded-full" />
              <div className="skeleton-block h-7 w-20 rounded-full" />
              <div className="skeleton-block h-7 w-16 rounded-full" />
            </div>
          </div>

          <div className="space-y-3">
            <div className="skeleton-block h-11 w-full rounded-[14px]" />
            <div className="skeleton-block h-16 w-full rounded-[14px]" />
            <div className="skeleton-block h-28 w-full rounded-[14px]" />
          </div>
        </aside>
      </div>
    </div>
  )
}
