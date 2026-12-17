(function () {
  "use strict";

  const app = window.EzSekisanApp;
  const master = window.CONSULTING_MASTER;
  const engine = window.ConsultingEngine;
  const pricesByYear = window.OFFICIAL_ROLE_PRICES;
  const standardWalks = window.CONSULTING_STANDARD_WALKS || { presets: [], audits: [] };
  const conditionRules = window.CONSULTING_CONDITION_RULES || { rules: [] };
  const rulePack = window.CONSULTING_RULE_PACK || { rules: [], families: [], audits: [] };
  const officialSourceCatalog = window.OFFICIAL_SOURCE_CATALOG || { sources: [] };
  const complianceCatalog = window.ESTIMATION_COMPLIANCE_CATALOG || { systems: [], regionalAuthorities: [], additionalCostCategories: [], costBuckets: [] };
  const unitCatalog = window.SekisanUnitCatalog || { definitions: [] };
  const referenceCaseEngine = window.ReferenceCaseEngine;
  if (!app || !master || !engine || !pricesByYear) return;

  // PDF取込と同じ候補を使う。表番号だけの表記や抽出時に重複した見出しを公式の工法名に直す。
  for (const family of rulePack.families) {
    if (family.serviceType === "planning" && family.familyCode === "2-6") family.title = "洪水痕跡調査";
    if (family.serviceType === "planning" && family.familyCode === "3-1") family.title = "河川空間利用実態調査";
    if (family.serviceType === "planning" && family.familyCode === "5-4") family.title = "水文資料整理業務積算基準（案）";
  }
  rulePack.rules.push(...(conditionRules.additionalPresets?.(rulePack.rules) || []));
  rulePack.rules = rulePack.rules.map((preset) => {
    const rule = engine.findConditionRule(preset, conditionRules, preset.fiscalYear);
    if (rule?.presetOverrides) preset = { ...preset, ...rule.presetOverrides };
    const label = (rule?.displayName || preset.label).replace(/\(\)/g, "")
      .replace(/(関係機関(?:打合せ協議|協議資料作成)) 成果物納入時$/, "$1")
      .replace(/(\S{2,})\s+\1$/, "$1").trim();
    return label === preset.label ? preset : { ...preset, originalLabel: preset.label, label };
  });
  // 第3編 第1章 第2節は原表パック外の規定。確認済みの年度別歩掛を通常入力・PDFの共通候補にする。
  for (const note of master.verifiedPresets || []) {
    if (!/^design-note-r[678]$/.test(note.id) || rulePack.rules.some((item) => item.id === note.id)) continue;
    rulePack.rules.push({
      ...note, label: "予備・概略設計　生産性向上設計留意書の作成", costSystem: "design", familyCode: "1-4",
      source: { url: note.sourceUrl, page: note.sourcePage, confidence: "high" }, verificationStatus: "verified",
      quantitySpec: [{ baseQuantity: 1, unit: "業務", decimals: 0 }]
    });
  }

  const $ = (id) => document.getElementById(id);
  const h = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const money = (value) => `¥${Math.floor(Number(value) || 0).toLocaleString("ja-JP")}`;
  const decimalLabel = (decimals) => `小数第${decimals}位まで`;
  const service = (id) => master.serviceTypes.find((entry) => entry.id === id) || master.serviceTypes[0];
  const roleDefinition = (serviceType, roleId) => (master.roleGroups[service(serviceType).roleGroup] || []).find((entry) => entry.id === roleId)
    || Object.values(master.roleGroups).flat().find((entry) => entry.id === roleId);
  let activeConsultingScope = "design";
  let visiblePresets = [];
  let pendingPresetLineId = "";
  let editingPresetLineId = "";
  let editingCostId = "";
  const recentlyImportedConsultingLineIds = new Set();
  const activeConsultingKeywords = { design: "all", planning: "all", geology: "all" };
  const consultingKeywordDefinitions = window.CONSULTING_WORK_CATALOG?.keywordDefinitions || {
    design: [
      { id: "all", label: "すべて", prefixes: [] },
      { id: "common", label: "共通", prefixes: ["1-"] },
      { id: "road", label: "道路", prefixes: ["2-", "3-", "4-", "5-", "6-"] },
      { id: "structure", label: "構造物", prefixes: ["7-"] },
      { id: "bridge", label: "橋梁", prefixes: ["8-"] },
      { id: "underground", label: "地下・共同溝", prefixes: ["9-", "11-", "12-"] },
      { id: "temporary", label: "仮設", prefixes: ["13-"] },
      { id: "tunnel", label: "トンネル", prefixes: ["10-"] },
      { id: "river", label: "河川", prefixes: ["14-"] },
      { id: "sabo", label: "砂防", prefixes: ["15-"] },
      { id: "other", label: "その他", prefixes: [], fallback: true }
    ],
    planning: [
      { id: "all", label: "すべて", prefixes: [] },
      { id: "common", label: "共通", prefixes: ["1-"] },
      { id: "river", label: "河川・水辺", prefixes: ["2-", "3-"] },
      { id: "road", label: "道路防災", prefixes: ["4-1"] },
      { id: "bridge", label: "橋梁点検", prefixes: ["4-2"] },
      { id: "tunnel", label: "トンネル点検", prefixes: ["4-3"] },
      { id: "hydrology", label: "水文・観測", prefixes: ["5-"] },
      { id: "other", label: "その他", prefixes: [], fallback: true }
    ],
    geology: [
      { id: "all", label: "すべて", prefixes: [] },
      { id: "common", label: "共通", prefixes: ["1-"] },
      { id: "boring", label: "ボーリング", prefixes: ["2-1"] },
      { id: "sampling", label: "サンプリング", prefixes: ["2-2"] },
      { id: "field-test", label: "原位置試験", prefixes: ["2-3"] },
      { id: "transport", label: "運搬", prefixes: ["2-4"] },
      { id: "temporary", label: "仮設", prefixes: ["2-5"] },
      { id: "indirect", label: "間接調査", prefixes: ["2-6", "3-5"] },
      { id: "exploration", label: "物理探査", prefixes: ["3-4"] },
      { id: "soft-ground", label: "軟弱地盤", prefixes: ["4-2"] },
      { id: "analysis", label: "解析", prefixes: ["2-7", "5-"] },
      { id: "other", label: "その他", prefixes: [], fallback: true }
    ]
  };

  function workflowState() {
    return app.getWorkflowState().consulting;
  }

  function scopeConditionMemory() {
    return app.getConditionMemory(activeConsultingScope).values;
  }

  function syncScopeWorkflow() {
    const workflow = workflowState();
    Object.assign(activeConsultingKeywords, workflow.keywords || {});
  }

  function keywordDefinitions() {
    return consultingKeywordDefinitions[activeConsultingScope] || consultingKeywordDefinitions.design;
  }

  function presetMatchesKeyword(preset, keywordId = activeConsultingKeywords[activeConsultingScope]) {
    if (!keywordId || keywordId === "all") return true;
    const definitions = keywordDefinitions();
    const definition = definitions.find((entry) => entry.id === keywordId);
    if (!definition) return false;
    const code = String(preset.familyCode || "");
    if (definition.fallback) return !definitions.some((entry) => entry.id !== "all" && !entry.fallback && entry.prefixes.some((prefix) => code.startsWith(prefix)));
    return definition.prefixes.some((prefix) => code.startsWith(prefix));
  }

  function renderConsultingKeywords(presets) {
    const available = keywordDefinitions().filter((keyword) => keyword.id === "all" || presets.some((preset) => presetMatchesKeyword(preset, keyword.id)));
    if (!available.some((keyword) => keyword.id === activeConsultingKeywords[activeConsultingScope])) activeConsultingKeywords[activeConsultingScope] = "all";
    $("consultingKeywordList").innerHTML = available.map((keyword) => {
      const count = keyword.id === "all" ? presets.length : presets.filter((preset) => presetMatchesKeyword(preset, keyword.id)).length;
      return `<button class="work-keyword-button" type="button" data-consulting-keyword="${h(keyword.id)}" aria-pressed="${keyword.id === activeConsultingKeywords[activeConsultingScope]}">${h(keyword.label)}<small>${count}</small></button>`;
    }).join("");
  }

  function presetGroup(preset) {
    if (preset?.id?.startsWith("design-note-")) return { id: "1-4", label: "共通｜生産性向上設計留意書" };
    if (preset?.familyCode) return { id: preset.familyCode, label: `${preset.familyCode}｜${familyForPreset(preset)?.title || "基準書項目"}` };
    const match = String(preset?.label || "").match(/^\s*(\d+)(?:-(\d+))?/);
    if (!match) return { id: "common", label: "共通・その他" };
    const id = match[2] ? `${match[1]}-${match[2]}` : match[1];
    const title = String(preset.label || "").replace(/^\s*\d+(?:-\d+){0,3}\s*/, "").replace(/［表\d+］/g, "").trim();
    const shortTitle = title.length > 24 ? `${title.slice(0, 24)}…` : title;
    return { id, label: `${id}｜${shortTitle || "共通項目"}` };
  }

  function presetRoleSummary(preset) {
    return Object.entries(preset?.roles || {}).map(([roleId, days]) => {
      const role = roleDefinition(preset.serviceType, roleId);
      return `${role?.name || roleId} ${days}人工`;
    }).join("／");
  }

  function serviceInScope(entry) {
    if (activeConsultingScope === "geology") return ["geologyAnalysis", "geologyGeneral"].includes(entry.id);
    if (activeConsultingScope === "planning") return entry.id === "planning";
    return entry.id === "design";
  }

  function scopedServices() {
    return master.serviceTypes.filter(serviceInScope);
  }

  function renderScopeLabels() {
    const geology = activeConsultingScope === "geology";
    const planning = activeConsultingScope === "planning";
    const label = geology ? "地質業務" : planning ? "調査・計画業務" : "設計業務";
    $("consultingAddHeading").textContent = `${label.replace(/業務$/, "")}作業項目を追加`;
    $("consultingDetailHeading").textContent = `${label}の積算内訳`;
    $("consultingSummaryHeading").textContent = `${label}の積算結果`;
    $("consultingEmptyText").textContent = `上の「${label.replace(/業務$/, "")}作業項目を追加」で工種を選んでください。`;
  }

  function state() {
    const estimate = app.getEstimate();
    if (!estimate.consulting) {
      estimate.consulting = { schemaVersion: 3, fiscalYear: 2026, lines: [], additionalCosts: [], costs: {}, options: {} };
    }
    estimate.consulting.lines = Array.isArray(estimate.consulting.lines) ? estimate.consulting.lines : [];
    estimate.consulting.additionalCosts = Array.isArray(estimate.consulting.additionalCosts) ? estimate.consulting.additionalCosts : [];
    estimate.consulting.costs = Object.assign({ designDirectExpenses: 0, surveyPlanningDirectExpenses: 0, geologyDirectNonLabor: 0, geologyIndirect: 0, geologyExcluded: 0 }, estimate.consulting.costs || {});
    estimate.consulting.options = Object.assign({ includeSurvey: false, electronicMode: "none", softGroundElectronic: true, adjustBusinessPrice: true, taxRate: 0.1 }, estimate.consulting.options || {});
    if (!master.supportedYears.includes(Number(estimate.consulting.fiscalYear))) estimate.consulting.fiscalYear = master.supportedYears[0];
    return estimate.consulting;
  }

  function rolePrices() {
    const year = state().fiscalYear;
    const prices = { ...pricesByYear[year]?.roles };
    const active = app.getActiveSurveyMaster?.();
    if (Number(active?.fiscalYear) === Number(year)) {
      for (const role of master.roleGroups.survey) {
        const value = active.roles?.[role.id]?.price;
        if (value != null) prices[role.id] = value;
      }
    }
    return prices;
  }

  function currentResult() {
    const current = state();
    const prices = rolePrices();
    const calculationState = { ...current, lines: [] };
    const excludedLines = [];
    const presets = new Map();
    for (const line of current.lines) {
      if (line.inputPending) continue;
      const id = line.standardWalk?.id;
      if (id && !presets.has(id)) {
        const preset = (rulePack.rules || []).find((item) => item.id === id && Number(item.fiscalYear) === Number(current.fiscalYear));
        presets.set(id, { preset, rule: engine.findConditionRule(preset, conditionRules, current.fiscalYear), family: familyForPreset(preset) });
      }
      const { preset, rule, family } = presets.get(id) || {};
      const resolved = engine.resolveEstimateLine(line, current.fiscalYear, master, prices, preset, rule, family);
      if (resolved.line) calculationState.lines.push(resolved.line);
      else excludedLines.push({ line, reason: resolved.reason });
    }
    const surveyYear = Number(app.getActiveSurveyMaster?.()?.fiscalYear || 0);
    const includeSurvey = current.options.includeSurvey && surveyYear === Number(current.fiscalYear);
    calculationState.options = { ...current.options, includeSurvey };
    const result = engine.calculateEstimate(calculationState, master, prices, includeSurvey ? app.getSurveyResult()?.totals?.businessPrice || 0 : 0);
    return { ...result, calculationLines: calculationState.lines, excludedLines };
  }

  function renderYearAndProject() {
    const current = state();
    $("consultingJurisdictionSelect").innerHTML = `<option value="">提出先を選択しない</option>` + (window.SEKISAN_JURISDICTIONS || []).filter((region) => region.code === "mlit").map((region) => `<option value="${h(region.code)}">${h(region.name)}</option>`).join("");
    $("consultingJurisdictionSelect").value = app.getSubmissionJurisdictionCode?.() || "";
    $("consultingFiscalYear").innerHTML = master.supportedYears.map((year) => `<option value="${year}">令和${year - 2018}年度｜国土交通省・全国標準</option>`).join("");
    $("consultingFiscalYear").value = current.fiscalYear;
    $("consultingProjectName").value = app.getEstimate().projectName || "";
    $("consultingEstimateDate").value = app.getEstimate().date || "";
    $("consultingProjectMemo").value = app.getEstimate().memo || "";
  }

  function additionalCostLabel(collection, id) {
    return collection.find((entry) => entry.id === id)?.name || id;
  }

  function renderAdditionalCosts(result = currentResult()) {
    const category = $("consultingAdditionalCategory").value;
    const bucket = $("consultingAdditionalBucket");
    const savedBucket = bucket.dataset.scope === activeConsultingScope ? bucket.value : "";
    $("consultingAdditionalCategory").innerHTML = complianceCatalog.additionalCostCategories.map((entry) => `<option value="${h(entry.id)}">${h(entry.name)}</option>`).join("");
    $("consultingAdditionalBucket").innerHTML = complianceCatalog.costBuckets.map((entry) => `<option value="${h(entry.id)}">${h(entry.name)}</option>`).join("");
    if (category) $("consultingAdditionalCategory").value = category;
    bucket.value = savedBucket || (activeConsultingScope === "geology" ? "geologyDirectNonLabor" : "designDirectExpenses");
    bucket.dataset.scope = activeConsultingScope;
    const unitSelect = $("consultingAdditionalUnit");
    const selectedUnit = unitSelect.value;
    unitSelect.innerHTML = '<option value="">選択してください</option>' + unitCatalog.definitions.map((entry) => `<option value="${h(entry.id)}">${h(entry.label)}｜${h(entry.quantityLabel)}</option>`).join("");
    if (unitCatalog.definitions.some((entry) => entry.id === selectedUnit)) unitSelect.value = selectedUnit;
    $("consultingAdditionalCostBody").innerHTML = [...result.excludedCosts, ...result.additionalCosts].map((entry) => `
      <tr data-additional-cost="${h(entry.id)}"${entry.reason ? ' class="pending-input-row"' : ""}>
        <td><strong>${h(additionalCostLabel(complianceCatalog.additionalCostCategories, entry.category))}</strong><small>${h(entry.name)}</small>
          ${entry.reason ? `<span class="pending-input-label">計算対象外　${h(entry.reason)}</span>` : ""}
          <button type="button" class="button compact-button edit-additional-cost">修正</button></td>
        <td>${h(additionalCostLabel(complianceCatalog.costBuckets, entry.costBucket))}</td>
        <td>${h(entry.quantity)} ${h(entry.unit)}</td><td>${entry.reason ? h(entry.unitPrice) : money(entry.unitPrice)}</td>
        <td><strong>${entry.reason ? "—" : money(entry.amount)}</strong></td>
        <td>${h(entry.source)}${entry.sourceDate ? `<small>${h(entry.sourceDate)}</small>` : ""}</td>
        <td><button class="icon-button danger-text delete-additional-cost" type="button" aria-label="削除">×</button></td>
      </tr>`).join("") || '<tr><td colspan="7" class="empty-report-cell">根拠付き積上げ費用はありません</td></tr>';
  }

  function renderServiceControls(resetTask = false) {
    const availableServices = scopedServices();
    const previousService = $("consultingServiceType").value || availableServices[0].id;
    $("consultingServiceType").innerHTML = availableServices.map((entry) => `<option value="${h(entry.id)}">${h(entry.name)}</option>`).join("");
    $("consultingServiceType").value = availableServices.some((entry) => entry.id === previousService) ? previousService : availableServices[0].id;
    const selectedService = service($("consultingServiceType").value);
    const tasks = master.taskNames[selectedService.id] || ["任意作業"];
    const previousTask = $("consultingTaskTemplate").value;
    $("consultingTaskTemplate").innerHTML = tasks.map((task) => `<option>${h(task)}</option>`).join("");
    if (!resetTask && tasks.includes(previousTask)) $("consultingTaskTemplate").value = previousTask;
    if (resetTask || !$("consultingTaskName").value) $("consultingTaskName").value = $("consultingTaskTemplate").value;
    const roles = master.roleGroups[selectedService.roleGroup];
    const previousRole = $("consultingRole").value;
    $("consultingRole").innerHTML = roles.map((role) => `<option value="${h(role.id)}">${h(role.name)}</option>`).join("");
    if (roles.some((role) => role.id === previousRole)) $("consultingRole").value = previousRole;
    renderRoleMeta();
  }

  function renderRoleMeta() {
    const role = roleDefinition($("consultingServiceType").value, $("consultingRole").value);
    const price = rolePrices()[$("consultingRole").value] || 0;
    $("consultingRoleMeta").textContent = `${role?.name || "職種未選択"}：基準日額 ${money(price)}／人日。人工（補正後数量）は総則に従い小数第3位まで入力します。`;
  }

  function renderPresets() {
    const year = Number(state().fiscalYear);
    const allPresets = Array.isArray(rulePack.rules) && rulePack.rules.length ? rulePack.rules : master.verifiedPresets;
    const scopedPresets = allPresets.filter((preset) => {
      if (!scopedServices().some((entry) => entry.id === preset.serviceType)) return false;
      if (preset.fiscalYear && Number(preset.fiscalYear) !== year) return false;
      const conditionRule = engine.findConditionRule(preset, conditionRules, year);
      const coverage = engine.classifyPresetCoverage(preset, conditionRule, familyForPreset(preset));
      return coverage.canCalculate || coverage.status === "incomplete-rule";
    });
    renderConsultingKeywords(scopedPresets);
    const candidates = scopedPresets.filter((preset) => presetMatchesKeyword(preset));
    const previousGroup = workflowState().groups?.[activeConsultingScope] || "";
    const groups = [...new Map(candidates.map((preset) => {
      const group = presetGroup(preset);
      return [group.id, group];
    })).values()].sort((a, b) => a.id.localeCompare(b.id, "ja", { numeric: true }));
    $("consultingRuleGroup").innerHTML = groups.length
      ? groups.map((group) => `<option value="${h(group.id)}">${h(group.label)}</option>`).join("")
      : '<option value="">該当項目なし</option>';
    if (groups.some((group) => group.id === previousGroup)) $("consultingRuleGroup").value = previousGroup;
    workflowState().groups[activeConsultingScope] = $("consultingRuleGroup").value;
    const selectedGroup = $("consultingRuleGroup").value;
    const previousPreset = $("consultingPreset").value;
    visiblePresets = candidates.filter((preset) => presetGroup(preset).id === selectedGroup);
    $("consultingPreset").innerHTML = visiblePresets.length
      ? visiblePresets.map((preset) => {
          const rule = engine.findConditionRule(preset, conditionRules, year);
          const coverage = engine.classifyPresetCoverage(preset, rule, familyForPreset(preset));
          const mode = !coverage.canCalculate ? "manual" : coverage.status === "market-rate-input" ? "market" : "auto";
          const qualifier = preset.familyCode === "3-4" && activeConsultingScope === "geology" ? (preset.serviceType === "geologyGeneral" ? "地質一般 " : "地質解析 ") : "";
          const prefix = mode === "manual" ? "【人工入力】" : mode === "market" ? "【市場単価】" : "";
          return `<option value="${h(preset.id)}" data-mode="${mode}">${prefix}${qualifier}${h(preset.label)}｜${h(preset.standardUnit || "1業務当り")}</option>`;
        }).join("")
      : '<option value="">この業務区分の全国標準参考歩掛は未収録</option>';
    if (visiblePresets.some((preset) => preset.id === previousPreset)) $("consultingPreset").value = previousPreset;
    $("consultingPresetStatus").textContent = visiblePresets.length
      ? `令和${year - 2018}年度：作業区分と作業項目を選択してください。`
      : `令和${year - 2018}年度：検索条件に一致する標準歩掛がありません。`;
    renderPresetRule();
  }

  function familyForPreset(preset) {
    return (rulePack.families || []).find((family) => Number(family.fiscalYear) === Number(preset?.fiscalYear)
      && family.serviceType === preset?.serviceType && family.familyCode === preset?.familyCode) || null;
  }

  function sourceLink(source, label = "国交省資料") {
    if (!source?.url) return "";
    const page = source.page ? ` p.${source.page}` : "";
    const url = source.page ? source.url.split("#")[0] + "#page=" + source.page : source.url;
    return `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(label)}${h(page)}</a>`;
  }

  function conditionText(standard) {
    if (!Array.isArray(standard?.conditionEntries)) return "";
    return standard.conditionEntries.filter(Boolean).map((entry) => typeof entry === "string" ? entry
      : `${entry.label} ${entry.selection}` + (Number.isFinite(entry.rate) ? `（${entry.rate >= 0 ? "+" : ""}${engine.roundHalfUp(entry.rate * 100, 2)}%）` : "")).join("／");
  }

  function lineBasisDetails(sourceLine, fallback = "—") {
    const standard = sourceLine?.standardWalk;
    const source = String(sourceLine?.verifiedSource || "").trim();
    const rows = [
      ["積算年度", standard?.fiscalYear ? `令和${Number(standard.fiscalYear) - 2018}年度` : `令和${Number(state().fiscalYear) - 2018}年度`],
      ["標準単位", standard?.standardUnit || fallback],
      ["数量・換算", standard?.quantitySummary || fallback],
      ["適用条件・補正", standard?.manualLabor ? "人工に反映済み（手動）" : conditionText(standard) || "追加補正なし"],
      ...(sourceLine?.includesComputerUse ? [["電子計算機使用料", state().options.computerUseManual ? "手動計上" : sourceLine.computerUseDays != null ? "基本構造物の補正前人件費の2%" : "対象人件費の2%を直接経費へ計上"]] : []),
      ["計算方法", standard?.coverageLabel || (sourceLine?.lineType === "amount" ? "市場単価×数量×補正" : "根拠付き手動調整")]
    ];
    const sourceHtml = source
      ? /^https:\/\//.test(source.split(" ")[0])
        ? `<a href="${h(source.split(" ")[0])}" target="_blank" rel="noopener noreferrer">国交省資料・該当ページを開く</a><small>${h(source)}</small>`
        : `<span>${h(source)}</span>`
      : "<span>手動調整：根拠資料を別途確認</span>";
    return `<details class="line-calculation-basis"><summary>計算根拠を見る</summary><dl>${rows.map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join("")}<div><dt>出典</dt><dd>${sourceHtml}</dd></div></dl></details>`;
  }

  function parameterMode(table) {
    const text = (table?.rows || []).flat().join(" ");
    if (/日当たり|日数|作業量/.test(text)) return "productivity";
    if (/%|％|増減率|割増/.test(text)) return "rate";
    if (/補正係数|補正値|係数/.test(text)) return "factor";
    return "reference";
  }

  function numericParameter(cell) {
    const text = String(cell || "").replace(/,/g, "").trim();
    const match = text.match(/^([+－−-]?\d+(?:\.\d+)?)\s*[%％]?$/);
    if (!match) return null;
    return Number(match[1].replace(/[－−]/g, "-"));
  }

  function renderParameterTable(table, index) {
    const mode = parameterMode(table);
    const rows = table.rows || [];
    const trusted = ["high", "medium"].includes(table?.source?.confidence);
    return `<details class="consulting-parameter-table"><summary>条件表 ${index + 1}（${mode === "rate" ? "増減率" : mode === "productivity" ? "日当たり作業量・日数" : mode === "factor" ? "補正係数" : "規格・適用表"}）</summary><div class="parameter-table-scroll"><table><tbody>${rows.map((row, rowIndex) => `<tr>${row.map((cell) => {
      const value = numericParameter(cell);
      const selectable = trusted && mode !== "reference" && rowIndex > 0 && value !== null;
      return `<td>${selectable ? `<button type="button" class="consulting-parameter-value" data-parameter-mode="${mode}" data-parameter-value="${h(value)}" data-parameter-table="${index}">${h(cell)}</button>` : h(cell)}</td>`;
    }).join("")}</tr>`).join("")}</tbody></table></div><small>${trusted ? sourceLink(table.source, "この表の出典") : "低確度・未対応ページのため参照専用（計算選択不可）"}</small></details>`;
  }

  function compileFormula(formula, index) {
    const text = String(formula || "").normalize("NFKC").replace(/・/g, "×").replace(/\s+/g, " ");
    if (/^Mp\s*=/.test(text) || /作業工数|作業歩掛|業務費|消費税/.test(text)) return null;
    let match = text.match(/(?:y|K\d+|補正係数|補正率)\s*=\s*([0-9.]+)\s*[×*]?\s*([A-Za-z]|設計延長|総排水量|橋長|渓流保全工延長)(?:\([^)]*\))?\s*\+\s*([0-9.]+)/i);
    if (match) return { id: `formula-${index}`, formula: text, variable: match[2], a: Number(match[1]), b: Number(match[3]), percent: /%|補正率|橋長補正式/.test(text) };
    match = text.match(/(?:補正係数)\s*=\s*([0-9.]+)\s*\+\s*([0-9.]+)\s*([A-Za-z])/i);
    if (match) return { id: `formula-${index}`, formula: text, variable: match[3], a: Number(match[2]), b: Number(match[1]), percent: false };
    match = text.match(/\(([0-9.]+)\s*\+\s*([0-9.]+)\s*[×*]\s*([nN])\)/);
    if (match) return { id: `formula-${index}`, formula: text, variable: match[3], a: Number(match[2]), b: Number(match[1]), percent: false };
    match = text.match(/\(([0-9.]+)\s*([nN])\s*\+\s*([0-9.]+)\)/);
    if (match) return { id: `formula-${index}`, formula: text, variable: match[2], a: Number(match[1]), b: Number(match[3]), percent: false };
    match = text.match(/1\s*\+\s*\(([nN]\d*)\s*-\s*1\)\s*[×*]\s*([0-9.]+)/);
    if (match) return { id: `formula-${index}`, formula: text, variable: match[1], a: Number(match[2]), b: 1 - Number(match[2]), percent: false };
    return null;
  }

  function renderFormulaCalculator(formulas) {
    const models = formulas.map(compileFormula).filter(Boolean);
    if (!models.length) return "";
    return `<div class="consulting-formula-calculator"><label class="field"><span>適用する補正式</span><select id="consultingFormulaModel"><option value="">適用しない</option>${models.map((model) => `<option value="${h(model.id)}" data-a="${h(model.a)}" data-b="${h(model.b)}" data-percent="${model.percent ? "1" : "0"}" data-variable="${h(model.variable)}">${h(model.formula)}</option>`).join("")}</select></label><label class="field"><span id="consultingFormulaVariableLabel">式の変数</span><input id="consultingFormulaVariable" type="number" min="0" step="0.001" inputmode="decimal" placeholder="式を選択してください" disabled></label><p id="consultingFormulaResult" class="quantity-standard">補正式を選ぶと自動計算します。</p></div>`;
  }

  function marketPricing(preset, rule) {
    return preset.serviceType === "geologyGeneral" && (!rule?.allowMarketQuote || document.querySelector("#consultingPricingMode")?.value === "market");
  }

  function renderPresetRule(event) {
    const preset = visiblePresets.find((entry) => entry.id === $("consultingPreset").value);
    if (event?.target?.id !== "consultingPricingMode") editingPresetLineId = "";
    if (pendingPresetLineId && !state().lines.some((line) => line.id === pendingPresetLineId && line.inputPending
      && line.referenceRuleId === preset?.id && line.serviceType === preset?.serviceType)) pendingPresetLineId = "";
    $("consultingPresetBasis").classList.remove("verified", "reference", "blocked");
    if (!preset) {
      $("consultingPresetBasis").innerHTML = "<strong>適用できる標準歩掛がありません。</strong>";
      $("consultingQuantityFields").innerHTML = "";
      $("consultingConditionFields").innerHTML = "";
      const validation = { valid: false, reason: "作業項目を選択してください。", focusSelector: "#consultingPreset" };
      app.setAddButtonValidationState($("addConsultingPresetButton"), validation);
      $("consultingPresetStatus").textContent = validation.reason;
      return;
    }
    const quantityRule = engine.parseStandardQuantity(preset.standardUnit, preset.quantitySpec);
    const conditionRule = engine.findConditionRule(preset, conditionRules, state().fiscalYear);
    const family = familyForPreset(preset);
    const coverage = engine.classifyPresetCoverage(preset, conditionRule, family);
    if (coverage.status === "incomplete-rule") { renderManualWalk(preset); return; }
    $("consultingPresetBasis").classList.add(coverage.canCalculate ? "verified" : "blocked");
    const choosingMarket = event?.target?.id === "consultingPricingMode" && event.target.value === "market";
    const useMarket = preset.serviceType === "geologyGeneral" && (!conditionRule?.allowMarketQuote || choosingMarket);
    const geologyWarning = useMarket
      ? (preset.marketOnly ? "" : "<small>見積・刊行物の採用単価と数量で計算します。標準人工と測線延長補正は加算しません。</small>")
      : "";
    const source = preset.source || {};
    const roleText = useMarket ? (preset.indirectMarket ? "間接調査費へ計上" : "市場単価方式") : presetRoleSummary(preset);
    $("consultingPresetBasis").innerHTML = `<strong>${h(preset.label)}</strong><span>標準単位：${h(preset.standardUnit || "標準表1式")}／経費体系：${h(preset.costSystem === "survey" ? "測量" : preset.costSystem === "geology" ? "地質一般" : "設計等")}　${sourceLink(source, "国交省の原表")}</span><small>${h(roleText)}</small>${geologyWarning}`;
    if (conditionRule?.allowMarketQuote) {
      $("consultingPresetBasis").insertAdjacentHTML("beforeend", `<label class="field"><span>計算方法</span><select id="consultingPricingMode"><option value="labor">標準歩掛・測線延長補正</option><option value="market"${useMarket ? " selected" : ""}>見積・市場単価を使用</option></select></label>`);
      document.querySelector("#consultingPricingMode").addEventListener("change", renderPresetRule);
    }
    const marketUnits = unitCatalog.definitions.map((entry) => ({ value: entry.id, label: entry.label }));
    $("consultingQuantityFields").innerHTML = useMarket
      ? `<label class="field consulting-market-unit-field"><span>積算単位</span><select id="consultingMarketUnit"><option value="">選択してください</option>${marketUnits.map((unit) => `<option value="${h(unit.value)}">${h(unit.label)}</option>`).join("")}</select></label><label class="field"><span id="consultingMarketQuantityLabel">積算数量（単位を選択）</span><input id="consultingMarketQuantity" type="number" inputmode="decimal" aria-description="積算単位を選択してください" placeholder="未入力" disabled></label>`
      : quantityRule.dimensions.map((dimension) => `<label class="field"><span>積算数量（${h(dimension.unit)}）</span><input class="consulting-rule-quantity" aria-label="積算数量（${h(dimension.unit)}）" aria-description="${h(dimension.label)}。標準 ${h(dimension.baseQuantity.toLocaleString("ja-JP"))} ${h(dimension.unit)}当り。${h(dimension.integer ? "整数のみ" : `小数第${dimension.decimals}位まで`)}" data-quantity-key="${h(dimension.key)}" data-quantity-unit="${h(dimension.unit)}" data-quantity-decimals="${h(dimension.decimals)}" type="number" min="${h(dimension.min)}" step="${h(dimension.step)}" inputmode="${dimension.integer ? "numeric" : "decimal"}" placeholder="未入力"${coverage.canCalculate ? "" : " disabled"}></label>`).join("");
    if (preset.marketUnit) {
      const select = $("consultingMarketUnit");
      select.value = preset.marketUnit;
      select.disabled = true;
      select.parentElement.hidden = true;
      select.dispatchEvent(new Event("change", {bubbles:true}));
    }
    const curated = conditionRule && (!useMarket || preset.marketOnly) ? `<fieldset><legend>${h(conditionRule.title)}</legend>${(conditionRule.inputs || []).map((input) => input.type === "number-limit"
      ? `<label class="field"><span>${h(input.label)}（${input.min ? h(input.min) + "～" : ""}${h(input.limit)}${h(input.unit)}${input.exclusive ? "未満" : "以下"}）</span><input class="consulting-rule-condition" type="number" step="any" min="${h(input.min || 0)}" max="${h(input.limit)}" placeholder="未入力" inputmode="decimal" data-condition-id="${h(input.id)}"></label>`
      : input.type === "select-rate"
      ? `<label class="field"><span>${h(input.label)}</span><select class="consulting-rule-condition" data-condition-id="${h(input.id)}"><option value="">選択してください</option>${(input.options || []).map((option) => `<option value="${h(option.value)}" data-condition-label="${h(option.label)}">${h(option.label)}${!input.options.some(o=>o.rate) ? "" : `（${option.rate >= 0 ? "+" : ""}${h(engine.roundHalfUp(option.rate * 100, 2))}%）`}</option>`).join("")}</select>${input.help ? `<small>${h(input.help)}</small>` : ""}</label>`
      : `<label class="check consulting-rate-check"><input class="consulting-rule-condition" data-condition-id="${h(input.id)}" type="checkbox"><span>${h(input.label)}（${input.rate >= 0 ? "+" : ""}${h(input.rate * 100)}%）${input.help ? `<small>${h(input.help)}</small>` : ""}</span></label>`).join("")}<p class="condition-calculation-note">${h(conditionRule.calculationNote)}</p><p id="consultingConditionSummary" class="quantity-standard">必須条件を選択すると補正率を表示します。</p><details class="rule-source-details"><summary>適用条件の根拠資料</summary><ul class="condition-source-list">${(conditionRule.sources || []).map((entry) => `<li>${h(entry.label)}　${entry.pages.map(page => sourceLink({url:entry.url,page},"")).join(" ・ ")}</li>`).join("")}</ul></details></fieldset>` : "";
    const familyTrusted = Boolean(family?.sources?.length) && family.sources.every((entry) => ["high", "medium"].includes(entry.confidence));
    const adjustments = conditionRule ? "" : (family?.adjustments || []).map((item, index) => `<label class="check consulting-rate-check"><input class="consulting-family-adjustment" data-adjustment-index="${index}" data-adjustment-type="${h(item.type)}" data-adjustment-value="${h(item.rate ?? item.factor ?? 0)}" data-condition-label="${h(item.text)}" type="checkbox"${familyTrusted ? "" : " disabled"}><span>${h(item.text)}（${item.type === "factor-sentence" ? `${item.factor}倍` : `${item.rate >= 0 ? "+" : ""}${engine.roundHalfUp(item.rate * 100, 2)}%`}）${familyTrusted ? "" : "／参照専用"}</span></label>`).join("");
    const parameterTables = conditionRule ? "" : (family?.parameterTables || []).map(renderParameterTable).join("");
    const formula = useMarket ? null : conditionRule?.quantityFormula;
    const quantityNote = formula?.upperExclusive
      ? `単独区間ごとに入力してください。${formula.upperExclusive}km未満は ${formula.label}、${formula.upperExclusive}km以上は延長に比例します。`
      : formula ? `${formula.name || "測線延長"}補正　${formula.label}` : conditionRule && preset.familyCode === "2-2" ? "この項目・年度では設計延長に比例します。" : "";
    if (quantityNote) $("consultingPresetBasis").insertAdjacentHTML("beforeend", `<small>${h(quantityNote)}</small>`);
    if (engine.includesComputerUse(preset)) $("consultingPresetBasis").insertAdjacentHTML("beforeend", `<small>電子計算機使用料は対象の直接人件費の2%です。「手動計上済み」を選択した場合は自動計上しません。</small>`);
    const formulas = !conditionRule && (family?.formulas || []).length ? `<details class="consulting-formula-list"><summary>基準書の補正式・数量式</summary><ol>${family.formulas.map((formula) => `<li>${h(formula)}</li>`).join("")}</ol>${familyTrusted ? renderFormulaCalculator(family.formulas) : '<p class="limit-warning">低確度・未対応ページを含むため式は参照専用です。</p>'}</details>` : "";
    const notes = [...(family?.applicability || []), ...(family?.notes || [])].filter(note=>typeof note==="string" && note.trim());
    const applicability = notes.length ? `<details class="consulting-applicability"><summary>適用範囲・注記（${notes.length}件）</summary><ol>${notes.map((note) => `<li>${h(note)}</li>`).join("")}</ol></details>` : "";
    const selectedParameter = parameterTables ? `<div id="consultingSelectedParameter" class="selected-parameter">条件表の該当値をクリックしてください。複数の増減率は加算し、補正係数は乗算します。</div>` : "";
    const market = useMarket ? `<fieldset class="consulting-market-fields"><legend>${preset.indirectMarket ? "間接調査費" : "市場単価による積算"}</legend><label class="field"><span>${preset.marketUnit ? "採用単価（円／" + h(preset.marketUnit) + "）" : "市場単価（円／選択単位）"}</span><input id="consultingMarketUnitPrice" type="number" min="1" step="1" inputmode="numeric" placeholder="見積・刊行物の採用単価"></label><label class="field span-2"><span>単価根拠（必須）</span><input id="consultingMarketSource" type="text" placeholder="資料名・掲載ページや見積番号"></label><small>資料名・年月・ページまたは見積番号を記入してください。</small></fieldset>` : "";
    $("consultingConditionFields").innerHTML = `${curated}${market}${conditionRule ? (preset.marketOnly ? "" : applicability) : `<fieldset><legend>国交省基準の適用条件・原文</legend>${useMarket ? "" : adjustments}${parameterTables}${selectedParameter}${formulas}${applicability}</fieldset>`}`;
    applyInheritedConditions(conditionRule);
    $("addConsultingPresetButton").textContent = "追加";
    if (editingPresetLineId) showEditingStatus();
    updatePresetAddState();
  }

  function showEditingStatus() {
    $("addConsultingPresetButton").textContent = "更新";
    $("consultingPresetBasis").insertAdjacentHTML("beforeend", '<button type="button" class="button compact-button cancel-preset-edit">編集を取り消す</button>');
    $("consultingPresetBasis").querySelector(".cancel-preset-edit").addEventListener("click", () => renderPresetRule());
  }

  function applyInheritedConditions(conditionRule) {
    const memory = scopeConditionMemory();
    document.querySelectorAll(".consulting-rule-condition").forEach((input) => {
      if (input.type === "number" || input.dataset.conditionId.startsWith("count-")) return;
      if (!Object.prototype.hasOwnProperty.call(memory, input.dataset.conditionId)) return;
      const saved = memory[input.dataset.conditionId];
      if (input.type === "checkbox") input.checked = Boolean(typeof saved === "object" ? saved.checked : saved);
      else {
        const savedLabel = typeof saved === "object" ? String(saved.label || "") : "";
        const savedValue = typeof saved === "object" ? saved.value : saved;
        const exact = savedLabel ? [...input.options].find((option) => option.dataset.conditionLabel === savedLabel) : null;
        const fallback = [...input.options].find((option) => option.value === String(savedValue));
        const option = exact || fallback;
        if (option) input.selectedIndex = option.index;
      }
    });
    document.querySelectorAll(".consulting-family-adjustment").forEach((input) => {
      const key = `adjustment:${String(input.dataset.conditionLabel || "").replace(/\s+/g, " ").trim()}`;
      if (Object.prototype.hasOwnProperty.call(memory, key)) input.checked = Boolean(memory[key]);
    });
    updateConditionSummary();
  }

  function rememberCurrentConditions() {
    const memory = scopeConditionMemory();
    document.querySelectorAll(".consulting-rule-condition").forEach((input) => {
      if (input.type === "number" || input.dataset.conditionId.startsWith("count-")) return;
      if (input.type === "checkbox") memory[input.dataset.conditionId] = input.checked;
      else if (input.value === "") delete memory[input.dataset.conditionId];
      else {
        const selected = input.selectedOptions[0];
        memory[input.dataset.conditionId] = { value: input.value, label: selected?.dataset.conditionLabel || selected?.textContent?.trim() || "" };
      }
    });
    document.querySelectorAll(".consulting-family-adjustment").forEach((input) => {
      const key = `adjustment:${String(input.dataset.conditionLabel || "").replace(/\s+/g, " ").trim()}`;
      memory[key] = input.checked;
    });
    app.saveDraft();
  }

  function manualEntries(preset) {
    return Object.keys(preset.roles || {}).filter(role => Number(preset.roles[role]) > 0).map(role => ({
      role, name: roleDefinition(preset.serviceType, role)?.name || role, price: rolePrices()[role] || 0
    }));
  }

  function manualValidation(preset) {
    const fields = manualEntries(preset);
    const entries = [];
    for (const entry of fields) {
      const input = $("walkDays-" + entry.role);
      if (!input || input.validity.badInput || input.validity.stepMismatch || input.value < 0 ||
          !Number.isSafeInteger(Math.floor(Number(input.value) * entry.price))) {
        return {valid:false, reason:entry.name + "の人工は0以上、小数第3位までで入力してください。", focusSelector:"#walkDays-" + entry.role};
      }
      if (Number(input.value) > 0) {
        if (!entry.price) return {valid:false, reason:entry.name + "の単価を確認してください。", focusSelector:"#walkDays-" + entry.role};
        entries.push({role:entry.role,days:engine.normalizeDays(input.value)});
      }
    }
    if (!entries.length) return {valid:false,reason:"対象職種の補正後の人工を入力してください。",focusSelector:fields.length ? "#walkDays-" + fields[0].role : "#consultingPreset"};
    const basis = $("manualWalkBasis")?.value.trim();
    if (!basis) return {valid:false,reason:"数量と、人工を算出した根拠を入力してください。",focusSelector:"#manualWalkBasis"};
    return {valid:true, entries, basis, reason:"入力した人工と年度単価で直接人件費を計算します。"};
  }

  function renderManualWalk(preset) {
    const fields = manualEntries(preset);
    $("consultingPresetBasis").classList.add("reference");
    $("consultingPresetBasis").innerHTML = `<strong>人工入力　${h(preset.label)}</strong><span>原表で適用条件・補正・控除を確認し、対象職種の合計人工を入力してください。使わない職種は空欄にできます。</span><small>${sourceLink(preset.source,"国交省の原表")}　${h(preset.standardUnit)}</small>`;
    $("consultingQuantityFields").innerHTML = '<div class="manual-walk-total"><span>直接人件費</span><strong id="manualWalkTotal" aria-live="polite">未入力</strong></div>';
    const note = engine.findConditionRule(preset, conditionRules, state().fiscalYear)?.calculationNote;
    if (note) $("consultingPresetBasis").insertAdjacentHTML("beforeend", `<small>${h(note)}</small>`);
    $("consultingConditionFields").innerHTML = `<fieldset class="manual-walk-fields"><legend>補正後の人工（人日）</legend>${fields.map(entry=>`<label class="field"><span>${h(entry.name)}　${money(entry.price)}／日</span><input class="manual-walk-days" id="walkDays-${h(entry.role)}" data-role="${h(entry.role)}" data-rate="${h(entry.price)}" type="number" min="0" step="0.001" inputmode="decimal" placeholder="未入力"></label>`).join("")}<label class="field manual-basis-field"><span>数量・算出根拠（必須）</span><input id="manualWalkBasis" type="text" maxlength="240" placeholder="対象数量・採用した歩掛・補正など"></label></fieldset>`;
    $("addConsultingPresetButton").textContent = "追加";
    updatePresetAddState();
  }

  function updateManualTotal() {
    const target = $("manualWalkTotal");
    if (!target) return;
    const sum = [...document.querySelectorAll(".manual-walk-days")].reduce((amount,input) =>
      amount + engine.floorYen(engine.normalizeDays(input.value) * Number(input.dataset.rate)), 0);
    target.textContent = sum > 0 ? money(sum) : "未入力";
  }

  function presetInputValidation() {
    const preset = visiblePresets.find((entry) => entry.id === $("consultingPreset").value);
    if (!preset) return { valid: false, reason: "作業項目を選択してください。", focusSelector: "#consultingPreset" };
    const conditionRule = engine.findConditionRule(preset, conditionRules, state().fiscalYear);
    const coverage = engine.classifyPresetCoverage(preset, conditionRule, familyForPreset(preset));
    if (coverage.status === "incomplete-rule") return manualValidation(preset);
    if (!coverage.canCalculate) return { valid: false, reason: coverage.note, focusSelector: "#consultingPreset" };
    if (marketPricing(preset, conditionRule)) {
      const marketUnit = String(document.querySelector("#consultingMarketUnit")?.value || "").trim();
      if (preset.marketUnit && marketUnit !== preset.marketUnit) return {valid:false,reason:"規格の積算単位を確認してください。",focusSelector:"#consultingPreset"};
      if (!marketUnit) return { valid: false, reason: "積算単位を選択してください。", focusSelector: "#consultingMarketUnit" };
      const marketValidation = engine.validateDomainValue(document.querySelector("#consultingMarketQuantity")?.value, marketUnit);
      if (!marketValidation.valid) return { valid: false, reason: marketValidation.reason || "積算数量を入力してください。", focusSelector: "#consultingMarketQuantity" };
      const price = Number(document.querySelector("#consultingMarketUnitPrice")?.value);
      if (!(price > 0) || !Number.isSafeInteger(price)) return { valid: false, reason: "市場単価を1円以上の整数で入力してください。", focusSelector: "#consultingMarketUnitPrice" };
      if (!String(document.querySelector("#consultingMarketSource")?.value || "").trim()) return { valid: false, reason: "市場単価の根拠を入力してください。", focusSelector: "#consultingMarketSource" };
    } else {
      const quantityValues = {};
      const quantityInputs = [...document.querySelectorAll(".consulting-rule-quantity")];
      quantityInputs.forEach((input) => { quantityValues[input.dataset.quantityKey] = input.value; });
      const calculation = engine.calculateStandardQuantity(preset.standardUnit, quantityValues, preset.quantitySpec);
      if (!calculation.valid) {
        const target = quantityInputs.find((input) => String(input.value || "").trim() === "") || quantityInputs[0];
        return { valid: false, reason: calculation.reason, focusSelector: target ? `.consulting-rule-quantity[data-quantity-key="${CSS.escape(target.dataset.quantityKey)}"]` : "#consultingPreset" };
      }
    }
    const conditionValues = {};
    document.querySelectorAll(".consulting-rule-condition").forEach((input) => { conditionValues[input.dataset.conditionId] = input.type === "checkbox" ? input.checked : input.value; });
    const correction = engine.calculateConditionCorrection(conditionRule, conditionValues);
    if (!correction.valid) {
      const target = [...document.querySelectorAll(".consulting-rule-condition")].find((input) => input.dataset.conditionId === correction.inputId);
      return { valid: false, reason: correction.reason, focusSelector: target ? `.consulting-rule-condition[data-condition-id="${CSS.escape(target.dataset.conditionId)}"]` : "#consultingConditionFields" };
    }
    if (marketPricing(preset,conditionRule)) {
      const quantity = Number($("consultingMarketQuantity").value);
      const price = Number($("consultingMarketUnitPrice").value);
      const amount = engine.floorYen(quantity * engine.floorYen(price * correction.factor));
      if (!Number.isSafeInteger(amount) || amount <= 0) return {valid:false,reason:"金額が1円以上で扱える範囲か確認してください。",focusSelector:"#consultingMarketQuantity"};
      return {valid:true,reason:"明細金額 " + money(amount) + "　単価 " + money(price) + " × " + correction.factor + "倍 → " + money(engine.floorYen(price * correction.factor)) + " × " + quantity + $("consultingMarketUnit").value};
    }
    const formulaModel = document.querySelector("#consultingFormulaModel");
    if (formulaModel?.value && !document.querySelector("#consultingFormulaResult")?.dataset.factor) return { valid: false, reason: "補正式の変数を入力してください。", focusSelector: "#consultingFormulaVariable" };
    return { valid: true, reason: "必要な数量・条件が入力済みです。追加できます。" };
  }

  function updatePresetAddState() {
    updateManualTotal();
    const validation = presetInputValidation();
    app.setAddButtonValidationState($("addConsultingPresetButton"), validation);
    $("consultingPresetStatus").classList.toggle("input-ready",!!validation.valid);
    $("consultingPresetStatus").textContent = editingPresetLineId && validation.valid ? "更新すると、この作業の全職種の内訳に反映します。" : validation.reason;
    return validation;
  }

  function sameGroup(source, candidate) {
    if (!source) return false;
    if (!source.standardWalk?.groupId) return candidate.id === source.id;
    return candidate.serviceType === source.serviceType && candidate.standardWalk?.id === source.standardWalk.id &&
      candidate.standardWalk.groupId === source.standardWalk.groupId;
  }

  function lineActions(source) {
    if (!source?.standardWalk?.groupId) return '<button class="icon-button danger-text delete-consulting-line" type="button" aria-label="削除">×</button>';
    return '<button class="button compact-button edit-consulting-preset" type="button">修正</button><button class="button compact-button danger-text delete-consulting-line" type="button">作業を削除</button>';
  }

  function renderLines(result) {
    const current = state();
    const visibleLines = result.lines.filter((line) => scopedServices().some((entry) => entry.id === line.serviceType));
    const mismatchedLines = result.excludedLines.filter(({ line }) => scopedServices().some((entry) => entry.id === line.serviceType));
    const pendingLines = current.lines.filter((line) => line.inputPending && scopedServices().some((entry) => entry.id === line.serviceType));
    $("consultingEmptyState").hidden = visibleLines.length + pendingLines.length + mismatchedLines.length > 0;
    const mismatchHtml = mismatchedLines.map(({ line, reason }) => `<tr data-consulting-line="${h(line.id)}" class="pending-input-row year-mismatch-row">
      <td><strong>${h(line.taskName)}</strong><small>${h(service(line.serviceType).name)}</small><span class="pending-input-label">${line.standardWalk?.fiscalYear ? `令和${Number(line.standardWalk.fiscalYear) - 2018}年度歩掛・` : ""}計算対象外</span></td>
      <td><strong>${h(reason)}</strong><small>令和${Number(current.fiscalYear) - 2018}年度の作業項目を選び直してください。</small></td>
      <td>${h(roleDefinition(line.serviceType, line.role)?.name || line.role || "—")}</td><td>${line.lineType === "amount" ? h(`${line.quantity} ${line.unit}`) : `${h(line.days || "—")} 人日`}</td><td>—</td><td>—</td>
      <td class="no-print consulting-actions"><button class="button compact-button danger-text delete-consulting-line" type="button">${line.standardWalk?.groupId ? "作業を削除" : "削除"}</button></td></tr>`).join("");
    const pendingHtml = pendingLines.map((line) => {
      const selectedService = service(line.serviceType);
      const roles = master.roleGroups[selectedService.roleGroup] || [];
      const roleChoices = '<option value="">職種を選択してください</option>' + roles.map((role) => `<option value="${h(role.id)}" ${role.id === line.role ? "selected" : ""}>${h(role.name)}</option>`).join("");
      const imported = line.importSource;
      const standardDraft = Boolean(line.referenceRuleId);
      const draft = standardDraft && rulePack.rules.find(row=>row.id === line.referenceRuleId && row.serviceType === line.serviceType);
      const method = draft && engine.classifyPresetCoverage(draft,engine.findConditionRule(draft,conditionRules,draft.fiscalYear),familyForPreset(draft)).status;
      const required = method === "incomplete-rule" ? "人工・根拠" : method === "market-rate-input" ? "数量・単価" : "数量・条件";
      return `<tr data-consulting-line="${h(line.id)}" class="pending-input-row ${recentlyImportedConsultingLineIds.has(line.id) ? "recently-imported-line" : ""}">
        <td><strong>${h(line.taskName)}</strong><small>${h(selectedService.name)}${imported ? `／資料取込：${h(imported.fileName || "PDF")} p.${h(imported.page || 1)}（要原文照合）` : ""}</small><span class="pending-input-label">${standardDraft ? required + "未入力" : line.role ? "人工未入力" : "職種・人工未入力"}（計算対象外）</span></td>
        <td>${standardDraft ? `<strong>作業項目のみ取込済み</strong><small>${h(required)}を入力すると計算できます。</small><button class="button compact-button complete-consulting-preset" type="button">${h(required)}を入力</button>` : `<strong>手動調整項目</strong><small>未入力項目を補うと計算を開始します。</small>`}</td>
        <td>${standardDraft ? "—" : `<select class="consulting-line-role" aria-label="職種">${roleChoices}</select>`}</td>
        <td>${standardDraft ? "—" : `<input class="consulting-line-days" type="number" min="0.001" step="0.001" inputmode="decimal" data-decimals="3" value="${h(line.days ?? "")}" placeholder="未入力"><span class="input-unit">人日</span><small>小数第3位まで</small>`}</td>
        <td>—</td><td>—</td><td class="no-print"><button class="icon-button danger-text delete-consulting-line" type="button" aria-label="削除">×</button></td>
      </tr>`;
    }).join("");
    const calculatedHtml = visibleLines.map((line) => {
      const role = roleDefinition(line.serviceType, line.role);
      const sourceLine = result.calculationLines.find((entry) => entry.id === line.id);
      const source = sourceLine?.verifiedSource;
      const imported = sourceLine?.importSource;
      const standard = sourceLine?.standardWalk;
      const incomplete = standard && !["verified-rule", "base-walk-verified", "rule-assisted", "market-rate-input", "manual-labor"].includes(standard.coverageStatus);
      const basis = standard?.quantitySummary || (imported ? "資料記載の人工（要照合）" : "基準外・手動調整");
      const readonly = standard ? " readonly" : "";
      const sourceType = standard?.manualLabor ? "人工入力" : standard?.coverageStatus === "verified-rule"
        ? "条件規則反映済み"
        : standard?.coverageStatus === "rule-assisted"
          ? "原表歩掛・選択条件反映済み"
          : standard?.coverageStatus === "market-rate-input"
            ? "市場単価・根拠入力済み"
            : standard?.coverageStatus === "base-walk-verified"
              ? "職種別歩掛表確認済み"
              : "全国標準参考";
      if (line.lineType === "amount") return `<tr data-consulting-line="${h(line.id)}" class="${recentlyImportedConsultingLineIds.has(line.id) ? "recently-imported-line" : ""}">
        <td><strong>${h(line.taskName)}</strong><small>${h(line.serviceName)}／${line.indirectMarket ? "間接調査費" : "市場単価方式"}</small></td>
        <td><strong>${h(basis)}</strong><small>${money(line.unitPrice)} × ${h(line.correctionFactor)}倍 → ${money(line.correctedUnitPrice)} × ${h(line.quantity)} ${h(line.unit)}</small><small>単価根拠：${h(sourceLine?.priceSource || "未記録")}</small>${lineBasisDetails(sourceLine, basis)}</td>
        <td>市場単価</td><td>${h(line.quantity)} ${h(line.unit)}</td><td>${money(line.correctedUnitPrice)}</td><td><strong>${money(line.amount)}</strong></td>
        <td class="no-print consulting-actions">${lineActions(sourceLine)}</td></tr>`;
      return `<tr data-consulting-line="${h(line.id)}" class="${recentlyImportedConsultingLineIds.has(line.id) ? "recently-imported-line" : ""}">
        <td><strong>${h(line.taskName)}</strong><small>${h(line.serviceName)}${source ? `／${h(sourceType)}` : imported ? `／資料取込：${h(imported.fileName || "貼付け原文")} p.${h(imported.page || 1)}（要原文照合）` : "／人工入力"}</small></td>
        <td><strong>${h(basis)}</strong><small>${standard?.manualLabor ? "職種別に補正後の人工を入力" : standard ? incomplete ? "計算規則未完了" : standard.coverageStatus === "verified-rule" ? "出典付き条件規則から自動算出" : "職種別人工表と標準数量から算出" : "人工を直接入力"}</small>${lineBasisDetails(sourceLine, basis)}</td>
        <td>${h(role?.name || line.role)}</td>
        <td><input class="consulting-line-days" type="number" min="0" step="0.001" inputmode="decimal" data-decimals="3" value="${h(line.days)}"${readonly}><span class="input-unit">人日</span><small>${standard?.manualLabor ? "人工入力" : standard ? "標準歩掛から算出" : "小数第3位まで"}</small></td>
        <td>${money(line.dailyRate)}</td><td><strong>${money(line.amount)}</strong></td>
        <td class="no-print consulting-actions">${lineActions(sourceLine)}</td>
      </tr>`;
    }).join("");
    $("consultingLineBody").innerHTML = mismatchHtml + pendingHtml + calculatedHtml;
  }

  function renderGeologySafety() {
    const fields = $("geologySafetyFields");
    const settings = state().options.geologySafety || {};
    const mode = settings.mode || "none";
    const regions = engine.geologySafetyRegions;
    const options = [
      ["none", "自動計上しない（不要・別途積上げ）"],
      ...regions.map((region) => [region.key, `${region.label}（${region.rate.toFixed(1)}%）`]),
      ["weighted", "複数地域の距離で加重平均"]
    ];
    const field = (key, label, step) => `<label class="field"><span>${h(label)}</span><input type="number" min="0" step="${step}" data-safety="${key}" inputmode="${step === 1 ? "numeric" : "decimal"}" placeholder="未入力" value="${h(settings[key] ?? "")}"></label>`;
    fields.innerHTML = `<div class="cost-grid">
      <label class="field"><span>安全費（現道上で連続作業・安全対策あり）</span>
      <select data-safety="mode">${options.map(([key, label]) => `<option value="${key}"${mode === key ? " selected" : ""}>${h(label)}</option>`).join("")}</select></label>
      ${mode !== "none" ? field("directExpenses", "直接調査費のうち対象外の直接経費（円・なければ0）", 1) : ""}
      ${mode === "weighted" ? regions.map((region) => field(region.key, region.label + "（m）", "any")).join("") : ""}
    </div><p class="field-note" data-safety-result></p>
    <p class="field-note">${mode === "none" ? "大市街地など率を適用できない場合は、間接調査費へ実額を計上してください。" : "直接調査費から電子成果品作成費等の直接経費を除いて計算します。自動計上分は間接調査費に重複入力しないでください。"} <a href="https://www.mlit.go.jp/tec/content/${({ 2024: "001984387", 2025: "001984379", 2026: "001867425" })[state().fiscalYear]}.pdf#page=5" target="_blank" rel="noopener noreferrer">地質調査積算基準 1-4 表1</a></p>`;
  }

  function renderCostsAndOptions() {
    const current = state();
    renderGeologySafety();
    document.querySelectorAll(".consulting-cost").forEach((input) => { input.value = current.costs[input.dataset.cost] || ""; });
    $("softGroundElectronic").checked = current.options.softGroundElectronic !== false;
    $("consultingElectronicMode").value = current.options.electronicMode;
    if ($("consultingComputerUseManual")) $("consultingComputerUseManual").checked = Boolean(current.options.computerUseManual);
    $("consultingIncludeSurvey").checked = Boolean(current.options.includeSurvey);
    $("consultingAdjustBusinessPrice").checked = Boolean(current.options.adjustBusinessPrice);
    $("consultingTaxRate").value = (Number(current.options.taxRate || 0) * 100).toFixed(1).replace(".0", "");
  }

  function exclusionIssues(result) {
    const current = state();
    const issues = result.excludedLines.map(({ line, reason }) => `${line.taskName || "作業項目"}：${reason}（計算対象外）`);
    for (const entry of result.excludedCosts) issues.push(`積上げ費用「${entry.name || "名称未入力"}」は計算対象外です。${entry.reason}`);
    if (result.totals.geologySafetyIssue) issues.push(`地質一般・安全費は計算対象外です。${result.totals.geologySafetyIssue}`);
    current.lines.filter((line) => line.inputPending).forEach((line) => issues.push(`${line.taskName || "作業項目"}：${line.referenceRuleId ? "数量・適用条件" : line.role ? "人工" : "職種・人工"}未入力のため計算対象外です。`));
    if (current.options.includeSurvey) {
      if (Number(app.getActiveSurveyMaster?.()?.fiscalYear) !== Number(current.fiscalYear)) issues.push("測量と設計等の積算年度が一致しないため、測量業務価格を合算していません。");
      else issues.push(...(app.getSurveyIssues?.() || []).map((message) => `測量：${message}`));
    }
    return [...new Set(issues)];
  }

  function validationIssues(result) {
    const issues = [];
    const current = state();
    if (!current.lines.length && !result.additionalCosts.length && !result.totals.surveyBusinessPrice) issues.push("積算内訳がありません。条件・数量から作業を追加してください。");
    issues.push(...exclusionIssues(result));
    if (result.totals.adjustmentSkipped) issues.push("端数が諸経費・一般管理費等を超えるため、その業務価格は1万円止めをせずに表示しています。");
    if (result.totals.geologySafety && current.lines.some(line=>/-market-enclosure$/.test(line.standardWalk?.id))) issues.push("仮囲いを別途計上しています。安全費率に含まれる費用との重複を確認してください。");
    if (result.totals.geologySafety && (current.costs.geologyIndirect || result.additionalCosts.some((entry) => entry.costBucket === "geologyIndirect"))) issues.push("間接調査費と安全費の自動計上が重複していないか確認してください。");
    if (result.totals.surveyPlanningLabor && app.getActiveSurveyMaster?.()?.scopeStatus === "user-custom") issues.push("調査・計画の測量職種に編集中の測量単価マスターを適用しています。");
    if (result.lines.some((line) => line.lineType !== "amount" && !line.dailyRate)) issues.push("基準日額が0円の職種があります。年度単価を確認してください。");
    if (result.lines.some((line) => line.calculationSystem === "geology" && line.lineType !== "amount") && !result.totals.geologyDirectNonLabor && !result.totals.geologyIndirect) issues.push("地質一般調査の機械・材料・運搬・仮設等が0円です。不要か未入力か確認してください。");
    if (current.options.includeSurvey && !app.getSurveyResult().lines.length) issues.push("測量積算を合算する設定ですが、測量作業項目がありません。");
    if (result.totals.computerUse && result.totals.designDirectExpenses) issues.push("電子計算機使用料は自動計上しています。手動の直接経費に含めた場合は「手動計上済み」を選んでください。");
    if (result.totals.computerUseLabor && current.options.computerUseManual && !result.totals.designDirectExpenses) issues.push("電子計算機使用料の自動計上を除外しています。手動の設計等直接経費が未入力です。");
    if (result.lines.some((line) => !current.lines.find((entry) => entry.id === line.id)?.verifiedSource)) issues.push("人工入力の行があります。採用歩掛と数量条件を計算根拠で確認してください。");
    if ((result.additionalCosts || []).some((entry) => !entry.source)) issues.push("単価根拠がない積上げ費用があります。");
    if (Object.values(current.costs).some((value) => Number(value) > 0)) issues.push("一括入力の積上げ費用があります。提出用には根拠付き費用明細への置換を推奨します。");
    return issues;
  }

  function renderSummary(result) {
    const t = result.totals;
    const safety = $("geologySafetyFields").querySelector("[data-safety-result]");
    if (safety) safety.textContent = t.geologySafetyIssue || (t.geologySafetyRate ? `対象額 ${money(t.geologySafetyBase)} × ${t.geologySafetyRate.toFixed(1)}% ＝ 安全費 ${money(t.geologySafety)}（間接調査費に算入）` : "");
    const detailRows = [
      ["調査計画・測量方式直接費", t.surveyPlanningDirect],
      ["調査計画・測量方式諸経費", t.surveyPlanningOverhead],
      ["調査計画・測量方式業務価格", t.surveyPlanningBusinessPrice, true],
      ["設計等・直接人件費", t.designLabor],
      ["設計等・積上直接経費", t.designDirectExpenses],
      ["電子計算機使用料（2%）", t.computerUse],
      ["電子成果品作成費", t.electronic - (t.softGroundElectronic || 0)],
      ["軟弱地盤解析・電子成果品作成費", t.softGroundElectronic],
      ["設計等・その他原価", t.otherCost],
      ["設計等・一般管理費等", t.generalManagement],
      ["設計等業務価格", t.designBusinessPrice, true],
      ["地質一般・直接調査費", t.geologyLabor + t.geologyDirectNonLabor],
      ["地質一般・間接調査費", t.geologyIndirect - t.geologySafety],
      [`地質一般・安全費（${t.geologySafetyRate.toFixed(1)}%）`, t.geologySafety],
      ["地質一般・対象額", t.geologyTarget, true],
      ["地質一般・諸経費", t.geologyOverhead],
      ["地質一般・諸経費対象外", t.geologyExcluded],
      ["地質一般業務価格", t.geologyBusinessPrice, true]
    ];
    const rows = [
      ...(state().options.includeSurvey ? [["測量業務価格（合算）", t.surveyBusinessPrice, true]] : []),
      ...detailRows.filter(([, value]) => Number(value) !== 0),
      ["総合業務価格", t.businessPrice, true],
      [`消費税（${(t.taxRate * 100).toFixed(1).replace(".0", "")}%）`, t.tax]
    ];
    $("consultingSummaryList").innerHTML = rows.map(([label, value, strong]) => `<div${strong ? ' class="strong-row"' : ""}><dt>${h(label)}</dt><dd>${money(value)}</dd></div>`).join("");
    $("consultingTotalAmount").textContent = money(t.total);
    $("consultingGeologyRate").textContent = t.geologyTarget ? `${t.geologyOverheadRate.toFixed(1)}%` : "—";
    const issues = validationIssues(result);
    $("consultingValidationList").innerHTML = issues.length ? issues.map((issue) => `<li>${h(issue)}</li>`).join("") : "<li>自動検査範囲では未入力警告はありません。案件固有条件を最終照合してください。</li>";
  }

  function currentSources() {
    const yearSource = pricesByYear[state().fiscalYear];
    const fiscalYear = Number(state().fiscalYear);
    const mlitSources = (officialSourceCatalog.sources || [])
      .filter((source) => source.jurisdictionCode === "mlit" && Number(source.fiscalYear) === fiscalYear && !String(source.kind).startsWith("role"))
      .map((source) => ({ label: source.title || source.kind, url: source.url }));
    const fullBook = (rulePack.audits || []).find((entry) => Number(entry.fiscalYear) === fiscalYear);
    const baseKinds = activeConsultingScope === "geology"
      ? new Set(["base-geology-standard", "base-reference-geology", "base-reference-general", "reference-amendment-general"])
      : activeConsultingScope === "planning"
        ? new Set(["base-planning-standard", "base-reference-general", "reference-amendment-general"])
        : new Set(["base-design-standard", "base-reference-design", "base-reference-general", "reference-amendment-general"]);
    const baseSources = (officialSourceCatalog.sources || [])
      .filter((source) => source.jurisdictionCode === "mlit" && baseKinds.has(source.kind))
      .map((source) => ({
        label: `${source.title}${source.kind === "reference-amendment-general" ? "（端数規定の改正資料）" : "（基準書本体・継続適用部分）"}`,
        url: source.url
      }));
    return [
      { label: yearSource.sourceLabel, url: yearSource.sourceUrl },
      ...(fullBook ? [{ label: `令和${fiscalYear - 2018}年度 国交省ページ照合台帳 ${fullBook.ruleCount}行（計算可否は条件規則の構造化状況で判定）`, url: "https://www.mlit.go.jp/tec/gyoumu_sekisan.html" }] : []),
      ...baseSources,
      ...mlitSources,
      { label: "国土交通省 設計業務等標準積算基準書（年度別一覧）", url: "https://www.mlit.go.jp/tec/gyoumu_sekisan.html" }
    ];
  }

  function renderSources() {
    const sources = currentSources();
    $("consultingSourceList").innerHTML = sources.map((source) => `<li><a href="${h(source.url)}" target="_blank" rel="noopener noreferrer">${h(source.label)}</a></li>`).join("");
  }

  function renderAll(resetManualTask = false) {
    if (editingCostId) finishCostEdit();
    syncScopeWorkflow();
    renderScopeLabels();
    renderYearAndProject();
    renderServiceControls(resetManualTask);
    renderPresets();
    renderCostsAndOptions();
    renderSources();
    const result = currentResult();
    renderLines(result);
    renderAdditionalCosts(result);
    renderSummary(result);
  }

  function updateAndRender() {
    app.saveDraft();
    const result = currentResult();
    renderLines(result);
    renderAdditionalCosts(result);
    renderSummary(result);
    renderRoleMeta();
  }

  function enforceDecimalInput(input, decimals, normalizer, announce = false) {
    if (!input || input.value === "") return null;
    const raw = input.value;
    if (["e", "E", "+", "-"].some((token) => raw.includes(token))) {
      input.value = "";
      if (announce) app.notify(`0以上、${decimalLabel(decimals)}で入力してください`);
      return null;
    }
    const fraction = raw.split(".")[1] || "";
    const value = normalizer(raw);
    if (fraction.length > decimals) {
      input.value = String(value);
      if (announce) app.notify(`${decimalLabel(decimals)}に補正しました`);
    }
    return value;
  }

  function configureDomainInput(unitSelect, quantityInput, note) {
    const domain = engine.inputDomainForUnit(unitSelect.value);
    quantityInput.disabled = !unitSelect.value;
    quantityInput.value = "";
    quantityInput.min = String(domain.min);
    quantityInput.step = String(domain.step);
    quantityInput.inputMode = domain.integer ? "numeric" : "decimal";
    quantityInput.dataset.quantityDecimals = String(domain.decimals);
    note.textContent = unitSelect.value ? `${unitSelect.value}：${domain.label}` : "単位に応じて整数・小数を制限";
  }

  function finishCostEdit() {
    editingCostId = "";
    $("addConsultingAdditionalCost").textContent = "根拠付き費用を追加";
    document.querySelector(".cancel-additional-edit")?.remove();
    for (const id of ["consultingAdditionalName", "consultingAdditionalQuantity", "consultingAdditionalUnitPrice", "consultingAdditionalSource", "consultingAdditionalSourceDate"]) $(id).value = "";
    $("consultingAdditionalUnit").value = "";
    configureDomainInput($("consultingAdditionalUnit"), $("consultingAdditionalQuantity"), $("consultingAdditionalQuantityRule"));
  }

  function editAdditionalCost(entry) {
    finishCostEdit();
    editingCostId = entry.id;
    $("consultingAdditionalCategory").value = entry.category || "other";
    $("consultingAdditionalBucket").value = entry.costBucket;
    $("consultingAdditionalName").value = entry.name || "";
    $("consultingAdditionalUnit").value = entry.unit ? engine.normalizeQuantityUnit(entry.unit) : "";
    configureDomainInput($("consultingAdditionalUnit"), $("consultingAdditionalQuantity"), $("consultingAdditionalQuantityRule"));
    $("consultingAdditionalQuantity").value = entry.quantity ?? "";
    $("consultingAdditionalUnitPrice").value = entry.unitPrice ?? "";
    $("consultingAdditionalSource").value = entry.source || "";
    $("consultingAdditionalSourceDate").value = entry.sourceDate || "";
    const button = $("addConsultingAdditionalCost");
    button.textContent = "費用を更新";
    button.insertAdjacentHTML("afterend", '<button class="button cancel-additional-edit" type="button">編集を取り消す</button>');
    document.querySelector(".cancel-additional-edit").addEventListener("click", finishCostEdit);
    $("consultingAdditionalName").focus();
  }

  function addAdditionalCost() {
    if (!$("consultingAdditionalBucket").value || !$("consultingAdditionalCategory").value) return app.notify("費用区分と計上先を選択してください");
    const unit = $("consultingAdditionalUnit").value;
    const validation = engine.validateDomainValue($("consultingAdditionalQuantity").value, unit);
    if (!unit) { app.notify("積上げ費用の単位を選択してください"); return; }
    if (!validation.valid) { app.notify(validation.reason); return; }
    const unitPrice = Number($("consultingAdditionalUnitPrice").value);
    if (!(unitPrice > 0) || !Number.isSafeInteger(unitPrice)) { app.notify("積上げ費用の単価を1円以上の整数で入力してください"); return; }
    const name = $("consultingAdditionalName").value.trim();
    if (!name) { app.notify("費用の名称・規格を入力してください"); return; }
    const source = $("consultingAdditionalSource").value.trim();
    if (!source) { app.notify("刊行物・見積・発注者資料などの単価根拠を入力してください"); return; }
    if (!Number.isSafeInteger(Math.floor(validation.value * unitPrice))) return app.notify("数量と単価の積が大きすぎます");
    const costs = state().additionalCosts;
    const position = costs.findIndex((entry) => entry.id === editingCostId);
    const entry = {
      id: editingCostId || `additional-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      category: $("consultingAdditionalCategory").value,
      costBucket: $("consultingAdditionalBucket").value,
      name,
      quantity: validation.value,
      unit: validation.domain.unit,
      inputDomain: validation.domain,
      unitPrice,
      source,
      sourceDate: $("consultingAdditionalSourceDate").value
    };
    if (position >= 0) costs[position] = entry;
    else costs.push(entry);
    finishCostEdit();
    updateAndRender();
    app.notify(position >= 0 ? "根拠付き積上げ費用を更新しました" : "根拠付き積上げ費用を追加しました");
  }

  function addLine() {
    const current = state();
    const lineId = `consult-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const creation = engine.createManualLine({
      id: lineId,
      serviceType: $("consultingServiceType").value,
      taskName: $("consultingTaskName").value,
      fallbackTask: $("consultingTaskTemplate").value,
      role: $("consultingRole").value,
      days: $("consultingDays").value
    }, master, rolePrices());
    if (!creation.valid) {
      app.showMissingInputPopup({ valid: false, reason: creation.reason, focusSelector: creation.reason.includes("人工") ? "#consultingDays" : "#consultingRole" });
      return;
    }
    const previousLines = current.lines;
    current.lines = [...previousLines, creation.line];
    const result = currentResult();
    const calculatedLine = result.lines.find((line) => line.id === lineId);
    if (!calculatedLine) {
      current.lines = previousLines;
      renderLines(currentResult());
      renderSummary(currentResult());
      app.notify("手動調整を追加できませんでした。業務区分・職種・年度単価を確認してください");
      return;
    }
    renderLines(result);
    renderAdditionalCosts(result);
    renderSummary(result);
    renderRoleMeta();
    const renderedRow = document.querySelector(`#consultingLineBody tr[data-consulting-line="${lineId}"]`);
    if (!renderedRow) {
      current.lines = previousLines;
      const restoredResult = currentResult();
      renderLines(restoredResult);
      renderAdditionalCosts(restoredResult);
      renderSummary(restoredResult);
      app.notify("手動調整を表示できませんでした。入力内容は消去していません");
      return;
    }
    $("consultingDays").value = "";
    app.saveDraft();
    app.notify(`${activeConsultingScope === "geology" ? "地質" : activeConsultingScope === "planning" ? "調査・計画" : "設計"}業務の人工を追加しました`);
  }

  function addPreset() {
    const preset = visiblePresets.find((entry) => entry.id === $("consultingPreset").value);
    const inputValidation = updatePresetAddState();
    if (!inputValidation.valid) { app.showMissingInputPopup(inputValidation); return; }
    if (!preset) return;
    const pendingSourceLine = pendingPresetLineId ? state().lines.find((line) => line.id === pendingPresetLineId && line.inputPending
      && line.referenceRuleId === preset.id && line.serviceType === preset.serviceType) : null;
    const editing = state().lines.find((line) => line.id === editingPresetLineId && line.standardWalk?.groupId &&
      line.standardWalk.id === preset.id && line.serviceType === preset.serviceType);
    if (editingPresetLineId && !editing) { renderPresetRule(); app.notify("編集対象の作業が見つかりません。もう一度選択してください。"); return; }
    const source = editing || pendingSourceLine;
    const importedSource = source?.importSource ? { ...source.importSource } : null;
    const groupId = editing?.standardWalk.groupId || `walk-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const commit = (lines) => {
      const current = state();
      const position = current.lines.findIndex((candidate) => sameGroup(source, candidate));
      if (position >= 0) {
        current.lines = current.lines.filter((candidate) => !sameGroup(source, candidate));
        current.lines.splice(position, 0, ...lines);
      } else current.lines.push(...lines);
      pendingPresetLineId = "";
      renderPresetRule();
      updateAndRender();
    };
    rememberCurrentConditions();
    const conditionRule = engine.findConditionRule(preset, conditionRules, state().fiscalYear);
    const coverage = engine.classifyPresetCoverage(preset, conditionRule, familyForPreset(preset));
    if (coverage.status === "incomplete-rule") {
      const entries = inputValidation.entries.map(({role,days}) => ({
        id: `consult-${Date.now()}-${role}-${Math.random().toString(16).slice(2)}`,
        role, days, taskName:preset.label, serviceType:preset.serviceType, costSystem:preset.costSystem,
        verifiedSource: `${preset.source.url}#page=${preset.source.page} p.${preset.source.page}`,
        ...(importedSource ? {importSource: importedSource} : {}),
        standardWalk: {
          id:preset.id, groupId, fiscalYear:preset.fiscalYear, standardUnit:preset.standardUnit,
          manualLabor:true, manualBasis:inputValidation.basis, quantitySummary:"人工入力 ／ " + inputValidation.basis,
          conditionEntries:[], coverageStatus:"manual-labor", coverageLabel:"原表を参照し補正後の人工を手動入力"
        }
      }));
      const invalid = entries.map(entry => engine.resolveEstimateLine(entry,state().fiscalYear,master,rolePrices(),preset,conditionRule,familyForPreset(preset))).find(entry=>!entry.line);
      if (invalid) { app.notify(invalid.reason); return; }
      commit(entries);
      app.notify(`${entries.length}職種の人工を${editing ? "更新" : "追加"}しました`);
      return;
    }
    if (!coverage.canCalculate) { app.showMissingInputPopup({ valid: false, reason: coverage.note, focusSelector: "#consultingPreset" }); return; }
    const quantityValues = {};
    document.querySelectorAll(".consulting-rule-quantity").forEach((input) => { quantityValues[input.dataset.quantityKey] = input.value; });
    const marketUnit = String(document.querySelector("#consultingMarketUnit")?.value || "").trim();
    const marketValidation = marketPricing(preset, conditionRule)
      ? engine.validateDomainValue(document.querySelector("#consultingMarketQuantity")?.value, marketUnit)
      : null;
    const marketQuantity = marketValidation?.valid ? marketValidation.value : 0;
    const calculation = marketPricing(preset, conditionRule)
      ? marketUnit
        ? { valid: Boolean(marketValidation?.valid), reason: marketValidation?.reason || "数量を入力してください", multiplier: 1, quantities: [{ key: "marketQuantity", label: "数量", unit: marketUnit, baseQuantity: 1, quantity: marketQuantity }] }
        : { valid: false, reason: "市場単価の単位を選択してください", multiplier: 0, quantities: [] }
      : engine.calculateStandardQuantity(preset.standardUnit, quantityValues, preset.quantitySpec);
    if (!calculation.valid) { app.notify(calculation.reason); return; }
    const conditionValues = {};
    const conditionLabels = {};
    document.querySelectorAll(".consulting-rule-condition").forEach((input) => {
      if (input.disabled) return;
      conditionValues[input.dataset.conditionId] = input.type === "checkbox" ? input.checked : input.value;
      conditionLabels[input.dataset.conditionId] = input.type === "checkbox"
        ? (input.closest("label")?.innerText?.trim() || "")
        : (input.selectedOptions?.[0]?.dataset.conditionLabel || input.selectedOptions?.[0]?.textContent?.trim() || input.value);
    });
    const correction = engine.calculateConditionCorrection(conditionRule, conditionValues);
    if (!correction.valid) { app.notify(correction.reason); return; }
    let genericFactor = 1;
    const genericEntries = [];
    document.querySelectorAll(".consulting-family-adjustment:checked").forEach((input) => {
      const value = Number(input.dataset.adjustmentValue) || 0;
      if (input.dataset.adjustmentType === "factor-sentence") genericFactor *= value;
      else genericFactor *= 1 + value;
      genericEntries.push(input.closest("label")?.innerText?.trim() || "基準書の加減条件");
    });
    let tableRate = 0;
    document.querySelectorAll(".consulting-parameter-value.selected").forEach((button) => {
      const value = Number(button.dataset.parameterValue) || 0;
      if (button.dataset.parameterMode === "rate") tableRate += value / 100;
      else if (button.dataset.parameterMode === "factor") genericFactor *= value;
      genericEntries.push(`${button.dataset.parameterMode === "rate" ? "増減率" : button.dataset.parameterMode === "factor" ? "補正係数" : "日当たり作業量・日数"} ${value}`);
    });
    genericFactor *= 1 + tableRate;
    const formulaResult = document.querySelector("#consultingFormulaResult");
    if (formulaResult?.dataset.factor) {
      const formulaFactor = Number(formulaResult.dataset.factor);
      if (!(formulaFactor > 0)) { app.notify("補正式の計算結果が0以下です"); return; }
      genericFactor *= formulaFactor;
      genericEntries.push(formulaResult.textContent.trim());
    }
    genericFactor = engine.roundHalfUp(genericFactor, 6);
    if (!(genericFactor > 0)) { app.notify("選択条件による補正係数が0以下です"); return; }
    const ruleQuantity = engine.calculateRuleQuantityMultiplier(calculation, marketValidation ? null : conditionRule);
    const multiplier = ruleQuantity.multiplier * correction.factor * genericFactor;
    const genericSummary = genericEntries.length ? `／基準条件 ${genericFactor}倍` : "";
    const baseQuantitySummary = marketPricing(preset, conditionRule) ? `市場単価数量 ${marketQuantity} ${calculation.quantities[0].unit}` : ruleQuantity.summary;
    const quantitySummary = `${baseQuantitySummary}${conditionRule?.inputs.length && !marketValidation ? `／${correction.summary}` : ""}${genericSummary}`;
    if (marketPricing(preset, conditionRule)) {
      const unitPrice = Math.floor(Number(document.querySelector("#consultingMarketUnitPrice")?.value) || 0);
      if (!(unitPrice > 0)) { app.notify("地質一般調査の市場単価を入力してください"); return; }
      const marketSource = String(document.querySelector("#consultingMarketSource")?.value || "").trim();
      if (!marketSource) { app.notify("市場単価の根拠資料・年月・ページ又は見積番号を入力してください"); return; }
      const quantity = marketQuantity;
      const unit = marketUnit;
      commit([{
        id: `consult-market-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        lineType: "amount",
        serviceType: preset.serviceType,
        costSystem: "geology",
        taskName: preset.label,
        quantity,
        unitPrice,
        unit,
        priceSource: marketSource,
        ...(importedSource ? { importSource: importedSource } : {}),
        inputDomain: marketValidation.domain,
        correctionFactor: correction.factor * genericFactor,
        verifiedSource: `${preset.source?.url || ""}${preset.source?.page ? `#page=${preset.source.page} p.${preset.source.page}` : ""}`,
        standardWalk: {
          id: preset.id, groupId, fiscalYear: preset.fiscalYear, standardUnit: preset.standardUnit,
          quantitySummary, multiplier, correctionFactor: correction.factor * genericFactor,
          conditionValues: { ...conditionValues }, conditionLabels: { ...conditionLabels },
          conditionEntries: [...correction.entries, ...genericEntries], conditionsConfirmed: true,
          verificationStatus: preset.verificationStatus, coverageStatus: "market-rate-input", coverageLabel: "市場単価・根拠入力で計算"
        }
      }]);
      app.notify(`${quantitySummary}で市場単価項目を${editing ? "更新" : "追加"}しました`);
      return;
    }
    commit(Object.entries(preset.roles).map(([role, days]) => ({
      id: `consult-${Date.now()}-${role}-${Math.random().toString(16).slice(2)}`,
      serviceType: preset.serviceType,
      costSystem: preset.costSystem || "design",
      taskName: preset.label,
      role,
      days: engine.normalizeDays(Number(days) * multiplier),
      verifiedSource: `${preset.source?.url || ""}${preset.source?.page ? `#page=${preset.source.page} p.${preset.source.page}` : ""}${conditionRule ? `／補正出典：${conditionRule.sources.map((source) => `${source.label} ${source.url}`).join("、")}` : ""}`,
      ...(importedSource ? { importSource: importedSource } : {}),
      standardWalk: {
        id: preset.id,
        groupId,
        fiscalYear: preset.fiscalYear || state().fiscalYear,
        standardUnit: preset.standardUnit || "標準表1式",
        quantities: calculation.quantities.map(({ key, label, unit, baseQuantity, quantity }) => ({ key, label, unit, baseQuantity, quantity })),
        quantitySummary,
        multiplier,
        quantityMultiplier: ruleQuantity.multiplier,
        correctionFactor: correction.factor,
        conditionRuleId: conditionRule?.id || null,
        conditionValues: { ...conditionValues },
        conditionLabels: { ...conditionLabels },
        conditionEntries: [...correction.entries, ...genericEntries],
        conditionsConfirmed: true,
        verificationStatus: preset.verificationStatus || "source-table-crosschecked",
        coverageStatus: coverage.status,
        coverageLabel: coverage.label
      }
    })));
    app.notify(`${quantitySummary}で条件反映済み歩掛を${editing ? "更新" : "追加"}しました`);
  }

  function updateConditionSummary() {
    const preset = visiblePresets.find((entry) => entry.id === $("consultingPreset").value);
    const rule = engine.findConditionRule(preset, conditionRules, state().fiscalYear);
    const target = document.querySelector("#consultingConditionSummary");
    if (!rule || !target) return;
    const values = {};
    document.querySelectorAll(".consulting-rule-condition").forEach((input) => { values[input.dataset.conditionId] = input.type === "checkbox" ? input.checked : input.value; });
    if (rule.bridge?.kind === "upper") {
      const standardGirder = values["count-structure"] === "3";
      for (const input of target.parentElement.querySelectorAll('[data-condition-id="count-prelim"], [data-condition-id="count-shape"]')) {
        input.disabled = standardGirder;
        input.closest("label").hidden = standardGirder;
      }
      const span = rule.bridge.ranges.length === 1 ? 0 : Number(values["count-spans"]) - 1;
      const length = document.querySelector('[data-condition-id="bridgeLength"]');
      if (length && rule.bridge.ranges[span]) {
        const [low,high] = rule.bridge.ranges[span];
        length.min = String(low || 0.001);
        length.max = String(high);
        length.closest("label").querySelector("span").textContent = "橋長 L（" + (low ? low + "～" : "") + high + "m" + (low ? "" : "以下") + "）";
      }
    }
    const result = engine.calculateConditionCorrection(rule, values);
    target.textContent = result.valid ? (result.entries.length ? `${result.summary}（${conditionText({ conditionEntries: result.entries })}）` : "") : result.reason;
  }

  function completeImportedPreset(lineId) {
    const line = state().lines.find((entry) => entry.id === lineId);
    const walk = line?.standardWalk;
    const preset = (rulePack.rules || []).find((entry) => entry.id === (walk?.id || line?.referenceRuleId) &&
      entry.serviceType === line?.serviceType && Number(entry.fiscalYear) === Number(state().fiscalYear));
    if (!line || !preset) {
      app.showMissingInputPopup({ valid: false, reason: "現在の年度で対応する全国標準項目を確認できません。作業項目を選び直してください。", focusSelector: "#consultingPreset" });
      return;
    }
    const conditionRule = engine.findConditionRule(preset, conditionRules, state().fiscalYear);
    const coverage = engine.classifyPresetCoverage(preset, conditionRule, familyForPreset(preset));
    if (!coverage.canCalculate && coverage.status !== "incomplete-rule") {
      app.showMissingInputPopup({ valid: false, reason: coverage.note, focusSelector: "#consultingPreset" });
      return;
    }
    activeConsultingKeywords[activeConsultingScope] = "all";
    const workflow = workflowState();
    workflow.keywords = workflow.keywords || {};
    workflow.groups = workflow.groups || {};
    workflow.keywords[activeConsultingScope] = "all";
    workflow.groups[activeConsultingScope] = presetGroup(preset).id;
    renderPresets();
    $("consultingPreset").value = preset.id;
    pendingPresetLineId = walk ? "" : line.id;
    renderPresetRule();
    if (walk?.groupId) {
      if (walk.manualLabor && $("manualWalkBasis")) {
        $("manualWalkBasis").value = walk.manualBasis || "";
        for (const entry of state().lines.filter(candidate => sameGroup(line,candidate))) {
          const input = $("walkDays-" + entry.role);
          if (input) input.value = entry.days;
        }
      } else if (line.lineType === "amount") {
        const method = document.querySelector("#consultingPricingMode");
        if (method) { method.value = "market"; method.dispatchEvent(new Event("change")); }
        const unit = document.querySelector("#consultingMarketUnit");
        unit.value = line.unit;
        unit.dispatchEvent(new Event("change", { bubbles: true }));
        document.querySelector("#consultingMarketQuantity").value = line.quantity;
        document.querySelector("#consultingMarketUnitPrice").value = line.unitPrice;
        document.querySelector("#consultingMarketSource").value = line.priceSource;
      } else {
        document.querySelectorAll(".consulting-rule-quantity").forEach((input) => {
          input.value = walk.quantities?.find((item) => item.key === input.dataset.quantityKey)?.quantity ?? "";
        });
        document.querySelectorAll(".consulting-rule-condition").forEach((input) => {
          const value = walk.conditionValues?.[input.dataset.conditionId];
          if (input.type === "checkbox") input.checked = value === true;
          else input.value = value ?? "";
        });
      }
      editingPresetLineId = line.id;
      showEditingStatus();
      updateConditionSummary();
      updatePresetAddState();
    }
    $("consultingPresetBasis").scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelector("#consultingQuantityFields input:not(:disabled), #consultingQuantityFields select:not(:disabled), .manual-walk-days")?.focus({ preventScroll: true });
    app.notify(coverage.status === "incomplete-rule" ? "原表を確認し、補正後の人工と算出根拠を入力してください" : walk ? "数量・条件を修正して「更新」を押してください" : "PDFから追加した作業項目の数量・必要条件を入力してください");
  }

  function importCandidates(detail) {
    const current = state();
    let added = 0;
    let rejected = 0;
    const addedIndexes = [];
    (Array.isArray(detail?.lines) ? detail.lines : []).forEach((entry, index) => {
      const selectedService = master.serviceTypes.find((candidate) => candidate.id === entry.serviceType);
      const roles = selectedService ? master.roleGroups[selectedService.roleGroup] || [] : [];
      if (!selectedService) { rejected += 1; return; }
      const role = roles.some((candidate) => candidate.id === entry.role) ? entry.role : "";
      const days = entry.days == null || String(entry.days).trim() === "" ? null : engine.normalizeDays(entry.days);
      const referenceRuleId = String(entry.referenceRuleId || "").slice(0, 120);
      const referencedPreset = (rulePack.rules || []).find((rule) => rule.id === referenceRuleId && Number(rule.fiscalYear) === Number(current.fiscalYear));
      if (!referencedPreset || referencedPreset.serviceType !== entry.serviceType) { rejected += 1; return; }
      const referencedConditionRule = engine.findConditionRule(referencedPreset, conditionRules, current.fiscalYear);
      const referencedCoverage = engine.classifyPresetCoverage(referencedPreset, referencedConditionRule, familyForPreset(referencedPreset));
      if (!referencedCoverage.canCalculate && referencedCoverage.status !== "incomplete-rule") { rejected += 1; return; }
      const inputPending = true;
      const id = `consult-import-${Date.now()}-${added}-${Math.random().toString(16).slice(2)}`;
      recentlyImportedConsultingLineIds.add(id);
      current.lines.push({
        id,
        serviceType: selectedService.id,
        taskName: String(entry.taskName || "資料取込作業").trim().slice(0, 120) || "資料取込作業",
        referenceRuleId,
        role,
        days: inputPending ? null : days,
        inputPending,
        importSource: {
          fileName: String(entry.fileName || detail.fileName || "").slice(0, 180),
          page: Math.max(1, Math.floor(Number(entry.page) || 1)),
          method: entry.method === "ocr" ? "ocr" : "text",
          confidence: ["high", "medium", "low"].includes(entry.confidence) ? entry.confidence : "low"
        }
      });
      addedIndexes.push(index);
      added += 1;
    });
    Object.entries(detail?.costs || {}).forEach(([key, value]) => {
      if (Object.prototype.hasOwnProperty.call(current.costs, key) && Number(value) >= 0) current.costs[key] = Math.floor(Number(value));
    });
    if (detail?.includeSurvey) current.options.includeSurvey = true;
    if (added || Object.keys(detail?.costs || {}).length) updateAndRender();
    if (recentlyImportedConsultingLineIds.size) setTimeout(() => {
      recentlyImportedConsultingLineIds.forEach((id) => document.querySelector(`[data-consulting-line="${CSS.escape(id)}"]`)?.classList.remove("recently-imported-line"));
      recentlyImportedConsultingLineIds.clear();
    }, 4500);
    detail.result = { added, rejected, addedIndexes };
  }

  function renderPrintDocument(result) {
    const estimate = app.getEstimate();
    const current = state();
    const t = result.totals;
    const issueDate = estimate.date ? estimate.date.replace(/-/g, "/") : "—";
    const exclusions = exclusionIssues(result);
    const exclusionNote = exclusions.length ? `<p class="report-disclaimer"><strong>未確定項目を除外した参考試算です。</strong> ${h(exclusions.slice(0, 3).join(" ／ "))}${exclusions.length > 3 ? ` ほか${exclusions.length - 3}件` : ""}</p>` : "";
    const authority = app.getSubmissionJurisdictionName?.() || "—";
    const rows = result.lines.map((line, index) => {
      const sourceLine = result.calculationLines.find((entry) => entry.id === line.id);
      const standard = sourceLine?.standardWalk;
      const basisBase = standard?.quantitySummary || (sourceLine?.importSource ? "資料記載人工・要照合" : "基準外・手動調整");
      const basis = [basisBase, conditionText(standard)].filter(Boolean).join("／");
      const priceSource = line.lineType === "amount" ? `／採用単価 ${money(line.unitPrice)} × ${h(line.correctionFactor)}倍／単価根拠：${sourceLine?.priceSource || "未記録"}` : "";
      return `<tr><td>${index + 1}</td><td>${h(line.serviceName)}</td><td>${h(line.taskName)}</td><td>${h(basis + priceSource)}</td><td>${h(line.lineType === "amount" ? "市場単価" : roleDefinition(line.serviceType, line.role)?.name || line.role)}</td><td>${h(line.lineType === "amount" ? `${line.quantity} ${line.unit}` : line.days)}</td><td>${money(line.lineType === "amount" ? line.correctedUnitPrice : line.dailyRate)}</td><td>${money(line.amount)}</td></tr>`;
    }).join("");
    const sourceRows = currentSources().map((source) => `<li>${h(source.label)}<br><small>${h(source.url)}</small></li>`).join("");
    const additionalRows = (result.additionalCosts || []).map((entry, index) => `<tr><td>${index + 1}</td><td>${h(additionalCostLabel(complianceCatalog.additionalCostCategories, entry.category))}</td><td>${h(entry.name)}<small>${h(additionalCostLabel(complianceCatalog.costBuckets, entry.costBucket))}</small></td><td>${h(entry.quantity)} ${h(entry.unit)}</td><td>${money(entry.unitPrice)}</td><td>${money(entry.amount)}</td><td>${h(entry.source)}${entry.sourceDate ? `（${h(entry.sourceDate)}）` : ""}</td></tr>`).join("");
    const header = (title) => `<header class="report-page-header"><div><p>測量・調査・設計業務 提出用帳票</p><h1>${h(title)}</h1><span>令和${current.fiscalYear - 2018}年度／${h(authority)}</span></div><div class="report-header-meta"><span>${h(issueDate)}</span></div></header>`;
    const footer = (label) => `<footer class="report-page-footer"><span>${h(estimate.projectName || "総合業務積算")}</span><span>参考試算・公式資料要照合 ／ ${h(label)}</span></footer>`;
    const info = estimate.projectInfo || {};
    const projectRows = [["業務名", estimate.projectName], ["発注者", info.orderingParty], ["担当部署", info.department], ["担当者", info.contactName], ["業務場所", info.workLocation], ["履行期間", info.contractPeriod], ["文書・業務番号", info.documentNumber], ["公告・資料日", info.documentDate], ["積算日", issueDate]]
      .filter(([, value]) => String(value || "").trim()).map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join("");
    const summaryRows = [
      ["測量業務価格", t.surveyBusinessPrice], ["調査計画（測量方式）業務価格", t.surveyPlanningBusinessPrice], ["設計・調査計画・解析業務価格", t.designBusinessPrice], ["地質一般調査業務価格", t.geologyBusinessPrice], ["総合業務価格", t.businessPrice], ["消費税", t.tax], ["税込合計", t.total]
    ].map(([label, value], index) => `<tr${index >= 3 ? ' class="total-row"' : ""}><td>${h(label)}</td><td>${money(value)}</td></tr>`).join("");
    const pages = `<section class="report-page">${header("総 合 積 算 総 括 表")}${exclusionNote}<dl class="report-project-meta">${projectRows}</dl><table class="report-table summary-report-table"><thead><tr><th>業務区分</th><th>金額</th></tr></thead><tbody>${summaryRows}</tbody></table><p class="report-caption">地質一般調査諸経費率：${t.geologyTarget ? `${t.geologyOverheadRate.toFixed(1)}%` : "—"} ／ 端数調整済額　設計等 ${money(t.designAdjustment)}・調査計画（測量方式）${money(t.surveyPlanningAdjustment)}・地質一般 ${money(t.geologyAdjustment)}${t.adjustmentSkipped ? "（調整原資不足の業務は原額）" : ""}</p>${footer("総合積算総括表")}</section>
      <section class="report-page report-long-table">${header("業 務 費 内 訳 書")}<table class="report-table breakdown-report-table"><thead><tr><th>No.</th><th>業務区分</th><th>作業</th><th>積算条件・数量</th><th>職種</th><th>数量・人工</th><th>単価・日額</th><th>金額</th></tr></thead><tbody>${rows || '<tr><td colspan="8" class="empty-report-cell">積算内訳がありません</td></tr>'}</tbody></table><section class="report-note-block"><h2>積上げ費用</h2><p>調査計画（測量方式）直接経費 ${money(t.surveyPlanningDirectExpenses)}／設計等直接経費 ${money(t.designDirectExpenses)}／電子計算機使用料 ${current.options.computerUseManual ? "手動計上" : `${money(t.computerUseLabor)} × 2% ＝ ${money(t.computerUse)}`}／電子成果品 ${money(t.electronic)}${t.softGroundLabor ? "（うち軟弱地盤解析 " + money(t.softGroundElectronic) + "）" : ""}／地質直接調査費（人件費以外） ${money(t.geologyDirectNonLabor)}／地質間接調査費 ${money(t.geologyIndirect)}（うち市場単価等 ${money(t.geologyMarketIndirect)}・準備費 ${money(t.geologyPreparation)}・安全費自動計上 ${money(t.geologySafety)}）／諸経費対象外 ${money(t.geologyExcluded)}</p></section><section class="report-note-block source-note"><h2>出典</h2><ul>${sourceRows}</ul></section>${footer("業務費内訳書")}</section>
      <section class="report-page report-long-table">${header("積 上 費 用 台 帳")}<h2>市場単価・材料・機械・運搬・個別見積</h2><table class="report-table"><thead><tr><th>No.</th><th>区分</th><th>名称・規格</th><th>数量</th><th>単価</th><th>金額</th><th>根拠</th></tr></thead><tbody>${additionalRows || '<tr><td colspan="7" class="empty-report-cell">根拠付き積上げ費用はありません</td></tr>'}</tbody></table><p class="report-disclaimer"><strong>参考試算用・公式帳票ではありません。</strong> 数量条件、追加・控除歩掛、市場単価、機械・材料、運搬・仮設、旅費を最新の公式資料と照合してください。</p>${footer("積上費用台帳")}</section>`;
    const printDocument = $("printDocument");
    printDocument.dataset.mode = "consulting";
    printDocument.innerHTML = pages;
  }

  function printCombined() {
    if (app.openReportView) return app.openReportView("combined");
    const result = currentResult();
    renderPrintDocument(result);
    document.title = `${app.safeName()}_総合積算内訳`;
    window.print();
  }

  const referenceItemLabels = {
    surveyBusinessPrice: "測量業務価格", designLabor: "設計直接人件費", designBusinessPrice: "設計業務価格",
    surveyPlanningLabor: "調査計画直接人件費", surveyPlanningBusinessPrice: "調査計画業務価格",
    geologyLabor: "地質直接人件費", geologyBusinessPrice: "地質業務価格", businessPrice: "業務価格", tax: "消費税", total: "税込合計"
  };

  function downloadReferenceTemplate() {
    const template = { schemaVersion: 1, caseId: "anonymous-case-001", fiscalYear: state().fiscalYear, expectedTotals: Object.fromEntries(referenceCaseEngine.allowedItems.map((key) => [key, 0])) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(template, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "匿名化正解積算_照合ひな形.json";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function compareReferenceFile(file) {
    try {
      const comparison = referenceCaseEngine.compare(JSON.parse(await file.text()), currentResult().totals);
      if (!comparison.valid) throw new Error(comparison.reason);
      $("referenceCaseStatus").textContent = comparison.matched ? "全費目一致" : `${comparison.matchedCount}/${comparison.totalCount}件一致`;
      $("referenceCaseStatus").classList.toggle("verified", comparison.matched);
      $("referenceCaseResult").innerHTML = `<table><thead><tr><th>費目</th><th>正解</th><th>現在値</th><th>差額</th><th>判定</th></tr></thead><tbody>${comparison.rows.map((row) => `<tr><td>${h(referenceItemLabels[row.item] || row.item)}</td><td>${money(row.expected)}</td><td>${money(row.actual)}</td><td>${money(row.difference)}</td><td class="${row.matched ? "matched" : "mismatch"}">${row.matched ? "一致" : "不一致"}</td></tr>`).join("")}</tbody></table><p class="field-note">照合ファイルはブラウザー内だけで処理し、保存・送信しません。</p>`;
    } catch (error) {
      $("referenceCaseStatus").textContent = "照合不可";
      $("referenceCaseStatus").classList.remove("verified");
      $("referenceCaseResult").innerHTML = `<p class="validation-warning">${h(error?.message || "正解積算JSONを読み込めませんでした。")}</p>`;
    }
  }

  function bindEvents() {
    $("openReferenceCaseButton").addEventListener("click", () => $("referenceCaseFileInput").click());
    $("downloadReferenceCaseTemplateButton").addEventListener("click", downloadReferenceTemplate);
    $("referenceCaseFileInput").addEventListener("change", (event) => { const file = event.target.files?.[0]; if (file) compareReferenceFile(file); event.target.value = ""; });
    $("consultingServiceType").addEventListener("change", () => renderServiceControls(true));
    $("consultingTaskTemplate").addEventListener("change", () => { $("consultingTaskName").value = $("consultingTaskTemplate").value; });
    $("consultingKeywordList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-consulting-keyword]");
      if (!button) return;
      activeConsultingKeywords[activeConsultingScope] = button.dataset.consultingKeyword;
      workflowState().keywords[activeConsultingScope] = button.dataset.consultingKeyword;
      workflowState().groups[activeConsultingScope] = "";
      renderPresets();
      app.saveDraft();
    });
    $("consultingRuleGroup").addEventListener("change", () => {
      workflowState().groups[activeConsultingScope] = $("consultingRuleGroup").value;
      renderPresets();
      app.saveDraft();
    });
    $("consultingPreset").addEventListener("change", renderPresetRule);
    $("consultingRole").addEventListener("change", renderRoleMeta);
    $("consultingDays").addEventListener("input", (event) => enforceDecimalInput(event.target, 3, engine.normalizeDays, true));
    $("consultingQuantityFields").addEventListener("input", (event) => {
      if (!event.target.classList.contains("consulting-rule-quantity")) return;
      const decimals = Number(event.target.dataset.quantityDecimals || 0);
      const integer = decimals === 0;
      enforceDecimalInput(event.target, decimals, (value) => integer ? Math.max(0, Math.floor(Number(value) || 0)) : engine.roundHalfUp(Math.max(0, Number(value) || 0), decimals), true);
    });
    $("consultingConditionFields").addEventListener("input", updateConditionSummary);
    $("consultingConditionFields").addEventListener("change", (event) => {
      if (event.target.classList.contains("consulting-rule-condition") || event.target.classList.contains("consulting-family-adjustment")) rememberCurrentConditions();
      updateConditionSummary();
    });
    $("consultingQuantityFields").addEventListener("change", (event) => {
      if (event.target.id !== "consultingMarketUnit") return;
      const input = document.querySelector("#consultingMarketQuantity");
      const label = document.querySelector("#consultingMarketQuantityLabel");
      const domain = engine.inputDomainForUnit(event.target.value);
      if (!input || !label) return;
      input.disabled = !event.target.value;
      input.value = "";
      input.min = String(domain.min);
      input.step = String(domain.step);
      input.inputMode = domain.integer ? "numeric" : "decimal";
      input.dataset.quantityDecimals = String(domain.decimals);
      const unitLabel = event.target.selectedOptions[0]?.textContent || event.target.value;
      label.textContent = event.target.value ? `積算数量（${unitLabel}）` : "積算数量（単位を選択）";
      input.setAttribute("aria-description", event.target.value ? `${unitLabel}は${domain.label}` : "積算単位を選択してください");
    });
    $("consultingQuantityFields").addEventListener("input", (event) => {
      if (event.target.id !== "consultingMarketQuantity") return;
      const unit = document.querySelector("#consultingMarketUnit")?.value || "";
      const domain = engine.inputDomainForUnit(unit);
      enforceDecimalInput(event.target, domain.decimals, (value) => domain.integer ? Math.max(0, Math.floor(Number(value) || 0)) : engine.roundHalfUp(Math.max(0, Number(value) || 0), domain.decimals), true);
    });
    $("consultingConditionFields").addEventListener("click", (event) => {
      const button = event.target.closest(".consulting-parameter-value");
      if (!button) return;
      const target = document.querySelector("#consultingSelectedParameter");
      if (!target) return;
      button.classList.toggle("selected");
      const selected = [...document.querySelectorAll(".consulting-parameter-value.selected")];
      target.textContent = selected.length ? `採用値：${selected.map((entry) => entry.textContent.trim()).join("、")}` : "条件表の該当値をクリックしてください。";
      updatePresetAddState();
    });
    $("consultingConditionFields").addEventListener("change", (event) => {
      if (event.target.id !== "consultingFormulaModel") return;
      const option = event.target.selectedOptions[0];
      const input = document.querySelector("#consultingFormulaVariable");
      const label = document.querySelector("#consultingFormulaVariableLabel");
      const result = document.querySelector("#consultingFormulaResult");
      if (!input || !result) return;
      input.disabled = !event.target.value;
      input.value = "";
      label.textContent = event.target.value ? `${option.dataset.variable} の値` : "式の変数";
      result.textContent = event.target.value ? "変数を入力してください。" : "補正式を選ぶと自動計算します。";
      delete result.dataset.factor;
    });
    $("consultingConditionFields").addEventListener("input", (event) => {
      if (event.target.id !== "consultingFormulaVariable") return;
      const select = document.querySelector("#consultingFormulaModel");
      const option = select?.selectedOptions[0];
      const result = document.querySelector("#consultingFormulaResult");
      const value = Number(event.target.value);
      if (!option || !result || !Number.isFinite(value) || value < 0) return;
      const raw = Number(option.dataset.a) * value + Number(option.dataset.b);
      const factor = option.dataset.percent === "1" ? raw / 100 : raw;
      result.dataset.factor = String(factor);
      result.textContent = `${option.textContent}、${option.dataset.variable}=${value} → ${engine.roundHalfUp(factor, 6)}倍`;
    });
    $("consultingQuantityFields").addEventListener("input", updatePresetAddState);
    $("consultingQuantityFields").addEventListener("change", updatePresetAddState);
    $("consultingConditionFields").addEventListener("input", updatePresetAddState);
    $("consultingConditionFields").addEventListener("change", updatePresetAddState);
    $("consultingFiscalYear").addEventListener("change", (event) => {
      const year = Number(event.target.value);
      if (!app.setUnifiedFiscalYear?.(year)) {
        event.target.value = state().fiscalYear;
        app.notify("選択年度の全国標準単価セットがありません");
      }
    });
    document.addEventListener("ezsekisan:fiscalyearchange", () => renderAll());
    $("consultingJurisdictionSelect").addEventListener("change", (event) => {
      app.getEstimate().submissionJurisdictionCode = event.target.value;
      $("jurisdictionSelect").value = event.target.value;
      app.saveDraft();
      document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
      app.notify(event.target.value ? `見積提出先を${app.getSubmissionJurisdictionName()}に設定しました（単価は全国標準のままです）` : "見積提出先を未設定にしました");
    });
    $("consultingProjectName").addEventListener("input", (event) => { app.getEstimate().projectName = event.target.value; $("projectName").value = event.target.value; app.saveDraft(); });
    $("projectName").addEventListener("input", () => { $("consultingProjectName").value = $("projectName").value; });
    $("consultingEstimateDate").addEventListener("change", (event) => {
      $("estimateDate").value = event.target.value;
      $("estimateDate").dispatchEvent(new Event("input"));
    });
    $("estimateDate").addEventListener("change", () => { $("consultingEstimateDate").value = $("estimateDate").value; });
    $("consultingProjectMemo").addEventListener("input", (event) => { app.getEstimate().memo = event.target.value; $("projectMemo").value = event.target.value; app.saveDraft(); });
    $("projectMemo").addEventListener("input", () => { $("consultingProjectMemo").value = $("projectMemo").value; });
    $("addConsultingLineButton").addEventListener("click", addLine);
    $("addConsultingPresetButton").addEventListener("click", addPreset);
    $("consultingAdditionalUnit").addEventListener("change", () => configureDomainInput($("consultingAdditionalUnit"), $("consultingAdditionalQuantity"), $("consultingAdditionalQuantityRule")));
    $("consultingAdditionalQuantity").addEventListener("input", (event) => {
      const domain = engine.inputDomainForUnit($("consultingAdditionalUnit").value);
      enforceDecimalInput(event.target, domain.decimals, (value) => domain.integer ? Math.max(0, Math.floor(Number(value) || 0)) : engine.roundHalfUp(Math.max(0, Number(value) || 0), domain.decimals), true);
    });
    $("addConsultingAdditionalCost").addEventListener("click", addAdditionalCost);
    $("consultingAdditionalCostBody").addEventListener("click", (event) => {
      const button = event.target.closest(".delete-additional-cost, .edit-additional-cost");
      if (!button) return;
      const row = button.closest("tr[data-additional-cost]");
      const entry = state().additionalCosts.find((item) => item.id === row?.dataset.additionalCost);
      if (!entry) return;
      if (button.classList.contains("edit-additional-cost")) return editAdditionalCost(entry);
      if (editingCostId === entry.id) finishCostEdit();
      state().additionalCosts = state().additionalCosts.filter((entry) => entry.id !== row?.dataset.additionalCost);
      updateAndRender();
    });
    document.querySelectorAll(".consulting-cost").forEach((input) => {
      input.addEventListener("input", () => {
        if (!input.checkValidity() || !Number.isSafeInteger(Number(input.value))) return;
        state().costs[input.dataset.cost] = Number(input.value);
        updateAndRender();
      });
      input.addEventListener("change", () => {
        if (input.checkValidity() && Number.isSafeInteger(Number(input.value))) return;
        input.value = state().costs[input.dataset.cost] || "";
        app.notify("費用は0円以上の整数で入力してください。前の金額を維持しました。");
      });
    });
    $("consultingElectronicMode").addEventListener("change", (event) => { state().options.electronicMode = event.target.value; updateAndRender(); });
    $("geologySafetyFields").addEventListener("input", (event) => {
      const key = event.target.dataset.safety;
      if (!key) return;
      const current = state();
      current.options.geologySafety = { ...current.options.geologySafety, [key]: event.target.value };
      if (key === "mode") renderGeologySafety();
      updateAndRender();
    });
    $("softGroundElectronic").addEventListener("change", (event) => { state().options.softGroundElectronic = event.target.checked; updateAndRender(); });
    $("consultingComputerUseManual")?.addEventListener("change", (event) => { state().options.computerUseManual = event.target.checked; updateAndRender(); });
    $("consultingIncludeSurvey").addEventListener("change", (event) => { state().options.includeSurvey = event.target.checked; updateAndRender(); });
    $("consultingAdjustBusinessPrice").addEventListener("change", (event) => { state().options.adjustBusinessPrice = event.target.checked; updateAndRender(); });
    $("consultingTaxRate").addEventListener("input", ({ target }) => {
      if (!target.value || !target.checkValidity()) return;
      state().options.taxRate = Number(target.value) / 100;
      updateAndRender();
    });
    $("consultingTaxRate").addEventListener("change", ({ target }) => {
      if (target.value && target.checkValidity()) return;
      target.value = Number((state().options.taxRate * 100).toFixed(1));
      app.notify("消費税率は0～100%を小数第1位までで入力してください。前の税率を維持しました。");
    });
    $("consultingLineBody").addEventListener("change", (event) => {
      const row = event.target.closest("tr[data-consulting-line]");
      const line = state().lines.find((entry) => entry.id === row?.dataset.consultingLine);
      if (line && event.target.classList.contains("consulting-line-role")) line.role = event.target.value;
      if (line && event.target.classList.contains("consulting-line-days")) line.days = event.target.value === "" ? null : engine.normalizeDays(event.target.value);
      if (line && (event.target.classList.contains("consulting-line-role") || event.target.classList.contains("consulting-line-days"))) line.inputPending = !line.role || !(Number(line.days) > 0);
      updateAndRender();
    });
    $("consultingLineBody").addEventListener("input", (event) => {
      if (!event.target.classList.contains("consulting-line-days")) return;
      const row = event.target.closest("tr[data-consulting-line]");
      const line = state().lines.find((entry) => entry.id === row?.dataset.consultingLine);
      const days = event.target.value === "" ? null : enforceDecimalInput(event.target, 3, engine.normalizeDays, true);
      if (line) {
        line.days = days;
        line.inputPending = !line.role || !(Number(days) > 0);
        renderSummary(currentResult());
        app.saveDraft();
      }
    });
    $("consultingLineBody").addEventListener("click", (event) => {
      const completeButton = event.target.closest(".complete-consulting-preset, .edit-consulting-preset");
      if (completeButton) {
        const row = completeButton.closest("tr[data-consulting-line]");
        completeImportedPreset(row?.dataset.consultingLine || "");
        return;
      }
      const button = event.target.closest(".delete-consulting-line");
      if (!button) return;
      const row = button.closest("tr[data-consulting-line]");
      const source = state().lines.find((line) => line.id === row.dataset.consultingLine);
      if (!source) return;
      const resetEditor = state().lines.some((line) => sameGroup(source, line) && (line.id === editingPresetLineId || line.id === pendingPresetLineId));
      state().lines = state().lines.filter((line) => !sameGroup(source, line));
      if (resetEditor) renderPresetRule();
      updateAndRender();
    });
    $("consultingPrintButton").addEventListener("click", printCombined);
    document.addEventListener("ezsekisan:projectchanged", () => {
      editingPresetLineId = pendingPresetLineId = "";
      recentlyImportedConsultingLineIds.clear();
      $("consultingDays").value = "";
      finishCostEdit();
      renderAll(true);
    });
    document.addEventListener("ezsekisan:estimatechange", () => renderAll());
    document.addEventListener("ezsekisan:businessscope", (event) => {
      if (!["design", "planning", "geology"].includes(event.detail?.scope)) return;
      const scopeChanged = activeConsultingScope !== event.detail.scope;
      if (scopeChanged) $("consultingDays").value = "";
      activeConsultingScope = event.detail.scope;
      renderAll(scopeChanged);
    });
    document.addEventListener("ezsekisan:consultingimport", (event) => importCandidates(event.detail || {}));
    window.addEventListener("afterprint", () => { delete $("printDocument").dataset.mode; });
  }

  window.EzSekisanConsulting = {
    getResult: currentResult,
    getIssues: () => validationIssues(currentResult()),
    getExcludedIssues: exclusionIssues,
    renderCombinedReport: () => renderPrintDocument(currentResult())
  };
  bindEvents();
  renderAll();
  if (new URLSearchParams(location.search).get("__qa_report") === "consulting") {
    const current = state();
    current.lines = [
      { id: "qa-design", serviceType: "design", taskName: "道路詳細設計・匿名QA", role: "designLead", days: 1.25, verifiedSource: true },
      { id: "qa-planning", serviceType: "planning", taskName: "調査計画・匿名QA", role: "designEngineerA", days: 0.75, verifiedSource: true },
      { id: "qa-geology", serviceType: "geologyGeneral", taskName: "地質一般・匿名QA", role: "geologyEngineer", days: 1, verifiedSource: true }
    ];
    current.additionalCosts = [{ id: "qa-market", category: "market", costBucket: "geologyDirectNonLabor", name: "機械ボーリング・匿名QA", quantity: 12.5, unit: "m", unitPrice: 15000, source: "匿名見積書QA", sourceDate: "2026-08-24" }];
    app.getEstimate().projectName = "匿名化・設計調査地質QA業務";
    renderAll();
    renderPrintDocument(currentResult());
  }
})();
