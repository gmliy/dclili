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
 * - 采用高比例人像画幅与紧凑间距，保证人物主体饱满清晰
 * - 严格对齐每一行，杜绝 CSS multi-column 在移动端造成的断层与空白缺口
 */
export function MasonryGallery({
  galleries,
  columns = 'default',
  keyPrefix = 'mg',
  priorityCount = 0,
}: MasonryGalleryProps) {
  if (galleries.length === 0) return null

  const colClass =
    columns === 'compact'
      ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 lg:gap-4'
      : 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 lg:gap-4 xl:grid-cols-5'

  return (
    <div className={colClass}>
      {galleries.map((gallery, idx) => (
        <GalleryCard
          key={`${keyPrefix}-${gallery.id}`}
          gallery={gallery}
          variant="portrait"
          priority={priorityCount > 0 && idx === 0}
          eager={idx > 0 && idx < priorityCount}
        />
      ))}
    </div>
  )
}
