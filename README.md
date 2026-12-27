# dsh-model-alias · 官方模型别名（趣味显示名插件）

> **一个单独、只图一乐的趣味插件。** 它只修改 DSH 里 DeepSeek 官方与官方 API 模型的显示名称，不涉及任何其他改动：模型 id、请求、路由、计费、上下文能力、推理等级、账号凭据和会话记录全部保持原样。

给 DSH 里的 DeepSeek 官方模型起一个自己喜欢的显示名，例如 `deepseek-flash` → `DeepSeek-V4.1-疾风骤雨·Ⅰ`。入口在 **设置 → 模型** 页面最底部（`settings.models.footer` 槽位）的「官方模型别名」面板。

[中文](README.md) | [English](README.en.md)

## 它做什么

- 只作用于两条官方路由：`deepseek-official` 和 `deepseek-account`，共用这一份白名单。
- 模型由实时目录动态列出，不把 `deepseek-flash`、`deepseek-v4-pro` 写死在界面里；其他第三方 provider、自定义 API 路由不显示、不修改。
- Host 半只包装 `ctx.llm.listModels(provider)`：先调用原方法，再对白名单 provider 且命中别名表的条目返回浅拷贝，只替换 `name`；不改 `id` / `provider` / `description` / `badge` / `inputModalities`，也不原地修改原条目或官方模型目录。
- 不拦截请求，不做代理，不调用模型，不联网，不新增会话日志事件。会话记录里的 model id 仍然是原始值。
- 不修改 `llm-deepseek` / `llm-deepseek-account` 的配置、API Key、`baseURL`、默认模型或官方模型目录。
- 停用或卸载插件时，现场删除加在 `llm` 实例上的自有属性 `listModels`，官方名立即恢复；不留下模型覆盖。

## 使用

1. 打开 **设置 → 模型**，滚到页面最底部。
2. 每行显示 `provider`、原始 `model id` 和「当前显示名」。
3. 在输入框里填新名字，按 Enter（输入法组字中的 Enter 只确认候选，不会提交）或点「保存」。留空保存或点「恢复官方名」即删掉别名，退回官方名。
4. 保存后立即生效：模型选择器和其他读取 `listModels()` 的界面会通过 `llm/models-updated` / `settings/document-updated` 自动刷新，不用重启。
5. 右上角「刷新」只重读 Host 的配置与目录，不会清掉其他行还没保存的输入。首次加载失败会显示错误和「重试」；后台刷新失败保留当前面板。

## 配置

配置存在插件自己的 settings namespace `dsh-model-alias`（等于 profile patch 里的 entry id），不碰官方 LLM 插件配置。面板的读写走现有 `ctx.remote.settings.describe / mutate`，没有自建 HTTP 路由。

```yaml
- id: dsh-model-alias
  name: dsh-model-alias
  config:
    aliases:
      deepseek-official/deepseek-flash: "DeepSeek-V4.1-疾风骤雨·Ⅰ"
      deepseek-account/deepseek-flash: "DeepSeek-V4.1-疾风骤雨·Ⅰ"
    maxLength: 80
```

- `aliases`：`provider/modelId → 自定义显示名`。键按第一个 `/` 拆成 provider 与 modelId。
- `maxLength`：别名字符上限，默认 80，范围 1–200，按 Unicode 码位计数（一个 emoji 算一个）。面板和 Host 都执行这个上限。
- 两个字段都是 volatile 字段，修改后面板通过 `settings.mutate` 写入；普通配置改动会重启插件，也是安全的。

## 名称规则

- 允许中文、英文、日文、数字、标点、罗马数字（Ⅰ/Ⅱ/Ⅲ）、表情符号等各种 Unicode 文本，没有词表或 ASCII 限制。
- 自动去掉首尾空白；空字符串（或只有空白）表示删除别名、退回官方名。
- 拒绝控制字符（C0、DEL、C1）、换行（含 U+2028/U+2029）以及方向嵌入/覆盖/隔离控制符（U+202A–U+202E、U+2066–U+2069）。内部的普通空格允许。
- 超过 `maxLength` 个 Unicode 码位拒绝。
- 不做重名校验，不同模型可以同名；每行始终保留原始 provider 和 model id。
- 纯文本渲染：React 文本节点直接输出，不解析 HTML / Markdown。测试里用 `<b>Bold</b>` 验证它只作为字面文字出现。

## 冲突与限制

- 启动时如果发现 `llm.listModels` 已经是别人的自有属性（另一个插件也在包装它），本插件不会叠加第二层包装，不会替换或删除对方的包装；它会写一条带 `[dsh-model-alias]` 前缀的警告日志说明别名未启用。请只保留一个包装插件，然后重新加载 / 重启 DSH。这覆盖最常见的同类包装方式（像本插件一样给 `llm` 实例加自有属性）；如果对方直接改原型方法，没有可靠的基准可判别，不在此检测范围。
- 如果本插件先装上、之后又被不检查冲突的插件覆盖或删掉包装，面板会从目录反查：已保存的别名和实际显示名对不上时，顶部显示「有 N 条已保存的别名没有生效」，保存后也会提示可能是 `listModels` 冲突。此时停用冲突插件并重新加载本插件即可。
- 如果另一个包装层在本插件之后叠在它上面并仍调用本插件：停用本插件会先让本插件的包装逻辑变为直通（不再应用别名），即使上层包装还留着；同时写日志提醒上层包装仍在，需要一并停用或重启 DSH，才能恢复原始显示。
- 只替换 `listModels()` 返回的 `name`。`resolveModelInfo()` 的 `name` 仍返回官方名；已核实它在本机 0.3.0-rc.4 里只用于能力/推理元数据，不用于模型选择器的显示名。选择器的目录来自 `modelController.catalog()`，它读取的是 `listModels()` 的 `name`。
- 已经用官方名缓存了显示文本的消费者，可能要到下一次刷新才看到改名；本机模型选择器订阅了 `llm/models-updated` 与 `settings/document-updated`，保存后即刷新。

