# QQ 农场项目交接文档（`qq-farm-bot-docker`）

> 本文档供后续接手的开发 / 运维 Agent 快速了解当前仓库状态、服务器环境、无损部署规范与已知避坑项。

---

## 1. 本地仓库信息

- **本地路径**：`d:\github-pro\qq-farm-bot-docker`
- **Git 远程**：`origin` = `git@github.com:Hanc/qq-farm-bot-docker.git`（HTTPS：`https://github.com/Hanc/qq-farm-bot-docker.git`），主分支 `master`
- **当前最新提交**：`b82fac5`
  - `84d35f6`：移植川蜀纪行（宠物旅行）+ `1.18.0.6` 协议与 2026-12 游戏配置
  - `44260ce` / `b82fac5`：修复微信扫码 `guid` 注册与 WebSocket 订阅保活（解决 OAuth 回调 `HTTP 403 / -107`）
  - `b7ac9ef` / `3742de9` / `80dc22f`：活动目录展示川蜀纪行、活动数据热更新（`activity-data-store`）、`travel.ts` 窗口热更新、`Dockerfile` 健康检查改 `127.0.0.1`、清理 `.pyc`
  - `e2035bc`：新增 `--app-only` 无损部署通道
  - `5d35513`：修复宠物旅行自动化 `1049016`（自动领初始道具）与 `1049003`（兜底领结算）
- **工程结构**：`pnpm@10.30.2` + `turbo` Monorepo
  - `core/`：主服务、自动化调度与协议实现
  - `web/`：Web 管理面板前端（默认端口 `3007`）
  - `packages/session-contract/`：主进程与 `session-host` 之间的 IPC 契约包
  - `scripts/deploy/`：自动化部署脚本（`redeploy.py` / `redeploy.sh`）
  - `docs/`：专题文档索引见 `docs/README.md`
  - `tools/`：游戏配置/图片下载与抓包解析脚本
- **常用校验命令**：
  - 后端单测：`pnpm -C core test`（当前 **434 / 434** 全通过）
  - 前端类型检查：`pnpm typecheck:web`
  - 注意：`pnpm -C core lint` 默认带 `--fix` 会改动存量文件，日常请只 lint 自己修改的文件。

---

## 2. 两台服务器清单（本机已配 `id_ed25519` 免密 SSH）

| 标识 | IP / SSH | 配置 | 项目路径 | 容器与账号情况 |
| :--- | :--- | :--- | :--- | :--- |
| **腾讯云** | `root@1.12.227.234` | 4C / 3.6G / 69G | `/www/wwwroot/qq-farm-bot`（SSH 拉码） | `qq-farm-bot` + `session-host`（面板 `:3007`，4 个 **微信** 账号）。**同机另跑 `wecom-prod-*`、`uptime-kuma`，切勿误动** |
| **阿里云** | `root@8.129.237.122` | 2C / 1.8G + 4G Swap / 40G | `/home/qq-farm-bot`（HTTPS 拉码） | `qq-farm-bot` + `session-host`（面板 `:3007`，4 个 **QQ** 账号）+ 同机 `/home/qq-miniapp-auth`（`napcat` + `qq-miniapp-auth`，见第 4 节） |

- 两台服务器当前均已运行最新提交 `0f3dc14`，`qq-farm-bot` 与 `session-host` 均为 `healthy`（已包含牧场培育所/闪耀图鉴/装扮、优雅下线、琼酿换万金 `2026121700`）。
- **通知推送**：两台均已在容器内 `/app/core/data/store.json` 配置并启用 **飞书（`feishu`）** 渠道（原配置已备份为 `store.json.bak.feishu`），支持账号下线与神秘商人提醒。

---

## 3. 核心架构与无损部署规范

项目为双容器分离架构：

- `session-host`：持有游戏 WebSocket 长连接、TSDK WASM 加解密与心跳保活。
- `qq-farm-bot`：业务逻辑、自动化任务、活动与 Web 面板（端口 `3007`），通过 Unix socket 连接 `session-host`。

变更发布按影响面分三档，优先选择不掉线方案：

1. **仅改活动 JSON / 目录窗口（不重建、不掉线）**：
   - 将覆盖文件放到服务器数据卷 `/app/core/data/activity-data/`，调用 `POST /api/activity-data/reload` 即可生效（详见 `docs/activity-data-hot-reload.md`）。
