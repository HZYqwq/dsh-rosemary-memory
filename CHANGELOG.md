# 更新日志

## 0.3.5

- 修复：客户端 bundle 现在**每次都调用** `__ModuleLoader__.load`，只吞掉加载器自己抛的 “duplicate factory registration”。
- 原因：0.3.4 里用 `window.__dshRosemaryMemoryLoaded` 做过“二次执行直接跳过”的保护；但宿主在同一个页面内重试同步（例如 bundle 版本号变了）时会重新执行同一个文件，这时守卫已经是 true，`load` 根本没被调用，宿主把它判成 `loaded without registering`，整页面板被卸掉。
- 顺序：先做语法检查，再确认宿主 `/plugins/events` 里 bundle 仍指向本插件，最后用 `set_bundle false → true` 让宿主换新 rev。

## 0.3.4

- 新增 `excludeProjects`（bundle config）：列出的工作区整段不参与归纳——侧栏按钮、`/digest`、`memory_digest` 工具都会跳过 cwd 命中该路径（或在其子目录下）的会话，被排除的会话永远不会进入跨会话记忆。
- 匹配按路径归一化、大小写不敏感；默认配置里把 `D:/chat` 排除，改 `dsh.bundle.patch.yml` 的 `config.excludeProjects` 即可增减。
- `/status` 返回 `excludeProjects`，方便确认当前生效的排除列表。
## 0.3.3

- 适配 DSH **0.3.0**：`engines.dsh` 上界从 `<0.3.0-0` 放宽到 `<0.4.0-0`。0.3.0 把宿主 `cordis` 升到 `~4.2.0`，但本插件用到的 `main` / `sidebar.panellist` 插槽、`webServer.register` 前缀路由、`tools.register`（`output: { schema, render }`）签名都未变，0.3.0-rc.1 上实测可直接加载

## 0.3.2

- 新增：**记忆可以编辑**。每条记忆（含加权压缩条目）旁边有「编辑」，改完只影响显示、检索与摘要里的措辞，`notes.jsonl` 里的原始记录不动；「还原原文」清掉覆盖层就回到原样
- 实现方式：覆盖层而不是改写记录 —— `data/overrides.json` 用「项目 + 原文归一化文本」作 key，所以下次归纳、重新压缩、换会话都不会把修改冲掉
- 检索也走覆盖层：`/recall`、`/brief`、`memory_recall`、`memory_brief`、`/units` 都读同一份应用过 override 的 note 列表
- 新增路由 `POST /dsh-rosemary-memory/units/edit`（`{key, text}`，text 为空即还原）
- 界面：标题旁显示「已编辑」，编辑器提示「只改这条记忆的措辞，原始记录不动」
- `stats` 增加 `edited` 与 `overrides` 两个计数

## 0.3.1

- 修复：**压缩检查点被当成用户提问**。DSH 压缩后会追加一条 `source.kind = 'compact-checkpoint'` 的合成 `user/message`；压缩发生在没有打开回合的空档期时，它会被写成一条 user 为英文 preamble 的假 run。已加入 `PSEUDO_USER_KINDS` 白名单
- 修复：**标题式行被存成结论**。`**③ 两个必须改的点**`、`必须重写的只有三块：` 这类能命中 `DECISION_RE` 的标题／引导句不再入库（新增 `isStatement()` 过滤：过短、以冒号逗号结尾、纯加粗包裹、无谓语且 <26 字）
- 改进：note 的 `title` 改为取首句（第一个逗号前，≥8 字才用），`body` 保留整句，不再出现 `title == body`
- 改进：剥离 `结论先说` / `先说结论` / `一句话` 前缀和 `#` 标题符
- 修复：**同一 bundle 被执行两次会抛 duplicate factory registration**。改名后陈旧模块图会按旧 id 重新请求旧 rev，拿回的不是 JS；`client.js` 加一次性守卫，第二次执行变成 no-op
- 修复：**并发归纳**。`/digest` 加单飞锁，正在跑时返回 409，避免两个请求同时读写同一批 JSONL
- 改进：**归纳期间让出事件循环**。每处理完一个会话 `setImmediate` 一次，桌面版宿主被守护进程监督，长时间阻塞看起来像挂死（实测 36 会话仍约 3 秒）
- 补 `engines.dsh` 版本约束
- 说明：DSH 压缩只遮蔽（`shadowedSeqs`）原始记录、不删档，所以 digest 仍能读到被压缩掉的完整回合；本次只影响合成检查点那条

## 0.3.0

- **改名：`dsh-memory` → `dsh-rosemary-memory`**（rosemary 是迷迭香：记忆的香料）。包名、bundle 名、客户端模块 id、导出名全部跟着改；`/dsh-memory/*` 路由前缀保留为别名，旧书签和旧客户端 bundle 不会 404
- 环境变量：新增 `DSH_ROSEMARY_MEMORY_DIR`，旧的 `DSH_MEMORY_DIR` 继续识别
- 发布到 npm：补 `repository` / `homepage` / `bugs` / `publishConfig`，去掉 `private`，包内 18 个文件、32.8 kB（`data/` 永不打包）
- `dsh.bundle.patch.yml` 不再写死 `storeDir`，默认 `<插件目录>/data`；要换位置就加 `config: { storeDir: ... }`
- 修 `lib/units.js` 注释里一处乱码（`鈥?` → `—`）

## 0.2.0

- 记忆改成**侧边栏整页**：左栏「🧠 记忆」→ 加权记忆列表 + 阈值设置，输入框旁的按钮已移除
- 新增 `lib/units.js`：把相似 note 聚成加权单元，达到阈值的升级为「加权压缩条目」（playbook），展开可看被压缩的原文
- 新增路由：`GET /dsh-rosemary-memory/units`、`POST /dsh-rosemary-memory/compress`、`GET|POST /dsh-rosemary-memory/settings`
- 阈值可调：再压缩阈值（条数 / 权重下限 / 相似度）写 `data/state.json`；bili 上下文阈值写 `~/.config/billion-context/billion-context.json` 的 `compress` 段，保留其余键
- 记忆库默认落在**插件目录** `data/`，可用 `DSH_ROSEMARY_MEMORY_DIR` 或 config `storeDir` 覆盖
- 修复：`memory_recall` / `memory_brief` 不再把当前目录当硬过滤条件（跨项目召回会被悄悄滤空）
- 修复：`/digest` 什么都不传时只归纳**最新会话**，不再扫全机器

## 0.1.0

- 首个版本：读 DSH 会话存档（逐帧 zstd + JSONL）→ 确定性归纳成 run / note
- 四个宿主工具 `memory_digest` / `memory_recall` / `memory_remember` / `memory_brief`
- 确定性召回打分（精确 / 三元组 / 时间 / 频次 / 跨会话信任 / 人工权重）
- 全部本地 JSONL，不跑模型、不上服务器
