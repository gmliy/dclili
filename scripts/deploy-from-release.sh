#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# dclili 服务器免编译拉取更新脚本（从 GitHub Release 拉取预构建产物）
#
# 安全与约束：
#   1. 严禁在服务器本地执行 pnpm build / next build 或触发任何原生依赖编译
#   2. 仅在 pnpm-lock.yaml 哈希变动时执行 pnpm install --prod --frozen-lockfile --ignore-scripts
#   3. 严格保留 .env、pgdata/、media/、public/media-videos/、backups/、imports/
#   4. 校验 SHA-256、CPU 架构与 Node 主版本；原子切换 .next；健康检查失败自动回滚
#
# 用法：
#   bash scripts/deploy-from-release.sh                 # 拉取最新 Release
#   bash scripts/deploy-from-release.sh release-abc1234 # 拉取指定 Tag 的 Release
#   bash scripts/deploy-from-release.sh --rollback      # 一键回滚到上一个已部署版本
#
# 可选环境变量（私有仓库可用）：
#   GITHUB_TOKEN   GitHub Personal Access Token（若仓库公开且未限流可不设）
#   GITHUB_REPO    覆盖仓库地址，默认自动从 git origin 解析（如 gmliy/dclili）
#   SERVICE_NAME   systemd 服务名，默认 dclili
#   ALLOW_DIRTY    设为 1 允许跳过未提交改动检查（默认 0，严禁误覆盖）
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${APP_DIR}"

SERVICE_NAME="${SERVICE_NAME:-dclili}"
STATE_DIR="${APP_DIR}/.deploy-state"
PREV_NEXT_DIR="${APP_DIR}/.next.prev"
STAGING_NEXT_DIR="${APP_DIR}/.next.staging"
ALLOW_DIRTY="${ALLOW_DIRTY:-0}"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

if [[ "${EUID}" -eq 0 ]]; then
  SUDO=""
else
  SUDO="sudo"
fi

# 安全读取 .env 中的 PORT（仅用于本机 127.0.0.1 健康检查）
APP_PORT="3000"
if [[ -f "${APP_DIR}/.env" ]]; then
  ENV_PORT="$(grep -E '^PORT=' "${APP_DIR}/.env" | tail -n1 | cut -d= -f2- | tr -d '"\r'\'' ' || true)"
  if [[ -n "${ENV_PORT}" && "${ENV_PORT}" =~ ^[0-9]+$ ]]; then
    APP_PORT="${ENV_PORT}"
  fi
fi

restart_and_check_health() {
  info "正在重启服务 ${SERVICE_NAME}.service..."
  ${SUDO} systemctl restart "${SERVICE_NAME}.service"

  info "等待健康检查 http://127.0.0.1:${APP_PORT}/site-api/health ..."
  local i
  for i in $(seq 1 15); do
    if ${SUDO} systemctl is-active --quiet "${SERVICE_NAME}.service"; then
      if curl -fsS --max-time 2 "http://127.0.0.1:${APP_PORT}/site-api/health" >/dev/null 2>&1; then
        ok "健康检查通过（HTTP 200）。"
        return 0
      fi
    fi
    sleep 2
  done
  return 1
}

rollback_release() {
  if [[ ! -d "${PREV_NEXT_DIR}" ]]; then
    error "未找到备份产物目录 ${PREV_NEXT_DIR}，无法自动回滚。"
    exit 1
  fi

  warn "开始回滚到上一个版本..."
  rm -rf "${STAGING_NEXT_DIR}"
  if [[ -d "${APP_DIR}/.next" ]]; then
    rm -rf "${APP_DIR}/.next.failed"
    mv "${APP_DIR}/.next" "${APP_DIR}/.next.failed"
  fi
  mv "${PREV_NEXT_DIR}" "${APP_DIR}/.next"

  if [[ -f "${STATE_DIR}/prev-sha" ]]; then
    local prev_sha
    prev_sha="$(cat "${STATE_DIR}/prev-sha")"
    if [[ -n "${prev_sha}" ]] && git cat-file -e "${prev_sha}^{commit}" 2>/dev/null; then
      info "回滚代码至 commit ${prev_sha}..."
      git checkout --force "${prev_sha}" >/dev/null 2>&1 || true
    fi
  fi

  if restart_and_check_health; then
    rm -rf "${APP_DIR}/.next.failed"
    ok "已成功回滚并恢复服务。"
    exit 0
  else
    error "回滚后服务仍未通过健康检查，请查看日志：${SUDO} journalctl -u ${SERVICE_NAME} -n 60 --no-pager"
    exit 1
  fi
}

if [[ "${1:-}" == "--rollback" ]]; then
  rollback_release
fi

TARGET_TAG="${1:-latest}"

# 基础工具检测
for cmd in git curl tar sha256sum node pnpm; do
  if ! command -v "${cmd}" >/dev/null 2>&1; then
    error "缺少必要命令：${cmd}"
    exit 1
  fi
done

