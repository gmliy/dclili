/**
 * 维护模式独立 HTML 页面渲染器。
 *
 * 刻意不依赖任何应用 bundle / 外部资源：全部样式与脚本内联，
 * 即使应用静态资源异常也能完整呈现（真实 HTTP 503 响应体由 src/proxy.ts 发出）。
 * 审美约束：纯黑白高级灰、零彩噪；浅/深色自适应（prefers-color-scheme）；
 * prefers-reduced-motion 时关闭全部动效。
 */
import { resolveMaintenanceContact, type MaintenanceGateState } from './maintenanceGate'

export const MAINTENANCE_DEFAULT_TITLE = '网站维护中'
export const MAINTENANCE_DEFAULT_MESSAGE =
  '我们正在对系统进行升级维护，请稍后再访问。感谢你的理解与支持。'

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderMaintenancePage(state: MaintenanceGateState): string {
  const title = state.title || MAINTENANCE_DEFAULT_TITLE
  const message = state.message?.trim() || MAINTENANCE_DEFAULT_MESSAGE
  const contact = resolveMaintenanceContact(state)

  const etaMs = state.etaIso ? Date.parse(state.etaIso) : Number.NaN
  const hasFutureEta = Number.isFinite(etaMs) && etaMs > Date.now()

  const countdownBlock = hasFutureEta
    ? `
      <div id="mm-countdown" class="mm-countdown" data-eta="${escapeHtml(state.etaIso || '')}" role="timer" aria-live="off">
        <div class="mm-unit"><span class="mm-num" id="mm-d">--</span><span class="mm-label">天</span></div>
        <div class="mm-unit"><span class="mm-num" id="mm-h">--</span><span class="mm-label">时</span></div>
        <div class="mm-unit"><span class="mm-num" id="mm-m">--</span><span class="mm-label">分</span></div>
        <div class="mm-unit"><span class="mm-num" id="mm-s">--</span><span class="mm-label">秒</span></div>
      </div>
      <p id="mm-expired" class="mm-expired" style="display:none">即将恢复，请刷新重试</p>`
    : `
      <p id="mm-expired" class="mm-expired"${Number.isFinite(etaMs) ? '' : ' style="display:none"'}>即将恢复，请刷新重试</p>`

  const contactBlock = contact
    ? `<a id="mm-contact" class="mm-btn mm-btn-ghost" href="${escapeHtml(contact.href)}"${/^https?:\/\//i.test(contact.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(contact.label)}</a>`
    : ''

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="color-scheme" content="light dark" />
<title>${escapeHtml(title)} · DCLILI</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { height: 100%; }
  body {
    min-height: 100svh;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow-x: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
    background: var(--mm-bg);
    color: var(--mm-fg);
    --mm-bg: #fafafa;
    --mm-fg: #161616;
    --mm-muted: #6f6f6f;
    --mm-line: #e3e3e3;
    --mm-dot: rgba(22, 22, 22, 0.16);
  }
  @media (prefers-color-scheme: dark) {
    body {
      --mm-bg: #0a0a0a;
      --mm-fg: #f0f0f0;
      --mm-muted: #9a9a9a;
      --mm-line: #272727;
      --mm-dot: rgba(240, 240, 240, 0.13);
    }
  }

  /* 微光点阵背景：缓慢呼吸 */
  .mm-dots {
    position: fixed;
    inset: 0;
    pointer-events: none;
    background-image: radial-gradient(var(--mm-dot) 1px, transparent 1.6px);
    background-size: 26px 26px;
    animation: mm-breathe 7s ease-in-out infinite;
  }
  @keyframes mm-breathe {
    0%, 100% { opacity: 0.35; }
    50% { opacity: 0.8; }
  }

  .mm-main {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 620px;
    padding: 56px 22px;
    text-align: center;
  }

  /* 极简轨道：虚线椭圆流光 + 折纸飞机微动效 */
  .mm-orbit { width: min(240px, 64vw); height: auto; margin: 0 auto; color: var(--mm-fg); }
  .mm-ring { animation: mm-ring-flow 16s linear infinite; }
  @keyframes mm-ring-flow { to { stroke-dashoffset: -120; } }
  .mm-plane {
    transform-box: fill-box;
    transform-origin: center;
    animation: mm-plane-float 5.5s ease-in-out infinite;
  }
  @keyframes mm-plane-float {
    0%, 100% { transform: translate(0, 0) rotate(0deg); }
    50% { transform: translate(2px, -4px) rotate(-3.5deg); }
  }

  .mm-wordmark {
    margin-top: 18px;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.62em;
    text-indent: 0.62em;
    color: var(--mm-muted);
  }

  .mm-title {
    margin-top: 26px;
    font-size: clamp(21px, 4.4vw, 27px);
    font-weight: 600;
    letter-spacing: 0.05em;
    line-height: 1.5;
  }
  .mm-message {
    margin: 14px auto 0;
    max-width: 36ch;
    font-size: 14px;
    line-height: 2;
    color: var(--mm-muted);
    white-space: pre-line;
    overflow-wrap: break-word;
  }

  /* 细线流光进度条 */
  .mm-progress {
    position: relative;
    width: 180px;
    height: 1px;
    margin: 34px auto 0;
    background: var(--mm-line);
    overflow: hidden;
  }
  .mm-progress::after {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    width: 42%;
    height: 100%;
    background: linear-gradient(90deg, transparent, var(--mm-fg), transparent);
    transform: translateX(-120%);
    animation: mm-flow 2.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  @keyframes mm-flow { to { transform: translateX(340%); } }

  .mm-countdown {
    display: flex;
    justify-content: center;
    margin-top: 30px;
  }
  .mm-unit {
    position: relative;
    min-width: 68px;
    padding: 0 14px;
  }
  .mm-unit + .mm-unit::before {
    content: "";
    position: absolute;
    left: 0;
    top: 16%;
    height: 68%;
    width: 1px;
    background: var(--mm-line);
  }
  .mm-num {
    display: block;
    font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    font-variant-numeric: tabular-nums;
    font-size: 30px;
    font-weight: 600;
    line-height: 1.2;
  }
  .mm-label {
    display: block;
    margin-top: 7px;
    font-size: 11px;
    letter-spacing: 0.34em;
    text-indent: 0.34em;
    color: var(--mm-muted);
  }
  .mm-expired {
    margin-top: 30px;
    font-size: 14px;
    letter-spacing: 0.1em;
    color: var(--mm-fg);
  }

  .mm-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
    margin-top: 34px;
  }
  .mm-btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 42px;
    padding: 10px 26px;
    border: 1px solid var(--mm-fg);
    border-radius: 3px;
    background: var(--mm-fg);
    color: var(--mm-bg);
    font-size: 13px;
    font-family: inherit;
    letter-spacing: 0.12em;
    text-indent: 0.12em;
    text-decoration: none;
    cursor: pointer;
    transition: opacity 0.2s ease;
  }
  .mm-btn:hover { opacity: 0.82; }
  .mm-btn-ghost { background: transparent; color: var(--mm-fg); }

  .mm-admin-link {
    display: inline-block;
    margin-top: 40px;
    padding-bottom: 3px;
    font-size: 12px;
    letter-spacing: 0.18em;
    text-indent: 0.18em;
    color: var(--mm-muted);
    text-decoration: none;
    border-bottom: 1px dashed var(--mm-line);
    transition: color 0.2s ease, border-color 0.2s ease;
  }
  .mm-admin-link:hover { color: var(--mm-fg); border-bottom-color: var(--mm-muted); }

  .mm-status-code {
    margin-top: 46px;
    font-size: 10px;
    letter-spacing: 0.3em;
    text-indent: 0.3em;
    color: var(--mm-muted);
    opacity: 0.75;
  }

  @media (max-width: 400px) {
    .mm-unit { min-width: 58px; padding: 0 9px; }
    .mm-num { font-size: 25px; }
  }

  /* 无障碍降级：关闭全部动效（倒计时为纯文本更新，保留） */
  @media (prefers-reduced-motion: reduce) {
    .mm-dots, .mm-ring, .mm-plane, .mm-progress::after { animation: none !important; }
    .mm-btn, .mm-admin-link { transition: none !important; }
  }
