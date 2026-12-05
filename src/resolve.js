/**
 * 字段解析：与 ComfyUI 插件 nodes.resolve_fields 逐字一致。
 *
 * 逐字一致的前提有三个，缺一不可：
 *   1. 随机流的调用顺序和次数完全一致（每个 rng.choice 都吃随机流）。
 *   2. 表数据的顺序与插件一致（JSON dump 保留了插入顺序）。
 *   3. Python 的 `or` / `.get(k, default)` 语义要还原（空列表是假值）。
 */
(function (global) {
  const ZH = (global.ZH = global.ZH || {});

  // 插件 MAX_SEED = 0xFFFFFFFFFFFFFFFF，JSON number 存不下这个精度，这里直接写死。
  const MAX_SEED = (1n << 64n) - 1n;

  function globals() {
    return ZH.T.globals;
  }

  /** Python 真值：空列表/空字典/空串/0/None 都是假值。 */
  function truthy(value) {
    if (value === undefined || value === null || value === false || value === 0 || value === "") return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
  }

  /** Python 的 `a or b`。 */
  function orElse(value, fallback) {
    return truthy(value) ? value : fallback;
  }

  /** Python 的 `dict.get(key, default)`：只有 key 缺失才用 default。 */
  function getOr(map, key, fallback) {
    if (map && Object.prototype.hasOwnProperty.call(map, key)) return map[key];
    return fallback;
  }

  /** 字段列表按值比较（插件里是 tuple 比较）。 */
  function sameFields(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }

  /** 插件里 bundle 之间是 dict == dict（按值比较），JS 需要自己写。 */
  function sameValue(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) if (!sameValue(a[i], b[i])) return false;
      return true;
    }
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!sameValue(a[key], b[key])) return false;
    }
    return true;
  }

  /** 插件里的 int(seed) & MAX_SEED；大种子必须走 BigInt 才不会丢精度。 */
  function toSeedInt(seed) {
    if (typeof seed === "bigint") return seed;
    if (typeof seed === "string") {
      const text = seed.trim();
      if (!text) return 0n;
      try {
        return BigInt(text);
      } catch (error) {
        return 0n;
      }
    }
    const number = Math.trunc(Number(seed));
    if (!Number.isFinite(number)) return 0n;
    return BigInt(number);
  }

  function fieldValue(map, key, fallback) {
    if (map && Object.prototype.hasOwnProperty.call(map, key)) return map[key];
    return fallback;
  }

  ZH.resolve = function (preset, scope, seed, requested) {
    const g = globals();
    const T = ZH.T;
    const FIELD_ORDER = T.fieldOrder;
    const FIELD_OPTIONS = g.FIELD_OPTIONS;
    const FOLLOW_PRESET = g.FOLLOW_PRESET;
    const RANDOM_CHOICE = g.RANDOM_CHOICE;
    const EMPTY_CHOICE = g.EMPTY_CHOICE;
    const RANDOM_SCOPES = g.RANDOM_SCOPES;
    const MIXED_SCOPE = RANDOM_SCOPES[2];
    const POSE_FIELDS = g.POSE_OUTPUT_FIELDS;
    const SCENE_FIELDS = g.SCENE_GROUP_FIELDS;
    const LIGHT_FIELDS = g.LIGHTING_OUTPUT_FIELDS;
    const VISUAL_FIELDS = g.COLOR_OUTPUT_FIELDS.concat(g.FINISH_OUTPUT_FIELDS);
    const CAMERA_FIELDS = g.CAMERA_OUTPUT_FIELDS;
    const HAIR_FIELDS = g.HAIR_STRUCTURE_FIELDS;

    function knownRequest(fieldName, value) {
      return (FIELD_OPTIONS[fieldName] || []).includes(value);
    }

    function chooseFromPool(rng, presetName, randomScope, fieldName) {
      const pool = randomScope === MIXED_SCOPE
        ? FIELD_OPTIONS[fieldName]
        : getOr(getOr(g.PROFILE_POOLS, presetName, {}), fieldName, FIELD_OPTIONS[fieldName]);
      return rng.choice(pool);
    }

    function matchingBundles(bundles, groupFields, res, randomFields) {
      const locked = groupFields.filter(
        (field) => !randomFields.has(field) && orElse(res[field], EMPTY_CHOICE) !== EMPTY_CHOICE
      );
      return bundles.filter((bundle) => locked.every((field) => bundle[field] === res[field]));
    }

    function compatibleHeadwearOptions(hairstyle, candidates, handAction) {
      const list = candidates.slice();
      let compatible = list.filter(
        (headwear) => getOr(g.HEADWEAR_STYLE_COMPATIBILITY, headwear, []).includes(hairstyle)
      );
      compatible = orElse(compatible, list);
      const required = getOr(g.POSE_HAND_HEADWEAR_REQUIREMENTS, handAction, []);
      if (required.length) {
        const requiredCompatible = compatible.filter((headwear) => required.includes(headwear));
        if (requiredCompatible.length) return requiredCompatible;
        const fallback = required.filter(
          (headwear) => getOr(g.HEADWEAR_STYLE_COMPATIBILITY, headwear, []).includes(hairstyle)
        );
        if (fallback.length) return fallback;
      }
      return compatible;
    }

    function clothingRecipeCandidates(presetName, randomScope, res, randomFields) {
      let recipes;
      if (randomScope === MIXED_SCOPE) {
        recipes = g.CLOTHING_RECIPES.slice();
      } else {
        const ids = getOr(g.CLOTHING_PROFILE_RECIPE_IDS, presetName, []);
        recipes = ids.map((id) => g.CLOTHING_RECIPE_BY_ID[id]);
        recipes = orElse(recipes, g.CLOTHING_RECIPES.slice());
      }

      const lockedMode = randomFields.has("穿搭结构") ? null : fieldValue(res, "穿搭结构", null);
      if (lockedMode !== null && lockedMode !== EMPTY_CHOICE) {
        const modeId = getOr(g.CLOTHING_LABEL_TO_ID["穿搭结构"] || {}, lockedMode, undefined);
        let matching = recipes.filter(
          (recipe) => getOr(recipe.field_pool || {}, "clothing.mode", []).includes(modeId)
        );
        if (!matching.length) {
          matching = g.CLOTHING_RECIPES.filter(
            (recipe) => getOr(recipe.field_pool || {}, "clothing.mode", []).includes(modeId)
          );
        }
        if (matching.length) recipes = matching;
      }

      // 显式锁定的服装维度必须落在配方能给的池子里。
      const matched = [];
      for (const recipe of recipes) {
        const pool = recipe.field_pool || {};
        let compatible = true;
        for (const fieldName of Object.keys(g._CLOTHING_RECIPE_FIELD_MAP)) {
          if (randomFields.has(fieldName) || fieldName === "穿搭结构") continue;
          const selected = orElse(res[fieldName], EMPTY_CHOICE);
          if (selected === EMPTY_CHOICE) continue;
          const libraryFieldId = g._CLOTHING_RECIPE_FIELD_MAP[fieldName];
          if (!Object.prototype.hasOwnProperty.call(pool, libraryFieldId)) {
            compatible = false;
            break;
          }
          const selectedId = getOr(g.CLOTHING_LABEL_TO_ID[fieldName] || {}, selected, undefined);
          if (!getOr(pool, libraryFieldId, []).includes(selectedId)) {
            compatible = false;
            break;
          }
        }
        if (compatible) matched.push(recipe);
      }
      return orElse(matched, orElse(recipes, g.CLOTHING_RECIPES.slice()));
    }

    function randomClothingValue(rng, fieldName, recipe) {
      if (fieldName === "服装配件") return rng.choice(FIELD_OPTIONS[fieldName]);
      if (fieldName === "版型细节") return rng.choice(FIELD_OPTIONS[fieldName]);
      const libraryFieldId = getOr(g._CLOTHING_RECIPE_FIELD_MAP, fieldName, undefined);
      const recipeIds = getOr(recipe.field_pool || {}, libraryFieldId, []);
      const idToLabel = g.CLOTHING_ID_TO_LABEL[fieldName] || {};
      const labels = recipeIds
        .filter((id) => Object.prototype.hasOwnProperty.call(idToLabel, id))
        .map((id) => idToLabel[id]);
      if (labels.length) return rng.choice(labels);
      if (g.CLOTHING_OPTIONAL_FIELDS.includes(fieldName)) return EMPTY_CHOICE;
      return rng.choice(FIELD_OPTIONS[fieldName]);
    }

    function resolveClothingFields(rng, presetName, randomScope, req, res, randomFields) {
      const activeRandom = new Set(
        [...randomFields].filter((field) => g.CLOTHING_OUTPUT_FIELDS.includes(field))
      );
      const modeRequest = fieldValue(req, "穿搭结构", FOLLOW_PRESET);
      const presetValue = getOr(getOr(g.PRESETS, presetName, {}), "穿搭结构", undefined);
      const modeChanged = FIELD_OPTIONS["穿搭结构"].includes(modeRequest) && modeRequest !== presetValue;
      if (!activeRandom.size && !modeChanged) return new Set();

      const recipes = clothingRecipeCandidates(presetName, randomScope, res, randomFields);
      const recipe = rng.choice(recipes);
      if (activeRandom.has("穿搭结构")) {
        const modeIds = getOr(recipe.field_pool || {}, "clothing.mode", []);
        const idToLabel = g.CLOTHING_ID_TO_LABEL["穿搭结构"] || {};
        let modeChoices = modeIds
          .filter((id) => Object.prototype.hasOwnProperty.call(idToLabel, id))
          .map((id) => idToLabel[id]);
        modeChoices = orElse(modeChoices, FIELD_OPTIONS["穿搭结构"]);
        const lockedBranchFields = new Set(g.CLOTHING_BRANCH_FIELDS.filter(
          (field) => !randomFields.has(field) && orElse(res[field], EMPTY_CHOICE) !== EMPTY_CHOICE
        ));
        if (lockedBranchFields.size) {
          const compatibleModes = modeChoices.filter((modeName) => {
            const modeFields = new Set(g.CLOTHING_MODE_FIELDS[modeName] || []);
            for (const field of lockedBranchFields) if (!modeFields.has(field)) return false;
            return true;
          });
          if (compatibleModes.length) modeChoices = compatibleModes;
        }
        res["穿搭结构"] = rng.choice(modeChoices);
      }

      const mode = orElse(res["穿搭结构"], EMPTY_CHOICE);
      const visibleFields = new Set(g.CLOTHING_MODE_FIELDS[mode] || []);
      const requiredVisible = new Set([...visibleFields].filter((field) => !field.endsWith("图案")));

      for (const fieldName of g.CLOTHING_BRANCH_FIELDS) {
        if (!visibleFields.has(fieldName)) {
          res[fieldName] = EMPTY_CHOICE;
          continue;
        }
        const shouldRandomize = activeRandom.has(fieldName);
        const shouldFillNewBranch = modeChanged
          && requiredVisible.has(fieldName)
          && fieldValue(req, fieldName, FOLLOW_PRESET) === FOLLOW_PRESET
          && orElse(res[fieldName], EMPTY_CHOICE) === EMPTY_CHOICE;
        if (shouldRandomize || shouldFillNewBranch) {
          res[fieldName] = randomClothingValue(rng, fieldName, recipe);
        }
      }

      for (const fieldName of ["版型细节", "袜装", "鞋履", "服装配件"]) {
        if (activeRandom.has(fieldName)) {
          res[fieldName] = randomClothingValue(rng, fieldName, recipe);
        }
      }
      return activeRandom;
    }

    function themeDirectedPoseBundles(theme) {
      for (const [keywords, bundles] of g.THEME_POSE_KEYWORD_BUNDLES) {
        if (keywords.some((keyword) => theme.includes(keyword))) return bundles;
      }
      return [];
    }

    function themeDirectedSceneBundles(theme) {
      for (const [keywords, bundles] of g.THEME_SCENE_KEYWORD_BUNDLES) {
        if (keywords.some((keyword) => theme.includes(keyword))) return bundles;
      }
      return [];
    }

    function themeSceneBundles(theme) {
      return (g.THEME_SCENE_BUNDLES_BY_THEME[theme] || []).map((bundle) => Object.assign({}, bundle));
    }

    function poseCompatibleCameraBundles(basePose, bundles) {
      if (g.SEATED_POSES.includes(basePose)) {
        const seatedOrClose = bundles.filter(
          (bundle) => !["全身构图", "带环境全身", "动态全身"].includes(bundle["景别"])
        );
        return orElse(seatedOrClose, bundles);
      }
      const standing = bundles.filter((bundle) => bundle["景别"] !== "坐姿半身");
      return orElse(standing, bundles);
    }

    function sceneCompatibleLightingPlans(sceneBundle) {
      if (!sceneBundle) return [];
      const legacyOptions = getOr(
        g.SCENE_BUNDLE_LIGHT_OPTIONS,
        sceneBundle["id"],
        getOr(g.SCENE_CATEGORY_LIGHT_OPTIONS, sceneBundle["场景大类"], [])
      );
      const planIds = [];
      for (const option of legacyOptions) {
        for (const id of getOr(g._LEGACY_LIGHTING_PLAN_IDS, option, [])) {
          if (!planIds.includes(id)) planIds.push(id);
        }
      }
      return planIds.length ? planIds.map((id) => g.LIGHTING_PLAN_BY_ID[id]) : [];
    }

    function visualProfileCandidatesForMediumId(mediumId) {
      const profileIds = Object.prototype.hasOwnProperty.call(
        g.CAPTURE_MEDIUM_VISUAL_PROFILES_BY_ID,
        mediumId
      )
        ? g.CAPTURE_MEDIUM_VISUAL_PROFILES_BY_ID[mediumId]
        : g._NEUTRAL_GENERIC_PHOTOGRAPHY_PROFILE_IDS;
      return profileIds.map((id) => g.VISUAL_PROFILE_BY_ID[id]);
    }

    function themeCategoryLookup(theme) {
      for (const [category, themes] of Object.entries(g.THEME_OPTIONS_BY_CATEGORY)) {
        if (themes.includes(theme)) return category;
      }
      // 插件这里同样是 KeyError，保持同样的失败方式。
      throw new Error(`未知写真主题：${theme}`);
    }

    function locationSceneCategory(theme, background) {
      const hits = (tokens) => tokens.some((token) => background.includes(token));
      if (hits(["网球", "健身", "拳击", "羽毛球", "攀岩", "骑行"])) return "运动康体";
      if (hits(["街", "天桥", "停车场", "便利店"])) return "都市户外";
      if (hits(["花店", "书店", "唱片店", "市集"])) return "商业零售";
      if (hits(["画室", "壁画", "舞厅"])) return "文化艺术";
      if (hits(["火车站", "月台"])) return "交通空间";
      if (hits(["园林", "花海", "湖畔", "草原", "枫林", "雪林", "竹林",
        "悬崖", "沙漠", "乡间", "海岛", "露营", "葡萄园"])) return "自然户外";
      return g._THEME_CATEGORY_DEFAULT_SCENE_CATEGORY[themeCategoryLookup(theme)];
    }

    function neutralLocationThemeBundle(theme, background) {
      const category = locationSceneCategory(theme, background);
      const outdoor = category === "自然户外" || category === "都市户外";
      let time = outdoor ? "上午晚些时候" : "正午";
      let weather = outdoor ? "薄云天气" : EMPTY_CHOICE;
      if (theme.includes("雨")) {
        time = "阴天下午";
        weather = "细雨";
      } else if (theme.includes("雪") || theme.includes("冬日")) {
        time = "阴天下午";
        weather = "小雪";
      } else if (theme.includes("日落") || theme.includes("落日")) {
        time = "日落前金色时刻";
        weather = "晴朗日照";
      } else if (theme.includes("夜") || theme.includes("月夜")) {
        time = "夜间";
        weather = EMPTY_CHOICE;
      } else if (theme.includes("晨")) {
        time = "晴朗清晨";
        weather = outdoor ? "薄云天气" : EMPTY_CHOICE;
      } else if (theme.includes("阳光")) {
        time = "上午晚些时候";
        weather = "晴朗日照";
      }
      return {
        "场景大类": category,
        "场景地点": background,
        "时间切片": time,
        "天气状态": weather,
        "前景框景": EMPTY_CHOICE,
        "背景环境": background,
        "环境细节": EMPTY_CHOICE,
        "空间材质": EMPTY_CHOICE,
        "空间层次": outdoor ? "开阔户外纵深" : "前中后三层",
        "id": "",
        "label": theme,
        "tags": ["位置型主题", category],
      };
    }

    function neutralSceneBundleForExplicitLocks(theme, explicitLocks) {
      const backgrounds = getOr(g.THEME_SUBJECT_FIELD_POOLS[theme] || {}, "背景环境", ["高级灰摄影棚"]);
      const anchor = orElse(
        explicitLocks["场景地点"],
        orElse(explicitLocks["背景环境"], backgrounds[0])
      );
      const bundle = neutralLocationThemeBundle(theme, anchor);
      Object.assign(bundle, explicitLocks);
      bundle["id"] = `explicit_scene:${anchor}`;
      bundle["label"] = "显式场景锁定";
      return bundle;
    }

    // ---- 主流程 ----

    let randomScope = scope;
    const legacyScope = getOr(g.LEGACY_RANDOM_SCOPES, randomScope, undefined);
    if (legacyScope !== undefined) randomScope = legacyScope;
    if (!RANDOM_SCOPES.includes(randomScope)) randomScope = RANDOM_SCOPES[0];

    const req = Object.assign({}, requested || {});
    const rng = ZH.rng(toSeedInt(seed) & MAX_SEED);
    const res = Object.assign({}, getOr(g.PRESETS, preset, g.CUSTOM_DEFAULTS));
    const randomFields = new Set();

    for (const fieldName of FIELD_ORDER) {
      const value = fieldValue(req, fieldName, FOLLOW_PRESET);
      if (value === EMPTY_CHOICE) {
        res[fieldName] = EMPTY_CHOICE;
      } else if (value === RANDOM_CHOICE) {
        randomFields.add(fieldName);
      } else if (knownRequest(fieldName, value)) {
        res[fieldName] = value;
      }
    }

    // 先定大类，再定依赖大类的字段。
    const groupedRandomFields = new Set();
    if (randomFields.has("写真大类")) {
      res["写真大类"] = chooseFromPool(rng, preset, randomScope, "写真大类");
      groupedRandomFields.add("写真大类");
    }
    if (randomFields.has("写真主题")) {
      const themePool = getOr(
        g.THEME_OPTIONS_BY_CATEGORY,
        orElse(res["写真大类"], ""),
        Object.keys(g.THEME_TEXT)
      );
      res["写真主题"] = rng.choice(themePool);
      groupedRandomFields.add("写真主题");
    }
    if (randomFields.has("成像媒介")) {
      if (randomScope === MIXED_SCOPE) {
        const subjectPool = getOr(g.THEME_SUBJECT_FIELD_POOLS[orElse(res["写真主题"], "")] || {}, "成像媒介", undefined);
        const categoryPool = getOr(
          g.THEME_CATEGORY_FIELD_POOLS[orElse(res["写真大类"], "")] || {},
          "成像媒介",
          FIELD_OPTIONS["成像媒介"]
        );
        const mediumPool = orElse(subjectPool, categoryPool);
        res["成像媒介"] = rng.choice(mediumPool);
      } else {
        res["成像媒介"] = chooseFromPool(rng, preset, randomScope, "成像媒介");
      }
      groupedRandomFields.add("成像媒介");
    }
    const captureMediumId = getOr(g.CAPTURE_MEDIUM_LABEL_TO_ID, orElse(res["成像媒介"], ""), "");
    if (randomFields.has("族裔大类")) {
      res["族裔大类"] = chooseFromPool(rng, preset, randomScope, "族裔大类");
      groupedRandomFields.add("族裔大类");
    }
    if (randomFields.has("地域族裔分支")) {
      const branchPool = getOr(
        g.ETHNICITY_BRANCHES_BY_CATEGORY,
        orElse(res["族裔大类"], ""),
        Object.keys(g.ETHNICITY_BRANCH_TEXT)
      );
      res["地域族裔分支"] = rng.choice(branchPool);
      groupedRandomFields.add("地域族裔分支");
    }

    for (const field of resolveClothingFields(rng, preset, randomScope, req, res, randomFields)) {
      groupedRandomFields.add(field);
    }

    let selectedSceneBundle = null;
    if ([...randomFields].some((field) => LIGHT_FIELDS.includes(field))) {
      const lockedSceneMatches = matchingBundles(g.SCENE_BUNDLES, SCENE_FIELDS, res, new Set());
      if (lockedSceneMatches.length) selectedSceneBundle = lockedSceneMatches[0];
    }

    // 抽取顺序就是随机流顺序：姿态 → 场景 → 光线 → 色彩+成像 → 摄影 → 发型结构。
    for (const [groupFields, globalBundles, profileBundles] of g.GROUP_BUNDLES) {
      const active = [...randomFields].filter((field) => groupFields.includes(field));
      if (!active.length) continue;

      let sceneThemeBundles = [];
      let sceneCategoryOrProfileBundles = [];
      let bundles;
      const category = orElse(res["写真大类"], "");
      if (randomScope === MIXED_SCOPE) {
        if (sameFields(groupFields, POSE_FIELDS)) {
          bundles = orElse(
            themeDirectedPoseBundles(orElse(res["写真主题"], "")),
            getOr(g.THEME_CATEGORY_POSE_BUNDLES, category, globalBundles)
          );
        } else if (sameFields(groupFields, SCENE_FIELDS)) {
          const theme = orElse(res["写真主题"], "");
          sceneThemeBundles = orElse(themeSceneBundles(theme), themeDirectedSceneBundles(theme));
          sceneCategoryOrProfileBundles = getOr(g.THEME_CATEGORY_SCENE_BUNDLES, category, globalBundles);
          bundles = orElse(sceneThemeBundles, sceneCategoryOrProfileBundles);
        } else if (sameFields(groupFields, CAMERA_FIELDS)) {
          bundles = getOr(g.THEME_CATEGORY_CAMERA_BUNDLES, category, globalBundles);
          bundles = poseCompatibleCameraBundles(orElse(res["基础姿态"], ""), bundles);
        } else if (sameFields(groupFields, LIGHT_FIELDS)) {
          bundles = getOr(g.THEME_CATEGORY_LIGHTING_PLANS, category, globalBundles);
        } else if (sameFields(groupFields, VISUAL_FIELDS)) {
          bundles = getOr(g.THEME_CATEGORY_VISUAL_PROFILES, category, globalBundles);
        } else {
          bundles = globalBundles;
        }
      } else {
        bundles = getOr(profileBundles, preset, globalBundles);
        if (sameFields(groupFields, SCENE_FIELDS)) {
          const theme = orElse(res["写真主题"], "");
          sceneThemeBundles = orElse(themeSceneBundles(theme), themeDirectedSceneBundles(theme));
          const categoryBundles = getOr(g.THEME_CATEGORY_SCENE_BUNDLES, category, globalBundles);
          sceneCategoryOrProfileBundles = bundles.concat(categoryBundles);
          bundles = orElse(sceneThemeBundles, sceneCategoryOrProfileBundles);
        }
      }

      if (sameFields(groupFields, LIGHT_FIELDS)) {
        const sceneBundles = sceneCompatibleLightingPlans(selectedSceneBundle);
        if (sceneBundles.length) {
          const sceneIds = new Set(sceneBundles.map((bundle) => bundle["id"]));
          const compatible = bundles.filter((bundle) => sceneIds.has(bundle["id"]));
          bundles = orElse(compatible, sceneBundles);
        }
        const mediumBundles = getOr(g.CAPTURE_MEDIUM_LIGHTING_PLANS_BY_ID, captureMediumId, []);
        if (mediumBundles.length) {
          const mediumIds = new Set(mediumBundles.map((bundle) => bundle["id"]));
          const compatible = bundles.filter((bundle) => mediumIds.has(bundle["id"]));
          if (compatible.length) bundles = compatible;
        }
      } else if (sameFields(groupFields, VISUAL_FIELDS)) {
        const mediumBundles = visualProfileCandidatesForMediumId(captureMediumId);
        const mediumIds = new Set(mediumBundles.map((bundle) => bundle["id"]));
        const compatible = bundles.filter((bundle) => mediumIds.has(bundle["id"]));
        // 物理成像媒介优先于主题风格。
        bundles = orElse(compatible, mediumBundles.slice());
      }

      if (sameFields(groupFields, HAIR_FIELDS)) {
        const headwear = orElse(res["头部配饰"], EMPTY_CHOICE);
        const headwearIsLocked = !randomFields.has("头部配饰")
          && headwear !== EMPTY_CHOICE && headwear !== FOLLOW_PRESET;
        if (headwearIsLocked) {
          const allowedStyles = getOr(g.HEADWEAR_STYLE_COMPATIBILITY, headwear, []);
          const compatible = bundles.filter((bundle) => allowedStyles.includes(bundle["发型造型"]));
          if (compatible.length) bundles = compatible;
        }
      } else if (sameFields(groupFields, POSE_FIELDS)) {
        const headwear = orElse(res["头部配饰"], EMPTY_CHOICE);
        const headwearLocked = !randomFields.has("头部配饰")
          && headwear !== EMPTY_CHOICE && headwear !== FOLLOW_PRESET;
        if (headwearLocked) {
          const compatible = bundles.filter((bundle) => {
            const required = getOr(g.POSE_HAND_HEADWEAR_REQUIREMENTS, bundle["手部动作"], []);
            return !required.length || required.includes(headwear);
          });
          if (compatible.length) bundles = compatible;
        }
      }

      let explicitSceneLocks = {};
      let candidates;
      if (sameFields(groupFields, SCENE_FIELDS)) {
        explicitSceneLocks = {};
        for (const fieldName of SCENE_FIELDS) {
          if (Object.prototype.hasOwnProperty.call(req, fieldName)
            && (req[fieldName] === EMPTY_CHOICE || knownRequest(fieldName, req[fieldName]))) {
            explicitSceneLocks[fieldName] = req[fieldName];
          }
        }
        const matchesLocks = (bundle) => Object.keys(explicitSceneLocks)
          .every((fieldName) => bundle[fieldName] === explicitSceneLocks[fieldName]);
        candidates = sceneThemeBundles.filter(matchesLocks);
        if (!candidates.length) candidates = sceneCategoryOrProfileBundles.filter(matchesLocks);
        if (!candidates.length) candidates = globalBundles.filter(matchesLocks);
        if (!candidates.length) candidates = g.ALL_LOCATION_THEME_SCENE_BUNDLES.filter(matchesLocks);
        if (!candidates.length) {
          candidates = [neutralSceneBundleForExplicitLocks(
            orElse(res["写真主题"], ""),
            explicitSceneLocks
          )];
        }
      } else {
        candidates = matchingBundles(bundles, groupFields, res, randomFields);
        const explicitCaptureStyle = req["影像风格"];
        const hasMediumPool = sameFields(groupFields, VISUAL_FIELDS)
          && Object.prototype.hasOwnProperty.call(g.CAPTURE_MEDIUM_VISUAL_PROFILES_BY_ID, captureMediumId);
        const mediumCaptureStyles = hasMediumPool
          ? new Set(bundles.map((bundle) => bundle["影像风格"]))
          : new Set();
        const explicitCaptureStyleConflict = FIELD_OPTIONS["影像风格"].includes(explicitCaptureStyle)
          && !mediumCaptureStyles.has(explicitCaptureStyle);
        const preserveKnownMediumPool = mediumCaptureStyles.size > 0 && !explicitCaptureStyleConflict;
        if (!candidates.length && !preserveKnownMediumPool) {
          candidates = matchingBundles(globalBundles, groupFields, res, randomFields);
        }
        candidates = orElse(candidates, bundles.slice());
      }

      const selectedBundle = rng.choice(candidates);
      if (sameFields(groupFields, SCENE_FIELDS)) {
        for (const fieldName of SCENE_FIELDS) {
          if (!Object.prototype.hasOwnProperty.call(explicitSceneLocks, fieldName)) {
            res[fieldName] = selectedBundle[fieldName];
          }
        }
        selectedSceneBundle = Object.assign({}, selectedBundle);
        for (const fieldName of SCENE_FIELDS) {
          selectedSceneBundle[fieldName] = orElse(res[fieldName], EMPTY_CHOICE);
        }
      } else {
        for (const fieldName of active) {
          res[fieldName] = selectedBundle[fieldName];
        }
      }
      for (const fieldName of active) groupedRandomFields.add(fieldName);
    }

    for (const fieldName of FIELD_ORDER) {
      if (!randomFields.has(fieldName) || groupedRandomFields.has(fieldName)) continue;
      if (fieldName === "写真主题") {
        const themePool = getOr(
          g.THEME_OPTIONS_BY_CATEGORY,
          orElse(res["写真大类"], ""),
          Object.keys(g.THEME_TEXT)
        );
        res[fieldName] = rng.choice(themePool);
      } else if (fieldName === "头部配饰") {
        const basePool = randomScope === MIXED_SCOPE
          ? FIELD_OPTIONS[fieldName]
          : getOr(getOr(g.PROFILE_POOLS, preset, {}), fieldName, FIELD_OPTIONS[fieldName]);
        const compatiblePool = compatibleHeadwearOptions(
          orElse(res["发型造型"], ""),
          basePool,
          orElse(res["手部动作"], "")
        );
        res[fieldName] = rng.choice(compatiblePool);
      } else if (randomScope === MIXED_SCOPE
        && Object.prototype.hasOwnProperty.call(
          g.THEME_SUBJECT_FIELD_POOLS[orElse(res["写真主题"], "")] || {},
          fieldName
        )) {
        res[fieldName] = rng.choice(
          g.THEME_SUBJECT_FIELD_POOLS[orElse(res["写真主题"], "")][fieldName]
        );
      } else if (fieldName === "地域族裔分支") {
        const branchPool = getOr(
          g.ETHNICITY_BRANCHES_BY_CATEGORY,
          orElse(res["族裔大类"], ""),
          Object.keys(g.ETHNICITY_BRANCH_TEXT)
        );
        res[fieldName] = rng.choice(branchPool);
      } else if (randomScope === MIXED_SCOPE
        && Object.prototype.hasOwnProperty.call(
          g.THEME_CATEGORY_FIELD_POOLS[orElse(res["写真大类"], "")] || {},
          fieldName
        )) {
        res[fieldName] = rng.choice(
          g.THEME_CATEGORY_FIELD_POOLS[orElse(res["写真大类"], "")][fieldName]
        );
      } else {
        res[fieldName] = chooseFromPool(rng, preset, randomScope, fieldName);
      }
    }

    if (res["发色模式"] !== "进阶染发") {
      for (const fieldName of g.HAIR_ADVANCED_FIELDS) {
        const requestedValue = fieldValue(req, fieldName, FOLLOW_PRESET);
        const blankCanvasAtomicValue = req["发色模式"] === EMPTY_CHOICE
          && knownRequest(fieldName, requestedValue);
        if (!blankCanvasAtomicValue) res[fieldName] = EMPTY_CHOICE;
      }
    }

    const clothingMode = orElse(res["穿搭结构"], EMPTY_CHOICE);
    if (Object.prototype.hasOwnProperty.call(g.CLOTHING_MODE_FIELDS, clothingMode)) {
      const visibleClothingFields = new Set(g.CLOTHING_MODE_FIELDS[clothingMode]);
      for (const fieldName of g.CLOTHING_BRANCH_FIELDS) {
        if (!visibleClothingFields.has(fieldName)) res[fieldName] = EMPTY_CHOICE;
      }
    }

    const allowedThemes = getOr(g.THEME_OPTIONS_BY_CATEGORY, orElse(res["写真大类"], ""), undefined);
    const requestedTheme = fieldValue(req, "写真主题", FOLLOW_PRESET);
    const explicitThemeLock = knownRequest("写真主题", requestedTheme);
    if (truthy(allowedThemes)
      && !allowedThemes.includes(res["写真主题"])
      && requestedTheme !== EMPTY_CHOICE
      && !explicitThemeLock) {
      res["写真主题"] = requestedTheme === RANDOM_CHOICE
        ? rng.choice(allowedThemes)
        : allowedThemes[0];
    }

    const allowedBranches = getOr(g.ETHNICITY_BRANCHES_BY_CATEGORY, orElse(res["族裔大类"], ""), undefined);
    const requestedBranch = fieldValue(req, "地域族裔分支", FOLLOW_PRESET);
    const explicitBranchLock = knownRequest("地域族裔分支", requestedBranch);
    if (truthy(allowedBranches)
      && !allowedBranches.includes(res["地域族裔分支"])
      && requestedBranch !== EMPTY_CHOICE
      && !explicitBranchLock) {
      res["地域族裔分支"] = requestedBranch === RANDOM_CHOICE
        ? rng.choice(allowedBranches)
        : g.ETHNICITY_BRANCH_GENERIC;
    }

    // 横版画幅需要留出横向空间，只重挑被标成随机的摄影字段。
    const activeOrientedCamera = [...randomFields].filter((field) => CAMERA_FIELDS.includes(field));
    let orientationBundles = null;
    const aspect = res["画面比例"];
    if (g.LANDSCAPE_ASPECTS.includes(aspect)) orientationBundles = g.LANDSCAPE_CAMERA_BUNDLES;
    else if (g.PORTRAIT_ASPECTS.includes(aspect)) orientationBundles = g.PORTRAIT_CAMERA_BUNDLES;
    if (orientationBundles && activeOrientedCamera.length) {
      if (randomScope === MIXED_SCOPE) {
        const categoryCamera = getOr(g.THEME_CATEGORY_CAMERA_BUNDLES, orElse(res["写真大类"], ""), g.CAMERA_BUNDLES);
        const compatibleOrientation = orientationBundles.filter(
          (bundle) => categoryCamera.some((other) => sameValue(other, bundle))
        );
        if (compatibleOrientation.length) orientationBundles = compatibleOrientation;
      }
      orientationBundles = poseCompatibleCameraBundles(orElse(res["基础姿态"], ""), orientationBundles);
      const candidates = orElse(
        matchingBundles(orientationBundles, CAMERA_FIELDS, res, randomFields),
        orientationBundles
      );
      const selectedBundle = rng.choice(candidates);
      for (const fieldName of activeOrientedCamera) {
        res[fieldName] = selectedBundle[fieldName];
      }
    }

    return res;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
