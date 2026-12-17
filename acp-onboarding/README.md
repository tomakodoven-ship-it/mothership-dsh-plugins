# Mothership ACP Onboarding

在 DeepSeek Harness 当前会话中为 Codex、Claude Code 和 Antigravity 安装所需组件、引导厂商授权，然后使用原生 ACP 会话。

- 包名：`@mothership/dsh-acp-onboarding`
- 版本：`0.1.11`

## 功能

- 会话输入工具栏默认显示「选择 Agent」，切到外部 Agent 后显示其名称。菜单从输入工具栏上方展开，与旁边的选择器共用菜单交互，当前 Agent 用勾标记，各厂商 CLI 的登录状态另行显示。点选后依次显示环境准备、账号授权和连接结果。Host 只检查和安装当前选择需要的组件。
- 复用宿主 PATH 中的可执行文件和之前完成的安装。只有登录检查与 ACP 握手都通过才会直接使用。首次授权成功后再写入 Agent 配置，取消不会创建新配置。
- 安装 Codex 时优先复用适配器附带且支持设备授权的官方 CLI，缺失或不兼容时再安装独立 CLI。大包在工作台内依次解压。
- 同一会话的选择列表会合并并发登录检查，最多复用 10 秒的检查结果。发起授权后重新核实账号状态。点击已经在使用且已登录的 Agent 会直接回到会话。
- Codex 可一键复制设备码并打开授权页，也能单独复制。Claude Code 和 Antigravity 提供专用授权码输入框。倒计时显示本次工作台登录请求的剩余时间。
- 授权后重新检查 ACP 连接，并在发起操作的空白会话里选中 Agent。已有消息的会话直接打开切换确认框，选择新建空白会话或交接，取消时保留原会话。
- 安装和授权期间可以收起弹窗，在工具栏查看进度。后台进入授权阶段时，可从提示直接返回。弹窗提供取消和重试入口，重试复用已完成的安装。
- 选中 Agent 或返回工作台标签页时会预取套餐与额度。成功结果在 Host 内存里保留，60 秒内直接复用，5 分钟内可先显示带时间的结果再刷新。点「刷新账户信息」可立即重新查询。重新登录后会清空对应缓存。
- Linux 和 Windows 上的 Antigravity 通过 `agy usage --json` 读取额度，仅显示官方命令返回的额度与重置时间。macOS 沿用打开面板时的本地终端查询。

## 安装与使用

面向 DSH Web `0.2.2-rc.5`。宿主需要 Node.js 24.9 以上版本、npm 和联网能力。安装器覆盖 Linux、macOS 和 Windows 的 arm64、x64。Linux 和 macOS 安装 Antigravity 时需要 `tar`。Windows 可复用 Mothership 本地工作台启动器附带的 Node 和 npm，Antigravity 使用 Google 发布的 Windows 可执行文件。

1. 从本目录构建，或拿到已构建的 `mothership-dsh-acp-onboarding-0.1.11.tgz`。
2. 在 DSH 插件管理页添加并启用该 bundle。
3. 打开有工作区的会话，点击输入工具栏的「选择 Agent」或当前 Agent 名称，然后点选要使用的 Agent。需要授权时，在弹窗打开厂商授权页面。
4. 空白会话连接成功后会自动选中 Agent，可以直接发送消息。已有消息的会话从「选择 Agent」直接进入切换确认。「新建空白会话」会在同一工作区打开所选 Agent。「交接会话」先生成可编辑的摘要，再由你决定是否发送。

本 bundle 提供自己的 ACP 服务。用于已有上游 ACP 插件的工作台时，应先在插件管理页停用上游 bundle。

## 配置

无插件专属用户配置。安装到 DSH Host 的 `~/.local/share/mothership-acp`，Windows 使用 `%LOCALAPPDATA%\Mothership\ACP`。厂商 CLI 使用各自的登录存储。Linux 和 macOS 缺少系统 CA 文件时，可用 Node 内置的 CA 根证书启动原生 CLI。托管容器的 HOME 需要持久化。

## 权限与限制

操作绑定当前会话，仅限能管理 Host 设置且拥有会话访问权限的 Host 所有者。依赖在 DSH Host 上以该进程的系统用户权限运行。回填值只交给本次登录进程，插件只回传必要的授权提示和流程状态。

## 开发与测试

需要 Git、Node.js 24.9+ 和 pnpm。构建检出上游 v0.2.2-rc.5.7 对应的固定提交，应用 `upstream.patch`，使用上游锁文件构建并校验 DSH bundle。可以将 `DSH_ACP_SOURCE` 指向已获取该标签的本地 Git 仓库。

```sh
npm test
npm run build
```

自动化测试覆盖授权链接校验、会话归属、取消、重试和过期。构建时还会测试额度缓存、登录失效、超时重试、Linux 额度解析，以及有历史消息时的取消、新建、交接和失效检查。已有 Mothership 工作台底座镜像时，可运行原生 DSH 冒烟测试。`codex` 可换成 `claude` 或 `antigravity`。

```sh
docker run --rm --user node --env HOME=/data/home --workdir /data/workspace \
  -v "$PWD:/trial:ro" --entrypoint node mothership-dsh:cloud-base-1 \
  /trial/test/host-smoke.mjs /trial/dist/mothership-dsh-acp-onboarding-0.1.11.tgz codex
```

该测试验证真实依赖安装、授权提示、取消和重试。在干净的工作台还需由用户完成三家厂商的官方登录，并逐一确认收到首条真实回复。

## 分发

构建在 `dist/` 生成安装包，其中包含 Host、浏览器和 Typert 产物，以及上游 MIT 许可证。安装包和本地运行数据应与源码分开保存。

### 图标来源

图标仅用于标识对应产品，权利归各自厂商所有。构建时从 `assets/` 嵌入 PNG，运行时无需请求外部图标。

- [Codex](https://openai.com/codex/) 使用 OpenAI 桌面应用 26.1212.41730 内的 `icon-codex-light.png`。
- [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) 使用 Anthropic 官方 VS Code 扩展 2.1.351 的图标。
- [Antigravity](https://antigravity.google/assets/image/antigravity-logo.png) 使用 Google 产品官网的彩色标志。

## 更多文档

参见 [Issue #4](https://github.com/yyquiet/mothership-dsh-plugins/issues/4) 和 [上游固定版本](https://github.com/zaimokuza-yoshiteru/dsh-acp-adapter/tree/v0.2.2-rc.5.7)。
