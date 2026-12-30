import fs from 'node:fs'
import path from 'node:path'

const BLACKLIST_PATH = path.resolve(process.cwd(), 'data', 'search-blacklist.json')

const BUILTIN_NOISE_PATTERNS = [
  /\{[^}]*search[^}]*\}/i,
  /\{[^}]*query[^}]*\}/i,
  /\{[^}]*keyword[^}]*\}/i,
  /^%s$/i,
  /^search_term_string$/i,
  /^\[object\s+object\]$/i,
]

let cachedBlacklist: string[] | null = null
let cachedMtimeMs = 0

function normalizeKeyword(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase()
}

export function isBuiltinNoiseKeyword(raw: string): boolean {
  const trimmed = raw.replace(/\s+/g, ' ').trim()
  if (!trimmed) return true
  if (trimmed.includes('{') && trimmed.includes('}')) return true
  return BUILTIN_NOISE_PATTERNS.some((re) => re.test(trimmed))
}

export function getSearchBlacklist(): string[] {
  try {
    if (!fs.existsSync(BLACKLIST_PATH)) {
      cachedBlacklist = []
      cachedMtimeMs = 0
      return []
    }
    const stat = fs.statSync(BLACKLIST_PATH)
    if (cachedBlacklist !== null && stat.mtimeMs === cachedMtimeMs) {
      return cachedBlacklist
    }
    const raw = fs.readFileSync(BLACKLIST_PATH, 'utf8')
    const parsed = JSON.parse(raw) as { keywords?: unknown }
    const list = Array.isArray(parsed?.keywords)
      ? Array.from(
          new Set(
            parsed.keywords
              .filter((k): k is string => typeof k === 'string')
              .map((k) => normalizeKeyword(k))
              .filter(Boolean),
          ),
        )
      : []
    cachedBlacklist = list
    cachedMtimeMs = stat.mtimeMs
    return list
  } catch {
    return cachedBlacklist || []
  }
}

function writeSearchBlacklist(keywords: string[]): string[] {
  const clean = Array.from(new Set(keywords.map(normalizeKeyword).filter(Boolean))).slice(0, 200)
  const dir = path.dirname(BLACKLIST_PATH)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = `${BLACKLIST_PATH}.tmp.${process.pid}`
  fs.writeFileSync(
    tmpPath,
    JSON.stringify({ keywords: clean, updatedAt: new Date().toISOString() }, null, 2),
    { mode: 0o600, encoding: 'utf8' },
  )
  fs.renameSync(tmpPath, BLACKLIST_PATH)
  cachedBlacklist = clean
  try {
    cachedMtimeMs = fs.statSync(BLACKLIST_PATH).mtimeMs
  } catch {
    cachedMtimeMs = Date.now()
  }
  return clean
}

export function addSearchBlacklistKeyword(raw: string): string[] {
  const kw = normalizeKeyword(raw)
  if (!kw) return getSearchBlacklist()
  const current = getSearchBlacklist()
  if (current.includes(kw)) return current
  return writeSearchBlacklist([kw, ...current])
}

export function removeSearchBlacklistKeyword(raw: string): string[] {
  const kw = normalizeKeyword(raw)
  const current = getSearchBlacklist()
  return writeSearchBlacklist(current.filter((item) => item !== kw))
}

export function isBlockedSearchKeyword(raw: string): boolean {
  if (isBuiltinNoiseKeyword(raw)) return true
  const kw = normalizeKeyword(raw)
  if (!kw) return true
  return getSearchBlacklist().includes(kw)
}
