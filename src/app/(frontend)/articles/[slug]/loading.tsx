export default function ArticleDetailLoading() {
  return (
    <div className="mx-auto max-w-[960px] space-y-6 pb-8" role="status" aria-busy="true" aria-label="文章加载中">
      <div className="skeleton-block h-7 w-24 rounded-full" />

      <div className="mx-auto max-w-[720px] space-y-4">
        <div className="skeleton-block h-6 w-20 rounded-full" />
        <div className="skeleton-block h-9 w-11/12 rounded-[8px]" />
        <div className="skeleton-block h-5 w-48 rounded-full" />
        <div className="skeleton-block h-16 w-full rounded-[12px]" />
      </div>

      <div className="skeleton-block aspect-[16/9] w-full rounded-[12px]" />

      <div className="mx-auto max-w-[720px] space-y-3">
        <div className="skeleton-block h-4 w-full rounded" />
        <div className="skeleton-block h-4 w-11/12 rounded" />
        <div className="skeleton-block h-4 w-5/6 rounded" />
        <div className="skeleton-block h-4 w-4/5 rounded" />
      </div>
    </div>
  )
}
