# 词库（自有分叉）

这里是**我们自己的词库**，是整个项目的唯一来源。插件目录只读、只作对照。

## 来源

- 上游：VividMuse `ComfyUI-Z-Image-Prompt-Builder`，MIT 协议（LICENSE 见 `../vendor/plugin-2026-12-04/LICENSE`）。
- 分叉基点：本机 2026-12-04 的插件目录快照（`../vendor/plugin-2026-12-04/`）。
  该快照的 `nodes.py` 与上游任何发布 tag 都不匹配，是上游之外的中间快照；词库内容与上游 2026-08-14 首发提交逐字相同（仅换行符 CRLF 差异）。
- 冻结指纹：`../vendor/plugin-2026-12-04/MANIFEST.txt`（每行 `<sha256>  <相对路径>`）。

## 我们改了什么

**措辞零改动。** 7 个词库文件（`core_v1` / `scene_v1` / `pose_v1` / `camera_visual_v1` / `detail_props_v1` / `advanced_extensions_v1` / `theme_media_v1`）和 `compatibility_v1.json` 都是上游快照的逐字副本：values、labels、templates、options 的顺序都没动。

只改了两个 schema 文件，让 option 可以携带验证状态：

- `schema.json`：`fields.*.options.items` 的 `additionalProperties` 由 `false` 放开为 `true`，并新增可选属性 `verified`。
- `compatibility_schema.json`：新增 `$defs.verified` 与 `$defs.option`（该文件原本没有 option 定义，没有可放开的位置，故补上定义）。

## verified 是什么

挂在 option 上的**验证记录**：这条措辞到底出没出过图。

```json
{
  "id": "age_20s",
  "label": "20–29岁",
  "value": "25岁左右的成年女性",
  "verified": { "status": "verified", "at": "2026-12-04", "note": "Z-Image 出图正常" }
}
```

- `status`：`pending`（还没验证）/ `verified`（出图正常）/ `rejected`（出图有问题，这条措辞要淘汰）。
- `at`：`YYYY-MM-DD`，验证日期。
- `note`：自由文本，写验证时用的模型/参数、观察到什么。

**`verified` 是可选属性**：没写就等于没验证过。不要给全部 1607 条都塞一个默认对象——保持词库文件小。只有真的验证过的条目才写。

上游 2026-12-04 快照里全部措辞的 `validation.model_image_tests` 都是 `pending`（从没出图验证过），所以本目录现在也一条 `verified` 都没写。

## 怎么同步回 skill

```bash
python tools/sync_skill_library.py --check   # 只比对，报告差异
python tools/sync_skill_library.py --write   # 写入 C:\Users\hp\.dsh\skills\zh-photo-prompt\references\phrase_library\
```

写入时目标目录里 12 位十六进制后缀的重复文件（如 `core_v1-5bf3769d9eb7.json`）是冗余副本，会被跳过不动。

## 怎么与插件对照

- `vendor/plugin-2026-12-04/` 是插件目录的冻结快照，用 `MANIFEST.txt` 里的 sha256 对账。
- `python tools/verify_fork.py`：逐字比对本目录的 7 个词库 + `compatibility_v1.json` 与 vendor 快照（忽略 schema 文件与 `verified` 字段），期望差异 0 条。
- `python tools/dump_tables.py --source library` 与 `--source plugin`：两份产物应逐字相同（`--source plugin` 直接读插件目录的 `phrase_library`，用来确认我们没偷偷改词）。
