export const REPORT_REASON_LABELS: Record<string, string> = {
  cooperation: '合作咨询',
  suggestion: '内容建议',
  broken_link: '资源失效/无法播放',
  inappropriate: '违规或不当内容',
  copyright: '侵权/版权问题',
  spam: '垃圾广告',
  other: '其他问题',
}

export const REPORT_TARGET_TYPE_LABELS: Record<string, string> = {
  videos: '视频',
  galleries: '图集',
  articles: '文章',
  comments: '评论',
  site: '在线留言',
}

export function getReportReasonLabel(
  reason?: string | null,
  targetType?: string | null,
  targetId?: number | null,
): string {
  if (!reason) {
    return targetType === 'site' || targetId === 0 ? '在线留言' : '待核查'
  }
  if (reason === 'broken_link' && (targetType === 'galleries' || targetType === 'articles')) {
    return '无法加载/显示异常'
  }
  return REPORT_REASON_LABELS[reason] || reason
}

export function getReportTargetTypeLabel(targetType?: string | null): string {
  if (!targetType) return '内容'
  return REPORT_TARGET_TYPE_LABELS[targetType] || targetType
}
