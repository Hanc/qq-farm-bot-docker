# 本地改动台账

记录本 fork 相对上游的所有改动，用于**重放补丁**和**排查回归**。

规则：
- 每新增一个本地功能，在这里加一行，成本 10 秒。
- 「挂载点」写具体文件与行号区域，上游重构后照此重新贴回去。
- 大重构后可整体重排，但不要删除历史条目——改为标注「已上游化」或「已废弃」。

配套方法见 [local-change-guide.md](local-change-guide.md)。

---

## 当前清单

| 功能 | commit | 涉及文件 | 挂载点 | 性质 |
|---|---|---|---|---|
| 代码逻辑总览文档 | `656b7ed` | `docs/code-architecture.md`、`docs/README.md`、根 `README.md` | 无 | 纯新增 |
| 一键部署脚本（Docker + nginx + TLS） | `e6d722f` | `deploy/*`、`.gitignore` | 无 | 纯新增 |
| Fork 同步文档 | 见 git log | `docs/fork-sync.md` | 无 | 纯新增 |
| 本地改动指南 + 台账 | 见 git log | `docs/local-change-guide.md`、`docs/local-changes.md` | 无 | 纯新增 |
| 一键重部署脚本（本机调度 + 服务器构建验证） | 见 git log | `scripts/deploy/*`、`redeploy.bat` | 无 | 纯新增 |
| 上游迁移到 `muyuewang/qq-farm-bot-404` | `9fc8e2b` | 全仓库基线替换；重放上述自有文件 | 无 | **已回退** |
| 修 TS2742：`createCaptureApi` 返回类型注解 | `748ed8f` | `core/src/capture/api-server.js`（函数声明上方 JSDoc） | 随 muyuewang 基线一起移除 | **已废弃** |
| 基线切回 `liyangpengs/qq-farm-bot` 最后版本 | `18d6445` | 全仓库基线替换（`5049f69f`）；重放上述自有文件 | 无 | 基线替换 |
| 川蜀纪行（宠物旅行）活动移植 | 见 git log | `core/src/activity-data/travel-2026122501.json`、`core/src/config/travel-activity-window.ts`、`core/src/proto/{travelpb,cardbookpb}.proto`、`core/src/services/activity-center/travel.ts`、`core/src/services/travel-auto.ts`、`core/src/controllers/admin/activity-center/travel-routes.ts`、`web/src/stores/travel.ts`、`web/src/components/{activity/ChuanShuActivityPanel.vue,activity/gameplays/chuanshu/*,pet/PetTravelPanel.vue}`、`web/public/activity-assets/chuanshu/*` | `core/src/utils/proto.ts`（新增 proto 与类型注册）、`core/src/services/activity-center.ts`（`createTravelService` + 导出）、`core/src/services/activity-gameplay-registry.ts`（`chuanshu` 绑定 2026122500/01）、`core/src/types/config.ts` + `core/src/models/store/shared-state.ts`（`travel_auto_*` 开关与归一化）、`core/src/core/worker.ts`（17 个 RPC case + `startTravelTimer`）、`core/src/runtime/data-provider.ts`（17 个 provider 方法）、`core/src/controllers/admin/activity-center/index.ts`（挂载路由）、`web/src/stores/activity-center.ts`、`web/src/components/activity/gameplays/index.ts`、`web/src/views/{ActivityCenter,Personal}.vue`、`web/src/components/settings/AutomationSettingsForm.vue` | 移植自 `muyuewang/qq-farm-bot-404@3dbca04` + `3afef1b`，按本仓库挂载点重接 |
| 活动数据热更新（增量） | 见 git log | `core/src/config/activity-data-store.ts`、`core/src/activity-data/directory-windows.json`、`core/src/controllers/admin/activity-data-routes.ts`、`docs/activity-data-hot-reload.md` | `services/activity-center/travel.ts`（catalog 改运行时装载 + 版本重建）、`services/activity-center.ts`（目录注入读登记表）、`config/travel-activity-window.ts`（窗口优先读数据）、`runtime/data-provider.ts` + `core/worker.ts`（`reloadActivityData` 广播） | 增量：仅新活动/窗口热加载，其余活动保持 import |
| 部署拆出 `--app-only`（只重建业务容器，不掉线） | 见 git log | `scripts/deploy/redeploy.sh`、`scripts/deploy/redeploy.py`、`scripts/deploy/README.md`、根 `README.md` | `redeploy.sh`：新增 `APP_ONLY` 与 `HOST_CID_BEFORE`，重启步骤走 `docker compose up -d --no-deps --force-recreate qq-farm-bot`，验收断言 `session-host` 容器 ID 前后一致 | 部署脚本 |
| 活动目录兜底展示川蜀纪行 + 前端玩法映射修复 | 见 git log | `core/src/services/activity-center.ts`、`web/src/stores/activity-center.ts`、`core/tests/activity-directory-instances.test.js`、`web/tests/travel-chuanshu.test.mjs` | `activity-center.ts`：`registerTravelDirectoryWindow` / `buildDirectoryWindows` 挂在两处目录快照；`stores/activity-center.ts`：`gameplayKey` 的 `chuanshu` 分支必须排在 `stellar` 兜底之前 | 缺陷修复 |
| 客户端版本与 TSDK 同步到 `1.18.0.6_20261201` | 见 git log | `core/src/config/config.ts`、`core/src/utils/tsdk-runtime.ts`、`core/src/utils/tsdk.wasm`、`core/src/utils/tsdk-wx.wasm`、`core/tests/{network-keepalive,tsdk-runtime}.test.js`、`docs/tsdk-runtime.md` | 无 | 版本与二进制同步 |
| 游戏配置数据补齐（2026-12 新物品 / 植物 / 商店 / 图鉴） | 见 git log | `core/src/gameConfig/{ItemInfo,Plant,Goods,Illustrated}.json` | 无 | 纯追加：126 物品 + 21 植物 + 10 商店 + 23 图鉴，已有条目未改 |
| 牧场动物培育所 / 闪耀变异 / 装扮 / 闪耀图鉴（同步 muyuewang 12-18 更新） | 见 git log | `core/src/proto/{ranchlabpb,ranchdecorpb}.proto`、`core/src/services/ranch/{lab,decor,giant-book-target,actions,book,state,transport,contract}.ts`、`core/src/services/{operation-ledger,ledger-store}.ts`、`core/src/config/{ranch-animals,ranch-automation}.ts`、`core/src/utils/proto.ts`、`core/src/utils/tsdk-runtime.ts`、`core/src/utils/tsdk*.wasm`、`core/src/config/config.ts`、`core/src/gameConfig/*`、`web/src/stores/ranch.ts`、`web/src/views/Ranch.vue`、`web/src/components/ranch/{RanchLabPanel,RanchDecorPanel,RanchShinyBookPanel}.vue` | `core/src/services/ranch/state.ts`（`lab` / `decor` 视图与待激活设施）、`core/src/services/ranch/actions.ts`（`research` / `placeDecor` / `activateFacility` 动作）、`core/src/utils/proto.ts`（新 proto 加载与命名空间注册）、`web/src/views/Ranch.vue`（新增“动物培育所 / 牧场装扮 / 闪耀图鉴”页签） | 移植自 `muyuewang/qq-farm-bot-404@71eed66`，保留本地 Docker / 热更新改造；客户端版本与 TSDK 同步到 1.18.2.24 / 1.18.2.25（20261218） |

