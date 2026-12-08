# 网页提示词生成器（zh-prompt-web）

ComfyUI 插件 `ComfyUI-Z-Image-Prompt-Builder`（VividMuse 中文提示词生成器）的浏览器端复刻，
现在分叉成**我们自己的提示词系统**：词库自有、变体是一等公民、出图效果能回填进词库。

- 词库：`library/`（唯一源，见 `library/README.md`）
- 保真：默认输出与冻结的插件快照**逐字一致**（158 条样本回归），这条现在是**回归测试**，不再是产品目标
- 变体：一条提示词 + 一套采样参数 + 标签，可存、可导、可批量出图
- 证据：`eval/` 的评分表把「哪条措辞好」从品味变成数据

## 用

**双击 `run.bat`**：起本地服务并自动打开页面（`http://127.0.0.1:8801/dist/index.html`）。
已经在跑就直接重启——先停掉本项目在这个端口上的实例，再起新的。关掉窗口即停服务。
换端口：`set PORT=8802` 后重开。

也可以双击 `dist/index.html` 直接用，**但素材库要 `http://` 才行**（浏览器在 `file://` 下禁用选文件夹）。

### 左栏：核心字段

默认只显示核心字段（人物 / 服装 / 姿态 / 场景一眼能看到），其余收进「高级字段」折叠。
勾上顶部「显示全部字段」回到插件那样的 8 模块全量视图——逐字比对和精细调参时用。

每个字段三态：`跟随预设` / `随机抽取` / `不使用`；依赖字段会自己折叠（妆容模式、发色模式、穿搭结构分支、写真大类→主题等）。

### 中栏：提示词与结构化槽位

提示词按字段组切成格子（画面基础 / 人物身份 / 人物细节 / 体型 / 发型 / 服装 / 姿态 / 场景 / 视觉表现 / 摄影，外加自由提示词）：

- 每格可以**直接改文字**，`↺` 还原成字段生成的那版；
- 每格的 `🎲` **只重抽这一格**，其余字段锁死；抽到的值落地成显式值，左栏同步显示；
- 姿态会连带换摄影、场景会连带换视觉表现：插件自带的两条兼容规则在重抽时一并生效。

### 右栏：变体

- 「存为变体」把当前提示词 + 名称/说明/标签存下来，「导入 JSON」读回；
- 变体 JSON 里的采样参数（模型 / steps / cfg / sampler / scheduler / seed / 宽高）没有界面，固定写默认值，宽高跟推荐尺寸；出图脚本 `tools/run_variants.py` 读这套值。

### 顶部

- 「随机组合」按随机范围把对应字段标成 `随机抽取` 并换种子（局部微调 18 字段 / 同主题重拍 69 / 跨风格混搭全部）。

### 素材库（右栏）

- 「选文件夹」定一个本机目录当素材库，一条素材一个子目录（原图 + `prompt.md` + `metadata.json`）；
- 「上传」把本地图片收进来：选文件、拖进来、Ctrl+V 黏贴都行，原图入库不转码；
- 点一张素材看详情：加标签、看提示词；「读图写词」让模型看这张图，把写出的 10 格写回这条素材——旧提示词另存 `prompt.prev.md`，标题和模型跟着更新。画面基础里的「竖幅/横幅」按素材真实宽高校正（模型常把竖图说成横幅）。
- 详情里的「拆解到槽位」把这条提示词分回 10 个槽位；结果（连人工指派的「未归类」）写进素材目录的 `dismantle.json`，下次点开直接显示上次的结果、不再调模型；素材提示词后来改过会标一句「这份是旧的」，要新的点浮层里的「重新拆解」。

## 设置（页面标题右边的「⚙ 设置」）

- **模型**：每家提供商一张卡片，填 API Key 就能用；Base URL 可改。
- **反推图词**：看图写词的另一个后端。填 ComfyUI 地址 + 从 ComfyUI 导出的 **API 格式**工作流 + 图片输入节点 id + 文本输出节点 id；「测试连通」打 `{地址}/system_stats` 确认通。配好并勾上「启用」后，素材详情的「读图写词」下拉里就能选它（工作台的看图写词仍走 LLM）。
  卡片下方显示「内置 v7 · 当前 v7（指纹 5ab56180）」；存档被改过（哪怕只改温度）就显示「当前是自定义工作流」并给一个「用内置 v7」按钮，一步归位（地址和启用状态不动）。指纹也能和 ComfyUI `/history` 里提交的原文对照。
  **老存档**（还没有版本记录的那份）下次刷新会自动升到内置 v7，旧工作流先备份到 `localStorage["zh-prompt-web.reverse-backup"]`，不会被无声吞掉。

跑的时候前端按 ComfyUI 标准流程走：`POST /upload/image` 上传原图 → 把返回的文件名填进图片节点的 `image` 字段 → `POST /prompt` → 轮询 `/history/{id}`（最多 180 秒；Qwen3VL 8B 冷启动要 110 秒上下）→ 从文本节点取回文本。**工作流必须输出和 LLM 后端一样的那份 10 键 JSON**，否则报「不是 10 键 JSON」并原样保留旧提示词。

ComfyUI 默认不发 CORS 头，浏览器直连会被拒（脚本/命令行不受影响）。三种接法，推荐第一种：

1. **同源（推荐，最干净）**：把打包好的单页放进 ComfyUI 自己的静态目录，从它的端口打开——页面和 `/prompt`、`/upload/image`、`/history` 同一个源，浏览器根本不走 CORS，不需要任何参数或额外进程。

```bash
python tools/build.py && python tools/install_to_comfyui.py
# → 打开 http://127.0.0.1:8188/zh-prompt.html，地址一栏留空即同源（页面会自己认出来）
```

2. **中继**：不想往 ComfyUI 安装目录里写文件时用。`python tools/comfy_cors_proxy.py --port 8124`（8124 → 8188），设置里地址填 `http://127.0.0.1:8124`。
3. **给 ComfyUI 开 CORS**：启动加 `--enable-cors-header "*"`，地址填 `http://127.0.0.1:8188`。

`shortcut:` 同源那份装在 `site-packages/comfyui_frontend_package/static/`，ComfyUI 前端升级会覆盖，重跑一次安装脚本即可（幂等）。

内置一条可直接用的工作流（`data/reverse_preset.json`，源文件是 ComfyUI 里的 `A_提示词反推_Qwen3VL8B_精简`）：LoadImage `#79` → Qwen3VL_Advanced `#75` → DisplayText `#80`。首次打开时自动填好并启用。换工作流时用 `tools/workflow_to_api.js` 把 ComfyUI 的 UI 格式转成 API 格式（它向 `/object_info` 查节点的输入顺序）：

```bash
node tools/workflow_to_api.js "…\A_提示词反推_Qwen3VL8B_精简.json"
```

转出来的图还要把 `✏️ 自定义提示词` 换成「要求输出那 10 键 JSON」的说法，再包成 `{ name, imageNode, textNode, workflow }` 存进 `data/reverse_preset.json`，然后 `python tools/build.py`。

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
node tools/check_library.js                # 素材库：编号、文件名清洗、元数据、筛选、标签计数、写回（备份/标题/模型）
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
