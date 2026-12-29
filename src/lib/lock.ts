/**
 * 进程内按 Key 串行化互斥锁，用于防止同一资源（订单履约、卡密兑换、点赞/关注切换等）在并发请求下出现竞态条件。
 */
const activeLocks = new Map<string, Promise<unknown>>()

export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = activeLocks.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(() => current)
  activeLocks.set(key, tail)

  await prev
  try {
    return await fn()
  } finally {
    release()
    if (activeLocks.get(key) === tail) {
      activeLocks.delete(key)
    }
  }
}
