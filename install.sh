#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# dclili 一键安装与后台常驻部署脚本（Ubuntu Linux）
# 支持重复安全执行：已有 .env 与数据库数据时不会覆盖密码与数据
# ==============================================================================

APP_NAME="dclili"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# 颜色输出
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

info()  { echo -e "${CYAN}[INFO]${NC} $*"; }
ok()    { echo -e "${GREEN}[OK]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; }

# sudo 前缀判断
if [[ "${EUID}" -eq 0 ]]; then
  SUDO=""
else
  SUDO="sudo"
fi

# 安全加载 .env（逐行解析，避免包含空格或 <noreply@...> 时被 Bash 当作重定向报错）
load_env_file() {
  local env_file="$1"
  local line key val
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    [[ "$line" != *=* ]] && continue
    key="${line%%=*}"
    val="${line#*=}"
    key="$(echo "$key" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    [[ ! "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] && continue
    # 去掉首尾成对引号
    if [[ "$val" =~ ^\"(.*)\"$ ]]; then
      val="${BASH_REMATCH[1]}"
    elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
      val="${BASH_REMATCH[1]}"
    fi
    export "${key}=${val}"
  done < "$env_file"
}

echo "============================================================"
echo "  dclili (Payload CMS 3.x + Next.js) 一键部署脚本"
echo "  项目目录: ${SCRIPT_DIR}"
echo "============================================================"

# ------------------------------------------------------------------------------
# 1. 检测运行环境（Node.js >= 20.9.0、pnpm、Docker & Docker Compose）
# ------------------------------------------------------------------------------
info "正在检测系统运行环境..."

MISSING=0

# 检测 Node.js >= 20.9.0
if ! command -v node >/dev/null 2>&1; then
  error "未检测到 Node.js（需要 >= 20.9.0）。"
  echo "  Ubuntu 安装命令参考（Node.js 22 LTS）："
  echo "    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
  echo "    sudo apt-get install -y nodejs"
  MISSING=1
else
  NODE_VER_RAW="$(node -v | sed 's/^v//')"
  NODE_MAJOR="${NODE_VER_RAW%%.*}"
  NODE_REST="${NODE_VER_RAW#*.}"
  NODE_MINOR="${NODE_REST%%.*}"
  if [[ "$NODE_MAJOR" -lt 20 ]] || [[ "$NODE_MAJOR" -eq 20 && "$NODE_MINOR" -lt 9 ]]; then
    error "当前 Node.js 版本为 v${NODE_VER_RAW}，要求 >= v20.9.0。"
    echo "  Ubuntu 升级命令参考（Node.js 22 LTS）："
    echo "    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -"
    echo "    sudo apt-get install -y nodejs"
    MISSING=1
  else
    ok "Node.js v${NODE_VER_RAW}"
  fi
fi

# 检测 pnpm（缺失时尝试通过 corepack 或 npm 自动启用）
if ! command -v pnpm >/dev/null 2>&1; then
  warn "未检测到 pnpm，正在尝试自动安装 pnpm..."
  if command -v corepack >/dev/null 2>&1; then
    ${SUDO} corepack enable >/dev/null 2>&1 || true
    corepack prepare pnpm@latest --activate >/dev/null 2>&1 || true
  fi
  if ! command -v pnpm >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
    ${SUDO} npm install -g pnpm >/dev/null 2>&1 || true
  fi
fi

if ! command -v pnpm >/dev/null 2>&1; then
  error "未能自动安装 pnpm，请手动执行："
  echo "    sudo npm install -g pnpm"
  MISSING=1
else
  ok "pnpm v$(pnpm -v)"
fi

# 检测 Docker 与 Docker Compose
if ! command -v docker >/dev/null 2>&1; then
  error "未检测到 Docker。"
  echo "  Ubuntu 安装命令参考："
  echo "    curl -fsSL https://get.docker.com | sudo sh"
  echo "    sudo systemctl enable --now docker"
  MISSING=1
else
  ok "$(docker --version)"
fi

DOCKER_CMD="docker"
if command -v docker >/dev/null 2>&1; then
  if ! docker info >/dev/null 2>&1; then
    if ${SUDO} docker info >/dev/null 2>&1; then
      DOCKER_CMD="${SUDO} docker"
    else
      error "Docker 服务未运行，请先启动：sudo systemctl enable --now docker"
      MISSING=1
    fi
  fi
fi

if command -v docker >/dev/null 2>&1; then
  if ${DOCKER_CMD} compose version >/dev/null 2>&1; then
    ok "$(${DOCKER_CMD} compose version)"
  else
    error "未检测到 Docker Compose v2 插件（docker compose）。"
    echo "  Ubuntu 安装命令参考："
    echo "    sudo apt-get update && sudo apt-get install -y docker-compose-plugin"
    MISSING=1
  fi
fi

if [[ "$MISSING" -ne 0 ]]; then
  error "环境检测未通过，请先按上方提示补齐依赖后重新运行 bash install.sh"
  exit 1
fi

# ------------------------------------------------------------------------------
# 2. 检测物理内存与 Swap，低内存机器自动限制 Node.js 堆内存防止 OOM
# ------------------------------------------------------------------------------
TOTAL_RAM_MB=$(awk '/MemTotal/ {printf "%d", $2/1024}' /proc/meminfo 2>/dev/null || echo "4096")
TOTAL_SWAP_MB=$(awk '/SwapTotal/ {printf "%d", $2/1024}' /proc/meminfo 2>/dev/null || echo "0")
info "系统内存: ${TOTAL_RAM_MB} MB | Swap: ${TOTAL_SWAP_MB} MB"

BUILD_NODE_OPTIONS="--no-deprecation"
if [[ $((TOTAL_RAM_MB + TOTAL_SWAP_MB)) -lt 3584 ]]; then
  warn "检测到服务器可用总内存（物理内存 + Swap）小于 3.5GB，Next.js 编译阶段可能内存紧张。"
  warn "已自动启用 NODE_OPTIONS=\"--max-old-space-size=1536\" 防止编译溢出。"
  warn "建议同时添加 2GB Swap（可选命令）："
  echo "    sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile"
  BUILD_NODE_OPTIONS="--max-old-space-size=1536 --no-deprecation"
fi
export NODE_OPTIONS="${BUILD_NODE_OPTIONS}"

# ------------------------------------------------------------------------------
# 3. 初始化 .env（仅在不存在时生成，重复执行不覆盖已有密码与配置）
# ------------------------------------------------------------------------------
generate_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    node -e "console.log(require('crypto').randomBytes(${bytes}).toString('hex'))"
  fi
}

if [[ ! -f ".env" ]]; then
  info "未发现 .env，正在从 .env.example 生成并写入强随机密钥..."
  cp .env.example .env

  RAND_SECRET="$(generate_hex 32)"
  RAND_DB_PASS="$(generate_hex 16)"

  # 替换占位密钥与数据库密码（保持 DATABASE_URI 与 POSTGRES_* 参数一致）
  INIT_PG_USER="$(grep -E '^POSTGRES_USER=' .env | head -n1 | cut -d= -f2- || echo 'dclili')"
  INIT_PG_DB="$(grep -E '^POSTGRES_DB=' .env | head -n1 | cut -d= -f2- || echo 'dclili')"
  INIT_PG_PORT="$(grep -E '^POSTGRES_PORT=' .env | head -n1 | cut -d= -f2- || echo '5432')"
  INIT_PG_USER="${INIT_PG_USER:-dclili}"
  INIT_PG_DB="${INIT_PG_DB:-dclili}"
  INIT_PG_PORT="${INIT_PG_PORT:-5432}"

  INIT_APP_PORT="$(grep -E '^PORT=' .env | head -n1 | cut -d= -f2- || echo '3000')"
  INIT_APP_PORT="${INIT_APP_PORT:-3000}"
  INIT_SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"

  sed -i "s|PAYLOAD_SECRET=.*|PAYLOAD_SECRET=${RAND_SECRET}|g" .env
  sed -i "s|POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${RAND_DB_PASS}|g" .env
  sed -i "s|DATABASE_URI=.*|DATABASE_URI=postgresql://${INIT_PG_USER}:${RAND_DB_PASS}@127.0.0.1:${INIT_PG_PORT}/${INIT_PG_DB}|g" .env
  if [[ -n "${INIT_SERVER_IP}" ]]; then
    sed -i "s|^SERVER_URL=http://localhost:3000|SERVER_URL=http://${INIT_SERVER_IP}:${INIT_APP_PORT}|g" .env
    sed -i "s|^NEXT_PUBLIC_SERVER_URL=http://localhost:3000|NEXT_PUBLIC_SERVER_URL=http://${INIT_SERVER_IP}:${INIT_APP_PORT}|g" .env
  fi

  chmod 600 .env
  ok "已生成 .env（权限 600）并自动配置 PAYLOAD_SECRET、PostgreSQL 密码与初始访问地址。"
else
  ok "检测到已有 .env，保留现有配置与数据库密码。"
fi

# 安全加载 .env 环境变量
load_env_file "${SCRIPT_DIR}/.env"

BIND_HOST="${BIND_HOST:-0.0.0.0}"
PORT="${PORT:-3000}"
POSTGRES_USER="${POSTGRES_USER:-dclili}"
POSTGRES_DB="${POSTGRES_DB:-dclili}"
SERVER_URL="${SERVER_URL:-${NEXT_PUBLIC_SERVER_URL:-http://localhost:${PORT}}}"
NEXT_PUBLIC_SERVER_URL="${NEXT_PUBLIC_SERVER_URL:-${SERVER_URL}}"

# 确保本地媒体目录存在
mkdir -p "${SCRIPT_DIR}/media" "${SCRIPT_DIR}/imports"

# ------------------------------------------------------------------------------
# 4. 启动 PostgreSQL 容器并等待就绪
# ------------------------------------------------------------------------------
info "正在启动 PostgreSQL 数据库容器（仅绑定 127.0.0.1）..."
${DOCKER_CMD} compose up -d postgres

info "等待 PostgreSQL 就绪..."
DB_READY=0
for i in $(seq 1 30); do
  if ${DOCKER_CMD} compose exec -T postgres pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1; then
    DB_READY=1
    break
  fi
  sleep 2
done

if [[ "$DB_READY" -ne 1 ]]; then
  error "PostgreSQL 启动超时，请执行 '${DOCKER_CMD} compose logs postgres' 排查原因。"
  exit 1
fi
ok "PostgreSQL 已就绪。"

# ------------------------------------------------------------------------------
# 5. 安装依赖、生成 Payload ImportMap / Types 并构建生产包
# ------------------------------------------------------------------------------
info "正在执行 pnpm install..."
pnpm install

info "正在生成 Payload ImportMap 与 TypeScript 类型..."
pnpm run generate:importmap
# pnpm run generate:types  # 跳过: 会覆盖 payload-types.ts 自定义类型

info "正在执行生产构建 (pnpm build)..."
pnpm build
ok "生产构建完成。"

# ------------------------------------------------------------------------------
# 6. 修正目录属主（避免通过 sudo bash install.sh 运行时 systemd 无权读写 .env / media）
# ------------------------------------------------------------------------------
NODE_BIN_DIR="$(dirname "$(command -v node)")"
PNPM_BIN="$(command -v pnpm)"
RUN_USER="${SUDO_USER:-$(whoami)}"
RUN_GROUP="$(id -gn "${RUN_USER}")"
SERVICE_FILE="/etc/systemd/system/${APP_NAME}.service"

if [[ "${EUID}" -eq 0 && -n "${SUDO_USER:-}" && "${RUN_USER}" != "root" ]]; then
  info "检测到通过 sudo 执行安装，正在将应用目录属主同步给 ${RUN_USER}:${RUN_GROUP}（保留 pgdata 权限）..."
  for target in .env media imports .next node_modules src pnpm-lock.yaml; do
    if [[ -e "${SCRIPT_DIR}/${target}" ]]; then
      chown -R "${RUN_USER}:${RUN_GROUP}" "${SCRIPT_DIR}/${target}"
    fi
  done
  chmod 600 "${SCRIPT_DIR}/.env"
fi

# ------------------------------------------------------------------------------
# 7. 生成并注册 systemd 后台常驻服务
# ------------------------------------------------------------------------------
info "正在生成并注册 systemd 服务 (${SERVICE_FILE})..."

TMP_SERVICE="$(mktemp)"
cat > "${TMP_SERVICE}" <<EOF
[Unit]
Description=dclili (Payload CMS 3.x + Next.js) Web Service
After=network.target docker.service
Wants=docker.service

[Service]
Type=simple
User=${RUN_USER}
Group=${RUN_GROUP}
WorkingDirectory=${SCRIPT_DIR}
EnvironmentFile=${SCRIPT_DIR}/.env
Environment=PATH=${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
Environment=NODE_ENV=production
Environment="NODE_OPTIONS=${BUILD_NODE_OPTIONS}"
ExecStart=/bin/sh -c 'exec "${SCRIPT_DIR}/node_modules/.bin/next" start -H "\$\${BIND_HOST:-0.0.0.0}" -p "\$\${PORT:-3000}"'
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

${SUDO} mv "${TMP_SERVICE}" "${SERVICE_FILE}"
${SUDO} chmod 644 "${SERVICE_FILE}"
${SUDO} systemctl daemon-reload
${SUDO} systemctl enable "${APP_NAME}.service"
${SUDO} systemctl restart "${APP_NAME}.service"

info "等待 Web 服务就绪（最多 30 秒）..."
APP_READY=0
for i in $(seq 1 15); do
  if ${SUDO} systemctl is-active --quiet "${APP_NAME}.service"; then
    if command -v curl >/dev/null 2>&1; then
      if curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/site-api/health" >/dev/null 2>&1; then
        APP_READY=1
        break
      fi
    else
      APP_READY=1
      break
    fi
  fi
  sleep 2
done

if [[ "$APP_READY" -eq 1 ]]; then
  ok "systemd 服务 ${APP_NAME}.service 已成功启动并通过健康检查。"
elif ${SUDO} systemctl is-active --quiet "${APP_NAME}.service"; then
  warn "systemd 服务已启动，但健康检查接口尚未在 30 秒内返回 200（可能仍在首次建表初始化），可通过 'sudo journalctl -u ${APP_NAME} -f' 观察启动日志。"
else
  error "systemd 服务启动失败，请执行 'sudo journalctl -u ${APP_NAME} -n 50 --no-pager' 查看错误日志。"
  exit 1
fi

# ------------------------------------------------------------------------------
# 8. 打印部署完成信息与运维命令
# ------------------------------------------------------------------------------
SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
DISPLAY_HOST="${SERVER_IP:-127.0.0.1}"

echo ""
echo "============================================================"
echo -e "${GREEN}  dclili 部署成功！服务已在后台常驻运行${NC}"
echo "============================================================"
echo "  前台访问地址:  http://${DISPLAY_HOST}:${PORT}"
echo "  后台管理地址:  http://${DISPLAY_HOST}:${PORT}/admin"
echo "  站点配置域名:  ${NEXT_PUBLIC_SERVER_URL}"
echo ""
echo "  首次使用提示："
echo "  1. 请立即打开后台管理地址 /admin 创建第一个管理员账号（前台 /register 不会提权为管理员）"
echo "  2. 绑定正式域名与 Nginx 反代后，请修改 .env 中的 SERVER_URL、NEXT_PUBLIC_SERVER_URL、BIND_HOST=127.0.0.1、TRUST_PROXY=true，并重新执行 bash install.sh（或 pnpm build && sudo systemctl restart ${APP_NAME}）"
echo ""
echo "  常用运维命令："
echo "  - 查看运行状态:  sudo systemctl status ${APP_NAME}"
echo "  - 查看实时日志:  sudo journalctl -u ${APP_NAME} -f"
echo "  - 重启网站服务:  sudo systemctl restart ${APP_NAME}"
echo "  - 停止网站服务:  sudo systemctl stop ${APP_NAME}"
echo "  - 查看数据库日志: docker compose logs -f postgres"
echo "============================================================"
