let lockCount = 0
let savedBodyOverflow: string | null = null
let savedHtmlOverflow: string | null = null
let savedBodyOverscroll: string | null = null
let savedHtmlOverscroll: string | null = null

/**
 * 引用计数式页面滚动锁（同时锁定 html 与 body 的 overflow 与 overscroll-behavior）：
 * 避免多个弹窗/抽屉/灯箱同时打开或交错关闭时残留滚动锁或发生底层滚动穿透。
 */
export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }

  if (lockCount === 0) {
    savedBodyOverflow = document.body.style.overflow
    savedHtmlOverflow = document.documentElement.style.overflow
    savedBodyOverscroll = document.body.style.overscrollBehavior
    savedHtmlOverscroll = document.documentElement.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'contain'
    document.documentElement.style.overscrollBehavior = 'contain'
  }
  lockCount += 1

  let released = false
  return () => {
    if (released) return
    released = true
    lockCount = Math.max(0, lockCount - 1)
    if (lockCount === 0) {
      document.body.style.overflow = savedBodyOverflow ?? ''
      document.documentElement.style.overflow = savedHtmlOverflow ?? ''
      document.body.style.overscrollBehavior = savedBodyOverscroll ?? ''
      document.documentElement.style.overscrollBehavior = savedHtmlOverscroll ?? ''
      savedBodyOverflow = null
      savedHtmlOverflow = null
      savedBodyOverscroll = null
      savedHtmlOverscroll = null
    }
  }
}
