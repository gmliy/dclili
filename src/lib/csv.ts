/**
 * CSV 单元格安全转义（防公式注入 + RFC 4180 引号转义）
 */
export function csvEscape(raw: unknown): string {
  const val = String(raw ?? '')
  const safeVal = /^[\s\t\r\n]*[=+\-@|]|^[\t\r\n]/.test(val) ? `'${val}` : val
  if (/[",\n\r]/.test(safeVal)) {
    return `"${safeVal.replace(/"/g, '""')}"`
  }
  return safeVal
}
