# 出图评分回路

把「提示词 → 出图 → 打分」闭成一个环。**这是本系统唯一能证明某条措辞好不好的证据来源**——词库里 1607 条措辞在上游从未被出图验证过（全部 `model_image_tests: pending`），这里就是开始积累证据的地方。

## 三个东西

| 位置 | 是什么 |
| --- | --- |
| `../variants/*.json` | 变体：一条提示词 + 一套采样参数 + 标签（契约见下） |
| `F:\ComfyUI-aki-v2\ComfyUI\output\zh_prompt_loop\*.png` | 出图结果，每张 PNG 自带 ComfyUI 的 prompt/workflow 元数据 |
| `scores.csv` | 评分表：一行一次出图 |

## 跑

```bash
python tools/make_variants.js 生成的变体在 variants/
python tools/run_variants.py              # 只跑还没出过的（幂等）
python tools/run_variants.py --force      # 全部重出
python tools/run_variants.py --only cafe-03
```

要求本机 ComfyUI 在 `127.0.0.1:8188` 上跑着。用的链路与参数见 `run_variants.py` 顶部的常量（两段：底模 → Turbo，8 步、cfg 1.0、euler_ancestral/beta）。

## 填分

`scores.csv` 的列：

| 列 | 含义 |
| --- | --- |
| `prompt_id` | ComfyUI 的作业 id |
| `variant_name` | 对应 `variants/<name>.json` |
| `prompt_seed` / `params_seed` | 提示词随机种子 / 采样种子 |
| `prompt_sha` | 提示词 sha256 前 16 位（同一句提示词的指纹） |
| `image_file` | 相对 `ComfyUI/output/` 的图片路径 |
| `score` | **人工填 1–5**（留空 = 没评） |
| `note` | 一句话：哪句措辞加分/拖后腿、出图有什么毛病 |

评分的量纲（写死，避免各人各套）：

- **5** 可以直接进写真集；**4** 能用，小修；**3** 中庸，人物/场景对了但没记忆点；**2** 明显跑偏（构图、光线、手、脸）；**1** 废片。

## 往后接的链

1. `note` 里指出具体哪一句措辞拖后腿；
2. 在词库里给那条 option 打 `verified`（`library/README.md` 有格式）；
3. `python tools/dump_tables.py` 会把 `verified` 表一并导出，网页端就能显示「这条措辞验证过 / 被否决过」。

`rejected` 的措辞就是待淘汰清单——这是我们相比上游唯一能积累的资产。