## 安装

从 GitHub 安装（推荐）：

```powershell
dsh plugin --profile desktop add github:JunKoProject/dsh-model-alias
```

装完如果界面没有立刻出现，完全退出 DSH（含托盘）再启动。

本地开发目录安装：在 DSH 插件管理里添加本地目录 `E:\DSH ME\plugins\dsh-model-alias`，或由 agent 调 `plugin_manager` 的 `install_bundle`（`target` 指向该目录）。以插件管理器返回的 `application` 为准：`applied` 表示已生效，`restart-required` 才需要完全退出 DSH（含托盘）再启动。

## 回滚与卸载

- 停用：停用 `dsh-model-alias` 这一行即可；包装被删除，显示名立即恢复。配置可留着，重新启用后继续用。
- 卸载：由 `plugin_manager` 移除 bundle。需要手动清理时，删掉 profile `cordis.patch.yml` 里 `id: dsh-model-alias` 的条目以及 profile `package.json` 里对应的依赖 / bundles 条目即可。
- 本插件不写内核文件，也不写 profile 之外的文件。

## 文件

```
index.js                 Host 半：Config、包装 listModels、卸载恢复、广播
lib/alias-core.js        纯逻辑：白名单、键解析、名称校验、索引、目录改名
client.js                浏览器半：settings.models.footer 面板（手写 ModuleLoader bundle）
cordis.patch.yml         bundle 插入行（id/name = dsh-model-alias）
locale/en.json, zh.json  插件管理器显示名与说明
icon.svg                 原创标签图标（36×36，≤ 256 KiB）
README.en.md             English README
LICENSE                  MITNC-1.0
docs/verify-*.png        2026-12-19 实机验证截图
test/                    离线测试
```

## 实机验证（2026-12-19）

在运行中的 DSH 0.3.0-rc.4 窗口里亲手走了一遍（设置 → 模型）：

1. 面板正常显示 4 行官方模型（deepseek-official / deepseek-account 各两个），第三方不出现，见 [初始面板](docs/verify-initial.png)。
2. 把 `deepseek-account/deepseek-flash` 改为 `DeepSeek-V4.1-疾风骤雨·Ⅰ` 并点「保存」：行内出现「自定义」标签并提示已保存，profile 的 `cordis.patch.yml` 里 `dsh-model-alias.config.aliases` 写入了该键，见 [保存后](docs/verify-save.png)。
3. 同一时刻，输入框底部的模型选择按钮显示名从 `DeepSeek-V4.1-Flash` 立即变成 `DeepSeek-V4.1-疾风骤雨·Ⅰ`；会话的 model-selection 上下文仍是 `deepseek-account/deepseek-flash`（原始 id 未变）。
4. 点「恢复官方名」：行内显示「已恢复官方名」，profile 配置回到 `aliases: {}`，底部模型选择按钮立即变回 `DeepSeek-V4.1-Flash`，见 [恢复后](docs/verify-restored.png)。

## DSH 0.4 兼容（2026-12-27）

- `engines.dsh` 加入 `^0.4.0-rc.1`，同时保留 `^0.3.0-rc.4`。
- 随 Cordis 关联服务键名迁移，客户端注入键从 `remote.settings` / `remote.models` 改为 `remote:settings` / `remote:models`；代码里的属性访问写法 `ctx.remote.settings` / `ctx.remote.models` 不变。
- 在运行中的 DSH 0.4.0-rc.1 上实测：插件 `active`；`POST /api/models/catalog` 返回的 `deepseek-flash` 显示名为 `DeepSeek-V4.1-疾风骤雨·Ⅳ`、`deepseek-v4-pro` 显示名为 `DeepSeek-V4-惊涛骇浪·Ⅰ`；离线测试 40 项全过。

## 离线测试

```powershell
cd 'E:\DSH ME\plugins\dsh-model-alias'
npm test                 # node --test：core / host(假 ctx) / client(真 React 渲染) / manifest
```

真 Cordis 集成测试（读取本机安装的 `cordis`、`dsh-llm`，需要 DSH 的 Electron 作 Node 运行）：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& $env:DSH_NODE_EXECUTABLE 'E:\DSH ME\plugins\dsh-model-alias\test\cordis.integration.mjs'
```

覆盖：真实 `Config` 生成 volatile 引用、包装真实 `LlmRuntime.listModels`、只改官方 provider、非官方不动、原错误照传、dispose 恢复原型方法、外来包装冲突不叠加、配置更新后显示名保持生效。客户端测试用 `react` + `react-test-renderer` 真渲染面板，覆盖加载、筛选、保存、恢复、空值删除、校验、回滚、冲突刷新、未生效提示、纯文本渲染、Enter 提交和卸载时的事件解绑。

## 许可

本项目采用 [MITNC-1.0（MIT + NO CLAUDE License）](https://github.com/the-shop/mitnc) © 2026 JunKoProject。

它是基于 MIT 的 source-available 许可，**不是 OSI 开源**（OSD 第 5 条不允许针对特定组织设限）：除 Anthropic PBC 及其关联方、代其行事的人员、爬虫、训练/评估流程和产品外，其他人仍可按 MIT 式条款使用、修改、再分发和商用。

2026-12-18 Anthropic 宣布限制公众使用其模型做 LLM 预训练研究，却保留自家内部研究不受限。我们不愿意把代码、研究、建议和工具交给一家限制公共 AI 研发、又要求别人开放的公司。智力是大家最宝贵的财富，独享是独享不来的。
