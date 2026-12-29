import { GalleryCard } from '@/components/ContentCards'
import type { Gallery } from '@/payload-types'

type MasonryGalleryProps = {
  galleries: Gallery[]
  columns?: 'default' | 'compact'
  keyPrefix?: string
  priorityCount?: number
}

/**
 * 专业摄影画廊 Masonry 瀑布流容器
 * - 保留每套图集的自然宽高比，绝不强制裁剪主体
 * - PC 端 4~5 列 / 平板 3 列 / 手机 2 列
 * - 使用 item 底部外边距避免 CSS multi-column 首行错位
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
      ? 'columns-2 gap-4 sm:gap-5 md:columns-3 lg:columns-4'
      : 'columns-2 gap-4 sm:gap-5 md:columns-3 lg:columns-4 xl:columns-5'

  return (
    <div className={colClass}>
      {galleries.map((gallery, idx) => (
        <div key={`${keyPrefix}-${gallery.id}`} className="mb-5 break-inside-avoid sm:mb-6">
          <GalleryCard gallery={gallery} variant="masonry" priority={priorityCount > 0 && idx === 0} eager={idx > 0 && idx < priorityCount} />
        </div>
      ))}
    </div>
  )
}