2. **改业务代码 / 前端 / 新活动（最常用，`--app-only` 不掉线）**：
   - 只重建 `qq-farm-bot`，**不动 `session-host`**，新容器启动后会自动接回原有会话：
     ```bash
     # 在腾讯云（3.6G 内存）拉码并构建
     git fetch origin master && git reset --hard origin/master
     NPM_REGISTRY=https://registry.npmmirror.com/ docker compose build qq-farm-bot
     docker compose up -d --no-deps --force-recreate qq-farm-bot
     ```
   - **【铁律】禁止在阿里云（`8.129.237.122`，仅 1.8G 内存）本机执行 `docker compose build`**：BuildKit 并行执行 `tsc` 与 `vite build` 会打满内存触发 Linux OOM Killer（`exitCode=137`），直接强杀正在运行的 `session-host` 导致所有已登录 QQ 账号掉线。
   - **阿里云标准发布方式**：两台服务器同架构且代码一致，直接将腾讯云构建好的 `qq-farm-bot:latest` 镜像导出并传输至阿里云加载，再无损重建业务容器：
     ```bash
     # 1) 腾讯云导出镜像 -> 传输到阿里云 docker load（不占用阿里云编译内存）
     # 2) 阿里云仅拉码同步仓库状态并无损重建：
     git fetch origin master && git reset --hard origin/master
     docker compose up -d --no-deps --force-recreate qq-farm-bot
     ```
   - 腾讯云有 `nginx-gateway` 反代时顺手执行 `nginx -s reload` 清掉旧容器 IP 缓存；更新前后务必核对两台服务器的 `docker compose ps -q session-host` 容器 ID 与 `RestartCount` 保持不变。
3. **更换 `tsdk.wasm` / `tsdk-wx.wasm` 或修改 `packages/session-contract` IPC 协议时**：
   - 需全量执行 `docker compose up -d --force-recreate`（会重建 `session-host`，账号需到面板重新启动/扫码一次）。

---

## 4. 阿里云 QQ 扫码服务（`/home/qq-miniapp-auth`）

- **部署方式**：`/home/qq-miniapp-auth/docker-compose.aliyun.yml` 运行 `napcat`（基于 `ghcr.io/napneko/nodenapcat:latest` + `qq-miniapp-openauth` 插件）和 `qq-miniapp-auth`（`liyangpengs/qq-miniapp-auth`），加入外部网络 `qq-farm-bot_default`，**不暴露公网端口**。
- **面板对接**：
  - NapCat 接口地址：`http://qq-miniapp-auth:8787`
  - NapCat 接口签名：保存在阿里云 `/home/qq-miniapp-auth/.env.docker` 的 `API_SIGNING_SECRET`（敏感凭据不写入仓库文档）。
- **已做的关键定制（升级或重装时勿覆盖丢失）**：
  - `napcat` 服务指定了 `entrypoint: ["node", "/app/load.cjs"]`，跳过镜像原 `entrypoint.sh` 的 `mount --bind /proc/1/cgroup` 操作，避免触发阿里云安全中心「恶意注入」误报。
  - `/home/qq-miniapp-auth/server.js`（原版备份 `server.js.bak`、2026-12-20 备份 `server.js.bak.20261220`）包含两项补丁：`fetchFreshQrAfterRefresh` 轮询解决旧二维码过期；`loginStartInternal` 检测到 NapCat 残留已登录态时自动调用 `requestNapcatLogout("stale-login")` 复位并重试取码，避免返回无二维码任务锁死工作流。
- **排障经验**：
  - `napcat` 空闲时必须保持**未登录状态**（每次农场扫码登录由 `qq-miniapp-auth` 临时驱动登录并在取码后自动注销），切勿手动把 `napcat` 登录成固定账号。
  - 若 QQ 扫码报 `timeout of 10000ms exceeded`、`QRCode Get Error` 或 `coreReady: false`：先查 `docker logs napcat` 是否因 `signal=11` 崩溃导致容器内 `/root/.config/QQ` 状态卡死；必要时清理 `napcat` 容器内 `/root/.config/QQ` 后单独 `docker restart napcat`（**勿动 `qq-farm-bot` 和 `session-host`**）。

---

## 5. 开发与运维避坑清单

- **版本号门控**：新活动（如宠物旅行、琼酿换万金、牧场培育所/闪耀）若游戏服返回 `code=1000026 功能未开启`，优先核对面板系统设置中的客户端版本号（当前仓库 `core/src/config/config.ts` 默认值为 QQ `1.18.2.24_20261218` / 微信 `1.18.2.25_20261218`），以及账号自身是否解锁对应功能/达到等级。
- **宠物旅行页面入口**：活动中心 → 川蜀纪行仅展示战令奖励；出发 / 地图 / 纪念在 **我的农场（个人页）→ 宠物旅行**。
- **国内镜像与构建**：服务器拉取 Docker Hub 基础镜像若超时，可用 `docker.1ms.run/library/...` 或 `swr.cn-north-4.myhuaweicloud.com/ddn-k8s/...` 拉取后 `docker tag`；`docker compose build` 务必传入 `NPM_REGISTRY=https://registry.npmmirror.com/`。
- **Git 规范**：commit message 统一使用简体中文 + Conventional Commits 前缀；禁止提交 `.deploy.env`、`__pycache__/`、`*.pyc` 及任何凭据/Webhook。
