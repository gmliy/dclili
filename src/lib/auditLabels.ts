export const AUDIT_ACTION_LABELS: Record<string, string> = {
  moderate_report_resolve: '处理举报',
  moderate_report_dismiss: '忽略举报',
  redeem_batch_create: '生成兑换码',
  redeem_manage: '兑换码管理',
  user_vip_grant: '发放 VIP',
  user_revoke_vip: '回收 VIP',
  user_role_change: '变更角色',
  user_ban: '封禁用户',
  user_unban: '解封用户',
  user_restrict_comment: '禁止评论',
  user_unrestrict_comment: '解除禁评',
  user_restrict_submit: '禁止投稿',
  user_unrestrict_submit: '解除禁投',
  user_reset_password: '重置密码',
  vip_remind: 'VIP 到期提醒',
  update_system_integrations: '更新服务集成',
  update_site_settings: '更新站点设置',
  site_config_update: '更新站点设置',
  seo_config_update: '更新 SEO 设置',
  update_webhook_alert: '更新告警推送',
  indexnow_test: 'IndexNow 测试',
  indexnow_batch: 'IndexNow 推送',
  indexnow_push: 'IndexNow 主动推送',
  refresh_sitemap: '刷新 Sitemap 缓存',
  image_settings_update: '更新压缩设置',
  bulk_content: '批量内容管理',
  schedule_action: '排期调整',
  moderate_approve: '审核通过',
  moderate_reject: '审核驳回',
  moderate_comment_approve: '通过评论',
  moderate_comment_delete: '删除评论',
  order_status_update: '调整订单状态',
  'site.hot_keyword.add': '设为推荐热词',
  'search_logs.clear': '清理搜索日志',
  'search_logs.blacklist': '拉黑搜索热词',
  'search_logs.delete_keyword': '删除搜索热词',
  'asset_audit.run': '资源巡检',
  orphan_media_delete: '清理孤儿文件',
  compress_media: '批量压缩图片',
  bulk_video_import: '批量导入视频',
  bulk_gallery_import: '批量导入图集',
  bulk_gallery_retry: '重试导入图集',
  maintenance_run: '例行维护清理',
  cache_revalidate: '刷新全站缓存',
  broadcast_send: '群发站内通知',
}

export const AUDIT_TARGET_LABELS: Record<string, string> = {
  users: '用户',
  reports: '举报反馈',
  'redeem-codes': '兑换码',
  'system-integrations': '服务集成',
  'site-settings': '站点设置',
  galleries: '写真',
  videos: '视频',
  articles: '文章',
  comments: '评论',
  orders: '订单',
  media: '媒体库',
  series: '专题合集',
  'search-logs': '搜索日志',
  notifications: '站内通知',
  all: '全站内容',
  mixed: '混合对象',
  cache: '全站缓存',
}

const LEGACY_VIP_GRANT_SUMMARY_RE = /开通\/延期\s*VIP|开通永久\s*VIP|延期\s*VIP/i

export function formatAuditActionLabel(action: unknown, summary?: unknown): string {
  const raw = typeof action === 'string' ? action.trim() : ''
  if (!raw) return '-'
  if (raw === 'redeem_manage') {
    const summaryText = typeof summary === 'string' ? summary : ''
    if (LEGACY_VIP_GRANT_SUMMARY_RE.test(summaryText)) {
      return '发放 VIP'
    }
  }
  return AUDIT_ACTION_LABELS[raw] || raw
}

export function formatAuditTargetLabel(targetType: unknown): string {
  const raw = typeof targetType === 'string' ? targetType.trim() : ''
  if (!raw) return '-'
  return AUDIT_TARGET_LABELS[raw] || raw
}
