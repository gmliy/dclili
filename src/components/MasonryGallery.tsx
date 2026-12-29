import { GalleryCard } from '@/components/ContentCards'
import type { Gallery } from '@/payload-types'

type MasonryGalleryProps = {
  galleries: Gallery[]
  columns?: 'default' | 'compact'
  keyPrefix?: string
  priorityCount?: number
}

/**
 * 规整高画幅摄影画廊网格
 * - 采用 2:3 高比例人像画幅与舒朗纵横间距，保证人物主体饱满、标题呼吸感清晰
 * - 严格对齐每一行，避免移动端瀑布流错位与长截图空白断层
 */
export function MasonryGallery({
  galleries,
  columns = 'default',
  keyPrefix = 'mg',
  priorityCount = 4,
}: MasonryGalleryProps) {
  if (galleries.length === 0) return null

  const colClass =
    columns === 'compact'
      ? 'grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-3 sm:gap-x-3.5 sm:gap-y-6 lg:grid-cols-4 lg:gap-x-4 lg:gap-y-7'
      : 'grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-3 sm:gap-x-3.5 sm:gap-y-6 lg:grid-cols-4 lg:gap-x-4 lg:gap-y-7 xl:grid-cols-5'

  const eagerCutoff = Math.max(priorityCount, 6)

  return (
    <div className={colClass}>
      {galleries.map((gallery, idx) => (
        <GalleryCard
          key={`${keyPrefix}-${gallery.id}`}
          gallery={gallery}
          variant="portrait"
          priority={priorityCount > 0 && idx === 0}
          eager={idx > 0 && idx < eagerCutoff}
        />
      ))}
    </div>
  )
}
