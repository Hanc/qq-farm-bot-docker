# 活动数据热更新（增量方案）

> 目标：**上新活动不必重建镜像**。数据（活动 ID / 窗口 / 奖励表 / catalog）改文件即生效；
> 只有新增协议消息、新动作实现或新前端页面才需要重新构建——那种情况走 `--app-only` 部署，账号不掉线。

## 装载顺序

```text
1. $FARM_DATA_DIR/activity-data/<name>.json    ← 运行时覆盖（优先，服务器上改这里）
2. core/src/activity-data/<name>.json           ← 随镜像发布的默认值
```

- 容器里 `FARM_DATA_DIR=/app/core/data`，所以覆盖目录是 `/app/core/data/activity-data/`（已挂卷，重启不丢）。
- 读缓存按文件 **mtime** 失效：改文件后下一次读取自动生效；`reload` 接口用于强制清缓存并推进版本号。
- 模块：`core/src/config/activity-data-store.ts`；消费方在每次对外调用前比对版本号重建派生索引。

## 当前已接入增量装载的内容

| 数据 | 文件 | 消费方 |
|---|---|---|
| 川蜀纪行活动配置（城市 / 卡牌 / 食物 / 玩具 / 宠物犬 / 战令） | `activity-data/travel-2026122501.json` | `services/activity-center/travel.ts`（版本变化重建索引） |
| 活动目录窗口登记（本地兜底展示） | `activity-data/directory-windows.json` | `services/activity-center.ts` 的目录注入、`config/travel-activity-window.ts` 的活动期判断 |

其余 12 个活动仍是 `import` 进 bundle，属于"增量"边界：不动它们，避免回归面扩大。
后续要迁移某个活动，把 `import` 换成 `getActivityData('<name>')`，再在对外方法前加版本同步即可。

## 管理接口

```bash
# 只读诊断：默认/覆盖目录文件清单 + 已登记窗口
curl -s -H "x-admin-token: <面板登录 token>" https://<你的域名>/api/activity-data/info

# 强制重载（主进程 + 每个业务 worker 各清一次缓存）
curl -s -X POST -H "x-admin-token: <面板登录 token>" https://<你的域名>/api/activity-data/reload
```

返回示例：

```json
{
  "ok": true,
  "data": {
    "version": 12,
    "cleared": 3,
    "workers": [{ "accountId": "10001", "ok": true, "data": { "version": 9, "cleared": 2 } }],
    "windows": [{ "id": "2026122501", "name": "川蜀纪行", "beginSec": 1796954400, "endSec": 1799510399 }]
  }
}
```

`workers` 是每个账号业务进程的重载结果；某个账号失败会在该项里给出原因，不影响其它账号。

## 上新活动的推荐流程

1. 生成/拿到活动数据 JSON，放到服务器的 `/app/core/data/activity-data/`（或先按默认路径进镜像）；
2. 若活动目录需要本地兜底展示，在 `directory-windows.json` 加一条 `{ id, groupIds, name, beginSec, endSec }`；
3. 调一次 `/api/activity-data/reload`，面板刷新即可看到（账号在线不动）；
4. 涉及新协议/新动作/新页面时，再走 `python scripts/deploy/redeploy.py --app-only`（业务容器重启，连接不断）。

## 边界

- **不会**热更：proto 新消息、新 RPC 动作、前端 Vue 组件（这些需要构建镜像）。
- 数据格式错误直接反映为接口报错，不会"猜"默认值；先看 `/api/activity-data/info` 确认实际装载的文件路径。
- 覆盖文件建议保持与默认文件同名，便于对照 diff；不同活动用各自的文件名。
