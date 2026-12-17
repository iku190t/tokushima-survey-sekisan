(function (root, factory) {
  const catalog = typeof module === "object" && module.exports ? require("./data/unit-catalog.js") : root.SekisanUnitCatalog;
  const api = factory(catalog);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DocumentImportEngine = api;
})(typeof self !== "undefined" ? self : this, function (unitCatalog) {
  "use strict";

  const FULLWIDTH = "０１２３４５６７８９．，：－＋（）／　";
  const HALFWIDTH = "0123456789.,:-+()/ ";
  const COST_LABELS = [
    { key: "designDirectExpenses", label: "設計・調査計画・解析の積上直接経費", patterns: ["積上直接経費", "直接経費"] },
    { key: "geologyDirectNonLabor", label: "地質一般：直接調査費（人件費以外）", patterns: ["直接調査費(人件費以外)", "直接調査費人件費以外"] },
    { key: "geologyIndirect", label: "地質一般：間接調査費", patterns: ["間接調査費"] },
    { key: "geologyExcluded", label: "地質一般：諸経費対象外費用", patterns: ["諸経費対象外費用", "対象外費用"] }
  ];

  function normalizeCharacters(value) {
    return String(value ?? "").replace(/[①-⑳]/g, (char) => String(char.codePointAt(0) - 0x2460 + 1))
      .replace(/[Ａ-Ｚａ-ｚ＾]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
      .replace(/[０-９．，：－＋（）／　]/g, (char) => HALFWIDTH[FULLWIDTH.indexOf(char)] || char)
      .replace(/[㎢]/g, "km2").replace(/km²/gi, "km2").replace(/平方キロメートル/g, "km2")
      .replace(/[㎡]/g, "m2").replace(/m²/gi, "m2").replace(/平方メートル/g, "m2")
      .replace(/㎥|m³|立方メートル/gi, "m3").replace(/㎞/g, "km").replace(/キロメートル/g, "km").replace(/人・日/g, "人日")
      .replace(/\r\n?/g, "\n");
  }

  function compact(value) {
    return normalizeCharacters(value).toLowerCase().replace(/[\s\u3000・･,，。:：;；「」『』【】\[\]{}()（）]/g, "");
  }

  function taskKey(text) {
    return compact(String(text || "").normalize("NFKC")
      .replace(/[‐‑‒–—−]/g, "-").replace(/打ち合わせ|打合わせ|打ち合せ/g, "打合せ")
      .replace(/[ØøФфϕ⌀](?=\s*\d)/g, "φ").replace(/機械ボーリング/g, "ボーリング")
      .replace(/れき混じり/g, "礫混じり"));
  }

  function matchConsultingTasks(text, rules) {
    const key = taskKey(text);
    const empty = { rule: null, matches: [] };
    if (!key || /^(?:[0-9.,]+|業務|作業|数量|単位|標準歩掛|人日|人工)$/.test(key)) return empty;
    const number = /^\d+(?:-\d+){1,3}$/.test(key)
      ? new RegExp("(^|[^0-9-])" + escapeRegExp(key) + "(?=$|[^0-9])") : null;
    const exact = [];
    const partial = [];
    for (const rule of rules) {
      const label = taskKey(rule.label);
      if (!label) continue;
      if (key === label) exact.push(rule);
      else if (number ? (key === rule.familyCode || number.test(label))
        : (key.length >= 2 && label.includes(key)) || (label.length >= 4 && key.includes(label))) partial.push(rule);
    }
    // Identically named geological analysis and general survey items must
    // remain distinct even if their standard units are also identical.
    const matches = exact.length ? exact : partial;
    return { rule: matches.length === 1 ? matches[0] : null, matches };
  }

  function visibleLine(value) {
    let normalized = normalizeCharacters(value);
    if (/(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]\s){3,}/u.test(normalized)) {
      normalized = normalized.replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, "");
    }
    return normalized.replace(/[\t ]+/g, " ").trim();
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function unitAliases(unit) {
    if (unitCatalog) return unitCatalog.aliasesFor(unit);
    const normalized = compact(unit);
    if (normalized === "km2") return ["km2", "平方km", "平方キロ"];
    if (normalized === "km") return ["km", "キロ"];
    if (normalized === "m2") return ["m2", "平方m", "平方メートル"];
    if (normalized === "m") return ["m", "メートル"];
    return [visibleLine(unit)];
  }

  function canonicalUnit(unit) {
    const value = compact(normalizeCharacters(unit)).replace(/㎡/g, "m2").replace(/m²/gi, "m2");
    if (unitCatalog) return unitCatalog.definition(value)?.id || value;
    if (value === "平方メートル" || value === "平方m") return "m2";
    if (value === "平方キロメートル" || value === "平方km" || value === "平方キロ") return "km2";
    return value;
  }

  function surveyUnitOptions(item) {
    const targetUnit = item?.unit || "式";
    const target = canonicalUnit(targetUnit);
    const standardQuantity = Number(item?.standardQuantity);
    const options = [];
    if (Number.isFinite(standardQuantity) && standardQuantity > 0 && standardQuantity !== 1) {
      options.push({ id: "standard", label: `${standardQuantity.toLocaleString("ja-JP", { maximumFractionDigits: 6 })}${targetUnit}`, factor: standardQuantity });
    }
    options.push({ id: "base", label: targetUnit, factor: 1 });
    if (unitCatalog) {
      unitCatalog.compatibleUnits(target).forEach((entry) => {
        if (entry.id === target || options.some((option) => option.id === entry.id)) return;
        options.push({ id: entry.id, label: entry.label, factor: unitCatalog.conversionFactor(entry.id, target) });
      });
      unitCatalog.definitions.forEach((entry) => {
        if (entry.id === target || options.some((option) => option.id === entry.id)) return;
        options.push({ id: entry.id, label: `${entry.label}（固定換算なし）`, factor: null, compatible: false, group: entry.scope === "source-document" ? "資料の件数単位" : "別の積算単位" });
      });
    } else {
      if (target === "m2") options.push({ id: "ha", label: "ha", factor: 10000 }, { id: "km2", label: "km²", factor: 1000000 });
      if (target === "km2") options.push({ id: "ha", label: "ha", factor: 0.01 }, { id: "m2", label: "m²", factor: 0.000001 });
      if (target === "m") options.push({ id: "km", label: "km", factor: 1000 });
      if (target === "km") options.push({ id: "m", label: "m", factor: 0.001 });
    }
    return options;
  }

  // Keep separators until the whole cell has been parsed. Joining the digits of
  // adjacent table cells makes "6.9 10,000m²" look like a single measurement.
  const numberPattern = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?";
  const unitPattern = [...new Set((unitCatalog?.definitions || []).flatMap((entry) =>
    unitAliases(entry.id).map((alias) => escapeRegExp(normalizeCharacters(alias).toLowerCase()))))]
    .sort((a, b) => b.length - a.length).join("|");
  const cellPattern = new RegExp("^(?:(" + numberPattern + ")\\s*(?:[×x]\\s*|\\s+))?(" + numberPattern
    + ")?\\s*(" + unitPattern + ")(?:当り|当たり)?(?:\\s+(?:[×x]\\s*)?(" + numberPattern + "))?$", "i");
  const numberOnly = new RegExp("^" + numberPattern + "$");
  const rowSuffix = new RegExp("(?:^|\\s)((?:" + numberPattern + "\\s*(?:[×x]\\s*|\\s+))?(?:" + numberPattern
    + ")?\\s*(?:" + unitPattern + ")(?:当り|当たり)?(?:\\s+(?:[×x]\\s*)?" + numberPattern + ")?)$", "i");

  function quantityCell(text) {
    return normalizeCharacters(text).trim().replace(/^(?:単位|数量)\s*:?\s*/, "")
      .replace(/\s*,\s*/g, ",").replace(/\s*\.\s*/g, ".")
      .replace(/(k?m)\s*\^\s*([23])(?=\D|$)/gi, "$1$2").trim();
  }

  function detectSurveyUnitId(text, item) {
    return splitSurveyQuantityUnit(text, item).unitId;
  }

  function splitSurveyQuantityUnit(text, item) {
    const source = quantityCell(text);
    const empty = { unitId: "", quantityText: "", isStandardUnit: false };
    if (numberOnly.test(source)) return { ...empty, quantityText: source.replace(/,/g, "") };
    const match = source.match(cellPattern);
    if (!match) return empty;
    const [, leading, prefix, alias, trailing] = match.map((part) => part?.replace(/,/g, "") || "");
    const id = canonicalUnit(alias);
    const target = canonicalUnit(item?.unit || "");
    const isStandardUnit = id === target && Number(item?.standardQuantity) !== 1
      && Boolean(prefix) && Number(prefix) === Number(item?.standardQuantity);
    // Some original tables explicitly label the unit as "1回", "1業務" etc.
    // Keep a lone "1回" as a quantity. In "1回 3" the final cell holds the 3.
    const singleUnitColumn = id === target && Number(item?.standardQuantity) === 1
      && Number(prefix) === 1 && Boolean(trailing);
    if (leading && trailing || (leading || trailing) && prefix && !isStandardUnit && !singleUnitColumn) return empty;
    const unitId = isStandardUnit ? "standard" : id === target ? "base" : id;
    return { unitId, quantityText: leading || trailing || (isStandardUnit ? "" : prefix), isStandardUnit };
  }

  function convertSurveyQuantity(value, sourceUnitId, item) {
    const text = quantityCell(value);
    const rawQuantity = numberOnly.test(text) ? Number(text.replace(/,/g, "")) : NaN;
    const sourceUnit = surveyUnitOptions(item).find((option) => option.id === sourceUnitId);
    const factor = sourceUnit?.factor;
    const scaled = rawQuantity * factor;
    const compatible = Number.isFinite(factor) && Number.isFinite(scaled) && scaled <= Number.MAX_SAFE_INTEGER;
    // Remove only binary floating point noise. Rounding a real seventh decimal
    // can turn an unsupported input into a valid quantity with a different cost.
    const rounded = Number(scaled.toFixed(6));
    const quantity = !compatible ? null
      : Math.abs(scaled - rounded) <= 4 * Number.EPSILON * Math.abs(scaled) ? rounded : scaled;
    return { rawQuantity, sourceUnitId, sourceUnitLabel: sourceUnit?.label || "", factor, quantity, unit: item?.unit || "", compatible };
  }

  function surveyQuantityForRow(line, item) {
    const source = quantityCell(line);
    if (compact(source) === compact(item.name)) return null;
    const suffix = source.match(rowSuffix);
    let parsed = suffix && splitSurveyQuantityUnit(suffix[1], item);
    if (!parsed) {
      // One combined PDF string may contain the whole task name and quantity.
      const match = source.match(new RegExp("(?<![0-9.,/＋+−-])(" + numberPattern + "(?:" + unitPattern + "))$", "i"));
      if (!match || /[−/+\-▲△]\s*$/.test(source.slice(0, match.index))) return null;
      parsed = splitSurveyQuantityUnit(match[1], item);
    } else {
      const before = source.slice(0, suffix.index);
      if (/[−/+\-▲△]\s*$/.test(before)) return null;
      // An original and a revised quantity can appear side by side. Preserve
      // a standard amount inside an exact task name, but don't choose a column.
      if (rowSuffix.test(before) && compact(before) !== compact(item.name)) return null;
    }
    if (!parsed?.quantityText || !parsed.unitId) return null;
    const result = convertSurveyQuantity(parsed.quantityText, parsed.unitId, item);
    return result.compatible && result.quantity > 0 ? result : null;
  }

  function numericMatches(line, aliases) {
    const source = normalizeCharacters(line);
    const unitNames = aliases.map(escapeRegExp).join("|");
    const regex = new RegExp("(^|[^/\\d.,+−-])(" + numberPattern + ")\\s*(?:" + unitNames + ")(?![a-zA-Z0-9])", "gi");
    const values = [];
    let match;
    while ((match = regex.exec(source))) {
      const value = Number(match[2].replace(/,/g, ""));
      if (Number.isFinite(value)) values.push({ value, index: match.index + match[1].length });
    }
    return values;
  }

  function surveyMatchScore(line, item) {
    const lineKey = compact(line);
    const codeKey = compact(item.code);
    const nameKey = compact(item.name);
    let score = 0;
    if (codeKey && new RegExp("(^|[^0-9-])" + escapeRegExp(codeKey) + "(?![0-9-])").test(normalizeCharacters(line))) score += 120;
    if (nameKey && lineKey.includes(nameKey)) score += 100;
    const base = compact(String(item.name).split(/[（(]/)[0]);
    if (base.length >= 4 && lineKey.includes(base)) score += 45;
    const category = compact(item.category);
    if (category.length >= 2 && lineKey.includes(category)) score += 36;
    const qualifiers = String(item.name).split(/[\s　・･、,（）()]/).map(compact).filter((token) => token.length >= 2 && token !== base);
    qualifiers.forEach((token) => { if (lineKey.includes(token)) score += Math.min(14, token.length * 2); });
    return score;
  }

  function detectSurveyCandidates(page, surveyMaster) {
    const lines = normalizeCharacters(page.text).split("\n").map(visibleLine).filter(Boolean);
    const items = Array.isArray(surveyMaster?.workItems) ? surveyMaster.workItems : [];
    const found = [];
    lines.forEach((line, lineIndex) => {
      const ranked = items.map((item) => ({ item, score: surveyMatchScore(line, item) }))
        .filter((entry) => entry.score >= 35)
        .sort((a, b) => b.score - a.score);
      if (!ranked.length) return;
      const best = ranked[0];
      const scaled = surveyQuantityForRow(line, best.item);
      if (!scaled) return;
      const quantity = scaled.quantity;
      const ambiguous = Boolean(ranked[1] && ranked[1].score >= best.score - 5);
      const confidence = best.score >= 100 && !ambiguous ? "high" : best.score >= 60 && !ambiguous ? "medium" : "low";
      found.push({
        id: `survey-${page.pageNumber}-${lineIndex}-${best.item.code}`,
        lineIndex,
        kind: "survey",
        selected: confidence !== "low",
        code: best.item.code,
        quantity,
        sourceQuantity: scaled.rawQuantity,
        sourceUnitId: scaled.sourceUnitId,
        sourceUnitLabel: scaled.sourceUnitLabel,
        unit: best.item.unit,
        label: best.item.name,
        page: page.pageNumber,
        method: page.method,
        confidence,
        sourceText: line,
        alternatives: ranked.slice(0, 5).map((entry) => entry.item.code)
      });
    });
    return found;
  }

  function roleEntries(master) {
    return Object.entries(master?.roleGroups || {}).flatMap(([group, roles]) => (roles || []).map((role) => ({ ...role, group })));
  }

  function taskEntries(master) {
    return Object.entries(master?.taskNames || {}).flatMap(([serviceType, tasks]) => (tasks || []).filter((task) => task !== "任意作業").map((task) => ({ serviceType, task })));
  }

  function inferService(line, role, matchedTask) {
    if (role?.group === "geology") return "geologyGeneral";
    if (matchedTask) return matchedTask.serviceType;
    const key = compact(line);
    if (/(地質解析|地盤定数|総合解析)/.test(key)) return "geologyAnalysis";
    if (/(ボーリング|標準貫入|サンプリング|原位置試験|地質調査)/.test(key)) return "geologyGeneral";
    if (/(調査計画|資料収集|現地調査|計画立案)/.test(key)) return "planning";
    return "design";
  }

  function detectConsultingCandidates(page, consultingMaster) {
    const lines = normalizeCharacters(page.text).split("\n").map(visibleLine).filter(Boolean);
    const roles = roleEntries(consultingMaster);
    const tasks = taskEntries(consultingMaster);
    const found = [];
    lines.forEach((line, lineIndex) => {
      const lineKey = compact(line);
      if (/[−+\-▲△]\s*\d+(?:\.\d+)?\s*人/.test(line)) return;
      roles.forEach((role) => {
        const roleKey = compact(role.name);
        if (!roleKey || !lineKey.includes(roleKey)) return;
        const forward = new RegExp(`${escapeRegExp(roleKey)}[^0-9]{0,12}([0-9]+(?:\\.[0-9]+)?)(?:人日|人工|人)`);
        const reverse = new RegExp(`([0-9]+(?:\\.[0-9]+)?)(?:人日|人工|人)[^0-9]{0,12}${escapeRegExp(roleKey)}`);
        const match = lineKey.match(forward) || lineKey.match(reverse);
        if (!match) return;
        const days = Number(match[1]);
        if (!Number.isFinite(days) || days <= 0) return;
        const matchedTask = tasks.map((entry) => ({ ...entry, score: lineKey.includes(compact(entry.task)) ? compact(entry.task).length : 0 }))
          .filter((entry) => entry.score).sort((a, b) => b.score - a.score)[0];
        const serviceType = inferService(line, role, matchedTask);
        const taskName = matchedTask?.task || visibleLine(line.replace(role.name, "").replace(/[0-9.,]+\s*(?:人日|人工|人)/, "").slice(0, 60)) || "資料取込作業";
        found.push({
          id: `consulting-${page.pageNumber}-${lineIndex}-${role.id}`,
          kind: "consulting",
          lineIndex,
          selected: true,
          serviceType,
          taskName,
          role: role.id,
          days,
          page: page.pageNumber,
          method: page.method,
          confidence: matchedTask ? "high" : "medium",
          sourceText: line
        });
      });
    });
    return found;
  }

  function detectCostCandidates(page) {
    const lines = normalizeCharacters(page.text).split("\n").map(visibleLine).filter(Boolean);
    const found = [];
    lines.forEach((line, lineIndex) => {
      const lineKey = compact(line);
      COST_LABELS.forEach((definition) => {
        if (!definition.patterns.some((pattern) => lineKey.includes(compact(pattern)))) return;
        const moneySource = normalizeCharacters(line);
        const matches = [...moneySource.matchAll(/[\d.,]+\s*円/g)];
        if (matches.length !== 1 || /[−+\-▲△(]\s*[￥¥]?\s*$/.test(moneySource.slice(0, matches[0].index))) return;
        const money = matches[0][0].replace(/\s*円$/, "");
        const grouped = /^\d{1,3}(?:,\d{3})+$/.test(money)
          || page.method === "ocr" && /^\d{1,3}(?:\.\d{3})+$/.test(money);
        if (!grouped && !/^\d+$/.test(money)) return;
        const amount = Number(money.replace(/[,.]/g, ""));
        if (!Number.isSafeInteger(amount) || amount <= 0) return;
        found.push({
          id: `cost-${page.pageNumber}-${lineIndex}-${definition.key}`,
          kind: "consultingCost",
          lineIndex,
          selected: false,
          costKey: definition.key,
          label: definition.label,
          amount,
          page: page.pageNumber,
          method: page.method,
          confidence: "low",
          sourceText: line
        });
      });
    });
    return found;
  }

  const METADATA_DEFINITIONS = [
    { key: "projectName", label: "業務名", aliases: ["業務名", "業務件名", "件名", "委託名"], max: 180 },
    { key: "orderingParty", label: "発注者", aliases: ["発注者", "委託者", "発注機関", "契約担当官"], max: 120 },
    { key: "department", label: "担当部署", aliases: ["担当部署", "担当課", "所管課", "発注担当課", "担当事務所"], max: 120 },
    { key: "contactName", label: "担当者", aliases: ["担当者", "監督員", "調査職員", "主任調査員"], max: 80 },
    { key: "workLocation", label: "業務場所", aliases: ["業務場所", "履行場所", "施行場所", "調査場所", "業務箇所"], max: 180 },
    { key: "contractPeriod", label: "履行期間", aliases: ["履行期間", "業務期間", "委託期間", "工期", "履行期限"], max: 180 },
    { key: "documentNumber", label: "文書・業務番号", aliases: ["業務番号", "公告番号", "契約番号", "整理番号", "文書番号", "調達案件番号"], max: 80 },
    { key: "documentDate", label: "公告・資料日", aliases: ["公告日", "通知日", "資料日", "作成日", "契約日"], max: 80 }
  ];

  function metadataLineEntries(pages) {
    return pages.flatMap((page) => normalizeCharacters(page.text).split("\n")
      .map(visibleLine).filter(Boolean)
      .map((text, lineIndex) => ({ text, lineIndex, page: page.pageNumber, method: page.method })));
  }

  function fieldFromLines(entries, definition) {
    for (const entry of entries) {
      for (const alias of definition.aliases) {
        const escaped = escapeRegExp(alias);
        const match = entry.text.match(new RegExp(`(?:^|[|｜])\\s*${escaped}\\s*(?:[:：]|[ \\t]{1,})\\s*(.+)$`));
        if (!match) continue;
        const value = visibleLine(match[1]).replace(/^[：:・|｜\-]+\s*/, "").trim().slice(0, definition.max);
        if (!value) continue;
        return {
          key: definition.key,
          label: definition.label,
          value,
          selected: true,
          page: entry.page,
          method: entry.method,
          confidence: entry.method === "ocr" ? "medium" : "high",
          sourceText: entry.text
        };
      }
    }
    return null;
  }

  function fallbackProjectNameField(entries) {
    const excluded = /(?:業務数量総括表|数量総括表|費目|工種|種別|細別|規格|単位|数量|摘要|直接測量費|間接測量費|諸経費|業務価格)/;
    const candidates = entries.map((entry) => {
      const value = visibleLine(entry.text).replace(/^[|｜:：・\-\s]+|[|｜:：・\-\s]+$/g, "");
      const key = compact(value);
      if (!/(?:業務|委託)$/.test(value) || value.length < 8 || value.length > 180 || excluded.test(value)) return null;
      const hasYear = /(?:令和|平成|昭和|20[0-9]{2})/.test(value);
      const domainWords = ["測量", "調査", "設計", "地質", "用地", "道路", "河川", "砂防", "港湾", "工事"].filter((word) => value.includes(word)).length;
      if (!hasYear && domainWords < 2) return null;
      const looksLikeLeadingTitle = entry.page === 1
        && entry.lineIndex <= 10
        && hasYear
        && value.length >= 12
        && /(?:地区|工事|路線|河川|橋梁|港湾|空港|委託)/.test(value);
      return { entry, value, looksLikeLeadingTitle, score: (looksLikeLeadingTitle ? 1000 : 0) + (hasYear ? 100 : 0) + domainWords * 20 + Math.min(key.length, 80) };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
    if (!candidates.length) return null;
    const best = candidates[0];
    return {
      key: "projectName",
      label: "業務名（見出しから推定）",
      value: best.value,
      selected: true,
      page: best.entry.page,
      method: best.entry.method,
      confidence: best.entry.method === "ocr" ? "low" : "medium",
      sourceText: best.entry.text
    };
  }

  function autoProjectNameField(entries) {
    const firstPageEntries = entries.filter((entry) => entry.page === 1);
    const genericBusinessName = /^(?:共通|設計|道路設計|橋梁設計|測量|用地測量|基準点測量|水準測量|現地測量|路線測量|河川測量|深浅測量|写真測量|調査|計画|調査[・･]?計画|地質|地質調査|解析等調査)業務$/;
    const excluded = /(?:業務数量総括表|数量総括表|費目|工種|種別|細別|規格|単位|数量|摘要|直接測量費|間接測量費|直接人件費|その他原価|一般管理費|諸経費|業務価格)/;
    const candidates = [];

    firstPageEntries.forEach((entry) => {
      const explicit = fieldFromLines([entry], METADATA_DEFINITIONS[0]);
      const rawValue = explicit?.value || visibleLine(entry.text).replace(/^[|｜:：・\-\s]+|[|｜:：・\-\s]+$/g, "")
        .replace(/^(?:業務名|業務件名|件名|委託名)\s*(?:[|｜:]|\s)\s*/, "");
      const value = visibleLine(rawValue).slice(0, 180);
      if (!explicit && (/(?:[0-9,.]+|一式)\s*業務$/.test(value) || /(?:作業計画|現地踏査|打合せ|業務着手時|成果物納入時)\s*業務$/.test(value))) return;
      if (!value.endsWith("業務") || value.length < 5 || excluded.test(value) || genericBusinessName.test(compact(value))) return;
      candidates.push({
        entry,
        value,
        explicit: Boolean(explicit),
        score: (explicit ? 100000 : 0) + Math.max(0, 1000 - entry.lineIndex * 20) + Math.min(compact(value).length, 180)
      });
    });

    candidates.sort((a, b) => b.score - a.score || b.value.length - a.value.length);
    const best = candidates[0];
    if (!best) return null;
    return {
      key: "projectName",
      label: best.explicit ? "業務名" : "業務名（見出しから推定）",
      value: best.value,
      autoApply: true,
      page: best.entry.page,
      method: best.entry.method,
      confidence: best.explicit && best.entry.method !== "ocr" ? "high" : best.entry.method === "ocr" ? "low" : "medium",
      sourceText: best.entry.text
    };
  }

  function detectMetadata(pages, jurisdictions) {
    const entries = metadataLineEntries(pages);
    const fields = METADATA_DEFINITIONS.map((definition) => fieldFromLines(entries, definition)).filter(Boolean);
    if (!fields.some((field) => field.key === "projectName")) {
      const fallbackProjectName = fallbackProjectNameField(entries);
      if (fallbackProjectName) fields.unshift(fallbackProjectName);
    }
    const autoProjectName = autoProjectNameField(entries);
    const fieldValue = (key) => fields.find((field) => field.key === key)?.value || "";
    const joined = entries.map((entry) => entry.text).join("\n");
    const yearMatch = joined.match(/令和\s*([0-9]+)\s*年度/);
    const fiscalYear = yearMatch ? 2018 + Number(yearMatch[1]) : null;
    const yearEntry = yearMatch ? entries.find((entry) => /令和\s*[0-9]+\s*年度/.test(entry.text)) : null;
    const all = compact(joined);
    const jurisdiction = (jurisdictions || []).find((entry) => all.includes(compact(entry.name)));
    if (jurisdiction) {
      const entry = entries.find((candidate) => compact(candidate.text).includes(compact(jurisdiction.name)));
      fields.push({
        key: "jurisdiction",
        label: "見積提出先",
        value: jurisdiction.name,
        code: jurisdiction.code,
        selected: false,
        page: entry?.page || 1,
        method: entry?.method || "text",
        confidence: entry?.method === "ocr" ? "low" : "medium",
        sourceText: entry?.text || jurisdiction.name,
        affectsCalculation: false
      });
    }
    if (Number.isFinite(fiscalYear)) {
      fields.push({
        key: "fiscalYear",
        label: "積算年度マスター",
        value: fiscalYear,
        displayValue: `令和${fiscalYear - 2018}年度`,
        selected: false,
        page: yearEntry?.page || 1,
        method: yearEntry?.method || "text",
        confidence: yearEntry?.method === "ocr" ? "low" : "medium",
        sourceText: yearEntry?.text || yearMatch[0],
        affectsCalculation: true
      });
    }
    return {
      projectName: fieldValue("projectName"),
      autoProjectName: autoProjectName?.value || "",
      orderingParty: fieldValue("orderingParty"),
      department: fieldValue("department"),
      contactName: fieldValue("contactName"),
      workLocation: fieldValue("workLocation"),
      contractPeriod: fieldValue("contractPeriod"),
      documentNumber: fieldValue("documentNumber"),
      documentDate: fieldValue("documentDate"),
      fiscalYear: Number.isFinite(fiscalYear) ? fiscalYear : null,
      jurisdictionCode: jurisdiction?.code || "",
      jurisdictionName: jurisdiction?.name || "",
      fields
    };
  }

  function deduplicate(candidates) {
    const seen = new Set();
    return candidates.filter((candidate) => {
      const key = candidate.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function analyze(pages, surveyMaster, consultingMaster, jurisdictions) {
    const safePages = (pages || []).map((page, index) => ({ pageNumber: Number(page.pageNumber) || index + 1, text: String(page.text || ""), method: page.method === "ocr" ? "ocr" : "text" }));
    const candidates = deduplicate(safePages.flatMap((page) => [
      ...detectSurveyCandidates(page, surveyMaster),
      ...detectConsultingCandidates(page, consultingMaster),
      ...detectCostCandidates(page)
    ]));
    const warnings = [];
    if (!candidates.length) warnings.push("積算へ対応付けられる数量・人工を検出できませんでした。原文を確認し、必要項目を手入力してください。");
    if (safePages.some((page) => page.method === "ocr")) warnings.push("OCRを使用したページがあります。数字・小数点・単位を原文画像と必ず照合してください。");
    if (candidates.some((candidate) => candidate.confidence === "low")) warnings.push("対応先が曖昧な候補は初期選択を外しています。採用する場合は項目と数量を修正してください。");
    return { metadata: detectMetadata(safePages, jurisdictions), pages: safePages, candidates, warnings };
  }

  return { normalizeCharacters, compact, matchConsultingTasks, numericMatches, surveyUnitOptions, detectSurveyUnitId, splitSurveyQuantityUnit, convertSurveyQuantity, detectMetadata, autoProjectNameField, analyze };
});
