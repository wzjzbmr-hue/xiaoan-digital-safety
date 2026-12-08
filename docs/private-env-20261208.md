# APIKey与私有环境配置

2026-12-08，用户要求APIKey不得泄露，抽离成独立env配置。代码仍通过环境变量取得密钥，不将真实值写入源码、示例、文档、浏览器或Git。关联R12/R15/R16及S5配置边界；领域ER、业务状态和供应商协议不变。

## 当前实际配置归属

| 文件/变量 | 所有者与用途 |
| --- | --- |
| `/etc/xiaoan/secrets.env` | 生产唯一的当前供应商密钥源；root:root 600，由systemd读入，不放在release或HTTP静态目录 |
| `DASHSCOPE_API_KEY` | 共享阿里文本/视觉/ASR密钥，保留原值 |
| `RETRIEVAL_API_KEY` | 独立百炼检索密钥，仅Node使用 |
| `XIAOAN_BAIDU_APP_KEY` | 百度人物会话签名，仅Node使用；浏览器只取得短期签名地址 |
| `/etc/xiaoan/app.env`、`asr.env` | 只保留角色运行参数；不再重复保存APIKey |
| `.env.local` | 本地环境的私有配置文件；复制根`.env.example`后在本机填写，不入Git |
| `deploy/secrets.env.example` | 空值服务器密钥模板，可入Git；不包含实际凭据 |
| `/etc/xiaoan/login-credentials.json` | 原有账号密码校验摘要，独立于供应商APIKey；不包含明文密码，不迁移成明文env |

systemd按顺序读取角色env，再读取`secrets.env`。ASR的`UnsetEnvironment`去掉其他供应商密钥，只保留它需要的阿里密钥。Node在构建百度签名器后删除相应process.env项，业务/页面不接触该密钥。旧候选服务已停止，其包含重复密钥的`login-candidate.env`已在私有备份后移除。

需要更换供应商凭据时，在服务器私有`secrets.env`修改对应值，重启受影响服务并验证；禁止将真实值填进`*.env.example`后提交。历史回退备份仍含当时的私有配置，目录700、备份文件600，不上传GitHub或文档站。

## 模板与已有运行语义

本地可按README复制`.env.example`。共享阿里密钥使用`DASHSCOPE_API_KEY`；独立`TEXT_API_KEY`、`RETRIEVAL_API_KEY`等覆盖项只有实际需要时才取消注释并填写。当前文本/检索装配对空字符串保持已有语义，显式定义空覆盖会遮蔽共享密钥，模板因此不再默认声明这些空覆盖项。没有改变现有提供器或供应商实现。

正式systemd单元和`deploy/login-release.py`已同步新密钥文件路径；隔离候选由systemd加载密钥、Node加载非敏感候选参数，不生成新的密钥副本。生产运行源码仍为`5f59522`，本轮只调整私有配置与systemd加载方式，未切换release。

## 变更与验证

`deploy/separate-secrets.py`在服务器本地合并env，验证相同变量无冲突、原角色值不变，原子写入600私有文件并备份原文件。出现冲突不继续覆盖；外层服务验证失败会恢复原配置。脚本只输出变量名、权限和布尔检查，不输出值。回退保持原文件字节，包括原换行格式。

5项合成配置测试覆盖：单文件分离/ASR最小密钥范围、不同共享凭据拒绝、完整回退、新备份重跑不重复改服务、示例不存在填充值。Windows测试不能证明Linux权限，生产权限另实测。

真实执行证据见`evaluation/private-env-20261208.json`；提交历史与工作树扫描分别记录，不用“仓库私有”替代密钥隔离。未宣称扫描能识别任意未知格式凭据。本轮不轮换现有APIKey，避免中断已授权服务；未出现需要改写Git历史的已确认泄露。

## 状态与后续边界

已实现：独立密钥env、角色配置去重、最小ASR环境及Git忽略规则。已验证：合成迁移/回退、角色有效配置不变、Linux600权限及服务启动；真实链路结果见当轮证据。未验证：所有供应商准确率、现场设备和SLO，不能因配置迁移记作完整功能验收。未实现：集中密钥托管/自动轮换平台，不属于当前原型范围；声纹、方言、Higgs、企微替代人物和RAG重建继续延期。
