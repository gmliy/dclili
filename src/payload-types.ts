/* tslint:disable */
/* eslint-disable */
/**
 * 初始类型定义文件：首次安装时 `pnpm run generate:types` 会根据 payload.config.ts 自动更新此文件。
 */
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'

export type AccessLevel = 'public' | 'login' | 'vip'
export type TargetCollection = 'videos' | 'galleries' | 'articles'

export interface User {
  id: number
  nickname?: string | null
  avatar?: number | Media | null
  bio?: string | null
  role: 'admin' | 'vip' | 'member'
  vipExpiresAt?: string | null
  followersCount?: number | null
  emailVerified?: boolean | null
  emailVerifiedAt?: string | null
  sessionVersion?: number | null
  bannedUntil?: string | null
  commentBannedUntil?: string | null
  submitBannedUntil?: string | null
  email: string
  updatedAt: string
  createdAt: string
}

export interface MediaSize {
  url?: string | null
  width?: number | null
  height?: number | null
  mimeType?: string | null
  filesize?: number | null
  filename?: string | null
}

export interface Media {
  id: number
  alt?: string | null
  accessLevel?: AccessLevel | 'private' | null
  url?: string | null
  thumbnailURL?: string | null
  filename?: string | null
  mimeType?: string | null
  filesize?: number | null
  width?: number | null
  height?: number | null
  sizes?: {
    thumbnail?: MediaSize
    card?: MediaSize
    large?: MediaSize
  }
  updatedAt: string
  createdAt: string
}

export interface CategoryFeaturedContentItem {
  relationTo: 'galleries' | 'videos' | 'articles'
  value: number | Gallery | Video | Article
}

