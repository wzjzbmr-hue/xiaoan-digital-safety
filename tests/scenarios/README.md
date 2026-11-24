# 语音真实UI测试

使用用户提供的 avatar-interaction-no-voiceprint-20261124 包内 mic-signal-lab。这里只保存适配批准UI的场景/选择器，不保存音频或供应商凭据。测试只发送经用户同意的合成音频；真人设备验证另行安排。

1. `node tools/prepare-voice-test.mjs <解压包根目录> <私有测试目录> [候选URL]` 将 @fixtures 展开为包内真实文件。此步骤不执行测试、不上传。
2. 在包内测试环境运行 `tools/run_portable_suite.py --suite <目录>/suite.json --adapter <目录>/adapter.json --out <新的结果目录> --input-device-regex <当前输入设备> --output-device-regex <当前实际输出设备> --loopback`，PYTHONPATH指向包内mic-signal-lab。
3. 确认系统实际输出设备，不能采错设备后把静音当通过。每次新目录保留失败分母。真实测试会产生服务费用；百度50002余额不足后停止人物测试，补充额度再复测。

N01短停顿合并、N02条件长句修订、N03明确插话、N04未接BI的真实反馈、N05回声/静音/尾音/重入、Q01引用/历史不重建人物。N04不依赖人物连接完成，不能冒充真实BI测试。Q01用1920×1080，其余默认1100×800；均沿用实际按钮。录制输出只存本机私有测试目录，不提交Git。物理夹领麦/现场噪声/企微/账单停止均不由软件回采认证。

异常补测：`python tests/voice_fault_ui.py --package-root <解压包根目录> --out <新私有目录>`，PYTHONPATH同上。16场景及注入/真实边界见 docs/voice-fault-testing.md；不等于物理设备或手机真机验收。

麦克风选择：`python tests/microphone_ui.py --package-root <解压包根目录> --out <新私有目录>`。该测试保留设备权限/枚举而不强制input_pattern，用实际input-open标签验证Realtek/ToDesk选择；ASR内容依然只来自合成音频。详情docs/microphone-selection.md。