# 保护工作区：检查已跟踪文件是否有未提交改动
if [[ "${ALLOW_DIRTY}" != "1" ]]; then
  DIRTY="$(git status --porcelain --untracked-files=no)"
  if [[ -n "${DIRTY}" ]]; then
    error "检测到已跟踪文件存在未提交改动，为防止覆盖已中止。请先处理改动或显式设置 ALLOW_DIRTY=1："
    echo "${DIRTY}" >&2
    exit 1
  fi
fi

# 自动解析 GitHub 仓库 owner/repo
resolve_github_repo() {
  if [[ -n "${GITHUB_REPO:-}" ]]; then
    echo "${GITHUB_REPO}"
    return 0
  fi
  local origin_url
  origin_url="$(git remote get-url origin 2>/dev/null || true)"
  if [[ "${origin_url}" =~ github\.com[:/]([^/]+/[^/.]+)(\.git)?$ ]]; then
    echo "${BASH_REMATCH[1]}"
    return 0
  fi
  return 1
}

REPO="$(resolve_github_repo || true)"
if [[ -z "${REPO}" ]]; then
  error "无法从 git origin 解析 GitHub 仓库名，请设置环境变量 GITHUB_REPO=owner/repo"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}" "${STAGING_NEXT_DIR}"' EXIT

mkdir -p "${STATE_DIR}"

# 1. 下载 Release 产物（优先 gh CLI，否则回退 GitHub REST API + curl）
download_release_assets() {
  local repo="$1"
  local tag="$2"
  local dest="$3"

  if command -v gh >/dev/null 2>&1 && ([[ -n "${GITHUB_TOKEN:-}" ]] || gh auth status >/dev/null 2>&1); then
    info "使用 gh CLI 从 ${repo} 下载 Release (${tag})..."
    local gh_args=(release download)
    if [[ "${tag}" != "latest" ]]; then
      gh_args+=("${tag}")
    fi
    gh_args+=(
      --repo "${repo}"
      --dir "${dest}"
      --pattern "dclili-next-build.tar.gz"
      --pattern "dclili-next-build.tar.gz.sha256"
      --pattern "build-meta.json"
    )
    GH_TOKEN="${GITHUB_TOKEN:-}" gh "${gh_args[@]}"
    return 0
  fi

  info "使用 GitHub Releases API 从 ${repo} 获取 Release (${tag})..."
  local api_url
  if [[ "${tag}" == "latest" ]]; then
    api_url="https://api.github.com/repos/${repo}/releases/latest"
  else
    api_url="https://api.github.com/repos/${repo}/releases/tags/${tag}"
  fi

  local curl_headers=(-H "Accept: application/vnd.github+json" -H "User-Agent: dclili-deploy")
  if [[ -n "${GITHUB_TOKEN:-}" ]]; then
    curl_headers+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
  fi

  local release_json="${dest}/release.json"
  if ! curl -fsSL "${curl_headers[@]}" "${api_url}" -o "${release_json}"; then
    error "获取 Release 元信息失败：${api_url}（如为私有仓库，请设置 GITHUB_TOKEN 环境变量）"
    exit 1
  fi

  node -e '
    const fs = require("node:fs");
    const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const wanted = ["dclili-next-build.tar.gz", "dclili-next-build.tar.gz.sha256", "build-meta.json"];
    const assets = Array.isArray(data.assets) ? data.assets : [];
    for (const name of wanted) {
      const a = assets.find((x) => x && x.name === name);
      if (!a) {
        console.error("Missing asset in release:", name);
        process.exit(1);
      }
      console.log(`${name}\t${a.url}\t${a.browser_download_url}`);
    }
  ' "${release_json}" > "${dest}/assets.tsv"

  while IFS=$'\t' read -r asset_name asset_api_url asset_dl_url; do
    info "下载 ${asset_name}..."
    if [[ -n "${GITHUB_TOKEN:-}" ]]; then
      curl -fsSL \
        -H "Authorization: Bearer ${GITHUB_TOKEN}" \
        -H "Accept: application/octet-stream" \
        -H "User-Agent: dclili-deploy" \
        "${asset_api_url}" -o "${dest}/${asset_name}"
    else
      curl -fsSL -H "User-Agent: dclili-deploy" "${asset_dl_url}" -o "${dest}/${asset_name}"
    fi
  done < "${dest}/assets.tsv"
}

download_release_assets "${REPO}" "${TARGET_TAG}" "${TMP_DIR}"

# 2. 校验 SHA-256 与构建元数据（架构 / Node 主版本）
info "正在校验产物 SHA-256..."
(cd "${TMP_DIR}" && sha256sum -c dclili-next-build.tar.gz.sha256)
ok "SHA-256 校验通过。"

META_LINES="$(node -e '
  const fs = require("node:fs");
  const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const k of ["sha", "nodeMajor", "arch", "pnpmLockSha256"]) {
    if (!m[k]) {
      console.error("Invalid build-meta.json: missing", k);
      process.exit(1);
    }
  }
  console.log(m.sha);
  console.log(m.nodeMajor);
  console.log(m.arch);
  console.log(m.pnpmLockSha256);
' "${TMP_DIR}/build-meta.json")"

