# dclili · 视频 + 图集 + 文章综合内容站

基于 **Payload CMS 3.x** + **Next.js App Router** + **TypeScript** + **Tailwind CSS** + **PostgreSQL** 构建的全栈内容平台，支持手机（底部 5 格导航 + PWA）、iPad 与桌面端自适应浏览及手动深浅色主题切换，内置前台账号体系（含邮箱找回密码）、在线支付与卡密兑换、三级阅读/观看权限、视频多线路切换、楼中楼评论与举报反馈、前台投稿、站内通知、全站运营配置、IP 接口限流与 Turnstile 防刷验证，并预留 Cloudflare R2 / AWS S3 对象存储接口，开箱即用。

## 一、核心功能

- **多形态内容管理（`/admin` 全中文后台）**
  - **站点设置（SiteSettings 全局配置）**：后台随时修改站点名称、Logo 字母徽标、顶部全站公告与跳转链接、首页主标题/简介、首页运营推荐横幅以及页脚文案，无需改代码。
  - **用户管理（Users）**：内置 `admin`（管理员）、`vip`（VIP 会员，带 `vipExpiresAt` 到期时间校验）、`member`（普通用户），支持头像、简介与粉丝数统计；首次注册的账号自动获得管理员权限。
  - **媒体库（Media）**：自动生成列表小图（`thumbnail` / `card`）与详情大图（`large`），自动转换为 WebP 格式节省带宽。
  - **分类 & 标签（Categories / Tags）**：视频、图集、文章全站共用；列表页支持按分类、标签及「最新发布 / 最多浏览 / 最多点赞」排序。
  - **视频（Videos）**：支持 `.m3u8`（HLS）与 `.mp4` 播放、多线路/多画质无缝切换（保持播放进度）、断点续播记忆、试看地址、时长与清晰度标签、三级观看权限与浏览计数。
  - **图集（Galleries）**：多图数组与单图说明文字，瀑布流展示 + 全屏灯箱左右切换（键盘/手势滑动），受限时支持免费预览前 N 张大图。
  - **文章（Articles）**：Lexical 富文本编辑器（支持插图），移动端舒适阅读排版，支持三级阅读权限。
- **前台会员、在线支付、投稿与社交互动**
  - **前台注册 / 登录 / 找回密码 / 个人中心**：`/register`、`/login`、`/forgot-password`、`/reset-password`、`/account`（资料编辑、VIP 到期状态、卡密兑换、订单记录、浏览历史、我的收藏、我赞过的内容、我关注的作者）。
  - **VIP 套餐与在线支付（`/vip`）**：后台「会员套餐」自定义月卡/季卡/年卡/永久卡，原生集成 Stripe Checkout 与易支付（支付宝/微信），异步回调自动验签并幂等顺延 VIP 有效期；未配置在线支付时自动引导使用卡密兑换。
  - **VIP 卡密兑换系统（RedeemCodes）**：管理员在 `/admin` 的「VIP 兑换码」中新建记录（留空自动生成 `DCLI-XXXX-XXXX-XXXX` 随机卡密），用户在前台输入即可自动开通或顺延 VIP。
  - **前台创作者投稿（`/submit`）**：登录用户可提交文章或视频链接，默认存为「草稿」，管理员在 `/admin` 审核后一键发布。
  - **互动、楼中楼评论、举报反馈与消息通知（`/notifications`）**：支持内容点赞、收藏、分享链接、二级楼中楼评论回复（自动通知被回复人）、失效视频/违规内容举报（后台「举报与反馈」统一处理）、关注作者、独立作者主页 `/u/[id]` 以及顶部未读红点消息中心。
- **体验优化、安全防护、PWA 与 SEO**
  - 手机端自带底部 5 格 Tab 导航栏，全站支持手动一键切换深色/浅色主题（带防闪烁初始化脚本）。
  - PostgreSQL 通过 Docker 持久化在 `./pgdata`，仅监听 `127.0.0.1:5432`，不暴露公网端口。
  - 内置轻量级 **IP 频率限制（Rate Limiting）** 保护登录、注册、找回密码、卡密兑换、评论、举报、投稿与下单接口，并支持可选 **Cloudflare Turnstile** 人机验证。
  - 内置 `/manifest.webmanifest`、标准 PNG/SVG 应用图标、品牌风格 404/报错兜底页、`/robots.txt`、动态 `/sitemap.xml` 与 Open Graph 分享卡片。
  - 默认使用本地磁盘 `./media` 目录；在 `.env` 填入 Cloudflare R2 或 AWS S3 参数即可一键切换云存储。

## 二、服务器快速部署（Ubuntu）

### 1. 上传并解压项目

将 `dclili.tar.gz`（或 `dclili.zip`）上传至服务器后解压：

```bash
# 使用 .tar.gz
tar -xzf dclili.tar.gz
cd dclili

# 或使用 .zip
unzip dclili.zip
cd dclili
```

### 2. 运行一键安装脚本

```bash
bash install.sh
```

脚本会自动完成以下工作（支持重复安全执行）：
1. 检测 `Node.js >= 20`、`pnpm`、`Docker` 与 `Docker Compose`；
2. 检测服务器内存与 Swap，若物理内存低于 3GB 且无 Swap，自动限制 Node.js 编译内存防止 OOM；
3. 自动生成 `.env` 并写入随机 `PAYLOAD_SECRET` 与 PostgreSQL 强密码；
4. 启动 PostgreSQL 容器并等待数据库就绪；
5. 执行 `pnpm install`、生成 Payload ImportMap / Types 并完成 `pnpm build`；
6. 自动注册并启动 `systemd` 服务（`dclili.service`），断开 SSH 后持续后台运行。

