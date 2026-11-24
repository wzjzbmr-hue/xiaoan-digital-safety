# UI评审预览（2026-11-25）

这是独立设计预览，正式app不得导入此目录。合成对话/识别状态常显，不接ASR/RAG/数字人API，不开麦克风。本机合成音频实际经WebAudio分析后驱动闪电球体的柔和呼吸，轨道不随音波扭曲。

在仓库目录运行：

    python review/serve.py --port 4396
    python review/test_review.py
    python review/test_bi_review.py
    python review/build_review.py

预览：http://127.0.0.1:4396/ ；截图状态图：/map.html ；概念稿：/concepts.html 。桌面与手机顶部“状态预演”可切换人物、替代形象、权限与播放状态，并试听音波动画。

依赖：Python、Playwright与本机Chrome；review本身仅HTML/CSS/原生JS。参考图、生成稿、提供的看板、合成WAV、截图/录像及含业务截图的HTML保留在仓库外 `../work/ui-review-20261125/`。这保证提交不携带用户业务原文/音频/密钥，但意味着只克隆Git不能获得私有参考素材。生成API仅由仓库外私有调用器使用桌面密钥，浏览器不接触密钥。

`model.json`记录实际UI源摘要、截图哈希、状态节点及转移条件；build_review.py在源码或截图失配时失败，防止旧截图冒充当前界面。测试与用户验收分别记录，详情见../docs/ui-refresh-20261125.md。

BI展示重设计：`python review/test_bi_review.py`独立对照原HTML与新展示、导入导出及手机布局。原数据及脚本不在本仓库复制，演示/展开只改变视图，详见../docs/bi-ui-redesign-20261125.md。

最新视觉按flare原稿统一，visual-tokens.css与concept-scene.svg复用到站点和BI；不是把含有假数据/控件的生图贴在网页上。原图人物只用于显式标注的布局预览；正式app仍不得导入本评审目录。

演示与边界复测：运行`python review/test_demo.py`（39个独立场景）；再构建状态图。场景报告位于http://127.0.0.1:4396/captures/demo/report.html，含逐项截图和无混音录像。识别/问答/设备/部分失败使用受控适配器，不能当真实供应商验收。