export interface Category {
  id: number
  name: string
  slug: string
  description?: string | null
  isFeatured?: boolean | null
  sortOrder?: number | null
  featuredContents?: CategoryFeaturedContentItem[] | null
  seoTitle?: string | null
  seoDescription?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface Tag {
  id: number
  name: string
  slug: string
  description?: string | null
  isModel?: boolean | null
  aliases?: string | null
  seoTitle?: string | null
  seoDescription?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface Article {
  id: number
  title: string
  slug: string
  author?: number | User | null
  coverImage?: number | Media | null
  summary?: string | null
  content: SerializedEditorState
  categories?: (number | Category)[] | null
  tags?: (number | Tag)[] | null
  accessLevel?: AccessLevel | null
  isVip?: boolean | null
  status: 'draft' | 'published'
  isPinned?: boolean | null
  pinOrder?: number | null
  publishedAt?: string | null
  viewCount?: number | null
  likeCount?: number | null
  bookmarkCount?: number | null
  seoTitle?: string | null
  seoDescription?: string | null
  seoKeywords?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface GalleryImageItem {
  id?: string | null
  image: number | Media
  caption?: string | null
}

export interface Gallery {
  id: number
  title: string
  slug: string
  modelName?: string | null
  author?: number | User | null
  coverImage?: number | Media | null
  description?: string | null
  images: GalleryImageItem[]
  categories?: (number | Category)[] | null
  tags?: (number | Tag)[] | null
  galleryType?: ('photo' | 'portrait') | null
  accessLevel?: AccessLevel | null
  freePreviewCount?: number | null
  isVip?: boolean | null
  status: 'draft' | 'published'
  isPinned?: boolean | null
  pinOrder?: number | null
  publishedAt?: string | null
  allowDownload?: boolean | null
  imageCount?: number | null
  viewCount?: number | null
  likeCount?: number | null
  bookmarkCount?: number | null
  seoTitle?: string | null
  seoDescription?: string | null
  seoKeywords?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface VideoSourceItem {
  id?: string | null
  label: string
  url: string
}

export interface Video {
  id: number
  title: string
  slug: string
  modelName?: string | null
  author?: number | User | null
  coverImage?: number | Media | null
  videoUrl: string
  sources?: VideoSourceItem[] | null
  previewUrl?: string | null
  duration?: string | null
  quality?: '4K' | '1080P' | '720P' | 'HDR' | null
  description?: string | null
  categories?: (number | Category)[] | null
  tags?: (number | Tag)[] | null
  accessLevel?: AccessLevel | null
  isVip?: boolean | null
  status: 'draft' | 'published'
  isPinned?: boolean | null
  pinOrder?: number | null
  publishedAt?: string | null
  viewCount?: number | null
  likeCount?: number | null
  bookmarkCount?: number | null
  seoTitle?: string | null
  seoDescription?: string | null
  seoKeywords?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface Plan {
  id: number
  name: string
  slug: string
  priceCents: number
  originalPriceCents?: number | null
  currency: 'CNY' | 'USD'
  durationDays: number
  badge?: string | null
  description?: string | null
  features?: { id?: string | null; text: string }[] | null
  sortOrder?: number | null
  active?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface Order {
  id: number
  orderNo: string
  user: number | User
  plan: number | Plan
  planName: string
  durationDays: number
  amountCents: number
  currency: 'CNY' | 'USD'
  provider: 'stripe' | 'epay_alipay' | 'epay_wxpay'
  providerTradeNo?: string | null
  status: 'pending' | 'paid' | 'failed' | 'refunded'
  paidAt?: string | null
  updatedAt: string
  createdAt: string
}

export interface Like {
  id: number
  user: number | User
  targetType: TargetCollection
  targetId: number
  uniqueKey: string
  updatedAt: string
  createdAt: string
}

export interface Bookmark {
  id: number
  user: number | User
  targetType: TargetCollection
  targetId: number
  uniqueKey: string
  folder?: string | null
  updatedAt: string
  createdAt: string
}

export interface Follow {
  id: number
  follower: number | User
  following: number | User
  uniqueKey: string
  updatedAt: string
  createdAt: string
}

export interface Comment {
  id: number
  user: number | User
  parent?: number | Comment | null
  targetType: TargetCollection
  targetId: number
  content: string
  approved?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface Report {
  id: number
  reporter?: number | User | null
  targetType: TargetCollection | 'comments' | 'site'
  targetId: number
  reason: 'broken_link' | 'inappropriate' | 'copyright' | 'spam' | 'other' | 'cooperation' | 'suggestion'
  details?: string | null
  status: 'pending' | 'resolved' | 'dismissed'
  updatedAt: string
  createdAt: string
}

export interface RedeemCode {
  id: number
  code: string
  durationDays: number
  status: 'unused' | 'used' | 'disabled'
  usedBy?: number | User | null
  usedAt?: string | null
  note?: string | null
  updatedAt: string
  createdAt: string
}

export interface ViewHistoryItem {
  id: number
  user: number | User
  targetType: TargetCollection
  targetId: number
  uniqueKey: string
  lastViewedAt: string
  progressSeconds?: number | null
  durationSeconds?: number | null
  updatedAt: string
  createdAt: string
}

export interface Notification {
  id: number
  recipient: number | User
  actor?: number | User | null
  type: 'comment' | 'follow' | 'vip' | 'system'
  title: string
  message?: string | null
  link?: string | null
  read?: boolean | null
  updatedAt: string
  createdAt: string
}

export type HeaderNavLinkType = 'custom' | 'category'

export interface HeaderNavChildItem {
  id?: string | null
  label: string
  linkType?: HeaderNavLinkType | null
  category?: number | Category | null
  href?: string | null
  openInNewTab?: boolean | null
}

export interface HeaderNavItem {
  id?: string | null
  label: string
  linkType?: HeaderNavLinkType | null
  category?: number | Category | null
  href?: string | null
  openInNewTab?: boolean | null
  children?: HeaderNavChildItem[] | null
}

export type MobileBottomNavLinkType = 'preset' | 'category' | 'custom'

export type MobileBottomNavPresetPage =
  | 'home'
  | 'videos'
  | 'photosets'
  | 'galleries'
  | 'articles'
  | 'explore'
  | 'series'
  | 'categories'
  | 'tags'
  | 'creators'
  | 'following'
  | 'submit'
  | 'vip'
  | 'search'
  | 'account'

export type MobileBottomNavIcon =
  | 'home'
  | 'film'
  | 'camera'
  | 'image'
  | 'file-text'
  | 'user'
  | 'compass'
  | 'folder'
  | 'layers'
  | 'hash'
  | 'users'
  | 'crown'
  | 'search'
  | 'rss'
  | 'flame'
  | 'star'
  | 'heart'
  | 'link'

export interface MobileBottomNavItem {
  id?: string | null
  label: string
  linkType?: MobileBottomNavLinkType | null
  icon?: MobileBottomNavIcon | null
  presetPage?: MobileBottomNavPresetPage | null
  category?: number | Category | null
  href?: string | null
  openInNewTab?: boolean | null
}

export interface HeroBannerItem {
  id?: string | null
  enabled?: boolean | null
  openInNewTab?: boolean | null
  title: string
  subtitle?: string | null
  badge?: string | null
  image?: number | Media | null
  link: string
}

export interface Series {
  id: number
  title: string
  slug: string
  description?: string | null
  coverImage?: (number | null) | Media
  status: 'published' | 'draft'
  featured?: boolean | null
  sortOrder?: number | null
  videos?: (number | Video)[] | null
  galleries?: (number | Gallery)[] | null
  articles?: (number | Article)[] | null
  seoTitle?: string | null
  seoDescription?: string | null
  noIndex?: boolean | null
  updatedAt: string
  createdAt: string
}

export interface SiteSetting {
  id: number
  siteName?: string | null
  logoText?: string | null
  siteTagline?: string | null
  announcementEnabled?: boolean | null
  announcementDismissible?: boolean | null
  announcementTone?: ('default' | 'vip' | 'warning') | null
  announcementStartAt?: string | null
  announcementExpiresAt?: string | null
  announcement?: string | null
  announcementLink?: string | null
  heroTitle?: string | null
  heroDescription?: string | null
  homeHeroVideo?: (number | null) | Video
  homeHeroGalleries?: (number | Gallery)[] | null
  homeFeaturedVideos?: (number | Video)[] | null
  homeHotGalleries?: (number | Gallery)[] | null
  homeFeaturedArticles?: (number | Article)[] | null
  headerNavItems?: HeaderNavItem[] | null
  mobileBottomNavItems?: MobileBottomNavItem[] | null
  heroBanners?: HeroBannerItem[] | null
  hotSearchKeywords?: string | null
  footerText?: string | null
  allowRegistration?: boolean | null
  requireEmailVerification?: boolean | null
  commentRequireApproval?: boolean | null
  allowUserSubmissions?: boolean | null
  allowComments?: boolean | null
  blockedEmailDomains?: string | null
  commentBlockedWords?: string | null
  vipDailyZipDownloadLimit?: number | null
  seoHomeTitle?: string | null
  seoPhotosTitle?: string | null
  seoPhotosDescription?: string | null
  seoVideosTitle?: string | null
  seoVideosDescription?: string | null
  seoArticlesTitle?: string | null
  seoArticlesDescription?: string | null
  seoSeriesTitle?: string | null
  seoSeriesDescription?: string | null
  photosLabel?: string | null
  videosLabel?: string | null
  articlesLabel?: string | null
  seoDefaultImage?: (number | null) | Media
  seoDefaultDescription?: string | null
  seoTitleSuffix?: string | null
  seoNoindex?: boolean | null
  seoDefaultKeywords?: string | null
  googleSiteVerification?: string | null
  bingSiteVerification?: string | null
  baiduSiteVerification?: string | null
  yandexSiteVerification?: string | null
  indexNowKey?: string | null
  twitterHandle?: string | null
  telegramChannel?: string | null
  instagramUrl?: string | null
  socialOtherUrls?: string | null
  umamiScriptUrl?: string | null
  umamiWebsiteId?: string | null
  googleAnalyticsId?: string | null
  cloudflareBeaconToken?: string | null
  clarityProjectId?: string | null
  baiduTongjiId?: string | null
  customRobotsTxt?: string | null
  customHeadCode?: string | null
  customBodyEndCode?: string | null
  imageAutoCompress?: boolean | null
  imageMaxDimension?: number | null
  imageWebpQuality?: number | null
  imageKeepOriginal?: boolean | null
  deleteImportArchiveAfterSuccess?: boolean | null
  bulkImportDuplicateStrategy?: ('skip' | 'overwrite') | null
  maintenanceMode?: boolean | null
  maintenanceTitle?: string | null
  maintenanceMessage?: string | null
  maintenanceEta?: string | null
  maintenanceContactLabel?: string | null
  maintenanceContactUrl?: string | null
  updatedAt?: string | null
  createdAt?: string | null
}

export interface SearchLog {
  id: number
  keyword: string
  displayKeyword: string
  resultCount: number
  hasResults?: boolean | null
  channel?: string | null
  updatedAt: string
  createdAt: string
}

export interface AdminAuditLog {
  id: number
  action: string
  operator?: (number | null) | User
  operatorEmail?: string | null
  targetType?: string | null
  targetCount?: number | null
  summary: string
  details?: string | null
  updatedAt: string
  createdAt: string
}

export interface Config {
  auth: {
    users: {
      forgotPassword: {
        email: string
        password: string
      }
      login: {
        email: string
        password: string
      }
      registerFirstUser: {
        email: string
        password: string
      }
      unlock: {
        email: string
        password: string
      }
    }
  }
  collections: {
    users: User
    media: Media
    categories: Category
    tags: Tag
    videos: Video
    galleries: Gallery
    articles: Article
    series: Series
    plans: Plan
    orders: Order
    likes: Like
    bookmarks: Bookmark
    follows: Follow
    comments: Comment
    reports: Report
    'redeem-codes': RedeemCode
    'view-history': ViewHistoryItem
    notifications: Notification
    'admin-audit-logs': AdminAuditLog
    'search-logs': SearchLog
  }
  globals: {
    'site-settings': SiteSetting
  }
  db: {
    defaultIDType: number
  }
  user: User & {
    collection: 'users'
  }
}

declare module 'payload' {
  export interface GeneratedTypes extends Config {}
}