### 3. 初始化管理员账号与站点配置

安装完成后，在浏览器打开：

- 网站前台：`http://你的服务器IP:3000`
- 管理后台：`http://你的服务器IP:3000/admin`
- 前台注册 / 登录：`http://你的服务器IP:3000/register`、`/login`

在 `/admin` 页面创建第一个账号，系统会自动将其设为 `admin` 管理员。进入「系统管理 → 站点设置」即可随时编辑站点标题、全站公告和首页推荐横幅；在「互动与会员 → 会员套餐 / VIP 兑换码 / 举报与反馈」中可统一管理会员与社区审核。

## 三、接入 Cloudflare R2 / AWS S3 对象存储

编辑项目根目录下的 `.env` 文件，填写以下参数（以 Cloudflare R2 为例）：

```env
S3_BUCKET=你的存储桶名称
S3_REGION=auto
S3_ENDPOINT=https://<你的ACCOUNT_ID>.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=你的R2_Access_Key_ID
S3_SECRET_ACCESS_KEY=你的R2_Secret_Access_Key
# 可选：若已为 R2 绑定自定义公开域名，填写后图片将直接走 CDN 域名（末尾不要加斜杠）
S3_PUBLIC_URL=https://cdn.example.com
```

保存后重启服务即可生效：

```bash
sudo systemctl restart dclili
```

## 四、配置 Nginx 反向代理与 HTTPS 域名

1. 修改 `.env` 中的站点地址、反代监听与代理信任开关：

```env
SERVER_URL=https://你的域名
NEXT_PUBLIC_SERVER_URL=https://你的域名
BIND_HOST=127.0.0.1
TRUST_PROXY=true
```

2. 新建 Nginx 站点配置 `/etc/nginx/sites-available/dclili`：

```nginx
server {
    listen 80;
    server_name 你的域名;

    client_max_body_size 50M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

3. 启用站点并申请免费 SSL 证书：

```bash
sudo ln -s /etc/nginx/sites-available/dclili /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 你的域名
# 重新编译以同步 NEXT_PUBLIC_SERVER_URL 并更新 systemd 监听参数
bash install.sh
```

## 五、常用运维命令

```bash
# 查看服务运行状态与实时日志
sudo systemctl status dclili
sudo journalctl -u dclili -f

# 重启 / 停止服务
sudo systemctl restart dclili
sudo systemctl stop dclili

# 查看 PostgreSQL 数据库状态与日志
docker compose ps
docker compose logs -f postgres
```

## 六、在线支付、发信、防刷与自动备份

### 1. 开通在线支付（Stripe / 易支付）
1. 在 `/admin` 后台「互动与会员 → 会员套餐」中新建并上架月卡/季卡/年卡套餐；
2. 在 `.env` 中填入 Stripe（`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`）或易支付（`EPAY_API_URL`、`EPAY_PID`、`EPAY_KEY`）参数后执行 `sudo systemctl restart dclili`；
3. 访问 `/vip` 即可在线支付，支付完成后 Webhook 会自动验签并顺延用户 VIP 到期时间；未配置在线支付时自动引导使用卡密兑换。

### 2. 配置「忘记密码」发信服务（SMTP / Resend）
在 `.env` 中任选一种方式填写后执行 `sudo systemctl restart dclili`：

```env
# 方式 A：Resend HTTP API（推荐）
SMTP_FROM="dclili <noreply@你的域名>"
RESEND_API_KEY=re_xxxxxxxxx

# 方式 B：标准 SMTP（QQ 邮箱 / 腾讯企业邮 / Gmail / SES 等）
SMTP_FROM=你的邮箱@example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=你的邮箱@example.com
SMTP_PASS=你的SMTP授权码
```

### 3. 开启 Cloudflare Turnstile 人机验证（可选）
在 Cloudflare 控制台创建 Turnstile 站点并获取 `Site Key` 与 `Secret Key`，填入 `.env`：

```env
NEXT_PUBLIC_TURNSTILE_SITE_KEY=你的SiteKey
TURNSTILE_SECRET_KEY=你的SecretKey
```

重新编译并重启（因为 `NEXT_PUBLIC_*` 在构建时注入前端）：

```bash
pnpm build && sudo systemctl restart dclili
```

### 4. 健康检查与每日自动备份
- 健康检查接口：`GET /site-api/health`（检测 Next.js 与 PostgreSQL 数据库连通性，可用于 Uptime Kuma / Nginx 探活）。
- 项目已内置 `backup-db.sh`（同时自动压缩备份 PostgreSQL 数据库与本地 `./media` 媒体目录至 `./backups/`，默认保留最近 7 天）：

```bash
chmod +x backup-db.sh
# 手动测试一次备份
bash backup-db.sh

# 加入 crontab 每天凌晨 03:00 自动执行
crontab -e
# 添加以下一行（替换为你服务器上的实际路径）：
0 3 * * * /你的项目路径/dclili/backup-db.sh >> /var/log/dclili-backup.log 2>&1
```
