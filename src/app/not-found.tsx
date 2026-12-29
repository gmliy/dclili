import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: '页面未找到 (404)',
  robots: { index: false, follow: false },
}

export default function RootNotFound() {
  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#ffffff',
          color: '#171717',
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
          padding: '24px',
        }}
      >
        <main style={{ maxWidth: '400px', textAlign: 'center' }}>
          <p
            style={{
              margin: 0,
              fontSize: '56px',
              fontWeight: 600,
              lineHeight: 1,
              letterSpacing: '-0.03em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            404
          </p>
          <h1 style={{ margin: '16px 0 0', fontSize: '20px', fontWeight: 600 }}>
            页面未找到
          </h1>
          <p style={{ margin: '8px 0 0', fontSize: '14px', lineHeight: 1.6, color: '#737373' }}>
            你访问的页面可能已被移除、链接地址有误或暂未开放。
          </p>
          <div
            style={{
              marginTop: '24px',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              justifyContent: 'center',
            }}
          >
            <Link
              href="/"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '40px',
                padding: '0 18px',
                borderRadius: '6px',
                backgroundColor: '#171717',
                color: '#ffffff',
                fontSize: '14px',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              返回首页
            </Link>
            <Link
              href="/search"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '40px',
                padding: '0 18px',
                borderRadius: '6px',
                border: '1px solid #d4d4d4',
                backgroundColor: '#ffffff',
                color: '#171717',
                fontSize: '14px',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              站内搜索
            </Link>
          </div>
        </main>
      </body>
    </html>
  )
}
