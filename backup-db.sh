#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# dclili PostgreSQL + 本地 media 媒体目录自动压缩备份脚本
# 默认数据库保留最近 7 天，本地媒体备份保留最近 3 天；启用 S3/R2 时自动跳过本地媒体打包
# 可加入 crontab 每日凌晨自动执行：
#   0 3 * * * /你的项目路径/dclili/backup-db.sh >> /var/log/dclili-backup.log 2>&1
# ==============================================================================

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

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
    if [[ "$val" =~ ^\"(.*)\"$ ]]; then
      val="${BASH_REMATCH[1]}"
    elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
      val="${BASH_REMATCH[1]}"
    fi
    export "${key}=${val}"
  done < "$env_file"
}

if [[ -f ".env" ]]; then
  load_env_file "${SCRIPT_DIR}/.env"
fi

# 自动兼容非 root 且未加入 docker 组的用户
DOCKER_CMD=(docker)
if ! docker info >/dev/null 2>&1; then
  if command -v sudo >/dev/null 2>&1 && sudo -n docker info >/dev/null 2>&1; then
    DOCKER_CMD=(sudo docker)
  else
    echo "[$(date '+%F %T')] 错误：当前用户无权访问 Docker，请使用 root 的 crontab 或将用户加入 docker 组。" >&2
    exit 1
  fi
fi

POSTGRES_USER="${POSTGRES_USER:-dclili}"
POSTGRES_DB="${POSTGRES_DB:-dclili}"
BACKUP_DIR="${SCRIPT_DIR}/backups"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-7}"
BACKUP_MEDIA="${BACKUP_MEDIA:-auto}"
MEDIA_KEEP_DAYS="${BACKUP_MEDIA_KEEP_DAYS:-3}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_FILE="${BACKUP_DIR}/${POSTGRES_DB}_${TIMESTAMP}.sql.gz"
TMP_FILE="${OUT_FILE}.tmp"
MEDIA_OUT_FILE="${BACKUP_DIR}/media_${TIMESTAMP}.tar.gz"
MEDIA_TMP_FILE="${MEDIA_OUT_FILE}.tmp"

mkdir -p "${BACKUP_DIR}"
trap 'rm -f "${TMP_FILE}" "${MEDIA_TMP_FILE}"' ERR INT TERM

echo "[$(date '+%F %T')] 开始备份 PostgreSQL 数据库 (${POSTGRES_DB})..."
"${DOCKER_CMD[@]}" compose exec -T postgres pg_dump -U "${POSTGRES_USER}" "${POSTGRES_DB}" | gzip > "${TMP_FILE}"

if [[ ! -s "${TMP_FILE}" ]]; then
  echo "[$(date '+%F %T')] 错误：生成的数据库备份文件为空，已取消覆盖。" >&2
  rm -f "${TMP_FILE}"
  exit 1
fi

mv "${TMP_FILE}" "${OUT_FILE}"
echo "[$(date '+%F %T')] 数据库备份完成: ${OUT_FILE} ($(du -h "${OUT_FILE}" | awk '{print $1}'))"

# 本地 ./media 目录备份策略：
# - BACKUP_MEDIA=false：跳过本地媒体打包（适合媒体体积很大、改用 rsync/对象存储的场景）
# - BACKUP_MEDIA=auto（默认）：已启用 S3/R2 时自动跳过，仅本地存储模式才打包
# - BACKUP_MEDIA=true：始终打包本地 ./media
SHOULD_BACKUP_MEDIA=1
BACKUP_MEDIA_LOWER="$(echo "${BACKUP_MEDIA}" | tr '[:upper:]' '[:lower:]')"
if [[ "${BACKUP_MEDIA_LOWER}" == "false" || "${BACKUP_MEDIA_LOWER}" == "0" || "${BACKUP_MEDIA_LOWER}" == "no" ]]; then
  SHOULD_BACKUP_MEDIA=0
  echo "[$(date '+%F %T')] 已配置 BACKUP_MEDIA=${BACKUP_MEDIA}，跳过本地 ./media 打包备份。"
elif [[ "${BACKUP_MEDIA_LOWER}" == "auto" ]]; then
  if [[ "${S3_ENABLED:-}" != "false" && -n "${S3_BUCKET:-}" && -n "${S3_ACCESS_KEY_ID:-}" && -n "${S3_SECRET_ACCESS_KEY:-}" ]]; then
    SHOULD_BACKUP_MEDIA=0
    echo "[$(date '+%F %T')] 检测到已启用 S3/R2 对象存储，auto 模式自动跳过本地 ./media 打包备份。"
  fi
fi

if [[ "${SHOULD_BACKUP_MEDIA}" -eq 1 ]] && [[ -d "${SCRIPT_DIR}/media" ]] && [[ -n "$(ls -A "${SCRIPT_DIR}/media" 2>/dev/null)" ]]; then
  echo "[$(date '+%F %T')] 开始备份本地媒体目录 (./media)..."
  tar -czf "${MEDIA_TMP_FILE}" -C "${SCRIPT_DIR}" media
  mv "${MEDIA_TMP_FILE}" "${MEDIA_OUT_FILE}"
  echo "[$(date '+%F %T')] 媒体目录备份完成: ${MEDIA_OUT_FILE} ($(du -h "${MEDIA_OUT_FILE}" | awk '{print $1}'))"
fi

# 按不同保留周期分别清理旧数据库备份与旧媒体备份，防止媒体包占满磁盘
find "${BACKUP_DIR}" -type f -name "${POSTGRES_DB}_*.sql.gz" -mtime +"${KEEP_DAYS}" -delete
find "${BACKUP_DIR}" -type f -name "media_*.tar.gz" -mtime +"${MEDIA_KEEP_DAYS}" -delete
echo "[$(date '+%F %T')] 已清理超过 ${KEEP_DAYS} 天的历史数据库备份，以及超过 ${MEDIA_KEEP_DAYS} 天的历史媒体备份。"

# 可选：通过 rclone 自动同步备份到异地对象存储（如 Cloudflare R2 / S3 / Google Drive）
if [[ -n "${RCLONE_REMOTE:-}" ]]; then
  if command -v rclone >/dev/null 2>&1; then
    REMOTE_BASE="${RCLONE_REMOTE%/}"
    echo "[$(date '+%F %T')] 正在通过 rclone 同步数据库备份至 ${REMOTE_BASE}/db/ ..."
    if rclone copy "${OUT_FILE}" "${REMOTE_BASE}/db/"; then
      echo "[$(date '+%F %T')] 数据库异地同步完成。"
    else
      echo "[$(date '+%F %T')] 警告：数据库 rclone 异地同步失败，本地备份仍已保留。" >&2
    fi
    if [[ "${SHOULD_BACKUP_MEDIA}" -eq 1 && -f "${MEDIA_OUT_FILE}" ]]; then
      echo "[$(date '+%F %T')] 正在通过 rclone 同步媒体备份至 ${REMOTE_BASE}/media/ ..."
      rclone copy "${MEDIA_OUT_FILE}" "${REMOTE_BASE}/media/" ||         echo "[$(date '+%F %T')] 警告：媒体 rclone 异地同步失败。" >&2
    fi
  else
    echo "[$(date '+%F %T')] 提示：已配置 RCLONE_REMOTE 但未安装 rclone，跳过异地同步。" >&2
  fi
fi
