# 网页提示词生成器（zh-prompt-web）

ComfyUI 插件 `ComfyUI-Z-Image-Prompt-Builder`（VividMuse 中文提示词生成器）的浏览器端复刻，
现在分叉成**我们自己的提示词系统**：词库自有、变体是一等公民、出图效果能回填进词库。

- 词库：`library/`（唯一源，见 `library/README.md`）
- 保真：默认输出与冻结的插件快照**逐字一致**（158 条样本回归），这条现在是**回归测试**，不再是产品目标
- 变体：一条提示词 + 一套采样参数 + 标签，可存、可导、可批量出图
- 证据：`eval/` 的评分表把「哪条措辞好」从品味变成数据

## 用

双击 `dist/index.html` 即可，不需要 ComfyUI、不需要起服务器。

### 左栏：核心字段

默认只显示核心字段（人物 / 服装 / 姿态 / 场景一眼能看到），其余收进「高级字段」折叠。
勾上顶部「显示全部字段」回到插件那样的 8 模块全量视图——逐字比对和精细调参时用。

每个字段三态：`跟随预设` / `随机抽取` / `不使用`；依赖字段会自己折叠（妆容模式、发色模式、穿搭结构分支、写真大类→主题等）。

### 中栏：提示词与结构化槽位

提示词按字段组切成格子（画面基础 / 人物身份 / 人物细节 / 体型 / 发型 / 服装 / 姿态 / 场景 / 视觉表现 / 摄影，外加自由提示词）：

- 每格可以**直接改文字**，`↺` 还原成字段生成的那版；
- 每格的 `🎲` **只重抽这一格**，其余字段锁死；抽到的值落地成显式值，左栏同步显示；
- 姿态会连带换摄影、场景会连带换视觉表现：插件自带的两条兼容规则在重抽时一并生效；
- 手改过的文字不在插件那边，所以「对照本机 ComfyUI」会显示不一致。

### 右栏：采样参数与变体

- 采样参数：模型 / steps / cfg / sampler / scheduler / seed / 宽高（默认取推荐尺寸）；
- 「存为变体」把当前提示词 + 参数 + 名称/说明/标签存下来，「导入 JSON」读回；
- 「批量生成」枚举全局动作链，同人物同场景连出 N 个不同位置/动作，每条都能存成变体。

### 顶部

- 「随机组合」按随机范围把对应字段标成 `随机抽取` 并换种子（局部微调 18 字段 / 同主题重拍 69 / 跨风格混搭全部）；
- 「对照本机 ComfyUI」把同样输入发给本机真节点比对（CORS 报错时用 `--enable-cors-header "*"` 启动 ComfyUI）。

## 改代码

```
src/rng.js      CPython random.Random 的逐位等价实现（种子同现的底座）
src/compose.js  nodes.py compose_prompt_text 的移植（组句：片段 + 密度模板）
src/resolve.js  nodes.py resolve_fields 的移植（字段解析 + 随机）
src/slots.js    槽位：字段组 → 片段的映射、单槽重抽（锁其余字段后重抽）
src/dismantle.js 提示词拆解：把一整条提示词按句子分回槽位（纯离线，不联网）
src/llm.js      模型接入：OpenAI 兼容的拼地址、拉模型、校验模型回的标签
src/vision.js   看图写词：拼视觉提示词、压图、存素材库（IndexedDB）
src/library.js  素材库：一素材一目录，写本机文件夹（File System Access）
src/ui.js       页面
src/index.html  页面骨架
library/        自有词库（唯一源）
vendor/         插件冻结快照（对照用，勿改）
variants/       变体
eval/           出图评分表
data/plugin_tables.json  从 library 导出的数据表
```

构建单文件：

```bash
python tools/build.py        # → dist/index.html
```

## 校验

```bash
python tools/verify_fork.py                # library 与 vendor 快照逐字相同（措辞 0 改动）
python tools/dump_tables.py --source library   # 从自有词库重新导表
node tools/check_rng.js                    # RNG 逐位对齐 CPython
node tools/check_compose.js                # 组句逐字比对（158 条）
node tools/check_resolve.js                # 字段解析逐字比对（158 条）
node tools/check_dismantle.js              # 拆解：三层判定、句子不丢、标点不串
node tools/check_llm.js                    # 模型接入：拼地址、解析模型清单、校验标签
node tools/check_vision.js                 # 看图写词：提示词、槽位校验、只认 10 个键
node tools/check_library.js                # 素材库：编号、文件名清洗、元数据、筛选、标签计数
python tools/verify_vs_plugin.py 158       # 网页输出 vs 本机 ComfyUI 真节点
python tools/verify_slots_vs_plugin.py     # 槽位重抽后的输出 vs 真节点
python tools/sync_skill_library.py --check # library 与 skill 词库是否一致
python tools/freeze_sync.py                # 插件有没有被改动（指纹基线）
```

## 出图与评分

见 `eval/README.md`。

## 授权

词库与组句逻辑来自 [ComfyUI-Z-Image-Prompt-Builder](https://github.com/VividMuse-AGI/ComfyUI-Z-Image-Prompt-Builder)（MIT，Copyright (c) 2026 VividMuse）。
分叉说明见 `library/README.md` 与 `docs/ADR-004-词库分叉与所有权.md`。
