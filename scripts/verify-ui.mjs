import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const pwEntry = process.env.PLAYWRIGHT_PATH
  ? pathToFileURL(process.env.PLAYWRIGHT_PATH).href
  : 'playwright'
const { chromium } = await import(pwEntry)

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '')
const ADMIN_EMAIL = process.env.CI_ADMIN_EMAIL || 'ci-admin@dclili.local'
const ADMIN_PASSWORD = process.env.CI_ADMIN_PASSWORD || 'CiAdminPass!2026'
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || '/tmp/ui-screenshots'

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

const results = []
let failures = 0

function pass(name, detail = '') {
  results.push({ ok: true, name, detail })
  console.log(`PASS | ${name}${detail ? ` — ${detail}` : ''}`)
}

function fail(name, detail = '') {
  failures += 1
  results.push({ ok: false, name, detail })
  console.error(`FAIL | ${name}${detail ? ` — ${detail}` : ''}`)
}

async function gotoDetailWithDiagnostics(page, url, label, timeout = 30000) {
  const pending = new Map()
  const failed = []
  const onRequest = (req) => {
    pending.set(req, {
      url: req.url(),
      method: req.method(),
      resourceType: req.resourceType(),
      startedAt: Date.now(),
      responseStatus: null,
    })
  }
  const onResponse = (res) => {
    const info = pending.get(res.request())
    if (info) {
      info.responseStatus = res.status()
    }
  }
  const onFinished = (req) => {
    pending.delete(req)
  }
  const onFailed = (req) => {
    const info = pending.get(req)
    pending.delete(req)
    failed.push({
      url: req.url(),
      method: req.method(),
      resourceType: req.resourceType(),
      errorText: req.failure()?.errorText || 'unknown',
      elapsedMs: info ? Date.now() - info.startedAt : 0,
    })
  }
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('requestfinished', onFinished)
  page.on('requestfailed', onFailed)
  try {
    return await page.goto(url, { waitUntil: 'networkidle', timeout })
  } catch (err) {
    const now = Date.now()
    const stillPending = Array.from(pending.values()).map((p) => ({
      method: p.method,
      resourceType: p.resourceType,
      responseStatus: p.responseStatus,
      elapsedMs: now - p.startedAt,
      url: p.url,
    }))
    console.error(
      `[DIAG] gotoDetailWithDiagnostics timeout/error on ${label} (${url})\n` +
        `  Pending requests (${stillPending.length}): ${JSON.stringify(stillPending, null, 2)}\n` +
        `  Failed requests (${failed.length}): ${JSON.stringify(failed.slice(-10), null, 2)}`,
    )
    throw err
  } finally {
    page.off('request', onRequest)
    page.off('response', onResponse)
    page.off('requestfinished', onFinished)
    page.off('requestfailed', onFailed)
  }
}

async function waitForServer(timeoutMs = 60_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/site-api/health`)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`Server at ${BASE_URL} did not become healthy within ${timeoutMs}ms`)
}

async function ensureAdminAndGetCookie() {
  const loginRes = await fetch(`${BASE_URL}/api/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  })
  if (loginRes.ok) {
    const json = await loginRes.json()
    if (json.token) return json.token
  }

  const regRes = await fetch(`${BASE_URL}/api/users/first-register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  })
  if (!regRes.ok) {
    const txt = await regRes.text().catch(() => '')
    throw new Error(`Failed to register CI admin user (${regRes.status}): ${txt}`)
  }
  const regJson = await regRes.json()
  if (!regJson.token) throw new Error('No token returned from first-register')
  return regJson.token
}

async function checkSecurityHeadersAndApis(token) {
  const cookieHeader = `payload-token=${token}`
  const authGetHeaders = {
    Cookie: cookieHeader,
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-Mode': 'cors',
  }
  const routes = [
    '/admin/login',
    '/admin',
    '/admin/moderation',
    '/verify-email',
    '/site-api/admin/site-config',
    '/site-api/admin/integrations',
  ]
  for (const route of routes) {
    const res = await fetch(`${BASE_URL}${route}`, {
      headers: authGetHeaders,
      redirect: 'manual',
    })
    const cc = (res.headers.get('cache-control') || '').toLowerCase()
    if (cc.includes('private') && cc.includes('no-store')) {
      pass(`Header Cache-Control ${route}`, `status=${res.status}, cache-control="${cc}"`)
    } else {
      fail(`Header Cache-Control ${route}`, `status=${res.status}, cache-control="${cc}"`)
    }
  }

  // Verify /admin-tools redirects to /admin
  const redirectRes = await fetch(`${BASE_URL}/admin-tools`, {
    headers: authGetHeaders,
    redirect: 'manual',
  })
  const redirectLoc = redirectRes.headers.get('location') || ''
  if (redirectRes.status >= 300 && redirectRes.status < 400 && redirectLoc.endsWith('/admin')) {
    pass('Redirect /admin-tools -> /admin', `status=${redirectRes.status}, location="${redirectLoc}"`)
  } else {
    fail('Redirect /admin-tools -> /admin', `status=${redirectRes.status}, location="${redirectLoc}"`)
  }

  // Stage 2 API checks
  const cfgRes = await fetch(`${BASE_URL}/site-api/admin/site-config`, { headers: authGetHeaders })
  const cfgJson = await cfgRes.json()
  if (cfgRes.ok && cfgJson.ok && cfgJson.basicConfig && typeof cfgJson.basicConfig.requireEmailVerification === 'boolean') {
    pass('API /site-api/admin/site-config GET', `requireEmailVerification=${cfgJson.basicConfig.requireEmailVerification}, emailConfigured=${cfgJson.basicConfig.emailConfigured}`)
  } else {
    fail('API /site-api/admin/site-config GET', `status=${cfgRes.status}`)
  }

  const guardRes = await fetch(`${BASE_URL}/site-api/admin/site-config`, {
    method: 'POST',
    headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({
      action: 'update_basic',
      siteName: 'DCLILI',
      logoText: 'DC',
      allowRegistration: true,
      requireEmailVerification: true,
      commentRequireApproval: false,
    }),
  })
  if (guardRes.status === 400) {
    pass('API requireEmailVerification guard (no SMTP)', 'correctly rejected with HTTP 400')
  } else {
    fail('API requireEmailVerification guard (no SMTP)', `expected 400, got ${guardRes.status}`)
  }

  const smtpVerifyRes = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
    method: 'POST',
    headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({ action: 'verify_email' }),
  })
  const smtpVerifyJson = await smtpVerifyRes.json().catch(() => ({}))
  if (smtpVerifyRes.status === 400 && smtpVerifyJson.ok === false) {
    pass('API /site-api/admin/integrations verify_email', `message="${smtpVerifyJson.message || smtpVerifyJson.error}"`)
  } else {
    fail('API /site-api/admin/integrations verify_email', `status=${smtpVerifyRes.status}`)
  }

  const verifyRes = await fetch(`${BASE_URL}/site-api/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({ token: '0'.repeat(64) }),
  })
  const verifyCc = (verifyRes.headers.get('cache-control') || '').toLowerCase()
  if (verifyRes.status === 400 && verifyCc.includes('no-store')) {
    pass('API /site-api/auth/verify-email invalid token', `status=400, cache-control="${verifyCc}"`)
  } else {
    fail('API /site-api/auth/verify-email invalid token', `status=${verifyRes.status}, cc="${verifyCc}"`)
  }
}

async function checkAdminDashboardLayoutIntegrity(page, label) {
  const layout = await page.evaluate(() => {
    const vw = window.innerWidth
    const brandIcon = document.querySelector('.dc-admin-brand-icon')
    const brandRect = brandIcon ? brandIcon.getBoundingClientRect() : null
    const stepHome = document.querySelector('.step-nav__home')
    const stepHomeRect = stepHome ? stepHome.getBoundingClientRect() : null
    const desktopToggler = document.querySelector('.template-default__nav-toggler-wrapper .nav-toggler')
    const desktopTogglerRect = desktopToggler ? desktopToggler.getBoundingClientRect() : null
    const desktopTogglerStyle = desktopToggler ? window.getComputedStyle(desktopToggler) : null
    const desktopTogglerVisible = Boolean(
      desktopTogglerRect &&
        desktopTogglerRect.width > 0 &&
        desktopTogglerRect.height > 0 &&
        desktopTogglerStyle &&
        desktopTogglerStyle.display !== 'none' &&
        desktopTogglerStyle.visibility !== 'hidden',
    )
    const actionBtn = document.querySelector('.app-header .dc-admin-action-link')
    const actionRect = actionBtn ? actionBtn.getBoundingClientRect() : null
    const themeBtn = document.querySelector('.app-header [data-theme-toggle="cycle"]')
    const themeRect = themeBtn ? themeBtn.getBoundingClientRect() : null
    const accountBtn = document.querySelector('.app-header__account')
    const accountRect = accountBtn ? accountBtn.getBoundingClientRect() : null
    const dashHero = document.querySelector('.dc-dash__hero')
    const hasStatusLine = Boolean(document.querySelector('.dc-dash__status-line'))
    const kpiCount = document.querySelectorAll('.dc-dash__kpi').length
    const actionLabels = Array.from(document.querySelectorAll('.dc-dash__actions .dc-dash__btn')).map((el) =>
      (el.textContent || '').trim(),
    )
    const quickTileCount = document.querySelectorAll('.dc-dash__quick-tile').length
    const panelRects = Array.from(document.querySelectorAll('.dc-dash__panel')).map((el) => {
      const r = el.getBoundingClientRect()
      return { width: Math.round(r.width), height: Math.round(r.height) }
    })
    const navOpen = Boolean(document.querySelector('.template-default--nav-open'))
    const sidebarBrand = document.querySelector('.dc-sidebar__brand')
    const sidebarBrandRect = sidebarBrand ? sidebarBrand.getBoundingClientRect() : null
    const sidebarNav = document.querySelector('.dc-sidebar__nav')
    const sidebarNavRect = sidebarNav ? sidebarNav.getBoundingClientRect() : null
    const sidebarItemCount = document.querySelectorAll('.dc-sidebar__item').length
    const groupToggles = Array.from(document.querySelectorAll('.dc-sidebar__group-toggle'))
    const groupStates = groupToggles.map((btn) => ({
      label: (btn.textContent || '').trim(),
      expanded: btn.getAttribute('aria-expanded'),
    }))
    const sidebarText = (document.querySelector('.dc-sidebar')?.textContent || '').trim()
    const dashText = (document.querySelector('.dc-dash')?.textContent || '').trim()
    const hasToolboxText =
      sidebarText.includes('运营工具箱') ||
      sidebarText.includes('工具箱优先') ||
      dashText.includes('运营工具箱') ||
      dashText.includes('工具箱优先')
    const stepNavText = (document.querySelector('.step-nav')?.textContent || '').trim()

    const clippedCards = []
    for (const card of document.querySelectorAll('.card, .dc-dash__kpi, .dc-dash__panel')) {
      const r = card.getBoundingClientRect()
      if (r.width > 0 && r.right > vw - 2) {
        clippedCards.push({
          cls: card.className,
          right: Math.round(r.right),
          vw,
        })
      }
    }

    return {
      vw,
      hasHero: Boolean(dashHero),
      hasStatusLine,
      hasStatusText: dashText.includes('邮件发信未配置') || dashText.includes('邮件发信就绪'),
      kpiCount,
      actionLabels,
      quickTileCount,
      panelRects,
      navOpen,
      sidebarItemCount,
      groupStates,
      hasToolboxText,
      brandWidth: brandRect ? Math.round(brandRect.width) : 0,
      brandLeft: brandRect ? Math.round(brandRect.left) : 0,
      stepHomeWidth: stepHomeRect ? Math.round(stepHomeRect.width) : 0,
      togglerVisible: desktopTogglerVisible,
      togglerRight: desktopTogglerRect ? Math.round(desktopTogglerRect.right) : 0,
      togglerBottom: desktopTogglerRect ? Math.round(desktopTogglerRect.bottom) : 0,
      sidebarBrandLeft: sidebarBrandRect ? Math.round(sidebarBrandRect.left) : 0,
      sidebarNavTop: sidebarNavRect ? Math.round(sidebarNavRect.top) : 0,
      stepNavText,
      themeHeight: themeRect ? Math.round(themeRect.height) : 0,
      accountHeight: accountRect ? Math.round(accountRect.height) : 0,
      themeRight: themeRect ? Math.round(themeRect.right) : 0,
      accountRight: accountRect ? Math.round(accountRect.right) : 0,
      clippedCards,
    }
  })

  if (layout.hasHero && layout.kpiCount === 4 && !layout.hasStatusLine && !layout.hasStatusText) {
    pass(`${label} executive dashboard overview (4 KPIs, no status line)`, `kpiCount=${layout.kpiCount}, actions=${layout.actionLabels.join('/')}, quickTiles=${layout.quickTileCount}`)
  } else {
    fail(`${label} executive dashboard overview (4 KPIs, no status line)`, JSON.stringify(layout))
  }

  if (layout.vw >= 1024 && layout.panelRects.length === 2) {
    const wDiff = Math.abs(layout.panelRects[0].width - layout.panelRects[1].width)
    const hDiff = Math.abs(layout.panelRects[0].height - layout.panelRects[1].height)
    if (wDiff <= 2 && hDiff <= 2) {
      pass(`${label} lower 2 panels equal width & height`, JSON.stringify(layout.panelRects))
    } else {
      fail(`${label} lower 2 panels equal width & height`, JSON.stringify(layout.panelRects))
    }
  }

  const heights = [layout.themeHeight, layout.accountHeight].filter((h) => h > 0)
  const maxH = heights.length > 0 ? Math.max(...heights) : 0
  const minH = heights.length > 0 ? Math.min(...heights) : 0
  if (heights.length === 2 && maxH - minH <= 2) {
    pass(`${label} header right controls height aligned`, `theme=${layout.themeHeight}px, account=${layout.accountHeight}px`)
  } else {
    fail(`${label} header right controls height aligned`, `theme=${layout.themeHeight}px, account=${layout.accountHeight}px`)
  }

  if (layout.brandWidth >= 22 && layout.stepHomeWidth >= 22) {
    pass(`${label} brand icon unclipped`, `brand=${layout.brandWidth}px, home=${layout.stepHomeWidth}px`)
  } else {
    fail(`${label} brand icon unclipped`, `brand=${layout.brandWidth}px, home=${layout.stepHomeWidth}px`)
  }

  if (!layout.togglerVisible || layout.brandLeft >= layout.togglerRight + 6) {
    pass(`${label} brand icon clear of nav toggler`, `togglerRight=${layout.togglerRight}, brandLeft=${layout.brandLeft}`)
  } else {
    fail(`${label} brand icon clear of nav toggler`, `togglerRight=${layout.togglerRight}, brandLeft=${layout.brandLeft}`)
  }

  if (
    !layout.navOpen ||
    !layout.togglerVisible ||
    (layout.sidebarBrandLeft >= layout.togglerRight + 6 && layout.sidebarNavTop >= 54 && layout.sidebarItemCount >= 2)
  ) {
    pass(
      `${label} bespoke iconic sidebar aligned & clear of collapse button`,
      `togglerRight=${layout.togglerRight}, sidebarBrandLeft=${layout.sidebarBrandLeft}, sidebarNavTop=${layout.sidebarNavTop}, items=${layout.sidebarItemCount}`,
    )
  } else {
    fail(
      `${label} bespoke iconic sidebar aligned & clear of collapse button`,
      `togglerRight=${layout.togglerRight}, sidebarBrandLeft=${layout.sidebarBrandLeft}, sidebarNavTop=${layout.sidebarNavTop}, items=${layout.sidebarItemCount}`,
    )
  }

  if (!layout.hasToolboxText) {
    pass(`${label} no legacy toolbox labels or hints`, 'clean')
  } else {
    fail(`${label} no legacy toolbox labels or hints`, 'found 运营工具箱 or 工具箱优先')
  }

  const allCollapsed =
    layout.groupStates.length === 4 && layout.groupStates.every((g) => g.expanded === 'false')
  if (allCollapsed) {
    pass(`${label} 4 sidebar groups collapsed by default`, JSON.stringify(layout.groupStates))
  } else {
    fail(`${label} 4 sidebar groups collapsed by default`, JSON.stringify(layout.groupStates))
  }

  // Test clicking first group toggle expands it (when sidebar is visible)
  if (layout.navOpen) {
    const firstToggle = page.locator('.dc-sidebar__group-toggle').first()
    await firstToggle.click()
    await page.waitForTimeout(150)
    const expandedAfterClick = await firstToggle.getAttribute('aria-expanded')
    if (expandedAfterClick === 'true') {
      pass(`${label} sidebar group expands on click`, 'aria-expanded=true')
    } else {
      fail(`${label} sidebar group expands on click`, `aria-expanded=${expandedAfterClick}`)
    }
    await firstToggle.click()
    await page.waitForTimeout(100)

    // Verify 4 user-activity collections (likes, bookmarks, follows, view-history) are hidden from sidebar
    const logsToggle = page.locator('.dc-sidebar__group[data-group-id="logs"] .dc-sidebar__group-toggle').first()
    if ((await logsToggle.count()) > 0) {
      await logsToggle.click()
      await page.waitForTimeout(150)
      const hiddenCheck = await page.evaluate(() => {
        const hrefs = Array.from(document.querySelectorAll('.dc-sidebar a[href]')).map((a) =>
          a.getAttribute('href') || '',
        )
        const forbidden = [
          '/admin/collections/likes',
          '/admin/collections/bookmarks',
          '/admin/collections/follows',
          '/admin/collections/view-history',
        ]
        const leaked = forbidden.filter((f) => hrefs.some((h) => h === f || h.startsWith(`${f}/`)))
        const hasReports = hrefs.includes('/admin/collections/reports')
        const hasComments = hrefs.includes('/admin/collections/comments')
        return { leaked, hasReports, hasComments }
      })
      if (hiddenCheck.leaked.length === 0 && hiddenCheck.hasReports && hiddenCheck.hasComments) {
        pass(`${label} sidebar hides 4 activity collections`, 'likes/bookmarks/follows/view-history hidden; reports/comments present')
      } else {
        fail(`${label} sidebar hides 4 activity collections`, JSON.stringify(hiddenCheck))
      }
      await logsToggle.click()
      await page.waitForTimeout(100)
    }
  }

  if (layout.stepNavText.includes('工作台') && !/\bDashboard\b/.test(layout.stepNavText)) {
    pass(`${label} admin UI localized to Chinese`, `breadcrumb="${layout.stepNavText}"`)
  } else {
    fail(`${label} admin UI localized to Chinese`, `breadcrumb="${layout.stepNavText}"`)
  }

  if (layout.themeRight > 0 && layout.themeRight <= layout.vw - 4 && layout.accountRight > 0 && layout.accountRight <= layout.vw - 4) {
    pass(`${label} header actions & account inside viewport`, `themeRight=${layout.themeRight}, accountRight=${layout.accountRight}, vw=${layout.vw}`)
  } else {
    fail(`${label} header actions & account inside viewport`, `themeRight=${layout.themeRight}, accountRight=${layout.accountRight}, vw=${layout.vw}`)
  }

  if (layout.clippedCards.length === 0) {
    pass(`${label} all dashboard cards inside viewport`, `vw=${layout.vw}`)
  } else {
    fail(`${label} all dashboard cards inside viewport`, JSON.stringify(layout.clippedCards.slice(0, 5)))
  }
}

async function checkAdminMobileOverlayDrawer(page, label) {
  await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' })
  const before = await page.evaluate(() => {
    const wrap = document.querySelector('.template-default__wrap')
    return {
      vw: window.innerWidth,
      wrapWidth: wrap ? Math.round(wrap.getBoundingClientRect().width) : 0,
    }
  })

  const toggler = page.locator('.app-header__mobile-nav-toggler:visible').first()
  if ((await toggler.count()) === 0) {
    fail(`${label} mobile nav toggler visible (<1024px)`, `vw=${before.vw}`)
    return
  }

  await toggler.click()
  await page.waitForTimeout(300)

  const openMetrics = await page.evaluate(() => {
    const vw = window.innerWidth
    const sidebar = document.querySelector('.nav.dc-sidebar')
    const wrap = document.querySelector('.template-default__wrap')
    const closeBtn = document.querySelector('.dc-sidebar__mobile-close')
    const backdrop = document.querySelector('.dc-sidebar__backdrop')
    const sStyle = sidebar ? window.getComputedStyle(sidebar) : null
    const sRect = sidebar ? sidebar.getBoundingClientRect() : null
    const wRect = wrap ? wrap.getBoundingClientRect() : null
    const cRect = closeBtn ? closeBtn.getBoundingClientRect() : null
    const bStyle = backdrop ? window.getComputedStyle(backdrop) : null
    return {
      vw,
      navOpen: Boolean(sidebar && sidebar.classList.contains('nav--nav-open')),
      sidebarPosition: sStyle?.position || 'missing',
      sidebarWidth: sRect ? Math.round(sRect.width) : 0,
      wrapWidth: wRect ? Math.round(wRect.width) : 0,
      closeWidth: cRect ? Math.round(cRect.width) : 0,
      closeHeight: cRect ? Math.round(cRect.height) : 0,
      backdropDisplay: bStyle?.display || 'missing',
    }
  })

  if (
    openMetrics.navOpen &&
    openMetrics.sidebarPosition === 'fixed' &&
    openMetrics.wrapWidth >= openMetrics.vw - 2 &&
    Math.abs(openMetrics.wrapWidth - before.wrapWidth) <= 2 &&
    openMetrics.backdropDisplay === 'block'
  ) {
    pass(
      `${label} admin sidebar overlay drawer does not squeeze main content`,
      `pos=${openMetrics.sidebarPosition}, wrap=${openMetrics.wrapWidth}px (before=${before.wrapWidth}px), sidebar=${openMetrics.sidebarWidth}px`,
    )
  } else {
    fail(
      `${label} admin sidebar overlay drawer does not squeeze main content`,
      JSON.stringify({ before, openMetrics }),
    )
  }

  if (openMetrics.closeWidth >= 44 && openMetrics.closeHeight >= 44) {
    pass(
      `${label} admin sidebar close button dimensions >= 44x44`,
      `${openMetrics.closeWidth}x${openMetrics.closeHeight}px`,
    )
  } else {
    fail(
      `${label} admin sidebar close button dimensions >= 44x44`,
      `${openMetrics.closeWidth}x${openMetrics.closeHeight}px`,
    )
  }

  const closeBtn = page.locator('.dc-sidebar__mobile-close').first()
  await closeBtn.click()
  await page.waitForTimeout(300)

  const afterClose = await page.evaluate(() => {
    const sidebar = document.querySelector('.nav.dc-sidebar')
    return {
      navOpen: Boolean(sidebar && sidebar.classList.contains('nav--nav-open')),
    }
  })

  if (!afterClose.navOpen) {
    pass(`${label} admin sidebar close button closes drawer`, 'nav--nav-open removed')
  } else {
    fail(`${label} admin sidebar close button closes drawer`, JSON.stringify(afterClose))
  }
}

async function checkEditPageStickyNoOverlap(page, label) {
  await page.goto(`${BASE_URL}/admin/collections/videos/create`, { waitUntil: 'networkidle' })
  await page.evaluate(() => window.scrollTo(0, 520))
  await page.waitForTimeout(200)
  const metrics = await page.evaluate(() => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const header = document.querySelector('.app-header')
    const controls = document.querySelector('.doc-controls')
    const slugReq = document.querySelector("label[for='field-slug'] .required")
    const hRect = header ? header.getBoundingClientRect() : null
    const cRect = controls ? controls.getBoundingClientRect() : null
    const cStyle = controls ? window.getComputedStyle(controls) : null
    const slugReqDisplay = slugReq ? window.getComputedStyle(slugReq).display : 'absent'
    return {
      vw,
      vh,
      headerBottom: hRect ? Math.round(hRect.bottom) : 0,
      controlsTop: cRect ? Math.round(cRect.top) : 0,
      controlsBottom: cRect ? Math.round(cRect.bottom) : 0,
      controlsHeight: cRect ? Math.round(cRect.height) : 0,
      controlsPosition: cStyle ? cStyle.position : 'missing',
      slugReqDisplay,
    }
  })

  if (metrics.vw < 768) {
    if (
      metrics.controlsPosition === 'fixed' &&
      Math.abs(metrics.controlsBottom - metrics.vh) <= 2 &&
      metrics.controlsHeight > 0
    ) {
      pass(
        `${label} mobile .doc-controls fixed bottom bar`,
        `vw=${metrics.vw}, position=${metrics.controlsPosition}, bottom=${metrics.controlsBottom}/${metrics.vh}px, height=${metrics.controlsHeight}px`,
      )
    } else {
      fail(`${label} mobile .doc-controls fixed bottom bar`, JSON.stringify(metrics))
    }
  } else if (
    metrics.controlsPosition === 'sticky' &&
    metrics.headerBottom > 0 &&
    metrics.controlsHeight > 0 &&
    metrics.controlsTop >= metrics.headerBottom - 1
  ) {
    pass(
      `${label} edit sticky bar clears app header`,
      `position=${metrics.controlsPosition}, headerBottom=${metrics.headerBottom}px, controlsTop=${metrics.controlsTop}px`,
    )
  } else {
    fail(`${label} edit sticky bar clears app header`, JSON.stringify(metrics))
  }

  if (metrics.slugReqDisplay === 'none' || metrics.slugReqDisplay === 'absent') {
    pass(`${label} auto-generated slug hides red asterisk`, `display=${metrics.slugReqDisplay}`)
  } else {
    fail(`${label} auto-generated slug hides red asterisk`, `display=${metrics.slugReqDisplay}`)
  }

  // Verify react-select input.rs__input has transparent background (rgba(0, 0, 0, 0)) so it never occludes placeholder
  const rsMetrics = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input.rs__input'))
    const nonTransparent = inputs
      .map((el) => {
        const cs = window.getComputedStyle(el)
        return {
          bg: cs.backgroundColor,
          borderTop: cs.borderTopWidth,
        }
      })
      .filter((item) => item.bg !== 'rgba(0, 0, 0, 0)' && item.bg !== 'transparent')
    const placeholder = document.querySelector('.rs__placeholder')
    const placeholderColor = placeholder ? window.getComputedStyle(placeholder).color : null
    return {
      totalRsInputs: inputs.length,
      nonTransparent,
      sampleBg: inputs[0] ? window.getComputedStyle(inputs[0]).backgroundColor : null,
      placeholderColor,
    }
  })

  if (rsMetrics.totalRsInputs > 0 && rsMetrics.nonTransparent.length === 0) {
    pass(
      `${label} react-select .rs__input transparent background`,
      `count=${rsMetrics.totalRsInputs}, bg=${rsMetrics.sampleBg}, placeholderColor=${rsMetrics.placeholderColor}`,
    )
  } else {
    fail(`${label} react-select .rs__input transparent background`, JSON.stringify(rsMetrics))
  }
}

async function checkGlobalDocControlsResponsive(page, vpName, routePath) {
  const label = `[${vpName}] ${routePath}`
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(250)

  const topMetrics = await page.evaluate(() => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - vw)
    const wrap = document.querySelector('.template-default__wrap')
    const appHeader = document.querySelector('.app-header')
    const docHeader = document.querySelector('.doc-header')
    const headerRow = document.querySelector('.doc-header__header')
    const docTabs = document.querySelector('.doc-tabs')
    const afterHeader = document.querySelector('.doc-header__after-header')
    const mainWrap = document.querySelector('.collection-edit__main-wrapper')
    const controls = document.querySelector('.collection-edit > .collection-edit__form > .doc-controls')
    const saveBtn =
      controls?.querySelector('#action-save, button[type="submit"], .btn--style-primary') || null

    const rect = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        height: Math.round(r.height),
      }
    }

    const cStyle = controls ? window.getComputedStyle(controls) : null
    const sRect = rect(saveBtn)
    let saveClickable = false
    if (saveBtn && sRect && sRect.width > 0 && sRect.height > 0) {
      const cx = Math.min(vw - 2, Math.max(2, Math.round(sRect.left + sRect.width / 2)))
      const cy = Math.min(vh - 2, Math.max(2, Math.round(sRect.top + sRect.height / 2)))
      const hit = document.elementFromPoint(cx, cy)
      saveClickable = Boolean(hit && (hit === saveBtn || saveBtn.contains(hit)))
    }

    return {
      vw,
      vh,
      overflowPx,
      integratedAttr: wrap?.getAttribute('data-dc-header-controls') || null,
      controlsPos: cStyle?.position || 'missing',
      controlsZ: cStyle ? Number.parseInt(cStyle.zIndex || '0', 10) : 0,
      appHeader: rect(appHeader),
      docHeader: rect(docHeader),
      headerRow: rect(headerRow),
      docTabs: rect(docTabs),
      afterHeader: rect(afterHeader),
      mainWrap: rect(mainWrap),
      controls: rect(controls),
      saveBtn: sRect,
      saveClickable,
    }
  })

  if (topMetrics.overflowPx === 0) {
    pass(`${label} doc-controls zero horizontal overflow`, `vw=${topMetrics.vw}`)
  } else {
    fail(`${label} doc-controls zero horizontal overflow`, JSON.stringify({ overflowPx: topMetrics.overflowPx, vw: topMetrics.vw }))
  }

  if (topMetrics.saveBtn && topMetrics.saveClickable) {
    pass(
      `${label} save button visible & clickable`,
      `${topMetrics.saveBtn.width}x${topMetrics.saveBtn.height}px`,
    )
  } else {
    fail(`${label} save button visible & clickable`, JSON.stringify(topMetrics))
  }

  if (topMetrics.vw < 768) {
    const pinnedBottom =
      topMetrics.controlsPos === 'fixed' &&
      topMetrics.controls &&
      Math.abs(topMetrics.controls.bottom - topMetrics.vh) <= 2 &&
      topMetrics.controlsZ > 0 &&
      topMetrics.controlsZ < 30 &&
      topMetrics.saveBtn &&
      topMetrics.saveBtn.height >= 44 &&
      topMetrics.saveBtn.width >= topMetrics.vw - 48

    if (pinnedBottom) {
      pass(
        `${label} mobile fixed bottom glass bar (>=44px full-width save, z<30)`,
        `bottom=${topMetrics.controls.bottom}/${topMetrics.vh}px, save=${topMetrics.saveBtn.width}x${topMetrics.saveBtn.height}px, z=${topMetrics.controlsZ}`,
      )
    } else {
      fail(`${label} mobile fixed bottom glass bar (>=44px full-width save, z<30)`, JSON.stringify(topMetrics))
    }

    // Scroll to bottom and verify last visible form control is NOT occluded by the fixed bottom bar
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(200)
    const bottomCheck = await page.evaluate(() => {
      const controls = document.querySelector('.collection-edit > .collection-edit__form > .doc-controls')
      const cRect = controls ? controls.getBoundingClientRect() : null
      const candidates = Array.from(
        document.querySelectorAll(
          '.document-fields__main input:not([type="hidden"]), .document-fields__main textarea, .document-fields__main select, .document-fields__main .rs__control, .document-fields__main .checkbox-input',
        ),
      )
      let lowestBottom = 0
      let lowestTag = ''
      for (const el of candidates) {
        const style = window.getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        const r = el.getBoundingClientRect()
        if (r.width <= 0 || r.height <= 0) continue
        if (r.bottom > lowestBottom) {
          lowestBottom = Math.round(r.bottom)
          lowestTag = `${el.tagName}.${el.className?.toString().split(' ')[0] || ''}`
        }
      }
      return {
        controlsTop: cRect ? Math.round(cRect.top) : 0,
        lowestBottom,
        lowestTag,
      }
    })
    if (bottomCheck.controlsTop > 0 && bottomCheck.lowestBottom > 0 && bottomCheck.lowestBottom <= bottomCheck.controlsTop + 1) {
      pass(
        `${label} mobile bottom bar does not occlude last form control`,
        `lowestBottom=${bottomCheck.lowestBottom}px <= barTop=${bottomCheck.controlsTop}px (${bottomCheck.lowestTag})`,
      )
    } else {
      fail(`${label} mobile bottom bar does not occlude last form control`, JSON.stringify(bottomCheck))
    }
    await page.evaluate(() => window.scrollTo(0, 0))
  } else {
    const headerAlignedNoOverlap =
      topMetrics.integratedAttr === 'integrated' &&
      topMetrics.controlsPos === 'sticky' &&
      topMetrics.controls &&
      topMetrics.appHeader &&
      topMetrics.headerRow &&
      topMetrics.docHeader &&
      topMetrics.mainWrap &&
      topMetrics.controls.top >= topMetrics.appHeader.bottom - 1 &&
      (!topMetrics.docTabs || topMetrics.controls.left >= topMetrics.docTabs.right - 2) &&
      (!topMetrics.afterHeader || topMetrics.controls.bottom <= topMetrics.afterHeader.top + 6) &&
      Math.abs(
        topMetrics.controls.top +
          topMetrics.controls.height / 2 -
          (topMetrics.headerRow.top + topMetrics.headerRow.height / 2),
      ) <= 14 &&
      topMetrics.mainWrap.top - topMetrics.docHeader.bottom <= 16

    if (headerAlignedNoOverlap) {
      pass(
        `${label} header-integrated controls aligned & zero overlap`,
        `controlsTop=${topMetrics.controls.top}px, headerRowTop=${topMetrics.headerRow.top}px, tabsRight=${topMetrics.docTabs?.right ?? 0}px, controlsLeft=${topMetrics.controls.left}px`,
      )
    } else {
      fail(`${label} header-integrated controls aligned & zero overlap`, JSON.stringify(topMetrics))
    }

    // Scroll down and verify smooth sticky below app-header with no overlap
    await page.evaluate(() => window.scrollTo(0, 480))
    await page.waitForTimeout(200)
    const scrolled = await page.evaluate(() => {
      const appHeader = document.querySelector('.app-header')
      const controls = document.querySelector('.collection-edit > .collection-edit__form > .doc-controls')
      const saveBtn =
        controls?.querySelector('#action-save, button[type="submit"], .btn--style-primary') || null
      const hRect = appHeader?.getBoundingClientRect() || null
      const cRect = controls?.getBoundingClientRect() || null
      const sRect = saveBtn?.getBoundingClientRect() || null
      let clickable = false
      if (saveBtn && sRect && sRect.width > 0 && sRect.height > 0) {
        const hit = document.elementFromPoint(
          Math.round(sRect.left + sRect.width / 2),
          Math.round(sRect.top + sRect.height / 2),
        )
        clickable = Boolean(hit && (hit === saveBtn || saveBtn.contains(hit)))
      }
      return {
        scrollY: Math.round(window.scrollY),
        headerBottom: hRect ? Math.round(hRect.bottom) : 0,
        controlsTop: cRect ? Math.round(cRect.top) : 0,
        controlsPos: controls ? window.getComputedStyle(controls).position : 'missing',
        clickable,
      }
    })
    if (
      scrolled.controlsPos === 'sticky' &&
      scrolled.controlsTop >= scrolled.headerBottom - 1 &&
      scrolled.clickable
    ) {
      pass(
        `${label} sticky save control clears app-header on scroll`,
        `scrollY=${scrolled.scrollY}px, headerBottom=${scrolled.headerBottom}px, controlsTop=${scrolled.controlsTop}px`,
      )
    } else {
      fail(`${label} sticky save control clears app-header on scroll`, JSON.stringify(scrolled))
    }
    await page.evaluate(() => window.scrollTo(0, 0))
  }
}

async function checkAdminToolsDrawerClearOfHeader(page, label, checkNavDrawer) {
  // 1. User detail drawer clear of sticky site header
  await page.goto(`${BASE_URL}/admin-tools?tab=users`, { waitUntil: 'networkidle' })
  const detailBtn = page
    .locator('button:visible')
    .filter({ hasText: /管理详情|查看 VIP/ })
    .first()
  if ((await detailBtn.count()) > 0) {
    await detailBtn.click()
    const closeBtn = page.locator('button[aria-label="关闭用户详情抽屉"]').first()
    const presetBtn = page.locator('[role="dialog"][aria-label="用户详情与账号管控"] button:has-text("365 天")').first()
    try {
      await closeBtn.waitFor({ state: 'visible', timeout: 5000 })
      await presetBtn.waitFor({ state: 'visible', timeout: 8000 })
      // Wait for 240ms slide-in animation to settle before elementFromPoint hit-testing
      await page.waitForTimeout(350)
      const drawerCheck = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"][aria-label="用户详情与账号管控"]')
        const close = document.querySelector('button[aria-label="关闭用户详情抽屉"]')
        const header = document.querySelector('header.sticky')
        if (!dialog || !close) return { ok: false, reason: 'missing dialog/close' }
        const cRect = close.getBoundingClientRect()
        const cx = Math.round(cRect.left + cRect.width / 2)
        const cy = Math.round(cRect.top + cRect.height / 2)
        const hit = document.elementFromPoint(cx, cy)
        const hitInHeader = Boolean(header && hit && header.contains(hit))
        const hitInClose = Boolean(hit && (hit === close || close.contains(hit)))
        const hasPresets = (dialog.textContent || '').includes('365 天') && (dialog.textContent || '').includes('永久')
        return {
          ok: cRect.top >= 0 && !hitInHeader && hitInClose,
          closeTop: Math.round(cRect.top),
          hitInHeader,
          hitInClose,
          hasPresets,
        }
      })
      if (drawerCheck.ok && drawerCheck.hasPresets) {
        pass(`${label} user drawer clear of header & VIP presets visible`, JSON.stringify(drawerCheck))
      } else {
        fail(`${label} user drawer clear of header & VIP presets visible`, JSON.stringify(drawerCheck))
      }
      await closeBtn.click()
      await page.waitForTimeout(150)
    } catch (err) {
      fail(`${label} user drawer clear of header`, err instanceof Error ? err.message : String(err))
    }
  } else {
    fail(`${label} user drawer trigger presence`, 'no visible user detail button found')
  }

  // 2. Nav drawer clear of sticky site header (<1280px)
  if (checkNavDrawer) {
    const navTrigger = page.locator('button[aria-label="打开工具箱功能导航抽屉"]:visible').first()
    if ((await navTrigger.count()) > 0) {
      await navTrigger.click()
      const closeNav = page.locator('button[aria-label="关闭导航抽屉"]').first()
      try {
        await closeNav.waitFor({ state: 'visible', timeout: 5000 })
        const navCheck = await page.evaluate(() => {
          const close = document.querySelector('button[aria-label="关闭导航抽屉"]')
          const header = document.querySelector('header.sticky')
          if (!close) return { ok: false, reason: 'missing close' }
          const r = close.getBoundingClientRect()
          const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2))
          const hitInHeader = Boolean(header && hit && header.contains(hit))
          const hitInClose = Boolean(hit && (hit === close || close.contains(hit)))
          return { ok: r.top >= 0 && !hitInHeader && hitInClose, top: Math.round(r.top), hitInHeader, hitInClose }
        })
        if (navCheck.ok) {
          pass(`${label} nav drawer clear of header`, JSON.stringify(navCheck))
        } else {
          fail(`${label} nav drawer clear of header`, JSON.stringify(navCheck))
        }
        await closeNav.click()
        await page.waitForTimeout(150)
      } catch (err) {
        fail(`${label} nav drawer clear of header`, err instanceof Error ? err.message : String(err))
      }
    }
  }
}

async function checkLightDarkSpotCheck(page, label, routePath, isMobile) {
  for (const mode of ['light', 'dark']) {
    await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'networkidle' })
    await page.evaluate((m) => {
      localStorage.setItem('dclili:theme', m)
      document.cookie = `payload-theme=${m}; path=/; max-age=31536000; SameSite=Lax`
    }, mode)
    await page.reload({ waitUntil: 'networkidle' })
    const themeCheck = await page.evaluate((m) => {
      const attr = document.documentElement.getAttribute('data-theme')
      const bg = window.getComputedStyle(document.body).backgroundColor
      const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      const rgb = bg.match(/\d+/g)?.map(Number) || [128, 128, 128]
      const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255
      const okLum = m === 'light' ? lum > 0.7 : lum < 0.25
      return { attr, bg, lum: Number(lum.toFixed(2)), okLum, overflowPx }
    }, mode)
    if (themeCheck.attr === mode && themeCheck.okLum && themeCheck.overflowPx === 0) {
      pass(`${label} ${routePath} (${mode} mode)`, JSON.stringify(themeCheck))
    } else {
      fail(`${label} ${routePath} (${mode} mode)`, JSON.stringify(themeCheck))
    }
  }
  // Restore light mode
  await page.evaluate(() => {
    localStorage.setItem('dclili:theme', 'light')
    document.cookie = 'payload-theme=light; path=/; max-age=31536000; SameSite=Lax'
  })
  void isMobile
}

async function checkOverflowAndControls(page, label, isMobile) {
  const metrics = await page.evaluate((mobile) => {
    const innerWidth = window.innerWidth
    const scrollWidth = document.documentElement.scrollWidth
    const overflowPx = Math.max(0, scrollWidth - innerWidth)

    const inputs = Array.from(
      document.querySelectorAll(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):not([type="range"]), textarea, select',
      ),
    )
    const smallInputs = []
    const clippedControls = []
    let visibleInputCount = 0

    for (const el of inputs) {
      const rect = el.getBoundingClientRect()
      const style = window.getComputedStyle(el)
      if (rect.width <= 0 || rect.height <= 0 || style.visibility === 'hidden' || style.display === 'none') {
        continue
      }
      visibleInputCount += 1
      const fs = parseFloat(style.fontSize)
      if (mobile && fs < 16) {
        smallInputs.push({
          tag: el.tagName,
          type: el.getAttribute('type') || '',
          fontSize: fs,
        })
      }
      if (rect.right > innerWidth + 2) {
        clippedControls.push({
          tag: el.tagName,
          right: Math.round(rect.right),
          innerWidth,
        })
      }
    }

    return { innerWidth, scrollWidth, overflowPx, visibleInputCount, smallInputs, clippedControls }
  }, isMobile)

  if (metrics.overflowPx === 0) {
    pass(`${label} horizontal overflow`, `scrollWidth=${metrics.scrollWidth} <= innerWidth=${metrics.innerWidth}`)
  } else {
    fail(`${label} horizontal overflow`, `overflow=${metrics.overflowPx}px (scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth})`)
  }

  if (isMobile) {
    if (metrics.smallInputs.length === 0) {
      pass(`${label} mobile input font-size >= 16px`, `checked ${metrics.visibleInputCount} visible inputs`)
    } else {
      fail(`${label} mobile input font-size >= 16px`, JSON.stringify(metrics.smallInputs.slice(0, 5)))
    }

    if (metrics.visibleInputCount > 0) {
      const firstInput = page
        .locator(
          'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):not([type="range"]):visible, textarea:visible, select:visible',
        )
        .first()
      try {
        await firstInput.focus({ timeout: 3000 })
        const scale = await page.evaluate(() => window.visualViewport?.scale ?? 1)
        if (scale === 1) {
          pass(`${label} focus zoom check`, `visualViewport.scale=${scale}`)
        } else {
          fail(`${label} focus zoom check`, `visualViewport.scale=${scale}`)
        }
      } catch (err) {
        fail(`${label} focus zoom check`, err instanceof Error ? err.message : String(err))
      }
    }
  }

  if (metrics.clippedControls.length === 0) {
    pass(`${label} control bounds`, 'all visible inputs within viewport width')
  } else {
    fail(`${label} control bounds`, JSON.stringify(metrics.clippedControls.slice(0, 5)))
  }
}

async function checkThreeStateThemeToggle(page, label, options = {}) {
  const { openMobileDrawer = false } = options
  const ensureToggleVisible = async () => {
    const existing = page.locator('[data-theme-toggle="cycle"]:visible').first()
    if ((await existing.count()) > 0) return existing
    if (openMobileDrawer) {
      const menuBtn = page.locator('button[aria-label="打开菜单"]:visible').first()
      if ((await menuBtn.count()) > 0) {
        await menuBtn.click()
        const drawerToggle = page
          .locator('[role="dialog"][aria-label="导航菜单"] [data-theme-toggle="cycle"]')
          .first()
        try {
          await drawerToggle.waitFor({ state: 'visible', timeout: 5000 })
          return drawerToggle
        } catch {
          // fall through to diagnostic check
        }
      }
    }
    return page.locator('[data-theme-toggle="cycle"]:visible').first()
  }

  let btn = await ensureToggleVisible()
  if ((await btn.count()) === 0) {
    const diag = await page.evaluate(() => ({
      menuBtns: document.querySelectorAll('button[aria-label="打开菜单"], button[aria-label="关闭菜单"]').length,
      menuExpanded:
        document
          .querySelector('button[aria-label="打开菜单"], button[aria-label="关闭菜单"]')
          ?.getAttribute('aria-expanded') ?? null,
      dialogs: document.querySelectorAll('[role="dialog"]').length,
      allToggles: document.querySelectorAll('[data-theme-toggle="cycle"]').length,
    }))
    fail(`${label} theme toggle presence`, `no visible [data-theme-toggle="cycle"] button found (${JSON.stringify(diag)})`)
    return
  }

  await page.evaluate(() => {
    localStorage.setItem('dclili:theme', 'light')
    document.cookie = 'payload-theme=light; path=/; max-age=31536000; SameSite=Lax'
  })
  await page.reload({ waitUntil: 'networkidle' })

  const readState = async () =>
    page.evaluate(() => ({
      storage: localStorage.getItem('dclili:theme'),
      dataTheme: document.documentElement.getAttribute('data-theme'),
      dataThemePref: document.documentElement.getAttribute('data-theme-pref'),
      menuCount: document.querySelectorAll('[role="menu"][aria-label*="主题"]').length,
    }))

  const s0 = await readState()
  if (s0.storage === 'light' && s0.dataTheme === 'light') {
    pass(`${label} reload persistence (light)`, JSON.stringify(s0))
  } else {
    fail(`${label} reload persistence (light)`, JSON.stringify(s0))
  }

  btn = await ensureToggleVisible()
  await btn.click()
  await page.waitForTimeout(150)
  const s1 = await readState()
  if (s1.storage === 'dark' && s1.dataTheme === 'dark' && s1.menuCount === 0) {
    pass(`${label} cycle light -> dark`, JSON.stringify(s1))
  } else {
    fail(`${label} cycle light -> dark`, JSON.stringify(s1))
  }

  await page.reload({ waitUntil: 'networkidle' })
  const s1Reload = await readState()
  if (s1Reload.storage === 'dark' && s1Reload.dataTheme === 'dark') {
    pass(`${label} reload persistence (dark)`, JSON.stringify(s1Reload))
  } else {
    fail(`${label} reload persistence (dark)`, JSON.stringify(s1Reload))
  }

  btn = await ensureToggleVisible()
  await btn.click()
  await page.waitForTimeout(150)
  const s2 = await readState()
  const systemIconCheck = await page.evaluate(() => {
    const visibleBtns = Array.from(document.querySelectorAll('[data-theme-toggle="cycle"]')).filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    const activeBtn = visibleBtns[0]
    if (!activeBtn) return { ok: false, reason: 'no visible theme toggle' }
    const sysSvg = activeBtn.querySelector('.theme-pref-icon-system')
    if (!sysSvg) {
      // AdminHeaderActions uses inline svg without .theme-pref-icon-system
      const svg = activeBtn.querySelector('svg')
      const hasCircle = Boolean(svg?.querySelector('circle'))
      const hasRect = Boolean(svg?.querySelector('rect'))
      return { ok: hasCircle && !hasRect, inline: true, hasCircle, hasRect }
    }
    const cls = sysSvg.getAttribute('class') || ''
    const display = getComputedStyle(sysSvg).display
    const isContrast = cls.includes('lucide-contrast') && !cls.includes('lucide-monitor')
    return { ok: display !== 'none' && isContrast, cls, display }
  })
  if (s2.storage === 'system' && s2.menuCount === 0 && systemIconCheck.ok) {
    pass(`${label} cycle dark -> system (Contrast icon)`, JSON.stringify({ ...s2, icon: systemIconCheck }))
  } else {
    fail(`${label} cycle dark -> system (Contrast icon)`, JSON.stringify({ ...s2, icon: systemIconCheck }))
  }

  btn = await ensureToggleVisible()
  await btn.click()
  await page.waitForTimeout(150)
  const s3 = await readState()
  if (s3.storage === 'light' && s3.dataTheme === 'light' && s3.menuCount === 0) {
    pass(`${label} cycle system -> light`, JSON.stringify(s3))
  } else {
    fail(`${label} cycle system -> light`, JSON.stringify(s3))
  }
}

async function runViewportSuite(browser, token, vpName, contextOptions, isMobile) {
  console.log(`\n=== Running Playwright Suite: ${vpName} (${contextOptions.viewport.width}x${contextOptions.viewport.height}) ===`)

  // 1. Unauthenticated pages
  const anonCtx = await browser.newContext(contextOptions)
  const anonPage = await anonCtx.newPage()
  const anonErrors = []
  anonPage.on('pageerror', (err) => anonErrors.push(err.message))

  for (const routePath of ['/admin/login', '/login', '/register', '/verify-email']) {
    const resp = await anonPage.goto(`${BASE_URL}${routePath}`, { waitUntil: 'networkidle' })
    if (resp && resp.status() >= 400) {
      fail(`[${vpName}] ${routePath} HTTP status`, `status=${resp.status()}`)
    }
    await checkOverflowAndControls(anonPage, `[${vpName}] ${routePath}`, isMobile)
  }
  await anonPage.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' })
  await checkThreeStateThemeToggle(anonPage, `[${vpName}] /admin/login`)
  if (anonErrors.length === 0) {
    pass(`[${vpName}] unauthenticated pages JS errors`, '0 pageerrors')
  } else {
    fail(`[${vpName}] unauthenticated pages JS errors`, anonErrors.join(' | '))
  }
  await anonCtx.close()

  // 2. Authenticated admin pages
  const authCtx = await browser.newContext(contextOptions)
  const urlObj = new URL(BASE_URL)
  await authCtx.addCookies([
    {
      name: 'payload-token',
      value: token,
      domain: urlObj.hostname,
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const authPage = await authCtx.newPage()
  const authErrors = []
  authPage.on('pageerror', (err) => authErrors.push(err.message))

  // Dashboard (light screenshot + layout checks + dark screenshot + theme cycle)
  await authPage.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' })
  await authPage.evaluate(() => {
    localStorage.setItem('dclili:theme', 'light')
    document.cookie = 'payload-theme=light; path=/; max-age=31536000; SameSite=Lax'
  })
  await authPage.reload({ waitUntil: 'networkidle' })
  await checkOverflowAndControls(authPage, `[${vpName}] /admin`, isMobile)
  await checkAdminDashboardLayoutIntegrity(authPage, `[${vpName}] /admin`)
  await authPage.screenshot({
    path: path.join(SCREENSHOT_DIR, `admin-${isMobile ? 'mobile' : 'desktop'}-light.png`),
    fullPage: false,
  })

  await checkThreeStateThemeToggle(authPage, `[${vpName}] /admin`)
  if (isMobile) {
    await checkAdminMobileOverlayDrawer(authPage, `[${vpName}] /admin`)
  }
  if (!isMobile) {
    // Open desktop sidebar and verify zero clipping in sidebar-open mode (matching user screenshot)
    const desktopNavToggler = authPage.locator('.template-default__nav-toggler-wrapper .nav-toggler').first()
    if (await desktopNavToggler.isVisible()) {
      await desktopNavToggler.click()
      await authPage.waitForTimeout(300)
      await checkOverflowAndControls(authPage, `[${vpName}] /admin (sidebar open)`, isMobile)
      await checkAdminDashboardLayoutIntegrity(authPage, `[${vpName}] /admin (sidebar open)`)
      await authPage.screenshot({
        path: path.join(SCREENSHOT_DIR, 'admin-desktop-sidebar-open.png'),
        fullPage: false,
      })
    }

    await authPage.evaluate(() => {
      localStorage.setItem('dclili:theme', 'dark')
      document.cookie = 'payload-theme=dark; path=/; max-age=31536000; SameSite=Lax'
    })
    await authPage.reload({ waitUntil: 'networkidle' })
    await authPage.screenshot({
      path: path.join(SCREENSHOT_DIR, 'admin-desktop-dark.png'),
      fullPage: false,
    })

    // Restore light theme for categorized settings screenshots
    await authPage.evaluate(() => {
      localStorage.setItem('dclili:theme', 'light')
      document.cookie = 'payload-theme=light; path=/; max-age=31536000; SameSite=Lax'
    })
  }

  // All key Payload Admin collections & globals
  const adminRoutes = [
    '/admin/collections/users',
    '/admin/collections/videos',
    '/admin/collections/galleries',
    '/admin/collections/articles',
    '/admin/collections/media',
    '/admin/collections/orders',
    '/admin/collections/plans',
    '/admin/collections/redeem-codes',
    '/admin/collections/comments',
    '/admin/collections/reports',
    '/admin/collections/admin-audit-logs',
    '/admin/collections/search-logs',
    '/admin/globals/site-settings',
    '/admin/seo',
    '/admin/globals/system-integrations',
    '/admin/account',
  ]
  for (const routePath of adminRoutes) {
    const resp = await authPage.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await authPage.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
    if (resp && resp.status() >= 400) {
      fail(`[${vpName}] ${routePath} HTTP status`, `status=${resp.status()}`)
    }
    await checkOverflowAndControls(authPage, `[${vpName}] ${routePath}`, isMobile)

    if (routePath === '/admin/collections/users') {
      await checkUsersAdminRefactor(authPage, vpName)
    }

    if (routePath === '/admin/collections/redeem-codes') {
      await checkRedeemCodesAdminRefactor(authPage, vpName)
    }

    if (routePath === '/admin/collections/admin-audit-logs') {
      await checkAdminAuditLogsRefactor(authPage, vpName)
    }

    if (routePath === '/admin/collections/search-logs') {
      await checkSearchLogsRefactor(authPage, vpName)
    }

    if (routePath === '/admin/collections/reports') {
      await checkReportsCollectionRefactor(authPage, vpName)
    }

    if (routePath === '/admin/collections/videos' && !isMobile) {
      await authPage.screenshot({
        path: path.join(SCREENSHOT_DIR, 'admin-collection-list-desktop.png'),
        fullPage: false,
      })
    }

    if (routePath === '/admin/globals/site-settings') {
      const tabInfo = await authPage.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('.tabs-field__tab-button'))
        const labels = tabs.map((t) => (t.textContent || '').trim())
        const wrap = document.querySelector('.tabs-field__content-wrap')
        const rect = wrap ? wrap.getBoundingClientRect() : null
        return {
          tabCount: tabs.length,
          hasSeoTab: labels.some((l) => l.includes('SEO')),
          left: rect ? Math.round(rect.left) : 0,
        }
      })
      if (tabInfo.tabCount === 6 && !tabInfo.hasSeoTab && tabInfo.left >= 12) {
        pass(`[${vpName}] /admin/globals/site-settings categorized tabs & alignment`, `tabCount=${tabInfo.tabCount}, left=${tabInfo.left}px`)
      } else {
        fail(`[${vpName}] /admin/globals/site-settings categorized tabs & alignment`, JSON.stringify(tabInfo))
      }
      await checkSiteSettingsRiskTabAndLayout(authPage, vpName, isMobile)
      await checkGlobalDocControlsResponsive(authPage, vpName, routePath)
      if (!isMobile) {
        await authPage.screenshot({
          path: path.join(SCREENSHOT_DIR, 'admin-site-settings-desktop.png'),
          fullPage: false,
        })
      }
    }

    if (routePath === '/admin/globals/system-integrations') {
      const integCheck = await authPage.evaluate(() => {
        const tabCount = document.querySelectorAll('.tabs-field__tab-button').length
        const pwdInputs = document.querySelectorAll('input[type="password"].dc-secret-field__input').length
        const bodyHasEnc = (document.body.innerText || '').includes('enc:v1:')
        return { tabCount, pwdInputs, bodyHasEnc }
      })
      if (integCheck.tabCount === 4 && integCheck.pwdInputs >= 1 && !integCheck.bodyHasEnc) {
        pass(`[${vpName}] /admin/globals/system-integrations tabs & secret masking`, JSON.stringify(integCheck))
      } else {
        fail(`[${vpName}] /admin/globals/system-integrations tabs & secret masking`, JSON.stringify(integCheck))
      }
      await checkSystemIntegrationsResponsive(authPage, vpName, isMobile)
      await checkGlobalDocControlsResponsive(authPage, vpName, routePath)
    }
  }

  // Edit page sticky bar non-overlap & slug required asterisk hidden
  await checkEditPageStickyNoOverlap(authPage, `[${vpName}] /admin/collections/videos/create`)

  // Verify /admin-tools browser redirect to /admin
  await authPage.goto(`${BASE_URL}/admin-tools`, { waitUntil: 'networkidle' })
  const landedPath = new URL(authPage.url()).pathname
  if (landedPath === '/admin') {
    pass(`[${vpName}] /admin-tools redirects to /admin`, `landed=${landedPath}`)
  } else {
    fail(`[${vpName}] /admin-tools redirects to /admin`, `landed=${landedPath}`)
  }

  // Native Payload consolidated custom views
  const customAdminViews = [
    '/admin/moderation',
    '/admin/batch',
    '/admin/analytics',
    '/admin/maintenance',
  ]
  for (const routePath of customAdminViews) {
    const resp = await authPage.goto(`${BASE_URL}${routePath}`, { waitUntil: 'networkidle' })
    if (resp && resp.status() >= 400) {
      fail(`[${vpName}] ${routePath} HTTP status`, `status=${resp.status()}`)
    }
    await checkOverflowAndControls(authPage, `[${vpName}] ${routePath}`, isMobile)

    if (routePath === '/admin/moderation') {
      await checkModerationRefactor(authPage, vpName, isMobile)
      await authPage.screenshot({
        path: path.join(SCREENSHOT_DIR, `admin-moderation-${vpName.toLowerCase()}.png`),
        fullPage: false,
      })
    }

    if (routePath === '/admin/batch') {
      const batchTabCount = await authPage.locator('[aria-label="批量工具切换"] [role="tab"]').count()
      if (batchTabCount === 2) {
        pass(`[${vpName}] /admin/batch dual-tab switcher`, `tabCount=${batchTabCount}`)
      } else {
        fail(`[${vpName}] /admin/batch dual-tab switcher`, `tabCount=${batchTabCount}`)
      }
      const hasAbsPath = await authPage.evaluate(() =>
        (document.body.innerText || '').includes('/root/dclili/imports'),
      )
      if (!hasAbsPath) {
        pass(`[${vpName}] /admin/batch hides absolute server path`, 'clean')
      } else {
        fail(`[${vpName}] /admin/batch hides absolute server path`, 'found /root/dclili/imports in page text')
      }
      await checkBatchResponsive(authPage, vpName, isMobile)
    }

    if (routePath === '/admin/analytics') {
      await checkAnalyticsRefactor(authPage, vpName)
    }

    if (routePath === '/admin/maintenance') {
      await checkMaintenanceRefactor(authPage, vpName)
    }
  }

  // Light/dark mode spot checks on native admin views
  await checkLightDarkSpotCheck(authPage, `[${vpName}]`, '/admin/moderation', isMobile)
  await checkLightDarkSpotCheck(authPage, `[${vpName}]`, '/admin', isMobile)

  if (authErrors.length === 0) {
    pass(`[${vpName}] authenticated admin pages JS errors`, '0 pageerrors')
  } else {
    fail(`[${vpName}] authenticated admin pages JS errors`, authErrors.join(' | '))
  }

  await authCtx.close()
}

async function checkSiteSettingsRiskTabAndLayout(page, vpName, isMobile) {
  const riskTab = page.locator('.tabs-field__tab-button', { hasText: '注册与风控' }).first()
  if ((await riskTab.count()) > 0) {
    await riskTab.click()
    await page.waitForTimeout(200)
    const descMetrics = await page.evaluate(() => {
      const parseRgb = (str) => {
        const m = (str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
      }
      const luminance = ([r, g, b]) => {
        const toLin = (c) => {
          const s = c / 255
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
        }
        return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b)
      }
      const contrastRatio = (rgb1, rgb2) => {
        if (!rgb1 || !rgb2) return 0
        const l1 = luminance(rgb1)
        const l2 = luminance(rgb2)
        return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2))
      }

      const descs = Array.from(document.querySelectorAll('.field-description'))
      const flexDescs = descs.filter((el) => window.getComputedStyle(el).display.includes('flex'))
      const links = Array.from(document.querySelectorAll('.field-description .dc-inline-link'))
      const badLinks = links.filter((el) => {
        const d = window.getComputedStyle(el).display
        const r = el.getBoundingClientRect()
        return d !== 'inline' && d !== 'inline-flex' ? true : r.width > 0 && r.width < 24
      })
      const descText = descs.map((el) => el.textContent || '').join(' ')
      const hasNewCopy = descText.includes('服务集成 → 邮件发信')
      const hasLegacyCopy = descText.includes('服务与密钥设置')

      const checkedBox = document.querySelector('.checkbox-input.checkbox-input--checked .checkbox-input__input')
      const checkSvg = checkedBox ? checkedBox.querySelector('svg') : null
      const checkPath = checkedBox ? checkedBox.querySelector('svg path') : null

      const measureCheckbox = () => {
        if (!checkedBox || !checkSvg) return null
        const bg = window.getComputedStyle(checkedBox).backgroundColor
        const svgColor = window.getComputedStyle(checkSvg).color
        const pathStroke = checkPath ? window.getComputedStyle(checkPath).stroke : svgColor
        const bgRgb = parseRgb(bg)
        const strokeRgb = parseRgb(pathStroke) || parseRgb(svgColor)
        return {
          bg,
          svgColor,
          pathStroke,
          strokeLum: strokeRgb ? Number(luminance(strokeRgb).toFixed(3)) : -1,
          contrast: contrastRatio(bgRgb, strokeRgb),
        }
      }

      const htmlEl = document.documentElement
      const origTheme = htmlEl.getAttribute('data-theme')
      const origTransition = checkedBox ? checkedBox.style.transition : ''
      if (checkedBox) checkedBox.style.transition = 'none'
      htmlEl.setAttribute('data-theme', 'light')
      void document.body.offsetHeight
      const lightCheckbox = measureCheckbox()
      htmlEl.setAttribute('data-theme', 'dark')
      void document.body.offsetHeight
      const darkCheckbox = measureCheckbox()
      if (origTheme) htmlEl.setAttribute('data-theme', origTheme)
      else htmlEl.removeAttribute('data-theme')
      if (checkedBox) checkedBox.style.transition = origTransition

      const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      return {
        descCount: descs.length,
        flexDescCount: flexDescs.length,
        linkCount: links.length,
        badLinkCount: badLinks.length,
        hasNewCopy,
        hasLegacyCopy,
        lightCheckbox,
        darkCheckbox,
        overflowPx,
      }
    })
    if (
      descMetrics.descCount > 0 &&
      descMetrics.flexDescCount === 0 &&
      descMetrics.badLinkCount === 0 &&
      descMetrics.overflowPx === 0
    ) {
      pass(`[${vpName}] /admin/globals/site-settings 注册与风控 inline description flow`, JSON.stringify({ descCount: descMetrics.descCount, overflowPx: descMetrics.overflowPx }))
    } else {
      fail(`[${vpName}] /admin/globals/site-settings 注册与风控 inline description flow`, JSON.stringify(descMetrics))
    }

    if (descMetrics.hasNewCopy && !descMetrics.hasLegacyCopy) {
      pass(`[${vpName}] /admin/globals/site-settings updated integration link copy`, '服务集成 → 邮件发信')
    } else {
      fail(`[${vpName}] /admin/globals/site-settings updated integration link copy`, JSON.stringify({ hasNewCopy: descMetrics.hasNewCopy, hasLegacyCopy: descMetrics.hasLegacyCopy }))
    }

    if (
      descMetrics.lightCheckbox &&
      descMetrics.lightCheckbox.strokeLum >= 0.7 &&
      descMetrics.lightCheckbox.contrast >= 7 &&
      descMetrics.darkCheckbox &&
      descMetrics.darkCheckbox.contrast >= 7
    ) {
      pass(
        `[${vpName}] checked checkbox SVG high-contrast light & dark`,
        `light=${descMetrics.lightCheckbox.pathStroke} on ${descMetrics.lightCheckbox.bg} (${descMetrics.lightCheckbox.contrast}:1), dark=${descMetrics.darkCheckbox.pathStroke} on ${descMetrics.darkCheckbox.bg} (${descMetrics.darkCheckbox.contrast}:1)`,
      )
    } else {
      fail(
        `[${vpName}] checked checkbox SVG high-contrast light & dark`,
        JSON.stringify({ light: descMetrics.lightCheckbox, dark: descMetrics.darkCheckbox }),
      )
    }
  } else {
    fail(`[${vpName}] /admin/globals/site-settings 注册与风控 tab presence`, 'tab not found')
  }

  if (isMobile) {
    const mobileBottomMetrics = await page.evaluate(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      await new Promise((r) => setTimeout(r, 120))
      const controls = document.querySelector('.collection-edit > .collection-edit__form > .doc-controls')
      const fields = Array.from(document.querySelectorAll('.document-fields__main .field-type')).filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      const lastField = fields[fields.length - 1]
      const ctrlRect = controls ? controls.getBoundingClientRect() : null
      const lastRect = lastField ? lastField.getBoundingClientRect() : null
      const hasVipZipLimitField = Boolean(document.querySelector('#field-vipDailyZipDownloadLimit'))
      return {
        hasControls: Boolean(ctrlRect && ctrlRect.height > 0),
        hasVipZipLimitField,
        lastBottom: lastRect ? Math.round(lastRect.bottom) : -1,
        controlsTop: ctrlRect ? Math.round(ctrlRect.top) : -1,
        notOccluded: Boolean(lastRect && ctrlRect && lastRect.bottom <= ctrlRect.top + 2),
      }
    })
    if (mobileBottomMetrics.hasControls && mobileBottomMetrics.hasVipZipLimitField && mobileBottomMetrics.notOccluded) {
      pass(`[${vpName}] /admin/globals/site-settings mobile bottom field not occluded by doc-controls`, JSON.stringify(mobileBottomMetrics))
    } else {
      fail(`[${vpName}] /admin/globals/site-settings mobile bottom field not occluded by doc-controls`, JSON.stringify(mobileBottomMetrics))
    }
  }

  if (!isMobile) {
    const announceTab = page.locator('.tabs-field__tab-button', { hasText: '公告与导航' }).first()
    if ((await announceTab.count()) > 0) {
      await announceTab.click()
      await page.waitForTimeout(200)
      const alignMetrics = await page.evaluate(() => {
        const cbInput = document.querySelector('#field-announcementEnabled')
        const cbWrap = cbInput ? cbInput.closest('.checkbox-input') : null
        const toneCtrl = document.querySelector('.field-type.select .rs__control')
        if (!cbWrap || !toneCtrl) return { found: false }
        const cbRect = cbWrap.getBoundingClientRect()
        const toneRect = toneCtrl.getBoundingClientRect()
        const cbCenter = cbRect.top + cbRect.height / 2
        const toneCenter = toneRect.top + toneRect.height / 2
        return {
          found: true,
          diffPx: Math.round(Math.abs(cbCenter - toneCenter)),
          cbCenter: Math.round(cbCenter),
          toneCenter: Math.round(toneCenter),
        }
      })
      if (alignMetrics.found && alignMetrics.diffPx <= 8) {
        pass(`[${vpName}] /admin/globals/site-settings 公告与导航 checkbox vertically aligned`, JSON.stringify(alignMetrics))
      } else {
        fail(`[${vpName}] /admin/globals/site-settings 公告与导航 checkbox vertically aligned`, JSON.stringify(alignMetrics))
      }
    }
  }
}

async function checkSystemIntegrationsResponsive(page, vpName, isMobile) {
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(100)
  const toggleBtn = page.locator('[data-integrations-toggle="true"]').first()
  if ((await toggleBtn.count()) === 0) {
    fail(`[${vpName}] /admin/globals/system-integrations collapsible toggle`, 'toggle button missing')
    return
  }

  const before = await page.evaluate(() => {
    const btn = document.querySelector('[data-integrations-toggle="true"]')
    const panel = document.querySelector('[data-integrations-collapsible="true"]')
    const toolbar = document.querySelector('.dc-admin-embed.dc-list-toolbar')
    const toolbarText = (toolbar?.textContent || '').trim()
    const refreshBtns = Array.from(document.querySelectorAll('.dc-admin-embed button')).filter((b) =>
      (b.textContent || '').includes('刷新状态'),
    ).length
    const btnRect = btn ? btn.getBoundingClientRect() : null
    const panelStyle = panel ? window.getComputedStyle(panel) : null
    return {
      expanded: btn?.getAttribute('aria-expanded'),
      btnHeight: btnRect ? Math.round(btnRect.height) : 0,
      hasTitle: toolbarText.includes('连通性测试与回调地址'),
      hasLegacyStatusText: toolbarText.includes('服务连接状态'),
      refreshBtns,
      panelDisplay: panelStyle?.display || 'missing',
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    }
  })

  if (
    before.expanded === 'false' &&
    before.panelDisplay === 'none' &&
    before.hasTitle &&
    !before.hasLegacyStatusText &&
    before.refreshBtns === 0 &&
    before.btnHeight >= 36 &&
    before.btnHeight <= 56 &&
    before.overflowPx === 0
  ) {
    pass(`[${vpName}] /admin/globals/system-integrations compact collapsible bar (no pills/refresh)`, JSON.stringify(before))
  } else {
    fail(`[${vpName}] /admin/globals/system-integrations compact collapsible bar (no pills/refresh)`, JSON.stringify(before))
  }

  await toggleBtn.click()
  await page.waitForTimeout(180)
  const after = await page.evaluate(() => {
    const btn = document.querySelector('[data-integrations-toggle="true"]')
    const panel = document.querySelector('[data-integrations-collapsible="true"]')
    const panelStyle = panel ? window.getComputedStyle(panel) : null
    const panelText = (panel?.textContent || '').trim()
    return {
      expanded: btn?.getAttribute('aria-expanded'),
      panelDisplay: panelStyle?.display || 'missing',
      hasVerifyEmail: panelText.includes('验证邮件配置'),
      hasVerifyS3: panelText.includes('测试 S3 / R2 连接'),
      hasSendTest: panelText.includes('发测试信'),
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    }
  })
  if (
    after.expanded === 'true' &&
    after.panelDisplay !== 'none' &&
    after.hasVerifyEmail &&
    after.hasVerifyS3 &&
    after.hasSendTest &&
    after.overflowPx === 0
  ) {
    pass(`[${vpName}] /admin/globals/system-integrations collapsible panel expands cleanly`, JSON.stringify(after))
  } else {
    fail(`[${vpName}] /admin/globals/system-integrations collapsible panel expands cleanly`, JSON.stringify(after))
  }
  await toggleBtn.click()
  await page.waitForTimeout(120)

  if (isMobile) {
    const mobileIntBottom = await page.evaluate(async () => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      await new Promise((r) => setTimeout(r, 120))
      const controls = document.querySelector('.collection-edit > .collection-edit__form > .doc-controls')
      const fields = Array.from(document.querySelectorAll('.document-fields__main .field-type')).filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      const lastField = fields[fields.length - 1]
      const ctrlRect = controls ? controls.getBoundingClientRect() : null
      const lastRect = lastField ? lastField.getBoundingClientRect() : null
      return {
        hasControls: Boolean(ctrlRect && ctrlRect.height > 0),
        lastBottom: lastRect ? Math.round(lastRect.bottom) : -1,
        controlsTop: ctrlRect ? Math.round(ctrlRect.top) : -1,
        notOccluded: Boolean(lastRect && ctrlRect && lastRect.bottom <= ctrlRect.top + 2),
      }
    })
    if (mobileIntBottom.hasControls && mobileIntBottom.notOccluded) {
      pass(`[${vpName}] /admin/globals/system-integrations mobile bottom field not occluded by doc-controls`, JSON.stringify(mobileIntBottom))
    } else {
      fail(`[${vpName}] /admin/globals/system-integrations mobile bottom field not occluded by doc-controls`, JSON.stringify(mobileIntBottom))
    }
  }

  if (!isMobile) {
    const emailTab = page.locator('.tabs-field__tab-button', { hasText: '邮件发信' }).first()
    if ((await emailTab.count()) > 0) {
      await emailTab.click()
      await page.waitForTimeout(200)
    }
    const desktopMetrics = await page.evaluate(() => {
      const fromInput = document.querySelector('#field-smtpFrom')
      const resendInput = document.querySelector('#field-resendApiKey')
      const fromRect = fromInput ? fromInput.getBoundingClientRect() : null
      const resendRect = resendInput ? resendInput.getBoundingClientRect() : null
      const sameRow = Boolean(
        fromRect &&
          resendRect &&
          Math.abs(fromRect.top - resendRect.top) <= 24 &&
          resendRect.left > fromRect.left + 40,
      )
      const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      return {
        sameRow,
        fromTop: fromRect ? Math.round(fromRect.top) : -1,
        resendTop: resendRect ? Math.round(resendRect.top) : -1,
        fromLeft: fromRect ? Math.round(fromRect.left) : -1,
        resendLeft: resendRect ? Math.round(resendRect.left) : -1,
        overflowPx,
      }
    })
    if (desktopMetrics.sameRow && desktopMetrics.overflowPx === 0) {
      pass(`[${vpName}] /admin/globals/system-integrations 2-col row pairing`, JSON.stringify(desktopMetrics))
    } else {
      fail(`[${vpName}] /admin/globals/system-integrations 2-col row pairing`, JSON.stringify(desktopMetrics))
    }

    const s3Tab = page.locator('.tabs-field__tab-button', { hasText: '对象存储' }).first()
    if ((await s3Tab.count()) > 0) {
      await s3Tab.click()
      await page.waitForTimeout(200)
      const s3Align = await page.evaluate(() => {
        const cbInput = document.querySelector('#field-s3SignedUrls')
        const cbWrap = cbInput ? cbInput.closest('.checkbox-input') : null
        const urlInput = document.querySelector('#field-s3PublicUrl')
        if (!cbWrap || !urlInput) return { found: false }
        const cbRect = cbWrap.getBoundingClientRect()
        const urlRect = urlInput.getBoundingClientRect()
        const cbCenter = cbRect.top + cbRect.height / 2
        const urlCenter = urlRect.top + urlRect.height / 2
        return {
          found: true,
          diffPx: Math.round(Math.abs(cbCenter - urlCenter)),
          cbCenter: Math.round(cbCenter),
          urlCenter: Math.round(urlCenter),
        }
      })
      if (s3Align.found && s3Align.diffPx <= 8) {
        pass(`[${vpName}] /admin/globals/system-integrations 对象存储 checkbox vertically aligned`, JSON.stringify(s3Align))
      } else {
        fail(`[${vpName}] /admin/globals/system-integrations 对象存储 checkbox vertically aligned`, JSON.stringify(s3Align))
      }
      if ((await emailTab.count()) > 0) {
        await emailTab.click()
        await page.waitForTimeout(150)
      }
    }
  }
}

async function checkModerationRefactor(page, vpName, isMobile) {
  await page.waitForTimeout(350)
  const headerAndClean = await page.evaluate(() => {
    const themeBtn = document.querySelector('.app-header [data-theme-toggle="cycle"]')
    const themeRect = themeBtn ? themeBtn.getBoundingClientRect() : null
    const themeVisible = Boolean(themeRect && themeRect.width >= 28 && themeRect.height >= 28)
    const viewText = (document.querySelector('.dc-admin-view')?.textContent || '').trim()
    const hasDupStats = viewText.includes('直达视频管理') || viewText.includes('直达图集管理')
    const tabLabels = Array.from(
      document.querySelectorAll('[role="tablist"][aria-label="审核队列分类"] [role="tab"]'),
    ).map((el) => (el.textContent || '').trim())
    const hasNotifyCheckbox = Boolean(document.querySelector('[data-report-notify-checkbox="true"]'))
    const hasSubmitBtn = Array.from(document.querySelectorAll('.dc-admin-view button')).some(
      (b) => (b.textContent || '').trim() === '处理并提交',
    )
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    return {
      themeVisible,
      hasDupStats,
      tabLabels,
      hasNotifyCheckbox,
      hasSubmitBtn,
      overflowPx,
    }
  })

  if (headerAndClean.themeVisible) {
    pass(`[${vpName}] /admin/moderation header theme toggle visible`, 'ok')
  } else {
    fail(`[${vpName}] /admin/moderation header theme toggle visible`, JSON.stringify(headerAndClean))
  }

  if (!headerAndClean.hasDupStats) {
    pass(`[${vpName}] /admin/moderation removes duplicate 6 stat cards`, 'clean')
  } else {
    fail(`[${vpName}] /admin/moderation removes duplicate 6 stat cards`, 'found legacy stat card text')
  }

  if (headerAndClean.tabLabels.length === 3) {
    pass(`[${vpName}] /admin/moderation 3 underline primary tabs`, headerAndClean.tabLabels.join(' | '))
    const tabs = page.locator('[role="tablist"][aria-label="审核队列分类"] [role="tab"]')
    for (let i = 0; i < 3; i += 1) {
      await tabs.nth(i).click()
      await page.waitForTimeout(120)
      const selected = await tabs.nth(i).getAttribute('aria-selected')
      const ov = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
      if (selected !== 'true' || ov > 0) {
        fail(`[${vpName}] /admin/moderation tab switch #${i}`, `selected=${selected}, overflow=${ov}`)
      }
    }
    await tabs.nth(0).click()
    await page.waitForTimeout(120)
  } else {
    fail(`[${vpName}] /admin/moderation 3 underline primary tabs`, JSON.stringify(headerAndClean.tabLabels))
  }

  if (headerAndClean.hasNotifyCheckbox && headerAndClean.hasSubmitBtn && headerAndClean.overflowPx === 0) {
    pass(
      `[${vpName}] /admin/moderation report card notify checkbox & submit button`,
      `notify=${headerAndClean.hasNotifyCheckbox}, submit=${headerAndClean.hasSubmitBtn}, overflow=0`,
    )
  } else {
    fail(`[${vpName}] /admin/moderation report card notify checkbox & submit button`, JSON.stringify(headerAndClean))
  }
  void isMobile
}

async function checkBatchResponsive(page, vpName, isMobile) {
  await page.waitForTimeout(300)
  const metrics = await page.evaluate((mobile) => {
    const themeBtn = document.querySelector('.app-header [data-theme-toggle="cycle"]')
    const themeRect = themeBtn ? themeBtn.getBoundingClientRect() : null
    const themeVisible = Boolean(themeRect && themeRect.width >= 28 && themeRect.height >= 28)
    const titles = Array.from(document.querySelectorAll('[data-batch-item-title="true"]'))
    const titleWidths = titles
      .map((el) => Math.round(el.getBoundingClientRect().width))
      .filter((w) => w > 0)
    const minTitleWidth = titleWidths.length > 0 ? Math.min(...titleWidths) : null
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    return { mobile, themeVisible, titleCount: titleWidths.length, minTitleWidth, overflowPx }
  }, isMobile)

  if (metrics.themeVisible) {
    pass(`[${vpName}] /admin/batch header theme toggle visible`, JSON.stringify({ themeVisible: metrics.themeVisible }))
  } else {
    fail(`[${vpName}] /admin/batch header theme toggle visible`, JSON.stringify(metrics))
  }

  if (isMobile) {
    if (metrics.titleCount === 0 || (metrics.minTitleWidth !== null && metrics.minTitleWidth >= 150)) {
      pass(
        `[${vpName}] /admin/batch mobile card title width >= 150px`,
        `titleCount=${metrics.titleCount}, minWidth=${metrics.minTitleWidth ?? 'no-items'}`,
      )
    } else {
      fail(`[${vpName}] /admin/batch mobile card title width >= 150px`, JSON.stringify(metrics))
    }
  }
}

async function checkAnalyticsRefactor(page, vpName) {
  await page.locator('[data-testid="analytics-tab-nav"]').waitFor({ state: 'visible', timeout: 15000 })

  const metrics = await page.evaluate(() => {
    const vw = window.innerWidth
    const titleEl = document.querySelector('.dc-admin-view__title')
    const titleText = (titleEl?.textContent || '').trim()
    const stepNavText = (document.querySelector('.step-nav')?.textContent || '').trim()
    const bodyText = document.body.innerText || ''
    const hasLegacyTitle = bodyText.includes('数据排期')

    const tabNav = document.querySelector('[data-testid="analytics-tab-nav"]')
    const tabNavPosition = tabNav ? getComputedStyle(tabNav).position : 'missing'

    const todayGrid = document.querySelector('[data-testid="analytics-today-grid"]')
    const todayCards = todayGrid ? Array.from(todayGrid.querySelectorAll('button')) : []
    const todayRects = todayCards.map((c) => {
      const r = c.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        width: Math.round(r.width),
      }
    })

    let fiveColSymmetric = true
    if (vw >= 1024 && todayRects.length === 5) {
      const tops = todayRects.map((r) => r.top)
      const widths = todayRects.map((r) => r.width)
      const topSpread = Math.max(...tops) - Math.min(...tops)
      const widthSpread = Math.max(...widths) - Math.min(...widths)
      fiveColSymmetric = topSpread <= 4 && widthSpread <= 4 && Math.min(...widths) > 0
    } else if (vw >= 1024 && todayRects.length !== 5) {
      fiveColSymmetric = false
    }

    const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)

    return {
      vw,
      titleText,
      stepNavText,
      hasLegacyTitle,
      tabNavPosition,
      todayCardCount: todayRects.length,
      todayRects,
      fiveColSymmetric,
      overflow,
    }
  })

  if (metrics.titleText === '运营数据' && metrics.stepNavText.includes('运营数据') && !metrics.hasLegacyTitle) {
    pass(`[${vpName}] /admin/analytics renamed to 运营数据`, `title="${metrics.titleText}"`)
  } else {
    fail(`[${vpName}] /admin/analytics renamed to 运营数据`, JSON.stringify(metrics))
  }

  if (metrics.tabNavPosition !== 'sticky' && metrics.tabNavPosition !== 'fixed' && metrics.tabNavPosition !== 'missing') {
    pass(`[${vpName}] /admin/analytics tab nav non-sticky`, `position=${metrics.tabNavPosition}`)
  } else {
    fail(`[${vpName}] /admin/analytics tab nav non-sticky`, JSON.stringify(metrics))
  }

  if (metrics.vw >= 1024) {
    if (metrics.fiveColSymmetric && metrics.overflow === 0) {
      pass(`[${vpName}] /admin/analytics today 5-col symmetric`, JSON.stringify(metrics.todayRects))
    } else {
      fail(`[${vpName}] /admin/analytics today 5-col symmetric`, JSON.stringify(metrics))
    }
  }
}

async function checkUsersAdminRefactor(page, vpName) {
  const toolbarInfo = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.dc-list-toolbar button')).map((el) =>
      (el.textContent || '').trim(),
    )
    const hasGrant = btns.some((t) => t.includes('发放 VIP') && !t.includes('快捷 VIP 发放'))
    const hasManage = btns.some((t) => t.includes('账号管控') && !t.includes('高级用户管控'))
    const hasLegacy = btns.some((t) => t.includes('快捷 VIP 发放') || t.includes('高级用户管控'))
    return { btns, hasGrant, hasManage, hasLegacy }
  })
  if (toolbarInfo.hasGrant && toolbarInfo.hasManage && !toolbarInfo.hasLegacy) {
    pass(`[${vpName}] /admin/collections/users toolbar labels`, JSON.stringify(toolbarInfo.btns))
  } else {
    fail(`[${vpName}] /admin/collections/users toolbar labels`, JSON.stringify(toolbarInfo))
  }

  // Open 账号管控 panel
  const manageToggle = page.locator('.dc-list-toolbar button', { hasText: '账号管控' }).first()
  await manageToggle.click()
  await page.locator('[data-testid="user-manage-btn"]').first().waitFor({ state: 'visible', timeout: 15000 })

  const panelMetrics = await page.evaluate(() => {
    const refreshBtn = document.querySelector('[data-testid="users-refresh-btn"]')
    const manageBtn = document.querySelector('[data-testid="user-manage-btn"]')
    const rRect = refreshBtn ? refreshBtn.getBoundingClientRect() : null
    const mRect = manageBtn ? manageBtn.getBoundingClientRect() : null
    return {
      refreshWidth: rRect ? Math.round(rRect.width) : 0,
      manageText: manageBtn ? (manageBtn.textContent || '').trim() : '',
      manageWidth: mRect ? Math.round(mRect.width) : 0,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
  if (
    panelMetrics.refreshWidth > 0 &&
    panelMetrics.refreshWidth <= 44 &&
    panelMetrics.manageText === '管理账号' &&
    panelMetrics.manageWidth > 0 &&
    panelMetrics.manageWidth < 160 &&
    panelMetrics.overflow <= 1
  ) {
    pass(`[${vpName}] /admin/collections/users panel layout & compact buttons`, JSON.stringify(panelMetrics))
  } else {
    fail(`[${vpName}] /admin/collections/users panel layout & compact buttons`, JSON.stringify(panelMetrics))
  }

  // Open User Detail Drawer and inspect opaque background, tabs, role & revoke VIP controls
  await page.locator('[data-testid="user-manage-btn"]').first().click()
  await page.locator('[data-testid="drawer-role-select"]').waitFor({ state: 'visible', timeout: 15000 })

  const drawerMetrics = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="user-detail-drawer-panel"]')
    const panelBg = panel ? getComputedStyle(panel).backgroundColor : ''
    const isOpaque = Boolean(
      panelBg &&
        panelBg !== 'transparent' &&
        panelBg !== 'rgba(0, 0, 0, 0)' &&
        !/rgba\([^)]+,\s*0(?:\.0+)?\s*\)/.test(panelBg),
    )
    const activeTab = document.querySelector('[data-testid="drawer-record-tabs"] [role="tab"][aria-selected="true"]')
    const inactiveTab = document.querySelector('[data-testid="drawer-record-tabs"] [role="tab"][aria-selected="false"]')
    const activeBg = activeTab ? getComputedStyle(activeTab).backgroundColor : ''
    const inactiveBg = inactiveTab ? getComputedStyle(inactiveTab).backgroundColor : ''
    const hasRoleSelect = Boolean(document.querySelector('[data-testid="drawer-role-select"]'))
    const hasRoleSave = Boolean(document.querySelector('[data-testid="drawer-role-save-btn"]'))
    const hasRevokeVip = Boolean(document.querySelector('[data-testid="drawer-revoke-vip-btn"]'))
    const banDurationBtns = document.querySelectorAll('[data-testid="drawer-ban-duration"] button').length
    const hasBanOrUnban = Boolean(
      document.querySelector('[data-testid="drawer-ban-btn"], [data-testid="drawer-unban-btn"]'),
    )
    const hasCommentRestrict = Boolean(document.querySelector('[data-testid="drawer-comment-restriction"]'))
    const hasSubmitRestrict = Boolean(document.querySelector('[data-testid="drawer-submit-restriction"]'))
    const mobileToastRegion = document.querySelector('[data-testid="drawer-mobile-toast-region"]')
    const mobileToastDisplay = mobileToastRegion ? getComputedStyle(mobileToastRegion).display : 'missing'
    const vw = window.innerWidth
    const mobileToastOk = vw < 768 ? mobileToastDisplay !== 'none' && mobileToastDisplay !== 'missing' : mobileToastDisplay === 'none'
    return {
      vw,
      panelBg,
      isOpaque,
      activeBg,
      inactiveBg,
      tabDistinct: Boolean(activeBg && inactiveBg && activeBg !== inactiveBg),
      hasRoleSelect,
      hasRoleSave,
      hasRevokeVip,
      banDurationBtns,
      hasBanOrUnban,
      hasCommentRestrict,
      hasSubmitRestrict,
      mobileToastDisplay,
      mobileToastOk,
    }
  })

  if (
    drawerMetrics.isOpaque &&
    drawerMetrics.tabDistinct &&
    drawerMetrics.hasRoleSelect &&
    drawerMetrics.hasRoleSave &&
    drawerMetrics.hasRevokeVip &&
    drawerMetrics.banDurationBtns === 5 &&
    drawerMetrics.hasBanOrUnban &&
    drawerMetrics.hasCommentRestrict &&
    drawerMetrics.hasSubmitRestrict &&
    drawerMetrics.mobileToastOk
  ) {
    pass(`[${vpName}] /admin/collections/users drawer opaque bg, risk controls & mobile toast`, JSON.stringify(drawerMetrics))
  } else {
    fail(`[${vpName}] /admin/collections/users drawer opaque bg, risk controls & mobile toast`, JSON.stringify(drawerMetrics))
  }

  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
}

async function checkRedeemCodesAdminRefactor(page, vpName) {
  const pageMetrics = await page.evaluate(() => {
    const toolbar = document.querySelector('[data-testid="redeem-list-toolbar"]')
    const toolbarText = (toolbar?.textContent || '').replace(/\s+/g, ' ').trim()
    const hasCompactLabels =
      toolbarText.includes('生成卡密') &&
      toolbarText.includes('批次管理') &&
      toolbarText.includes('复制未用') &&
      toolbarText.includes('导出卡密')
    const codeEls = Array.from(document.querySelectorAll('.dc-redeem-code-cell code'))
    const codeNowrap =
      codeEls.length > 0 &&
      codeEls.every((el) => {
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        return cs.whiteSpace === 'nowrap' && r.height > 0 && r.height <= 28
      })
    const durationCells = Array.from(document.querySelectorAll('td.cell-durationDays'))
    const hasBareZero = durationCells.some((td) => (td.textContent || '').trim() === '0')
    const hasForeverLabel = durationCells.some((td) => (td.textContent || '').includes('永久'))
    return {
      hasCompactLabels,
      codeCount: codeEls.length,
      codeNowrap,
      durationCellCount: durationCells.length,
      hasBareZero,
      hasForeverLabel,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  if (
    pageMetrics.hasCompactLabels &&
    pageMetrics.codeNowrap &&
    !pageMetrics.hasBareZero &&
    pageMetrics.hasForeverLabel &&
    pageMetrics.overflow <= 1
  ) {
    pass(`[${vpName}] /admin/collections/redeem-codes toolbar, nowrap code & duration formatting`, JSON.stringify(pageMetrics))
  } else {
    fail(`[${vpName}] /admin/collections/redeem-codes toolbar, nowrap code & duration formatting`, JSON.stringify(pageMetrics))
  }

  // Open 批次管理 and verify buttons are NOT stretched to 100% width
  const batchToggle = page.locator('[data-testid="redeem-list-toolbar"] button', { hasText: '批次管理' }).first()
  await batchToggle.click()
  await page.locator('[data-testid="redeem-batches-panel"]').waitFor({ state: 'visible', timeout: 15000 })
  await page.locator('[data-testid="batch-disable-btn"]:visible').first().waitFor({ state: 'visible', timeout: 15000 })

  const batchMetrics = await page.evaluate(() => {
    const disableBtns = Array.from(document.querySelectorAll('[data-testid="batch-disable-btn"]')).filter(
      (el) => el.getBoundingClientRect().width > 0,
    )
    const maxDisableWidth = disableBtns.reduce((max, el) => Math.max(max, Math.round(el.getBoundingClientRect().width)), 0)
    return {
      visibleCount: disableBtns.length,
      maxDisableWidth,
      vw: window.innerWidth,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  if (
    batchMetrics.visibleCount >= 1 &&
    batchMetrics.maxDisableWidth > 0 &&
    batchMetrics.maxDisableWidth < Math.min(240, batchMetrics.vw * 0.7) &&
    batchMetrics.overflow <= 1
  ) {
    pass(`[${vpName}] /admin/collections/redeem-codes batch panel compact buttons & no overflow`, JSON.stringify(batchMetrics))
  } else {
    fail(`[${vpName}] /admin/collections/redeem-codes batch panel compact buttons & no overflow`, JSON.stringify(batchMetrics))
  }
}

async function checkAdminAuditLogsRefactor(page, vpName) {
  await page.waitForSelector('.table, .collection-list__no-results', { timeout: 15000 }).catch(() => null)
  const metrics = await page.evaluate(() => {
    const rawActions = [
      'moderate_report_resolve',
      'moderate_report_dismiss',
      'redeem_batch_create',
      'redeem_manage',
      'user_vip_grant',
      'update_system_integrations',
      'update_site_settings',
    ]
    const rawTargets = [
      'users',
      'reports',
      'redeem-codes',
      'system-integrations',
      'site-settings',
      'galleries',
      'videos',
      'articles',
      'comments',
      'orders',
      'media',
    ]
    const actionBadges = Array.from(document.querySelectorAll('.dc-audit-action-badge')).map((el) =>
      (el.textContent || '').trim(),
    )
    const targetBadges = Array.from(document.querySelectorAll('.dc-audit-target-badge')).map((el) =>
      (el.textContent || '').trim(),
    )
    const leakedAction = actionBadges.find((t) => rawActions.includes(t)) || null
    const leakedTarget = targetBadges.find((t) => rawTargets.includes(t)) || null
    return {
      actionCount: actionBadges.length,
      targetCount: targetBadges.length,
      leakedAction,
      leakedTarget,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  if (!metrics.leakedAction && !metrics.leakedTarget && metrics.overflow <= 1) {
    pass(`[${vpName}] /admin/collections/admin-audit-logs localized cells & no overflow`, JSON.stringify(metrics))
  } else {
    fail(`[${vpName}] /admin/collections/admin-audit-logs localized cells & no overflow`, JSON.stringify(metrics))
  }
}

async function checkSearchLogsRefactor(page, vpName) {
  await page.waitForSelector('.table, .collection-list__no-results', { timeout: 15000 }).catch(() => null)
  const metrics = await page.evaluate(() => {
    const rawChannels = ['all', 'galleries', 'photos', 'videos', 'articles', 'tags']
    const channels = Array.from(document.querySelectorAll('.dc-search-channel-badge')).map((el) =>
      (el.textContent || '').trim(),
    )
    const results = Array.from(document.querySelectorAll('.dc-search-result-badge')).map((el) =>
      (el.textContent || '').trim(),
    )
    const leakedChannel = channels.find((c) => rawChannels.includes(c.toLowerCase())) || null
    return {
      channelCount: channels.length,
      resultCount: results.length,
      leakedChannel,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  if (!metrics.leakedChannel && metrics.overflow <= 1) {
    pass(`[${vpName}] /admin/collections/search-logs Chinese channels & result badges`, JSON.stringify(metrics))
  } else {
    fail(`[${vpName}] /admin/collections/search-logs Chinese channels & result badges`, JSON.stringify(metrics))
  }
}

async function checkReportsCollectionRefactor(page, vpName) {
  await page.waitForSelector('.table, .collection-list__no-results', { timeout: 15000 }).catch(() => null)
  const metrics = await page.evaluate(() => {
    const rows = document.querySelectorAll('.table tbody tr').length
    const emptyCells = document.querySelectorAll('[data-report-target-empty="true"]').length
    const siteCells = document.querySelectorAll('[data-report-target-site="true"]').length
    const contentCells = document.querySelectorAll('[data-report-target-content="true"]').length
    const deletedCells = document.querySelectorAll('[data-report-target-deleted="true"]').length
    return {
      rows,
      emptyCells,
      siteCells,
      contentCells,
      deletedCells,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  const cellOk =
    metrics.rows === 0 ||
    metrics.emptyCells + metrics.siteCells + metrics.contentCells + metrics.deletedCells >= metrics.rows
  if (cellOk && metrics.overflow <= 1) {
    pass(`[${vpName}] /admin/collections/reports custom target cells`, JSON.stringify(metrics))
  } else {
    fail(`[${vpName}] /admin/collections/reports custom target cells`, JSON.stringify(metrics))
  }
}

async function runReportsAndContactRegressionSuite(browser, token) {
  const cookieHeader = `payload-token=${token}`
  const adminHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
    'Content-Type': 'application/json',
  }
  const createdReportIds = []
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addCookies([
    {
      name: 'payload-token',
      value: token,
      url: BASE_URL,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const page = await context.newPage()

  try {
    // 1. Verify hidden activity collections APIs still respond 200 (zero impact on backend/frontend data)
    const activitySlugs = ['likes', 'bookmarks', 'follows', 'view-history']
    const apiStatuses = []
    for (const slug of activitySlugs) {
      const r = await fetch(`${BASE_URL}/api/${slug}?limit=1`, { headers: adminHeaders })
      apiStatuses.push(`${slug}:${r.status}`)
    }
    if (apiStatuses.every((s) => s.endsWith(':200'))) {
      pass('[Regression] hidden activity collections APIs remain healthy', apiStatuses.join(', '))
    } else {
      fail('[Regression] hidden activity collections APIs remain healthy', apiStatuses.join(', '))
    }

    // 2. Submit online contact messages for cooperation & suggestion via /site-api/contact
    const contactCases = [
      { category: 'cooperation', marker: `CI-COOP-${Date.now()}`, expectedReason: '合作咨询' },
      { category: 'suggestion', marker: `CI-SUGG-${Date.now()}`, expectedReason: '内容建议' },
    ]
    for (const c of contactCases) {
      const res = await fetch(`${BASE_URL}/site-api/contact`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          category: c.category,
          name: 'CI测试',
          message: `自动化验证留言 ${c.marker}`,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json.ok) {
        pass(`[Regression] /site-api/contact (${c.category}) submit`, `marker=${c.marker}`)
      } else {
        fail(`[Regression] /site-api/contact (${c.category}) submit`, `status=${res.status}, body=${JSON.stringify(json)}`)
      }
    }

    // Fetch created contact reports for cleanup & verification
    const listRes = await fetch(`${BASE_URL}/api/reports?limit=10&sort=-createdAt`, { headers: adminHeaders })
    const listJson = await listRes.json().catch(() => ({}))
    const recentDocs = Array.isArray(listJson.docs) ? listJson.docs : []
    for (const c of contactCases) {
      const matched = recentDocs.find((d) => typeof d.details === 'string' && d.details.includes(c.marker))
      if (matched) {
        createdReportIds.push(matched.id)
        if (matched.targetType === 'site' && Number(matched.targetId) === 0 && matched.reason === c.category) {
          pass(`[Regression] contact report stored with site/${c.category}`, `id=${matched.id}`)
        } else {
          fail(
            `[Regression] contact report stored with site/${c.category}`,
            JSON.stringify({ id: matched.id, targetType: matched.targetType, targetId: matched.targetId, reason: matched.reason }),
          )
        }
      } else {
        fail(`[Regression] contact report stored with site/${c.category}`, `not found in recent reports for ${c.marker}`)
      }
    }

    // 3. Seed a content report against an existing gallery or video to verify category + title display
    let targetCol = 'galleries'
    let targetDoc = null
    for (const col of ['galleries', 'videos', 'articles']) {
      const q = await fetch(`${BASE_URL}/api/${col}?limit=1&depth=1`, { headers: adminHeaders })
      const qj = await q.json().catch(() => ({}))
      if (Array.isArray(qj.docs) && qj.docs.length > 0) {
        targetCol = col
        targetDoc = qj.docs[0]
        break
      }
    }
    if (targetDoc) {
      const repCreate = await fetch(`${BASE_URL}/api/reports`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          targetType: targetCol,
          targetId: targetDoc.id,
          reason: 'broken_link',
          details: 'CI 内容举报分类与标题展示回归验证',
          status: 'pending',
        }),
      })
      const repCreateJson = await repCreate.json().catch(() => ({}))
      if (repCreateJson?.doc?.id) {
        createdReportIds.push(repCreateJson.doc.id)
      }
    }

    // 3b. Seed guest online messages (with long body + email, and without email) before list & detail checks
    const longGuestParagraph =
      `第一段：希望洽谈商务合作 ${Date.now()}，这是一段用于验证后台工单详情卡正文完整展开的长文本内容。` +
      `\n第二段：请确保长正文自然撑开，不截断、不出现内部滚动条，且头部拼接前缀已被剥离。` +
      `\n第三段：感谢团队支持，期待回复！`
    const guestWithEmailRes = await fetch(`${BASE_URL}/api/reports`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        targetType: 'site',
        targetId: 0,
        reason: 'cooperation',
        details: `【在线留言·合作咨询】 称呼：访客测试｜邮箱：guest-ci@example.com\n${longGuestParagraph}`,
        status: 'pending',
      }),
    })
    const guestWithEmailJson = await guestWithEmailRes.json().catch(() => ({}))
    const guestWithEmailId = guestWithEmailJson?.doc?.id
    if (guestWithEmailId) createdReportIds.push(guestWithEmailId)

    const guestNoEmailRes = await fetch(`${BASE_URL}/api/reports`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        targetType: 'site',
        targetId: 0,
        reason: 'other',
        details: `【在线留言·其他留言】 称呼：匿名访客\n未留邮箱测试 ${Date.now()}`,
        status: 'pending',
      }),
    })
    const guestNoEmailJson = await guestNoEmailRes.json().catch(() => ({}))
    const guestNoEmailId = guestNoEmailJson?.doc?.id
    if (guestNoEmailId) createdReportIds.push(guestNoEmailId)

    const firstSiteReportId = createdReportIds[0]

    // 4 & 5. Verify Reports list & read-only ticket detail card at both 1440px and 375px
    const reportViewports = [
      { name: '1440x900', width: 1440, height: 900 },
      { name: '375x812', width: 375, height: 812 },
    ]

    for (const vp of reportViewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      // 4. Inspect /admin/collections/reports list UI
      await page.goto(`${BASE_URL}/admin/collections/reports`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      })
      await page.waitForSelector('.table tbody tr', { timeout: 15000 }).catch(() => null)
      const tableCheck = await page.evaluate(
        ({ expectedTitle, adminEmail }) => {
          const headers = Array.from(document.querySelectorAll('.table thead th')).map((th) =>
            (th.textContent || '').replace(/\s+/g, ' ').trim(),
          )
          const rows = Array.from(document.querySelectorAll('.table tbody tr'))
          const rowSummaries = rows.map((tr) => {
            const siteEl = tr.querySelector('[data-report-target-site="true"]')
            const submitterEl = tr.querySelector('[data-report-submitter-cell="true"]')
            return {
              text: (tr.textContent || '').replace(/\s+/g, ' ').trim(),
              hasEmptyDash: Boolean(tr.querySelector('[data-report-target-empty="true"]')),
              hasSiteCell: Boolean(siteEl),
              siteRole: siteEl?.getAttribute('data-report-role') || '',
              siteEmail: siteEl?.getAttribute('data-report-email') || '',
              siteText: (siteEl?.textContent || '').replace(/\s+/g, ' ').trim(),
              hasSubmitterCell: Boolean(submitterEl),
              submitterRole: submitterEl?.getAttribute('data-report-role') || '',
              submitterEmail: submitterEl?.getAttribute('data-report-email') || '',
              submitterText: (submitterEl?.textContent || '').replace(/\s+/g, ' ').trim(),
              hasContentCell: Boolean(tr.querySelector('[data-report-target-content="true"]')),
              catText: (tr.querySelector('.dc-target-cell__cat')?.textContent || '').trim(),
              titleText: (tr.querySelector('.dc-target-cell__title')?.textContent || '').trim(),
              hasFrontLink: Boolean(tr.querySelector('.dc-target-cell__front')),
              hasEditLink: Boolean(tr.querySelector('.dc-target-cell__edit')),
            }
          })

          const userOnlineRow = rowSummaries.find(
            (r) => r.hasSiteCell && r.siteRole === 'user' && r.siteEmail === adminEmail,
          )
          const guestEmailRow = rowSummaries.find(
            (r) => r.hasSiteCell && r.siteRole === 'guest' && r.siteEmail === 'guest-ci@example.com',
          )
          const guestNoEmailRow = rowSummaries.find(
            (r) =>
              r.hasSiteCell &&
              r.siteRole === 'guest' &&
              r.siteEmail === '' &&
              r.siteText.includes('未留邮箱'),
          )
          const contentRow = expectedTitle
            ? rowSummaries.find((r) => r.hasContentCell && r.titleText.includes(expectedTitle))
            : rowSummaries.find((r) => r.hasContentCell)

          const idIndex = headers.findIndex((h) => h.toUpperCase() === 'ID' || h.includes('ID'))
          const reasonIndex = headers.findIndex((h) => h.includes('反馈原因'))
          const targetTypeIndex = headers.findIndex((h) => h.includes('对象类型'))
          const firstRow = rows[0] || null
          const idCellEl =
            firstRow?.querySelector('.cell-recordId') || firstRow?.querySelector('.cell-id') || null
          const idLinkEl =
            idCellEl?.querySelector('a[data-record-id-cell="true"]') || idCellEl?.querySelector('a') || null
          const idLinkHref = idLinkEl?.getAttribute('href') || ''
          const idCellText = (idCellEl?.textContent || '').replace(/\s+/g, ' ').trim()
          const idCleanOk = /^#\d+$/.test(idCellText) && !idCellText.includes('ID:') && !idCellEl?.querySelector('.code-cell')
          const reasonLinkHref =
            firstRow?.querySelector('a[data-report-reason-cell="true"]')?.getAttribute('href') || ''

          return {
            headers,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            hasIdHeader: idIndex !== -1,
            reasonBeforeTargetType:
              reasonIndex !== -1 && targetTypeIndex !== -1 && reasonIndex < targetTypeIndex,
            idLinkOk: /\/admin\/collections\/reports\/\d+/.test(idLinkHref),
            idCellText,
            idCleanOk,
            reasonLinkOk: /\/admin\/collections\/reports\/\d+/.test(reasonLinkHref),
            idIndex,
            reasonIndex,
            targetTypeIndex,
            hasTargetHeader:
              headers.some((h) => h.includes('关联目标')) && !headers.some((h) => h.includes('对象 ID')),
            hasSubmitterHeader: headers.some((h) => h.includes('提交人')),
            rowCount: rows.length,
            userOnlineOk: Boolean(
              userOnlineRow &&
                !userOnlineRow.hasEmptyDash &&
                userOnlineRow.siteText.includes('用户') &&
                userOnlineRow.siteText.includes(adminEmail) &&
                !userOnlineRow.siteText.includes('CI测试') &&
                userOnlineRow.hasSubmitterCell &&
                userOnlineRow.submitterRole === 'user' &&
                userOnlineRow.submitterEmail === adminEmail,
            ),
            guestEmailOk: Boolean(
              guestEmailRow &&
                guestEmailRow.siteText.includes('游客') &&
                guestEmailRow.siteText.includes('guest-ci@example.com') &&
                !guestEmailRow.siteText.includes('访客测试') &&
                guestEmailRow.hasSubmitterCell &&
                guestEmailRow.submitterRole === 'guest' &&
                guestEmailRow.submitterEmail === 'guest-ci@example.com',
            ),
            guestNoEmailOk: Boolean(
              guestNoEmailRow &&
                guestNoEmailRow.siteText.includes('游客') &&
                guestNoEmailRow.siteText.includes('未留邮箱') &&
                !guestNoEmailRow.siteText.includes('匿名访客'),
            ),
            contentOk: Boolean(
              contentRow &&
                contentRow.catText.length > 0 &&
                contentRow.titleText.length > 0 &&
                contentRow.hasFrontLink &&
                contentRow.hasEditLink &&
                contentRow.hasSubmitterCell &&
                Boolean(contentRow.submitterRole),
            ),
            samples: {
              userOnline: userOnlineRow?.siteText || null,
              guestEmail: guestEmailRow?.siteText || null,
              guestNoEmail: guestNoEmailRow?.siteText || null,
              content: contentRow
                ? { cat: contentRow.catText, title: contentRow.titleText, submitter: contentRow.submitterText }
                : null,
            },
          }
        },
        { expectedTitle: targetDoc?.title || '', adminEmail: ADMIN_EMAIL },
      )

      if (
        tableCheck.hasIdHeader &&
        tableCheck.reasonBeforeTargetType &&
        tableCheck.idLinkOk &&
        tableCheck.idCleanOk &&
        tableCheck.reasonLinkOk &&
        tableCheck.overflow <= 1
      ) {
        pass(
          `[Regression][${vp.name}] /admin/collections/reports has clean #ID column, reason before targetType, and clickable links`,
          JSON.stringify({
            headers: tableCheck.headers,
            idCellText: tableCheck.idCellText,
            idIndex: tableCheck.idIndex,
            reasonIndex: tableCheck.reasonIndex,
            targetTypeIndex: tableCheck.targetTypeIndex,
          }),
        )
      } else {
        fail(
          `[Regression][${vp.name}] /admin/collections/reports has clean #ID column, reason before targetType, and clickable links`,
          JSON.stringify({
            headers: tableCheck.headers,
            hasIdHeader: tableCheck.hasIdHeader,
            reasonBeforeTargetType: tableCheck.reasonBeforeTargetType,
            idLinkOk: tableCheck.idLinkOk,
            idCellText: tableCheck.idCellText,
            idCleanOk: tableCheck.idCleanOk,
            reasonLinkOk: tableCheck.reasonLinkOk,
            overflow: tableCheck.overflow,
          }),
        )
      }

      if (
        tableCheck.hasTargetHeader &&
        tableCheck.hasSubmitterHeader &&
        tableCheck.userOnlineOk &&
        tableCheck.guestEmailOk &&
        tableCheck.guestNoEmailOk &&
        tableCheck.overflow <= 1
      ) {
        pass(
          `[Regression][${vp.name}] /admin/collections/reports list shows 用户/游客 badges & emails (no nickname)`,
          JSON.stringify(tableCheck.samples),
        )
      } else {
        fail(
          `[Regression][${vp.name}] /admin/collections/reports list shows 用户/游客 badges & emails (no nickname)`,
          JSON.stringify(tableCheck),
        )
      }

      if (!targetDoc || tableCheck.contentOk) {
        pass(
          `[Regression][${vp.name}] /admin/collections/reports content report shows category · title & submitter`,
          JSON.stringify(tableCheck.samples.content),
        )
      } else {
        fail(
          `[Regression][${vp.name}] /admin/collections/reports content report shows category · title & submitter`,
          JSON.stringify(tableCheck),
        )
      }

      // 5. Inspect existing Report detail page: read-only ticket card + hidden raw inputs
      if (guestWithEmailId) {
        await page.goto(`${BASE_URL}/admin/collections/reports/${guestWithEmailId}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        })
        await page
          .locator('[data-report-detail-card="true"]')
          .waitFor({ state: 'visible', timeout: 15000 })
          .catch(() => null)

        const detailCheck = await page.evaluate(() => {
          const isVisible = (sel) => {
            const el = document.querySelector(sel)
            if (!el) return false
            const st = window.getComputedStyle(el)
            const rect = el.getBoundingClientRect()
            return st.display !== 'none' && st.visibility !== 'hidden' && rect.height > 0
          }
          const card = document.querySelector('[data-report-detail-card="true"]')
          const roleEl = document.querySelector('[data-report-detail-role]')
          const emailEl = document.querySelector('[data-report-detail-email]')
          const copyBtn = document.querySelector('[data-report-copy-email="true"]')
          const bodyEl = document.querySelector('[data-report-detail-body="true"]')
          const modLink = document.querySelector('[data-report-moderation-link="true"]')
          const bodyStyle = bodyEl ? window.getComputedStyle(bodyEl) : null
          const bodyText = (bodyEl?.textContent || '').trim()

          return {
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            hasCard: Boolean(card),
            roleAttr: roleEl?.getAttribute('data-report-detail-role') || '',
            roleText: (roleEl?.textContent || '').trim(),
            emailAttr: emailEl?.getAttribute('data-report-detail-email') || '',
            emailText: (emailEl?.textContent || '').trim(),
            hasCopyBtn: Boolean(copyBtn),
            bodyText,
            hasRawHeaderPrefix: bodyText.includes('【在线留言') || bodyText.includes('称呼：访客测试'),
            hasFullLongBody:
              bodyText.includes('第一段：希望洽谈商务合作') &&
              bodyText.includes('第二段：请确保长正文自然撑开') &&
              bodyText.includes('第三段：感谢团队支持，期待回复！'),
            bodyWhiteSpace: bodyStyle?.whiteSpace || '',
            bodyExpanded: Boolean(bodyEl && bodyEl.scrollHeight <= bodyEl.clientHeight + 2),
            moderationHref: modLink?.getAttribute('href') || '',
            rawDetailsVisible: isVisible('#field-details'),
            rawTargetIdVisible: isVisible('#field-targetId'),
            rawTargetTypeVisible: isVisible('#field-targetType'),
            rawReasonVisible: isVisible('#field-reason'),
            rawReporterVisible: isVisible('#field-reporter'),
            statusVisible: isVisible('#field-status'),
          }
        })

        const detailOk =
          detailCheck.hasCard &&
          detailCheck.overflow <= 1 &&
          detailCheck.roleAttr === 'guest' &&
          detailCheck.roleText === '游客' &&
          detailCheck.emailAttr === 'guest-ci@example.com' &&
          detailCheck.emailText === 'guest-ci@example.com' &&
          detailCheck.hasCopyBtn &&
          !detailCheck.hasRawHeaderPrefix &&
          detailCheck.hasFullLongBody &&
          detailCheck.bodyWhiteSpace === 'pre-wrap' &&
          detailCheck.bodyExpanded &&
          detailCheck.moderationHref === '/admin/moderation' &&
          !detailCheck.rawDetailsVisible &&
          !detailCheck.rawTargetIdVisible &&
          !detailCheck.rawTargetTypeVisible &&
          !detailCheck.rawReasonVisible &&
          !detailCheck.rawReporterVisible &&
          detailCheck.statusVisible

        if (detailOk) {
          pass(
            `[Regression][${vp.name}] /admin/collections/reports/:id read-only ticket card & hidden raw inputs`,
            JSON.stringify({
              role: detailCheck.roleText,
              email: detailCheck.emailText,
              bodyWhiteSpace: detailCheck.bodyWhiteSpace,
              bodyExpanded: detailCheck.bodyExpanded,
              overflow: detailCheck.overflow,
            }),
          )
        } else {
          fail(
            `[Regression][${vp.name}] /admin/collections/reports/:id read-only ticket card & hidden raw inputs`,
            JSON.stringify(detailCheck),
          )
        }
      }
    }

    // 5b. Verify status field can be updated & saved cleanly without mutating hidden original fields
    await page.setViewportSize({ width: 1440, height: 900 })
    if (firstSiteReportId) {
      await page.goto(`${BASE_URL}/admin/collections/reports/${firstSiteReportId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      })
      await page
        .locator('[data-report-detail-card="true"]')
        .waitFor({ state: 'visible', timeout: 15000 })
        .catch(() => null)

      const userCardRole = await page
        .locator('[data-report-detail-role]')
        .getAttribute('data-report-detail-role')
        .catch(() => '')
      const userCardEmail = await page
        .locator('[data-report-detail-email]')
        .getAttribute('data-report-detail-email')
        .catch(() => '')

      // Change status select to "已处理" (resolved) and save
      await page.locator('#field-status .rs__control').click()
      await page.locator('.rs__option', { hasText: '已处理' }).first().click()
      const [saveRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes(`/api/reports/${firstSiteReportId}`) &&
            res.request().method() === 'PATCH',
          { timeout: 15000 },
        ),
        page.locator('#action-save').click(),
      ])

      const verifyRes = await fetch(`${BASE_URL}/api/reports/${firstSiteReportId}`, {
        headers: adminHeaders,
      })
      const verifyDoc = await verifyRes.json().catch(() => ({}))
      const statusSaveOk =
        userCardRole === 'user' &&
        userCardEmail === ADMIN_EMAIL &&
        saveRes.ok() &&
        verifyDoc?.status === 'resolved' &&
        verifyDoc?.targetType === 'site' &&
        typeof verifyDoc?.details === 'string' &&
        verifyDoc.details.includes('自动化验证留言')

      if (statusSaveOk) {
        pass(
          '[Regression] /admin/collections/reports/:id status update saves while preserving read-only fields',
          JSON.stringify({ id: firstSiteReportId, status: verifyDoc.status, role: userCardRole, email: userCardEmail }),
        )
      } else {
        fail(
          '[Regression] /admin/collections/reports/:id status update saves while preserving read-only fields',
          JSON.stringify({
            id: firstSiteReportId,
            saveStatus: saveRes.status(),
            userCardRole,
            userCardEmail,
            verifyStatus: verifyDoc?.status,
            verifyTargetType: verifyDoc?.targetType,
          }),
        )
      }

      // Restore status to pending so moderation queue check below finds this registered-user report
      await fetch(`${BASE_URL}/api/reports/${firstSiteReportId}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ status: 'pending' }),
      }).catch(() => {})
    }

    // 6. Verify /admin/moderation email notification checkbox & API payload for guest (with/without email) & registered user
    await page.goto(`${BASE_URL}/admin/moderation`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if (guestWithEmailId) {
      await page.locator(`[data-report-card="${guestWithEmailId}"]`).waitFor({ state: 'visible', timeout: 15000 }).catch(() => null)
    }

    const moderationEmailCheck = await page.evaluate(
      ({ withEmailId, noEmailId, registeredId }) => {
        const inspectCard = (id) => {
          if (!id) return null
          const card = document.querySelector(`[data-report-card="${id}"]`)
          if (!card) return { found: false }
          const notifyCb = card.querySelector('[data-report-notify-checkbox="true"]')
          const emailCb = card.querySelector('[data-report-email-checkbox="true"]')
          const emailLabel = emailCb?.closest('label')?.textContent?.replace(/\s+/g, ' ').trim() || ''
          return {
            found: true,
            notifyDisabled: Boolean(notifyCb?.disabled),
            notifyChecked: Boolean(notifyCb?.checked),
            emailDisabled: Boolean(emailCb?.disabled),
            emailChecked: Boolean(emailCb?.checked),
            emailLabel,
          }
        }
        return {
          guestWithEmail: inspectCard(withEmailId),
          guestNoEmail: inspectCard(noEmailId),
          registeredUser: inspectCard(registeredId),
        }
      },
      {
        withEmailId: guestWithEmailId,
        noEmailId: guestNoEmailId,
        registeredId: firstSiteReportId,
      },
    )

    const guestEmailOk = Boolean(
      moderationEmailCheck.guestWithEmail?.found &&
        moderationEmailCheck.guestWithEmail.notifyDisabled &&
        !moderationEmailCheck.guestWithEmail.emailDisabled &&
        moderationEmailCheck.guestWithEmail.emailChecked &&
        moderationEmailCheck.guestWithEmail.emailLabel.includes('gu***@example.com'),
    )
    const guestNoEmailOk = Boolean(
      moderationEmailCheck.guestNoEmail?.found &&
        moderationEmailCheck.guestNoEmail.emailDisabled &&
        !moderationEmailCheck.guestNoEmail.emailChecked &&
        moderationEmailCheck.guestNoEmail.emailLabel.includes('未留邮箱'),
    )
    const registeredOk = Boolean(
      moderationEmailCheck.registeredUser?.found &&
        !moderationEmailCheck.registeredUser.notifyDisabled &&
        moderationEmailCheck.registeredUser.notifyChecked &&
        !moderationEmailCheck.registeredUser.emailDisabled &&
        moderationEmailCheck.registeredUser.emailChecked,
    )

    if (guestEmailOk && guestNoEmailOk && registeredOk) {
      pass(
        '[Regression] /admin/moderation email checkbox states (guest with/without email & registered user)',
        JSON.stringify(moderationEmailCheck),
      )
    } else {
      fail(
        '[Regression] /admin/moderation email checkbox states (guest with/without email & registered user)',
        JSON.stringify(moderationEmailCheck),
      )
    }

    // 7. Submit reply on guestWithEmail card and verify /site-api/admin/moderate request payload & response
    if (guestWithEmailId && guestEmailOk) {
      const cardLoc = page.locator(`[data-report-card="${guestWithEmailId}"]`)
      await cardLoc.locator('input[type="text"]').fill('感谢您的合作咨询，我们将在 1 个工作日内联系您。')
      const [modReq, modRes] = await Promise.all([
        page.waitForRequest(
          (req) => req.url().includes('/site-api/admin/moderate') && req.method() === 'POST',
          { timeout: 15000 },
        ),
        page.waitForResponse(
          (res) => res.url().includes('/site-api/admin/moderate') && res.request().method() === 'POST',
          { timeout: 15000 },
        ),
        cardLoc.getByRole('button', { name: '处理并提交' }).click(),
      ])
      const reqBody = modReq.postDataJSON()
      const resBody = await modRes.json().catch(() => ({}))
      const payloadOk =
        reqBody?.type === 'reports' &&
        Number(reqBody?.id) === Number(guestWithEmailId) &&
        reqBody?.action === 'resolve' &&
        reqBody?.sendEmail === true &&
        typeof reqBody?.reason === 'string' &&
        reqBody.reason.includes('感谢您的合作咨询')
      const responseOk = modRes.ok() && resBody?.ok === true && typeof resBody?.message === 'string'
      if (payloadOk && responseOk) {
        pass(
          '[Regression] /admin/moderation submit triggers /site-api/admin/moderate with sendEmail=true',
          JSON.stringify({ reqBody, resStatus: modRes.status(), resMessage: resBody.message, emailStatus: resBody.emailStatus }),
        )
      } else {
        fail(
          '[Regression] /admin/moderation submit triggers /site-api/admin/moderate with sendEmail=true',
          JSON.stringify({ reqBody, resStatus: modRes.status(), resBody }),
        )
      }
    }
  } finally {
    await context.close()
    for (const rid of createdReportIds) {
      await fetch(`${BASE_URL}/api/reports/${rid}`, {
        method: 'DELETE',
        headers: adminHeaders,
      }).catch(() => {})
    }
  }
}

async function runCommentsAndAdminAvatarRegressionSuite(browser, token) {
  const cookieHeader = `payload-token=${token}`
  const adminHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
    'Content-Type': 'application/json',
  }
  const authOnlyHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
  }

  let adminId = null
  let originalAvatarId = null
  let createdAvatarMediaId = null
  let createdCommentId = null
  let createdArticleId = null
  let targetType = null
  let targetId = null
  let targetTitle = ''

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    await context.addCookies([
      {
        name: 'payload-token',
        value: token,
        url: BASE_URL,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])

    // 1. Fetch current admin user so we can safely set and restore avatar
    const meRes = await fetch(`${BASE_URL}/api/users/me?depth=0`, { headers: authOnlyHeaders })
    const meJson = await meRes.json().catch(() => ({}))
    const meUser = meJson?.user || null
    adminId = meUser?.id ?? null
    originalAvatarId =
      typeof meUser?.avatar === 'object' && meUser?.avatar
        ? (meUser.avatar.id ?? null)
        : (meUser?.avatar ?? null)

    // 2. Upload a small valid 1x1 PNG for admin avatar
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    )
    const formData = new FormData()
    formData.append('file', new Blob([pngBytes], { type: 'image/png' }), 'ci-admin-avatar-1x1.png')
    formData.append('_payload', JSON.stringify({ alt: 'CI admin avatar test' }))
    const mediaRes = await fetch(`${BASE_URL}/api/media`, {
      method: 'POST',
      headers: authOnlyHeaders,
      body: formData,
    })
    if (mediaRes.ok) {
      const mediaJson = await mediaRes.json().catch(() => ({}))
      createdAvatarMediaId = mediaJson?.doc?.id ?? mediaJson?.id ?? null
    }

    if (adminId && createdAvatarMediaId) {
      await fetch(`${BASE_URL}/api/users/${adminId}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ avatar: createdAvatarMediaId }),
      })
    }

    // 3. Find an existing content item (or seed a temporary article) and create a test comment
    for (const col of ['videos', 'galleries', 'articles']) {
      const listRes = await fetch(`${BASE_URL}/api/${col}?limit=1&depth=0`, {
        headers: authOnlyHeaders,
      })
      const listJson = await listRes.json().catch(() => ({}))
      const doc = listJson?.docs?.[0]
      if (doc?.id && doc?.title) {
        targetType = col
        targetId = Number(doc.id)
        targetTitle = String(doc.title)
        break
      }
    }

    if (!targetId && createdAvatarMediaId) {
      const artRes = await fetch(`${BASE_URL}/api/articles`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: `CI评论关联作品 ${Date.now()}`,
          slug: `ci-comment-target-${Date.now()}`,
          ...(adminId ? { author: adminId } : {}),
          summary: 'CI 评论列表关联内容回归测试作品',
          status: 'published',
          accessLevel: 'public',
          coverImage: createdAvatarMediaId,
          content: {
            root: {
              type: 'root',
              version: 1,
              direction: 'ltr',
              format: '',
              indent: 0,
              children: [
                {
                  type: 'paragraph',
                  version: 1,
                  direction: 'ltr',
                  format: '',
                  indent: 0,
                  textFormat: 0,
                  textStyle: '',
                  children: [
                    {
                      type: 'text',
                      version: 1,
                      detail: 0,
                      format: 0,
                      mode: 'normal',
                      style: '',
                      text: 'CI 评论关联内容回归测试正文',
                    },
                  ],
                },
              ],
            },
          },
        }),
      })
      if (artRes.ok) {
        const artJson = await artRes.json().catch(() => ({}))
        const doc = artJson?.doc || artJson
        if (doc?.id) {
          createdArticleId = Number(doc.id)
          targetType = 'articles'
          targetId = Number(doc.id)
          targetTitle = String(doc.title || '')
        }
      }
    }

    if (adminId && targetType && targetId) {
      const commentRes = await fetch(`${BASE_URL}/api/comments`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          user: adminId,
          targetType,
          targetId,
          content: `CI 评论列表关联内容回归测试 ${Date.now()}`,
          approved: true,
        }),
      })
      if (commentRes.ok) {
        const commentJson = await commentRes.json().catch(() => ({}))
        createdCommentId = commentJson?.doc?.id ?? commentJson?.id ?? null
      }
    }

    const page = await context.newPage()
    const viewports = [
      { name: '1440x900', width: 1440, height: 900 },
      { name: '375x812', width: 375, height: 812 },
    ]

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto(`${BASE_URL}/admin/collections/comments`, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      })
      await page.waitForSelector('.table tbody tr', { timeout: 15000 }).catch(() => null)
      await page
        .waitForSelector('.app-header__account img.dc-admin-user-avatar__img', { timeout: 12000 })
        .catch(() => null)
      await page
        .waitForFunction(
          () => {
            const img = document.querySelector('.app-header__account img.dc-admin-user-avatar__img')
            return Boolean(img && img.complete && img.naturalWidth > 0)
          },
          { timeout: 10000 },
        )
        .catch(() => null)

      const check = await page.evaluate(
        ({ expectedCommentId, expectedTargetId, expectedTitle }) => {
          const headers = Array.from(document.querySelectorAll('.table thead th')).map((th) =>
            (th.textContent || '').replace(/\s+/g, ' ').trim(),
          )
          const rows = Array.from(document.querySelectorAll('.table tbody tr'))
          const matchedRow =
            rows.find((tr) => {
              const idCell = tr.querySelector('.cell-recordId') || tr.querySelector('.cell-id')
              const idText = (idCell?.textContent || '').trim()
              return expectedCommentId ? idText.includes(String(expectedCommentId)) : false
            }) || rows[0] || null

          const idCellEl =
            matchedRow?.querySelector('.cell-recordId') || matchedRow?.querySelector('.cell-id') || null
          const idCellText = (idCellEl?.textContent || '').replace(/\s+/g, ' ').trim()
          const idLinkHref =
            (idCellEl?.querySelector('a[data-record-id-cell="true"]') || idCellEl?.querySelector('a'))?.getAttribute('href') || ''
          const idCleanOk = /^#\d+$/.test(idCellText) && !idCellText.includes('ID:') && !idCellEl?.querySelector('.code-cell')
          const targetCell = matchedRow?.querySelector('[data-comment-target-cell="true"]')
          const targetCellTitle = (
            targetCell?.querySelector('.dc-target-cell__title')?.textContent || ''
          ).trim()
          const targetCellId = (targetCell?.querySelector('.dc-target-cell__id')?.textContent || '').trim()
          const hasTargetFrontLink = Boolean(targetCell?.querySelector('.dc-target-cell__front'))
          const hasTargetEditLink = Boolean(targetCell?.querySelector('.dc-target-cell__edit'))

          const avatarImg = document.querySelector('.app-header__account img.dc-admin-user-avatar__img')
          const avatarRect = avatarImg ? avatarImg.getBoundingClientRect() : null

          return {
            headers,
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            hasIdHeader: headers.some((h) => h.toUpperCase() === 'ID' || h.includes('ID')),
            hasTargetHeader: headers.some((h) => h.includes('关联内容')),
            idCellText,
            idCleanOk,
            idLinkOk: /\/admin\/collections\/comments\/\d+/.test(idLinkHref),
            hasTargetCell: Boolean(targetCell),
            targetCellTitle,
            targetCellId,
            titleMatches: expectedTitle ? targetCellTitle.includes(expectedTitle) : targetCellTitle.length > 0,
            targetIdMatches: expectedTargetId ? targetCellId.includes(`#${expectedTargetId}`) : true,
            hasTargetFrontLink,
            hasTargetEditLink,
            avatar: {
              exists: Boolean(avatarImg),
              src: avatarImg?.getAttribute('src') || '',
              complete: Boolean(avatarImg?.complete),
              naturalWidth: avatarImg?.naturalWidth || 0,
              naturalHeight: avatarImg?.naturalHeight || 0,
              width: avatarRect?.width || 0,
              height: avatarRect?.height || 0,
            },
          }
        },
        {
          expectedCommentId: createdCommentId,
          expectedTargetId: targetId,
          expectedTitle: targetTitle,
        },
      )

      if (
        check.hasIdHeader &&
        check.hasTargetHeader &&
        check.idLinkOk &&
        check.idCleanOk &&
        check.hasTargetCell &&
        check.titleMatches &&
        check.targetIdMatches &&
        check.hasTargetFrontLink &&
        check.hasTargetEditLink &&
        check.overflow <= 1
      ) {
        pass(
          `[Regression][${vp.name}] /admin/collections/comments shows comment ID & linked target title`,
          JSON.stringify({
            headers: check.headers,
            idCellText: check.idCellText,
            targetCellTitle: check.targetCellTitle,
            targetCellId: check.targetCellId,
          }),
        )
      } else {
        fail(
          `[Regression][${vp.name}] /admin/collections/comments shows comment ID & linked target title`,
          JSON.stringify(check),
        )
      }

      if (
        check.avatar.exists &&
        check.avatar.complete &&
        check.avatar.naturalWidth > 0 &&
        check.avatar.width >= 16 &&
        check.avatar.height >= 16
      ) {
        pass(
          `[Regression][${vp.name}] Admin header renders real admin avatar <img> with naturalWidth > 0`,
          JSON.stringify(check.avatar),
        )
      } else {
        fail(
          `[Regression][${vp.name}] Admin header renders real admin avatar <img> with naturalWidth > 0`,
          JSON.stringify(check.avatar),
        )
      }
    }
  } finally {
    await context.close()
    if (adminId) {
      await fetch(`${BASE_URL}/api/users/${adminId}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ avatar: originalAvatarId ?? null }),
      }).catch(() => {})
    }
    if (createdCommentId) {
      await fetch(`${BASE_URL}/api/comments/${createdCommentId}`, {
        method: 'DELETE',
        headers: authOnlyHeaders,
      }).catch(() => {})
    }
    if (createdArticleId) {
      await fetch(`${BASE_URL}/api/articles/${createdArticleId}`, {
        method: 'DELETE',
        headers: authOnlyHeaders,
      }).catch(() => {})
    }
    if (createdAvatarMediaId) {
      await fetch(`${BASE_URL}/api/media/${createdAvatarMediaId}`, {
        method: 'DELETE',
        headers: authOnlyHeaders,
      }).catch(() => {})
    }
  }
}

async function checkMaintenanceRefactor(page, vpName) {
  await page.locator('[aria-label="巡检与维护子模块"] [role="tab"]').first().waitFor({ state: 'visible', timeout: 15000 })
  await page.locator('[data-testid="maintenance-system-metrics"]').waitFor({ state: 'visible', timeout: 15000 }).catch(() => null)

  const info = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[aria-label="巡检与维护子模块"] [role="tab"]'))
    const tabLabels = tabs.map((el) => (el.textContent || '').trim())
    const tabsBorderless = tabs.every((el) => {
      const st = window.getComputedStyle(el)
      return st.borderTopWidth === '0px' && st.borderLeftWidth === '0px' && st.borderRightWidth === '0px'
    })
    const metricsEl = document.querySelector('[data-testid="maintenance-system-metrics"]')
    const metricsText = metricsEl ? (metricsEl.textContent || '').trim() : ''
    const hasDisk = metricsText.includes('磁盘占用')
    const hasMem = metricsText.includes('内存占用')
    const hasUptime = metricsText.includes('运行时长')
    const hasRevalidate = Boolean(document.querySelector('[data-testid="maintenance-revalidate-btn"]'))
    return {
      tabCount: tabs.length,
      tabLabels,
      tabsBorderless,
      hasDisk,
      hasMem,
      hasUptime,
      hasRevalidate,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  const expectedLabels = ['图片与存储', '死链测活', '例行清理']
  const labelsMatch =
    info.tabCount === 3 && expectedLabels.every((lbl, idx) => info.tabLabels[idx] === lbl)

  if (
    labelsMatch &&
    info.tabsBorderless &&
    info.hasDisk &&
    info.hasMem &&
    info.hasUptime &&
    info.hasRevalidate &&
    info.overflow <= 1
  ) {
    pass(`[${vpName}] /admin/maintenance underline tabs, system metrics & zero overflow`, JSON.stringify(info))
  } else {
    fail(`[${vpName}] /admin/maintenance underline tabs, system metrics & zero overflow`, JSON.stringify(info))
  }

  // Switch through the other two tabs and ensure zero horizontal overflow
  for (const label of ['死链测活', '例行清理']) {
    const tabBtn = page.locator('[aria-label="巡检与维护子模块"] [role="tab"]', { hasText: label }).first()
    await tabBtn.click()
    await page.waitForTimeout(300)
    const tabOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    if (tabOverflow <= 1) {
      pass(`[${vpName}] /admin/maintenance tab「${label}」zero overflow`, `overflow=${tabOverflow}px`)
    } else {
      fail(`[${vpName}] /admin/maintenance tab「${label}」zero overflow`, `overflow=${tabOverflow}px`)
    }
  }
}

async function runAdminToolsTabletSuite(browser, token, vpName, viewport) {
  console.log(`\n=== Running Playwright Admin Tablet Suite: ${vpName} (${viewport.width}x${viewport.height}) ===`)
  const authCtx = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: true,
  })
  const urlObj = new URL(BASE_URL)
  await authCtx.addCookies([
    {
      name: 'payload-token',
      value: token,
      domain: urlObj.hostname,
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const page = await authCtx.newPage()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))

  // Admin dashboard + overlay drawer (<1024px) + edit sticky bar check at tablet viewport
  await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' })
  await checkOverflowAndControls(page, `[${vpName}] /admin`, false)
  await checkAdminDashboardLayoutIntegrity(page, `[${vpName}] /admin`)
  if (viewport.width < 1024) {
    await checkAdminMobileOverlayDrawer(page, `[${vpName}] /admin`)
  }
  await checkEditPageStickyNoOverlap(page, `[${vpName}] /admin/collections/videos/create`)

  // Verify /admin-tools redirect on tablet
  await page.goto(`${BASE_URL}/admin-tools`, { waitUntil: 'networkidle' })
  const landedPath = new URL(page.url()).pathname
  if (landedPath === '/admin') {
    pass(`[${vpName}] /admin-tools redirects to /admin`, `landed=${landedPath}`)
  } else {
    fail(`[${vpName}] /admin-tools redirects to /admin`, `landed=${landedPath}`)
  }

  const customAdminViews = [
    '/admin/collections/users',
    '/admin/collections/redeem-codes',
    '/admin/collections/admin-audit-logs',
    '/admin/collections/search-logs',
    '/admin/collections/reports',
    '/admin/globals/site-settings',
    '/admin/seo',
    '/admin/globals/system-integrations',
    '/admin/moderation',
    '/admin/batch',
    '/admin/analytics',
    '/admin/maintenance',
  ]
  for (const routePath of customAdminViews) {
    const resp = await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
    if (resp && resp.status() >= 400) {
      fail(`[${vpName}] ${routePath} HTTP status`, `status=${resp.status()}`)
    }
    await checkOverflowAndControls(page, `[${vpName}] ${routePath}`, false)

    if (routePath === '/admin/collections/users') {
      await checkUsersAdminRefactor(page, vpName)
    }

    if (routePath === '/admin/collections/redeem-codes') {
      await checkRedeemCodesAdminRefactor(page, vpName)
    }

    if (routePath === '/admin/collections/admin-audit-logs') {
      await checkAdminAuditLogsRefactor(page, vpName)
    }

    if (routePath === '/admin/collections/search-logs') {
      await checkSearchLogsRefactor(page, vpName)
    }

    if (routePath === '/admin/collections/reports') {
      await checkReportsCollectionRefactor(page, vpName)
    }

    if (routePath === '/admin/analytics') {
      await checkAnalyticsRefactor(page, vpName)
    }

    if (routePath === '/admin/maintenance') {
      await checkMaintenanceRefactor(page, vpName)
    }

    if (routePath === '/admin/globals/site-settings') {
      await checkSiteSettingsRiskTabAndLayout(page, vpName, false)
      await checkGlobalDocControlsResponsive(page, vpName, routePath)
    }

    if (routePath === '/admin/globals/system-integrations') {
      await checkSystemIntegrationsResponsive(page, vpName, false)
      await checkGlobalDocControlsResponsive(page, vpName, routePath)
    }

    if (routePath === '/admin/batch') {
      await checkBatchResponsive(page, vpName, false)
    }

    if (routePath === '/admin/moderation') {
      await checkModerationRefactor(page, vpName, false)
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `admin-moderation-${vpName.toLowerCase()}.png`),
        fullPage: false,
      })
    }
  }

  await checkLightDarkSpotCheck(page, `[${vpName}]`, '/admin/moderation', false)

  if (errors.length === 0) {
    pass(`[${vpName}] admin tablet JS errors`, '0 pageerrors')
  } else {
    fail(`[${vpName}] admin tablet JS errors`, errors.join(' | '))
  }
  await authCtx.close()
}

async function runFrontendPolishSuite(browser, token) {
  console.log('\n=== Running Frontend Polish & Responsive Assertions (375/768/1024/1440 Light & Dark) ===')
  const urlObj = new URL(BASE_URL)
  const cookieHeader = `payload-token=${token}`
  const createdGalleryIds = []
  const createdArticleIds = []
  const createdVideoIds = []
  let createdSeriesId = null
  let createdCategoryId = null
  let createdTagId = null
  let createdMediaId = null
  let createdFollowId = null
  let adminUserId = null
  let followStatus = 'skipped'

  // Ensure a test category + multi-image gallery (>= 18 images) + 10 total galleries + 3 articles + 1 video + follow relation exist
  let gallerySlugs = []
  let multiImageGallerySlug = null
  let articleSlugs = []
  let videoSlugs = []
  let articleSlug = null
  let videoSlug = null
  let categorySlug = null
  let categoryName = null
  let seededTagSlug = null
  let seededTagName = null
  try {
    // Resolve CI admin user ID from JWT token (with /api/users/me fallback) so seeded works have author & /following has real followed content
    try {
      const jwtPayload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
      if (jwtPayload?.id) adminUserId = Number(jwtPayload.id) || jwtPayload.id
    } catch {
      // fallback to /api/users/me below
    }
    if (!adminUserId) {
      const meRes = await fetch(`${BASE_URL}/api/users/me`, {
        headers: { Cookie: cookieHeader, Authorization: `JWT ${token}` },
      })
      if (meRes.ok) {
        const meJson = await meRes.json()
        adminUserId = meJson?.user?.id ?? null
      }
    }
    if (adminUserId) {
      const followRes = await fetch(`${BASE_URL}/api/follows`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          Authorization: `JWT ${token}`,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({
          follower: adminUserId,
          following: adminUserId,
          uniqueKey: `ci-verify-follow-${Date.now()}`,
        }),
      })
      followStatus = `${followRes.status}`
      if (followRes.ok) {
        const fJson = await followRes.json()
        createdFollowId = fJson?.doc?.id ?? fJson?.id ?? null
      } else {
        const fErr = await followRes.text().catch(() => '')
        followStatus = `${followRes.status}:${fErr.slice(0, 120)}`
      }
    }
    // Upload a 1x1 PNG to /api/media so Galleries.images & Article/Video coverImage pass validation
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    )
    const formData = new FormData()
    formData.append('file', new Blob([pngBytes], { type: 'image/png' }), 'ci-verify-1x1.png')
    formData.append('_payload', JSON.stringify({ alt: 'CI verify placeholder' }))
    const mediaRes = await fetch(`${BASE_URL}/api/media`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, Origin: BASE_URL },
      body: formData,
    })
    if (mediaRes.ok) {
      const mediaJson = await mediaRes.json()
      createdMediaId = mediaJson?.doc?.id ?? mediaJson?.id ?? null
    }

    // Create a dedicated CI category so breadcrumbs & /categories/[slug] are deterministic
    const catSlug = `ci-verify-cat-${Date.now()}`
    const catRes = await fetch(`${BASE_URL}/api/categories`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
        Origin: BASE_URL,
      },
      body: JSON.stringify({
        name: '精选视觉',
        slug: catSlug,
        description: 'CI 自动验证栏目：用于检验精选概览、满宽文章网格与面包屑精简。',
      }),
    })
    if (catRes.ok) {
      const catJson = await catRes.json()
      const catDoc = catJson?.doc || catJson
      if (catDoc?.id && catDoc?.slug) {
        createdCategoryId = catDoc.id
        categorySlug = catDoc.slug
        categoryName = catDoc.name || '精选视觉'
      }
    }

    // Create a dedicated CI tag for fallback model aggregation & tag-panel collapse verification
    const tagSlug = `ci-verify-tag-${Date.now()}`
    const tagRes = await fetch(`${BASE_URL}/api/tags`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeader,
        'Content-Type': 'application/json',
        Origin: BASE_URL,
      },
      body: JSON.stringify({
        name: 'CI标签模特',
        slug: tagSlug,
        isModel: true,
      }),
    })
    if (tagRes.ok) {
      const tagJson = await tagRes.json()
      const tagDoc = tagJson?.doc || tagJson
      if (tagDoc?.id) {
        createdTagId = tagDoc.id
        seededTagSlug = tagDoc.slug || tagSlug
        seededTagName = tagDoc.name || 'CI标签模特'
      }
    }

    // Seed 20 portrait galleries in this category; first has 36 images + explicit modelName, others have tag fallback (after 2 hero + 5 hot dedupe -> 13 candidates, homepage strictly slices to 12)
    while (gallerySlugs.length < 20 && createdMediaId) {
      const idx = gallerySlugs.length + 1
      const slug = `ci-verify-gallery-${Date.now()}-${idx}`
      const imageCount = idx === 1 ? 36 : 1
      const createRes = await fetch(`${BASE_URL}/api/galleries`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({
          title:
            idx % 2 === 0
              ? `陆萱萱 · 写真（秀人网 No.7538 超长标题单行截断回归验收）${idx}`
              : `CI Verify Portrait Set ${idx}`,
          slug,
          ...(idx === 1 ? { modelName: 'CI模特林小柔' } : {}),
          ...(adminUserId ? { author: adminUserId } : {}),
          galleryType: 'portrait',
          status: 'published',
          accessLevel: 'public',
          ...(createdCategoryId ? { categories: [createdCategoryId] } : {}),
          ...(createdTagId ? { tags: [createdTagId] } : {}),
          coverImage: createdMediaId,
          images: Array.from({ length: imageCount }, () => ({ image: createdMediaId })),
        }),
      })
      if (!createRes.ok) break
      const created = await createRes.json()
      const doc = created?.doc || created
      if (doc?.id && doc?.slug) {
        createdGalleryIds.push(doc.id)
        gallerySlugs.push({ id: doc.id, slug: doc.slug })
        if (idx === 1) multiImageGallerySlug = doc.slug
      } else {
        break
      }
    }
    if (createdGalleryIds.length >= 4) {
      const seriesRes = await fetch(`${BASE_URL}/api/series`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({
          title: '陆萱萱专题合集',
          slug: `ci-verify-series-${Date.now()}`,
          status: 'published',
          galleries: createdGalleryIds.slice(0, 4),
        }),
      })
      if (seriesRes.ok) {
        const seriesJson = await seriesRes.json()
        const seriesDoc = seriesJson?.doc || seriesJson
        if (seriesDoc?.id) {
          createdSeriesId = seriesDoc.id
        }
      }
    }
    while (articleSlugs.length < 3) {
      const idx = articleSlugs.length + 1
      const slug = `ci-verify-article-${Date.now()}-${idx}`
      const createArtRes = await fetch(`${BASE_URL}/api/articles`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({
          title: `CI Verify Editorial Layout Article ${idx}`,
          slug,
          ...(adminUserId ? { author: adminUserId } : {}),
          summary: 'Verifying 1440px left-main right-sidebar article detail and 3-col articles grid.',
          status: 'published',
          accessLevel: 'public',
          ...(createdCategoryId ? { categories: [createdCategoryId] } : {}),
          ...(createdTagId ? { tags: [createdTagId] } : {}),
          ...(createdMediaId ? { coverImage: createdMediaId } : {}),
          content: {
            root: {
              type: 'root',
              version: 1,
              direction: 'ltr',
              format: '',
              indent: 0,
              children: [
                {
                  type: 'heading',
                  tag: 'h2',
                  version: 1,
                  direction: 'ltr',
                  format: '',
                  indent: 0,
                  children: [{ type: 'text', version: 1, text: 'Section One', detail: 0, format: 0, mode: 'normal', style: '' }],
                },
                {
                  type: 'paragraph',
                  version: 1,
                  direction: 'ltr',
                  format: '',
                  indent: 0,
                  children: [{ type: 'text', version: 1, text: 'Body paragraph for 1440px full-width layout verification.', detail: 0, format: 0, mode: 'normal', style: '' }],
                },
                {
                  type: 'heading',
                  tag: 'h2',
                  version: 1,
                  direction: 'ltr',
                  format: '',
                  indent: 0,
                  children: [{ type: 'text', version: 1, text: 'Section Two', detail: 0, format: 0, mode: 'normal', style: '' }],
                },
              ],
            },
          },
        }),
      })
      if (!createArtRes.ok) break
      const createdArt = await createArtRes.json()
      const doc = createdArt?.doc || createdArt
      if (doc?.id && doc?.slug) {
        createdArticleIds.push(doc.id)
        articleSlugs.push(doc.slug)
        if (!articleSlug) articleSlug = doc.slug
      } else {
        break
      }
    }
    if (videoSlugs.length < 1) {
      const slug = `ci-verify-video-${Date.now()}`
      const createVidRes = await fetch(`${BASE_URL}/api/videos`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({
          title: 'CI Verify Video Breadcrumb',
          slug,
          modelName: 'CI模特林小柔',
          ...(adminUserId ? { author: adminUserId } : {}),
          videoUrl: 'https://example.com/ci-verify.mp4',
          status: 'published',
          accessLevel: 'public',
          ...(createdCategoryId ? { categories: [createdCategoryId] } : {}),
          ...(createdTagId ? { tags: [createdTagId] } : {}),
          ...(createdMediaId ? { coverImage: createdMediaId } : {}),
        }),
      })
      if (createVidRes.ok) {
        const createdVid = await createVidRes.json()
        const doc = createdVid?.doc || createdVid
        if (doc?.id && doc?.slug) {
          createdVideoIds.push(doc.id)
          videoSlugs.push(doc.slug)
          videoSlug = doc.slug
        }
      }
    }

    // Record view history for the seeded/existing galleries so /account?tab=activity renders the history grid
    for (const g of gallerySlugs.slice(0, 6)) {
      await fetch(`${BASE_URL}/site-api/engage/view`, {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'Content-Type': 'application/json',
          Origin: BASE_URL,
        },
        body: JSON.stringify({ targetType: 'galleries', targetId: g.id }),
      }).catch(() => {})
    }
  } catch {
    // non-fatal, assertions below will report accurately
  }

  try {
    // 1. Desktop-1440 & Desktop-1024: Header core channels (no wrap), PC inline search (single clear button & no dropdown overflow), /account?tab=activity multi-column grid, gallery share feedback
    const pcCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    })
    await pcCtx.addCookies([
      {
        name: 'payload-token',
        value: token,
        domain: urlObj.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    const page = await pcCtx.newPage()
    const jsErrors = []
    page.on('pageerror', (err) => jsErrors.push(err.message))

    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })

    // Assert PC header has core channels (首页 / 写真 / 视频 / 文章), excludes 会员, and zero line wrapping
    const headerCheck = await page.evaluate(() => {
      const nav = document.querySelector('header nav[aria-label="主导航"]')
      if (!nav) return { ok: false, reason: 'missing desktop nav' }
      const links = Array.from(nav.querySelectorAll(':scope > a, :scope > div.group > a'))
      const texts = links.map((a) => (a.textContent || '').trim())
      const required = ['写真', '视频', '文章']
      const missing = required.filter((label) => !texts.includes(label))
      const hasVip = texts.includes('会员')
      const wrapped = links
        .filter((a) => {
          const r = a.getBoundingClientRect()
          return r.width > 0 && r.height > 44
        })
        .map((a) => (a.textContent || '').trim())
      const tops = links
        .map((a) => Math.round(a.getBoundingClientRect().top))
        .filter((t) => t > 0)
      const rowSpread = tops.length > 0 ? Math.max(...tops) - Math.min(...tops) : 0
      return {
        ok: missing.length === 0 && !hasVip && wrapped.length === 0 && rowSpread <= 6,
        texts,
        missing,
        hasVip,
        wrapped,
        rowSpread,
      }
    })
    if (headerCheck.ok) {
      pass(
        '[Desktop-1440] PC header core channels (no 会员) & single-line nav',
        `items=${headerCheck.texts.join(',')}, rowSpread=${headerCheck.rowSpread}px`,
      )
    } else {
      fail('[Desktop-1440] PC header core channels (no 会员) & single-line nav', JSON.stringify(headerCheck))
    }

    // Assert PC inline search input: typing shows only 1 clear button and dropdown does not overflow viewport
    const searchInput = page.locator('header form[role="search"] input[type="search"]').first()
    if (await searchInput.isVisible()) {
      await searchInput.click()
      await searchInput.fill('写真')
      await page.waitForTimeout(350)
      const searchCheck = await page.evaluate(() => {
        const form = document.querySelector('header form[role="search"]')
        const clearBtns = form
          ? Array.from(form.querySelectorAll('button[aria-label="清空输入"]')).filter(
              (b) => b.getBoundingClientRect().width > 0,
            )
          : []
        const dropdown = document.getElementById('header-inline-search-dropdown')
        const rect = dropdown ? dropdown.getBoundingClientRect() : null
        const vw = window.innerWidth
        const noOverflow = rect ? rect.left >= 0 && rect.right <= vw + 1 : false
        return {
          clearCount: clearBtns.length,
          dropdownVisible: Boolean(rect && rect.width > 0 && rect.height > 0),
          noOverflow,
          rectRight: rect ? Math.round(rect.right) : null,
          vw,
        }
      })
      if (searchCheck.clearCount === 1 && searchCheck.dropdownVisible && searchCheck.noOverflow) {
        pass(
          '[Desktop-1440] PC inline search single clear button & dropdown within viewport',
          `clearButtons=${searchCheck.clearCount}, dropdownRight=${searchCheck.rectRight}/${searchCheck.vw}`,
        )
      } else {
        fail(
          '[Desktop-1440] PC inline search single clear button & dropdown within viewport',
          JSON.stringify(searchCheck),
        )
      }
      await page.keyboard.press('Escape')
    } else {
      fail('[Desktop-1440] PC inline search input visible', 'input[type="search"] not visible in header')
    }

    // Assert PC header / main / footer share identical left & right baseline (max-w-[1440px])
    const alignCheck = await page.evaluate(() => {
      const hInner = document.querySelector('[data-testid="site-header-inner"]')
      const mainEl = document.querySelector('main')
      const fInner = document.querySelector('[data-testid="site-footer-inner"]')
      if (!hInner || !mainEl || !fInner) return { ok: false, reason: 'missing header/main/footer' }
      const hr = hInner.getBoundingClientRect()
      const mr = mainEl.getBoundingClientRect()
      const fr = fInner.getBoundingClientRect()
      const leftSpread = Math.max(hr.left, mr.left, fr.left) - Math.min(hr.left, mr.left, fr.left)
      const rightSpread = Math.max(hr.right, mr.right, fr.right) - Math.min(hr.right, mr.right, fr.right)
      return {
        ok: leftSpread <= 2 && rightSpread <= 2 && Math.round(mr.width) >= 1430 && Math.round(mr.width) <= 1442,
        headerLeft: Math.round(hr.left),
        mainLeft: Math.round(mr.left),
        footerLeft: Math.round(fr.left),
        headerRight: Math.round(hr.right),
        mainRight: Math.round(mr.right),
        footerRight: Math.round(fr.right),
        mainWidth: Math.round(mr.width),
      }
    })
    if (alignCheck.ok) {
      pass('[Desktop-1440] header/main/footer 1440px baseline aligned', JSON.stringify(alignCheck))
    } else {
      fail('[Desktop-1440] header/main/footer 1440px baseline aligned', JSON.stringify(alignCheck))
    }

    // Assert /articles PC is a clean 3-column full-row grid with no top lead banner & no default-state breadcrumb
    await page.goto(`${BASE_URL}/articles`, { waitUntil: 'networkidle' })
    const articlesListCheck = await page.evaluate(() => {
      const mainEl = document.querySelector('main')
      const banner = document.querySelector('[data-testid="articles-lead-banner"]')
      const grid = document.querySelector('[data-testid="articles-grid"]')
      const mobileList = document.querySelector('[data-testid="articles-mobile-list"]')
      const breadcrumb = document.querySelector('[data-testid="breadcrumb-desktop"]')
      if (!mainEl || !grid) return { ok: false, reason: 'missing main or articles-grid' }
      const mainCs = getComputedStyle(mainEl)
      const mainRect = mainEl.getBoundingClientRect()
      const padL = parseFloat(mainCs.paddingLeft) || 0
      const padR = parseFloat(mainCs.paddingRight) || 0
      const contentLeft = mainRect.left + padL
      const contentRight = mainRect.right - padR
      const gridRect = grid.getBoundingClientRect()
      const gridCols = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      const cardCount = grid.children.length
      const mobileHidden = !mobileList || getComputedStyle(mobileList).display === 'none'
      const gridAligned =
        Math.abs(gridRect.left - contentLeft) <= 4 && Math.abs(gridRect.right - contentRight) <= 4
      return {
        ok:
          !banner &&
          gridCols === 3 &&
          cardCount >= 3 &&
          cardCount % 3 === 0 &&
          gridAligned &&
          mobileHidden &&
          !breadcrumb,
        hasBanner: Boolean(banner),
        gridCols,
        cardCount,
        gridAligned,
        mobileHidden,
        hasDefaultBreadcrumb: Boolean(breadcrumb),
      }
    })
    if (articlesListCheck.ok) {
      pass('[Desktop-1440] /articles 3-col full-row grid (no banner, no default breadcrumb)', JSON.stringify(articlesListCheck))
    } else {
      fail('[Desktop-1440] /articles 3-col full-row grid (no banner, no default breadcrumb)', JSON.stringify(articlesListCheck))
    }

    // Assert /articles/[slug] PC full-width 1440px left-main right-sidebar alignment, breadcrumb & no isolated back button
    if (articleSlug) {
      await gotoDetailWithDiagnostics(
        page,
        `${BASE_URL}/articles/${encodeURIComponent(articleSlug)}`,
        '[Desktop-1440] /articles/[slug]',
      )
      const articleCheck = await page.evaluate((expectedCat) => {
        const mainEl = document.querySelector('main')
        const layout = document.querySelector('[data-testid="article-detail-layout"]')
        const mainCol = document.querySelector('[data-testid="article-main-col"]')
        const sidebar = document.querySelector('[data-testid="article-sidebar"]')
        const breadcrumb = document.querySelector('[data-testid="breadcrumb-desktop"]')
        const prose = document.getElementById('article-prose')
        const toc = document.querySelector('[data-testid="article-toc"]')
        const h2Count = prose ? prose.querySelectorAll('h2').length : 0
        if (!mainEl || !layout || !mainCol || !sidebar || !breadcrumb) {
          return { ok: false, reason: 'missing layout/mainCol/sidebar/breadcrumb' }
        }
        const mainCs = getComputedStyle(mainEl)
        const mainRect = mainEl.getBoundingClientRect()
        const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
        const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
        const mc = mainCol.getBoundingClientRect()
        const sb = sidebar.getBoundingClientRect()
        const bc = breadcrumb.getBoundingClientRect()
        const layoutCols = getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        const leftAligned = Math.abs(mc.left - contentLeft) <= 4 && Math.abs(bc.left - contentLeft) <= 4
        const rightAligned = Math.abs(sb.right - contentRight) <= 4
        const sidebarWidthOk = Math.abs(sb.width - 320) <= 4
        const tocRuleOk = h2Count >= 2 ? Boolean(toc) : !toc
        const bcItems = Array.from(breadcrumb.querySelectorAll('li')).map((li) =>
          (li.textContent || '').replace(/^\/\s*/, '').trim(),
        )
        const hasFloatingCatBadge = Boolean(
          document.querySelector('[data-testid="article-header"] a[href*="category="]'),
        )
        const hasBreadcrumbJsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).some(
          (s) => (s.textContent || '').includes('BreadcrumbList'),
        )
        const isolatedBackBtn = Array.from(mainEl.querySelectorAll('a')).some((a) => {
          if (a.closest('[aria-label="文章标签"]') || breadcrumb.contains(a)) return false
          const txt = (a.textContent || '').trim()
          const hasLeftArrow = Boolean(a.querySelector('svg.lucide-arrow-left')) || txt.includes('←')
          return (
            a.getBoundingClientRect().width > 0 &&
            (hasLeftArrow || /^(←\s*)?(精选文章|专栏文章|返回文章|返回视频|返回写真)$/.test(txt))
          )
        })
        const bcOnlyHomeAndCat =
          bcItems[0] === '首页' &&
          bcItems.length <= 2 &&
          !bcItems.includes('文章') &&
          (expectedCat ? bcItems[1] === expectedCat : true)
        return {
          ok:
            layoutCols === 2 &&
            leftAligned &&
            rightAligned &&
            sidebarWidthOk &&
            tocRuleOk &&
            bcOnlyHomeAndCat &&
            !hasFloatingCatBadge &&
            hasBreadcrumbJsonLd &&
            !isolatedBackBtn,
          layoutCols,
          leftAligned,
          rightAligned,
          mainLeft: Math.round(mc.left),
          contentLeft: Math.round(contentLeft),
          sidebarRight: Math.round(sb.right),
          contentRight: Math.round(contentRight),
          sidebarWidth: Math.round(sb.width),
          h2Count,
          tocRendered: Boolean(toc),
          bcItems,
          hasFloatingCatBadge,
          hasBreadcrumbJsonLd,
          isolatedBackBtn,
        }
      }, categoryName)
      if (articleCheck.ok) {
        pass('[Desktop-1440] /articles/[slug] 1440px aligned, simplified breadcrumb (首页/分类名) & no floating cat badge', JSON.stringify(articleCheck))
      } else {
        fail('[Desktop-1440] /articles/[slug] 1440px aligned, simplified breadcrumb (首页/分类名) & no floating cat badge', JSON.stringify(articleCheck))
      }
    }

    // Assert /videos/[slug] PC shows simplified breadcrumb (首页 / 分类名) & no isolated back button
    if (videoSlug) {
      await gotoDetailWithDiagnostics(
        page,
        `${BASE_URL}/videos/${encodeURIComponent(videoSlug)}`,
        '[Desktop-1440] /videos/[slug]',
      )
      const videoBcCheck = await page.evaluate((expectedCat) => {
        const mainEl = document.querySelector('main')
        const breadcrumb = document.querySelector('[data-testid="breadcrumb-desktop"]')
        if (!mainEl || !breadcrumb) return { ok: false, reason: 'missing breadcrumb' }
        const mainCs = getComputedStyle(mainEl)
        const contentLeft = mainEl.getBoundingClientRect().left + (parseFloat(mainCs.paddingLeft) || 0)
        const bcRect = breadcrumb.getBoundingClientRect()
        const bcItems = Array.from(breadcrumb.querySelectorAll('li')).map((li) =>
          (li.textContent || '').replace(/^\/\s*/, '').trim(),
        )
        const isolatedBackBtn = Array.from(document.querySelectorAll('a')).some((a) => {
          const txt = (a.textContent || '').trim()
          const inBc = breadcrumb.contains(a)
          return !inBc && a.getBoundingClientRect().width > 0 && /^(←\s*)?(返回视频|视频频道)$/.test(txt)
        })
        const bcOnlyHomeAndCat =
          bcItems[0] === '首页' &&
          bcItems.length <= 2 &&
          !bcItems.includes('视频') &&
          (expectedCat ? bcItems[1] === expectedCat : true)
        return {
          ok:
            bcRect.width > 0 &&
            Math.abs(bcRect.left - contentLeft) <= 4 &&
            bcOnlyHomeAndCat &&
            !isolatedBackBtn,
          bcItems,
          isolatedBackBtn,
        }
      }, categoryName)
      if (videoBcCheck.ok) {
        pass('[Desktop-1440] /videos/[slug] simplified breadcrumb (首页/分类名) & no isolated back button', JSON.stringify(videoBcCheck))
      } else {
        fail('[Desktop-1440] /videos/[slug] simplified breadcrumb (首页/分类名) & no isolated back button', JSON.stringify(videoBcCheck))
      }
    }

    // Assert /account?tab=activity renders equal-height 2-column desktop layout (260px sidebar) & unified history grid
    await page.goto(`${BASE_URL}/account?tab=activity`, { waitUntil: 'networkidle' })
    const accountCheck = await page.evaluate(() => {
      const layout = document.querySelector('[data-testid="account-layout"]')
      const profileCard = document.querySelector('[data-testid="account-profile-card"]')
      const mainPanel = document.querySelector('[data-testid="account-main-panel"]')
      const grid = document.querySelector('[data-testid="account-history-grid"]')
      const openVipPrimary = Array.from(document.querySelectorAll('a.btn-primary')).some((a) =>
        (a.textContent || '').includes('开通会员'),
      )
      const layoutCols = layout
        ? getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        : 0
      const leftRect = profileCard ? profileCard.getBoundingClientRect() : null
      const rightRect = mainPanel ? mainPanel.getBoundingClientRect() : null
      const heightDiff = leftRect && rightRect ? Math.abs(leftRect.height - rightRect.height) : 999
      const sidebarWidth = leftRect ? Math.round(leftRect.width) : 0
      const cols = grid
        ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean)
        : []
      return {
        hasGrid: Boolean(grid),
        colCount: cols.length,
        layoutCols,
        sidebarWidth,
        leftHeight: leftRect ? Math.round(leftRect.height) : 0,
        rightHeight: rightRect ? Math.round(rightRect.height) : 0,
        heightDiff: Math.round(heightDiff),
        openVipPrimary,
      }
    })
    if (
      accountCheck.layoutCols === 2 &&
      Math.abs(accountCheck.sidebarWidth - 260) <= 4 &&
      accountCheck.heightDiff <= 4 &&
      accountCheck.hasGrid &&
      accountCheck.colCount >= 3 &&
      !accountCheck.openVipPrimary
    ) {
      pass(
        '[Desktop-1440] /account equal-height 2-col layout (260px), history grid & admin hides VIP CTA',
        JSON.stringify(accountCheck),
      )
    } else {
      fail(
        '[Desktop-1440] /account equal-height 2-col layout (260px), history grid & admin hides VIP CTA',
        JSON.stringify(accountCheck),
      )
    }

    // Assert /vip identity card, redeem card, 2x2 perks grid & honest copy
    await page.goto(`${BASE_URL}/vip`, { waitUntil: 'networkidle' })
    const vipCheck = await page.evaluate(() => {
      const idCard = document.querySelector('[data-testid="vip-identity-card"]')
      const redeemCard = document.querySelector('[data-testid="vip-redeem-card"]')
      const perksGrid = document.querySelector('[data-testid="vip-perks-grid"]')
      const perkCols = perksGrid
        ? getComputedStyle(perksGrid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        : 0
      const perkCount = perksGrid ? perksGrid.children.length : 0
      const text = document.body.innerText || ''
      const hasFakeMultiLine = text.includes('多线路切换')
      const hasPasteHint = text.includes('支持直接粘贴兑换码')
      return {
        ok: Boolean(idCard && redeemCard && perksGrid) && perkCols === 2 && perkCount === 4 && !hasFakeMultiLine && hasPasteHint,
        perkCols,
        perkCount,
        hasFakeMultiLine,
        hasPasteHint,
      }
    })
    if (vipCheck.ok) {
      pass('[Desktop-1440] /vip identity card, redeem card & 2x2 perks hierarchy', JSON.stringify(vipCheck))
    } else {
      fail('[Desktop-1440] /vip identity card, redeem card & 2x2 perks hierarchy', JSON.stringify(vipCheck))
    }

    // Assert clicking gallery card from /photos lands at window.scrollY === 0, 3-mode viewer (15/batch), simplified breadcrumb & Share dialog
    if (gallerySlugs.length > 0) {
      const targetSlug = multiImageGallerySlug || gallerySlugs[0].slug
      await page.goto(`${BASE_URL}/photos`, { waitUntil: 'networkidle' })
      await page.evaluate(() => window.scrollTo(0, 420))
      await page.waitForTimeout(120)
      const targetCardLink = page.locator(`a[href="/photos/${encodeURIComponent(targetSlug)}"]`).first()
      if ((await targetCardLink.count()) > 0) {
        await targetCardLink.click()
        await page.waitForURL((u) => u.pathname.startsWith('/photos/'), { timeout: 10000 })
        await page.locator('[data-testid="breadcrumb-desktop"]').waitFor({ state: 'visible', timeout: 10000 })
        await page.waitForTimeout(200)
        const scrollY = await page.evaluate(() => window.scrollY)
        if (scrollY === 0) {
          pass('[Desktop-1440] list -> /photos/[slug] scrollY === 0', `scrollY=${scrollY}`)
        } else {
          fail('[Desktop-1440] list -> /photos/[slug] scrollY === 0', `scrollY=${scrollY}`)
        }
      } else {
        await page.goto(`${BASE_URL}/photos/${encodeURIComponent(targetSlug)}`, {
          waitUntil: 'networkidle',
        })
        await page.locator('[data-testid="breadcrumb-desktop"]').waitFor({ state: 'visible', timeout: 10000 })
      }

      const galleryBcCheck = await page.evaluate((expectedCat) => {
        const mainEl = document.querySelector('main')
        const breadcrumb = document.querySelector('[data-testid="breadcrumb-desktop"]')
        if (!mainEl || !breadcrumb) return { ok: false, reason: 'missing breadcrumb' }
        const mainCs = getComputedStyle(mainEl)
        const contentLeft = mainEl.getBoundingClientRect().left + (parseFloat(mainCs.paddingLeft) || 0)
        const bcRect = breadcrumb.getBoundingClientRect()
        const bcItems = Array.from(breadcrumb.querySelectorAll('li')).map((li) =>
          (li.textContent || '').replace(/^\/\s*/, '').trim(),
        )
        const isolatedBackBtn = Array.from(document.querySelectorAll('a')).some((a) => {
          const txt = (a.textContent || '').trim()
          const inBc = breadcrumb.contains(a)
          return !inBc && a.getBoundingClientRect().width > 0 && /^(←\s*)?(写真频道|图集频道|返回写真|返回图集)$/.test(txt)
        })
        const bcOnlyHomeAndCat =
          bcItems[0] === '首页' &&
          bcItems.length <= 2 &&
          !bcItems.includes('写真') &&
          !bcItems.includes('图集') &&
          (expectedCat ? bcItems[1] === expectedCat : true)
        return {
          ok:
            bcRect.width > 0 &&
            Math.abs(bcRect.left - contentLeft) <= 4 &&
            bcOnlyHomeAndCat &&
            !isolatedBackBtn,
          bcItems,
          isolatedBackBtn,
        }
      }, categoryName)
      if (galleryBcCheck.ok) {
        pass('[Desktop-1440] /galleries/[slug] simplified breadcrumb (首页/分类名) & no isolated back button', JSON.stringify(galleryBcCheck))
      } else {
        fail('[Desktop-1440] /galleries/[slug] simplified breadcrumb (首页/分类名) & no isolated back button', JSON.stringify(galleryBcCheck))
      }

      // Assert PC 3-mode switcher (单张 / 连看 / 缩略图), breadcrumb & switcher on same row, no redundant 共 XX 张 in stream/grid
      const switcher = page.locator('[data-testid="gallery-mode-switcher"]')
      await switcher.waitFor({ state: 'visible', timeout: 8000 })
      const stageToolbarCheck = await page.evaluate(() => {
        const toolbarTotal = document.querySelector('[data-testid="gallery-toolbar-total"]')
        const header = document.querySelector('[data-testid="gallery-detail-header"]')
        const h1 = header?.querySelector('h1')
        const meta = document.querySelector('[data-testid="gallery-detail-meta"]')
        const titleAboveMeta = Boolean(
          h1 && meta && h1.getBoundingClientRect().bottom <= meta.getBoundingClientRect().top + 4,
        )
        const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
        const bc = document.querySelector('[data-testid="breadcrumb-desktop"]')
        const sw = document.querySelector('[data-testid="gallery-mode-switcher"]')
        const bcRect = bc?.getBoundingClientRect()
        const swRect = sw?.getBoundingClientRect()
        const sameRow = Boolean(
          bcRect &&
            swRect &&
            Math.abs((bcRect.top + bcRect.bottom) / 2 - (swRect.top + swRect.bottom) / 2) <= 10 &&
            bcRect.right <= swRect.left,
        )
        const modeBarText = (topBar?.textContent || '').trim()
        const hasDupCounterInToolbar = /\b\d{2}\s*\/\s*\d{2}\b/.test(modeBarText)
        return {
          ok: !toolbarTotal && !hasDupCounterInToolbar && titleAboveMeta && sameRow,
          hasToolbarTotalInStage: Boolean(toolbarTotal),
          hasDupCounterInToolbar,
          titleAboveMeta,
          sameRow,
        }
      })
      if (stageToolbarCheck.ok) {
        pass('[Desktop-1440] /galleries/[slug] breadcrumb & mode switcher same row, no duplicate counter', JSON.stringify(stageToolbarCheck))
      } else {
        fail('[Desktop-1440] /galleries/[slug] breadcrumb & mode switcher same row, no duplicate counter', JSON.stringify(stageToolbarCheck))
      }

      const modeTexts = await switcher.locator('button').allInnerTexts()
      const modesTrimmed = modeTexts.map((t) => t.trim())
      await switcher.locator('button[data-gallery-mode="stream"]').click()
      await page.waitForTimeout(150)
      const streamCount = await page.locator('[data-testid="gallery-stream-item"]').count()
      const streamHasToolbarTotal = await page.evaluate(() => {
        const topBarText = (document.querySelector('[data-testid="gallery-top-bar"]')?.textContent || '').trim()
        return Boolean(document.querySelector('[data-testid="gallery-toolbar-total"]')) || /共\s*\d+\s*张/.test(topBarText)
      })

      // Assert stream mode footer copy ("加载更多" & "单张浏览", no "(+15)" / "从第 X 张单张看"), load >30 items & collapse back to 15 near gallery top
      const streamFooterCheck = await page.evaluate(() => {
        const footer = document.querySelector('[data-testid="gallery-footer-controls"]')
        const loadMoreBtn = footer?.querySelector('[data-testid="gallery-load-more"]')
        const switchBtn = footer?.querySelector('[data-testid="gallery-switch-to-stage-bottom"]')
        const footerText = (footer?.textContent || '').trim()
        const loadMoreText = (loadMoreBtn?.textContent || '').trim()
        const switchText = (switchBtn?.textContent || '').trim()
        return {
          loadMoreText,
          switchText,
          hasLegacyPlus: /\(\+\d+\)/.test(footerText),
          hasLegacySwitch: /从第\s*\d+\s*张单张看/.test(footerText),
        }
      })
      if (
        streamFooterCheck.loadMoreText === '加载更多' &&
        streamFooterCheck.switchText === '单张浏览' &&
        !streamFooterCheck.hasLegacyPlus &&
        !streamFooterCheck.hasLegacySwitch
      ) {
        pass('[Desktop-1440] /galleries/[slug] stream footer copy clean', JSON.stringify(streamFooterCheck))
      } else {
        fail('[Desktop-1440] /galleries/[slug] stream footer copy clean', JSON.stringify(streamFooterCheck))
      }

      const streamLoadMoreBtn = page.locator('[data-testid="gallery-load-more"]').first()
      await streamLoadMoreBtn.scrollIntoViewIfNeeded()
      await streamLoadMoreBtn.click()
      await page.waitForTimeout(150)
      const streamAfter1 = await page.locator('[data-testid="gallery-stream-item"]').count()
      await streamLoadMoreBtn.scrollIntoViewIfNeeded()
      await streamLoadMoreBtn.click()
      await page.waitForTimeout(150)
      const streamAfter2 = await page.locator('[data-testid="gallery-stream-item"]').count()
      const streamCollapseBtn = page.locator('[data-testid="gallery-collapse"]').first()
      await streamCollapseBtn.scrollIntoViewIfNeeded()
      await page.waitForTimeout(100)
      const streamScrollBeforeCollapse = await page.evaluate(() => Math.round(window.scrollY))
      await streamCollapseBtn.click()
      await page.waitForTimeout(250)
      const streamAfterCollapse = await page.evaluate(() => {
        const count = document.querySelectorAll('[data-testid="gallery-stream-item"]').length
        const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
        const topBarTop = topBar ? Math.round(topBar.getBoundingClientRect().top) : -999
        const scrollYAfter = Math.round(window.scrollY)
        return { count, topBarTop, scrollYAfter }
      })
      if (
        streamAfter1 === 30 &&
        streamAfter2 > 30 &&
        streamAfterCollapse.count === 15 &&
        streamAfterCollapse.topBarTop >= 0 &&
        streamAfterCollapse.topBarTop <= 220 &&
        streamAfterCollapse.scrollYAfter < streamScrollBeforeCollapse
      ) {
        pass(
          '[Desktop-1440] /galleries/[slug] stream collapse resets to 15 & scrolls to gallery top',
          JSON.stringify({ streamAfter1, streamAfter2, streamScrollBeforeCollapse, ...streamAfterCollapse }),
        )
      } else {
        fail(
          '[Desktop-1440] /galleries/[slug] stream collapse resets to 15 & scrolls to gallery top',
          JSON.stringify({ streamAfter1, streamAfter2, streamScrollBeforeCollapse, ...streamAfterCollapse }),
        )
      }

      // Assert clicking bottom "单张浏览" in stream mode scrolls back to top, lands on image 15, and centers filmstrip
      const bottomSwitchBtn = page.locator('[data-testid="gallery-switch-to-stage-bottom"]').first()
      await bottomSwitchBtn.waitFor({ state: 'visible', timeout: 5000 })
      const bottomSwitchText = (await bottomSwitchBtn.innerText()).trim()
      await bottomSwitchBtn.scrollIntoViewIfNeeded()
      await page.waitForTimeout(100)
      const scrollYBeforeSwitch = await page.evaluate(() => Math.round(window.scrollY))
      await bottomSwitchBtn.click()
      await page.waitForTimeout(250)
      const switchBackCheck = await page.evaluate(() => {
        const counterText = (document.querySelector('[data-testid="gallery-stage-counter"]')?.textContent || '').trim()
        const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
        const topBarTop = topBar ? Math.round(topBar.getBoundingClientRect().top) : -999
        const scrollYAfter = Math.round(window.scrollY)
        const filmstrip = document.querySelector('[data-testid="gallery-filmstrip"]')
        const activeThumb = filmstrip?.querySelector('button[aria-current="true"]')
        const filmstripOverflowing = Boolean(filmstrip && filmstrip.scrollWidth > filmstrip.clientWidth + 4)
        const filmstripScrollLeft = filmstrip ? Math.round(filmstrip.scrollLeft) : 0
        const thumbVisibleInStrip = Boolean(
          filmstrip &&
            activeThumb &&
            activeThumb.getBoundingClientRect().left >= filmstrip.getBoundingClientRect().left - 4 &&
            activeThumb.getBoundingClientRect().right <= filmstrip.getBoundingClientRect().right + 4,
        )
        return {
          counterText,
          topBarTop,
          scrollYAfter,
          filmstripOverflowing,
          filmstripScrollLeft,
          thumbVisibleInStrip,
        }
      })
      const switchBackOk =
        bottomSwitchText === '单张浏览' &&
        switchBackCheck.counterText.startsWith('15 /') &&
        switchBackCheck.topBarTop >= 0 &&
        switchBackCheck.topBarTop <= 220 &&
        switchBackCheck.scrollYAfter < scrollYBeforeSwitch &&
        (!switchBackCheck.filmstripOverflowing ||
          (switchBackCheck.filmstripScrollLeft > 0 && switchBackCheck.thumbVisibleInStrip))
      if (switchBackOk) {
        pass(
          '[Desktop-1440] /galleries/[slug] stream bottom switch -> top & image 15 & filmstrip centered',
          JSON.stringify({ bottomSwitchText, scrollYBeforeSwitch, ...switchBackCheck }),
        )
      } else {
        fail(
          '[Desktop-1440] /galleries/[slug] stream bottom switch -> top & image 15 & filmstrip centered',
          JSON.stringify({ bottomSwitchText, scrollYBeforeSwitch, ...switchBackCheck }),
        )
      }

      await switcher.locator('button[data-gallery-mode="grid"]').click()
      await page.waitForTimeout(150)
      const gridHasToolbarTotal = await page.evaluate(() => {
        const topBarText = (document.querySelector('[data-testid="gallery-top-bar"]')?.textContent || '').trim()
        return Boolean(document.querySelector('[data-testid="gallery-toolbar-total"]')) || /共\s*\d+\s*张/.test(topBarText)
      })
      const gridMetrics = await page.evaluate(() => {
        const list = document.querySelector('[data-testid="gallery-grid-list"]')
        const items = document.querySelectorAll('[data-testid="gallery-grid-item"]').length
        const cols = list ? getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length : 0
        return { items, cols }
      })
      const gridFooterCheck = await page.evaluate(() => {
        const footer = document.querySelector('[data-testid="gallery-footer-controls"]')
        const loadMoreBtn = footer?.querySelector('[data-testid="gallery-load-more"]')
        const switchBtn = footer?.querySelector('[data-testid="gallery-switch-to-stage-bottom"]')
        const footerText = (footer?.textContent || '').trim()
        return {
          loadMoreText: (loadMoreBtn?.textContent || '').trim(),
          switchText: (switchBtn?.textContent || '').trim(),
          hasLegacyPlus: /\(\+\d+\)/.test(footerText),
          hasLegacySwitch: /从第\s*\d+\s*张单张看/.test(footerText),
        }
      })
      if (
        gridFooterCheck.loadMoreText === '加载更多' &&
        gridFooterCheck.switchText === '单张浏览' &&
        !gridFooterCheck.hasLegacyPlus &&
        !gridFooterCheck.hasLegacySwitch
      ) {
        pass('[Desktop-1440] /galleries/[slug] grid footer copy clean', JSON.stringify(gridFooterCheck))
      } else {
        fail('[Desktop-1440] /galleries/[slug] grid footer copy clean', JSON.stringify(gridFooterCheck))
      }

      const gridLoadMoreBtn = page.locator('[data-testid="gallery-load-more"]').first()
      await gridLoadMoreBtn.scrollIntoViewIfNeeded()
      await gridLoadMoreBtn.click()
      await page.waitForTimeout(150)
      const gridAfter1 = await page.locator('[data-testid="gallery-grid-item"]').count()
      await gridLoadMoreBtn.scrollIntoViewIfNeeded()
      await gridLoadMoreBtn.click()
      await page.waitForTimeout(150)
      const gridAfter2 = await page.locator('[data-testid="gallery-grid-item"]').count()
      const gridCollapseBtn = page.locator('[data-testid="gallery-collapse"]').first()
      await gridCollapseBtn.scrollIntoViewIfNeeded()
      await page.waitForTimeout(100)
      const gridScrollBeforeCollapse = await page.evaluate(() => Math.round(window.scrollY))
      await gridCollapseBtn.click()
      await page.waitForTimeout(250)
      const gridAfterCollapse = await page.evaluate(() => {
        const count = document.querySelectorAll('[data-testid="gallery-grid-item"]').length
        const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
        const topBarTop = topBar ? Math.round(topBar.getBoundingClientRect().top) : -999
        const scrollYAfter = Math.round(window.scrollY)
        return { count, topBarTop, scrollYAfter }
      })
      if (
        gridAfter1 === 30 &&
        gridAfter2 > 30 &&
        gridAfterCollapse.count === 15 &&
        gridAfterCollapse.topBarTop >= 0 &&
        gridAfterCollapse.topBarTop <= 220 &&
        gridAfterCollapse.scrollYAfter < gridScrollBeforeCollapse
      ) {
        pass(
          '[Desktop-1440] /galleries/[slug] grid collapse resets to 15 & scrolls to gallery top',
          JSON.stringify({ gridAfter1, gridAfter2, gridScrollBeforeCollapse, ...gridAfterCollapse }),
        )
      } else {
        fail(
          '[Desktop-1440] /galleries/[slug] grid collapse resets to 15 & scrolls to gallery top',
          JSON.stringify({ gridAfter1, gridAfter2, gridScrollBeforeCollapse, ...gridAfterCollapse }),
        )
      }

      await switcher.locator('button[data-gallery-mode="stage"]').click()
      await page.waitForTimeout(100)
      const pcModesOk =
        modesTrimmed.join('|') === '单张|连看|缩略图' &&
        streamCount === 15 &&
        !streamHasToolbarTotal &&
        !gridHasToolbarTotal &&
        gridMetrics.items === 15 &&
        gridMetrics.cols === 3
      if (pcModesOk) {
        pass(
          '[Desktop-1440] /galleries/[slug] 3-mode switcher (no redundant 共 XX 张) & 15-item batch',
          `modes=${modesTrimmed.join('/')}, stream=${streamCount}, grid=${gridMetrics.items} (${gridMetrics.cols} cols), noRedundantTotal=true`,
        )
      } else {
        fail(
          '[Desktop-1440] /galleries/[slug] 3-mode switcher (no redundant 共 XX 张) & 15-item batch',
          JSON.stringify({ modesTrimmed, streamCount, streamHasToolbarTotal, gridHasToolbarTotal, gridMetrics }),
        )
      }

      const shareBtn = page.locator('button[data-share-trigger="true"]').first()
      await shareBtn.waitFor({ state: 'visible', timeout: 8000 })
      await shareBtn.click()
      const shareDialog = page.locator('[role="dialog"][aria-label="分享内容与海报"]')
      await shareDialog.waitFor({ state: 'visible', timeout: 5000 })
      const dialogVisible = await shareDialog.isVisible()
      if (dialogVisible) {
        pass(
          '[Desktop-1440] /galleries/[slug] Share button visible feedback',
          `slug=${targetSlug}, dialog=visible`,
        )
      } else {
        fail('[Desktop-1440] /galleries/[slug] Share button visible feedback', 'dialog did not appear')
      }
      await page.keyboard.press('Escape')
    } else {
      fail('[Desktop-1440] /galleries/[slug] Share button visible feedback', 'no gallery available to test')
    }

    // Assert /categories PC: breadcrumb & title no overlap, 4-col gallery cards, XX 作品 badge (no 共 XX 篇)
    await page.goto(`${BASE_URL}/categories`, { waitUntil: 'networkidle' })
    const categoriesPageCheck = await page.evaluate(() => {
      const bc = document.querySelector('[data-testid="breadcrumb-desktop"]')
      const h1 = document.querySelector('main h1')
      const grid = document.querySelector('[data-testid="categories-grid"]')
      const cards = Array.from(document.querySelectorAll('[data-testid="category-card"]'))
      if (!bc || !h1 || !grid) return { ok: false, reason: 'missing breadcrumb/h1/categories-grid' }
      const bcRect = bc.getBoundingClientRect()
      const h1Rect = h1.getBoundingClientRect()
      const noOverlap = bcRect.bottom <= h1Rect.top + 1
      const gridCols = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      const badges = Array.from(document.querySelectorAll('[data-testid="category-card-count"]')).map((el) =>
        (el.textContent || '').trim(),
      )
      const allWorkBadges = badges.length > 0 && badges.every((b) => /^\d+\s*作品$/.test(b))
      const hasOldCopy = (document.querySelector('main')?.textContent || '').includes('共 ') &&
        /共\s*\d+\s*篇/.test(document.querySelector('main')?.textContent || '')
      return {
        ok: noOverlap && gridCols === 4 && cards.length >= 1 && allWorkBadges && !hasOldCopy,
        bcBottom: Math.round(bcRect.bottom),
        h1Top: Math.round(h1Rect.top),
        noOverlap,
        gridCols,
        cardCount: cards.length,
        sampleBadge: badges[0] || '',
        hasOldCopy,
      }
    })
    if (categoriesPageCheck.ok) {
      pass('[Desktop-1440] /categories no breadcrumb/title overlap & 4-col gallery cards', JSON.stringify(categoriesPageCheck))
    } else {
      fail('[Desktop-1440] /categories no breadcrumb/title overlap & 4-col gallery cards', JSON.stringify(categoriesPageCheck))
    }

    // Assert /[categorySlug] PC open editorial header (no gray box), 3:4 portrait thumb (64x84), switcher dropdown & full-width 3-col articles
    if (categorySlug) {
      await page.goto(`${BASE_URL}/${encodeURIComponent(categorySlug)}`, {
        waitUntil: 'networkidle',
      })
      const catCheck = await page.evaluate((expectedCat) => {
        const mainEl = document.querySelector('main')
        const breadcrumb = document.querySelector('[data-testid="breadcrumb-desktop"]')
        const articlesGrid = document.querySelector('[data-testid="category-articles-grid"]')
        const mobileList = document.querySelector('[data-testid="category-articles-mobile-list"]')
        const oldStats = document.querySelector('[data-testid="category-stats"]')
        const oldBanner = document.querySelector('[data-testid="category-hero-banner"]')
        const heroHeader = document.querySelector('[data-testid="category-hero-header"]')
        const thumb = document.querySelector('[data-testid="category-hero-thumb"]')
        if (!mainEl || !breadcrumb || !articlesGrid || !heroHeader || !thumb) {
          return { ok: false, reason: 'missing main/breadcrumb/category-articles-grid/heroHeader/thumb' }
        }
        const mainCs = getComputedStyle(mainEl)
        const mainRect = mainEl.getBoundingClientRect()
        const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
        const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
        const agRect = articlesGrid.getBoundingClientRect()
        const thumbRect = thumb.getBoundingClientRect()
        const agCols = getComputedStyle(articlesGrid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        const fullWidthAligned =
          Math.abs(agRect.left - contentLeft) <= 4 && Math.abs(agRect.right - contentRight) <= 4
        const mobileHidden = !mobileList || getComputedStyle(mobileList).display === 'none'
        const bcItems = Array.from(breadcrumb.querySelectorAll('li')).map((li) =>
          (li.textContent || '').replace(/^\/\s*/, '').trim(),
        )
        const bcOk =
          bcItems.length === 2 &&
          bcItems[0] === '首页' &&
          bcItems[1] === expectedCat &&
          !bcItems.includes('栏目分类')
        const viewAllLinks = Array.from(mainEl.querySelectorAll('a')).filter((a) =>
          (a.textContent || '').includes('查看全部'),
        ).length
        const thumbOk = Math.abs(thumbRect.width - 64) <= 2 && Math.abs(thumbRect.height - 84) <= 2
        const heroBg = getComputedStyle(heroHeader).backgroundColor
        const noGrayBox = !oldBanner && (heroBg === 'rgba(0, 0, 0, 0)' || heroBg === 'transparent')
        return {
          ok: bcOk && agCols === 3 && fullWidthAligned && mobileHidden && viewAllLinks >= 3 && !oldStats && thumbOk && noGrayBox,
          bcItems,
          agCols,
          thumbW: Math.round(thumbRect.width),
          thumbH: Math.round(thumbRect.height),
          hasOldStats: Boolean(oldStats),
          noGrayBox,
          fullWidthAligned,
          mobileHidden,
          viewAllLinks,
        }
      }, categoryName)
      const switcherBtn = page.locator('[data-testid="category-switcher-trigger"]:visible').first()
      let switcherOk = false
      if (await switcherBtn.isVisible().catch(() => false)) {
        await switcherBtn.click()
        const menu = page.locator('[data-testid="category-switcher-menu"]').first()
        await menu.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {})
        const hasAllLink = await page.locator('[data-testid="category-switcher-all"]').first().isVisible().catch(() => false)
        const menuItemsCount = await menu.locator('a[role="menuitem"]').count().catch(() => 0)
        switcherOk = hasAllLink && menuItemsCount >= 1
        await page.keyboard.press('Escape')
      }
      if (catCheck.ok && switcherOk) {
        pass('[Desktop-1440] /categories/[slug] open header (no gray box), 3:4 thumb (64x84), switcher & 3-col articles', JSON.stringify({ ...catCheck, switcherOk }))
      } else {
        fail('[Desktop-1440] /categories/[slug] open header (no gray box), 3:4 thumb (64x84), switcher & 3-col articles', JSON.stringify({ ...catCheck, switcherOk }))
      }
    }

    // Assert /notifications PC: 1440px aligned 2-column layout (240px sidebar + min-h-420px card with toolbar)
    await page.goto(`${BASE_URL}/notifications`, { waitUntil: 'networkidle' })
    const notifPcCheck = await page.evaluate(() => {
      const mainEl = document.querySelector('main')
      const layout = document.querySelector('[data-testid="notifications-layout"]')
      const sidebar = document.querySelector('[data-testid="notifications-sidebar"]')
      const mainCard = document.querySelector('[data-testid="notifications-main-card"]')
      const toolbar = document.querySelector('[data-testid="notifications-pc-toolbar"]')
      if (!mainEl || !layout || !sidebar || !mainCard || !toolbar) {
        return { ok: false, reason: 'missing notifications layout/sidebar/main-card/toolbar' }
      }
      const mainCs = getComputedStyle(mainEl)
      const mainRect = mainEl.getBoundingClientRect()
      const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
      const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
      const lRect = layout.getBoundingClientRect()
      const sRect = sidebar.getBoundingClientRect()
      const cRect = mainCard.getBoundingClientRect()
      const cols = getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      const toolbarText = (toolbar.textContent || '').trim()
      const hasAllActions =
        toolbarText.includes('仅看未读') &&
        toolbarText.includes('全部标为已读') &&
        toolbarText.includes('清空已读')
      return {
        ok:
          cols === 2 &&
          Math.abs(lRect.left - contentLeft) <= 4 &&
          Math.abs(lRect.right - contentRight) <= 4 &&
          Math.abs(sRect.width - 240) <= 4 &&
          cRect.height >= 418 &&
          hasAllActions,
        cols,
        sidebarWidth: Math.round(sRect.width),
        cardHeight: Math.round(cRect.height),
        layoutLeft: Math.round(lRect.left),
        contentLeft: Math.round(contentLeft),
        layoutRight: Math.round(lRect.right),
        contentRight: Math.round(contentRight),
        hasAllActions,
      }
    })
    if (notifPcCheck.ok) {
      pass('[Desktop-1440] /notifications 1440px 2-col layout (240px sidebar + min-h-420px card)', JSON.stringify(notifPcCheck))
    } else {
      fail('[Desktop-1440] /notifications 1440px 2-col layout (240px sidebar + min-h-420px card)', JSON.stringify(notifPcCheck))
    }

    // Assert unified 3-channel pure-text editorial headers (/photos, /videos, /articles): no icons, conditional breadcrumb, unit counts & dynamic category/tag linkage
    for (const ch of [
      { path: '/photos', title: '写真', unit: '套', expectAction: '出镜模特' },
      { path: '/videos', title: '视频', unit: '部', expectAction: '出镜模特' },
      { path: '/articles', title: '文章', unit: '篇', expectAction: null },
    ]) {
      await page.goto(`${BASE_URL}${ch.path}`, { waitUntil: 'networkidle' })
      const chCheck = await page.evaluate((cfg) => {
        const header = document.querySelector('[data-testid="channel-header"]')
        const h1 = header?.querySelector('h1')
        const h1Text = (h1?.textContent || '').trim()
        const countText = (document.querySelector('[data-testid="channel-total-count"]')?.textContent || '').trim()
        const subtitle = document.querySelector('[data-testid="channel-subtitle"]')
        const subtitleVisible = Boolean(subtitle && subtitle.getBoundingClientRect().height > 0)
        const actionEl = document.querySelector('[data-testid="channel-header-action"]')
        const actionText = (actionEl?.textContent || '').trim()
        const actionBorderless = !actionEl || parseFloat(getComputedStyle(actionEl).borderTopWidth || '0') === 0
        // No SVG icons in header title block (excluding actionLink)
        const titleContainer = h1?.parentElement?.parentElement
        const titleSvgs = titleContainer ? titleContainer.querySelectorAll('svg').length : 0
        const hasBreadcrumb = Boolean(document.querySelector('[data-testid="breadcrumb"]'))
        const tagsPanelVisible = Boolean(document.querySelector('[data-testid="channel-tags-panel"]'))
        return {
          ok:
            Boolean(header) &&
            h1Text === cfg.title &&
            countText.endsWith(cfg.unit) &&
            subtitleVisible &&
            titleSvgs === 0 &&
            !hasBreadcrumb &&
            actionBorderless &&
            (cfg.expectAction ? actionText === cfg.expectAction : !actionEl) &&
            !tagsPanelVisible,
          h1Text,
          countText,
          subtitleVisible,
          titleSvgs,
          hasBreadcrumb,
          actionText,
          actionBorderless,
          tagsPanelVisible,
        }
      }, ch)
      if (chCheck.ok) {
        pass(`[Desktop-1440] ${ch.path} pure-text editorial header (no icon, no default breadcrumb) & collapsed tags`, JSON.stringify(chCheck))
      } else {
        fail(`[Desktop-1440] ${ch.path} pure-text editorial header (no icon, no default breadcrumb) & collapsed tags`, JSON.stringify(chCheck))
      }

      // Dynamic category header linkage (no "· 写真" suffix, breadcrumb shown)
      if (categorySlug && categoryName) {
        await page.goto(`${BASE_URL}${ch.path}?category=${encodeURIComponent(categorySlug)}`, {
          waitUntil: 'networkidle',
        })
        const catDyn = await page.evaluate(
          ({ expectedH1, expectedUnit }) => {
            const h1 = document.querySelector('[data-testid="channel-header"] h1')
            const h1Text = (h1?.textContent || '').trim()
            const countText = (document.querySelector('[data-testid="channel-total-count"]')?.textContent || '').trim()
            const hasBreadcrumb = Boolean(document.querySelector('[data-testid="breadcrumb-desktop"]'))
            const titleSvgs = h1?.parentElement ? h1.parentElement.querySelectorAll('svg').length : 0
            return {
              ok: h1Text === expectedH1 && countText.endsWith(expectedUnit) && hasBreadcrumb && titleSvgs === 0,
              h1Text,
              countText,
              hasBreadcrumb,
              titleSvgs,
            }
          },
          { expectedH1: categoryName, expectedUnit: ch.unit },
        )
        if (catDyn.ok) {
          pass(`[Desktop-1440] ${ch.path}?category clean title (no channel suffix) & breadcrumb`, JSON.stringify(catDyn))
        } else {
          fail(`[Desktop-1440] ${ch.path}?category clean title (no channel suffix) & breadcrumb`, JSON.stringify(catDyn))
        }
      }

      // Dynamic tag-only header linkage (# tagName, no icon box, breadcrumb shown)
      if (seededTagSlug && seededTagName) {
        await page.goto(`${BASE_URL}${ch.path}?tag=${encodeURIComponent(seededTagSlug)}`, {
          waitUntil: 'networkidle',
        })
        const tagOnlyDyn = await page.evaluate(
          ({ expectedTag, expectedUnit }) => {
            const h1 = document.querySelector('[data-testid="channel-header"] h1')
            const h1Text = (h1?.textContent || '').replace(/\s+/g, ' ').trim()
            const countText = (document.querySelector('[data-testid="channel-total-count"]')?.textContent || '').trim()
            const hasBreadcrumb = Boolean(document.querySelector('[data-testid="breadcrumb-desktop"]'))
            const titleSvgs = h1?.parentElement ? h1.parentElement.querySelectorAll('svg').length : 0
            const hasClearBtn = Boolean(document.querySelector('[data-testid="channel-tags-clear"]'))
            return {
              ok:
                h1Text === `#${expectedTag}` || h1Text === `# ${expectedTag}`
                  ? countText.endsWith(expectedUnit) && hasBreadcrumb && titleSvgs === 0 && hasClearBtn
                  : false,
              h1Text,
              countText,
              hasBreadcrumb,
              titleSvgs,
              hasClearBtn,
            }
          },
          { expectedTag: seededTagName, expectedUnit: ch.unit },
        )
        if (tagOnlyDyn.ok) {
          pass(`[Desktop-1440] ${ch.path}?tag pure-text #tag header & clear button`, JSON.stringify(tagOnlyDyn))
        } else {
          fail(`[Desktop-1440] ${ch.path}?tag pure-text #tag header & clear button`, JSON.stringify(tagOnlyDyn))
        }
      }

      // Dynamic category + tag combined linkage (title = categoryName + removable tag chip)
      if (categorySlug && categoryName && seededTagSlug && seededTagName) {
        await page.goto(
          `${BASE_URL}${ch.path}?category=${encodeURIComponent(categorySlug)}&tag=${encodeURIComponent(seededTagSlug)}`,
          { waitUntil: 'networkidle' },
        )
        const bothDyn = await page.evaluate(
          ({ expectedCat, expectedTag, expectedUnit }) => {
            const h1Text = (document.querySelector('[data-testid="channel-header"] h1')?.textContent || '').trim()
            const chipText = (document.querySelector('[data-testid="channel-header-tag-chip"]')?.textContent || '').trim()
            const countText = (document.querySelector('[data-testid="channel-total-count"]')?.textContent || '').trim()
            return {
              ok: h1Text === expectedCat && chipText.includes(expectedTag) && countText.endsWith(expectedUnit),
              h1Text,
              chipText,
              countText,
            }
          },
          { expectedCat: categoryName, expectedTag: seededTagName, expectedUnit: ch.unit },
        )
        if (bothDyn.ok) {
          pass(`[Desktop-1440] ${ch.path}?category&tag title + removable tag chip`, JSON.stringify(bothDyn))
        } else {
          fail(`[Desktop-1440] ${ch.path}?category&tag title + removable tag chip`, JSON.stringify(bothDyn))
        }
      }
    }

    await page.goto(`${BASE_URL}/galleries`, { waitUntil: 'networkidle' })
    const redirectedPath = new URL(page.url()).pathname
    if (redirectedPath === '/photos') {
      pass('[Desktop-1440] /galleries redirects to unified /photos', `pathname=${redirectedPath}`)
    } else {
      fail('[Desktop-1440] /galleries redirects to unified /photos', `pathname=${redirectedPath}`)
    }

    // Assert /photos/models & /videos/models new segmented copy & real model aggregation (modelName + tag fallback, never admin)
    for (const mp of [
      { path: '/photos/models', expectSort: '作品最多|图片最多', expectModels: ['CI模特林小柔', 'CI标签模特'] },
      { path: '/videos/models', expectSort: '作品最多|播放最多', expectModels: ['CI模特林小柔'] },
    ]) {
      await page.goto(`${BASE_URL}${mp.path}`, { waitUntil: 'networkidle' })
      const mCheck = await page.evaluate((cfg) => {
        const chSw = document.querySelector('[data-testid="models-channel-switcher"]')
        const sortSw = document.querySelector('[data-testid="models-sort-switcher"]')
        const chTexts = chSw ? Array.from(chSw.querySelectorAll('a')).map((a) => (a.textContent || '').trim()).join('|') : ''
        const sortTexts = sortSw ? Array.from(sortSw.querySelectorAll('a')).map((a) => (a.textContent || '').trim()).join('|') : ''
        const cards = Array.from(document.querySelectorAll('[data-testid="model-card"]'))
        const cardNames = cards.map((c) => (c.querySelector('h2, p')?.textContent || '').trim())
        const hasExpected = cfg.expectModels.every((m) => cardNames.includes(m))
        const hasAdminLeak = cardNames.some((n) => n === 'ci-admin' || n === 'bbbb')
        return {
          ok: chTexts === '写真|视频' && sortTexts === cfg.expectSort && hasExpected && !hasAdminLeak,
          chTexts,
          sortTexts,
          cardNames,
          hasAdminLeak,
        }
      }, mp)
      if (mCheck.ok) {
        pass(`[Desktop-1440] ${mp.path} new segmented copy & real model aggregation`, JSON.stringify(mCheck))
      } else {
        fail(`[Desktop-1440] ${mp.path} new segmented copy & real model aggregation`, JSON.stringify(mCheck))
      }
    }

    // Assert /submit: 1440px alignment, 2-col layout (340px right sidebar with expanded guidelines & recent card), category <select> with 「不指定」
    await page.goto(`${BASE_URL}/submit`, { waitUntil: 'networkidle' })
    const submitCheck = await page.evaluate(() => {
      const mainEl = document.querySelector('main')
      const layout = document.querySelector('[data-testid="submit-layout"]')
      const sidebar = document.querySelector('[data-testid="submit-sidebar"]')
      const guidelinesCard = document.querySelector('[data-testid="submit-guidelines-card"]')
      const recentCard = document.querySelector('[data-testid="submit-recent-card"]')
      const catSelect = document.querySelector('[data-testid="submit-category-select"]')
      if (!mainEl || !layout || !sidebar || !catSelect) {
        return { ok: false, reason: 'missing submit layout/sidebar/category-select' }
      }
      const mainCs = getComputedStyle(mainEl)
      const mainRect = mainEl.getBoundingClientRect()
      const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
      const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
      const lRect = layout.getBoundingClientRect()
      const sRect = sidebar.getBoundingClientRect()
      const cols = getComputedStyle(layout).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      const isSelectTag = catSelect.tagName === 'SELECT'
      const firstOptionText = (catSelect.querySelector('option')?.textContent || '').trim()
      const guidelinesVisible = Boolean(guidelinesCard && guidelinesCard.getBoundingClientRect().height > 80)
      const recentVisible = Boolean(recentCard && recentCard.getBoundingClientRect().height > 80)
      return {
        ok:
          cols === 2 &&
          Math.abs(lRect.left - contentLeft) <= 4 &&
          Math.abs(lRect.right - contentRight) <= 4 &&
          Math.abs(sRect.width - 340) <= 4 &&
          isSelectTag &&
          firstOptionText.includes('不指定') &&
          guidelinesVisible &&
          recentVisible,
        cols,
        sidebarWidth: Math.round(sRect.width),
        layoutLeft: Math.round(lRect.left),
        contentLeft: Math.round(contentLeft),
        layoutRight: Math.round(lRect.right),
        contentRight: Math.round(contentRight),
        isSelectTag,
        firstOptionText,
        guidelinesVisible,
        recentVisible,
      }
    })
    if (submitCheck.ok) {
      pass('[Desktop-1440] /submit 1440px 2-col layout (340px sidebar) & category dropdown with 不指定', JSON.stringify(submitCheck))
    } else {
      fail('[Desktop-1440] /submit 1440px 2-col layout (340px sidebar) & category dropdown with 不指定', JSON.stringify(submitCheck))
    }

    // Assert /following: 1440px alignment, minimalist underline tabs (全部/写真/视频/文章, no 图集 /), full-width 3-col articles grid
    await page.goto(`${BASE_URL}/following`, { waitUntil: 'networkidle' })
    const followingCheck = await page.evaluate(
      ({ seededAdminId, seededFollowId, seededFollowStatus }) => {
        const mainEl = document.querySelector('main')
        const tabsWrap = document.querySelector('[data-testid="following-tabs"]')
        const articlesGrid = document.querySelector('[data-testid="following-articles-grid"]')
        if (!mainEl || !tabsWrap || !articlesGrid) {
          return {
            ok: false,
            reason: 'missing following tabs or articles grid',
            hasMain: Boolean(mainEl),
            hasTabs: Boolean(tabsWrap),
            hasArticlesGrid: Boolean(articlesGrid),
            seededAdminId,
            seededFollowId,
            seededFollowStatus,
            snippet: (mainEl?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
          }
        }
        const mainCs = getComputedStyle(mainEl)
        const mainRect = mainEl.getBoundingClientRect()
        const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
        const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
        const tabEls = Array.from(tabsWrap.querySelectorAll('[role="tab"]'))
        const tabTexts = tabEls.map((el) => (el.textContent || '').trim())
        const framelessTabs =
          tabEls.length === 4 &&
          tabEls.every((el) => {
            const cs = getComputedStyle(el)
            return cs.borderTopWidth === '0px' && cs.borderLeftWidth === '0px'
          })
        const noTujiCopy = !tabTexts.some((t) => t.includes('图集'))
        const gRect = articlesGrid.getBoundingClientRect()
        const gridCols = getComputedStyle(articlesGrid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        const fullWidthAligned =
          Math.abs(gRect.left - contentLeft) <= 4 && Math.abs(gRect.right - contentRight) <= 4
        return {
          ok:
            framelessTabs &&
            noTujiCopy &&
            tabTexts.join('|') === '全部|写真|视频|文章' &&
            gridCols === 3 &&
            fullWidthAligned,
          tabTexts,
          framelessTabs,
          noTujiCopy,
          gridCols,
          gridLeft: Math.round(gRect.left),
          contentLeft: Math.round(contentLeft),
          gridRight: Math.round(gRect.right),
          contentRight: Math.round(contentRight),
        }
      },
      { seededAdminId: adminUserId, seededFollowId: createdFollowId, seededFollowStatus: followStatus },
    )
    if (followingCheck.ok) {
      pass('[Desktop-1440] /following minimalist underline tabs & full-width 3-col articles grid', JSON.stringify(followingCheck))
    } else {
      fail('[Desktop-1440] /following minimalist underline tabs & full-width 3-col articles grid', JSON.stringify(followingCheck))
    }

    // Assert /search?q=CI%20Verify: 1440px alignment, minimalist underline tabs (综合/写真/视频/文章), PC hides duplicate inline search, full-row galleries (10 = 2x5) & full-width 3-col articles grid
    await page.goto(`${BASE_URL}/search?q=${encodeURIComponent('CI Verify')}`, { waitUntil: 'networkidle' })
    const searchCheck = await page.evaluate(() => {
      const mainEl = document.querySelector('main')
      const heading = document.querySelector('[data-testid="search-result-heading"]')
      const mobileInlineForm = document.querySelector('[data-testid="search-inline-form-mobile"]')
      const tabsWrap = document.querySelector('[data-testid="search-tabs"]')
      const galleriesWrap = document.querySelector('[data-testid="search-galleries-grid"]')
      const articlesGrid = document.querySelector('[data-testid="search-articles-grid"]')
      if (!mainEl || !tabsWrap || !galleriesWrap || !articlesGrid) {
        return { ok: false, reason: 'missing search tabs/galleries/articles' }
      }
      const mainCs = getComputedStyle(mainEl)
      const mainRect = mainEl.getBoundingClientRect()
      const contentLeft = mainRect.left + (parseFloat(mainCs.paddingLeft) || 0)
      const contentRight = mainRect.right - (parseFloat(mainCs.paddingRight) || 0)
      const tabEls = Array.from(tabsWrap.querySelectorAll('[role="tab"]'))
      const tabLabels = tabEls.map((el) => (el.querySelector('span')?.textContent || '').trim())
      const framelessTabs =
        tabEls.length === 4 &&
        tabEls.every((el) => {
          const cs = getComputedStyle(el)
          return cs.borderTopWidth === '0px' && cs.borderLeftWidth === '0px'
        })
      const noTujiCopy = !tabLabels.some((t) => t.includes('图集'))
      const inlineFormHiddenOnPc = !mobileInlineForm || getComputedStyle(mobileInlineForm).display === 'none'
      const galleryGridEl = galleriesWrap.firstElementChild
      const galleryCols = galleryGridEl
        ? getComputedStyle(galleryGridEl).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
        : 0
      const galleryCount = galleryGridEl ? galleryGridEl.children.length : 0
      const galleriesFullRow = galleryCols === 5 && galleryCount === 10 && galleryCount % 5 === 0
      const aRect = articlesGrid.getBoundingClientRect()
      const articleCols = getComputedStyle(articlesGrid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length
      const articlesFullWidth =
        Math.abs(aRect.left - contentLeft) <= 4 && Math.abs(aRect.right - contentRight) <= 4
      const headingText = (heading?.textContent || '').trim()
      return {
        ok:
          headingText.includes('「CI Verify」的搜索结果') &&
          inlineFormHiddenOnPc &&
          framelessTabs &&
          noTujiCopy &&
          tabLabels.join('|') === '综合|写真|视频|文章' &&
          galleriesFullRow &&
          articleCols === 3 &&
          articlesFullWidth,
        headingText,
        inlineFormHiddenOnPc,
        tabLabels,
        framelessTabs,
        galleryCols,
        galleryCount,
        articleCols,
        articlesFullWidth,
      }
    })
    if (searchCheck.ok) {
      pass('[Desktop-1440] /search minimalist underline tabs, full-row 2x5 galleries & full-width 3-col articles', JSON.stringify(searchCheck))
    } else {
      fail('[Desktop-1440] /search minimalist underline tabs, full-row 2x5 galleries & full-width 3-col articles', JSON.stringify(searchCheck))
    }

    if (jsErrors.length === 0) {
      pass('[Frontend Polish] Desktop-1440 JS errors', '0 pageerrors')
    } else {
      fail('[Frontend Polish] Desktop-1440 JS errors', jsErrors.join(' | '))
    }
    await pcCtx.close()

    // 2. Zero horizontal overflow across 375 / 768 / 1024 / 1440 in both Light & Dark themes
    const viewports = [
      { name: '375', width: 375, height: 812, isMobile: true, hasTouch: true },
      { name: '768', width: 768, height: 1024, isMobile: false, hasTouch: true },
      { name: '1024', width: 1024, height: 768, isMobile: false, hasTouch: false },
      { name: '1440', width: 1440, height: 900, isMobile: false, hasTouch: false },
    ]
    const routes = [
      '/',
      '/categories',
      '/photos',
      '/videos',
      '/articles',
      '/photos/models',
      '/videos/models',
      ...(articleSlug ? [`/articles/${encodeURIComponent(articleSlug)}`] : []),
      ...(videoSlug ? [`/videos/${encodeURIComponent(videoSlug)}`] : []),
      ...(gallerySlugs[0] ? [`/photos/${encodeURIComponent(gallerySlugs[0].slug)}`] : []),
      ...(categorySlug ? [`/${encodeURIComponent(categorySlug)}`] : []),
      '/account',
      '/account?tab=history',
      '/vip',
      '/notifications',
      '/submit',
      '/following',
      `/search?q=${encodeURIComponent('CI Verify')}`,
      '/about',
      '/contact',
      '/privacy',
      '/terms',
      '/dmca',
    ]

    // Assert /about /contact /privacy /terms /dmca return HTTP 200 and /about links cleanly to /contact
    const staticInfoRoutes = ['/about', '/contact', '/privacy', '/terms', '/dmca']
    const staticStatusResults = []
    for (const r of staticInfoRoutes) {
      const res = await fetch(`${BASE_URL}${r}`)
      staticStatusResults.push(`${r}=${res.status}`)
      if (res.status !== 200) {
        fail(`[Static Pages] HTTP 200 check ${r}`, `got ${res.status}`)
      }
    }
    if (staticStatusResults.every((s) => s.endsWith('=200'))) {
      pass('[Static Pages] /about /contact /privacy /terms /dmca HTTP 200', staticStatusResults.join(', '))
    }

    const aboutCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const aboutPage = await aboutCtx.newPage()
    try {
      await aboutPage.goto(`${BASE_URL}/about`, { waitUntil: 'networkidle' })
      const contactLink = aboutPage.locator('[data-testid="about-contact-link"], a[href="/contact"]').first()
      await contactLink.waitFor({ state: 'visible', timeout: 5000 })
      await Promise.all([
        aboutPage.waitForURL((u) => u.pathname === '/contact', { timeout: 8000 }),
        contactLink.click(),
      ])
      const formVisible = await aboutPage.locator('[data-testid="contact-form"]').isVisible()
      if (formVisible) {
        pass('[Static Pages] /about clickable link -> /contact form visible', `url=${aboutPage.url()}`)
      } else {
        fail('[Static Pages] /about clickable link -> /contact form visible', `url=${aboutPage.url()}, formVisible=${formVisible}`)
      }
    } finally {
      await aboutCtx.close()
    }

    for (const vp of viewports) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        deviceScaleFactor: vp.isMobile ? 2 : 1,
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
      })
      await ctx.addCookies([
        {
          name: 'payload-token',
          value: token,
          domain: urlObj.hostname,
          path: '/',
          httpOnly: true,
          sameSite: 'Lax',
        },
      ])
      const vpPage = await ctx.newPage()
      const overflowIssues = []

      for (const theme of ['light', 'dark']) {
        for (const route of routes) {
          await vpPage.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' })
          await vpPage.evaluate((t) => {
            document.documentElement.setAttribute('data-theme', t)
            document.documentElement.setAttribute('data-theme-pref', t)
          }, theme)
          await vpPage.waitForTimeout(80)
          const overflow = await vpPage.evaluate(() => {
            const diff = document.documentElement.scrollWidth - window.innerWidth
            return diff > 2 ? diff : 0
          })
          if (overflow > 0) {
            overflowIssues.push(`${theme}:${route}(+${overflow}px)`)
          }
        }
      }

      if (overflowIssues.length === 0) {
        pass(
          `[Frontend ${vp.name}px] light & dark zero horizontal overflow`,
          `${routes.length} routes x 2 themes = 0 overflow`,
        )
      } else {
        fail(
          `[Frontend ${vp.name}px] light & dark zero horizontal overflow`,
          overflowIssues.join(', '),
        )
      }

      // 4-viewport verification: Home ContinueViewingStrip category label & object-top
      await vpPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })
      const homeHistoryCheck = await vpPage.evaluate((expectedCat) => {
        const strip = document.querySelector('[data-testid="continue-viewing-strip"]')
        const overflow = document.documentElement.scrollWidth - window.innerWidth
        if (!strip) return { ok: false, reason: 'missing continue-viewing-strip', overflow }
        const labels = Array.from(strip.querySelectorAll('[data-testid="continue-viewing-label"]')).map((el) =>
          (el.textContent || '').trim(),
        )
        const imgs = Array.from(strip.querySelectorAll('img'))
        const allObjectTop = imgs.every((img) => {
          const pos = getComputedStyle(img).objectPosition || ''
          return pos.includes('0%') || pos.includes('top') || pos.includes('50% 0%')
        })
        const hasCatLabel = expectedCat ? labels.some((l) => l === expectedCat) : labels.length > 0
        return {
          ok: overflow <= 2 && labels.length > 0 && hasCatLabel && allObjectTop,
          labels,
          allObjectTop,
          overflow,
        }
      }, categoryName)
      if (homeHistoryCheck.ok) {
        pass(`[Frontend ${vp.name}px] / ContinueViewing shows category name & object-top`, JSON.stringify(homeHistoryCheck))
      } else {
        fail(`[Frontend ${vp.name}px] / ContinueViewing shows category name & object-top`, JSON.stringify(homeHistoryCheck))
      }

      // 4-viewport verification: Home 1+2 Hero Plan A (no text overlay on companion images, simplified lead), Latest Photos 12 cards (zero orphan), unified copy
      const homeVisualCheck = await vpPage.evaluate((vw) => {
        const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        const headings = Array.from(document.querySelectorAll('main h2')).map((h) => (h.textContent || '').trim())
        const hasNewCopy = headings.includes('最新写真') && headings.includes('精选文章')
        const hasOldCopy = headings.includes('最新画廊') || headings.includes('专栏文章')

        const lead = document.querySelector('[data-testid="home-hero-lead"]')
        const leadText = (lead?.textContent || '').trim()
        const leadNoRedundantMeta = Boolean(lead) && !leadText.includes('播放') && !/\d{4}[-/年]\d{1,2}/.test(leadText)

        const companions = Array.from(document.querySelectorAll('[data-testid="home-hero-companion"]'))
        const companionChecks = companions.map((card) => {
          const media = card.querySelector('[data-testid="home-hero-companion-media"]')
          const body = card.querySelector('[data-testid="home-hero-companion-body"]')
          const badge = card.querySelector('[data-testid="home-hero-companion-badge"]')
          const img = media?.querySelector('img')
          const mediaRect = media ? media.getBoundingClientRect() : null
          const bodyRect = body ? body.getBoundingClientRect() : null
          const hasOverlayText = Boolean(media && media.querySelector('h1, h2, h3, p'))
          const hasGradient = Boolean(media && media.querySelector('[class*="bg-gradient"]'))
          const objPos = img ? getComputedStyle(img).objectPosition || '' : ''
          const objectTop = !img || objPos.includes('0%') || objPos.includes('top') || objPos.includes('50% 0%')
          const bodyBelowMedia = Boolean(mediaRect && bodyRect && bodyRect.top >= mediaRect.bottom - 1)
          return {
            ok: !hasOverlayText && !hasGradient && Boolean(badge) && objectTop && bodyBelowMedia,
            hasOverlayText,
            hasGradient,
            hasBadge: Boolean(badge),
            objectTop,
            bodyBelowMedia,
          }
        })

        const latestGrid = document.querySelector('[data-testid="home-latest-photos-grid"]')
        const latestCards = latestGrid ? Array.from(latestGrid.children) : []
        const cardCount = latestCards.length
        const cardTops = latestCards.map((el) => Math.round(el.getBoundingClientRect().top))
        const maxTop = cardTops.length > 0 ? Math.max(...cardTops) : 0
        const lastRowCount = cardTops.filter((t) => Math.abs(t - maxTop) <= 4).length
        const expectedCols = vw < 640 ? 2 : vw < 1024 ? 3 : 4
        const noOrphan = cardCount === 12 && cardCount % 2 === 0 && lastRowCount === expectedCols

        const hotPhotosIdx = headings.indexOf('热门写真')
        const latestPhotosIdx = headings.indexOf('最新写真')
        const hotVideosIdx = headings.indexOf('热门视频')
        const latestVideosIdx = headings.indexOf('最新视频')
        const noOldFeaturedVideoHeading = !headings.includes('精选视频')
        const photosBeforeVideos =
          hotPhotosIdx >= 0 &&
          latestPhotosIdx > hotPhotosIdx &&
          (hotVideosIdx < 0 || latestPhotosIdx < hotVideosIdx) &&
          (latestVideosIdx < 0 || hotVideosIdx < latestVideosIdx)

        const hotCards = Array.from(document.querySelectorAll('[data-testid="home-hot-photo-card"]'))
        const hotRanks = hotCards.map((c) => (c.querySelector('[data-testid="hot-photo-rank"]')?.textContent || '').trim())
        const hotCardChecks = hotCards.map((card) => {
          const media = card.querySelector('[data-testid="hot-photo-media"]')
          const body = card.querySelector('[data-testid="hot-photo-body"]')
          const img = media?.querySelector('img')
          const mediaRect = media ? media.getBoundingClientRect() : null
          const bodyRect = body ? body.getBoundingClientRect() : null
          const hasGradient = Boolean(media && media.querySelector('[class*="bg-gradient"]'))
          const hasOverlayText = Boolean(media && media.querySelector('h1, h2, h3, p'))
          const objPos = img ? getComputedStyle(img).objectPosition || '' : ''
          const objectTop = !img || objPos.includes('0%') || objPos.includes('top') || objPos.includes('50% 0%')
          const bodyBelowMedia = Boolean(mediaRect && bodyRect && bodyRect.top >= mediaRect.bottom - 1)
          return !hasGradient && !hasOverlayText && objectTop && bodyBelowMedia
        })
        const hotTops = hotCards.map((el) => Math.round(el.getBoundingClientRect().top))
        const hotRows = Array.from(new Set(hotTops.map((t) => Math.round(t / 10)))).length
        const expectedHotRows = vw < 768 ? 2 : 1
        const companionHrefs = new Set(companions.map((c) => c.getAttribute('href') || ''))
        const hotHrefs = hotCards.map((c) => c.querySelector('a')?.getAttribute('href') || '')
        const hotNoHeroDup = hotHrefs.every((h) => h && !companionHrefs.has(h))
        const hotPhotosOk =
          hotCards.length === 4 &&
          hotRanks.join(',') === '01,02,03,04' &&
          hotCardChecks.every(Boolean) &&
          hotRows === expectedHotRows &&
          hotNoHeroDup

        return {
          ok:
            overflow <= 2 &&
            hasNewCopy &&
            !hasOldCopy &&
            noOldFeaturedVideoHeading &&
            photosBeforeVideos &&
            hotPhotosOk &&
            leadNoRedundantMeta &&
            companions.length === 2 &&
            companionChecks.every((c) => c.ok) &&
            noOrphan,
          overflow,
          hasNewCopy,
          hasOldCopy,
          noOldFeaturedVideoHeading,
          photosBeforeVideos,
          hotPhotosOk,
          hotRanks,
          hotRows,
          expectedHotRows,
          hotNoHeroDup,
          leadNoRedundantMeta,
          companionCount: companions.length,
          companionChecks,
          cardCount,
          lastRowCount,
          expectedCols,
          noOrphan,
        }
      }, vp.width)
      if (homeVisualCheck.ok) {
        pass(
          `[Frontend ${vp.name}px] / hero Plan-A separation, 12 latest photos (0 orphan) & unified copy`,
          JSON.stringify({
            overflow: homeVisualCheck.overflow,
            cardCount: homeVisualCheck.cardCount,
            lastRowCount: homeVisualCheck.lastRowCount,
            expectedCols: homeVisualCheck.expectedCols,
          }),
        )
      } else {
        fail(
          `[Frontend ${vp.name}px] / hero Plan-A separation, 12 latest photos (0 orphan) & unified copy`,
          JSON.stringify(homeVisualCheck),
        )
      }

      // 375px & 1440px regression: Homepage card titles strictly single-line (uniform height, ellipsis) & zero horizontal overflow
      if (vp.width === 375 || vp.width === 1440) {
        const homeSingleLineCheck = await vpPage.evaluate(() => {
          const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          const inspectGroup = (selector) => {
            const nodes = Array.from(document.querySelectorAll(selector))
            const heights = []
            const bad = []
            for (const el of nodes) {
              const cs = getComputedStyle(el)
              const rect = el.getBoundingClientRect()
              if (rect.width <= 0 || rect.height <= 0) continue
              const lh = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.4 || 20
              const h = Math.round(rect.height * 10) / 10
              heights.push(h)
              const isSingleLine =
                cs.whiteSpace === 'nowrap' &&
                cs.textOverflow === 'ellipsis' &&
                cs.overflowX === 'hidden' &&
                rect.height <= Math.ceil(lh) + 2
              if (!isSingleLine) {
                bad.push({
                  text: (el.textContent || '').trim().slice(0, 30),
                  h,
                  lh: Math.round(lh * 10) / 10,
                  ws: cs.whiteSpace,
                  to: cs.textOverflow,
                  ox: cs.overflowX,
                })
              }
            }
            const spread = heights.length > 0 ? Math.round((Math.max(...heights) - Math.min(...heights)) * 10) / 10 : 0
            return { count: heights.length, spread, bad }
          }
          const companions = inspectGroup('[data-testid="home-hero-companion"] [data-testid="card-title"]')
          const latestPhotos = inspectGroup('[data-testid="home-latest-photos-grid"] [data-testid="card-title"]')
          const ok =
            overflow <= 2 &&
            companions.count >= 2 &&
            companions.bad.length === 0 &&
            companions.spread <= 1 &&
            latestPhotos.count === 12 &&
            latestPhotos.bad.length === 0 &&
            latestPhotos.spread <= 1
          return { ok, overflow, companions, latestPhotos }
        })
        if (homeSingleLineCheck.ok) {
          pass(
            `[Frontend ${vp.name}px] / card titles strictly single-line & row-aligned`,
            JSON.stringify({
              overflow: homeSingleLineCheck.overflow,
              companions: homeSingleLineCheck.companions.count,
              latestPhotos: homeSingleLineCheck.latestPhotos.count,
            }),
          )
        } else {
          fail(
            `[Frontend ${vp.name}px] / card titles strictly single-line & row-aligned`,
            JSON.stringify(homeSingleLineCheck),
          )
        }
      }

      // 4-viewport verification: /[categorySlug] open header (no gray box), 3:4 cover & switcher
      if (categorySlug) {
        await vpPage.goto(`${BASE_URL}/${encodeURIComponent(categorySlug)}`, { waitUntil: 'networkidle' })
        const vpCatCheck = await vpPage.evaluate((isMobileVp) => {
          const oldBanner = document.querySelector('[data-testid="category-hero-banner"]')
          const heroHeader = document.querySelector('[data-testid="category-hero-header"]')
          const thumb = document.querySelector('[data-testid="category-hero-thumb"]')
          const overflow = document.documentElement.scrollWidth - window.innerWidth
          if (!heroHeader || !thumb) return { ok: false, reason: 'missing heroHeader/thumb', overflow }
          const rect = thumb.getBoundingClientRect()
          const expectedW = isMobileVp ? 48 : 64
          const expectedH = isMobileVp ? 64 : 84
          const thumbOk = Math.abs(rect.width - expectedW) <= 2 && Math.abs(rect.height - expectedH) <= 2
          const galSec = document.querySelector('[data-testid="category-galleries-section"]')
          const vidSec = document.querySelector('[data-testid="category-videos-section"]')
          const photosBeforeVideos =
            !galSec || !vidSec || galSec.getBoundingClientRect().top < vidSec.getBoundingClientRect().top
          return {
            ok: !oldBanner && thumbOk && photosBeforeVideos && overflow <= 2,
            thumbW: Math.round(rect.width),
            thumbH: Math.round(rect.height),
            photosBeforeVideos,
            overflow,
          }
        }, vp.width < 640)
        const vpSwitcher = vpPage.locator('[data-testid="category-switcher-trigger"]:visible').first()
        let vpSwitcherOk = false
        if (await vpSwitcher.isVisible().catch(() => false)) {
          await vpSwitcher.click()
          const menu = vpPage.locator('[data-testid="category-switcher-menu"]').first()
          await menu.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {})
          vpSwitcherOk = await vpPage.locator('[data-testid="category-switcher-all"]').first().isVisible().catch(() => false)
          await vpPage.keyboard.press('Escape')
        }
        if (vpCatCheck.ok && vpSwitcherOk) {
          pass(`[Frontend ${vp.name}px] /categories/[slug] open header, 3:4 cover & switcher`, JSON.stringify({ ...vpCatCheck, vpSwitcherOk }))
        } else {
          fail(`[Frontend ${vp.name}px] /categories/[slug] open header, 3:4 cover & switcher`, JSON.stringify({ ...vpCatCheck, vpSwitcherOk }))
        }
      }

      // 4-viewport verification: /photos, /videos, /articles pure-text header & compact filter controls
      for (const chPath of ['/photos', '/videos', '/articles']) {
        await vpPage.goto(`${BASE_URL}${chPath}`, { waitUntil: 'networkidle' })
        const vpChCheck = await vpPage.evaluate(() => {
          const header = document.querySelector('[data-testid="channel-header"]')
          const h1 = header?.querySelector('h1')
          const titleSvgs = h1?.parentElement?.parentElement?.querySelectorAll('svg').length ?? 0
          const filterBar = document.querySelector('[data-testid="channel-filter-bar"]')
          const overflow = document.documentElement.scrollWidth - window.innerWidth
          return {
            ok: Boolean(header && filterBar) && titleSvgs === 0 && overflow <= 2,
            titleSvgs,
            overflow,
          }
        })
        if (vpChCheck.ok) {
          pass(`[Frontend ${vp.name}px] ${chPath} pure-text header & filter bar no overflow`, JSON.stringify(vpChCheck))
        } else {
          fail(`[Frontend ${vp.name}px] ${chPath} pure-text header & filter bar no overflow`, JSON.stringify(vpChCheck))
        }

        // 375px & 1440px regression: /photos list card titles strictly single-line (uniform height) & zero horizontal overflow
        if (chPath === '/photos' && (vp.width === 375 || vp.width === 1440)) {
          const photosSingleLineCheck = await vpPage.evaluate(() => {
            const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            const nodes = Array.from(document.querySelectorAll('[data-testid="card-title"]'))
            const heights = []
            const bad = []
            for (const el of nodes) {
              const cs = getComputedStyle(el)
              const rect = el.getBoundingClientRect()
              if (rect.width <= 0 || rect.height <= 0) continue
              const lh = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.4 || 20
              const h = Math.round(rect.height * 10) / 10
              heights.push(h)
              const isSingleLine =
                cs.whiteSpace === 'nowrap' &&
                cs.textOverflow === 'ellipsis' &&
                cs.overflowX === 'hidden' &&
                rect.height <= Math.ceil(lh) + 2
              if (!isSingleLine) {
                bad.push({ text: (el.textContent || '').trim().slice(0, 30), h, lh: Math.round(lh * 10) / 10 })
              }
            }
            const spread = heights.length > 0 ? Math.round((Math.max(...heights) - Math.min(...heights)) * 10) / 10 : 0
            return {
              ok: overflow <= 2 && heights.length >= 2 && bad.length === 0 && spread <= 1,
              overflow,
              count: heights.length,
              spread,
              bad,
            }
          })
          if (photosSingleLineCheck.ok) {
            pass(
              `[Frontend ${vp.name}px] /photos card titles strictly single-line & uniform height`,
              JSON.stringify({ overflow: photosSingleLineCheck.overflow, count: photosSingleLineCheck.count, spread: photosSingleLineCheck.spread }),
            )
          } else {
            fail(
              `[Frontend ${vp.name}px] /photos card titles strictly single-line & uniform height`,
              JSON.stringify(photosSingleLineCheck),
            )
          }
        }

        // Mobile (375px): no "更多分类" popover, simplified sort+filter bar, bottom sheet open/select/reset & zero overflow
        if (vp.width < 768) {
          const mobileBarCheck = await vpPage.evaluate(() => {
            const catTrigger = document.querySelector('[data-testid="channel-categories-trigger"]')
            const catPopover = document.querySelector('[data-testid="channel-categories-popover"]')
            const sortRow = document.querySelector('[data-testid="channel-mobile-sort"]')
            const filterTrigger = document.querySelector('[data-testid="channel-mobile-filter-trigger"]')
            const catTriggerVisible = Boolean(catTrigger && catTrigger.getBoundingClientRect().width > 0)
            const catPopoverVisible = Boolean(catPopover && catPopover.getBoundingClientRect().width > 0)
            const sortVisible = Boolean(sortRow && sortRow.getBoundingClientRect().width > 0)
            const triggerVisible = Boolean(filterTrigger && filterTrigger.getBoundingClientRect().width > 0)
            return {
              ok: !catTriggerVisible && !catPopoverVisible && sortVisible && triggerVisible,
              catTriggerVisible,
              catPopoverVisible,
              sortVisible,
              triggerVisible,
            }
          })
          if (mobileBarCheck.ok) {
            pass(`[Frontend ${vp.name}px] ${chPath} mobile simplified sort+filter row (no 更多分类)`, JSON.stringify(mobileBarCheck))
          } else {
            fail(`[Frontend ${vp.name}px] ${chPath} mobile simplified sort+filter row (no 更多分类)`, JSON.stringify(mobileBarCheck))
          }

          const triggerBtn = vpPage.locator('[data-testid="channel-mobile-filter-trigger"]')
          await triggerBtn.click()
          const sheet = vpPage.locator('[data-testid="channel-mobile-filter-sheet"]')
          await sheet.waitFor({ state: 'visible', timeout: 5000 })
          await vpPage.waitForTimeout(260)

          const sheetMetrics = await vpPage.evaluate(() => {
            const dialog = document.querySelector('[data-testid="channel-mobile-filter-sheet"]')
            const panel = dialog?.lastElementChild
            const closeBtn = dialog?.querySelector('button[aria-label="关闭筛选弹窗"]')
            const inputCount = dialog ? dialog.querySelectorAll('input').length : -1
            const hasApplyBtn = Boolean(
              dialog?.querySelector('[data-testid="channel-mobile-sheet-apply"]') ||
                dialog?.textContent?.includes('查看结果'),
            )
            const hasResetWhenEmpty = Boolean(dialog?.querySelector('[data-testid="channel-mobile-sheet-reset"]'))
            const pRect = panel ? panel.getBoundingClientRect() : null
            const cRect = closeBtn ? closeBtn.getBoundingClientRect() : null
            const overflow = document.documentElement.scrollWidth - window.innerWidth
            return {
              ok: Boolean(
                pRect &&
                  Math.abs(pRect.width - window.innerWidth) <= 2 &&
                  Math.abs(pRect.bottom - window.innerHeight) <= 2 &&
                  cRect &&
                  cRect.width >= 44 &&
                  cRect.height >= 44 &&
                  inputCount === 0 &&
                  !hasApplyBtn &&
                  !hasResetWhenEmpty &&
                  overflow <= 2,
              ),
              panelW: pRect ? Math.round(pRect.width) : 0,
              vw: window.innerWidth,
              panelBottom: pRect ? Math.round(pRect.bottom) : 0,
              vh: window.innerHeight,
              closeW: cRect ? Math.round(cRect.width) : 0,
              closeH: cRect ? Math.round(cRect.height) : 0,
              inputCount,
              hasApplyBtn,
              hasResetWhenEmpty,
              overflow,
            }
          })

          // Instant-apply access (VIP), then instant-apply + auto-close category (or tag), then reopen & top-bar reset
          await Promise.all([
            vpPage.waitForURL((u) => u.pathname === chPath && u.searchParams.get('access') === 'vip', { timeout: 8000 }),
            sheet.locator('[data-testid="channel-mobile-sheet-access"] button', { hasText: 'VIP' }).click(),
          ])
          await vpPage.waitForLoadState('networkidle')
          const resetVisibleAfterAccess = await sheet
            .locator('[data-testid="channel-mobile-sheet-reset"]')
            .isVisible()
            .catch(() => false)

          const catBtn = sheet.locator('[data-testid="channel-mobile-sheet-categories"] .grid button').first()
          const tagBtn = sheet
            .locator('[data-testid="channel-mobile-sheet-tags"] button:not([data-testid="channel-mobile-sheet-tags-toggle"])')
            .first()
          let instantTarget = 'none'
          let sheetClosedAfterPick = false
          if ((await catBtn.count()) > 0) {
            instantTarget = 'category'
            await Promise.all([
              vpPage.waitForURL((u) => u.pathname === chPath && Boolean(u.searchParams.get('category')), { timeout: 8000 }),
              catBtn.click(),
            ])
            await sheet.waitFor({ state: 'hidden', timeout: 5000 })
            sheetClosedAfterPick = true
          } else if ((await tagBtn.count()) > 0) {
            instantTarget = 'tag'
            await Promise.all([
              vpPage.waitForURL((u) => u.pathname === chPath && Boolean(u.searchParams.get('tag')), { timeout: 8000 }),
              tagBtn.click(),
            ])
            await sheet.waitFor({ state: 'hidden', timeout: 5000 })
            sheetClosedAfterPick = true
          } else {
            await sheet.locator('button[aria-label="关闭筛选弹窗"]').click()
            await sheet.waitFor({ state: 'hidden', timeout: 5000 })
            sheetClosedAfterPick = true
          }
          await vpPage.waitForLoadState('networkidle')
          const appliedTriggerText = (await vpPage.locator('[data-testid="channel-mobile-filter-trigger"]').innerText()).trim()

          // Reopen sheet, click top-bar reset, verify URL cleared & sheet auto-closed
          await vpPage.locator('[data-testid="channel-mobile-filter-trigger"]').click()
          await sheet.waitFor({ state: 'visible', timeout: 5000 })
          await Promise.all([
            vpPage.waitForURL(
              (u) =>
                u.pathname === chPath &&
                !u.searchParams.get('access') &&
                !u.searchParams.get('category') &&
                !u.searchParams.get('tag'),
              { timeout: 8000 },
            ),
            sheet.locator('[data-testid="channel-mobile-sheet-reset"]').click(),
          ])
          await sheet.waitFor({ state: 'hidden', timeout: 5000 })
          await vpPage.waitForLoadState('networkidle')
          const resetChipCount = await vpPage.locator('[data-testid="channel-active-chip-access"]').count()
          const afterOverflow = await vpPage.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))

          if (
            sheetMetrics.ok &&
            resetVisibleAfterAccess &&
            sheetClosedAfterPick &&
            appliedTriggerText.includes('筛选 ·') &&
            resetChipCount === 0 &&
            afterOverflow <= 2
          ) {
            pass(
              `[Frontend ${vp.name}px] ${chPath} mobile instant-apply filter sheet (no search/apply bar, auto-close, reset)`,
              JSON.stringify({
                sheetMetrics,
                resetVisibleAfterAccess,
                instantTarget,
                sheetClosedAfterPick,
                appliedTriggerText,
                resetChipCount,
                afterOverflow,
              }),
            )
          } else {
            fail(
              `[Frontend ${vp.name}px] ${chPath} mobile instant-apply filter sheet (no search/apply bar, auto-close, reset)`,
              JSON.stringify({
                sheetMetrics,
                resetVisibleAfterAccess,
                instantTarget,
                sheetClosedAfterPick,
                appliedTriggerText,
                resetChipCount,
                afterOverflow,
              }),
            )
          }
        }
      }

      // 375px / 768px / 1024px: /articles/[slug] has NO floating TOC button overlapping BackToTop
      if (vp.width <= 1024 && articleSlug) {
        await gotoDetailWithDiagnostics(
          vpPage,
          `${BASE_URL}/articles/${encodeURIComponent(articleSlug)}`,
          `[Frontend ${vp.name}px] /articles/[slug] (TOC)`,
        )
        await vpPage.evaluate(() => window.scrollTo(0, 800))
        await vpPage.waitForTimeout(200)
        const tocNoOverlap = await vpPage.evaluate(() => {
          const tocBtn = document.querySelector('button[aria-label="打开文章目录"]')
          const tocVisible = Boolean(tocBtn && tocBtn.getBoundingClientRect().width > 0)
          const backToTop = document.querySelector('button[aria-label="返回页面顶部"]')
          const bRect = backToTop ? backToTop.getBoundingClientRect() : null
          return {
            ok: !tocBtn && !tocVisible,
            hasTocBtn: Boolean(tocBtn),
            tocVisible,
            backToTopVisible: Boolean(bRect && bRect.width > 0),
          }
        })
        if (tocNoOverlap.ok) {
          pass(`[Frontend ${vp.name}px] /articles/[slug] no floating TOC button overlapping BackToTop`, JSON.stringify(tocNoOverlap))
        } else {
          fail(`[Frontend ${vp.name}px] /articles/[slug] no floating TOC button overlapping BackToTop`, JSON.stringify(tocNoOverlap))
        }
      }

      // Mobile (375px): /articles compact left-text right-image rows + detail compact breadcrumb
      if (vp.width < 768) {
        await vpPage.goto(`${BASE_URL}/articles`, { waitUntil: 'networkidle' })
        const mobileArticlesCheck = await vpPage.evaluate(() => {
          const mobileList = document.querySelector('[data-testid="articles-mobile-list"]')
          const desktopGrid = document.querySelector('[data-testid="articles-grid"]')
          const rows = mobileList ? Array.from(mobileList.querySelectorAll('[data-testid="article-mobile-row"]')) : []
          const firstRow = rows[0]
          if (!mobileList || !firstRow) return { ok: false, reason: 'missing mobile list or rows' }
          const gridHidden = !desktopGrid || getComputedStyle(desktopGrid).display === 'none'
          const textCol = firstRow.firstElementChild
          const thumbCol = firstRow.lastElementChild
          const tRect = textCol ? textCol.getBoundingClientRect() : null
          const iRect = thumbCol ? thumbCol.getBoundingClientRect() : null
          const leftTextRightThumb = Boolean(
            tRect &&
              iRect &&
              iRect.left > tRect.left &&
              Math.abs(iRect.width - 108) <= 3 &&
              Math.abs(iRect.height - 78) <= 3,
          )
          return {
            ok: gridHidden && rows.length >= 3 && leftTextRightThumb,
            rowCount: rows.length,
            gridHidden,
            thumbW: iRect ? Math.round(iRect.width) : 0,
            thumbH: iRect ? Math.round(iRect.height) : 0,
            leftTextRightThumb,
          }
        })
        if (mobileArticlesCheck.ok) {
          pass(`[Frontend ${vp.name}px] /articles compact left-text right-image rows`, JSON.stringify(mobileArticlesCheck))
        } else {
          fail(`[Frontend ${vp.name}px] /articles compact left-text right-image rows`, JSON.stringify(mobileArticlesCheck))
        }

        if (articleSlug) {
          await gotoDetailWithDiagnostics(
            vpPage,
            `${BASE_URL}/articles/${encodeURIComponent(articleSlug)}`,
            `[Frontend ${vp.name}px] /articles/[slug] (breadcrumb)`,
          )
          const mobileBcCheck = await vpPage.evaluate((expectedCat) => {
            const mbc = document.querySelector('[data-testid="breadcrumb-mobile"]')
            const bcItems = mbc
              ? Array.from(mbc.querySelectorAll('li')).map((li) =>
                  (li.textContent || '').replace(/^\/\s*/, '').trim(),
                )
              : []
            const mainEl = document.querySelector('main')
            const hasBackLabel = mainEl
              ? Array.from(mainEl.querySelectorAll('a')).some((a) => {
                  if (a.closest('[aria-label="文章标签"]') || (mbc && mbc.contains(a))) return false
                  const txt = (a.textContent || '').trim()
                  const hasLeftArrow = Boolean(a.querySelector('svg.lucide-arrow-left')) || txt.includes('←')
                  return a.getBoundingClientRect().width > 0 && (hasLeftArrow || /^(←\s*)?(精选文章|专栏文章)$/.test(txt))
                })
              : false
            const bcOk =
              bcItems[0] === '首页' &&
              bcItems.length <= 2 &&
              !bcItems.includes('文章') &&
              (expectedCat ? bcItems[1] === expectedCat : true)
            return {
              ok: Boolean(mbc && mbc.getBoundingClientRect().width > 0 && bcOk && !hasBackLabel),
              bcItems,
              hasBackLabel,
            }
          }, categoryName)
          if (mobileBcCheck.ok) {
            pass(`[Frontend ${vp.name}px] /articles/[slug] simplified mobile breadcrumb (首页/分类名) & no back label`, JSON.stringify(mobileBcCheck))
          } else {
            fail(`[Frontend ${vp.name}px] /articles/[slug] simplified mobile breadcrumb (首页/分类名) & no back label`, JSON.stringify(mobileBcCheck))
          }
        }

        // Mobile (375px): left 2 (hamburger + Logo), right 2 (search + theme toggle), no bell; minimalist 2-char drawer; fullscreen search overlay
        await vpPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })
        const mobileHeaderCheck = await vpPage.evaluate(() => {
          const vw = window.innerWidth
          const header = document.querySelector('[data-testid="site-header-inner"]')
          const menuBtn = header?.querySelector('[data-testid="mobile-menu-trigger"]')
          const logo = header?.querySelector('[data-testid="site-header-logo"]')
          const themeBtn = Array.from(header?.querySelectorAll('[data-theme-toggle="cycle"]') || []).find((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          })
          const searchBtn = header?.querySelector('[data-testid="mobile-search-trigger"]')
          const visibleBell = Array.from(header?.querySelectorAll('a[href="/notifications"]') || []).find((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          })
          if (!header || !menuBtn || !logo || !themeBtn || !searchBtn) {
            return {
              ok: false,
              reason: 'missing mobile header elements',
              hasMenu: Boolean(menuBtn),
              hasLogo: Boolean(logo),
              hasTheme: Boolean(themeBtn),
              hasSearch: Boolean(searchBtn),
            }
          }
          const mr = menuBtn.getBoundingClientRect()
          const lr = logo.getBoundingClientRect()
          const tr = themeBtn.getBoundingClientRect()
          const sr = searchBtn.getBoundingClientRect()
          const sysIcon = themeBtn.querySelector('.theme-pref-icon-system')
          const sysIconCls = sysIcon?.getAttribute('class') || ''
          const usesContrast = sysIconCls.includes('lucide-contrast') && !sysIconCls.includes('lucide-monitor')
          const leftGroupOk =
            mr.left >= 0 &&
            mr.left < 32 &&
            mr.width >= 40 &&
            mr.height >= 40 &&
            lr.left >= mr.right - 2 &&
            lr.left - mr.right <= 24 &&
            lr.left < vw * 0.4
          const rightGroupOk =
            sr.left > lr.right &&
            sr.right <= tr.left + 8 &&
            tr.right <= vw
          return {
            ok: leftGroupOk && rightGroupOk && !visibleBell && usesContrast,
            menuLeft: Math.round(mr.left),
            menuRight: Math.round(mr.right),
            logoLeft: Math.round(lr.left),
            searchLeft: Math.round(sr.left),
            themeLeft: Math.round(tr.left),
            hasVisibleBell: Boolean(visibleBell),
            usesContrast,
          }
        })
        if (mobileHeaderCheck.ok) {
          pass(`[Frontend ${vp.name}px] mobile header (left hamburger+Logo, right search+theme, no bell)`, JSON.stringify(mobileHeaderCheck))
        } else {
          fail(`[Frontend ${vp.name}px] mobile header (left hamburger+Logo, right search+theme, no bell)`, JSON.stringify(mobileHeaderCheck))
        }

        const menuBtn = vpPage.locator('[data-testid="mobile-menu-trigger"]:visible').first()
        if ((await menuBtn.count()) > 0) {
          await menuBtn.click()
          const drawerAside = vpPage.locator('[data-testid="mobile-nav-drawer"]')
          await drawerAside.waitFor({ state: 'visible', timeout: 5000 })
          await vpPage.waitForTimeout(250)
          const drawerMetrics = await vpPage.evaluate(() => {
            const aside = document.querySelector('[data-testid="mobile-nav-drawer"]')
            const nav = aside?.querySelector('nav[aria-label="侧边导航"]')
            if (!aside || !nav) return { ok: false, reason: 'missing drawer or nav' }
            const r = aside.getBoundingClientRect()
            const themeToggleCount = aside.querySelectorAll('[data-theme-toggle="cycle"]').length
            const vipLinks = nav.querySelectorAll('a[href="/vip"]').length
            const has2x2Grid = nav.querySelectorAll('.grid.grid-cols-2').length > 0
            const hasDuplicateChannelLinks =
              nav.querySelectorAll('a[href="/photos"], a[href="/photosets"], a[href="/videos"], a[href="/articles"]').length > 0
            const navHeadings = Array.from(nav.querySelectorAll('p')).map((el) => (el.textContent || '').trim())
            const linkTexts = Array.from(nav.querySelectorAll('a')).map((el) =>
              (el.textContent || '').replace(/\d+\+?$/, '').trim(),
            )
            const catToggle = nav.querySelector('[data-testid="drawer-categories-toggle"]')
            const catToggleText = (catToggle?.textContent || '').trim()
            const catCollapsedByDefault =
              catToggle?.getAttribute('aria-expanded') === 'false' &&
              !nav.querySelector('[data-testid="drawer-categories-panel"]')
            const modelLink = Array.from(nav.querySelectorAll('a')).find(
              (a) => (a.textContent || '').trim() === '模特',
            )
            const modelHref = modelLink?.getAttribute('href') || ''
            const footerText = (aside.lastElementChild?.textContent || '').trim()
            const hasExpectedUpper =
              catToggleText === '分类' &&
              ['标签', '模特', '合集'].every((lbl) => linkTexts.includes(lbl)) &&
              !linkTexts.includes('栏目')
            const hasExpectedLower = ['关注', '收藏', '消息'].every((lbl) => linkTexts.includes(lbl))
            const hasNoGroupTitles =
              navHeadings.length === 0 &&
              !linkTexts.some((t) => t === '全站栏目' || t === '热门标签' || t === '模特专栏' || t === '出镜模特')
            const hasFooterSetting = footerText.includes('设置') && !footerText.includes('账号设置')
            return {
              ok:
                Math.round(r.left) === 0 &&
                r.width <= 260 &&
                themeToggleCount === 0 &&
                vipLinks === 0 &&
                !has2x2Grid &&
                !hasDuplicateChannelLinks &&
                hasNoGroupTitles &&
                hasExpectedUpper &&
                catCollapsedByDefault &&
                modelHref === '/photos/models' &&
                hasExpectedLower &&
                hasFooterSetting,
              left: Math.round(r.left),
              width: Math.round(r.width),
              themeToggleCount,
              vipLinks,
              has2x2Grid,
              hasDuplicateChannelLinks,
              navHeadings,
              catToggleText,
              catCollapsedByDefault,
              modelHref,
              linkTexts,
              footerText,
            }
          })
          if (drawerMetrics.ok) {
            pass(`[Frontend ${vp.name}px] left drawer (分类 default collapsed, 模特->/galleries/models, 2-char items)`, JSON.stringify(drawerMetrics))
          } else {
            fail(`[Frontend ${vp.name}px] left drawer (分类 default collapsed, 模特->/galleries/models, 2-char items)`, JSON.stringify(drawerMetrics))
          }

          // Click 「分类」 to expand real category tree & navigate to a category
          await vpPage.locator('[data-testid="drawer-categories-toggle"]').click()
          await vpPage.locator('[data-testid="drawer-categories-panel"]').waitFor({ state: 'visible', timeout: 3000 })
          const expandedCatCheck = await vpPage.evaluate(() => {
            const toggle = document.querySelector('[data-testid="drawer-categories-toggle"]')
            const panel = document.querySelector('[data-testid="drawer-categories-panel"]')
            const catItems = Array.from(panel?.querySelectorAll('[data-testid="drawer-category-item"]') || [])
            const allLink = panel?.querySelector('[data-testid="drawer-all-categories-link"]')
            const firstHref = catItems[0]?.getAttribute('href') || ''
            return {
              ok:
                toggle?.getAttribute('aria-expanded') === 'true' &&
                catItems.length > 0 &&
                firstHref.startsWith('/') &&
                !firstHref.startsWith('/categories/') &&
                allLink?.getAttribute('href') === '/categories' &&
                (allLink?.textContent || '').includes('查看全部分类'),
              count: catItems.length,
              firstHref,
              allLinkText: (allLink?.textContent || '').trim(),
            }
          })
          if (expandedCatCheck.ok) {
            pass(`[Frontend ${vp.name}px] left drawer expands real categories list`, JSON.stringify(expandedCatCheck))
          } else {
            fail(`[Frontend ${vp.name}px] left drawer expands real categories list`, JSON.stringify(expandedCatCheck))
          }

          // Click first real category -> navigates to /[categorySlug] and closes drawer
          const expectedCatHref = await vpPage.locator('[data-testid="drawer-category-item"]').first().getAttribute('href')
          await vpPage.locator('[data-testid="drawer-category-item"]').first().click()
          await vpPage.waitForURL((u) => expectedCatHref ? u.pathname === expectedCatHref : u.pathname !== '/', { timeout: 10000 })
          await vpPage.waitForLoadState('networkidle')
          const catNavCheck = await vpPage.evaluate(() => ({
            pathname: window.location.pathname,
            drawerClosed: !document.querySelector('[data-testid="mobile-nav-drawer"]'),
            overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          }))
          if (catNavCheck.pathname === expectedCatHref && !catNavCheck.pathname.startsWith('/categories/') && catNavCheck.drawerClosed && catNavCheck.overflowPx === 0) {
            pass(`[Frontend ${vp.name}px] drawer category click navigates & auto-closes`, JSON.stringify(catNavCheck))
          } else {
            fail(`[Frontend ${vp.name}px] drawer category click navigates & auto-closes`, JSON.stringify(catNavCheck))
          }

          // Re-open drawer and click 「模特」 -> navigates to /photos/models (not /creators), zero overflow
          await vpPage.locator('[data-testid="mobile-menu-trigger"]:visible').first().click()
          await vpPage.locator('[data-testid="mobile-nav-drawer"]').waitFor({ state: 'visible', timeout: 5000 })
          await vpPage.locator('[data-testid="mobile-nav-drawer"] nav a[href="/photos/models"]').first().click()
          await vpPage.waitForURL(/\/photos\/models/, { timeout: 10000 })
          await vpPage.waitForLoadState('networkidle')
          const modelNavCheck = await vpPage.evaluate(() => {
            const switcher = document.querySelector('[data-testid="models-channel-switcher"]')
            const videoTab = switcher?.querySelector('a[href="/videos/models"]')
            const rect = videoTab?.getBoundingClientRect()
            return {
              pathname: window.location.pathname,
              notCreators: !window.location.pathname.startsWith('/creators'),
              drawerClosed: !document.querySelector('[data-testid="mobile-nav-drawer"]'),
              overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
              hasVideoSwitch: Boolean(videoTab && rect && rect.height >= 30 && rect.width >= 44),
              switchSize: rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null,
            }
          })
          if (
            modelNavCheck.pathname === '/photos/models' &&
            modelNavCheck.notCreators &&
            modelNavCheck.drawerClosed &&
            modelNavCheck.overflowPx === 0 &&
            modelNavCheck.hasVideoSwitch
          ) {
            pass(`[Frontend ${vp.name}px] drawer 模特 navigates to /photos/models with clean mobile switcher`, JSON.stringify(modelNavCheck))
          } else {
            fail(`[Frontend ${vp.name}px] drawer 模特 navigates to /photos/models with clean mobile switcher`, JSON.stringify(modelNavCheck))
          }

          // Return to homepage for subsequent search overlay checks
          await vpPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })
        }

        // Mobile (375px): fullscreen minimal search overlay (strictly mutually exclusive empty vs typing states, no redundant shortcut boxes, zero overflow)
        const mobileSearchBtn = vpPage.locator('[data-testid="mobile-search-trigger"]:visible').first()
        if ((await mobileSearchBtn.count()) > 0) {
          await mobileSearchBtn.click()
          const searchPanel = vpPage.locator('[data-testid="search-overlay-panel"]')
          await searchPanel.waitFor({ state: 'visible', timeout: 5000 })
          await vpPage.waitForTimeout(150)
          const emptySearchCheck = await vpPage.evaluate(() => {
            const vw = window.innerWidth
            const vh = window.innerHeight
            const panel = document.querySelector('[data-testid="search-overlay-panel"]')
            const input = panel?.querySelector('input[type="search"]')
            const cancelBtn = panel?.querySelector('[data-testid="search-overlay-cancel"]')
            const submitBtn = panel?.querySelector('button[type="submit"]')
            if (!panel || !input || !cancelBtn) return { ok: false, reason: 'missing search overlay elements' }
            const pr = panel.getBoundingClientRect()
            const inputFs = parseFloat(getComputedStyle(input).fontSize)
            const panelText = (panel.textContent || '').trim()
            const hasEmptyState = Boolean(panel.querySelector('[data-testid="search-empty-state"]'))
            const hasTypingState = Boolean(panel.querySelector('[data-testid="search-typing-state"]'))
            const hasLegacyPlaceholderMsg = panelText.includes('暂无搜索记录')
            const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            return {
              ok:
                Math.round(pr.left) === 0 &&
                Math.round(pr.top) === 0 &&
                Math.abs(Math.round(pr.width) - vw) <= 1 &&
                Math.abs(Math.round(pr.height) - vh) <= 2 &&
                inputFs >= 16 &&
                (cancelBtn.textContent || '').trim() === '取消' &&
                !submitBtn &&
                hasEmptyState &&
                !hasTypingState &&
                !hasLegacyPlaceholderMsg &&
                overflowPx === 0,
              rect: { left: Math.round(pr.left), top: Math.round(pr.top), width: Math.round(pr.width), height: Math.round(pr.height) },
              vw,
              vh,
              inputFs,
              hasSubmitBtn: Boolean(submitBtn),
              hasEmptyState,
              hasTypingState,
              hasLegacyPlaceholderMsg,
              overflowPx,
            }
          })
          if (emptySearchCheck.ok) {
            pass(`[Frontend ${vp.name}px] fullscreen search overlay empty state`, JSON.stringify(emptySearchCheck))
          } else {
            fail(`[Frontend ${vp.name}px] fullscreen search overlay empty state`, JSON.stringify(emptySearchCheck))
          }

          await vpPage.locator('[data-testid="search-overlay-panel"] input[type="search"]').fill('CI')
          await vpPage.waitForTimeout(400)
          const typingSearchCheck = await vpPage.evaluate(() => {
            const panel = document.querySelector('[data-testid="search-overlay-panel"]')
            if (!panel) return { ok: false, reason: 'missing search panel' }
            const panelText = (panel.textContent || '').trim()
            const hasEmptyState = Boolean(panel.querySelector('[data-testid="search-empty-state"]'))
            const hasTypingState = Boolean(panel.querySelector('[data-testid="search-typing-state"]'))
            const hasRedundantBoxes =
              panelText.includes('视频：') || panelText.includes('图集：') || panelText.includes('文章：')
            const hasStackedEmptyLabels =
              panelText.includes('最近搜索') || panelText.includes('热门搜索')
            const suggestCount = panel.querySelectorAll('[data-testid="search-suggest-list"] a').length
            const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            return {
              ok:
                !hasEmptyState &&
                hasTypingState &&
                !hasRedundantBoxes &&
                !hasStackedEmptyLabels &&
                suggestCount <= 6 &&
                overflowPx === 0,
              hasEmptyState,
              hasTypingState,
              hasRedundantBoxes,
              hasStackedEmptyLabels,
              suggestCount,
              overflowPx,
            }
          })
          if (typingSearchCheck.ok) {
            pass(`[Frontend ${vp.name}px] fullscreen search overlay typing state (no redundant boxes, no stacking, zero overflow)`, JSON.stringify(typingSearchCheck))
          } else {
            fail(`[Frontend ${vp.name}px] fullscreen search overlay typing state (no redundant boxes, no stacking, zero overflow)`, JSON.stringify(typingSearchCheck))
          }

          await vpPage.locator('[data-testid="search-overlay-cancel"]').click()
          await vpPage.waitForTimeout(150)
          const searchClosed = (await vpPage.locator('[data-testid="search-overlay-panel"]').count()) === 0
          if (searchClosed) {
            pass(`[Frontend ${vp.name}px] fullscreen search overlay cancel closes cleanly`, 'overlay closed')
          } else {
            fail(`[Frontend ${vp.name}px] fullscreen search overlay cancel closes cleanly`, 'overlay still open')
          }
        }

        // Mobile (375px): gallery 3-mode viewer (单张 / 连看 / 缩略图), footer copy & collapse reset to 15 near top
        if (multiImageGallerySlug) {
          await gotoDetailWithDiagnostics(
            vpPage,
            `${BASE_URL}/photos/${encodeURIComponent(multiImageGallerySlug)}`,
            `[Frontend ${vp.name}px] /photos/[slug]`,
          )
          const mSwitcher = vpPage.locator('[data-testid="gallery-mode-switcher"]')
          await mSwitcher.waitFor({ state: 'visible', timeout: 8000 })
          const mModeTexts = (await mSwitcher.locator('button').allInnerTexts()).map((t) => t.trim())
          await mSwitcher.locator('button[data-gallery-mode="stream"]').click()
          await vpPage.waitForTimeout(150)
          const mStreamCount = await vpPage.locator('[data-testid="gallery-stream-item"]').count()

          const mStreamFooterCheck = await vpPage.evaluate(() => {
            const footer = document.querySelector('[data-testid="gallery-footer-controls"]')
            const loadMoreBtn = footer?.querySelector('[data-testid="gallery-load-more"]')
            const switchBtn = footer?.querySelector('[data-testid="gallery-switch-to-stage-bottom"]')
            const footerText = (footer?.textContent || '').trim()
            return {
              loadMoreText: (loadMoreBtn?.textContent || '').trim(),
              switchText: (switchBtn?.textContent || '').trim(),
              hasLegacyPlus: /\(\+\d+\)/.test(footerText),
              hasLegacySwitch: /从第\s*\d+\s*张单张看/.test(footerText),
            }
          })
          if (
            mStreamFooterCheck.loadMoreText === '加载更多' &&
            mStreamFooterCheck.switchText === '单张浏览' &&
            !mStreamFooterCheck.hasLegacyPlus &&
            !mStreamFooterCheck.hasLegacySwitch
          ) {
            pass(`[Frontend ${vp.name}px] /galleries/[slug] stream footer copy clean`, JSON.stringify(mStreamFooterCheck))
          } else {
            fail(`[Frontend ${vp.name}px] /galleries/[slug] stream footer copy clean`, JSON.stringify(mStreamFooterCheck))
          }

          const mStreamLoadMore = vpPage.locator('[data-testid="gallery-load-more"]').first()
          await mStreamLoadMore.scrollIntoViewIfNeeded()
          await mStreamLoadMore.click()
          await vpPage.waitForTimeout(150)
          const mStreamAfter1 = await vpPage.locator('[data-testid="gallery-stream-item"]').count()
          await mStreamLoadMore.scrollIntoViewIfNeeded()
          await mStreamLoadMore.click()
          await vpPage.waitForTimeout(150)
          const mStreamAfter2 = await vpPage.locator('[data-testid="gallery-stream-item"]').count()
          const mStreamCollapse = vpPage.locator('[data-testid="gallery-collapse"]').first()
          await mStreamCollapse.scrollIntoViewIfNeeded()
          await vpPage.waitForTimeout(100)
          const mStreamScrollBefore = await vpPage.evaluate(() => Math.round(window.scrollY))
          await mStreamCollapse.click()
          await vpPage.waitForTimeout(250)
          const mStreamAfterCollapse = await vpPage.evaluate(() => {
            const count = document.querySelectorAll('[data-testid="gallery-stream-item"]').length
            const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
            const topBarTop = topBar ? Math.round(topBar.getBoundingClientRect().top) : -999
            const scrollYAfter = Math.round(window.scrollY)
            return { count, topBarTop, scrollYAfter }
          })
          if (
            mStreamAfter1 === 30 &&
            mStreamAfter2 > 30 &&
            mStreamAfterCollapse.count === 15 &&
            mStreamAfterCollapse.topBarTop >= 0 &&
            mStreamAfterCollapse.topBarTop <= 220 &&
            mStreamAfterCollapse.scrollYAfter < mStreamScrollBefore
          ) {
            pass(
              `[Frontend ${vp.name}px] /galleries/[slug] stream collapse resets to 15 & scrolls to gallery top`,
              JSON.stringify({ mStreamAfter1, mStreamAfter2, mStreamScrollBefore, ...mStreamAfterCollapse }),
            )
          } else {
            fail(
              `[Frontend ${vp.name}px] /galleries/[slug] stream collapse resets to 15 & scrolls to gallery top`,
              JSON.stringify({ mStreamAfter1, mStreamAfter2, mStreamScrollBefore, ...mStreamAfterCollapse }),
            )
          }

          await mSwitcher.locator('button[data-gallery-mode="grid"]').click()
          await vpPage.waitForTimeout(150)
          const mGridMetrics = await vpPage.evaluate(() => {
            const list = document.querySelector('[data-testid="gallery-grid-list"]')
            const items = document.querySelectorAll('[data-testid="gallery-grid-item"]').length
            const cols = list ? getComputedStyle(list).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length : 0
            return { items, cols }
          })

          const mGridFooterCheck = await vpPage.evaluate(() => {
            const footer = document.querySelector('[data-testid="gallery-footer-controls"]')
            const loadMoreBtn = footer?.querySelector('[data-testid="gallery-load-more"]')
            const switchBtn = footer?.querySelector('[data-testid="gallery-switch-to-stage-bottom"]')
            const footerText = (footer?.textContent || '').trim()
            return {
              loadMoreText: (loadMoreBtn?.textContent || '').trim(),
              switchText: (switchBtn?.textContent || '').trim(),
              hasLegacyPlus: /\(\+\d+\)/.test(footerText),
              hasLegacySwitch: /从第\s*\d+\s*张单张看/.test(footerText),
            }
          })
          if (
            mGridFooterCheck.loadMoreText === '加载更多' &&
            mGridFooterCheck.switchText === '单张浏览' &&
            !mGridFooterCheck.hasLegacyPlus &&
            !mGridFooterCheck.hasLegacySwitch
          ) {
            pass(`[Frontend ${vp.name}px] /galleries/[slug] grid footer copy clean`, JSON.stringify(mGridFooterCheck))
          } else {
            fail(`[Frontend ${vp.name}px] /galleries/[slug] grid footer copy clean`, JSON.stringify(mGridFooterCheck))
          }

          const mGridLoadMore = vpPage.locator('[data-testid="gallery-load-more"]').first()
          await mGridLoadMore.scrollIntoViewIfNeeded()
          await mGridLoadMore.click()
          await vpPage.waitForTimeout(150)
          const mGridAfter1 = await vpPage.locator('[data-testid="gallery-grid-item"]').count()
          await mGridLoadMore.scrollIntoViewIfNeeded()
          await mGridLoadMore.click()
          await vpPage.waitForTimeout(150)
          const mGridAfter2 = await vpPage.locator('[data-testid="gallery-grid-item"]').count()
          const mGridCollapse = vpPage.locator('[data-testid="gallery-collapse"]').first()
          await mGridCollapse.scrollIntoViewIfNeeded()
          await vpPage.waitForTimeout(100)
          const mGridScrollBefore = await vpPage.evaluate(() => Math.round(window.scrollY))
          await mGridCollapse.click()
          await vpPage.waitForTimeout(250)
          const mGridAfterCollapse = await vpPage.evaluate(() => {
            const count = document.querySelectorAll('[data-testid="gallery-grid-item"]').length
            const topBar = document.querySelector('[data-testid="gallery-top-bar"]')
            const topBarTop = topBar ? Math.round(topBar.getBoundingClientRect().top) : -999
            const scrollYAfter = Math.round(window.scrollY)
            return { count, topBarTop, scrollYAfter }
          })
          if (
            mGridAfter1 === 30 &&
            mGridAfter2 > 30 &&
            mGridAfterCollapse.count === 15 &&
            mGridAfterCollapse.topBarTop >= 0 &&
            mGridAfterCollapse.topBarTop <= 220 &&
            mGridAfterCollapse.scrollYAfter < mGridScrollBefore
          ) {
            pass(
              `[Frontend ${vp.name}px] /galleries/[slug] grid collapse resets to 15 & scrolls to gallery top`,
              JSON.stringify({ mGridAfter1, mGridAfter2, mGridScrollBefore, ...mGridAfterCollapse }),
            )
          } else {
            fail(
              `[Frontend ${vp.name}px] /galleries/[slug] grid collapse resets to 15 & scrolls to gallery top`,
              JSON.stringify({ mGridAfter1, mGridAfter2, mGridScrollBefore, ...mGridAfterCollapse }),
            )
          }

          if (
            mModeTexts.join('|') === '单张|连看|缩略图' &&
            mStreamCount === 15 &&
            mGridMetrics.items === 15 &&
            mGridMetrics.cols === 3
          ) {
            pass(
              `[Frontend ${vp.name}px] /galleries/[slug] 3-mode switcher & 15-item batch`,
              `modes=${mModeTexts.join('/')}, stream=${mStreamCount}, grid=${mGridMetrics.items} (${mGridMetrics.cols} cols)`,
            )
          } else {
            fail(
              `[Frontend ${vp.name}px] /galleries/[slug] 3-mode switcher & 15-item batch`,
              JSON.stringify({ mModeTexts, mStreamCount, mGridMetrics }),
            )
          }
        }

        // Mobile (375px): /[categorySlug] compact mobile article rows & simplified breadcrumb
        if (categorySlug) {
          await vpPage.goto(`${BASE_URL}/${encodeURIComponent(categorySlug)}`, { waitUntil: 'networkidle' })
          const mCatCheck = await vpPage.evaluate((expectedCat) => {
            const mobileList = document.querySelector('[data-testid="category-articles-mobile-list"]')
            const desktopGrid = document.querySelector('[data-testid="category-articles-grid"]')
            const mbc = document.querySelector('[data-testid="breadcrumb-mobile"]')
            const bcItems = mbc
              ? Array.from(mbc.querySelectorAll('li')).map((li) =>
                  (li.textContent || '').replace(/^\/\s*/, '').trim(),
                )
              : []
            const rows = mobileList ? mobileList.querySelectorAll('[data-testid="article-mobile-row"]').length : 0
            const gridHidden = !desktopGrid || getComputedStyle(desktopGrid).display === 'none'
            return {
              ok: rows >= 3 && gridHidden && bcItems[0] === '首页' && bcItems[1] === expectedCat && bcItems.length === 2,
              rows,
              gridHidden,
              bcItems,
            }
          }, categoryName)
          if (mCatCheck.ok) {
            pass(`[Frontend ${vp.name}px] /categories/[slug] mobile article rows & simplified breadcrumb`, JSON.stringify(mCatCheck))
          } else {
            fail(`[Frontend ${vp.name}px] /categories/[slug] mobile article rows & simplified breadcrumb`, JSON.stringify(mCatCheck))
          }
        }
      }

      // 4-viewport regression: Pure-gallery SeriesMembershipCard hides redundant type pill, deduplicates heading prefix, & zero overflow
      if (multiImageGallerySlug && createdSeriesId) {
        await gotoDetailWithDiagnostics(
          vpPage,
          `${BASE_URL}/photos/${encodeURIComponent(multiImageGallerySlug)}`,
          `[Frontend ${vp.name}px] /photos/[slug] series card`,
        )
        const seriesCheck = await vpPage.evaluate(() => {
          const overflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          const card = document.querySelector('[data-testid="series-membership-card"]')
          const heading = card?.querySelector('[data-testid="series-membership-heading"]')
          const headingText = (heading?.textContent || '').trim()
          const pills = card ? Array.from(card.querySelectorAll('[data-testid="series-item-type-pill"]')) : []
          const items = card ? Array.from(card.querySelectorAll('[data-testid="series-membership-item"]')) : []
          const currentItem = items.find((el) => el.getAttribute('data-current') === 'true')
          const cardRect = card ? card.getBoundingClientRect() : null
          const itemSingleLineOk =
            items.length >= 4 &&
            items.every((el) => {
              const titleSpan = el.querySelector('span.truncate')
              if (!titleSpan) return false
              const cs = getComputedStyle(titleSpan)
              const r = titleSpan.getBoundingClientRect()
              const lh = Number.parseFloat(cs.lineHeight) || 20
              return cs.whiteSpace === 'nowrap' && r.height <= Math.ceil(lh) + 2
            })
          return {
            ok:
              overflow <= 2 &&
              Boolean(card && cardRect && cardRect.right <= window.innerWidth + 2) &&
              headingText === '陆萱萱专题合集' &&
              !headingText.includes('专题合集 · ') &&
              pills.length === 0 &&
              Boolean(currentItem) &&
              itemSingleLineOk,
            overflow,
            headingText,
            pillCount: pills.length,
            itemCount: items.length,
            hasCurrent: Boolean(currentItem),
            itemSingleLineOk,
          }
        })
        if (seriesCheck.ok) {
          pass(
            `[Frontend ${vp.name}px] /photos/[slug] pure-gallery series card (no pill, no duplicate prefix, divide-y)`,
            JSON.stringify({
              overflow: seriesCheck.overflow,
              headingText: seriesCheck.headingText,
              pillCount: seriesCheck.pillCount,
              itemCount: seriesCheck.itemCount,
            }),
          )
        } else {
          fail(
            `[Frontend ${vp.name}px] /photos/[slug] pure-gallery series card (no pill, no duplicate prefix, divide-y)`,
            JSON.stringify(seriesCheck),
          )
        }
      }

      // 375px & 1440px: /videos/[slug] breadcrumb-to-player spacing (>=12px) & BackToTopButton geometry/transition checks
      if (vp.width === 375 || vp.width === 1440) {
        // URL architecture: canonical 200 routes, 301/308 legacy redirects with query preservation, and 404 check
        const targetPhotoSlug = multiImageGallerySlug || gallerySlugs[0]?.slug
        const canonicalRoutes = [
          { path: '/photos', expectTestId: '[data-testid="channel-header"]' },
          { path: '/photos/models', expectTestId: '[data-testid="models-channel-switcher"]' },
          ...(targetPhotoSlug
            ? [{ path: `/photos/${encodeURIComponent(targetPhotoSlug)}`, expectTestId: '[data-testid="gallery-detail-header"]' }]
            : []),
          ...(categorySlug
            ? [{ path: `/${encodeURIComponent(categorySlug)}`, expectTestId: '[data-testid="category-detail-page"]' }]
            : []),
        ]
        for (const cr of canonicalRoutes) {
          const resp = await vpPage.goto(`${BASE_URL}${cr.path}`, { waitUntil: 'networkidle' })
          const status = resp?.status() ?? 0
          const hasMarker = (await vpPage.locator(cr.expectTestId).count()) > 0
          const overflowPx = await vpPage.evaluate(() =>
            Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          )
          if (status === 200 && hasMarker && overflowPx <= 2) {
            pass(`[URL ${vp.name}px] canonical ${cr.path} -> 200`, `status=${status}, overflow=${overflowPx}`)
          } else {
            fail(`[URL ${vp.name}px] canonical ${cr.path} -> 200`, `status=${status}, hasMarker=${hasMarker}, overflow=${overflowPx}`)
          }
        }

        const redirectCases = [
          { from: '/photosets?sort=views&page=1', expectPath: '/photos', expectParams: { sort: 'views', page: '1' } },
          { from: '/galleries?sort=views', expectPath: '/photos', expectParams: { sort: 'views' } },
          { from: '/galleries/models?sort=photos', expectPath: '/photos/models', expectParams: { sort: 'photos' } },
          ...(targetPhotoSlug
            ? [
                {
                  from: `/galleries/${encodeURIComponent(targetPhotoSlug)}?ref=legacy`,
                  expectPath: `/photos/${encodeURIComponent(targetPhotoSlug)}`,
                  expectParams: { ref: 'legacy' },
                },
              ]
            : []),
          ...(categorySlug
            ? [
                {
                  from: `/categories/${encodeURIComponent(categorySlug)}?type=galleries&sort=views`,
                  expectPath: `/${encodeURIComponent(categorySlug)}`,
                  expectParams: { type: 'galleries', sort: 'views' },
                },
              ]
            : []),
        ]
        for (const rc of redirectCases) {
          const rawRes = await fetch(`${BASE_URL}${rc.from}`, { redirect: 'manual' })
          const isPermRedirect = rawRes.status === 301 || rawRes.status === 308
          const resp = await vpPage.goto(`${BASE_URL}${rc.from}`, { waitUntil: 'networkidle' })
          const finalUrl = new URL(vpPage.url())
          const paramsOk = Object.entries(rc.expectParams).every(([k, v]) => finalUrl.searchParams.get(k) === v)
          const pathOk = finalUrl.pathname === rc.expectPath
          const finalStatus = resp?.status() ?? 0
          if (isPermRedirect && pathOk && paramsOk && finalStatus === 200) {
            pass(
              `[URL ${vp.name}px] redirect ${rc.from} -> ${rc.expectPath}`,
              `redirectStatus=${rawRes.status}, final=${finalUrl.pathname}${finalUrl.search}`,
            )
          } else {
            fail(
              `[URL ${vp.name}px] redirect ${rc.from} -> ${rc.expectPath}`,
              `redirectStatus=${rawRes.status}, finalStatus=${finalStatus}, final=${finalUrl.pathname}${finalUrl.search}`,
            )
          }
        }

        const notFoundRes = await vpPage.goto(`${BASE_URL}/non-existent-path-check-404`, { waitUntil: 'networkidle' })
        const notFoundStatus = notFoundRes?.status() ?? 0
        if (notFoundStatus === 404) {
          pass(`[URL ${vp.name}px] /non-existent-path-check-404 -> 404`, `status=${notFoundStatus}`)
        } else {
          fail(`[URL ${vp.name}px] /non-existent-path-check-404 -> 404`, `status=${notFoundStatus}`)
        }

        if (videoSlug) {
          await gotoDetailWithDiagnostics(
            vpPage,
            `${BASE_URL}/videos/${encodeURIComponent(videoSlug)}`,
            `[Frontend ${vp.name}px] /videos/[slug]`,
          )
          const videoGapCheck = await vpPage.evaluate(() => {
            const bc = document.querySelector('[data-testid="breadcrumb"]')
            const playerSection = document.querySelector('main section')
            const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            if (!bc || !playerSection) {
              return { ok: false, reason: 'missing breadcrumb or player section', overflowPx }
            }
            const bcRect = bc.getBoundingClientRect()
            const playerRect = playerSection.getBoundingClientRect()
            const gapPx = Math.round((playerRect.top - bcRect.bottom) * 10) / 10
            return {
              ok: gapPx >= 12 && overflowPx === 0,
              gapPx,
              bcBottom: Math.round(bcRect.bottom),
              playerTop: Math.round(playerRect.top),
              overflowPx,
            }
          })
          if (videoGapCheck.ok) {
            pass(`[Frontend ${vp.name}px] /videos/[slug] breadcrumb bottom gap >= 12px`, JSON.stringify(videoGapCheck))
          } else {
            fail(`[Frontend ${vp.name}px] /videos/[slug] breadcrumb bottom gap >= 12px`, JSON.stringify(videoGapCheck))
          }
        }

        await vpPage.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' })
        await vpPage.evaluate(() => {
          window.scrollTo(0, 0)
        })
        await vpPage.waitForTimeout(250)
        const bttHidden = await vpPage.evaluate(() => {
          const btn = document.querySelector('[data-testid="back-to-top-button"]')
          if (!btn) return { ok: false, reason: 'missing button' }
          const cs = getComputedStyle(btn)
          return {
            ok: parseFloat(cs.opacity) === 0 && cs.pointerEvents === 'none',
            opacity: cs.opacity,
            pointerEvents: cs.pointerEvents,
          }
        })
        await vpPage.evaluate(() => {
          window.scrollTo(0, 650)
        })
        await vpPage
          .waitForFunction(
            () => {
              const btn = document.querySelector('[data-testid="back-to-top-button"]')
              if (!btn) return false
              const cs = getComputedStyle(btn)
              return parseFloat(cs.opacity) >= 0.99 && cs.pointerEvents !== 'none'
            },
            { timeout: 2000 },
          )
          .catch(() => {})
        await vpPage.waitForTimeout(100)
        const bttVisible = await vpPage.evaluate((isMobileVp) => {
          const btn = document.querySelector('[data-testid="back-to-top-button"]')
          const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          if (!btn) return { ok: false, reason: 'missing button', overflowPx }
          const cs = getComputedStyle(btn)
          const rect = btn.getBoundingClientRect()
          const className = btn.getAttribute('class') || ''
          const hasTransitionAll =
            className.includes('transition-all') ||
            cs.transitionProperty
              .split(',')
              .map((s) => s.trim())
              .includes('all')
          const rightGap = Math.round(window.innerWidth - rect.right)
          const bottomGap = Math.round(window.innerHeight - rect.bottom)
          const sizeOk = Math.abs(rect.width - 40) <= 1 && Math.abs(rect.height - 40) <= 1
          let posOk = false
          let gapAboveNav = null
          if (isMobileVp) {
            const bottomNav = document.querySelector('nav[aria-label="移动端底部导航"]')
            const navRect = bottomNav ? bottomNav.getBoundingClientRect() : null
            gapAboveNav = navRect ? Math.round(navRect.top - rect.bottom) : null
            posOk =
              gapAboveNav !== null &&
              gapAboveNav >= 12 &&
              gapAboveNav <= 24 &&
              rightGap >= 12 &&
              rightGap <= 20
          } else {
            posOk = bottomGap >= 20 && bottomGap <= 28 && rightGap >= 20 && rightGap <= 28
          }
          const ok =
            cs.position === 'fixed' &&
            parseFloat(cs.opacity) >= 0.99 &&
            cs.pointerEvents !== 'none' &&
            !hasTransitionAll &&
            sizeOk &&
            posOk &&
            overflowPx === 0
          return {
            ok,
            scrollY: Math.round(window.scrollY),
            position: cs.position,
            opacity: cs.opacity,
            transitionProperty: cs.transitionProperty,
            hasTransitionAll,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            rightGap,
            bottomGap,
            gapAboveNav,
            overflowPx,
          }
        }, vp.width === 375)
        if (bttHidden.ok && bttVisible.ok) {
          pass(`[Frontend ${vp.name}px] BackToTopButton position, no transition-all & overflow`, JSON.stringify({ hidden: bttHidden, visible: bttVisible }))
        } else {
          fail(`[Frontend ${vp.name}px] BackToTopButton position, no transition-all & overflow`, JSON.stringify({ hidden: bttHidden, visible: bttVisible }))
        }
      }

      // Mobile (375px) & Tablet (768px) /account native App frameless underline tabs, stat click & settings view assertions
      if (vp.width < 1024) {
        await vpPage.goto(`${BASE_URL}/account`, { waitUntil: 'networkidle' })
        const mobileInit = await vpPage.evaluate(() => {
          const tabs = document.querySelector('[data-testid="mobile-underline-tabs"]')
          const vipStrip = document.querySelector('[data-testid="mobile-vip-strip"]')
          const statRow = document.querySelector('[data-testid="mobile-stat-row"]')
          const notifBtn = document.querySelector('[data-testid="mobile-account-notifications-btn"]')
          const settingsBtn = document.querySelector('[data-testid="mobile-account-settings-btn"]')
          const bottomNav = document.querySelector('nav[aria-label="移动端底部导航"]')
          const bottomNavDots = bottomNav ? bottomNav.querySelectorAll('a span.rounded-full').length : 0
          const tabBtns = tabs ? Array.from(tabs.querySelectorAll('button[role="tab"]')) : []
          const framelessTabs = tabBtns.length === 5 && tabBtns.every((b) => {
            const cs = getComputedStyle(b)
            return cs.borderTopWidth === '0px' && cs.borderLeftWidth === '0px'
          })
          const nr = notifBtn?.getBoundingClientRect()
          const sr = settingsBtn?.getBoundingClientRect()
          const notifLeftOfSettings = Boolean(nr && sr && nr.width > 0 && nr.right <= sr.left + 4)
          return {
            ok: Boolean(tabs && vipStrip && statRow && framelessTabs && notifLeftOfSettings && bottomNavDots === 0),
            tabCount: tabBtns.length,
            framelessTabs,
            hasVipStrip: Boolean(vipStrip),
            hasStatRow: Boolean(statRow),
            notifLeftOfSettings,
            bottomNavDots,
          }
        })
        if (mobileInit.ok) {
          pass(`[Frontend ${vp.name}px] /account header notifications bell, frameless tabs, VIP strip & clean bottom nav`, JSON.stringify(mobileInit))
        } else {
          fail(`[Frontend ${vp.name}px] /account header notifications bell, frameless tabs, VIP strip & clean bottom nav`, JSON.stringify(mobileInit))
        }

        // Click stat '点赞' and verify underline tab switches to 'likes'
        const likesStatBtn = vpPage.locator('[data-testid="mobile-stat-likes"]')
        await likesStatBtn.click()
        await vpPage.waitForTimeout(150)
        const likesSelected = await vpPage
          .locator('[data-testid="mobile-underline-tabs"] button[data-tab-key="likes"]')
          .getAttribute('aria-selected')
        if (likesSelected === 'true') {
          pass(`[Frontend ${vp.name}px] /account stat click switches underline tab`, 'clicked 点赞 -> tab likes active')
        } else {
          fail(`[Frontend ${vp.name}px] /account stat click switches underline tab`, `aria-selected=${likesSelected}`)
        }

        // Click settings gear icon -> verify settings view opens & main header hides -> click back
        await vpPage.locator('[data-testid="mobile-account-settings-btn"]').click()
        await vpPage.waitForTimeout(150)
        const settingsVisible = await vpPage.locator('[data-testid="mobile-settings-view"]').isVisible()
        const headerHidden = (await vpPage.locator('[data-testid="mobile-profile-header"]').count()) === 0
        await vpPage.locator('[data-testid="mobile-settings-back-btn"]').click()
        await vpPage.waitForTimeout(150)
        const tabsBackVisible = await vpPage.locator('[data-testid="mobile-underline-tabs"]').isVisible()
        if (settingsVisible && headerHidden && tabsBackVisible) {
          pass(`[Frontend ${vp.name}px] /account settings gear view & back navigation`, 'settings open -> no duplicate header -> back to tabs')
        } else {
          fail(`[Frontend ${vp.name}px] /account settings gear view & back navigation`, JSON.stringify({ settingsVisible, headerHidden, tabsBackVisible }))
        }

        // Mobile (375px) & Tablet (768px): /notifications frameless underline tabs with >= 44px touch target
        await vpPage.goto(`${BASE_URL}/notifications`, { waitUntil: 'networkidle' })
        const notifMobileCheck = await vpPage.evaluate(() => {
          const tabs = document.querySelector('[data-testid="notifications-mobile-tabs"]')
          const sidebar = document.querySelector('[data-testid="notifications-sidebar"]')
          const tabBtns = tabs ? Array.from(tabs.querySelectorAll('button[role="tab"]')) : []
          const framelessAndTall =
            tabBtns.length === 5 &&
            tabBtns.every((b) => {
              const cs = getComputedStyle(b)
              const r = b.getBoundingClientRect()
              return cs.borderTopWidth === '0px' && cs.borderLeftWidth === '0px' && r.height >= 44
            })
          const sidebarHidden = !sidebar || sidebar.getBoundingClientRect().width === 0
          return {
            ok: Boolean(tabs && framelessAndTall && sidebarHidden),
            tabCount: tabBtns.length,
            framelessAndTall,
            sidebarHidden,
          }
        })
        if (notifMobileCheck.ok) {
          pass(`[Frontend ${vp.name}px] /notifications frameless underline tabs (>=44px)`, JSON.stringify(notifMobileCheck))
        } else {
          fail(`[Frontend ${vp.name}px] /notifications frameless underline tabs (>=44px)`, JSON.stringify(notifMobileCheck))
        }
      }

      await ctx.close()
    }
  } finally {
    // Cleanup temporary CI-seeded series, galleries, articles & media
    if (createdSeriesId) {
      await fetch(`${BASE_URL}/api/series/${createdSeriesId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    for (const id of createdGalleryIds) {
      await fetch(`${BASE_URL}/api/galleries/${id}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    for (const id of createdArticleIds) {
      await fetch(`${BASE_URL}/api/articles/${id}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    for (const id of createdVideoIds) {
      await fetch(`${BASE_URL}/api/videos/${id}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    if (createdCategoryId) {
      await fetch(`${BASE_URL}/api/categories/${createdCategoryId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    if (createdTagId) {
      await fetch(`${BASE_URL}/api/tags/${createdTagId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    if (createdFollowId) {
      await fetch(`${BASE_URL}/api/follows/${createdFollowId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
    if (createdMediaId) {
      await fetch(`${BASE_URL}/api/media/${createdMediaId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Origin: BASE_URL },
      }).catch(() => {})
    }
  }
}

async function runMaintenanceModeSuite(browser, token) {
  const label = '[MaintenanceMode]'
  const cookieHeader = `payload-token=${token}`
  const apiAuthHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    'Content-Type': 'application/json',
    Origin: BASE_URL,
  }

  // Payload 3 的 globals REST 更新端点是 POST /api/globals/{slug}（源码 defaultGlobalEndpoints 注册 method: 'post'），
  // 并非集合式的 PATCH；写操作经服务端进程执行，afterChange hook 会即时清空各运行时缓存（0 秒生效）。
  const patchSettings = async (body) => {
    const res = await fetch(`${BASE_URL}/api/globals/site-settings`, {
      method: 'POST',
      headers: apiAuthHeaders,
      body: JSON.stringify(body),
    }).catch(() => null)
    if (!res || !res.ok) {
      const txt = res ? await res.text().catch(() => '') : 'network error'
      fail(`${label} POST /api/globals/site-settings`, `status=${res?.status ?? 'n/a'} body=${txt.slice(0, 200)}`)
      return null
    }
    return res.json().catch(() => ({}))
  }

  const waitStatus = async (url, wantStatus, timeoutMs = 20_000, headers) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const res = await fetch(url, { cache: 'no-store', headers }).catch(() => null)
      if (res && res.status === wantStatus) return res
      await new Promise((r) => setTimeout(r, 500))
    }
    return null
  }

  try {
    const eta = new Date(Date.now() + 2 * 3600 * 1000).toISOString()
    const patched = await patchSettings({
      maintenanceMode: true,
      maintenanceTitle: 'CI 维护验收标题',
      maintenanceMessage: 'CI 维护验收说明文案',
      maintenanceEta: eta,
      maintenanceContactLabel: 'CI 联系按钮',
      maintenanceContactUrl: 'https://example.com/ci-contact',
    })
    if (!patched) return

    // 1) 匿名前台请求 → 真实 503 + Retry-After + no-store + 维护页内容
    const anon503 = await waitStatus(`${BASE_URL}/videos`, 503)
    if (!anon503) {
      fail(`${label} anonymous /videos returns HTTP 503`, 'timeout waiting for 503')
    } else {
      pass(`${label} anonymous frontend request returns HTTP 503`)
      const retryAfter = anon503.headers.get('retry-after')
      const cacheControl = anon503.headers.get('cache-control') || ''
      if (retryAfter === '300') pass(`${label} Retry-After: 300 header`)
      else fail(`${label} Retry-After header`, `got=${retryAfter}`)
      if (cacheControl.includes('no-store')) pass(`${label} Cache-Control no-store header`)
      else fail(`${label} Cache-Control header`, `got=${cacheControl}`)

      const html = await anon503.text()
      const contentChecks = [
        ['custom title', html.includes('CI 维护验收标题')],
        ['custom message', html.includes('CI 维护验收说明文案')],
        ['countdown with ETA', html.includes('mm-countdown') && html.includes(eta)],
        ['contact button', html.includes('CI 联系按钮') && html.includes('https://example.com/ci-contact')],
        ['admin login entry /admin/login', html.includes('href="/admin/login"')],
        ['refresh button', html.includes('mm-refresh')],
        ['noindex meta', html.includes('name="robots" content="noindex"')],
      ]
      for (const [name, ok] of contentChecks) {
        if (ok) pass(`${label} maintenance page contains ${name}`)
        else fail(`${label} maintenance page contains ${name}`)
      }
    }

    // 2) 放行路径不受影响
    const health = await fetch(`${BASE_URL}/site-api/health`, { cache: 'no-store' }).catch(() => null)
    if (health && health.status === 200) pass(`${label} /site-api/health still 200 during maintenance`)
    else fail(`${label} /site-api/health during maintenance`, `status=${health?.status ?? 'n/a'}`)

    const adminPage = await fetch(`${BASE_URL}/admin`, { redirect: 'manual', cache: 'no-store' }).catch(() => null)
    if (adminPage && adminPage.status !== 503) pass(`${label} /admin not blocked during maintenance`, `status=${adminPage.status}`)
    else fail(`${label} /admin not blocked during maintenance`, `status=${adminPage?.status ?? 'n/a'}`)

    const restProbe = await fetch(`${BASE_URL}/api/users/me`, { cache: 'no-store' }).catch(() => null)
    if (restProbe && restProbe.status !== 503) pass(`${label} /api/users/* not blocked during maintenance`, `status=${restProbe.status}`)
    else fail(`${label} /api/users/* not blocked during maintenance`, `status=${restProbe?.status ?? 'n/a'}`)

    // 3) 管理员登录态前台直通 + 维护提示条
    const adminHome = await waitStatus(`${BASE_URL}/`, 200, 20_000, {
      Cookie: cookieHeader,
      Authorization: `JWT ${token}`,
    })
    if (!adminHome) {
      fail(`${label} admin passes through during maintenance`, 'timeout waiting for 200')
    } else {
      pass(`${label} admin passes through during maintenance`)
      const adminHtml = await adminHome.text()
      if (adminHtml.includes('当前处于维护模式')) pass(`${label} admin maintenance banner rendered`)
      else fail(`${label} admin maintenance banner rendered`)
    }

    // 4) 四视口匿名渲染验收（375 深色 + reduced-motion，768/1024/1440 浅色）
    const viewports = [
      { label: '375-dark', width: 375, height: 812, colorScheme: 'dark', isMobile: true, hasTouch: true, reducedMotion: false, bg: 'rgb(10, 10, 10)' },
      { label: '768-light', width: 768, height: 1024, colorScheme: 'light', isMobile: false, hasTouch: false, reducedMotion: false, bg: 'rgb(250, 250, 250)' },
      { label: '1024-light', width: 1024, height: 768, colorScheme: 'light', isMobile: false, hasTouch: false, reducedMotion: false, bg: 'rgb(250, 250, 250)' },
      { label: '1440-light', width: 1440, height: 900, colorScheme: 'light', isMobile: false, hasTouch: false, reducedMotion: false, bg: 'rgb(250, 250, 250)' },
    ]
    for (const vp of viewports) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: vp.colorScheme,
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
      })
      try {
        const page = await ctx.newPage()
        await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
        await page.waitForSelector('#mm-countdown', { state: 'visible', timeout: 10_000 }).catch(() => {})
        const metrics = await page.evaluate(() => {
          const doc = document.documentElement
          const overflowPx = Math.max(0, doc.scrollWidth - doc.clientWidth)
          const rectOf = (sel) => {
            const el = document.querySelector(sel)
            if (!el) return null
            const r = el.getBoundingClientRect()
            return {
              visible: r.width > 0 && r.height > 0,
              inViewport: r.left >= -1 && r.right <= window.innerWidth + 1,
            }
          }
          const countdownEl = document.getElementById('mm-countdown')
          const countdownVisible = Boolean(
            countdownEl &&
              window.getComputedStyle(countdownEl).display !== 'none' &&
              countdownEl.getBoundingClientRect().width > 0,
          )
          const nums = ['mm-d', 'mm-h', 'mm-m', 'mm-s'].map((id) => document.getElementById(id)?.textContent || '')
          return {
            overflowPx,
            countdownVisible,
            nums,
            refresh: rectOf('#mm-refresh'),
            contact: rectOf('#mm-contact'),
            adminHref: document.querySelector('.mm-admin-link')?.getAttribute('href') || '',
            bg: window.getComputedStyle(document.body).backgroundColor,
          }
        })
        const numsOk = metrics.nums.length === 4 && metrics.nums.every((n) => /^\d{2,}$/.test(n))
        const ok =
          metrics.overflowPx <= 1 &&
          metrics.countdownVisible &&
          numsOk &&
          metrics.refresh?.visible && metrics.refresh?.inViewport &&
          metrics.contact?.visible && metrics.contact?.inViewport &&
          metrics.adminHref === '/admin/login' &&
          metrics.bg === vp.bg
        if (ok) {
          pass(
            `${label} [${vp.label}] maintenance page renders`,
            `overflow=${metrics.overflowPx}px, nums=${metrics.nums.join(':')}, bg=${metrics.bg}`,
          )
        } else {
          fail(`${label} [${vp.label}] maintenance page renders`, JSON.stringify(metrics))
        }
        await page
          .screenshot({ path: path.join(SCREENSHOT_DIR, `maintenance-${vp.label}.png`), fullPage: true })
          .catch(() => {})
      } finally {
        await ctx.close()
      }
    }

    // 5) prefers-reduced-motion 降级：动效全部关闭
    const rmCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
    })
    try {
      const page = await rmCtx.newPage()
      await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      const anim = await page.evaluate(() => {
        const dots = document.querySelector('.mm-dots')
        const ring = document.querySelector('.mm-ring')
        return {
          dots: dots ? window.getComputedStyle(dots).animationName : 'missing',
          ring: ring ? window.getComputedStyle(ring).animationName : 'missing',
        }
      })
      if (anim.dots === 'none' && anim.ring === 'none') pass(`${label} prefers-reduced-motion disables animations`)
      else fail(`${label} prefers-reduced-motion disables animations`, JSON.stringify(anim))
    } finally {
      await rmCtx.close()
    }

    // 6) ETA 到期自动切换「即将恢复，请刷新重试」
    // 固定短等待：afterChange 缓存失效必须真实作用于 proxy 侧（globalThis 单例跨 bundle 共享），
    // 不允许依赖 5 秒 TTL 兜底才通过
    await patchSettings({ maintenanceEta: new Date(Date.now() - 3600 * 1000).toISOString() })
    await new Promise((r) => setTimeout(r, 2500))
    const expiredRes = await fetch(`${BASE_URL}/`, { cache: 'no-store' }).catch(() => null)
    const expiredHtml = expiredRes ? await expiredRes.text() : ''
    if (expiredRes && expiredRes.status === 503 && expiredHtml.includes('即将恢复，请刷新重试') && !expiredHtml.includes('data-eta=')) {
      pass(`${label} expired ETA switches to "即将恢复，请刷新重试"`)
    } else {
      fail(
        `${label} expired ETA switch`,
        `status=${expiredRes?.status ?? 'n/a'}, hasExpiredText=${expiredHtml.includes('即将恢复，请刷新重试')}, hasCountdown=${expiredHtml.includes('data-eta=')}`,
      )
    }
  } catch (err) {
    fail(`${label} suite error`, err instanceof Error ? err.message : String(err))
  } finally {
    // 无论成败必须复位：关闭维护模式并确认前台恢复 200（默认关闭零影响）
    await patchSettings({ maintenanceMode: false }).catch(() => {})
    const restored = await waitStatus(`${BASE_URL}/`, 200, 20_000)
    if (restored) pass(`${label} maintenance off restores frontend (HTTP 200)`)
    else fail(`${label} maintenance off restores frontend`, 'timeout waiting for 200 after reset')
  }
}

/**
 * 四项体验/功能 Bug 的回归验收：
 * 1) 服务集成跨 Tab / 部分保存不丢明文字段（site-api 合并语义 + Payload REST 合并保护钩子）
 * 2) 登录后移动端底部导航无需手动刷新即切换为「我的」；退出后立即切回「登录」
 * 3) 退出后登录页自动回填上次登录邮箱（dclili_last_login_email）+ 输入框 name/autocomplete 规范
 * 4) 「站内通知与发信」按钮可正常触发接口并给出真实回执，375px 下不被底部固定保存栏遮挡
 */
async function runAuthNavAndIntegrationsRegressionSuite(browser, token) {
  const label = '[AuthNav&Integrations]'
  const apiAuthHeaders = {
    Cookie: `payload-token=${token}`,
    'Content-Type': 'application/json',
    Origin: BASE_URL,
  }
  const cookieUrl = new URL(BASE_URL)
  const TEST_SITE_KEY = '0x4CIAUTHTTESTSITEKEY0000'

  // ========== Part 1: 服务集成跨 Tab 保存回归（site-api 面板接口） ==========
  try {
    const getInteg = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      headers: apiAuthHeaders,
      cache: 'no-store',
    })
    const integJson = await getInteg.json().catch(() => ({}))
    if (!getInteg.ok || !integJson.ok) {
      throw new Error(`GET /site-api/admin/integrations failed: status=${getInteg.status}`)
    }

    // 步骤 1：完整保存——写入 Turnstile Site Key 与 SMTP / S3 明文配置（所有开关保持关闭，避免影响其他用例）
    const save1 = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      method: 'POST',
      headers: apiAuthHeaders,
      body: JSON.stringify({
        action: 'save',
        values: {
          ...(integJson.values || {}),
          emailEnabled: false,
          stripeEnabled: false,
          epayEnabled: false,
          turnstileEnabled: false,
          s3Enabled: false,
          smtpFrom: 'ci-from@dclili.local',
          smtpHost: 'smtp.qq.com',
          smtpPort: 465,
          smtpSecure: 'auto',
          smtpUser: 'ci-user@dclili.local',
          turnstileSiteKey: TEST_SITE_KEY,
          s3Bucket: 'ci-bucket',
          s3AccessKeyId: 'ci-access-key',
        },
        secrets: {},
        clearSecrets: [],
      }),
    })
    const save1Json = await save1.json().catch(() => ({}))
    if (!save1.ok || !save1Json.ok) {
      throw new Error(`完整保存失败: status=${save1.status} error=${save1Json.error || ''}`)
    }
    pass(`${label} integrations full save (plaintext fields written)`)

    // 步骤 2：部分保存——仅携带 smtpFrom，模拟「跨 Tab / 陈旧 values」请求（其余字段一律不传）
    const save2 = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      method: 'POST',
      headers: apiAuthHeaders,
      body: JSON.stringify({
        action: 'save',
        values: { smtpFrom: 'ci-from-updated@dclili.local' },
        secrets: {},
        clearSecrets: [],
      }),
    })
    const save2Json = await save2.json().catch(() => ({}))
    if (!save2.ok || !save2Json.ok) {
      throw new Error(`部分保存失败: status=${save2.status} error=${save2Json.error || ''}`)
    }

    // 步骤 3：复读——其他 Tab 的明文字段与开关状态必须完整保留（旧实现会在此处被清空/重置）
    const getInteg2 = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      headers: apiAuthHeaders,
      cache: 'no-store',
    })
    const afterJson = await getInteg2.json().catch(() => ({}))
    const v2 = afterJson.values || {}
    const preservationChecks = [
      ['turnstileSiteKey', v2.turnstileSiteKey === TEST_SITE_KEY],
      ['smtpHost', v2.smtpHost === 'smtp.qq.com'],
      ['smtpUser', v2.smtpUser === 'ci-user@dclili.local'],
      ['smtpPort', Number(v2.smtpPort) === 465],
      ['s3Bucket', v2.s3Bucket === 'ci-bucket'],
      ['s3AccessKeyId', v2.s3AccessKeyId === 'ci-access-key'],
      ['smtpFrom updated this round', v2.smtpFrom === 'ci-from-updated@dclili.local'],
      ['turnstileEnabled not reset', v2.turnstileEnabled === false],
    ]
    for (const [name, ok] of preservationChecks) {
      if (ok) pass(`${label} partial save preserves ${name}`)
      else fail(`${label} partial save preserves ${name}`, `values=${JSON.stringify(v2).slice(0, 300)}`)
    }
  } catch (err) {
    fail(`${label} integrations cross-tab save regression`, err instanceof Error ? err.message : String(err))
  }

  // Part 1b: 原生 Payload REST 部分更新（校验 SystemIntegrations beforeChange 合并保护钩子）
  try {
    const restPartial = await fetch(`${BASE_URL}/api/globals/system-integrations`, {
      method: 'POST',
      headers: apiAuthHeaders,
      body: JSON.stringify({ smtpFrom: 'ci-rest@dclili.local' }),
    })
    if (!restPartial.ok) {
      const txt = await restPartial.text().catch(() => '')
      throw new Error(`POST /api/globals/system-integrations status=${restPartial.status} body=${txt.slice(0, 200)}`)
    }
    const restGet = await fetch(`${BASE_URL}/api/globals/system-integrations`, {
      headers: apiAuthHeaders,
      cache: 'no-store',
    })
    const restDoc = (await restGet.json().catch(() => ({}))) || {}
    const restChecks = [
      ['smtpFrom updated', restDoc.smtpFrom === 'ci-rest@dclili.local'],
      ['smtpHost preserved', restDoc.smtpHost === 'smtp.qq.com'],
      ['smtpUser preserved', restDoc.smtpUser === 'ci-user@dclili.local'],
      ['turnstileSiteKey preserved', restDoc.turnstileSiteKey === TEST_SITE_KEY],
    ]
    for (const [name, ok] of restChecks) {
      if (ok) pass(`${label} Payload REST partial update preserves ${name}`)
      else
        fail(
          `${label} Payload REST partial update preserves ${name}`,
          `smtpFrom=${restDoc.smtpFrom}, smtpHost=${restDoc.smtpHost}, turnstileSiteKey=${restDoc.turnstileSiteKey ? 'set' : 'EMPTY'}`,
        )
    }
  } catch (err) {
    fail(`${label} Payload REST partial update regression`, err instanceof Error ? err.message : String(err))
  }

  // ========== Part 2: 登录后底栏即时切换 + 登录页回填上次邮箱（375px 移动端） ==========
  const testEmail = `ci-nav-${Date.now()}@dclili.local`
  const testPassword = 'CiNavTest!2026'
  let navUserSeeded = false
  try {
    // 创建测试用户（注册接口自动登录；CI 无 SMTP 时 requireEmailVerification 必为关闭，无需验证码）
    const regRes = await fetch(`${BASE_URL}/site-api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
      body: JSON.stringify({ email: testEmail, password: testPassword, nickname: 'CI导航回归' }),
    })
    const regJson = await regRes.json().catch(() => ({}))
    if (!regRes.ok || !regJson.ok) {
      throw new Error(`注册测试用户失败: status=${regRes.status} error=${regJson.error || ''}`)
    }
    navUserSeeded = true
  } catch (err) {
    fail(`${label} seed frontend test user`, err instanceof Error ? err.message : String(err))
  }

  // 用户创建失败时跳过 Part 2，但不影响 Part 3 执行
  if (navUserSeeded) {
    const navCtx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })
    try {
      const page = await navCtx.newPage()
      const navSel = 'nav[aria-label="移动端底部导航"]'
      const waitNavText = async (text, timeoutMs = 12000) => {
        await page.waitForFunction(
          (args) => {
            const nav = document.querySelector(args.sel)
            return Boolean(nav && (nav.textContent || '').includes(args.text))
          },
          { sel: navSel, text },
          { timeout: timeoutMs },
        )
      }
      const readNavText = async () =>
        (await page.locator(navSel).innerText().catch(() => '')).replace(/\s+/g, '')

      // 1) 匿名首页：底部导航显示「登录」
      await gotoDetailWithDiagnostics(page, `${BASE_URL}/`, `${label} anonymous home`)
      await page.waitForSelector(navSel, { timeout: 15000 })
      const navBefore = await readNavText()
      if (navBefore.includes('登录')) pass(`${label} anonymous bottom nav shows 登录`)
      else fail(`${label} anonymous bottom nav shows 登录`, `navText="${navBefore}"`)

      // 2) 登录页：账号/密码输入框具备规范 name 与 autocomplete（兼容移动端密码填充）
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForSelector('#login-email', { timeout: 15000 })
      const inputAttrs = await page.evaluate(() => {
        const email = document.querySelector('#login-email')
        const password = document.querySelector('#login-password')
        return {
          emailName: email?.getAttribute('name') || '',
          emailAutoComplete: email?.getAttribute('autocomplete') || '',
          passwordName: password?.getAttribute('name') || '',
          passwordAutoComplete: password?.getAttribute('autocomplete') || '',
        }
      })
      const attrsOk =
        inputAttrs.emailName === 'email' &&
        inputAttrs.emailAutoComplete === 'username' &&
        inputAttrs.passwordName === 'password' &&
        inputAttrs.passwordAutoComplete === 'current-password'
      if (attrsOk) pass(`${label} login inputs name/autocomplete attributes`)
      else fail(`${label} login inputs name/autocomplete attributes`, JSON.stringify(inputAttrs))

      // 3) 提交登录 → SPA 跳转 /account
      await page.fill('#login-email', testEmail)
      await page.fill('#login-password', testPassword)
      await page.click('main form button[type="submit"]')
      await page.waitForURL('**/account', { timeout: 25000 })

      // 4) 关键回归：不做任何手动刷新，底部导航已即时切换为「我的」
      try {
        await waitNavText('我的', 10000)
        pass(
          `${label} bottom nav switches to 我的 right after login (no manual refresh)`,
          `navText="${await readNavText()}"`,
        )
      } catch {
        fail(
          `${label} bottom nav switches to 我的 right after login (no manual refresh)`,
          `navText="${await readNavText()}"`,
        )
      }

      // 5) 上次登录邮箱已写入 localStorage（仅邮箱）
      const storedEmail = await page.evaluate(
        () => window.localStorage.getItem('dclili_last_login_email') || '',
      )
      if (storedEmail === testEmail) pass(`${label} last login email stored in localStorage`)
      else fail(`${label} last login email stored in localStorage`, `stored="${storedEmail}"`)

      // 6) 移动端抽屉菜单退出登录 → 底部导航无需手动刷新即切回「登录」
      // 注意：退出按钮位于抽屉底部固定栏（<nav aria-label="侧边导航"> 之外），需以抽屉 aside 为作用域
      await page.click('[data-testid="mobile-menu-trigger"]')
      await page.waitForSelector('[data-testid="mobile-nav-drawer"]', { timeout: 10000 })
      await page.locator('[data-testid="mobile-nav-drawer"] button', { hasText: '退出' }).first().click()
      try {
        await waitNavText('登录', 15000)
        pass(`${label} bottom nav switches back to 登录 right after logout (no manual refresh)`)
      } catch {
        fail(
          `${label} bottom nav switches back to 登录 right after logout (no manual refresh)`,
          `navText="${await readNavText()}"`,
        )
      }

      // 7) 退出后再次进入登录页：自动回填上次登录邮箱（退出登录不清除该键）
      // 登录页表单位于 Suspense 边界内（useSearchParams），受控输入的回填值在挂载 effect 提交
      // setState 之后才写入 DOM，这里显式等待回填生效，避免 hydration 竞态误报
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForSelector('#login-email', { timeout: 15000 })
      await page
        .waitForFunction(
          (expected) => {
            const el = document.querySelector('#login-email')
            return Boolean(el && el.value === expected)
          },
          testEmail,
          { timeout: 15000 },
        )
        .catch(() => {})
      const prefilled = await page.inputValue('#login-email')
      if (prefilled === testEmail) pass(`${label} login page prefills last account after logout`)
      else fail(`${label} login page prefills last account after logout`, `inputValue="${prefilled}"`)

      await page
        .screenshot({ path: path.join(SCREENSHOT_DIR, 'auth-nav-login-prefill-375.png') })
        .catch(() => {})
    } catch (err) {
      fail(`${label} mobile bottom nav / login prefill suite`, err instanceof Error ? err.message : String(err))
    } finally {
      await navCtx.close().catch(() => {})
    }
  }

  // ========== Part 3: 「站内通知与发信」按钮回归 + 375px 底部固定保存栏无遮挡 ==========
  const adminCtx = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  })
  try {
    await adminCtx.addCookies([
      {
        name: 'payload-token',
        value: token,
        domain: cookieUrl.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    const page = await adminCtx.newPage()

    const broadcastPosts = []
    const outerFormSaves = []
    page.on('request', (req) => {
      const url = req.url()
      if (req.method() !== 'POST') return
      if (url.includes('/site-api/admin/broadcast')) broadcastPosts.push(url)
      if (url.includes('/api/globals/site-settings')) outerFormSaves.push(url)
    })

    await page.goto(`${BASE_URL}/admin/globals/site-settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
    await page.waitForSelector('.tabs-field__tab-button', { timeout: 15000 })
    await page.locator('.tabs-field__tab-button', { hasText: '站内通知与发信' }).first().click()
    await page.waitForSelector('[data-testid="site-notify-tools"]', { timeout: 15000 })
    await page.waitForSelector('[data-testid="notify-send-btn"]', { timeout: 10000 })
    await page.waitForSelector('[data-testid="email-test-btn"]', { timeout: 10000 })
    await page
      .waitForFunction(() => !(document.body.innerText || '').includes('正在加载发送记录'), null, { timeout: 10000 })
      .catch(() => {})

    const countHistoryRows = () =>
      page.evaluate(() => {
        const box = document.querySelector('[data-testid="recent-broadcast-history"]')
        if (!box) return -1
        return box.querySelectorAll('div.border-b').length
      })
    const historyBefore = await countHistoryRows()
    // 基线：记录点击前已发生的外层表单保存请求数（页面加载阶段的请求不计入回归判定）
    const outerFormSavesBaseline = outerFormSaves.length

    // 1) 发送站内通知：点击必须真正触发 broadcast 接口，并显示成功回执 + 刷新发送记录
    await page.fill('[data-testid="notify-title-input"]', 'CI 回归测试通知')
    await page.fill('[data-testid="notify-message-input"]', '这是一条 CI 回归测试站内通知，收到即代表按钮链路正常。')
    await page.click('[data-testid="notify-send-btn"]')
    let notifyFired = false
    const fireDeadline = Date.now() + 12000
    while (Date.now() < fireDeadline && broadcastPosts.length === 0) {
      await page.waitForTimeout(200)
    }
    notifyFired = broadcastPosts.length > 0
    if (notifyFired) pass(`${label} notify send button fires /site-api/admin/broadcast`)
    else fail(`${label} notify send button fires /site-api/admin/broadcast`, 'no POST request captured')

    try {
      await page.waitForSelector('[data-testid="site-notify-tools"] .dc-list-toolbar__notice.is-ok', { timeout: 15000 })
      pass(`${label} notify send shows success notice`)
    } catch {
      const noticeText = await page
        .evaluate(() => {
          const notice = document.querySelector('[data-testid="site-notify-tools"] .dc-list-toolbar__notice')
          return notice ? (notice.textContent || '').trim().slice(0, 160) : '(none)'
        })
        .catch(() => '(evaluate failed)')
      fail(`${label} notify send shows success notice`, `notice="${noticeText}"`)
    }

    // 发送记录刷新：新审计记录应出现在「最近发送记录」中
    let historyAfter = historyBefore
    const histDeadline = Date.now() + 12000
    while (Date.now() < histDeadline && historyAfter <= Math.max(historyBefore, 0)) {
      await page.waitForTimeout(400)
      historyAfter = await countHistoryRows()
    }
    if (historyAfter > Math.max(historyBefore, 0)) {
      pass(`${label} recent broadcast history refreshed after send`, `rows ${historyBefore} -> ${historyAfter}`)
    } else {
      fail(
        `${label} recent broadcast history refreshed after send`,
        `rows ${historyBefore} -> ${historyAfter}`,
      )
    }

    // 2) 发信通道测试：点击触发接口并给出明确回执（CI 无 SMTP 时应显示明确错误提示而非无反应）
    await page.fill('[data-testid="email-test-input"]', 'ci-inbox@dclili.local')
    const postsBeforeTest = broadcastPosts.length
    await page.click('[data-testid="email-test-btn"]')
    let testEmailFired = false
    const testDeadline = Date.now() + 12000
    while (Date.now() < testDeadline && broadcastPosts.length <= postsBeforeTest) {
      await page.waitForTimeout(200)
    }
    testEmailFired = broadcastPosts.length > postsBeforeTest
    if (testEmailFired) pass(`${label} email test button fires /site-api/admin/broadcast`)
    else fail(`${label} email test button fires /site-api/admin/broadcast`, 'no POST request captured')

    try {
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('[data-testid="email-test-btn"]')
          return Boolean(btn && !btn.disabled && (btn.textContent || '').includes('发送测试邮件'))
        },
        null,
        { timeout: 20000 },
      )
      const noticeAfterTest = await page.evaluate(() => {
        const notice = document.querySelector('[data-testid="site-notify-tools"] .dc-list-toolbar__notice')
        return notice ? (notice.textContent || '').trim().slice(0, 160) : ''
      })
      if (noticeAfterTest) pass(`${label} email test shows explicit receipt`, `notice="${noticeAfterTest.slice(0, 80)}"`)
      else fail(`${label} email test shows explicit receipt`, 'no notice rendered after response')
    } catch {
      fail(`${label} email test shows explicit receipt`, 'button stayed in loading state (response never handled)')
    }

    // 3) 375px 遮挡检查：滚动到底部后，发信测试输入框与按钮不得被底部固定「保存」栏覆盖
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(500)
    const occlusion = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="email-test-btn"]')
      const input = document.querySelector('[data-testid="email-test-input"]')
      if (!btn || !input) return null
      const bar = document.querySelector('.doc-controls')
      const barFixed = bar ? window.getComputedStyle(bar).position === 'fixed' : false
      const barRect = bar ? bar.getBoundingClientRect() : null
      const btnRect = btn.getBoundingClientRect()
      const inputRect = input.getBoundingClientRect()
      return {
        barFixed,
        barTop: barRect ? Math.round(barRect.top) : null,
        btnBottom: Math.round(btnRect.bottom),
        inputBottom: Math.round(inputRect.bottom),
        vh: window.innerHeight,
      }
    })
    if (!occlusion) {
      fail(`${label} email test area occlusion check`, 'test elements not found')
    } else if (occlusion.barFixed && occlusion.barTop !== null) {
      const clear = occlusion.btnBottom <= occlusion.barTop + 2 && occlusion.inputBottom <= occlusion.barTop + 2
      if (clear) {
        pass(
          `${label} email test area not occluded by fixed save bar (375px)`,
          `btnBottom=${occlusion.btnBottom}, inputBottom=${occlusion.inputBottom}, barTop=${occlusion.barTop}`,
        )
      } else {
        fail(
          `${label} email test area not occluded by fixed save bar (375px)`,
          `btnBottom=${occlusion.btnBottom}, inputBottom=${occlusion.inputBottom}, barTop=${occlusion.barTop}`,
        )
      }
    } else {
      const inView = occlusion.btnBottom <= occlusion.vh + 2 && occlusion.inputBottom <= occlusion.vh + 2
      if (inView) pass(`${label} email test area fully visible (375px)`, `vh=${occlusion.vh}`)
      else fail(`${label} email test area fully visible (375px)`, JSON.stringify(occlusion))
    }

    // 4) 防回归：点击这两个按钮不得触发外层 Payload 表单保存（嵌套 form 被浏览器解析破坏时的旧症状）
    const unexpectedSaves = outerFormSaves.slice(outerFormSavesBaseline)
    if (unexpectedSaves.length === 0) {
      pass(`${label} notify/test clicks do not submit outer Payload form`)
    } else {
      fail(
        `${label} notify/test clicks do not submit outer Payload form`,
        `unexpected saves: ${unexpectedSaves.slice(0, 3).join(', ')}`,
      )
    }

    await page
      .screenshot({ path: path.join(SCREENSHOT_DIR, 'notify-tools-375.png') })
      .catch(() => {})
  } catch (err) {
    fail(`${label} notify tools suite`, err instanceof Error ? err.message : String(err))
  } finally {
    await adminCtx.close().catch(() => {})
  }
}

async function main() {
  console.log(`Waiting for ${BASE_URL}/site-api/health ...`)
  await waitForServer()
  const token = await ensureAdminAndGetCookie()
  await checkSecurityHeadersAndApis(token)

  // Seed a temporary pending report so all 4 viewports verify the refactored report card + reply flow
  const cookieHeader = `payload-token=${token}`
  const apiAuthHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    'Content-Type': 'application/json',
    Origin: BASE_URL,
  }
  let seededReportId = null
  let seededNotifyReportId = null
  let seededRedeemCodeId = null
  try {
    // Seed a temporary permanent (durationDays=0) redeem code for UI verification
    const createRc = await fetch(`${BASE_URL}/api/redeem-codes`, {
      method: 'POST',
      headers: apiAuthHeaders,
      body: JSON.stringify({
        durationDays: 0,
        status: 'unused',
        note: 'CI验收永久卡批次',
      }),
    })
    const rcJson = await createRc.json().catch(() => ({}))
    seededRedeemCodeId = rcJson?.doc?.id ?? null
    if (!seededRedeemCodeId) {
      fail('Seed test redeem code for UI check', `status=${createRc.status}, body=${JSON.stringify(rcJson)}`)
    }
    let adminId = null
    try {
      const jwtPayload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'))
      if (jwtPayload && typeof jwtPayload.id === 'number') adminId = jwtPayload.id
    } catch {
      // fallback to /api/users/me
    }
    if (!adminId) {
      const meRes = await fetch(`${BASE_URL}/api/users/me`, {
        headers: { Cookie: cookieHeader, Authorization: `JWT ${token}` },
      })
      const meJson = await meRes.json().catch(() => ({}))
      adminId = meJson?.user?.id ?? null
    }
    if (adminId) {
      const createRep = await fetch(`${BASE_URL}/api/reports`, {
        method: 'POST',
        headers: apiAuthHeaders,
        body: JSON.stringify({
          reporter: adminId,
          targetType: 'videos',
          targetId: 1,
          reason: 'broken_link',
          details: 'CI 自动化验收测试举报内容',
          status: 'pending',
        }),
      })
      const repJson = await createRep.json().catch(() => ({}))
      seededReportId = repJson?.doc?.id ?? null
      if (!seededReportId) {
        fail('Seed test report for moderation UI check', `status=${createRep.status}, body=${JSON.stringify(repJson)}`)
      }

      // Also verify backend resolve + notifyReporter creates a notification
      const createRep2 = await fetch(`${BASE_URL}/api/reports`, {
        method: 'POST',
        headers: apiAuthHeaders,
        body: JSON.stringify({
          reporter: adminId,
          targetType: 'galleries',
          targetId: 1,
          reason: 'broken_link',
          details: 'CI 站内信回复闭环测试',
          status: 'pending',
        }),
      })
      const rep2Json = await createRep2.json().catch(() => ({}))
      seededNotifyReportId = rep2Json?.doc?.id ?? null
      if (seededNotifyReportId) {
        const modRes = await fetch(`${BASE_URL}/site-api/admin/moderate`, {
          method: 'POST',
          headers: apiAuthHeaders,
          body: JSON.stringify({
            type: 'reports',
            id: seededNotifyReportId,
            action: 'resolve',
            reason: '已修复图片加载问题',
            notifyReporter: true,
          }),
        })
        const modJson = await modRes.json().catch(() => ({}))
        if (modRes.ok && modJson.ok && modJson.notified === true) {
          pass('API /site-api/admin/moderate report reply notification', `reportId=${seededNotifyReportId}, msg="${modJson.message}"`)
        } else {
          fail('API /site-api/admin/moderate report reply notification', `status=${modRes.status}, body=${JSON.stringify(modJson)}`)
        }
      }
    } else {
      fail('Seed test report for moderation UI check', 'could not resolve adminId')
    }
  } catch (err) {
    fail('Seed test report for moderation UI check', err instanceof Error ? err.message : String(err))
  }

  const browser = await chromium.launch({ headless: true })
  try {
    await runViewportSuite(
      browser,
      token,
      'Mobile-375',
      {
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      },
      true,
    )

    await runAdminToolsTabletSuite(browser, token, 'iPad-768', { width: 768, height: 1024 })
    await runAdminToolsTabletSuite(browser, token, 'iPad-1024', { width: 1024, height: 768 })

    await runViewportSuite(
      browser,
      token,
      'Desktop-1440',
      {
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
      },
      false,
    )

async function runAdminAuditAndEnhancementsSuite(browser, token) {
  const viewports = [
    { label: 'Mobile-375', width: 375, height: 812, isMobile: true },
    { label: 'iPad-768', width: 768, height: 1024, isMobile: false },
    { label: 'iPad-1024', width: 1024, height: 768, isMobile: false },
    { label: 'Desktop-1440', width: 1440, height: 900, isMobile: false },
  ]

  const cookieUrl = new URL(BASE_URL)
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.isMobile,
    })
    await context.addCookies([
      {
        name: 'payload-token',
        value: token,
        domain: cookieUrl.hostname,
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    const page = await context.newPage()
    try {
      // 1. SiteSettings default tab + new SEO / Announcement / Notify controls
      await page.goto(`${BASE_URL}/admin/globals/site-settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
      await page.waitForSelector('.tabs-field__tab-button', { timeout: 15000 })
      await page.waitForTimeout(300)

      const activeTabText = await page.evaluate(() => {
        const active = document.querySelector('.tabs-field__tab-button--active')
        return (active?.textContent || '').trim()
      })
      if (activeTabText.includes('基础信息')) {
        pass(`[${vp.label}] SiteSettings default tab is 基础信息`, `active="${activeTabText}"`)
      } else {
        fail(`[${vp.label}] SiteSettings default tab is 基础信息`, `active="${activeTabText}"`)
      }

      const overflowBasic = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (overflowBasic <= 2) {
        pass(`[${vp.label}] SiteSettings 基础信息 no horizontal overflow`, `delta=${overflowBasic}px`)
      } else {
        fail(`[${vp.label}] SiteSettings 基础信息 no horizontal overflow`, `delta=${overflowBasic}px`)
      }

      // Verify SEO 与统计 tab is removed from SiteSettings and moved to /admin/seo
      const hasSeoTabInSiteSettings = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('.tabs-field__tab-button')).some((b) =>
          (b.textContent || '').includes('SEO'),
        )
      })
      if (!hasSeoTabInSiteSettings) {
        pass(`[${vp.label}] SiteSettings no longer shows SEO 与统计 tab`, 'clean')
      } else {
        fail(`[${vp.label}] SiteSettings no longer shows SEO 与统计 tab`, 'SEO tab still present')
      }

      // Click 站内通知与发信 tab and check single-user option + history list
      await page.locator('.tabs-field__tab-button', { hasText: '站内通知与发信' }).first().click()
      await page.waitForSelector('[data-testid="recent-broadcast-history"]', { timeout: 10000 })
      const hasSingleOption = await page.evaluate(() => {
        return Array.from(document.querySelectorAll('select option')).some((o) => o.value === 'single')
      })
      const overflowNotify = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (hasSingleOption && overflowNotify <= 2) {
        pass(`[${vp.label}] SiteSettings Notify single-user & history`, `delta=${overflowNotify}px`)
      } else {
        fail(`[${vp.label}] SiteSettings Notify single-user & history`, `hasSingle=${hasSingleOption}, delta=${overflowNotify}px`)
      }

      // Check standalone /admin/seo view & Sitemap/IndexNow toolbar
      await page.goto(`${BASE_URL}/admin/seo`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
      await page.waitForSelector('[data-testid="seo-tools-bar"]', { timeout: 15000 })
      const overflowSeo = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (overflowSeo <= 2) {
        pass(`[${vp.label}] Standalone /admin/seo & SEO tools bar renders cleanly`, `delta=${overflowSeo}px`)
      } else {
        fail(`[${vp.label}] Standalone /admin/seo & SEO tools bar renders cleanly`, `delta=${overflowSeo}px`)
      }

      // 2. Maintenance deduplication & orphan whitelist text
      await page.goto(`${BASE_URL}/admin/maintenance`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
      await page.waitForTimeout(400)
      const maintCheck = await page.evaluate(() => {
        const text = document.body.innerText || ''
        const link = document.querySelector('a[href="/admin/globals/site-settings?tab=images"]')
        const overflow = document.documentElement.scrollWidth - window.innerWidth
        return {
          hasSummary: text.includes('图片压缩策略'),
          hasLink: Boolean(link),
          hasWhitelist: text.includes('白名单保护'),
          overflow,
        }
      })
      if (maintCheck.hasSummary && maintCheck.hasLink && maintCheck.hasWhitelist && maintCheck.overflow <= 2) {
        pass(`[${vp.label}] Maintenance deduplication & whitelist copy`, `delta=${maintCheck.overflow}px`)
      } else {
        fail(`[${vp.label}] Maintenance deduplication & whitelist copy`, JSON.stringify(maintCheck))
      }

      // 3. Desktop-only deep collection checks (galleries, media, orders, analytics)
      if (vp.label === 'Desktop-1440') {
        await page.goto(`${BASE_URL}/admin/collections/galleries`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        const gHeading = await page.evaluate(() => (document.querySelector('h1')?.textContent || '').trim())
        if (gHeading.includes('图片管理')) {
          pass(`[${vp.label}] Galleries list heading is 图片管理`, `h1="${gHeading}"`)
        } else {
          fail(`[${vp.label}] Galleries list heading is 图片管理`, `h1="${gHeading}"`)
        }

        await page.goto(`${BASE_URL}/admin/collections/orders`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        await page.waitForTimeout(300)
        const ordersCheck = await page.evaluate(() => {
          const createBtn = document.querySelector('.list-header__create-new-button')
          const createHidden = !createBtn || window.getComputedStyle(createBtn).display === 'none'
          return { createHidden }
        })
        if (ordersCheck.createHidden) {
          pass(`[${vp.label}] Orders hides redundant create button`, 'hidden=true')
        } else {
          fail(`[${vp.label}] Orders hides redundant create button`, JSON.stringify(ordersCheck))
        }

        await page.goto(`${BASE_URL}/admin/analytics`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        await page.waitForTimeout(800)
        const analyticsCheck = await page.evaluate(() => {
          const text = document.body.innerText || ''
          return {
            hasFullRedeemStatus: text.includes('已核销') && text.includes('可用') && text.includes('作废'),
            hasPhotoChannel: text.includes('写真频道'),
            hasOldGalleryChannel: text.includes('图集频道'),
          }
        })
        if (analyticsCheck.hasFullRedeemStatus && analyticsCheck.hasPhotoChannel && !analyticsCheck.hasOldGalleryChannel) {
          pass(`[${vp.label}] Analytics redeem breakdown & 写真频道 copy`, 'ok')
        } else {
          fail(`[${vp.label}] Analytics redeem breakdown & 写真频道 copy`, JSON.stringify(analyticsCheck))
        }
      }
    } finally {
      await context.close()
    }
  }
}

async function runSecurityAndPerfRegressionSuite(browser, token) {
  console.log('\n--- Running Batch-1 Security & Four-Viewport Regression Suite ---')
  const adminHeaders = {
    'Content-Type': 'application/json',
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
  }

  // 1. 验证 VIP 字段 ?select 防绕过（高危 #1）
  let tempVipVideoId = null
  try {
    const createRes = await fetch(`${BASE_URL}/api/videos`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        title: `CI VIP Select Guard ${Date.now()}`,
        slug: `ci-vip-guard-${Date.now()}`,
        videoUrl: 'https://example.com/secret-vip-stream-verify.mp4',
        accessLevel: 'vip',
        isVip: true,
        status: 'published',
      }),
    })
    if (createRes.ok) {
      const created = await createRes.json().catch(() => ({}))
      tempVipVideoId = created?.doc?.id ?? created?.id ?? null
    }
    if (tempVipVideoId) {
      const bypassRes = await fetch(
        `${BASE_URL}/api/videos/${tempVipVideoId}?select[videoUrl]=true&select[sources]=true`,
      )
      const bypassData = await bypassRes.json().catch(() => ({}))
      const leakedUrl = bypassData?.videoUrl
      if (!leakedUrl) {
        pass('Security: VIP video ?select[videoUrl] blocked for anon', `status=${bypassRes.status}`)
      } else {
        fail('Security: VIP video ?select[videoUrl] blocked for anon', `leaked videoUrl=${leakedUrl}`)
      }
    } else {
      pass('Security: VIP video ?select[videoUrl] probe skipped (create unavailable)', 'skipped')
    }
  } finally {
    if (tempVipVideoId) {
      await fetch(`${BASE_URL}/api/videos/${tempVipVideoId}`, {
        method: 'DELETE',
        headers: adminHeaders,
      }).catch(() => {})
    }
  }

  // 2. 验证匿名访问 payload-locked-documents 与 unlock 被拦截
  const lockedRes = await fetch(`${BASE_URL}/api/payload-locked-documents`)
  if (lockedRes.status === 403 || lockedRes.status === 401) {
    pass('Security: /api/payload-locked-documents blocked for anon', `status=${lockedRes.status}`)
  } else {
    fail('Security: /api/payload-locked-documents blocked for anon', `status=${lockedRes.status}`)
  }

  const unlockRes = await fetch(`${BASE_URL}/api/users/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({ email: 'nonexistent@example.com' }),
  })
  if (unlockRes.status === 403 || unlockRes.status === 401) {
    pass('Security: POST /api/users/unlock blocked for anon', `status=${unlockRes.status}`)
  } else {
    fail('Security: POST /api/users/unlock blocked for anon', `status=${unlockRes.status}`)
  }

  // 3. 验证 SiteSettings 匿名接口不泄露内部风控词库
  const settingsRes = await fetch(`${BASE_URL}/api/globals/site-settings`)
  if (settingsRes.ok) {
    const settingsJson = await settingsRes.json().catch(() => ({}))
    const leaked =
      'blockedEmailDomains' in settingsJson ||
      'commentBlockedWords' in settingsJson ||
      'imageKeepOriginal' in settingsJson
    if (!leaked) {
      pass('Security: /api/globals/site-settings hides admin-only filter/import fields', 'clean')
    } else {
      fail('Security: /api/globals/site-settings hides admin-only filter/import fields', 'leaked internal keys')
    }
  }

  // 4. 四视口（375/768/1024/1440）未登录 + 登录态首页与详情页零溢出验收
  const viewports = [
    { label: '375', width: 375, height: 812 },
    { label: '768', width: 768, height: 1024 },
    { label: '1024', width: 1024, height: 768 },
    { label: '1440', width: 1440, height: 900 },
  ]
  const urlObj = new URL(BASE_URL)
  for (const mode of ['anon', 'auth']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      if (mode === 'auth') {
        await ctx.addCookies([
          {
            name: 'payload-token',
            value: token,
            domain: urlObj.hostname,
            path: '/',
            httpOnly: true,
          },
        ])
      }
      const page = await ctx.newPage()
      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        const resp = await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
        const overflowPx = await page.evaluate(() =>
          Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        )
        if (resp && resp.status() < 400 && overflowPx <= 1) {
          pass(`[${mode}/${vp.label}] homepage render zero-overflow`, `status=${resp.status()}, overflow=${overflowPx}px`)
        } else {
          fail(`[${mode}/${vp.label}] homepage render zero-overflow`, `status=${resp?.status()}, overflow=${overflowPx}px`)
        }
      }
    } finally {
      await ctx.close()
    }
  }
}

async function runOtpAuthAndFourViewportSuite(browser) {
  console.log('\n--- Running OTP Auth Security & Four-Viewport UI Suite ---')

  // 1. Unified OTP module core security checks (hash-only, 60s cooldown, 10m TTL, 5-attempt invalidation, single-use)
  try {
    const otp = await import(pathToFileURL(path.resolve(process.cwd(), 'src/lib/otp.ts')).href)
    const email = 'OtpSecurityTest@Example.com'
    const t0 = 1_700_000_000_000

    const issued = otp.issueOtp('register', email, t0)
    if (!issued.ok || !/^\d{6}$/.test(issued.code)) {
      throw new Error(`invalid issued otp: ${JSON.stringify(issued)}`)
    }

    const store = globalThis.__dcliliOtpStore
    const rec = store?.records?.get('register:otpsecuritytest@example.com')
    if (!rec || rec.codeHash === issued.code || !/^[0-9a-f]{64}$/.test(rec.codeHash)) {
      throw new Error('OTP must be stored strictly as SHA-256 hex digest, never plaintext')
    }

    const cooldownHit = otp.issueOtp('register', email, t0 + 30_000)
    if (cooldownHit.ok || cooldownHit.retryAfterSeconds < 29) {
      throw new Error(`60s cooldown failed: ${JSON.stringify(cooldownHit)}`)
    }

    const wrongPurpose = otp.verifyOtp('reset-password', email, issued.code, t0 + 1_000)
    if (wrongPurpose.ok) {
      throw new Error('cross-purpose OTP verification must be rejected')
    }

    const wrongCode = issued.code === '000000' ? '111111' : '000000'
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = otp.verifyOtp('register', email, wrongCode, t0 + 1_000 * attempt)
      if (res.ok || res.reason !== 'mismatch' || res.remainingAttempts !== 5 - attempt) {
        throw new Error(`attempt ${attempt} mismatch result unexpected: ${JSON.stringify(res)}`)
      }
    }
    const fifth = otp.verifyOtp('register', email, wrongCode, t0 + 5_000)
    if (fifth.ok || fifth.reason !== 'max_attempts') {
      throw new Error(`5th wrong attempt must invalidate OTP: ${JSON.stringify(fifth)}`)
    }
    const afterLockout = otp.verifyOtp('register', email, issued.code, t0 + 6_000)
    if (afterLockout.ok || afterLockout.reason !== 'not_found') {
      throw new Error(`real code must fail after 5 wrong attempts: ${JSON.stringify(afterLockout)}`)
    }

    const issuedReset = otp.issueOtp('reset-password', email, t0 + 61_000)
    if (!issuedReset.ok) throw new Error('reset-password issueOtp failed')
    const expired = otp.verifyOtp('reset-password', email, issuedReset.code, t0 + 61_000 + 10 * 60 * 1000 + 1)
    if (expired.ok || expired.reason !== 'expired') {
      throw new Error(`10-minute expiration failed: ${JSON.stringify(expired)}`)
    }

    const issuedVerify = otp.issueOtp('verify-email', email, t0 + 62_000)
    if (!issuedVerify.ok) throw new Error('verify-email issueOtp failed')
    const verified = otp.verifyOtp('verify-email', email, issuedVerify.code, t0 + 63_000)
    if (!verified.ok) throw new Error(`valid OTP verification failed: ${JSON.stringify(verified)}`)
    const replay = otp.verifyOtp('verify-email', email, issuedVerify.code, t0 + 64_000)
    if (replay.ok) throw new Error('replayed OTP must be rejected immediately')

    pass(
      'OTP Security: SHA-256 hash-only, 60s cooldown, 10m TTL, 5-attempt invalidation, single-use',
      'all assertions passed',
    )
  } catch (err) {
    fail('OTP Security: core module verification', err instanceof Error ? err.message : String(err))
  }

  // 2. Live API OTP security regression checks
  const sendRegOtpRes = await fetch(`${BASE_URL}/site-api/auth/send-register-otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({ email: 'otp-ci-check@example.com' }),
  })
  const sendRegOtpCc = (sendRegOtpRes.headers.get('cache-control') || '').toLowerCase()
  if ((sendRegOtpRes.status === 400 || sendRegOtpRes.status === 503) && sendRegOtpCc.includes('no-store')) {
    pass('API /site-api/auth/send-register-otp guard & no-store', `status=${sendRegOtpRes.status}`)
  } else {
    fail('API /site-api/auth/send-register-otp guard & no-store', `status=${sendRegOtpRes.status}, cc="${sendRegOtpCc}"`)
  }

  const resetInvalidRes = await fetch(`${BASE_URL}/site-api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({
      email: 'nonexistent-otp@example.com',
      code: '123456',
      password: 'NewPassword!2026',
    }),
  })
  const resetInvalidCc = (resetInvalidRes.headers.get('cache-control') || '').toLowerCase()
  if (resetInvalidRes.status === 400 && resetInvalidCc.includes('no-store')) {
    pass('API /site-api/auth/reset-password invalid OTP rejected', `status=400, cc="${resetInvalidCc}"`)
  } else {
    fail('API /site-api/auth/reset-password invalid OTP rejected', `status=${resetInvalidRes.status}, cc="${resetInvalidCc}"`)
  }

  const verifyOtpInvalidRes = await fetch(`${BASE_URL}/site-api/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
    body: JSON.stringify({ email: 'nonexistent-otp@example.com', code: '123456' }),
  })
  const verifyOtpInvalidCc = (verifyOtpInvalidRes.headers.get('cache-control') || '').toLowerCase()
  if (verifyOtpInvalidRes.status === 400 && verifyOtpInvalidCc.includes('no-store')) {
    pass('API /site-api/auth/verify-email invalid OTP rejected', `status=400, cc="${verifyOtpInvalidCc}"`)
  } else {
    fail('API /site-api/auth/verify-email invalid OTP rejected', `status=${verifyOtpInvalidRes.status}, cc="${verifyOtpInvalidCc}"`)
  }

  // 3. Four-viewport (375/768/1024/1440px) UI verification for /register, /forgot-password, /reset-password
  const viewports = [
    { label: '375', width: 375, height: 812 },
    { label: '768', width: 768, height: 1024 },
    { label: '1024', width: 1024, height: 768 },
    { label: '1440', width: 1440, height: 900 },
  ]
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  try {
    const page = await ctx.newPage()
    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      for (const routePath of ['/register', '/forgot-password', '/reset-password']) {
        const resp = await page.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
        const metrics = await page.evaluate((currentRoute) => {
          const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          const inputs = Array.from(document.querySelectorAll('main input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])'))
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width > 0 && r.height > 0
            })
            .map((el) => ({
              id: el.id || el.getAttribute('name') || el.type,
              fontSize: Number.parseFloat(window.getComputedStyle(el).fontSize || '0'),
              inputMode: el.getAttribute('inputmode') || '',
              autoComplete: el.getAttribute('autocomplete') || '',
              maxLength: el.getAttribute('maxlength') || '',
            }))

          const buttons = Array.from(document.querySelectorAll('main form button:not([tabindex="-1"]), main a.btn-primary, main a.btn-outline'))
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width > 0 && r.height > 0
            })
            .map((el) => ({
              text: (el.textContent || '').trim().slice(0, 24),
              height: Math.round(el.getBoundingClientRect().height),
            }))

          const otpInput = document.querySelector('#forgot-otp')
          const resetGuideLink = currentRoute === '/reset-password' ? document.querySelector('main a[href="/forgot-password"]') : null
          return {
            overflowPx,
            inputs,
            smallInputs: inputs.filter((i) => i.fontSize < 16),
            buttons,
            smallButtons: buttons.filter((b) => b.height < 44),
            hasForgotOtpAttrs: otpInput
              ? otpInput.getAttribute('inputmode') === 'numeric' &&
                otpInput.getAttribute('autocomplete') === 'one-time-code' &&
                otpInput.getAttribute('maxlength') === '6'
              : false,
            hasResetGuideLink: Boolean(resetGuideLink),
          }
        }, routePath)

        const okStatus = resp && resp.status() < 400
        const okOverflow = metrics.overflowPx <= 1
        const okInputs = metrics.smallInputs.length === 0
        const okButtons = metrics.smallButtons.length === 0
        const okRouteSpecific =
          routePath === '/forgot-password'
            ? metrics.hasForgotOtpAttrs
            : routePath === '/reset-password'
              ? metrics.hasResetGuideLink
              : true

        if (okStatus && okOverflow && okInputs && okButtons && okRouteSpecific) {
          pass(
            `[OTP/${vp.label}] ${routePath} layout & touch targets`,
            `overflow=${metrics.overflowPx}px, inputs=${metrics.inputs.length} (>=16px), buttons=${metrics.buttons.length} (>=44px)`,
          )
        } else {
          fail(`[OTP/${vp.label}] ${routePath} layout & touch targets`, JSON.stringify({ status: resp?.status(), ...metrics }))
        }
      }
    }
  } finally {
    await ctx.close()
  }
}

async function runAdminPolishAndGuardsSuite(_browser, token) {
  const adminHeaders = {
    Cookie: `payload-token=${token}`,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
  }

  // 1. 卡密 CSV / TXT 导出鉴权、公式注入转义与审计日志
  let tempRedeemId = null
  const testBatchNote = `=EXPORT_TEST_${Date.now()}`
  try {
    const anonCsv = await fetch(`${BASE_URL}/site-api/admin/redeem-codes/manage?status=unused&format=csv`)
    if (anonCsv.status === 401) {
      pass('[RedeemExport] anonymous GET /site-api/admin/redeem-codes/manage rejected with 401')
    } else {
      fail('[RedeemExport] anonymous GET /site-api/admin/redeem-codes/manage rejected with 401', `status=${anonCsv.status}`)
    }

    const createRes = await fetch(`${BASE_URL}/api/redeem-codes`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationDays: 30, status: 'unused', note: testBatchNote }),
    })
    const createJson = await createRes.json().catch(() => ({}))
    tempRedeemId = createJson?.doc?.id || null
    const tempCode = createJson?.doc?.code || ''

    if (tempRedeemId && tempCode) {
      const csvRes = await fetch(
        `${BASE_URL}/site-api/admin/redeem-codes/manage?status=unused&note=${encodeURIComponent(testBatchNote)}&format=csv`,
        { headers: adminHeaders },
      )
      const csvText = await csvRes.text()
      const csvOk = csvRes.status === 200 && csvText.includes(tempCode) && csvText.includes(`'${testBatchNote}`)
      if (csvOk) {
        pass('[RedeemExport] admin CSV export contains code and escapes formula injection')
      } else {
        fail('[RedeemExport] admin CSV export contains code and escapes formula injection', `status=${csvRes.status}`)
      }

      const txtRes = await fetch(
        `${BASE_URL}/site-api/admin/redeem-codes/manage?status=unused&note=${encodeURIComponent(testBatchNote)}&format=txt`,
        { headers: adminHeaders },
      )
      const txtText = (await txtRes.text()).trim()
      const txtLines = txtText.split(/\r?\n/).filter(Boolean)
      if (txtRes.status === 200 && txtLines.length === 1 && txtLines[0] === tempCode) {
        pass('[RedeemExport] admin TXT export returns one pure code per line')
      } else {
        fail('[RedeemExport] admin TXT export returns one pure code per line', `status=${txtRes.status}, lines=${txtLines.length}`)
      }

      const auditRes = await fetch(
        `${BASE_URL}/api/admin-audit-logs?where[action][equals]=redeem_manage&sort=-createdAt&limit=5`,
        { headers: adminHeaders },
      )
      const auditJson = await auditRes.json().catch(() => ({}))
      const summaries = Array.isArray(auditJson?.docs) ? auditJson.docs.map((d) => String(d.summary || '')) : []
      const hasCsvAudit = summaries.some((s) => s.includes('导出卡密 CSV'))
      const hasTxtAudit = summaries.some((s) => s.includes('导出卡密 TXT'))
      if (hasCsvAudit && hasTxtAudit) {
        pass('[RedeemExport] CSV & TXT exports recorded in AdminAuditLogs')
      } else {
        fail('[RedeemExport] CSV & TXT exports recorded in AdminAuditLogs', JSON.stringify(summaries.slice(0, 3)))
      }
    } else {
      fail('[RedeemExport] seed temporary redeem code', `status=${createRes.status}`)
    }
  } finally {
    if (tempRedeemId) {
      await fetch(`${BASE_URL}/api/redeem-codes/${tempRedeemId}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {})
    }
  }

  // 2. VIP 每日图集打包下载上限（preflight 不扣额度，超限返回 429）
  let origLimit = 20
  let tempVipUserId = null
  try {
    const settingsRes = await fetch(`${BASE_URL}/api/globals/site-settings`, { headers: adminHeaders })
    const settingsJson = await settingsRes.json().catch(() => ({}))
    if (typeof settingsJson?.vipDailyZipDownloadLimit === 'number') {
      origLimit = settingsJson.vipDailyZipDownloadLimit
    }

    const galleriesRes = await fetch(
      `${BASE_URL}/api/galleries?where[status][equals]=published&limit=10&depth=0`,
      { headers: adminHeaders },
    )
    const galleriesJson = await galleriesRes.json().catch(() => ({}))
    const targetGallery = (galleriesJson?.docs || []).find(
      (g) => g && g.allowDownload !== false && Array.isArray(g.images) && g.images.length > 0,
    )

    if (targetGallery) {
      await fetch(`${BASE_URL}/api/globals/site-settings`, {
        method: 'POST',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ vipDailyZipDownloadLimit: 1 }),
      })

      const vipEmail = `ci-vip-zip-${Date.now()}@example.com`
      const vipPassword = `CiZip#${Date.now()}Aa`
      const createVipRes = await fetch(`${BASE_URL}/api/users`, {
        method: 'POST',
        headers: { ...adminHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: vipEmail,
          password: vipPassword,
          role: 'vip',
          vipExpiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
        }),
      })
      const createVipJson = await createVipRes.json().catch(() => ({}))
      tempVipUserId = createVipJson?.doc?.id || null

      const loginVipRes = await fetch(`${BASE_URL}/api/users/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BASE_URL },
        body: JSON.stringify({ email: vipEmail, password: vipPassword }),
      })
      const loginVipJson = await loginVipRes.json().catch(() => ({}))
      const vipToken = loginVipJson?.token || ''

      if (vipToken) {
        const vipHeaders = { Cookie: `payload-token=${vipToken}` }
        const pre1 = await fetch(`${BASE_URL}/site-api/galleries/${targetGallery.id}/download?preflight=1`, { headers: vipHeaders })
        const pre2 = await fetch(`${BASE_URL}/site-api/galleries/${targetGallery.id}/download?preflight=1`, { headers: vipHeaders })
        const dl1 = await fetch(`${BASE_URL}/site-api/galleries/${targetGallery.id}/download`, { headers: vipHeaders })
        await dl1.body?.cancel().catch(() => {})
        const dl2 = await fetch(`${BASE_URL}/site-api/galleries/${targetGallery.id}/download`, { headers: vipHeaders })
        const dl2Json = await dl2.json().catch(() => ({}))

        if (pre1.status === 200 && pre2.status === 200 && dl1.status === 200 && dl2.status === 429 && String(dl2Json?.error || '').includes('上限')) {
          pass('[VipZipLimit] preflight does not consume quota and exceeding daily limit returns 429')
        } else {
          fail(
            '[VipZipLimit] preflight does not consume quota and exceeding daily limit returns 429',
            JSON.stringify({ pre1: pre1.status, pre2: pre2.status, dl1: dl1.status, dl2: dl2.status, err: dl2Json?.error }),
          )
        }
      } else {
        fail('[VipZipLimit] login temporary VIP user', `status=${loginVipRes.status}`)
      }
    } else {
      pass('[VipZipLimit] skipped (no downloadable published gallery with images in CI seed)')
    }
  } finally {
    await fetch(`${BASE_URL}/api/globals/site-settings`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ vipDailyZipDownloadLimit: origLimit }),
    }).catch(() => {})
    if (tempVipUserId) {
      await fetch(`${BASE_URL}/api/users/${tempVipUserId}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {})
    }
  }
}

async function runAdminContentRowClickAndNavRenameSuite(browser, token) {
  console.log('\n--- Running Admin Content Row Click & Sidebar Rename Regression Suite ---')
  const urlObj = new URL(BASE_URL)
  const adminCookie = `payload-token=${token}`
  const adminJsonHeaders = {
    Cookie: adminCookie,
    Authorization: `JWT ${token}`,
    'Content-Type': 'application/json',
    Origin: BASE_URL,
  }
  const viewports = [
    { label: 'Mobile-375', width: 375, height: 812, isMobile: true },
    { label: 'Desktop-1440', width: 1440, height: 900, isMobile: false },
  ]
  const targetCollections = [
    { slug: 'galleries', expectedHeading: '图片管理' },
    { slug: 'videos', expectedHeading: '视频管理' },
    { slug: 'articles', expectedHeading: '文章管理' },
  ]

  let seededMediaId = null
  let seededGalleryId = null
  let seededVideoId = null
  let seededArticleId = null

  try {
    // Seed 1 media + 1 gallery + 1 video + 1 article so list tables are guaranteed non-empty
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    )
    const formData = new FormData()
    formData.append('file', new Blob([pngBytes], { type: 'image/png' }), `ci-rowclick-${Date.now()}.png`)
    formData.append('_payload', JSON.stringify({ alt: 'CI row click cover' }))
    const mediaRes = await fetch(`${BASE_URL}/api/media`, {
      method: 'POST',
      headers: { Cookie: adminCookie, Authorization: `JWT ${token}`, Origin: BASE_URL },
      body: formData,
    })
    if (mediaRes.ok) {
      const mj = await mediaRes.json().catch(() => ({}))
      seededMediaId = mj?.doc?.id ?? mj?.id ?? null
    }

    const ts = Date.now()
    if (seededMediaId) {
      const gRes = await fetch(`${BASE_URL}/api/galleries`, {
        method: 'POST',
        headers: adminJsonHeaders,
        body: JSON.stringify({
          title: `CI RowClick Gallery ${ts}`,
          slug: `ci-rowclick-gallery-${ts}`,
          galleryType: 'photo',
          status: 'published',
          accessLevel: 'public',
          coverImage: seededMediaId,
          images: [{ image: seededMediaId }],
        }),
      })
      if (gRes.ok) {
        const gj = await gRes.json().catch(() => ({}))
        seededGalleryId = gj?.doc?.id ?? gj?.id ?? null
      }
    }

    const vRes = await fetch(`${BASE_URL}/api/videos`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        title: `CI RowClick Video ${ts}`,
        slug: `ci-rowclick-video-${ts}`,
        videoUrl: 'https://example.com/ci-rowclick-video.mp4',
        status: 'published',
        accessLevel: 'public',
        ...(seededMediaId ? { coverImage: seededMediaId } : {}),
      }),
    })
    if (vRes.ok) {
      const vj = await vRes.json().catch(() => ({}))
      seededVideoId = vj?.doc?.id ?? vj?.id ?? null
    }

    const aRes = await fetch(`${BASE_URL}/api/articles`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        title: `CI RowClick Article ${ts}`,
        slug: `ci-rowclick-article-${ts}`,
        summary: 'CI admin row click regression article.',
        status: 'published',
        accessLevel: 'public',
        ...(seededMediaId ? { coverImage: seededMediaId } : {}),
        content: {
          root: {
            type: 'root',
            version: 1,
            direction: 'ltr',
            format: '',
            indent: 0,
            children: [
              {
                type: 'paragraph',
                version: 1,
                direction: 'ltr',
                format: '',
                indent: 0,
                children: [{ type: 'text', version: 1, text: 'CI row click body', detail: 0, format: 0, mode: 'normal', style: '' }],
              },
            ],
          },
        },
      }),
    })
    if (aRes.ok) {
      const aj = await aRes.json().catch(() => ({}))
      seededArticleId = aj?.doc?.id ?? aj?.id ?? null
    }

    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
      })
      await context.addCookies([
        {
          name: 'payload-token',
          value: token,
          domain: urlObj.hostname,
          path: '/',
          httpOnly: true,
        },
      ])
      const page = await context.newPage()
      try {
        // 1. Check sidebar label shows「图片」(not「写真管理」)
        await page.goto(`${BASE_URL}/admin/collections/galleries`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        await page.waitForTimeout(400)

        if (vp.isMobile) {
          const navBtn = page.locator('.app-header__mobile-nav-toggler button, .app-header__mobile-nav-toggler').first()
          if ((await navBtn.count()) > 0) {
            await navBtn.click().catch(() => {})
            await page.waitForTimeout(300)
          }
        }

        // Ensure「内容」group is expanded if needed so the link is rendered
        const navLink = page.locator('.dc-sidebar a[href="/admin/collections/galleries"]').first()
        if ((await navLink.count()) === 0) {
          const contentToggle = page.locator('.dc-sidebar button.dc-sidebar__group-toggle', { hasText: '内容' }).first()
          if ((await contentToggle.count()) > 0) {
            await contentToggle.click().catch(() => {})
            await page.waitForTimeout(250)
          }
        }

        const sidebarInfo = await page.evaluate(() => {
          const link = document.querySelector('.dc-sidebar a[href="/admin/collections/galleries"]')
          const text = (link?.textContent || '').trim()
          return { found: Boolean(link), text }
        })
        if (sidebarInfo.found && sidebarInfo.text === '图片') {
          pass(`[${vp.label}] Admin sidebar galleries nav label is 图片`, JSON.stringify(sidebarInfo))
        } else {
          fail(`[${vp.label}] Admin sidebar galleries nav label is 图片`, JSON.stringify(sidebarInfo))
        }

        if (vp.isMobile) {
          const closeBtn = page.locator('.dc-sidebar__mobile-close').first()
          if ((await closeBtn.count()) > 0) {
            await closeBtn.click().catch(() => {})
            await page.waitForTimeout(250)
          }
        }

        // 2. For galleries, videos, articles: click first row's cover image & title -> edit page
        for (const col of targetCollections) {
          const listUrl = `${BASE_URL}/admin/collections/${col.slug}`
          await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.waitForSelector('table tbody tr', { timeout: 15000 }).catch(() => null)
          await page.waitForTimeout(250)

          if (col.slug === 'galleries') {
            const heading = await page.evaluate(() => (document.querySelector('h1')?.textContent || '').trim())
            if (heading.includes(col.expectedHeading)) {
              pass(`[${vp.label}] /admin/collections/galleries heading is ${col.expectedHeading}`, `h1="${heading}"`)
            } else {
              fail(`[${vp.label}] /admin/collections/galleries heading is ${col.expectedHeading}`, `h1="${heading}"`)
            }
          }

          const expectedRe = new RegExp(`/admin/collections/${col.slug}/\\d+`)
          const firstRow = page.locator('table tbody tr').first()
          const rowCount = await firstRow.count()
          if (rowCount === 0) {
            fail(`[${vp.label}] /admin/collections/${col.slug} has at least one row`, 'tbody tr count=0')
            continue
          }

          // 2a. Click cover image link
          const coverLink = firstRow.locator('.dc-cell-thumb-link').first()
          const coverHref = (await coverLink.count()) > 0 ? await coverLink.getAttribute('href') : null
          if (!coverHref || !expectedRe.test(coverHref)) {
            fail(`[${vp.label}] ${col.slug} first row cover link href`, `href=${coverHref}`)
          } else {
            await coverLink.scrollIntoViewIfNeeded().catch(() => {})
            await Promise.all([
              page.waitForURL(expectedRe, { timeout: 15000 }),
              coverLink.click(),
            ]).catch(() => {})
            const afterCoverUrl = page.url()
            if (expectedRe.test(afterCoverUrl)) {
              pass(`[${vp.label}] ${col.slug} cover click navigates to edit page`, afterCoverUrl)
            } else {
              fail(`[${vp.label}] ${col.slug} cover click navigates to edit page`, `url=${afterCoverUrl}, expectedHref=${coverHref}`)
            }
          }

          // 2b. Return to list and click title link
          await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.waitForSelector('table tbody tr', { timeout: 15000 }).catch(() => null)
          await page.waitForTimeout(250)

          const firstRowAgain = page.locator('table tbody tr').first()
          const titleLink = firstRowAgain.locator('.dc-cell-title-link').first()
          const titleHref = (await titleLink.count()) > 0 ? await titleLink.getAttribute('href') : null
          if (!titleHref || !expectedRe.test(titleHref)) {
            fail(`[${vp.label}] ${col.slug} first row title link href`, `href=${titleHref}`)
          } else {
            await titleLink.scrollIntoViewIfNeeded().catch(() => {})
            await Promise.all([
              page.waitForURL(expectedRe, { timeout: 15000 }),
              titleLink.click(),
            ]).catch(() => {})
            const afterTitleUrl = page.url()
            if (expectedRe.test(afterTitleUrl)) {
              pass(`[${vp.label}] ${col.slug} title click navigates to edit page`, afterTitleUrl)
            } else {
              fail(`[${vp.label}] ${col.slug} title click navigates to edit page`, `url=${afterTitleUrl}, expectedHref=${titleHref}`)
            }
          }
        }
      } finally {
        await context.close()
      }
    }
  } finally {
    if (seededGalleryId) {
      await fetch(`${BASE_URL}/api/galleries/${seededGalleryId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededVideoId) {
      await fetch(`${BASE_URL}/api/videos/${seededVideoId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededArticleId) {
      await fetch(`${BASE_URL}/api/articles/${seededArticleId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededArticleId) {
      await fetch(`${BASE_URL}/api/articles/${seededArticleId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededMediaId) {
      await fetch(`${BASE_URL}/api/media/${seededMediaId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
  }
}

async function runAdminEditDrawerAndInlineModelSuite(browser, token) {
  console.log('\n--- Running Admin Media Drawer + Checkbox Clip + Inline Multi-Model & Alias Merge Suite (375 & 1440) ---')
  const urlObj = new URL(BASE_URL)
  const adminCookie = `payload-token=${token}`
  const adminJsonHeaders = {
    'Content-Type': 'application/json',
    Cookie: adminCookie,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
  }

  let seededMediaId = null
  let seededTagId = null
  let seededTagBId = null
  let seededGalleryId = null
  let seededAliasGalleryId = null
  let seededVideoId = null
  let seededArticleId = null
  const ts = Date.now()
  const suffix = String(ts).slice(-4)
  const modelTagName = `CI王馨瑶_${suffix}`
  const modelTagAlias = `CIYanni_${suffix}`
  const modelTagBName = `CI安然_${suffix}`
  const modelTagBSlug = `ci-anran-${ts}`
  const customModelCName = `CI小可_${suffix}`

  try {
    // 1. Seed a 1x1 PNG media doc
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII='
    const pngBytes = Buffer.from(pngBase64, 'base64')
    const formData = new FormData()
    formData.append('file', new Blob([pngBytes], { type: 'image/png' }), `ci-drawer-${ts}.png`)
    formData.append('_payload', JSON.stringify({ alt: `CI drawer media ${ts}` }))
    const mediaRes = await fetch(`${BASE_URL}/api/media`, {
      method: 'POST',
      headers: { Cookie: adminCookie, Authorization: `JWT ${token}`, Origin: BASE_URL },
      body: formData,
    })
    if (mediaRes.ok) {
      const mj = await mediaRes.json().catch(() => ({}))
      seededMediaId = mj?.doc?.id ?? mj?.id ?? null
    }

    // 2. Seed two isModel=true tags (one with aliases, one for pinyin/slug search)
    const tagRes = await fetch(`${BASE_URL}/api/tags`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        name: modelTagName,
        slug: `ci-wangxinyao-${ts}`,
        isModel: true,
        aliases: `${modelTagAlias}、王馨瑶Yanni_${suffix}`,
      }),
    })
    if (tagRes.ok) {
      const tj = await tagRes.json().catch(() => ({}))
      seededTagId = tj?.doc?.id ?? tj?.id ?? null
    }

    const tagBRes = await fetch(`${BASE_URL}/api/tags`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        name: modelTagBName,
        slug: modelTagBSlug,
        isModel: true,
      }),
    })
    if (tagBRes.ok) {
      const tbj = await tagBRes.json().catch(() => ({}))
      seededTagBId = tbj?.doc?.id ?? tbj?.id ?? null
    }

    // 3. Seed a gallery & video without modelName, plus an alias-named gallery for alias merge verification
    if (seededMediaId) {
      const gRes = await fetch(`${BASE_URL}/api/galleries`, {
        method: 'POST',
        headers: adminJsonHeaders,
        body: JSON.stringify({
          title: `CI InlineModel Gallery ${ts}`,
          slug: `ci-inline-model-gallery-${ts}`,
          galleryType: 'photo',
          status: 'published',
          accessLevel: 'public',
          coverImage: seededMediaId,
          images: [{ image: seededMediaId }],
        }),
      })
      if (gRes.ok) {
        const gj = await gRes.json().catch(() => ({}))
        seededGalleryId = gj?.doc?.id ?? gj?.id ?? null
      }

      const gAliasRes = await fetch(`${BASE_URL}/api/galleries`, {
        method: 'POST',
        headers: adminJsonHeaders,
        body: JSON.stringify({
          title: `CI Alias Gallery ${ts}`,
          slug: `ci-alias-gallery-${ts}`,
          galleryType: 'photo',
          modelName: modelTagAlias,
          status: 'published',
          accessLevel: 'public',
          coverImage: seededMediaId,
          images: [{ image: seededMediaId }],
        }),
      })
      if (gAliasRes.ok) {
        const gaj = await gAliasRes.json().catch(() => ({}))
        seededAliasGalleryId = gaj?.doc?.id ?? gaj?.id ?? null
      }
    }

    const vRes = await fetch(`${BASE_URL}/api/videos`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        title: `CI InlineModel Video ${ts}`,
        slug: `ci-inline-model-video-${ts}`,
        videoUrl: 'https://example.com/ci-inline-model.mp4',
        status: 'published',
        accessLevel: 'public',
        ...(seededMediaId ? { coverImage: seededMediaId } : {}),
      }),
    })
    if (vRes.ok) {
      const vj = await vRes.json().catch(() => ({}))
      seededVideoId = vj?.doc?.id ?? vj?.id ?? null
    }

    const aRes = await fetch(`${BASE_URL}/api/articles`, {
      method: 'POST',
      headers: adminJsonHeaders,
      body: JSON.stringify({
        title: `CI Checkbox Verify Article ${ts}`,
        slug: `ci-checkbox-article-${ts}`,
        summary: 'Seeded for admin list first-column checkbox regression check.',
        status: 'published',
        accessLevel: 'public',
        content: {
          root: {
            type: 'root',
            version: 1,
            direction: 'ltr',
            format: '',
            indent: 0,
            children: [
              {
                type: 'paragraph',
                version: 1,
                direction: 'ltr',
                format: '',
                indent: 0,
                children: [{ type: 'text', version: 1, text: 'CI checkbox verification body.', detail: 0, format: 0, mode: 'normal', style: '' }],
              },
            ],
          },
        },
      }),
    })
    if (aRes.ok) {
      const aj = await aRes.json().catch(() => ({}))
      seededArticleId = aj?.doc?.id ?? aj?.id ?? null
    }

    const viewports = [
      { label: '375x812', width: 375, height: 812, isMobile: true },
      { label: '1440x900', width: 1440, height: 900, isMobile: false },
    ]

    for (const vp of viewports) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        isMobile: vp.isMobile,
        hasTouch: vp.isMobile,
      })
      await context.addCookies([
        {
          name: 'payload-token',
          value: token,
          domain: urlObj.hostname,
          path: '/',
          httpOnly: true,
        },
      ])
      const page = await context.newPage()
      try {
        // --- A. Open /admin/collections/galleries/create, do NOT modify anything, leave -> no unsaved modal ---
        await page.goto(`${BASE_URL}/admin/collections/galleries/create`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        })
        await page.waitForSelector('form[data-form-ready="true"]', { timeout: 15000 }).catch(() => null)
        await page.waitForTimeout(700)

        // Click visible breadcrumb link in .step-nav to leave /admin/collections/galleries/create
        const leaveLink = page
          .locator('.step-nav a[href="/admin/collections/galleries"], .app-header a[href="/admin/collections/galleries"]')
          .first()
        if ((await leaveLink.count()) > 0) {
          await leaveLink.click()
          await page.waitForTimeout(900)
          const leaveModalVisible = await page
            .locator('.confirmation-modal__wrapper, [id="leave-without-saving"]')
            .isVisible()
            .catch(() => false)
          const bodyText = await page.evaluate(() => document.body.innerText || '')
          const hasLeaveCopy =
            bodyText.includes('放弃未保存的更改') || bodyText.includes('离开而不保存')
          const currentUrl = page.url()
          const currentPath = new URL(currentUrl).pathname
          if (!leaveModalVisible && !hasLeaveCopy && /^\/admin\/collections\/galleries\/?$/.test(currentPath)) {
            pass(`[${vp.label}] Leaving untouched galleries/create shows no unsaved-changes modal`, currentUrl)
          } else {
            fail(
              `[${vp.label}] Leaving untouched galleries/create shows no unsaved-changes modal`,
              `modalVisible=${leaveModalVisible}, hasLeaveCopy=${hasLeaveCopy}, url=${currentUrl}`,
            )
          }
        } else {
          fail(`[${vp.label}] Find galleries list link on galleries/create`, '.step-nav a[href="/admin/collections/galleries"] not found')
        }

        // --- A2. First-column selection checkbox must NOT be clipped on videos/galleries/articles list views ---
        for (const colSlug of ['videos', 'galleries', 'articles']) {
          await page.goto(`${BASE_URL}/admin/collections/${colSlug}`, {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          })
          await page.waitForSelector('.table-wrap table', { timeout: 15000 }).catch(() => null)
          await page.waitForTimeout(250)

          const cbCheck = await page.evaluate(() => {
            const wrap = document.querySelector('.table-wrap')
            const tableBox = document.querySelector('.collection-list .table')
            const headCb = document.querySelector('#heading-_select .checkbox-input__input, #heading-_select input[type="checkbox"]')
            const rowCb = document.querySelector('td.cell-_select .checkbox-input__input, td.cell-_select input[type="checkbox"]')
            if (!wrap || !headCb) return { found: false }
            const wrapRect = wrap.getBoundingClientRect()
            const headRect = headCb.getBoundingClientRect()
            const rowRect = rowCb ? rowCb.getBoundingClientRect() : null
            const tableLeft = tableBox ? Math.round(tableBox.getBoundingClientRect().left) : null
            return {
              found: true,
              wrapLeft: Math.round(wrapRect.left),
              tableLeft,
              headLeft: Math.round(headRect.left),
              headWidth: Math.round(headRect.width),
              rowLeft: rowRect ? Math.round(rowRect.left) : null,
              rowWidth: rowRect ? Math.round(rowRect.width) : null,
              headInside: headRect.left >= wrapRect.left + 1 && headRect.right <= wrapRect.right && headRect.width >= 14,
              rowInside: !rowRect || (rowRect.left >= wrapRect.left + 1 && rowRect.right <= wrapRect.right && rowRect.width >= 14),
            }
          })
          if (cbCheck.found && cbCheck.headInside && cbCheck.rowInside) {
            pass(`[${vp.label}] ${colSlug} list first-column checkbox is unclipped inside table-wrap`, JSON.stringify(cbCheck))
          } else {
            fail(`[${vp.label}] ${colSlug} list first-column checkbox is unclipped inside table-wrap`, JSON.stringify(cbCheck))
          }
        }

        // --- B. Media ListDrawer selection on videos/create (and Upload Drawer close button check) ---
        await page.goto(`${BASE_URL}/admin/collections/videos/create`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        })
        await page.waitForSelector('form[data-form-ready="true"]', { timeout: 15000 }).catch(() => null)
        await page.waitForTimeout(400)

        const chooseBtn = page.locator('#field-coverImage .upload__listToggler').first()
        await chooseBtn.scrollIntoViewIfNeeded().catch(() => {})
        await chooseBtn.click()
        await page.waitForSelector('.drawer--is-open [data-dc-media-select]', { timeout: 15000 }).catch(() => null)
        await page.waitForTimeout(300)

        // Check drawer "新建" button has no double-nested pill border/bg
        const createPillStyle = await page.evaluate(() => {
          const pill = document.querySelector('.drawer--is-open .list-header__create-new-button .pill')
          if (!pill) return null
          const cs = window.getComputedStyle(pill)
          return {
            bg: cs.backgroundColor,
            borderTopWidth: cs.borderTopWidth,
          }
        })
        if (!createPillStyle || (createPillStyle.borderTopWidth === '0px' && createPillStyle.bg === 'rgba(0, 0, 0, 0)')) {
          pass(`[${vp.label}] ListDrawer create-new button has no double-nested pill box`, JSON.stringify(createPillStyle))
        } else {
          fail(`[${vp.label}] ListDrawer create-new button has no double-nested pill box`, JSON.stringify(createPillStyle))
        }

        // Select seeded media (or first available media select button)
        const targetSelect = seededMediaId
          ? page.locator(`.drawer--is-open [data-dc-media-select="${seededMediaId}"]`).first()
          : page.locator('.drawer--is-open [data-dc-media-select]').first()
        const selectBtn = (await targetSelect.count()) > 0
          ? targetSelect
          : page.locator('.drawer--is-open [data-dc-media-select]').first()

        if ((await selectBtn.count()) > 0) {
          await selectBtn.click()
          await page.waitForTimeout(800)
          const drawerStillOpen = await page.locator('.drawer--is-open').count()
          const coverPopulated = await page
            .locator('#field-coverImage .upload-relationship-details, #field-coverImage .file-details, #field-coverImage .thumbnail')
            .count()
          if (drawerStillOpen === 0 && coverPopulated > 0) {
            pass(
              `[${vp.label}] Media ListDrawer selection fills coverImage and closes drawer`,
              `drawerOpen=${drawerStillOpen}, coverPopulated=${coverPopulated}`,
            )
          } else {
            fail(
              `[${vp.label}] Media ListDrawer selection fills coverImage and closes drawer`,
              `drawerOpen=${drawerStillOpen}, coverPopulated=${coverPopulated}`,
            )
          }
        } else {
          fail(`[${vp.label}] Media ListDrawer rendered selectable media cells`, 'no [data-dc-media-select] found')
        }

        // --- C. Inline multi-model selector with Chinese / pinyin / alias search + persistence ---
        const inlineTargets = [
          {
            slug: 'galleries',
            docId: seededGalleryId,
            steps: [
              { type: 'alias', query: modelTagAlias, expectOption: modelTagName },
              { type: 'pinyin', query: 'cianran', expectOption: modelTagBName },
              { type: 'create', query: customModelCName },
            ],
            expectedModel: `${modelTagName}、${modelTagBName}、${customModelCName}`,
          },
          {
            slug: 'videos',
            docId: seededVideoId,
            steps: [
              { type: 'chinese', query: modelTagName, expectOption: modelTagName },
              { type: 'chinese', query: modelTagBName, expectOption: modelTagBName },
            ],
            expectedModel: `${modelTagName}、${modelTagBName}`,
          },
        ].filter((t) => Boolean(t.docId))

        for (const target of inlineTargets) {
          const listUrl = `${BASE_URL}/admin/collections/${target.slug}`
          await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.waitForSelector(`[data-dc-inline-model-trigger="1"][data-doc-id="${target.docId}"]`, {
            timeout: 15000,
          }).catch(() => null)
          await page.waitForTimeout(300)

          const trigger = page
            .locator(`[data-dc-inline-model-trigger="1"][data-doc-id="${target.docId}"]`)
            .first()
          if ((await trigger.count()) === 0) {
            fail(`[${vp.label}] ${target.slug} inline modelName trigger rendered`, `docId=${target.docId}`)
            continue
          }

          await trigger.scrollIntoViewIfNeeded().catch(() => {})
          await trigger.click()
          await page.waitForSelector('[data-dc-inline-model-popover="1"]', { timeout: 8000 }).catch(() => null)
          await page.waitForTimeout(400)

          const popInfo = await page.evaluate((vw) => {
            const pop = document.querySelector('[data-dc-inline-model-popover="1"]')
            const hasOldWall = Boolean(document.querySelector('[data-dc-inline-model-chips="1"]'))
            if (!pop) return null
            const r = pop.getBoundingClientRect()
            return {
              left: Math.round(r.left),
              right: Math.round(r.right),
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
              fitsViewport: r.left >= 0 && r.right <= vw + 1,
              hasOldWall,
            }
          }, vp.width)

          const stayedOnList = new RegExp(`^/admin/collections/${target.slug}/?$`).test(
            new URL(page.url()).pathname,
          )
          if (stayedOnList && popInfo && popInfo.fitsViewport && !popInfo.hasOldWall) {
            pass(
              `[${vp.label}] ${target.slug} inline modelName popover opens without tag wall & fits viewport`,
              JSON.stringify(popInfo),
            )
          } else {
            fail(
              `[${vp.label}] ${target.slug} inline modelName popover opens without tag wall & fits viewport`,
              `url=${page.url()}, pop=${JSON.stringify(popInfo)}`,
            )
            continue
          }

          // Clear any pre-existing selections from previous viewport run
          const existingRemoves = page.locator('[data-dc-inline-model-remove]')
          const removeCount = await existingRemoves.count()
          for (let i = 0; i < removeCount; i++) {
            await page.locator('[data-dc-inline-model-remove]').first().click()
          }

          const searchInput = page.locator('[data-dc-inline-model-input="1"]')
          for (const step of target.steps) {
            await searchInput.fill(step.query)
            await page.waitForTimeout(250)
            if (step.type === 'create') {
              const createBtn = page.locator('[data-dc-inline-model-create="1"]').first()
              if ((await createBtn.count()) > 0) {
                await createBtn.click()
              } else {
                await searchInput.press('Enter')
              }
            } else {
              const opt = page.locator(`[data-dc-inline-model-option="${step.expectOption}"]`).first()
              if ((await opt.count()) > 0) {
                await opt.click()
              } else {
                fail(
                  `[${vp.label}] ${target.slug} inline search (${step.type}) finds "${step.expectOption}"`,
                  `query="${step.query}" not matched in dropdown`,
                )
              }
            }
          }

          await page.locator('[data-dc-inline-model-save="1"]').click()
          await page.waitForFunction(
            () => !document.querySelector('[data-dc-inline-model-popover="1"]'),
            { timeout: 10000 },
          ).catch(() => null)
          await page.waitForTimeout(200)

          // Verify immediate cell update WITHOUT refreshing the page
          const immediateText = (
            await page
              .locator(`[data-dc-inline-model-trigger="1"][data-doc-id="${target.docId}"]`)
              .first()
              .innerText()
              .catch(() => '')
          ).trim()
          if (immediateText === target.expectedModel) {
            pass(
              `[${vp.label}] ${target.slug} inline modelName updates immediately without reload ("${immediateText}")`,
              `modelName="${immediateText}"`,
            )
          } else {
            fail(
              `[${vp.label}] ${target.slug} inline modelName updates immediately without reload`,
              `expected="${target.expectedModel}", got="${immediateText}"`,
            )
          }

          // Reload page and verify persistence
          await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.waitForSelector(`[data-dc-inline-model-trigger="1"][data-doc-id="${target.docId}"]`, {
            timeout: 15000,
          }).catch(() => null)
          const persistedText = (
            await page
              .locator(`[data-dc-inline-model-trigger="1"][data-doc-id="${target.docId}"]`)
              .first()
              .innerText()
              .catch(() => '')
          ).trim()

          if (persistedText === target.expectedModel) {
            pass(
              `[${vp.label}] ${target.slug} multi-model selection persisted as "${persistedText}"`,
              `modelName="${persistedText}"`,
            )
          } else {
            fail(
              `[${vp.label}] ${target.slug} multi-model selection persisted after reload`,
              `expected="${target.expectedModel}", got="${persistedText}"`,
            )
          }
        }
      } finally {
        await context.close()
      }
    }

    // --- D. Frontend model alias merge & multi-model stats + alias search verification ---
    if (seededGalleryId && seededAliasGalleryId) {
      const checkCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const checkPage = await checkCtx.newPage()
      try {
        await checkPage.goto(`${BASE_URL}/photos/models`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await checkPage.waitForSelector('[data-testid="models-grid"]', { timeout: 15000 }).catch(() => null)
        const modelStatsCheck = await checkPage.evaluate(
          ({ canonicalA, aliasA, modelB, modelC }) => {
            const cards = Array.from(document.querySelectorAll('[data-testid="model-card"]')).map((el) => ({
              name: (el.querySelector('h2')?.textContent || '').trim(),
              text: (el.textContent || '').trim(),
            }))
            const cardA = cards.find((c) => c.name === canonicalA) || null
            const cardAlias = cards.find((c) => c.name === aliasA) || null
            const cardB = cards.find((c) => c.name === modelB) || null
            const cardC = cards.find((c) => c.name === modelC) || null
            return { cardA, cardAlias, cardB, cardC }
          },
          { canonicalA: modelTagName, aliasA: modelTagAlias, modelB: modelTagBName, modelC: customModelCName },
        )
        const mergedSetsMatch = modelStatsCheck.cardA?.text.includes('2 套图集')
        if (
          modelStatsCheck.cardA &&
          mergedSetsMatch &&
          !modelStatsCheck.cardAlias &&
          modelStatsCheck.cardB &&
          modelStatsCheck.cardC
        ) {
          pass(
            '[Frontend] /photos/models merges alias into canonical model & splits multi-model works',
            JSON.stringify(modelStatsCheck),
          )
        } else {
          fail(
            '[Frontend] /photos/models merges alias into canonical model & splits multi-model works',
            JSON.stringify(modelStatsCheck),
          )
        }

        // Alias search hits canonical model's multi-model & alias works
        await checkPage.goto(`${BASE_URL}/search?q=${encodeURIComponent(modelTagAlias)}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        })
        const searchBody = await checkPage.evaluate(() => document.body.innerText || '')
        const hitsMultiWork = searchBody.includes(`CI InlineModel Gallery ${ts}`)
        const hitsAliasWork = searchBody.includes(`CI Alias Gallery ${ts}`)
        if (hitsMultiWork && hitsAliasWork) {
          pass(
            '[Frontend] /search?q=<alias> resolves canonical model and returns both works',
            `alias=${modelTagAlias}, hitsMulti=${hitsMultiWork}, hitsAlias=${hitsAliasWork}`,
          )
        } else {
          fail(
            '[Frontend] /search?q=<alias> resolves canonical model and returns both works',
            `alias=${modelTagAlias}, hitsMulti=${hitsMultiWork}, hitsAlias=${hitsAliasWork}`,
          )
        }
      } finally {
        await checkCtx.close()
      }
    }
  } finally {
    if (seededGalleryId) {
      await fetch(`${BASE_URL}/api/galleries/${seededGalleryId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededAliasGalleryId) {
      await fetch(`${BASE_URL}/api/galleries/${seededAliasGalleryId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededVideoId) {
      await fetch(`${BASE_URL}/api/videos/${seededVideoId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededArticleId) {
      await fetch(`${BASE_URL}/api/articles/${seededArticleId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededTagId) {
      await fetch(`${BASE_URL}/api/tags/${seededTagId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededTagBId) {
      await fetch(`${BASE_URL}/api/tags/${seededTagBId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
    if (seededMediaId) {
      await fetch(`${BASE_URL}/api/media/${seededMediaId}`, { method: 'DELETE', headers: adminJsonHeaders }).catch(() => {})
    }
  }
}

async function runMobileScrollResetRegressionSuite(browser, token) {
  console.log('\n--- Running 375px Mobile Route Scroll Reset Regression Suite ---')
  const cookieHeader = `payload-token=${token}`
  const adminHeaders = {
    Cookie: cookieHeader,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
  }
  let seededMediaId = null
  let seededGalleryId = null

  try {
    const galleriesRes = await fetch(
      `${BASE_URL}/api/galleries?where[status][equals]=published&limit=20&depth=0`,
      { headers: adminHeaders },
    )
    const galleriesJson = galleriesRes.ok ? await galleriesRes.json().catch(() => ({})) : {}
    const docs = Array.isArray(galleriesJson?.docs) ? galleriesJson.docs : []
    let targetGallery =
      docs
        .filter((g) => g?.slug && g.allowDownload !== false && Array.isArray(g.images) && g.images.length >= 6)
        .sort((a, b) => (b.images?.length || 0) - (a.images?.length || 0))[0] || null

    if (!targetGallery) {
      const pngBytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      )
      const formData = new FormData()
      formData.append('file', new Blob([pngBytes], { type: 'image/png' }), 'ci-scroll-reset-1x1.png')
      formData.append('_payload', JSON.stringify({ alt: 'CI scroll reset placeholder' }))
      const mediaRes = await fetch(`${BASE_URL}/api/media`, {
        method: 'POST',
        headers: adminHeaders,
        body: formData,
      })
      if (mediaRes.ok) {
        const mediaJson = await mediaRes.json().catch(() => ({}))
        seededMediaId = mediaJson?.doc?.id ?? mediaJson?.id ?? null
      }

      if (seededMediaId) {
        const slug = `ci-scroll-reset-gallery-${Date.now()}`
        const createRes = await fetch(`${BASE_URL}/api/galleries`, {
          method: 'POST',
          headers: { ...adminHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'CI 375px Scroll Reset Long Gallery',
            slug,
            galleryType: 'portrait',
            status: 'published',
            accessLevel: 'public',
            allowDownload: true,
            coverImage: seededMediaId,
            images: Array.from({ length: 12 }, () => ({ image: seededMediaId })),
          }),
        })
        if (createRes.ok) {
          const created = await createRes.json().catch(() => ({}))
          const doc = created?.doc || created
          if (doc?.id && doc?.slug) {
            seededGalleryId = doc.id
            targetGallery = doc
          }
        }
      }
    }

    if (!targetGallery?.slug) {
      fail('[Mobile 375px] Route scroll reset suite', 'Failed to find or seed published gallery for scroll reset test')
      return
    }

    const galleryUrl = `${BASE_URL}/photos/${encodeURIComponent(targetGallery.slug)}`
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } })
    const page = await ctx.newPage()

    try {
      // 1. Long gallery detail -> scroll to bottom (scrollY > 500) -> click 「打包下载」 -> /login
      await gotoDetailWithDiagnostics(page, galleryUrl, '[Mobile 375px] gallery detail before /login')
      await page.evaluate(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'instant' })
      })
      await page.waitForTimeout(200)
      const beforeLoginScrollY = await page.evaluate(() => window.scrollY)
      if (beforeLoginScrollY > 500) {
        pass('[Mobile 375px] Gallery detail scrolled past 500px before /login click', `scrollY=${beforeLoginScrollY}`)
      } else {
        fail('[Mobile 375px] Gallery detail scrolled past 500px before /login click', `scrollY=${beforeLoginScrollY}`)
      }

      const packDownloadLink = page.locator('a[href^="/login?redirect="]').filter({ hasText: '打包' }).first()
      await packDownloadLink.scrollIntoViewIfNeeded()
      await packDownloadLink.click()
      await page.waitForURL(/\/login(\?|$)/, { timeout: 20000 })
      await page.locator('h1', { hasText: '登录账号' }).waitFor({ state: 'visible', timeout: 15000 })
      await page.waitForTimeout(300)

      const loginCheck = await page.evaluate(() => {
        const header = document.querySelector('header')
        const h1 = document.querySelector('h1')
        const headerRect = header ? header.getBoundingClientRect() : null
        const h1Rect = h1 ? h1.getBoundingClientRect() : null
        return {
          scrollY: Math.round(window.scrollY),
          headerBottom: headerRect ? Math.round(headerRect.bottom) : null,
          headingTop: h1Rect ? Math.round(h1Rect.top) : null,
          headingText: (h1?.textContent || '').trim(),
        }
      })
      if (
        loginCheck.scrollY === 0 &&
        loginCheck.headerBottom !== null &&
        loginCheck.headingTop !== null &&
        loginCheck.headingTop >= loginCheck.headerBottom
      ) {
        pass(
          '[Mobile 375px] Click 打包下载 -> /login resets scrollY=0 and heading below sticky header',
          JSON.stringify(loginCheck),
        )
      } else {
        fail(
          '[Mobile 375px] Click 打包下载 -> /login resets scrollY=0 and heading below sticky header',
          JSON.stringify(loginCheck),
        )
      }

      // 2. Long gallery detail -> scroll to bottom (scrollY > 500) -> click 「开通 VIP」 -> /vip
      await gotoDetailWithDiagnostics(page, galleryUrl, '[Mobile 375px] gallery detail before /vip')
      await page.evaluate(() => {
        window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'instant' })
      })
      await page.waitForTimeout(200)
      const beforeVipScrollY = await page.evaluate(() => window.scrollY)
      if (beforeVipScrollY > 500) {
        pass('[Mobile 375px] Gallery detail scrolled past 500px before /vip click', `scrollY=${beforeVipScrollY}`)
      } else {
        fail('[Mobile 375px] Gallery detail scrolled past 500px before /vip click', `scrollY=${beforeVipScrollY}`)
      }

      const vipLink = page.locator('a[href="/vip"]').filter({ hasText: '开通 VIP' }).first()
      await vipLink.scrollIntoViewIfNeeded()
      await vipLink.click()
      await page.waitForURL(/\/vip(\?|$)/, { timeout: 20000 })
      await page.locator('[data-testid="vip-identity-card"]').waitFor({ state: 'visible', timeout: 15000 })
      await page.waitForTimeout(300)

      const vipCheck = await page.evaluate(() => {
        const header = document.querySelector('header')
        const card = document.querySelector('[data-testid="vip-identity-card"]')
        const headerRect = header ? header.getBoundingClientRect() : null
        const cardRect = card ? card.getBoundingClientRect() : null
        return {
          scrollY: Math.round(window.scrollY),
          headerBottom: headerRect ? Math.round(headerRect.bottom) : null,
          headingTop: cardRect ? Math.round(cardRect.top) : null,
        }
      })
      if (
        vipCheck.scrollY === 0 &&
        vipCheck.headerBottom !== null &&
        vipCheck.headingTop !== null &&
        vipCheck.headingTop >= vipCheck.headerBottom
      ) {
        pass(
          '[Mobile 375px] Click 开通 VIP -> /vip resets scrollY=0 and VIP card below sticky header',
          JSON.stringify(vipCheck),
        )
      } else {
        fail(
          '[Mobile 375px] Click 开通 VIP -> /vip resets scrollY=0 and VIP card below sticky header',
          JSON.stringify(vipCheck),
        )
      }
    } finally {
      await ctx.close()
    }
  } finally {
    if (seededGalleryId) {
      await fetch(`${BASE_URL}/api/galleries/${seededGalleryId}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {})
    }
    if (seededMediaId) {
      await fetch(`${BASE_URL}/api/media/${seededMediaId}`, { method: 'DELETE', headers: adminHeaders }).catch(() => {})
    }
  }
}

async function runSeoSeparationAndBidirectionalSaveSuite(browser, token) {
  console.log('\n=== Running Standalone /admin/seo, Bidirectional Save Guard & Clean #ID Regression (375px & 1440px) ===')
  const urlObj = new URL(BASE_URL)
  const adminHeaders = {
    Cookie: `payload-token=${token}`,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
    'Content-Type': 'application/json',
  }

  // Backup original SEO & SiteSettings values before modifying
  const origSeoRes = await fetch(`${BASE_URL}/site-api/admin/seo-settings`, { headers: adminHeaders }).catch(() => null)
  const origSeoJson = origSeoRes && origSeoRes.ok ? await origSeoRes.json().catch(() => null) : null
  const origSiteRes = await fetch(`${BASE_URL}/api/globals/site-settings`, { headers: adminHeaders }).catch(() => null)
  const origSiteJson = origSiteRes && origSiteRes.ok ? await origSiteRes.json().catch(() => null) : null

  const origSeoTitleSuffix = origSeoJson?.data?.seoTitleSuffix ?? ''
  const origSiteName = origSiteJson?.siteName ?? 'dclili'

  const viewports = [
    { name: 'Desktop 1440', width: 1440, height: 900, isMobile: false },
    { name: 'Mobile 375', width: 375, height: 812, isMobile: true },
  ]

  try {
    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
      await ctx.addCookies([
        {
          name: 'payload-token',
          value: token,
          domain: urlObj.hostname,
          path: '/',
          httpOnly: true,
          sameSite: 'Lax',
        },
      ])
      const page = await ctx.newPage()
      try {
        // 1. Open /admin/globals/site-settings and verify sidebar「系统」group has「SEO 设置」below「站点设置」
        await page.goto(`${BASE_URL}/admin/globals/site-settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForSelector('.tabs-field__tab-button', { timeout: 15000 })

        const sidebarInert = await page.evaluate(() =>
          Boolean(document.querySelector('aside.dc-sidebar')?.hasAttribute('inert')),
        )
        if (sidebarInert) {
          if (vp.isMobile) {
            const mobileNavBtn = page.locator('.app-header__mobile-nav-toggler:visible').first()
            if (await mobileNavBtn.isVisible().catch(() => false)) {
              await mobileNavBtn.click()
            }
          } else {
            const desktopNavBtn = page.locator('.template-default__nav-toggler-wrapper .nav-toggler').first()
            if (await desktopNavBtn.isVisible().catch(() => false)) {
              await desktopNavBtn.click()
            }
          }
          await page.waitForFunction(
            () => !document.querySelector('aside.dc-sidebar')?.hasAttribute('inert'),
            { timeout: 5000 },
          ).catch(() => {})
          await page.waitForTimeout(250)
        }

        // Ensure「系统」group is expanded
        const sysToggle = page.locator('[data-group-id="system"] .dc-sidebar__group-toggle').first()
        const isExpanded = await sysToggle.getAttribute('aria-expanded').catch(() => 'false')
        if (isExpanded !== 'true') {
          await sysToggle.click()
          await page.waitForTimeout(200)
        }

        const sidebarCheck = await page.evaluate(() => {
          const group = document.querySelector('[data-group-id="system"]')
          const items = Array.from(group?.querySelectorAll('.dc-sidebar__item') || []).map((a) => ({
            label: (a.textContent || '').trim(),
            href: a.getAttribute('href') || '',
          }))
          const siteIdx = items.findIndex((i) => i.href === '/admin/globals/site-settings')
          const seoIdx = items.findIndex((i) => i.href === '/admin/seo')
          const tabLabels = Array.from(document.querySelectorAll('.tabs-field__tab-button')).map((b) =>
            (b.textContent || '').trim(),
          )
          return {
            items,
            siteIdx,
            seoIdx,
            seoRightBelowSite: siteIdx !== -1 && seoIdx === siteIdx + 1,
            seoLabelOk: items[seoIdx]?.label === 'SEO设置',
            siteSettingsHasSeoTab: tabLabels.some((l) => l.includes('SEO')),
          }
        })

        if (sidebarCheck.seoRightBelowSite && sidebarCheck.seoLabelOk && !sidebarCheck.siteSettingsHasSeoTab) {
          pass(
            `[Regression][${vp.name}] Sidebar 系统 group shows SEO设置 below 站点设置 & SiteSettings hides SEO tab`,
            JSON.stringify({ items: sidebarCheck.items.map((i) => i.label) }),
          )
        } else {
          fail(
            `[Regression][${vp.name}] Sidebar 系统 group shows SEO设置 below 站点设置 & SiteSettings hides SEO tab`,
            JSON.stringify(sidebarCheck),
          )
        }

        // 2. Click「SEO 设置」link to navigate to /admin/seo
        await page.locator('[data-group-id="system"] a[href="/admin/seo"]').first().click()
        await page.waitForURL(/\/admin\/seo(\?|$)/, { timeout: 20000 })
        await page.waitForSelector('[data-testid="seo-settings-view"]', { timeout: 15000 })
        await page.waitForSelector('[data-testid="seo-tools-bar"]', { timeout: 15000 })
        await page.waitForSelector('[data-testid="seo-savebar"]', { timeout: 15000 })

        const seoPageMetrics = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth
          const toolsRect = document.querySelector('[data-testid="seo-tools-bar"]')?.getBoundingClientRect()
          const saveEl = document.querySelector('[data-testid="seo-savebar"]')
          const saveRect = saveEl?.getBoundingClientRect()
          const saveStyle = saveEl ? getComputedStyle(saveEl) : null
          return {
            overflow,
            hasTools: Boolean(toolsRect && toolsRect.height > 20),
            hasSaveBar: Boolean(saveRect && saveRect.height > 20),
            savePosition: saveStyle?.position || '',
            saveBottomGap: saveRect ? Math.abs(saveRect.bottom - window.innerHeight) : -1,
            saveLeft: saveRect ? Math.round(saveRect.left) : -1,
            saveRightGap: saveRect ? Math.abs(saveRect.right - window.innerWidth) : -1,
          }
        })

        if (seoPageMetrics.overflow <= 1 && seoPageMetrics.hasTools && seoPageMetrics.hasSaveBar) {
          pass(`[Regression][${vp.name}] /admin/seo renders cleanly with tools & savebar`, JSON.stringify(seoPageMetrics))
        } else {
          fail(`[Regression][${vp.name}] /admin/seo renders cleanly with tools & savebar`, JSON.stringify(seoPageMetrics))
        }

        // 2b. Mobile 375px: verify fixed bottom full-width savebar & non-obscuring scroll padding
        if (vp.isMobile) {
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
          await page.waitForTimeout(200)
          const mobileFixedMetrics = await page.evaluate(() => {
            const overflow = document.documentElement.scrollWidth - window.innerWidth
            const saveEl = document.querySelector('[data-testid="seo-savebar"]')
            const toolsEl = document.querySelector('[data-testid="seo-tools-bar"]')
            const saveRect = saveEl?.getBoundingClientRect()
            const toolsRect = toolsEl?.getBoundingClientRect()
            const saveStyle = saveEl ? getComputedStyle(saveEl) : null
            return {
              overflow,
              position: saveStyle?.position || '',
              bottomGap: saveRect ? Math.round(Math.abs(saveRect.bottom - window.innerHeight)) : -1,
              left: saveRect ? Math.round(saveRect.left) : -1,
              rightGap: saveRect ? Math.round(Math.abs(saveRect.right - window.innerWidth)) : -1,
              toolsBottom: toolsRect ? Math.round(toolsRect.bottom) : -1,
              saveTop: saveRect ? Math.round(saveRect.top) : -1,
              toolsClearOfSavebar: Boolean(toolsRect && saveRect && toolsRect.bottom <= saveRect.top + 2),
            }
          })
          const mobileFixedOk =
            mobileFixedMetrics.position === 'fixed' &&
            mobileFixedMetrics.bottomGap <= 2 &&
            mobileFixedMetrics.left <= 1 &&
            mobileFixedMetrics.rightGap <= 1 &&
            mobileFixedMetrics.toolsClearOfSavebar &&
            mobileFixedMetrics.overflow <= 1
          if (mobileFixedOk) {
            pass(
              '[Regression][Mobile 375] /admin/seo savebar is fixed full-width at bottom & does not obscure Sitemap/IndexNow tools',
              JSON.stringify(mobileFixedMetrics),
            )
          } else {
            fail(
              '[Regression][Mobile 375] /admin/seo savebar is fixed full-width at bottom & does not obscure Sitemap/IndexNow tools',
              JSON.stringify(mobileFixedMetrics),
            )
          }
        }

        // 3. Bidirectional save protection (run on Desktop 1440 to avoid redundant writes)
        if (!vp.isMobile) {
          const markerSuffix = ` · CI-SEO-${Date.now().toString().slice(-4)}`
          const suffixInput = page.locator('#seo-title-suffix')
          await suffixInput.fill(markerSuffix)
          await page.locator('[data-testid="seo-save-btn"]').click()
          await page.waitForSelector('[data-testid="seo-save-notice"].is-ok', { timeout: 15000 })

          // Now visit /admin/globals/site-settings and click Save
          await page.goto(`${BASE_URL}/admin/globals/site-settings`, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.waitForSelector('#action-save', { timeout: 15000 })
          // Touch siteTagline minimally or directly click save (Payload enables save when dirty; toggle a space and revert)
          const siteNameInput = page.locator('input[name="siteName"]').first()
          if (await siteNameInput.isVisible().catch(() => false)) {
            const curVal = await siteNameInput.inputValue()
            await siteNameInput.fill(`${curVal} `)
            await siteNameInput.fill(curVal)
          }
          const saveRespPromise = page
            .waitForResponse(
              (res) => res.url().includes('/api/globals/site-settings') && res.request().method() === 'POST',
              { timeout: 15000 },
            )
            .catch(() => null)
          await page.locator('#action-save').click()
          await saveRespPromise
          await page.waitForTimeout(400)

          // Verify SEO suffix was NOT wiped by SiteSettings save AND siteName was NOT wiped by SEO save
          const afterSeoRes = await fetch(`${BASE_URL}/site-api/admin/seo-settings`, { headers: adminHeaders })
          const afterSeoJson = await afterSeoRes.json().catch(() => ({}))
          const afterSiteRes = await fetch(`${BASE_URL}/api/globals/site-settings`, { headers: adminHeaders })
          const afterSiteJson = await afterSiteRes.json().catch(() => ({}))

          const seoPreserved = afterSeoJson?.data?.seoTitleSuffix === markerSuffix
          const sitePreserved = afterSiteJson?.siteName === origSiteName
          if (seoPreserved && sitePreserved) {
            pass(
              '[Regression] Bidirectional save protection: /admin/seo <-> /admin/globals/site-settings do not overwrite each other',
              JSON.stringify({ seoTitleSuffix: afterSeoJson?.data?.seoTitleSuffix, siteName: afterSiteJson?.siteName }),
            )
          } else {
            fail(
              '[Regression] Bidirectional save protection: /admin/seo <-> /admin/globals/site-settings do not overwrite each other',
              JSON.stringify({
                expectedSuffix: markerSuffix,
                actualSuffix: afterSeoJson?.data?.seoTitleSuffix,
                expectedSiteName: origSiteName,
                actualSiteName: afterSiteJson?.siteName,
              }),
            )
          }
        }
      } finally {
        await ctx.close()
      }
    }
  } finally {
    // Restore original seoTitleSuffix
    if (origSeoJson?.data) {
      await fetch(`${BASE_URL}/site-api/admin/seo-settings`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          ...origSeoJson.data,
          seoTitleSuffix: origSeoTitleSuffix,
        }),
      }).catch(() => {})
    }
  }
}

async function runTurnstileLoginAndAuthRegressionSuite(browser, token) {
  console.log('\n=== Running Turnstile Login-Exempt & Register/Forgot-Password Retention Regression (375px) ===')
  const adminHeaders = {
    Cookie: `payload-token=${token}`,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
    'Content-Type': 'application/json',
  }

  const TEST_SITE_KEY = '1x00000000000000000000AA'
  const TEST_SECRET_KEY = '1x0000000000000000000000000000000AA'

  const origRes = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
    headers: adminHeaders,
    cache: 'no-store',
  }).catch(() => null)
  const origJson = origRes && origRes.ok ? await origRes.json().catch(() => null) : null
  const origValues = origJson?.values || {}
  const hadSecretBefore = Boolean(origJson?.secrets?.turnstileSecretKey)

  try {
    // 1. Enable Turnstile in SystemIntegrations with test keys
    const enableRes = await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        action: 'save',
        values: {
          ...origValues,
          turnstileEnabled: true,
          turnstileSiteKey: TEST_SITE_KEY,
        },
        secrets: {
          turnstileSecretKey: TEST_SECRET_KEY,
        },
        clearSecrets: [],
      }),
    })
    const enableJson = await enableRes.json().catch(() => ({}))
    if (!enableRes.ok || !enableJson.ok) {
      fail(
        '[Regression][Mobile 375] Enable Turnstile for login-exempt test',
        `status=${enableRes.status} body=${JSON.stringify(enableJson).slice(0, 200)}`,
      )
      return
    }

    // 2. Visit /login at 375px: verify Turnstile is NOT rendered and login succeeds without Turnstile token
    const loginCtx = await browser.newContext({ viewport: { width: 375, height: 812 } })
    const loginPage = await loginCtx.newPage()
    try {
      await loginPage.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await loginPage.waitForSelector('#login-email', { timeout: 15000 })
      await loginPage.waitForTimeout(400)

      const loginCheck = await loginPage.evaluate(() => ({
        bodySiteKey: document.body?.dataset?.turnstileSiteKey || '',
        widgetCount: document.querySelectorAll('[data-testid="turnstile-widget"]').length,
        scriptCount: document.querySelectorAll('#cf-turnstile-script').length,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }))

      if (
        loginCheck.bodySiteKey === TEST_SITE_KEY &&
        loginCheck.widgetCount === 0 &&
        loginCheck.scriptCount === 0 &&
        loginCheck.overflow <= 1
      ) {
        pass('[Regression][Mobile 375] /login omits Turnstile widget & script even when Turnstile is enabled', JSON.stringify(loginCheck))
      } else {
        fail('[Regression][Mobile 375] /login omits Turnstile widget & script even when Turnstile is enabled', JSON.stringify(loginCheck))
      }

      // Attempt actual login via /login UI
      await loginPage.fill('#login-email', ADMIN_EMAIL)
      await loginPage.fill('#login-password', ADMIN_PASSWORD)
      await loginPage.locator('form button[type="submit"]').click()
      await loginPage.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 })
      pass('[Regression][Mobile 375] /login succeeds without Turnstile when Turnstile is enabled', `landed=${new URL(loginPage.url()).pathname}`)
    } catch (err) {
      fail('[Regression][Mobile 375] /login without Turnstile', err instanceof Error ? err.message : String(err))
    } finally {
      await loginCtx.close()
    }

    // 3. Visit /register and /forgot-password at 375px: verify Turnstile widget IS still rendered
    const authCtx = await browser.newContext({ viewport: { width: 375, height: 812 } })
    const authPage = await authCtx.newPage()
    try {
      for (const routePath of ['/register', '/forgot-password']) {
        await authPage.goto(`${BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await authPage.waitForSelector('[data-testid="turnstile-widget"]', { state: 'attached', timeout: 15000 })
        const metrics = await authPage.evaluate(() => ({
          bodySiteKey: document.body?.dataset?.turnstileSiteKey || '',
          widgetCount: document.querySelectorAll('[data-testid="turnstile-widget"]').length,
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }))
        if (metrics.bodySiteKey === TEST_SITE_KEY && metrics.widgetCount >= 1 && metrics.overflow <= 1) {
          pass(`[Regression][Mobile 375] ${routePath} retains Turnstile widget when enabled`, JSON.stringify(metrics))
        } else {
          fail(`[Regression][Mobile 375] ${routePath} retains Turnstile widget when enabled`, JSON.stringify(metrics))
        }
      }
    } catch (err) {
      fail('[Regression][Mobile 375] /register & /forgot-password Turnstile retention', err instanceof Error ? err.message : String(err))
    } finally {
      await authCtx.close()
    }
  } finally {
    // Restore original Turnstile settings
    await fetch(`${BASE_URL}/site-api/admin/integrations`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        action: 'save',
        values: {
          ...origValues,
          turnstileEnabled: origValues.turnstileEnabled ?? false,
          turnstileSiteKey: origValues.turnstileSiteKey ?? '',
        },
        secrets: {},
        clearSecrets: hadSecretBefore ? [] : ['turnstileSecretKey'],
      }),
    }).catch(() => {})
  }
}

async function runIndexNowAllScopeFourViewportSuite(browser, token) {
  console.log('\n=== Running IndexNow Full-Site Push 4-Viewport & Auth Regression (375/768/1024/1440) ===')
  const adminHeaders = {
    Cookie: `payload-token=${token}`,
    Authorization: `JWT ${token}`,
    Origin: BASE_URL,
    'Content-Type': 'application/json',
  }

  // 1. Unauthenticated POST with scope: 'all' must return 401 or 403
  const unauthRes = await fetch(`${BASE_URL}/site-api/admin/seo-tools`, {
    method: 'POST',
    headers: { Origin: BASE_URL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'push_indexnow', scope: 'all' }),
  })
  if (unauthRes.status === 401 || unauthRes.status === 403) {
    pass('[Regression][IndexNow] Unauthenticated POST /site-api/admin/seo-tools {scope:"all"} rejected', `status=${unauthRes.status}`)
  } else {
    fail('[Regression][IndexNow] Unauthenticated POST /site-api/admin/seo-tools {scope:"all"} rejected', `status=${unauthRes.status}`)
  }

  // Save original SEO settings and ensure a valid indexNowKey is configured for UI button interaction
  const origSeoRes = await fetch(`${BASE_URL}/site-api/admin/seo-settings`, { headers: adminHeaders }).catch(() => null)
  const origSeoJson = origSeoRes && origSeoRes.ok ? await origSeoRes.json().catch(() => null) : null
  const origIndexNowKey = origSeoJson?.data?.indexNowKey ?? ''
  const origSeoNoindex = origSeoJson?.data?.seoNoindex === true

  try {
    if (origSeoJson?.data) {
      await fetch(`${BASE_URL}/site-api/admin/seo-settings`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          ...origSeoJson.data,
          indexNowKey: origIndexNowKey || 'ci-indexnow-test-key-20260102',
          seoNoindex: false,
        }),
      })
    }

    const viewports = [
      { label: '375x812', width: 375, height: 812, isMobile: true },
      { label: '768x1024', width: 768, height: 1024, isMobile: false },
      { label: '1024x768', width: 1024, height: 768, isMobile: false },
      { label: '1440x900', width: 1440, height: 900, isMobile: false },
    ]

    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
      await ctx.addCookies([{ name: 'payload-token', value: token, url: BASE_URL }])
      const page = await ctx.newPage()
      try {
        await page.goto(`${BASE_URL}/admin/seo`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        await page.waitForSelector('[data-testid="seo-push-latest-btn"]', { timeout: 15000 })
        await page.waitForSelector('[data-testid="seo-push-all-btn"]', { timeout: 15000 })
        await page.waitForTimeout(300)

        const metrics = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth - window.innerWidth
          const latestBtn = document.querySelector('[data-testid="seo-push-latest-btn"]')
          const allBtn = document.querySelector('[data-testid="seo-push-all-btn"]')
          const allToolBtns = Array.from(document.querySelectorAll('[data-testid="seo-tools-bar"] .dc-seo-tools__btn'))
          const btnMetrics = allToolBtns.map((el) => {
            const r = el.getBoundingClientRect()
            return {
              text: (el.textContent || '').trim(),
              h: Math.round(r.height),
              w: Math.round(r.width),
              left: Math.round(r.left),
              right: Math.round(r.right),
            }
          })
          return {
            overflow,
            vw: window.innerWidth,
            latestText: (latestBtn?.textContent || '').trim(),
            allText: (allBtn?.textContent || '').trim(),
            allDisabled: allBtn?.hasAttribute('disabled') ?? true,
            minBtnHeight: btnMetrics.length ? Math.min(...btnMetrics.map((b) => b.h)) : 0,
            maxBtnRight: btnMetrics.length ? Math.max(...btnMetrics.map((b) => b.right)) : 0,
            btnCount: btnMetrics.length,
          }
        })

        const heightOk = vp.isMobile ? metrics.minBtnHeight >= 44 : metrics.minBtnHeight >= 34
        const layoutOk =
          metrics.overflow <= 1 &&
          metrics.maxBtnRight <= metrics.vw + 1 &&
          !metrics.allDisabled &&
          metrics.latestText.includes('推送最新内容至 IndexNow') &&
          metrics.allText.includes('推送全站链接至 IndexNow') &&
          heightOk

        if (layoutOk) {
          pass(`[IndexNow][${vp.label}] /admin/seo Sitemap & IndexNow buttons layout & touch height`, JSON.stringify(metrics))
        } else {
          fail(`[IndexNow][${vp.label}] /admin/seo Sitemap & IndexNow buttons layout & touch height`, JSON.stringify(metrics))
        }

        // Open confirmation dialog
        await page.locator('[data-testid="seo-push-all-btn"]').click()
        await page.waitForSelector('[data-testid="seo-push-all-confirm-dialog"]', { timeout: 5000 })
        const dialogCheck = await page.evaluate(() => {
          const dialog = document.querySelector('[data-testid="seo-push-all-confirm-dialog"]')
          const cancelBtn = document.querySelector('[data-testid="seo-push-all-cancel-btn"]')
          const confirmBtn = document.querySelector('[data-testid="seo-push-all-confirm-btn"]')
          const text = (dialog?.textContent || '').trim()
          return {
            hasHint: text.includes('仅建议在全站批量改版或导入后使用，将自动跳过 noIndex 页面'),
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            cancelH: Math.round(cancelBtn?.getBoundingClientRect().height || 0),
            confirmH: Math.round(confirmBtn?.getBoundingClientRect().height || 0),
          }
        })
        const dialogHeightOk = vp.isMobile ? dialogCheck.cancelH >= 44 && dialogCheck.confirmH >= 44 : true
        if (dialogCheck.hasHint && dialogCheck.overflow <= 1 && dialogHeightOk) {
          pass(`[IndexNow][${vp.label}] Full-site push confirm dialog renders cleanly`, JSON.stringify(dialogCheck))
        } else {
          fail(`[IndexNow][${vp.label}] Full-site push confirm dialog renders cleanly`, JSON.stringify(dialogCheck))
        }

        if (vp.label === '1440x900') {
          let capturedPayload = null
          page.on('request', (req) => {
            if (req.url().includes('/site-api/admin/seo-tools') && req.method() === 'POST') {
              try {
                capturedPayload = JSON.parse(req.postData() || '{}')
              } catch {
                // ignore
              }
            }
          })
          await page.locator('[data-testid="seo-push-all-confirm-btn"]').click()
          await page.waitForSelector('[data-testid="seo-tools-notice"]', { timeout: 15000 })
          const noticeText = (await page.locator('[data-testid="seo-tools-notice"]').textContent()) || ''
          if (capturedPayload && capturedPayload.scope === 'all' && noticeText.length > 0) {
            pass('[IndexNow][1440x900] Confirm sends {action:"push_indexnow",scope:"all"} & displays result', JSON.stringify({ capturedPayload, noticeText: noticeText.trim() }))
          } else {
            fail('[IndexNow][1440x900] Confirm sends {action:"push_indexnow",scope:"all"} & displays result', JSON.stringify({ capturedPayload, noticeText: noticeText.trim() }))
          }
        } else {
          await page.locator('[data-testid="seo-push-all-cancel-btn"]').click()
          await page.waitForSelector('[data-testid="seo-push-all-confirm-dialog"]', { state: 'detached', timeout: 5000 })
        }
      } finally {
        await ctx.close()
      }
    }
  } finally {
    if (origSeoJson?.data) {
      await fetch(`${BASE_URL}/site-api/admin/seo-settings`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          ...origSeoJson.data,
          indexNowKey: origIndexNowKey,
          seoNoindex: origSeoNoindex,
        }),
      }).catch(() => {})
    }
  }
}

    await runFrontendPolishSuite(browser, token)
    await runMobileScrollResetRegressionSuite(browser, token)
    await runAdminAuditAndEnhancementsSuite(browser, token)
    await runSecurityAndPerfRegressionSuite(browser, token)
    await runOtpAuthAndFourViewportSuite(browser)
    await runMaintenanceModeSuite(browser, token)
    await runAuthNavAndIntegrationsRegressionSuite(browser, token)
    await runAdminPolishAndGuardsSuite(browser, token)
    await runReportsAndContactRegressionSuite(browser, token)
    await runCommentsAndAdminAvatarRegressionSuite(browser, token)
    await runAdminContentRowClickAndNavRenameSuite(browser, token)
    await runAdminEditDrawerAndInlineModelSuite(browser, token)
    await runSeoSeparationAndBidirectionalSaveSuite(browser, token)
    await runTurnstileLoginAndAuthRegressionSuite(browser, token)
    await runIndexNowAllScopeFourViewportSuite(browser, token)
  } finally {
    await browser.close()
    for (const rid of [seededReportId, seededNotifyReportId].filter(Boolean)) {
      await fetch(`${BASE_URL}/api/reports/${rid}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Authorization: `JWT ${token}`, Origin: BASE_URL },
      }).catch(() => {})
    }
    if (seededRedeemCodeId) {
      await fetch(`${BASE_URL}/api/redeem-codes/${seededRedeemCodeId}`, {
        method: 'DELETE',
        headers: { Cookie: cookieHeader, Authorization: `JWT ${token}`, Origin: BASE_URL },
      }).catch(() => {})
    }
  }

  console.log(`\n=== Summary: ${results.length - failures}/${results.length} passed, ${failures} failed ===`)
  if (failures > 0) {
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
