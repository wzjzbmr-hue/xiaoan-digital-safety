# 小安 · 新原型

独立仓库，已确认的UI保留为设计基线；当前实现S1真实文字问答、连续资料上下文和原文溯源。语音是最终展示主入口，真实ASR/数字人、BI和图片按后续阶段接入。

## 实际入口

需要Node.js 24+，使用内置HTTP、fetch与SQLite，无运行依赖安装。

```powershell
Copy-Item .env.example .env.local
# 在服务器私有配置中填写实际文本/检索端点和鉴权；不要提交.env.local。
npm start
```

打开[实际工作台](http://127.0.0.1:4382/app/)。未配置模型时明确不可用，允许保存资料；不会回答设计夹具内容。端点协议兼容时可配置本地服务，其他协议后续增加薄适配器。现有服务器环境变量兼容仅在HTTP装配入口处理，不进入业务或页面。

资料支持TXT/Markdown，上传后持续用于同一会话；点击引用看真实片段、可得章条款/页码与逐字依据，缺字段不补造。会话、草稿、原轮材料版本及消息保存于`var/xiaoan.sqlite`。移除资料只解绑后续轮；重试保原输入。回答直接在当前消息流式输出，无后台ready轮询或确认播报。

当前服务仅绑定本机地址，并用HttpOnly cookie隔离浏览器资料；这不是企业登录系统或公网生产部署。服务器真实依赖验证使用隔离进程和SSH隧道，API密钥留原服务器，未复制到本地。

## 设计基线

```powershell
npm run ui:preview
```

[已认可的设计预览](http://127.0.0.1:4371/design/) · [截图状态转移图](http://127.0.0.1:4371/docs/state-review.html)。`design/`中的合成资料、识别和人物均为设计预演，未接真实媒体。正式服务只公开其纯CSS，不提供夹具模块。普通页面没有数字人；后续只有显式进入全屏语音才连接人物，语音BI保留脸部小窗与实时语音条。

## 施工检查

```powershell
npm test
npm run backend:models
npm run check
```

`backend:models`从实际SQL/契约生成组件、时序、状态、ER和字典；`check`核对模型及验证摘要是否与代码一致。修改行为须更新相关模型、重跑受影响测试并记录新证据，不能沿用旧“通过”。本地测试服务器和真实供应商样本分开；浏览器脚本要求明确的隔离testMode，正常测试不会调用云API。

完整测试入口与范围：[实际后端模型](docs/backend.md) · [当前施工状态](docs/status.md) · [S1验证记录](docs/backend-verification.json) · [开发导航](docs/README.md)。获准真实样本可显式运行`python tests/live_s1.py --allow-live --base-url http://127.0.0.1:4384`，报告只保存统计，不保存原文、回答或凭据；这是3次真实调用，不属于普通离线测试。

诊断文本日志在私有目录，启动/每小时/写入清理，30天、100MB上限，不保存通话原音。日志失败不阻断问答。日志保留期不自动作用于SQLite业务正文；备份、删除政策和正式部署在交付阶段明确。

## S2独立语音候选（2026-11-24）

分支 feature/voice-kit-integration；实际全屏语音入口复用批准设计与原会话。见 [接入、配置与差距](docs/voice-integration.md) 和 [实际模型](docs/backend.md)。普通文字页不建立数字人连接；真实BI尚未接入，不把旧设计预演当实现。
