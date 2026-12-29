export const ANN_DISMISS_COOKIE = 'dclili_ann_dismiss'
export const VIP_DISMISS_COOKIE = 'dclili_vip_dismiss'

export function hashAnnouncementToken(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) {
    h = ((h << 5) + h) ^ text.charCodeAt(i)
  }
  return (h >>> 0).toString(36)
}