RELEASE_SHA="$(echo "${META_LINES}" | sed -n '1p')"
META_NODE_MAJOR="$(echo "${META_LINES}" | sed -n '2p')"
META_ARCH="$(echo "${META_LINES}" | sed -n '3p')"
META_LOCK_SHA="$(echo "${META_LINES}" | sed -n '4p')"

LOCAL_ARCH="$(uname -m)"
LOCAL_NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"

if [[ "${LOCAL_ARCH}" != "${META_ARCH}" ]]; then
  error "架构不匹配：服务器为 ${LOCAL_ARCH}，Release 产物为 ${META_ARCH}。已中止更新。"
  exit 1
fi

if [[ "${LOCAL_NODE_MAJOR}" != "${META_NODE_MAJOR}" ]]; then
  error "Node.js 主版本不匹配：服务器为 v${LOCAL_NODE_MAJOR}，Release 产物为 v${META_NODE_MAJOR}。已中止更新。"
  exit 1
fi

ok "运行环境匹配（arch=${LOCAL_ARCH}, Node v${LOCAL_NODE_MAJOR}, commit=${RELEASE_SHA:0:7}）。"

# 3. 记录当前基线并同步源码到 Release 对应的 commit
PREV_SHA="$(git rev-parse HEAD)"
PREV_LOCK_SHA=""
if [[ -f "${STATE_DIR}/pnpm-lock.sha256" ]]; then
  PREV_LOCK_SHA="$(cat "${STATE_DIR}/pnpm-lock.sha256")"
elif [[ -f "${APP_DIR}/pnpm-lock.yaml" && -x "${APP_DIR}/node_modules/.bin/next" ]]; then
  PREV_LOCK_SHA="$(sha256sum "${APP_DIR}/pnpm-lock.yaml" | awk '{print $1}')"
fi

echo "${PREV_SHA}" > "${STATE_DIR}/prev-sha"

info "正在同步源码至 Release 对应提交 ${RELEASE_SHA:0:7}..."
git fetch origin --tags
if git merge-base --is-ancestor "${PREV_SHA}" "${RELEASE_SHA}" 2>/dev/null && [[ "$(git rev-parse --abbrev-ref HEAD)" == "main" ]]; then
  git merge --ff-only "${RELEASE_SHA}"
else
  git checkout --detach "${RELEASE_SHA}"
fi

# 4. 仅在 pnpm-lock.yaml 变动（或缺少 next 可执行文件）时安装生产依赖，严禁编译原生扩展
CURRENT_LOCK_SHA="$(sha256sum "${APP_DIR}/pnpm-lock.yaml" | awk '{print $1}')"
if [[ "${CURRENT_LOCK_SHA}" != "${META_LOCK_SHA}" ]]; then
  warn "本地 pnpm-lock.yaml 哈希 (${CURRENT_LOCK_SHA:0:12}) 与构建元数据 (${META_LOCK_SHA:0:12}) 不一致，将以当前仓库 lockfile 为准。"
fi

if [[ ! -x "${APP_DIR}/node_modules/.bin/next" || "${CURRENT_LOCK_SHA}" != "${PREV_LOCK_SHA}" ]]; then
  info "检测到 pnpm-lock.yaml 变动或缺少运行依赖，执行免编译生产依赖安装..."
  pnpm install --prod --frozen-lockfile --ignore-scripts
  ok "生产依赖安装完成（--ignore-scripts，未触发原生编译）。"
else
  ok "pnpm-lock.yaml 未变动，跳过依赖安装。"
fi

# 5. 解压并原子切换 .next 目录（保留 .next.prev 以便秒级回滚）
info "正在解压预构建产物到临时目录..."
mkdir -p "${TMP_DIR}/extract"
tar -xzf "${TMP_DIR}/dclili-next-build.tar.gz" -C "${TMP_DIR}/extract"
if [[ ! -d "${TMP_DIR}/extract/.next" ]]; then
  error "压缩包内缺少 .next 目录，已中止切换。"
  exit 1
fi

rm -rf "${STAGING_NEXT_DIR}"
mv "${TMP_DIR}/extract/.next" "${STAGING_NEXT_DIR}"

rm -rf "${PREV_NEXT_DIR}"
if [[ -d "${APP_DIR}/.next" ]]; then
  mv "${APP_DIR}/.next" "${PREV_NEXT_DIR}"
fi
mv "${STAGING_NEXT_DIR}" "${APP_DIR}/.next"

# 6. 重启服务并执行健康检查，失败自动回滚
if restart_and_check_health; then
  echo "${CURRENT_LOCK_SHA}" > "${STATE_DIR}/pnpm-lock.sha256"
  echo "${RELEASE_SHA}" > "${STATE_DIR}/current-sha"
  echo "${TARGET_TAG}" > "${STATE_DIR}/current-tag"
  ok "部署完成！当前版本：${TARGET_TAG} (${RELEASE_SHA:0:7})。如需回滚请执行：bash scripts/deploy-from-release.sh --rollback"
else
  error "新版本健康检查未通过，触发自动回滚..."
  rollback_release
fi
