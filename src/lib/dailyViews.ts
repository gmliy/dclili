import type { Payload } from 'payload'

import type { TargetCollection } from '@/payload-types'

type PgPoolLike = {
  pool?: {
    query: (
      sql: string,
      params?: unknown[],
    ) => Promise<{ rows?: Array<Record<string, unknown>> }>
  }
}

let ensureTablePromise: Promise<boolean> | null = null

async function ensureDailyViewsTable(pool: NonNullable<PgPoolLike['pool']>): Promise<boolean> {
  if (!ensureTablePromise) {
    ensureTablePromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS "dclili_daily_views" (
          "day" DATE NOT NULL,
          "channel" VARCHAR(32) NOT NULL,
          "views" BIGINT NOT NULL DEFAULT 0,
          PRIMARY KEY ("day", "channel")
        )`,
      )
      .then(() => true)
      .catch(() => {
        ensureTablePromise = null
        return false
      })
  }
  return ensureTablePromise
}

/**
 * 原子记录全站每日真实访问量（含匿名访客与已登录用户，按北京时间日期与频道聚合）。
 * 使用独立轻量辅助表，不改动任何 Payload 原生表结构，失败时静默降级不影响主浏览流程。
 */
export async function recordDailyView(
  payload: Payload,
  channel: TargetCollection,
): Promise<void> {
  const dbWithPool = payload.db as PgPoolLike
  if (!dbWithPool?.pool?.query) return

  try {
    const ready = await ensureDailyViewsTable(dbWithPool.pool)
    if (!ready) return
    await dbWithPool.pool.query(
      `INSERT INTO "dclili_daily_views" ("day", "channel", "views")
       VALUES ((NOW() AT TIME ZONE 'Asia/Shanghai')::date, $1, 1)
       ON CONFLICT ("day", "channel")
       DO UPDATE SET "views" = "dclili_daily_views"."views" + 1`,
      [channel],
    )
  } catch {
    // 辅助统计写入异常时静默跳过，避免影响正常浏览体验
  }
}

/**
 * 查询指定日期区间内的全站每日真实访问量汇总（按 YYYY-MM-DD 返回）。
 */
export async function queryDailyViewTotals(
  payload: Payload,
  startDay: string,
  endDay: string,
): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  const dbWithPool = payload.db as PgPoolLike
  if (!dbWithPool?.pool?.query) return result

  try {
    const ready = await ensureDailyViewsTable(dbWithPool.pool)
    if (!ready) return result
    const res = await dbWithPool.pool.query(
      `SELECT TO_CHAR("day", 'YYYY-MM-DD') AS "day", COALESCE(SUM("views"), 0)::bigint AS "cnt"
       FROM "dclili_daily_views"
       WHERE "day" >= $1::date AND "day" <= $2::date
       GROUP BY "day"`,
      [startDay, endDay],
    )
    for (const row of res.rows || []) {
      const key = String(row.day || '')
      const cnt = Number(row.cnt ?? 0) || 0
      if (key) result.set(key, cnt)
    }
  } catch {
    // 降级返回空 Map，由上层继续使用 view_history 数据
  }
  return result
}