> 说明：早期条目全部为**文档与独立脚本**，零冲突风险；2026-12 起开始有功能移植（川蜀纪行、版本同步），
> 挂载点已按本仓库实际文件写好，上游重构后照此重贴。
> 后续新增有代码改动的功能时，请务必填写「挂载点」列。
>
> 2026-11-26 回切后，上游基线为 `liyangpengs/qq-farm-bot` 的 `master` @ `5049f69f`
> （作者已于 2026-11-25 宣布停更）。备选分支 `muyuewang/qq-farm-bot-404` 的定制
> （以薯换福、图鉴自动化、精简架构）**未并入**。
> 迁移细节见 [fork-sync.md](fork-sync.md#上游迁移记录)。
>
> **TS2742 补丁（已废弃）**：当时上游 `core/package.json` 声明 `@types/express@^5.0.6`，运行时是 `express@4`，
> `tsc` 生成 `.d.ts` 时无法命名 `express-serve-static-core` 的推断类型导致构建中断。
> 该文件（`core/src/capture/api-server.js`）只存在于 muyuewang 分支，回切后无需此补丁。

---

## 统计

```bash
git fetch origin
git log --oneline origin/master..HEAD        # 自有提交数
git diff --stat origin/master..HEAD          # 改动面
```

健康标准：新增文件占绝对多数，修改行数控制在个位数。