</style>
</head>
<body>
  <div class="mm-dots" aria-hidden="true"></div>
  <main class="mm-main">
    <svg class="mm-orbit" viewBox="0 0 240 120" fill="none" aria-hidden="true" focusable="false">
      <ellipse class="mm-ring" cx="120" cy="62" rx="100" ry="40" stroke="currentColor" stroke-opacity="0.28" stroke-width="1" stroke-dasharray="3 7" stroke-linecap="round" />
      <g transform="translate(176, 14) rotate(18 11 11)">
        <g class="mm-plane">
          <path d="M22 2 L15 22 L11 13 L2 9 Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
          <path d="M22 2 L11 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </g>
      </g>
    </svg>
    <p class="mm-wordmark">DCLILI</p>
    <h1 class="mm-title">${escapeHtml(title)}</h1>
    <p class="mm-message">${escapeHtml(message)}</p>
    <div class="mm-progress" aria-hidden="true"></div>
    ${countdownBlock}
    <div class="mm-actions">
      <button type="button" id="mm-refresh" class="mm-btn">刷新页面</button>
      ${contactBlock}
    </div>
    <a class="mm-admin-link" href="/admin/login">管理员登录</a>
    <p class="mm-status-code">503 · SERVICE TEMPORARILY UNAVAILABLE</p>
  </main>
  <script>
    (function () {
      var cd = document.getElementById('mm-countdown');
      var note = document.getElementById('mm-expired');
      function pad(n) { return (n < 10 ? '0' : '') + n; }
      if (cd) {
        var eta = Date.parse(cd.getAttribute('data-eta') || '');
        var d = document.getElementById('mm-d');
        var h = document.getElementById('mm-h');
        var m = document.getElementById('mm-m');
        var s = document.getElementById('mm-s');
        function tick() {
          if (!isFinite(eta)) return;
          var diff = eta - Date.now();
          if (diff <= 0) {
            cd.style.display = 'none';
            if (note) note.style.display = 'block';
            return;
          }
          var t = Math.floor(diff / 1000);
          if (d) d.textContent = pad(Math.floor(t / 86400));
          if (h) h.textContent = pad(Math.floor((t % 86400) / 3600));
          if (m) m.textContent = pad(Math.floor((t % 3600) / 60));
          if (s) s.textContent = pad(t % 60);
          window.setTimeout(tick, 1000);
        }
        tick();
      }
      var btn = document.getElementById('mm-refresh');
      if (btn) btn.addEventListener('click', function () { window.location.reload(); });
    })();
  </script>
</body>
</html>`
}