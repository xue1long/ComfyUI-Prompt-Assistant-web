"""生成 CPython random.Random 的抽样结果，供 JS 版 RNG 做逐位比对（大整数用字符串存）。"""
import json
import random
from pathlib import Path

OUT = Path(r"F:\ComfyUI-aki-v2\zh-prompt-web\tools\rng_fixtures.json")
SEEDS = ["0", "1", "7", "42", "12345", "999983", str(2 ** 33), str(2 ** 64 - 1)]
CHOICE_POOL = [f"opt{i}" for i in range(37)]

cases = []
for seed in SEEDS:
    rng = random.Random(int(seed))
    cases.append({
        "seed": seed,
        "bits32": [str(rng.getrandbits(32)) for _ in range(60)],
        "bits": {str(k): [str(rng.getrandbits(k)) for _ in range(12)] for k in (1, 5, 17, 32, 33, 64, 100)},
        "choices": [rng.choice(CHOICE_POOL) for _ in range(30)],
        "below": {str(n): str(rng._randbelow(n)) for n in (1, 2, 3, 7, 37, 64, 150, 1024)},
    })

OUT.write_text(json.dumps(cases, ensure_ascii=False, indent=1), encoding="utf-8")
print("wrote", OUT, len(cases), "seeds")
