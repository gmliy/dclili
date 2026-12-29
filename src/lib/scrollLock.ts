let lockCount = 0
let savedOverflow: string | null = null

/**
 * 引用计数式 body 滚动锁：
 * 避免多个弹窗/抽屉同时打开或交错关闭时把 overflow: hidden 永久残留在 body 上。
 */
export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }

  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  lockCount += 1

  let released = false
  return () => {
    if (released) return
    released = true
    lockCount = Math.max(0, lockCount - 1)
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow ?? ''
      savedOverflow = null
    }
  }
}
