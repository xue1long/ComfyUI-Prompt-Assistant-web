"""从真实插件生成 ground-truth 样本，供 JS 移植版逐字比对。

用法：python tools/oracle.py   →  tools/fixtures.json
"""
import importlib.util
import json
import sys
from pathlib import Path

PLUGIN = Path(r"F:\ComfyUI-aki-v2\ComfyUI\custom_nodes\ComfyUI-Z-Image-Prompt-Builder")
OUT = Path(r"F:\ComfyUI-aki-v2\zh-prompt-web\tools\fixtures.json")

spec = importlib.util.spec_from_file_location("vivid_nodes", PLUGIN / "nodes.py")
nodes = importlib.util.module_from_spec(spec)
sys.modules["vivid_nodes"] = nodes
spec.loader.exec_module(nodes)

POSE = list(nodes.POSE_OUTPUT_FIELDS)
SCENE = list(nodes.SCENE_OUTPUT_FIELDS)
CAMERA = list(nodes.CAMERA_OUTPUT_FIELDS)
VISUAL = list(nodes.VISUAL_OUTPUT_FIELDS)

cases = []


def add(name, preset, scope, seed, density, requested=None, free="", join="自由提示词在前"):
    requested = dict(requested or {})
    resolved = nodes.resolve_fields(preset, scope, seed, dict(requested))
    structured = nodes.compose_prompt_text(resolved, density)
    prompt = nodes.join_prompt_text(free, structured, join)
    aspect = resolved.get("画面比例")
    if aspect not in nodes.ASPECT_RESOLUTIONS:
        aspect = nodes._preset_values(preset)["画面比例"]
    width, height = nodes.ASPECT_RESOLUTIONS[aspect]
    cases.append({
        "name": name,
        "preset": preset,
        "scope": scope,
        "seed": seed,
        "density": density,
        "requested": requested,
        "free": free,
        "join": join,
        "resolved": resolved,
        "structured": structured,
        "prompt": prompt,
        "width": width,
        "height": height,
    })


def pick(field, index=0):
    return nodes.FIELD_OPTIONS[field][index]


for preset in nodes.PRESET_OPTIONS:
    for density in nodes.PROMPT_DENSITIES:
        add(f"preset|{preset}|{density}", preset, nodes.RANDOM_SCOPES[0], 0, density)

# 显式锁定姿态字段
for preset in nodes.PRESET_OPTIONS:
    add(f"pose-locked|{preset}", preset, nodes.RANDOM_SCOPES[0], 7, "标准", {
        "画面瞬间": "端起咖啡杯",
        "基础姿态": "卡座放松坐姿",
        "身体方向": "右侧三分之二身",
        "手部动作": "双手托住咖啡杯",
        "腿部动作": "坐姿双膝并拢",
        "视线": "看向手中物品",
        "表情": "清甜微笑",
        "头部方向": "头部正对镜头",
        "身体重心": "重心落向右侧坐骨",
        "肩颈状态": "双肩放松平稳",
    })

# 随机抽取：各字段组 + 各随机范围 + 多个种子
seed_list = [0, 1, 42, 12345, 999983, 2 ** 33, 2 ** 64 - 1]
for scope in nodes.RANDOM_SCOPES:
    for seed in seed_list:
        add(f"rand-pose|{scope}|{seed}", nodes.PRESET_OPTIONS[1], scope, seed, "标准",
            {field: nodes.RANDOM_CHOICE for field in POSE})
        add(f"rand-scene|{scope}|{seed}", nodes.PRESET_OPTIONS[1], scope, seed, "标准",
            {field: nodes.RANDOM_CHOICE for field in SCENE})
        add(f"rand-camera|{scope}|{seed}", nodes.PRESET_OPTIONS[1], scope, seed, "标准",
            {field: nodes.RANDOM_CHOICE for field in CAMERA})
        add(f"rand-visual|{scope}|{seed}", nodes.PRESET_OPTIONS[1], scope, seed, "标准",
            {field: nodes.RANDOM_CHOICE for field in VISUAL})
        add(f"rand-theme|{scope}|{seed}", nodes.PRESET_OPTIONS[0], scope, seed, "标准",
            {"写真大类": nodes.RANDOM_CHOICE, "写真主题": nodes.RANDOM_CHOICE,
             "成像媒介": nodes.RANDOM_CHOICE})
        add(f"rand-all|{scope}|{seed}", nodes.PRESET_OPTIONS[2], scope, seed, "标准",
            {field: nodes.RANDOM_CHOICE for field in nodes.FIELD_ORDER})

# 不使用（空白画布路径）
add("blank-canvas", nodes.PRESET_OPTIONS[1], nodes.RANDOM_SCOPES[0], 3, "标准", {
    "年龄阶段": nodes.EMPTY_CHOICE,
    "肤质": nodes.EMPTY_CHOICE,
    "场景地点": nodes.EMPTY_CHOICE,
    "背景环境": nodes.EMPTY_CHOICE,
    "环境细节": nodes.EMPTY_CHOICE,
    "主光来源": nodes.EMPTY_CHOICE,
    "光线方向": nodes.EMPTY_CHOICE,
    "照明落点": nodes.EMPTY_CHOICE,
    "主配色": nodes.EMPTY_CHOICE,
    "景别": nodes.EMPTY_CHOICE,
    "画面布局": nodes.EMPTY_CHOICE,
})
add("blank-canvas-2", nodes.PRESET_OPTIONS[0], nodes.RANDOM_SCOPES[0], 3, "精简", {
    field: nodes.EMPTY_CHOICE for field in nodes.FIELD_ORDER
})
add("blank-canvas-3", nodes.PRESET_OPTIONS[3], nodes.RANDOM_SCOPES[0], 11, "详细", {
    "发型": nodes.EMPTY_CHOICE,
    "穿搭结构": nodes.EMPTY_CHOICE,
    "姿态": nodes.EMPTY_CHOICE,
})

# 自由提示词与拼接位置
for join in nodes.PROMPT_JOIN_POSITIONS:
    add(f"free|{join}", nodes.PRESET_OPTIONS[1], nodes.RANDOM_SCOPES[0], 5, "标准",
        {}, free="一位成年女性站在落地窗前", join=join)
add("free-empty-structured", nodes.PRESET_OPTIONS[1], nodes.RANDOM_SCOPES[0], 5, "标准",
    {"画面比例": nodes.EMPTY_CHOICE, "成像媒介": nodes.EMPTY_CHOICE, "写真主题": nodes.EMPTY_CHOICE},
    free="只有自由提示词")

# 服装结构切换
for mode in ("连衣裙", "连体服", "上装＋下装", "西装套装", "叠穿造型"):
    add(f"clothing|{mode}", nodes.PRESET_OPTIONS[1], nodes.RANDOM_SCOPES[0], 9, "标准",
        {"穿搭结构": mode})
add("makeup-custom", nodes.PRESET_OPTIONS[1], nodes.RANDOM_SCOPES[0], 9, "标准",
    {"妆容模式": "分项自定义"})

OUT.write_text(json.dumps(cases, ensure_ascii=False, indent=1), encoding="utf-8")
print("cases:", len(cases), "→", OUT, OUT.stat().st_size, "bytes")
