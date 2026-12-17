(function () {
  "use strict";

  const app = window.EzSekisanApp;
  const reader = window.DocumentReader;
  const analyzer = window.DocumentImportEngine;
  const consultingMaster = window.CONSULTING_MASTER;
  const consultingEngine = window.ConsultingEngine;
  const consultingConditionRules = window.CONSULTING_CONDITION_RULES || { rules: [] };
  const consultingRulePack = window.CONSULTING_RULE_PACK || { rules: [], families: [] };
  const workCatalog = window.CONSULTING_WORK_CATALOG || { serviceIdsByScope: {}, keywordDefinitions: {} };
  if (!app || !reader || !analyzer || !consultingMaster || !consultingEngine) return;

  const $ = (id) => document.getElementById(id);
  const h = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  const confidenceLabel = (value) => value === "high" ? "確信度：高" : value === "medium" ? "確信度：要確認" : "確信度：低";
  const methodLabel = (value) => value === "ocr" ? "OCR" : "PDF文字抽出";
  const quantityFormat = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 6 });
  let currentAnalysis = null;
  let currentFileName = "";
  const clickLineTargets = new Map();
  const clickLines = new Map();
  const clickButtons = new Map();
  const editablePdfTargets = new Map();
  const draggedPdfLines = new Set();
  const pdfLineRowIds = new Map();
  const manualSourceLineIds = new Set();
  let currentManualLineId = "";
  let manualItemLineId = "";
  let manualQuantityLineId = "";
  let manualUnitLineId = "";
  let manualConsultingTaskLineId = "";
  let manualConsultingRoleLineId = "";
  let manualConsultingDaysLineId = "";
  let manualCandidateSequence = 0;
  let currentEditingTarget = null;
  let pendingCandidateChoice = null;
  let running = false;
  let importGeneration = 0;
  const PDF_LINE_DRAG_TYPE = "application/x-ezsekisan-pdf-line";
  let pointerPdfDrag = null;
  let suppressPdfClickLineId = "";
  const consultingServiceIdsByKind = Object.fromEntries(Object.entries(workCatalog.serviceIdsByScope).map(([kind, ids]) => [kind, new Set(ids)]));
  const activeManualKeywords = { design: "all", survey: "all", planning: "all", geology: "all" };
  const manualKindHeadings = {
    design: "PDFから設計業務の作業項目を入れる",
    survey: "PDFから測量業務の項目・数量・単位を入れる",
    planning: "PDFから調査・計画業務の作業項目を入れる",
    geology: "PDFから地質業務の作業項目を入れる"
  };

  function activeMaster() { return app.getActiveSurveyMaster(); }
  function serviceById(id) { return consultingMaster.serviceTypes.find((entry) => entry.id === id) || consultingMaster.serviceTypes[0]; }
  function rolesFor(serviceType) { return consultingMaster.roleGroups[serviceById(serviceType).roleGroup] || []; }
  function isSurveyBusinessKind(kind) { return kind === "survey"; }
  function isConsultingBusinessKind(kind) { return ["design", "planning", "geology"].includes(kind); }
  function surveyItemsForKind(kind = "") {
    if (!isSurveyBusinessKind(kind)) return activeMaster().workItems;
    return surveyItemsForManualKeyword(app.getSurveyItemsForScope("survey", activeMaster()), kind);
  }
  function businessKindForSurveyItem(item) {
    return item ? "survey" : "survey";
  }
  function businessKindForService(serviceType) {
    if (consultingServiceIdsByKind.geology.has(serviceType)) return "geology";
    return serviceType === "planning" ? "planning" : "design";
  }

  function currentConsultingYear() {
    return Number(app.getEstimate()?.consulting?.fiscalYear || activeMaster()?.fiscalYear || 2026);
  }

  function manualWorkflowState() {
    return app.getWorkflowState().documentImport;
  }

  function rememberManualWorkflow() {
    const workflow = manualWorkflowState();
    const kind = $("pdfManualKind").value || workflow.kind || "survey";
    workflow.kind = kind;
    workflow.keywords = Object.assign(workflow.keywords || {}, activeManualKeywords);
    if (kind === "survey") {
      workflow.surveyRegulationGroup = $("pdfManualSurveyRegulationGroup").value || "";
      workflow.surveyCategory = $("pdfManualSurveyCategory").value || "";
    } else if (isConsultingBusinessKind(kind)) {
      workflow.consultingGroups = workflow.consultingGroups || {};
      workflow.consultingGroups[kind] = $("pdfManualConsultingRuleGroup").value || "";
    }
    app.saveDraft();
  }

  function keywordMatchesCode(definition, code, definitions) {
    if (!definition || definition.id === "all") return true;
    if (definition.fallback) return !definitions.some((entry) => entry.id !== "all" && !entry.fallback && entry.prefixes.some((prefix) => code.startsWith(prefix)));
    return definition.prefixes.some((prefix) => code.startsWith(prefix));
  }

  // The shared pack already includes the year-specific notes and market-rate
  // tasks. Index it once per fiscal year, not on every drag or input event.
  const consultingCatalogs = new Map();
  function consultingCatalog() {
    const year = currentConsultingYear();
    if (consultingCatalogs.has(year)) return consultingCatalogs.get(year);
    const byId = new Map();
    const families = new Map((consultingRulePack.families || [])
      .filter((family) => Number(family.fiscalYear) === year)
      .map((family) => [family.serviceType + "/" + family.familyCode, family]));
    for (const rule of consultingRulePack.rules || []) {
      if (Number(rule.fiscalYear) !== year) continue;
      const family = families.get(rule.serviceType + "/" + rule.familyCode);
      const condition = consultingEngine.findConditionRule(rule, consultingConditionRules, year);
      const coverage = consultingEngine.classifyPresetCoverage(rule, condition, family);
      if (!coverage.canCalculate && coverage.status !== "incomplete-rule") continue;
      byId.set(rule.id, { ...rule, coverage, familyTitle: family?.title });
    }
    consultingCatalogs.set(year, byId);
    return byId;
  }

  function consultingRulesForKind(kind = $("pdfManualKind")?.value || "design", applyKeyword = true) {
    const allowed = consultingServiceIdsByKind[kind];
    if (!allowed) return [];
    const definitions = workCatalog.keywordDefinitions[kind] || [];
    const selected = applyKeyword && definitions.find((entry) => entry.id === activeManualKeywords[kind]);
    return [...consultingCatalog().values()].filter((rule) => allowed.has(rule.serviceType)
      && keywordMatchesCode(selected, String(rule.familyCode || ""), definitions));
  }

  function consultingRuleForCandidate(candidate) {
    if (candidate?.referenceRuleId) {
      const rule = consultingCatalog().get(candidate.referenceRuleId);
      return rule?.serviceType === candidate.serviceType ? rule : null;
    }
    // Free-text OCR rows are suggestions only. Never infer a manual or
    // market-rate task from a role/day count, even when the label is unique.
    const kind = businessKindForService(candidate?.serviceType);
    const { rule } = analyzer.matchConsultingTasks(candidate?.taskName, consultingRulesForKind(kind, false));
    return rule?.serviceType === candidate?.serviceType && rule?.coverage.canCalculate
      && rule.coverage.status !== "market-rate-input" ? rule : null;
  }

  function consultingEntryMode(rule) {
    if (rule?.coverage.status === "incomplete-rule") return { label: "人工入力", inputs: "職種別の人工・算出根拠", status: "人工未入力" };
    if (rule?.coverage.status === "market-rate-input") return { label: "市場単価", inputs: "数量・市場単価・根拠", status: "数量・単価未入力" };
    return { label: "標準歩掛", inputs: "数量・適用条件", status: "数量・条件未入力" };
  }

  function consultingServiceLabel(rule) {
    return rule.serviceType === "geologyAnalysis" ? "地質解析" : rule.serviceType === "geologyGeneral" ? "地質一般" : "";
  }

  function consultingOptionLabel(rule) {
    const mode = consultingEntryMode(rule);
    const qualifier = rule.familyCode === "3-4" ? consultingServiceLabel(rule) : "";
    const prefix = mode.label === "標準歩掛" ? "" : "【" + mode.label + "】";
    return prefix + (qualifier ? qualifier + " " : "") + [rule.label, rule.standardUnit].filter(Boolean).join("｜");
  }

  function surveyItemsForManualKeyword(items, kind = "survey") {
    if (kind !== "survey") return items;
    const definitions = app.getSurveyKeywordDefinitions?.() || [];
    const selected = definitions.find((entry) => entry.id === activeManualKeywords.survey) || definitions[0];
    return !selected || selected.id === "all" ? items : items.filter((item) => selected.categories.includes(item.category));
  }

  function updateProgress(status) {
    $("documentImportProgress").hidden = false;
    $("documentImportStatus").textContent = status.message || "解析しています…";
    const percent = status.progress == null ? 12 : Math.max(0, Math.min(100, Math.round(status.progress * 100)));
    $("documentImportProgressBar").style.width = `${percent}%`;
  }

  function surveyOptions(selectedCode, includeBlank = false, category = "", kind = "", regulationGroupId = "") {
    const blank = includeBlank ? '<option value="">測量項目を選択してください</option>' : "";
    return blank + surveyItemsForKind(kind).filter((item) => {
      const group = app.getSurveyRegulationGroup(item);
      return (!regulationGroupId || group?.id === regulationGroupId) && (!category || item.category === category);
    }).map((item) => `<option value="${h(item.code)}" ${item.code === selectedCode ? "selected" : ""}>${h(item.code)}｜${h(item.name)}</option>`).join("");
  }

  function surveyRegulationGroupOptions(selectedGroup = "", kind = "") {
    const items = surveyItemsForKind(kind);
    return '<option value="">すべての作業規程分類</option>' + app.getSurveyRegulationGroups().filter((group) => items.some((item) => group.categories.includes(item.category))).map((group) => `<option value="${h(group.id)}" ${group.id === selectedGroup ? "selected" : ""}>${h(group.label)}</option>`).join("");
  }

  function surveyCategoryOptions(selectedCategory = "", kind = "", regulationGroupId = "") {
    const categories = [...new Set(surveyItemsForKind(kind).filter((item) => !regulationGroupId || app.getSurveyRegulationGroup(item)?.id === regulationGroupId).map((item) => item.category).filter(Boolean))];
    return '<option value="">すべての作業区分</option>' + categories.map((category) => `<option value="${h(category)}" ${category === selectedCategory ? "selected" : ""}>${h(category)}</option>`).join("");
  }

  function renderManualKeywords() {
    const kind = $("pdfManualKind").value;
    const filter = $("pdfManualKeywordFilter");
    filter.hidden = false;
    if (filter.hidden) { $("pdfManualKeywordList").innerHTML = ""; return; }
    let definitions;
    let allEntries;
    let countFor;
    if (kind === "survey") {
      definitions = app.getSurveyKeywordDefinitions?.() || [];
      allEntries = app.getSurveyItemsForScope("survey", activeMaster());
      countFor = (definition) => definition.id === "all" ? allEntries.length : allEntries.filter((item) => definition.categories.includes(item.category)).length;
    } else {
      definitions = workCatalog.keywordDefinitions[kind] || [];
      allEntries = consultingRulesForKind(kind, false);
      countFor = (definition) => definition.id === "all" ? allEntries.length : allEntries.filter((rule) => keywordMatchesCode(definition, String(rule.familyCode || ""), definitions)).length;
    }
    const available = definitions.filter((definition) => definition.id === "all" || countFor(definition) > 0);
    if (!available.some((definition) => definition.id === activeManualKeywords[kind])) activeManualKeywords[kind] = "all";
    $("pdfManualKeywordList").innerHTML = available.map((definition) => `<button class="work-keyword-button" type="button" data-pdf-manual-keyword="${h(definition.id)}" aria-pressed="${definition.id === activeManualKeywords[kind]}">${h(definition.label)}<small>${countFor(definition)}</small></button>`).join("");
  }

  function populateManualSurveyItems() {
    const kind = $("pdfManualKind").value;
    const regulationGroupId = $("pdfManualSurveyRegulationGroup").value;
    const category = $("pdfManualSurveyCategory").value;
    const previous = $("pdfManualSurveyCode").value;
    $("pdfManualSurveyCode").innerHTML = surveyOptions(previous, true, category, kind, regulationGroupId);
    if (![...$("pdfManualSurveyCode").options].some((option) => option.value === previous)) $("pdfManualSurveyCode").value = "";
    updateManualSurveyRule();
    updateManualAddButtonState();
    updatePdfRowStatuses();
  }

  function populateManualSurveyCategories() {
    const kind = $("pdfManualKind").value;
    const groupId = $("pdfManualSurveyRegulationGroup").value;
    const previous = $("pdfManualSurveyCategory").value;
    $("pdfManualSurveyCategory").innerHTML = surveyCategoryOptions(previous, kind, groupId);
    if (![...$("pdfManualSurveyCategory").options].some((option) => option.value === previous)) $("pdfManualSurveyCategory").value = "";
    populateManualSurveyItems();
  }

  function serviceOptions(selectedId, kind = "") {
    const allowed = consultingServiceIdsByKind[kind];
    return consultingMaster.serviceTypes.filter((service) => !allowed || allowed.has(service.id)).map((service) => `<option value="${h(service.id)}" ${service.id === selectedId ? "selected" : ""}>${h(service.name)}</option>`).join("");
  }

  function roleOptions(serviceType, selectedId) {
    const roles = rolesFor(serviceType);
    const valid = roles.some((role) => role.id === selectedId) ? selectedId : roles[0]?.id;
    return roles.map((role) => `<option value="${h(role.id)}" ${role.id === valid ? "selected" : ""}>${h(role.name)}</option>`).join("");
  }

  function manualRoleOptions(serviceType, selectedId = "") {
    const roles = serviceType ? rolesFor(serviceType) : [];
    return '<option value="">職種を選択してください</option>' + roles.map((role) => `<option value="${h(role.id)}" ${role.id === selectedId ? "selected" : ""}>${h(role.name)}</option>`).join("");
  }

  function consultingFamilyLabel(rule) {
    if (rule.id.startsWith("design-note-")) return "共通｜生産性向上設計留意書";
    const kind = businessKindForService(rule.serviceType);
    const keyword = (workCatalog.keywordDefinitions[kind] || []).find((entry) => entry.prefixes.some((prefix) => rule.familyCode?.startsWith(prefix)));
    return [rule.familyCode, rule.familyTitle || keyword?.label || "積算基準項目"].filter(Boolean).join("｜");
  }

  function selectedManualConsultingRule() {
    const id = $("pdfManualConsultingTaskTemplate").value;
    const rule = id && consultingCatalog().get(id);
    return rule && consultingServiceIdsByKind[$("pdfManualKind").value]?.has(rule.serviceType) ? rule : null;
  }

  function syncManualConsultingRule() {
    const rule = selectedManualConsultingRule();
    const note = $("pdfManualConsultingFields").querySelector(".field-note");
    const mode = consultingEntryMode(rule);
    if (note) note.textContent = rule
      ? consultingOptionLabel(rule) + "。追加後、" + mode.inputs + "を入力するまで計算対象外です。"
      : "作業項目だけを続けて反映待ちへ追加できます。必要な数量や人工、単価の根拠は各業務画面で入力します。";
    if (!rule) {
      $("pdfManualConsultingService").innerHTML = "";
      $("pdfManualConsultingTask").value = "";
      $("pdfManualConsultingRole").innerHTML = manualRoleOptions("");
      updateManualAddButtonState();
      return;
    }
    const kind = $("pdfManualKind").value;
    $("pdfManualConsultingService").innerHTML = serviceOptions(rule.serviceType, kind);
    $("pdfManualConsultingService").value = rule.serviceType;
    $("pdfManualConsultingTask").value = rule.label;
    updateManualConsultingRoles();
    updateManualAddButtonState();
  }

  function clearManualInputValues() {
    $("pdfManualSurveyCode").value = "";
    $("pdfManualSurveyQuantity").value = "";
    $("pdfManualSurveySourceUnit").value = "";
    updateManualSurveyRule();
    $("pdfManualConsultingTaskTemplate").value = "";
    $("pdfManualConsultingTask").value = "";
    $("pdfManualConsultingRole").value = "";
    $("pdfManualConsultingDays").value = "";
    syncManualConsultingRule();
  }

  function quantityFromLine(text) {
    return analyzer.splitSurveyQuantityUnit(text, null).quantityText;
  }

  function checkedQuantity(converted, item) {
    if (!converted?.compatible || !(converted.quantity > 0)) return null;
    const rule = window.SekisanEngine.quantityRule(item, activeMaster());
    if ((rule.integer && !Number.isSafeInteger(converted.quantity)) || converted.quantity < rule.min) return null;
    const quantity = window.SekisanEngine.normalizeQuantity(converted.quantity, item, activeMaster());
    return quantity > 0 && quantity === converted.quantity ? quantity : null;
  }

  function enforceDecimalInput(input, decimals, normalizer) {
    if (!input || input.value === "") return null;
    const raw = input.value;
    if (["e", "E", "+", "-"].some((token) => raw.includes(token))) {
      input.value = "";
      app.notify(`0以上、小数第${decimals}位までで入力してください`);
      return null;
    }
    const fraction = raw.split(".")[1] || "";
    const value = normalizer(raw);
    if (fraction.length > decimals) {
      input.value = String(value);
      app.notify(decimals ? `小数第${decimals}位までに補正しました` : "整数に補正しました");
    }
    return value;
  }

  function closeManualMapper() {
    currentManualLineId = "";
    manualItemLineId = "";
    manualQuantityLineId = "";
    manualUnitLineId = "";
    manualConsultingTaskLineId = "";
    manualConsultingRoleLineId = "";
    manualConsultingDaysLineId = "";
    manualSourceLineIds.clear();
    currentEditingTarget = null;
    $("pdfManualKind").disabled = false;
    $("pdfManualHeadingText").textContent = "この行の反映先を指定";
    $("addPdfManualCandidateButton").textContent = "反映待ちへ追加";
    if ($("pdfClickWorkbench").hidden) $("pdfManualMapper").hidden = true;
    else showEmptyManualMapper();
    updatePdfClickSelection();
  }

  function updateManualAddButtonState() {
    const kind = $("pdfManualKind").value;
    const ready = isSurveyBusinessKind(kind)
      ? Boolean($("pdfManualSurveyCode").value)
      : isConsultingBusinessKind(kind)
        ? Boolean(selectedManualConsultingRule())
        : false;
    const button = $("addPdfManualCandidateButton");
    const hint = $("pdfManualAddHint");
    button.disabled = !ready;
    button.classList.toggle("is-ready", ready);
    if (!currentEditingTarget) button.textContent = ready && (isSurveyBusinessKind(kind) || isConsultingBusinessKind(kind)) ? "この作業項目を反映待ちへ追加" : "反映待ちへ追加";
    hint.classList.toggle("is-ready", ready);
    hint.textContent = ready
      ? isSurveyBusinessKind(kind)
        ? "作業項目だけでも追加できます。数量・単位は積算画面で後から入力できます。"
        : isConsultingBusinessKind(kind)
          ? "作業項目だけでも追加できます。数量・適用条件は各業務画面で後から入力できます。"
          : ""
      : isSurveyBusinessKind(kind)
        ? "作業項目を選ぶと、数量・単位が未入力でも反映待ちへ追加できます。"
        : isConsultingBusinessKind(kind)
          ? "作業項目を選ぶと、数量・適用条件が未入力でも反映待ちへ追加できます。"
          : "";
  }

  function updateManualSurveyConversion() {
    const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
    const conversion = $("pdfManualSurveyConversion");
    if (!item) {
      conversion.hidden = true;
      conversion.textContent = "";
      updateManualAddButtonState();
      return null;
    }
    if ($("pdfManualSurveyQuantity").value === "" || !$("pdfManualSurveySourceUnit").value) {
      conversion.hidden = true;
      conversion.textContent = "";
      updateManualAddButtonState();
      return null;
    }
    const converted = analyzer.convertSurveyQuantity($("pdfManualSurveyQuantity").value, $("pdfManualSurveySourceUnit").value, item);
    conversion.hidden = false;
    if (!converted.compatible) {
      conversion.textContent = `${converted.sourceUnitLabel.replace("（固定換算なし）", "")}から${item.unit}への全国共通換算はありません。PDFの項目に対応する同じ単位の積算項目を選んでください。`;
      return converted;
    }
    const raw = quantityFormat.format(converted.rawQuantity);
    const quantity = checkedQuantity(converted, item);
    if (quantity === null) {
      conversion.textContent = "数量が0以下、または換算後の桁数が規定外です。数量未入力として追加します。";
      return converted;
    }
    const result = quantityFormat.format(quantity);
    conversion.textContent = converted.factor === 1
      ? `${raw}${converted.sourceUnitLabel} ＝ ${result}${item.unit}（積算へ反映）`
      : `${raw} × ${converted.sourceUnitLabel} ＝ ${result}${item.unit}（積算へ反映）`;
    updateManualAddButtonState();
    return converted;
  }

  function updateManualSurveyRule(preferredUnitId = "") {
    const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
    if (!item) {
      $("pdfManualSurveySourceUnit").innerHTML = '<option value="">単位を選択してください</option>';
      $("pdfManualSurveyConversion").hidden = true;
      $("pdfManualSurveyConversion").textContent = "";
      $("pdfManualSurveyRule").textContent = "";
      return;
    }
    const rule = window.SekisanEngine.quantityRule(item, activeMaster());
    const options = analyzer.surveyUnitOptions(item);
    const previous = preferredUnitId || $("pdfManualSurveySourceUnit").value;
    const selected = options.some((option) => option.id === previous) ? previous : "";
    const directOptions = options.filter((option) => !option.group);
    const groupedOptions = [...new Set(options.map((option) => option.group).filter(Boolean))].map((group) => `<optgroup label="${h(group)}">${options.filter((option) => option.group === group).map((option) => `<option value="${h(option.id)}" ${option.id === selected ? "selected" : ""}>${h(option.label)}</option>`).join("")}</optgroup>`).join("");
    $("pdfManualSurveySourceUnit").innerHTML = '<option value="">単位を選択してください</option>' + directOptions.map((option) => `<option value="${h(option.id)}" ${option.id === selected ? "selected" : ""}>${h(option.label)}</option>`).join("") + groupedOptions;
    const input = $("pdfManualSurveyQuantity");
    const selectedOption = options.find((option) => option.id === $("pdfManualSurveySourceUnit").value) || options.find((option) => option.id === "base") || options[0];
    if (selectedOption.compatible === false) {
      const sourceDomain = window.SekisanUnitCatalog?.inputDomain(selectedOption.id) || { min: 0.001, step: 0.001, integer: false };
      input.min = sourceDomain.min;
      input.step = sourceDomain.step;
      $("pdfManualSurveyRule").textContent = `${selectedOption.label.replace("（固定換算なし）", "")}は認識できますが、${item.unit}へ固定換算できません。同じ単位の積算項目を選んでください。`;
    } else {
      input.min = Math.max(0, rule.min / selectedOption.factor);
      input.step = Math.max(0.000001, rule.step / selectedOption.factor);
      $("pdfManualSurveyRule").textContent = `資料の数量を${selectedOption.label}で入力します。換算後の${item.unit}は${rule.integer ? "整数" : `小数第${rule.decimals}位まで`}で入力してください。`;
    }
    updateManualSurveyConversion();
  }

  function updateManualKind() {
    const kind = $("pdfManualKind").value;
    const surveyKind = isSurveyBusinessKind(kind);
    const consultingKind = isConsultingBusinessKind(kind);
    $("pdfManualSurveyFields").hidden = !surveyKind;
    $("pdfManualConsultingFields").hidden = !consultingKind;
    renderManualKeywords();
    if (!currentManualLineId && !currentEditingTarget) $("pdfManualHeadingText").textContent = manualKindHeadings[kind] || "PDFから積算項目を入れる";
    if (surveyKind) {
      const previousGroup = $("pdfManualSurveyRegulationGroup").value;
      $("pdfManualSurveyRegulationGroup").innerHTML = surveyRegulationGroupOptions(previousGroup, kind);
      if (![...$("pdfManualSurveyRegulationGroup").options].some((option) => option.value === previousGroup)) $("pdfManualSurveyRegulationGroup").value = "";
      const previousCategory = $("pdfManualSurveyCategory").value;
      $("pdfManualSurveyCategory").innerHTML = surveyCategoryOptions(previousCategory, kind, $("pdfManualSurveyRegulationGroup").value);
      if (![...$("pdfManualSurveyCategory").options].some((option) => option.value === previousCategory)) $("pdfManualSurveyCategory").value = "";
      populateManualSurveyItems();
    }
    if (consultingKind) updateManualConsultingServices();
    updateManualAddButtonState();
  }

  function restoreManualWorkflow() {
    const workflow = manualWorkflowState();
    Object.assign(activeManualKeywords, workflow.keywords || {});
    const kind = [...$("pdfManualKind").options].some((option) => option.value === workflow.kind) ? workflow.kind : "survey";
    $("pdfManualKind").value = kind;
    updateManualKind();
    if (kind === "survey") {
      const group = workflow.surveyRegulationGroup || "";
      if ([...$("pdfManualSurveyRegulationGroup").options].some((option) => option.value === group)) $("pdfManualSurveyRegulationGroup").value = group;
      populateManualSurveyCategories();
      const category = workflow.surveyCategory || "";
      if ([...$("pdfManualSurveyCategory").options].some((option) => option.value === category)) $("pdfManualSurveyCategory").value = category;
      populateManualSurveyItems();
    } else if (isConsultingBusinessKind(kind)) {
      const group = workflow.consultingGroups?.[kind] || "";
      if ([...$("pdfManualConsultingRuleGroup").options].some((option) => option.value === group)) {
        $("pdfManualConsultingRuleGroup").value = group;
        updateManualConsultingItemsForGroup();
      }
    }
  }

  function showEmptyManualMapper() {
    $("pdfManualKind").disabled = false;
    $("pdfManualHeadingText").textContent = "PDFから項目・数量・単位を入れる";
    $("addPdfManualCandidateButton").textContent = "反映待ちへ追加";
    $("addPdfManualCandidateButton").disabled = true;
    $("addPdfManualCandidateButton").classList.remove("is-ready");
    $("clearPdfManualLineSelectionButton").disabled = true;
    restoreManualWorkflow();
    clearManualInputValues();
    updateManualAddButtonState();
    $("pdfManualMapper").hidden = false;
  }

  function updateManualConsultingRoles() {
    const serviceType = $("pdfManualConsultingService").value;
    $("pdfManualConsultingRole").innerHTML = manualRoleOptions(serviceType, $("pdfManualConsultingRole").value);
  }

  function updateManualConsultingTasks(selectedRule = "") {
    const kind = $("pdfManualKind").value;
    const rules = consultingRulesForKind(kind);
    const preferred = rules.find((rule) => rule.id === selectedRule)
      || rules.find((rule) => rule.id === $("pdfManualConsultingTaskTemplate").value);
    const previousGroup = $("pdfManualConsultingRuleGroup").value;
    const preferredGroup = preferred?.familyCode || previousGroup;
    const groups = [...new Map(rules.map((rule) => [rule.familyCode, consultingFamilyLabel(rule)]))]
      .sort(([left], [right]) => String(left).localeCompare(String(right), "ja", { numeric: true }));
    $("pdfManualConsultingRuleGroup").innerHTML = groups.length
      ? groups.map(([code, label]) => `<option value="${h(code)}">${h(label)}</option>`).join("")
      : '<option value="">該当項目なし</option>';
    if (groups.some(([code]) => code === preferredGroup)) $("pdfManualConsultingRuleGroup").value = preferredGroup;
    updateManualConsultingItemsForGroup(preferred?.id || "");
  }

  function updateManualConsultingItemsForGroup(selectedRule = "") {
    const rules = consultingRulesForKind($("pdfManualKind").value);
    const group = $("pdfManualConsultingRuleGroup").value;
    const groupRules = rules.filter((rule) => rule.familyCode === group);
    const preferred = groupRules.find((rule) => rule.id === selectedRule);
    $("pdfManualConsultingTaskTemplate").innerHTML = groupRules.length
      ? '<option value="">作業項目を選択してください</option>' + groupRules.map((rule) => `<option value="${h(rule.id)}">${h(consultingOptionLabel(rule))}</option>`).join("")
      : '<option value="">該当項目なし</option>';
    if (preferred && groupRules.some((rule) => rule.id === preferred.id)) $("pdfManualConsultingTaskTemplate").value = preferred.id;
    syncManualConsultingRule();
  }

  function updateManualConsultingServices(selected = "") {
    updateManualConsultingTasks(selected);
  }

  function openManualMapper(lineId, options = {}) {
    const line = clickLines.get(lineId);
    if (!line) return;
    const preserve = options.preserve === true && !$("pdfManualMapper").hidden;
    if (!preserve) {
      currentEditingTarget = null;
      $("pdfManualKind").disabled = false;
      $("pdfManualHeadingText").textContent = "この行の反映先を指定";
      $("addPdfManualCandidateButton").textContent = "反映待ちへ追加";
      currentManualLineId = lineId;
      manualItemLineId = "";
      manualQuantityLineId = "";
      manualUnitLineId = "";
      manualConsultingTaskLineId = "";
      manualConsultingRoleLineId = "";
      manualConsultingDaysLineId = "";
      manualSourceLineIds.clear();
      manualSourceLineIds.add(lineId);
      const kind = $("pdfManualKind").value;
      $("pdfManualSurveyRegulationGroup").innerHTML = surveyRegulationGroupOptions("", isSurveyBusinessKind(kind) ? kind : "survey");
      $("pdfManualSurveyRegulationGroup").value = "";
      $("pdfManualSurveyCategory").innerHTML = surveyCategoryOptions("", isSurveyBusinessKind(kind) ? kind : "survey", "");
      $("pdfManualSurveyCategory").value = "";
      populateManualSurveyItems();
      updateManualKind();
      clearManualInputValues();
    } else {
      if (!currentManualLineId) currentManualLineId = lineId;
    }
    $("pdfManualMapper").hidden = false;
    updateManualAddButtonState();
    if (!currentEditingTarget) $("clearPdfManualLineSelectionButton").disabled = false;
    if (options.scroll !== false) $("pdfManualMapper").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function matchSurveyDrop(text) {
    const key = analyzer.compact(text);
    if (!key) return { category: "", item: null, matches: [] };
    const items = app.getSurveyItemsForScope("survey", activeMaster());
    const categories = [...new Set(items.map((item) => item.category).filter(Boolean))];
    const category = categories.find((value) => {
      const categoryKey = analyzer.compact(value);
      return key === categoryKey || (categoryKey.length >= 3 && key.includes(categoryKey));
    }) || "";
    const matches = items.filter((item) => {
      const nameKey = analyzer.compact(item.name);
      return key === analyzer.compact(item.code) || key === nameKey || (key.length >= 3 && nameKey.includes(key)) || (nameKey.length >= 5 && key.includes(nameKey));
    });
    const exacts = matches.filter((item) => analyzer.compact(item.name) === key || analyzer.compact(item.code) === key);
    const exact = exacts.length === 1 ? exacts[0] : null;
    return { category: exact?.category || (matches.length && matches.every((item) => item.category === matches[0].category) ? matches[0].category : category), item: exact || (matches.length === 1 ? matches[0] : null), matches };
  }

  function matchConsultingTaskDrop(text) {
    const kind = isConsultingBusinessKind($("pdfManualKind").value) ? $("pdfManualKind").value : "design";
    const result = analyzer.matchConsultingTasks(text, consultingRulesForKind(kind, false));
    // Retain all matching groups. A saved keyword can prioritize a choice,
    // but must never silently select a similarly named item in another group.
    if (result.matches.length > 1) {
      const group = $("pdfManualConsultingRuleGroup").value;
      const filtered = new Set(consultingRulesForKind(kind));
      const rank = (rule) => rule.familyCode === group ? 0 : filtered.has(rule) ? 1 : 2;
      result.matches.sort((a, b) => rank(a) - rank(b));
    }
    return result;
  }

  function matchConsultingRoleDrop(text) {
    const key = analyzer.compact(text);
    if (!selectedManualConsultingRule()) return null;
    const serviceType = $("pdfManualConsultingService").value;
    return rolesFor(serviceType).find((role) => {
      const roleKey = analyzer.compact(role.name);
      return key === roleKey || key.includes(roleKey) || roleKey.includes(key);
    }) || null;
  }

  function businessKindLabel(kind) {
    return ({ design: "設計業務", survey: "測量業務", planning: "調査・計画業務", geology: "地質業務" })[kind] || "積算項目";
  }

  function keywordForSurveyItem(item) {
    const definitions = app.getSurveyKeywordDefinitions?.() || [];
    return definitions.find((entry) => entry.id !== "all" && entry.categories?.includes(item.category))?.id || "all";
  }

  function keywordForConsultingRule(kind, rule) {
    const definitions = workCatalog.keywordDefinitions[kind] || [];
    return definitions.find((entry) => entry.id !== "all" && keywordMatchesCode(entry, String(rule.familyCode || ""), definitions))?.id || "all";
  }

  function candidateChoiceHtml(choice) {
    if (choice.type === "survey") {
      const item = choice.item;
      return '<button class="pdf-candidate-choice" type="button" role="option" data-pdf-candidate-choice="' + h(item.code) + '"><strong>' + h(item.name) + '</strong><small>' + h(item.code) + '／' + h(item.category) + '／単位：' + h(item.unit) + '</small><span class="pdf-candidate-choice-scope">測量業務</span></button>';
    }
    const rule = choice.rule;
    const label = consultingServiceLabel(rule) || businessKindLabel(choice.kind);
    return '<button class="pdf-candidate-choice" type="button" role="option" data-pdf-candidate-choice="' + h(rule.id) + '"><strong>' + h(rule.label) + '</strong><small>' + h(consultingFamilyLabel(rule)) + (rule.standardUnit ? "／" + h(rule.standardUnit) : "") + '</small><span class="pdf-candidate-choice-scope">' + h(label) + '／' + h(consultingEntryMode(rule).label) + '</span></button>';
  }

  function openPdfCandidateChoice(lineId, targetType, matches) {
    const line = clickLines.get(lineId);
    if (!line || matches.length < 2) return;
    const kind = targetType === "item" ? "survey" : $("pdfManualKind").value;
    const choices = targetType === "item"
      ? matches.map((item) => ({ type: "survey", kind: "survey", item }))
      : matches.map((rule) => ({ type: "consulting", kind, rule }));
    pendingCandidateChoice = { lineId, targetType, kind, choices };
    $("pdfCandidateChoiceSummary").textContent = "「" + line.text + "」に該当する候補が" + choices.length + "件あります";
    $("pdfCandidateChoiceList").innerHTML = choices.map(candidateChoiceHtml).join("");
    const dialog = $("pdfCandidateChoiceDialog");
    if (dialog.open) dialog.close();
    dialog.showModal();
    requestAnimationFrame(() => $("pdfCandidateChoiceList").querySelector("button")?.focus());
  }

  function closePdfCandidateChoice() {
    pendingCandidateChoice = null;
    if ($("pdfCandidateChoiceDialog").open) $("pdfCandidateChoiceDialog").close();
  }

  function selectDroppedSurveyItem(item) {
    activeManualKeywords.survey = keywordForSurveyItem(item);
    renderManualKeywords();
    $("pdfManualSurveyRegulationGroup").innerHTML = surveyRegulationGroupOptions(app.getSurveyRegulationGroup(item)?.id || "", "survey");
    populateManualSurveyCategories();
    $("pdfManualSurveyCategory").value = item.category;
    populateManualSurveyItems();
    $("pdfManualSurveyCode").value = item.code;
    updateManualSurveyRule();
  }

  function selectDroppedConsultingRule(kind, rule) {
    activeManualKeywords[kind] = keywordForConsultingRule(kind, rule);
    renderManualKeywords();
    updateManualConsultingTasks(rule.id);
  }

  function applyPdfCandidateChoice(candidateId) {
    const pending = pendingCandidateChoice;
    if (!pending) return;
    const selected = pending.choices.find((choice) => (choice.type === "survey" ? choice.item.code : choice.rule.id) === candidateId);
    if (!selected) return;
    if (selected.type === "survey") {
      const item = selected.item;
      selectDroppedSurveyItem(item);
      app.notify("候補「" + item.name + "」を入力欄へ反映しました");
    } else {
      const rule = selected.rule;
      selectDroppedConsultingRule(pending.kind, rule);
      app.notify("候補「" + rule.label + "」を入力欄へ反映しました");
    }
    manualSourceLineIds.add(pending.lineId);
    rememberManualWorkflow();
    closePdfCandidateChoice();
    updateManualAddButtonState();
    updatePdfClickSelection();
  }

  function applyDraggedPdfLine(lineId, targetType) {
    const line = clickLines.get(lineId);
    if (!line || currentAnalysis?.masterId !== activeMaster().id) return;
    const isItem = targetType === "item" || targetType === "consulting-task";
    if (isItem) {
      const existing = activeTargetForLine(lineId);
      if (existing && existing.item !== currentEditingTarget?.item) {
        if (existing.item.applied) app.notify("この行はすでに積算へ追加済みです");
        else openSelectedTargetEditor(existing);
        return;
      }
      if (!currentEditingTarget && (manualItemLineId || manualConsultingTaskLineId) && currentManualLineId !== lineId) {
        closeManualMapper();
      }
      if (currentEditingTarget) {
        if (pdfLineRowIds.get(currentManualLineId) !== pdfLineRowIds.get(lineId)) {
          manualQuantityLineId = manualUnitLineId = "";
          $("pdfManualSurveyQuantity").value = "";
          $("pdfManualSurveySourceUnit").value = "";
        }
        manualSourceLineIds.forEach((id) => {
          if (pdfLineRowIds.get(id) !== pdfLineRowIds.get(lineId)) manualSourceLineIds.delete(id);
        });
      }
    }
    const preserve = !$("pdfManualMapper").hidden;
    openManualMapper(lineId, { preserve, scroll: false });
    const consultingTarget = targetType.startsWith("consulting-");
    if (consultingTarget && !isConsultingBusinessKind($("pdfManualKind").value)) $("pdfManualKind").value = "design";
    if (!consultingTarget && !isSurveyBusinessKind($("pdfManualKind").value)) $("pdfManualKind").value = "survey";
    updateManualKind();
    let dragApplied = false;
    if (targetType === "consulting-task") {
      currentManualLineId = lineId;
      manualConsultingTaskLineId = lineId;
      $("pdfManualConsultingTaskTemplate").value = "";
      syncManualConsultingRule();
      const matched = matchConsultingTaskDrop(line.text);
      if (matched.rule) {
        selectDroppedConsultingRule($("pdfManualKind").value, matched.rule);
        dragApplied = true;
        app.notify(`作業項目「${matched.rule.label}」を選びました`);
      } else if (matched.matches.length > 1) {
        openPdfCandidateChoice(lineId, targetType, matched.matches);
      } else {
        app.notify("一致する作業項目を確定できません。キーワード、積算基準の作業区分、作業項目の順に選んでください");
      }
    } else if (targetType === "consulting-role") {
      manualConsultingRoleLineId = lineId;
      const matched = matchConsultingRoleDrop(line.text);
      if (matched) {
        $("pdfManualConsultingRole").value = matched.id;
        dragApplied = true;
        app.notify(`職種「${matched.name}」を選びました`);
      } else {
        app.notify("一致する職種を確定できません。PDF横（狭い画面では下）の緑枠で職種を選んでください");
      }
    } else if (targetType === "consulting-days") {
      manualConsultingDaysLineId = lineId;
      $("pdfManualConsultingDays").value = quantityFromLine(line.text);
      dragApplied = $("pdfManualConsultingDays").value !== "";
      app.notify(`人工「${line.text}」を緑枠の人工欄へ入れました`);
    } else if (targetType === "quantity") {
      if (manualQuantityLineId !== manualUnitLineId) manualSourceLineIds.delete(manualQuantityLineId);
      const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
      const parsed = analyzer.splitSurveyQuantityUnit(line.text, item);
      $("pdfManualSurveyQuantity").value = parsed.quantityText;
      dragApplied = $("pdfManualSurveyQuantity").value !== "";
      manualQuantityLineId = dragApplied ? lineId : "";
      if (parsed.unitId && item && dragApplied) {
        manualSourceLineIds.delete(manualUnitLineId);
        manualUnitLineId = lineId;
        updateManualSurveyRule(parsed.unitId);
      }
      updateManualSurveyConversion();
      app.notify(dragApplied ? "数量を入力しました" : "数量を読み取れません。数量の数字だけを選択してください");
    } else if (targetType === "unit") {
      if (manualUnitLineId !== manualQuantityLineId) manualSourceLineIds.delete(manualUnitLineId);
      manualUnitLineId = "";
      const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
      if (item) {
        const parsed = analyzer.splitSurveyQuantityUnit(line.text, item);
        if (parsed.unitId) {
          manualUnitLineId = lineId;
          updateManualSurveyRule(parsed.unitId);
          dragApplied = true;
          if (parsed.quantityText && (!$("pdfManualSurveyQuantity").value || manualQuantityLineId)) {
            manualSourceLineIds.delete(manualQuantityLineId);
            manualQuantityLineId = lineId;
            $("pdfManualSurveyQuantity").value = parsed.quantityText;
            updateManualSurveyConversion();
          }
          app.notify(`単位「${line.text}」を緑枠の単位欄へ入れました`);
        } else {
          $("pdfManualSurveySourceUnit").value = "";
          updateManualSurveyRule("");
          app.notify("単位を判定できません。PDF横（狭い画面では下）の緑枠で単位を選んでください");
        }
      } else {
        app.notify("先に積算する詳細項目を選んでください");
      }
    } else {
      currentManualLineId = lineId;
      manualItemLineId = lineId;
      $("pdfManualSurveyCode").value = "";
      $("pdfManualSurveySourceUnit").value = "";
      const matched = matchSurveyDrop(line.text);
      const group = app.getSurveyRegulationGroup(matched.item || matched.matches[0]);
      $("pdfManualSurveyRegulationGroup").value = group?.id || "";
      populateManualSurveyCategories();
      $("pdfManualSurveyCategory").value = matched.category || "";
      populateManualSurveyItems();
      if (matched.item) {
        selectDroppedSurveyItem(matched.item);
        dragApplied = true;
        app.notify(`項目「${matched.item.name}」を選びました`);
      } else if (matched.matches.length > 1) {
        openPdfCandidateChoice(lineId, targetType, matched.matches);
      } else {
        app.notify("一致する詳細項目を確定できません。PDF横（狭い画面では下）の緑枠で分類と詳細項目を選んでください");
      }
    }
    if (dragApplied) {
      manualSourceLineIds.add(lineId);
      if (isItem) rememberManualWorkflow();
    }
    updateManualAddButtonState();
    updatePdfClickSelection();
  }

  function finishPointerPdfDrag(event) {
    if (!pointerPdfDrag) return;
    const drag = pointerPdfDrag;
    pointerPdfDrag = null;
    document.querySelectorAll(".pdf-field-drop-target.drag-over").forEach((target) => target.classList.remove("drag-over"));
    const button = document.querySelector(`[data-pdf-line-id="${drag.lineId}"]`);
    if (button) button.dataset.dragging = "false";
    if (!drag.moved) return;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest?.("[data-pdf-drop-target]");
    if (!target) return;
    suppressPdfClickLineId = drag.lineId;
    setTimeout(() => { if (suppressPdfClickLineId === drag.lineId) suppressPdfClickLineId = ""; }, 0);
    event.preventDefault();
    applyDraggedPdfLine(drag.lineId, target.dataset.pdfDropTarget);
  }

  function candidateHtml(candidate) {
    const businessLabel = candidate.kind === "survey"
      ? "測量業務"
      : candidate.kind === "consulting" ? ({ design: "設計業務", planning: "調査・計画業務", geology: "地質業務" }[businessKindForService(candidate.serviceType)] || "設計業務") : "積上費用";
    const commonStart = `<article class="import-candidate" data-candidate-id="${h(candidate.id)}" data-kind="${h(candidate.kind)}" data-confidence="${h(candidate.confidence)}"><input class="import-candidate-select" type="checkbox" ${candidate.selected ? "checked" : ""} aria-label="この候補を取り込む"><div class="import-candidate-type"><strong>${h(businessLabel)}</strong><span>${h(methodLabel(candidate.method))}／p.${h(candidate.page)}</span></div>`;
    const source = `<div class="import-candidate-source"><q>${h(candidate.sourceText)}</q></div><span class="confidence-chip">${h(confidenceLabel(candidate.confidence))}</span></article>`;
    if (candidate.kind === "survey") {
      const item = activeMaster().workItems.find((entry) => entry.code === candidate.code) || activeMaster().workItems[0];
      const rule = window.SekisanEngine.quantityRule(item, activeMaster());
      return `${commonStart}<div class="import-candidate-editor"><select class="import-survey-code">${surveyOptions(item?.code)}</select><label class="mini-field">数量 <input class="import-survey-quantity" type="number" min="${h(rule.min)}" step="${h(rule.step)}" value="${h(candidate.quantity)}"><span class="import-survey-unit">${h(item?.unit || "")}</span></label></div>${source}`;
    }
    if (candidate.kind === "consulting") {
      return `${commonStart}<div class="import-candidate-editor consulting-editor"><select class="import-consulting-service">${serviceOptions(candidate.serviceType)}</select><input class="import-consulting-task" type="text" value="${h(candidate.taskName)}" aria-label="作業名"><select class="import-consulting-role">${roleOptions(candidate.serviceType, candidate.role)}</select><label class="mini-field">人工 <input class="import-consulting-days" type="number" min="0" step="0.001" value="${h(candidate.days)}"></label></div>${source}`;
    }
    return `${commonStart}<div class="import-candidate-editor"><input class="import-cost-label" type="text" value="${h(candidate.label)}" disabled><label class="mini-field">金額 <input class="import-cost-amount" type="number" min="0" step="1" value="${h(candidate.amount)}">円</label><input class="import-cost-key" type="hidden" value="${h(candidate.costKey)}"></div>${source}`;
  }

  function allClickTargets() {
    if (!currentAnalysis) return [];
    return currentAnalysis.candidates.map((item) => ({ type: "candidate", item }));
  }

  function lineTargets(pageNumber, line, rowCandidates) {
    const key = analyzer.compact(line.contextText || line.text);
    if (!key || line.segmentIndex > 0) return [];
    const matches = (rowCandidates.get(pageNumber + "/" + line.rowIndex) || []).filter(({ item }) =>
      analyzer.compact(item.sourceText) === key && item.confidence !== "low");
    return matches.length === 1 ? matches : [];
  }

  function activeTargetForLine(lineId) {
    const rowId = pdfLineRowIds.get(lineId);
    if (!rowId) return null;
    for (const [id, targets] of clickLineTargets) {
      if (pdfLineRowIds.get(id) !== rowId) continue;
      const active = targets.find(({ item }) => (item.selected || item.applied)
        && (!item.primaryLineId || pdfLineRowIds.get(item.primaryLineId) === rowId));
      if (active) return active;
    }
    return null;
  }

  function clickTargetLabel(target) {
    const item = target.item;
    if (item.kind === "survey") {
      if (item.inputPending) {
        const reason = !(item.sourceQuantity > 0) ? "数量未入力" : !item.sourceUnitId ? "単位未入力" : "数量・単位を要確認";
        return item.label + "：" + reason + "（計算対象外）";
      }
      const source = item.sourceQuantity != null && item.sourceUnitLabel ? `（資料：${item.sourceQuantity} × ${item.sourceUnitLabel}）` : "";
      return `${item.label}：${Number(item.quantity).toLocaleString("ja-JP", { maximumFractionDigits: 6 })}${item.unit}${source}`;
    }
    if (item.kind === "consulting") {
      if (item.inputPending) {
        const mode = item.entryMode || consultingEntryMode(consultingCatalog().get(item.referenceRuleId));
        return `${mode.label}｜${item.taskName}：${mode.inputs}未入力（計算対象外）`;
      }
      const roleName = rolesFor(item.serviceType).find((role) => role.id === item.role)?.name || item.role;
      return `${item.taskName}／${roleName}：${item.days}人日`;
    }
    return `${item.label}：${Number(item.amount || 0).toLocaleString("ja-JP")}円`;
  }

  function isEditableClickTarget(target) {
    return target.item.kind === "survey" || target.item.kind === "consulting";
  }

  function clickTargetBusinessLabel(target) {
    if (target.item.kind === "survey") return "測量";
    const kind = businessKindForService(target.item.serviceType);
    return consultingServiceLabel(target.item) || (kind === "planning" ? "調査・計画" : "設計");
  }

  function sourceLineIdsForTarget(target) {
    const lineIds = [];
    clickLineTargets.forEach((targets, lineId) => {
      if (targets.some((entry) => entry.type === target.type && entry.item === target.item)) lineIds.push(lineId);
    });
    return lineIds;
  }

  function openSelectedTargetEditor(target) {
    if (!isEditableClickTarget(target)) {
      app.notify("この費用項目は積算へ追加後、該当する業務画面で変更してください");
      return;
    }
    const lineIds = sourceLineIdsForTarget(target);
    const primaryLineId = target.item.primaryLineId || lineIds[0];
    if (primaryLineId && clickLines.has(primaryLineId)) openManualMapper(primaryLineId, { scroll: false });
    else closeManualMapper();
    currentEditingTarget = target;
    $("clearPdfManualLineSelectionButton").disabled = true;
    manualSourceLineIds.clear();
    lineIds.forEach((lineId) => manualSourceLineIds.add(lineId));
    $("pdfManualKind").disabled = true;
    $("pdfManualHeadingText").textContent = "追加した項目を変更";
    $("addPdfManualCandidateButton").textContent = "変更を保存";
    if (target.item.kind === "survey") {
      manualQuantityLineId = target.item.quantityLineId || "";
      manualUnitLineId = target.item.unitLineId || "";
      const selectedItem = activeMaster().workItems.find((entry) => entry.code === target.item.code);
      $("pdfManualKind").value = businessKindForSurveyItem(selectedItem);
      updateManualKind();
      if (selectedItem) selectDroppedSurveyItem(selectedItem);
      $("pdfManualSurveyQuantity").value = target.item.sourceQuantity ?? target.item.quantity ?? "";
      updateManualSurveyRule(target.item.sourceUnitId || "");
    } else {
      $("pdfManualKind").value = businessKindForService(target.item.serviceType);
      const rule = consultingRuleForCandidate(target.item);
      if (rule) selectDroppedConsultingRule($("pdfManualKind").value, rule);
      else updateManualConsultingServices();
      updateManualConsultingRoles();
      $("pdfManualConsultingRole").value = target.item.role;
      $("pdfManualConsultingDays").value = target.item.days;
    }
    updateManualKind();
    updatePdfClickSelection();
    $("pdfManualMapper").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function pdfPreviewRows(lines, pageNumber) {
    const rows = [];
    const lineRowIds = [];
    (lines || []).forEach((line, index) => {
      const top = Number(line.top) || 0;
      const height = Math.max(0.004, Number(line.height) || 0.01);
      const center = top + height / 2;
      const context = analyzer.compact(line.contextText || "");
      let row = Number.isInteger(line.rowIndex)
        ? rows.find((candidate) => candidate.sourceIndex === line.rowIndex)
        : rows.find((candidate) => Math.abs(candidate.center - center) <= Math.max(0.006, (candidate.height + height) * 0.42));
      if (!row) {
        row = { id: `p${pageNumber}-r${rows.length}`, context, center, height, left: Number(line.left) || 0, top, right: (Number(line.left) || 0) + (Number(line.width) || 0.01), bottom: top + height };
        row.sourceIndex = line.rowIndex;
        rows.push(row);
      } else {
        row.left = Math.min(row.left, Number(line.left) || 0);
        row.top = Math.min(row.top, top);
        row.right = Math.max(row.right, (Number(line.left) || 0) + (Number(line.width) || 0.01));
        row.bottom = Math.max(row.bottom, top + height);
        row.center = (row.top + row.bottom) / 2;
        row.height = row.bottom - row.top;
      }
      lineRowIds[index] = row.id;
    });
    return { rows, lineRowIds };
  }

  function updatePdfRowStatuses() {
    const rowStatuses = new Map();
    const setStatus = (lineId, status, label) => {
      const rowId = pdfLineRowIds.get(lineId);
      if (!rowId) return;
      const current = rowStatuses.get(rowId);
      if (!current || (status === "complete" && current.status !== "complete")) rowStatuses.set(rowId, { status, label });
    };
    clickLineTargets.forEach((targets, lineId) => {
      targets.filter((target) => (target.item.selected || target.item.applied)
        && target.item !== currentEditingTarget?.item
        && (!target.item.primaryLineId || target.item.primaryLineId === lineId)
        && ["survey", "consulting"].includes(target.item.kind)).forEach((target) => {
        if (!target.item.inputPending) setStatus(lineId, "complete", "入力完了");
        else if (target.item.kind === "survey") {
          const missingQuantity = !(Number(target.item.sourceQuantity ?? target.item.quantity) > 0);
          const missingUnit = !target.item.sourceUnitId;
          setStatus(lineId, "missing", missingQuantity ? "項目追加済み｜数量未入力" : missingUnit ? "項目追加済み｜単位未入力" : "項目追加済み｜入力要確認");
        }
        else setStatus(lineId, "missing", "項目追加済み｜" + target.item.entryMode.status);
      });
    });
    const kind = $("pdfManualKind")?.value;
    const itemLineId = isSurveyBusinessKind(kind) ? (manualItemLineId || currentManualLineId) : (manualConsultingTaskLineId || currentManualLineId);
    if (itemLineId && !$("pdfManualMapper").hidden) {
      if (isSurveyBusinessKind(kind) && $("pdfManualSurveyCode").value) {
        const hasQuantity = $("pdfManualSurveyQuantity").value !== "";
        const hasUnit = Boolean($("pdfManualSurveySourceUnit").value);
        const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
        const complete = hasQuantity && hasUnit && item && checkedQuantity(analyzer.convertSurveyQuantity($("pdfManualSurveyQuantity").value, $("pdfManualSurveySourceUnit").value, item), item) !== null;
        setStatus(itemLineId, complete ? "complete" : "missing", complete ? "入力完了" : !hasQuantity ? "項目追加済み｜数量未入力" : !hasUnit ? "項目追加済み｜単位未入力" : "項目追加済み｜入力要確認");
      } else if (isConsultingBusinessKind(kind) && selectedManualConsultingRule()) {
        setStatus(itemLineId, "missing", "項目追加済み｜" + consultingEntryMode(selectedManualConsultingRule()).status);
      }
    }
    document.querySelectorAll(".pdf-row-status-highlight").forEach((row) => {
      const value = rowStatuses.get(row.dataset.pdfRowId) || { status: "none", label: "" };
      row.dataset.status = value.status;
      row.querySelector("span").textContent = value.label;
    });
  }

  function updatePdfClickSelection() {
    const targets = allClickTargets();
    const selected = targets.filter((target) => target.item.selected && !target.item.applied);
    $("pdfClickSelectedCount").textContent = `${selected.length}件`;
    $("pdfClickSelectionHint").textContent = selected.length
      ? "内容を確認し、下のボタンでこの画面のまま積算へ追加できます。"
      : clickLines.size ? `PDFの文字行が${clickLines.size}行あります。必要な行を続けてクリックしてください。` : "クリックできる文字行を表示できませんでした。";
    editablePdfTargets.clear();
    $("pdfClickSelectedList").innerHTML = selected.length
      ? selected.map((target, index) => {
        const detail = `${methodLabel(target.item.method)}／p.${target.item.page}／${confidenceLabel(target.item.confidence)}`;
        const key = `target-${index}`;
        editablePdfTargets.set(key, target);
        const body = isEditableClickTarget(target)
          ? `<button class="pdf-pending-edit" data-pdf-edit-target="${h(key)}" type="button" title="クリックして変更"><strong>${h(clickTargetLabel(target))}</strong><span>${h(detail)}／クリックして変更</span></button>`
          : `<div class="pdf-pending-readonly"><strong>${h(clickTargetLabel(target))}</strong><span>${h(detail)}／追加後に該当業務画面で変更</span></div>`;
        return `<div class="pdf-click-selected-item"><span class="pdf-business-badge">${h(clickTargetBusinessLabel(target))}</span>${body}<button class="pdf-pending-remove" data-pdf-remove-target="${h(key)}" type="button" title="反映待ちから外す" aria-label="${h(clickTargetLabel(target))}を反映待ちから外す">×</button></div>`;
      }).join("")
      : '<div class="empty-state"><p>まだ選択されていません。</p></div>';
    const changedYear = Boolean(currentAnalysis && currentAnalysis.masterId !== activeMaster().id);
    $("applyPdfSelectionNowButton").disabled = selected.length === 0 || Boolean(currentEditingTarget) || changedYear;
    if (currentEditingTarget) $("pdfClickSelectionHint").textContent = "編集中の変更を保存するか、右上の×で編集を終了してください。";
    if (changedYear) $("pdfClickSelectionHint").textContent = "年度が異なるため反映待ちを保留しています。元の年度に戻すか、資料を再読込みしてください。";
    $("applyPdfSelectionNowButton").textContent = selected.length ? `反映待ち${selected.length}件を積算へ追加` : "反映待ちを積算へ追加";
    clickLineTargets.forEach((lineTargetList, lineId) => {
      const button = clickButtons.get(lineId);
      if (!button) return;
      button.dataset.selected = lineTargetList.some((target) => target.item.selected && !target.item.applied) ? "true" : "false";
      button.dataset.applied = lineTargetList.some((target) => target.item.applied) ? "true" : "false";
      button.dataset.mapped = lineTargetList.length ? "true" : "false";
      if (manualSourceLineIds.has(lineId) || lineTargetList.some(({ item }) => item.manual && (item.applied || item.selected))) draggedPdfLines.add(lineId);
      else draggedPdfLines.delete(lineId);
      button.dataset.dragged = draggedPdfLines.has(lineId) ? "true" : "false";
    });
    updatePdfRowStatuses();
  }

  function renderPdfClickWorkbench(extracted, analysis) {
    currentFileName = extracted.fileName;
    analysis.masterId = activeMaster().id;
    analysis.masterLabel = activeMaster().label;
    analysis.candidates = analysis.candidates.filter((candidate) => {
      if (candidate.kind !== "consulting") return true;
      const rule = consultingRuleForCandidate(candidate);
      if (!rule) return false;
      candidate.referenceRuleId = rule.id;
      candidate.entryMode = consultingEntryMode(rule);
      candidate.serviceType = rule.serviceType;
      candidate.taskName = rule.label;
      candidate.role = "";
      candidate.days = null;
      candidate.inputPending = true;
      return true;
    });
    currentAnalysis = analysis;
    const rowCandidates = new Map();
    for (const target of allClickTargets()) {
      const candidate = target.item;
      if (candidate.kind === "survey") {
        const item = activeMaster().workItems.find((entry) => entry.code === candidate.code);
        const converted = item && analyzer.convertSurveyQuantity(candidate.sourceQuantity, candidate.sourceUnitId, item);
        candidate.quantity = checkedQuantity(converted, item);
        candidate.inputPending = candidate.quantity === null;
      }
      const key = candidate.page + "/" + candidate.lineIndex;
      if (!rowCandidates.has(key)) rowCandidates.set(key, []);
      rowCandidates.get(key).push(target);
    }
    clickLineTargets.clear();
    clickLines.clear();
    clickButtons.clear();
    draggedPdfLines.clear();
    pdfLineRowIds.clear();
    closeManualMapper();
    $("pdfClickFileName").textContent = extracted.fileName;
    $("pdfClickPages").innerHTML = extracted.pages.map((page) => {
      const preview = page.preview;
      if (!preview?.imageDataUrl) return "";
      let mappedLines = 0;
      const previewRows = pdfPreviewRows(preview.lines || [], page.pageNumber);
      const buttons = (preview.lines || []).map((line, index) => {
        const targets = lineTargets(page.pageNumber, line, rowCandidates);
        const lineId = `p${page.pageNumber}-l${index}`;
        clickLineTargets.set(lineId, targets);
        clickLines.set(lineId, { ...line, page: page.pageNumber, method: page.method });
        pdfLineRowIds.set(lineId, previewRows.lineRowIds[index]);
        if (targets.length) mappedLines += 1;
        const confidence = !targets.length ? "unmapped" : targets.some((target) => target.item.confidence === "low") ? "low" : targets.some((target) => target.item.confidence === "medium") ? "medium" : "high";
        const labels = targets.length ? targets.map(clickTargetLabel).join("／") : `${line.text}：反映先を指定`;
        return `<button class="pdf-line-hotspot" draggable="true" data-pdf-line-id="${h(lineId)}" data-pdf-row-id="${h(previewRows.lineRowIds[index])}" data-confidence="${h(confidence)}" data-mapped="${targets.length ? "true" : "false"}" data-selected="false" data-applied="false" data-dragged="false" data-dragging="false" type="button" style="left:${(line.left * 100).toFixed(3)}%;top:${(line.top * 100).toFixed(3)}%;width:${(line.width * 100).toFixed(3)}%;height:${(line.height * 100).toFixed(3)}%" aria-label="${h(labels)}" title="${h(labels)}（クリックまたはPDF横の緑枠へドラッグ）"></button>`;
      }).join("");
      const rowHighlights = previewRows.rows.map((row) => `<div class="pdf-row-status-highlight" data-pdf-row-id="${h(row.id)}" data-status="none" style="left:${(row.left * 100).toFixed(3)}%;top:${(row.top * 100).toFixed(3)}%;width:${((row.right - row.left) * 100).toFixed(3)}%;height:${((row.bottom - row.top) * 100).toFixed(3)}%"><span></span></div>`).join("");
      const allLines = (preview.lines || []).length;
      return `<article class="pdf-click-page"><header><span>${h(page.pageNumber)}ページ／${h(methodLabel(page.method))}${page.ocrWarning ? "／" + h(page.ocrWarning) : ""}</span><span>選択可能 ${allLines}文字ブロック／自動判定 ${mappedLines}</span></header><div class="pdf-click-stage"><img src="${h(preview.imageDataUrl)}" alt="${h(page.pageNumber)}ページ"><div class="pdf-click-overlay">${rowHighlights}${buttons}</div></div></article>`;
    }).join("");
    $("pdfClickPages").querySelectorAll(".pdf-line-hotspot").forEach((button) => clickButtons.set(button.dataset.pdfLineId, button));
    analysis.candidates.forEach((candidate) => { candidate.selected = false; candidate.applied = false; });
    $("pdfClickWorkbench").hidden = false;
    showEmptyManualMapper();
    updatePdfClickSelection();
    $("pdfClickWorkbench").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function addManualCandidate() {
    const primaryLineId = manualItemLineId || manualConsultingTaskLineId || currentManualLineId || manualQuantityLineId || manualConsultingDaysLineId || manualConsultingRoleLineId;
    if (!currentAnalysis || currentAnalysis.masterId !== activeMaster().id) return;
    const selectedItem = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
    const selectedRule = selectedManualConsultingRule();
    const line = clickLines.get(primaryLineId) || { page: 1, method: "text", text: selectedItem?.name || selectedRule?.label || "" };
    const source = { page: line.page, method: line.method, confidence: "medium", sourceText: line.text, selected: true, applied: false, manual: true };
    const editingTarget = currentEditingTarget;
    const duplicate = activeTargetForLine(primaryLineId);
    if (duplicate && duplicate.item !== editingTarget?.item) {
      if (!duplicate.item.applied) openSelectedTargetEditor(duplicate);
      app.notify(duplicate.item.applied ? "この行はすでに積算へ追加済みです" : "同じ行が反映待ちにあります。既存の項目を変更できます");
      return;
    }
    let target;
    if (isSurveyBusinessKind($("pdfManualKind").value)) {
      const item = activeMaster().workItems.find((entry) => entry.code === $("pdfManualSurveyCode").value);
      if (!item) { app.notify("反映する測量項目を選択してください"); return; }
      const hasQuantity = $("pdfManualSurveyQuantity").value !== "";
      const hasUnit = Boolean($("pdfManualSurveySourceUnit").value);
      const converted = hasQuantity && hasUnit ? analyzer.convertSurveyQuantity($("pdfManualSurveyQuantity").value, $("pdfManualSurveySourceUnit").value, item) : null;
      const quantity = checkedQuantity(converted, item);
      const inputPending = !(quantity > 0);
      const surveyValues = {
        kind: "survey", code: item.code, label: item.name, unit: item.unit,
        quantity: inputPending ? null : quantity,
        inputPending,
        sourceQuantity: hasQuantity ? Number($("pdfManualSurveyQuantity").value) : null,
        sourceUnitId: hasUnit ? $("pdfManualSurveySourceUnit").value : "",
        sourceUnitLabel: converted?.sourceUnitLabel || "",
        selected: true
      };
      if (editingTarget) {
        Object.assign(editingTarget.item, surveyValues);
        target = editingTarget;
      } else {
        const candidate = { ...source, id: `manual-${++manualCandidateSequence}`, ...surveyValues };
        currentAnalysis.candidates.push(candidate);
        target = { type: "candidate", item: candidate };
      }
    } else if (isConsultingBusinessKind($("pdfManualKind").value)) {
      const rule = selectedRule;
      if (!rule) { app.notify("積算基準の作業区分と作業項目を選択してください"); return; }
      const consultingValues = {
        kind: "consulting", serviceType: rule.serviceType, taskName: rule.label,
        referenceRuleId: rule.id, entryMode: consultingEntryMode(rule),
        role: "", days: null, inputPending: true, selected: true
      };
      if (editingTarget) {
        Object.assign(editingTarget.item, consultingValues);
        target = editingTarget;
      } else {
        const candidate = { ...source, id: `manual-${++manualCandidateSequence}`, ...consultingValues };
        currentAnalysis.candidates.push(candidate);
        target = { type: "candidate", item: candidate };
      }
    } else {
      app.notify("反映先を4業務から選択してください");
      return;
    }
    target.item.primaryLineId = primaryLineId;
    target.item.quantityLineId = manualQuantityLineId;
    target.item.unitLineId = manualUnitLineId;
    if (editingTarget) {
      Object.assign(target.item, source);
      clickLineTargets.forEach((targets, id) => {
        if (!manualSourceLineIds.has(id)) clickLineTargets.set(id, targets.filter((entry) => entry.item !== target.item));
      });
    }
    const sourceLineIds = [...new Set([primaryLineId, ...manualSourceLineIds])].filter(Boolean);
    sourceLineIds.forEach((lineId) => {
      const targets = clickLineTargets.get(lineId) || [];
      if (!targets.some((entry) => entry.item === target.item)) targets.push(target);
      clickLineTargets.set(lineId, targets);
    });
    closeManualMapper();
    if (editingTarget) app.notify("「" + clickTargetLabel(target) + "」へ変更しました");
  }

  function selectedClickPayload() {
    const survey = [];
    const consulting = [];
    const costs = {};
    const selected = allClickTargets().filter((target) => target.item.selected && !target.item.applied);
    selected.forEach((target) => {
      const item = target.item;
      const source = { fileName: currentFileName, page: item.page, method: item.method, confidence: item.confidence, sourceText: item.sourceText };
      if (item.kind === "survey") survey.push({ ...source, code: item.code, quantity: item.quantity, inputPending: item.inputPending });
      if (item.kind === "consulting") consulting.push({ ...source, serviceType: item.serviceType, taskName: item.taskName, referenceRuleId: item.referenceRuleId, role: item.role, days: item.days, inputPending: item.inputPending });
      if (item.kind === "consultingCost") costs[item.costKey] = Math.max(0, Math.floor(Number(item.amount) || 0));
    });
    return { selected, survey, consulting, costs };
  }

  function applyPdfClickSelection() {
    if (currentEditingTarget || !currentAnalysis || currentAnalysis.masterId !== activeMaster().id) return;
    const payload = selectedClickPayload();
    if (!payload.selected.length) return;
    const costTargets = payload.selected.filter(({ item }) => item.kind === "consultingCost");
    if (costTargets.length !== Object.keys(payload.costs).length || costTargets.some(({ item }) => Number(app.getEstimate().consulting?.costs?.[item.costKey]) > 0)) {
      app.notify("同じ費目が複数選択済みか積算済みです。重複する費目を反映待ちから外してください");
      return;
    }
    const surveyResult = app.importSurveyLines(payload.survey, { fileName: currentFileName });
    const detail = { fileName: currentFileName, lines: payload.consulting, costs: payload.costs, includeSurvey: surveyResult.added > 0 && payload.consulting.length > 0, result: { added: 0, rejected: 0 } };
    document.dispatchEvent(new CustomEvent("ezsekisan:consultingimport", { detail }));
    const addedSurvey = new Set(surveyResult.addedIndexes || []);
    const addedConsulting = new Set(detail.result?.addedIndexes || []);
    let surveyIndex = 0;
    let consultingIndex = 0;
    let totalAdded = 0;
    payload.selected.forEach((target) => {
      const item = target.item;
      const ok = item.kind === "survey" ? addedSurvey.has(surveyIndex++)
        : item.kind === "consulting" ? addedConsulting.has(consultingIndex++)
        : Number(app.getEstimate().consulting?.costs?.[item.costKey]) === payload.costs[item.costKey];
      if (!ok) return;
      totalAdded += 1;
      target.item.selected = false;
      target.item.applied = true;
    });
    const rejected = payload.selected.length - totalAdded;
    const message = rejected ? rejected + "件は反映待ちに残しました。年度・項目・数量を確認してください" : "追加した行は該当する4業務タブで変更できます。";
    $("lastImportSummary").hidden = false;
    $("lastImportSummary").innerHTML = `<strong>PDFから${totalAdded}件を追加しました</strong><br>${h(message)}`;
    updatePdfClickSelection();
    app.notify(totalAdded + "件を積算へ反映しました。" + message);
  }

  function updateSelectionState() {
    const candidateBoxes = [...document.querySelectorAll(".import-candidate-select")];
    const candidateChecked = candidateBoxes.filter((box) => box.checked).length;
    $("toggleAllImportCandidates").checked = candidateBoxes.length > 0 && candidateChecked === candidateBoxes.length;
    $("toggleAllImportCandidates").indeterminate = candidateChecked > 0 && candidateChecked < candidateBoxes.length;
    const checked = candidateChecked;
    const hasResults = candidateBoxes.length > 0;
    const button = $("applyDocumentImportButton");
    button.dataset.action = hasResults ? "apply" : "close";
    button.disabled = hasResults && checked === 0;
    button.textContent = !hasResults ? "読み取れる項目なし・閉じる" : checked ? `確認した${checked}項目を反映` : "反映する項目を選択してください";
    $("cancelDocumentImportButton").hidden = !hasResults;
  }

  function renderReview(fileName, analysis) {
    currentFileName = fileName;
    currentAnalysis = analysis;
    const methods = [...new Set(analysis.pages.map((page) => methodLabel(page.method)))];
    $("importReviewFileName").textContent = fileName;
    $("importReviewMethods").textContent = methods.join("＋") || "原文貼付け";
    $("importReviewCount").textContent = `積算${analysis.candidates.length}件`;
    const candidateCount = analysis.candidates.length;
    const hasResults = candidateCount > 0;
    const master = activeMaster();
    const warnings = [...analysis.warnings];
    if (analysis.metadata.fiscalYear && analysis.metadata.fiscalYear !== master.fiscalYear) warnings.push("資料の年度候補と現在の積算年度が異なります。閉じて年度マスターを切り替えてから再度確認してください。");
    if (analysis.metadata.jurisdictionCode && analysis.metadata.jurisdictionCode !== app.getSubmissionJurisdictionCode?.()) warnings.push("資料の発注機関候補と現在の見積提出先が異なります。提出先を確認してください（計算単価には影響しません）。");
    $("documentImportWarnings").hidden = warnings.length === 0;
    $("documentImportWarnings").innerHTML = warnings.length ? `<ul>${warnings.map((warning) => `<li>${h(warning)}</li>`).join("")}</ul>` : "";
    $("documentImportCandidateList").innerHTML = analysis.candidates.map(candidateHtml).join("");
    $("importCandidateToolbar").hidden = candidateCount === 0;
    $("documentImportCandidateList").hidden = candidateCount === 0;
    const guide = $("documentImportEmptyGuide");
    guide.hidden = candidateCount > 0;
    guide.innerHTML = !hasResults
      ? "<strong>この資料から自動反映できる項目を見つけられませんでした。</strong><p>選択操作は不要です。下の抽出原文を確認し、「読み取れる項目なし・閉じる」を押してください。その後、上部の4業務タブから該当画面を開いて手入力できます。</p>"
      : "";
    $("documentImportSourcePages").innerHTML = analysis.pages.map((page) => `<section class="import-source-page"><h3>${h(page.pageNumber)}ページ／${h(methodLabel(page.method))}</h3><pre>${h(page.text || "（文字を検出できませんでした）")}</pre></section>`).join("");
    $("toggleAllImportCandidates").checked = analysis.candidates.every((candidate) => candidate.selected);
    $("documentImportDialog").showModal();
    $("documentImportDialog").querySelector(".import-dialog-body").scrollTop = 0;
    updateSelectionState();
  }

  function resetDocumentImport() {
    importGeneration += 1;
    running = false;
    $("documentFileInput").value = "";
    $("pdfClickWorkbench").inert = false;
    clearDocumentWorkbench();
  }

  function clearDocumentWorkbench() {
    currentAnalysis = null;
    currentFileName = "";
    pointerPdfDrag = null;
    suppressPdfClickLineId = "";
    closePdfCandidateChoice();
    if ($("documentImportDialog").open) $("documentImportDialog").close();
    for (const id of ["pdfClickFileName", "importReviewFileName", "documentImportSourcePages", "documentImportCandidateList", "lastImportSummary"]) $(id).textContent = "";
    $("documentDropZone").disabled = false;
    $("documentImportProgress").hidden = true;
    $("lastImportSummary").hidden = true;
    $("pdfClickWorkbench").hidden = true;
    $("pdfClickPages").innerHTML = "";
    clickLineTargets.clear();
    clickLines.clear();
    clickButtons.clear();
    draggedPdfLines.clear();
    pdfLineRowIds.clear();
    closeManualMapper();
    clearManualInputValues();
    restoreManualWorkflow();
  }

  function syncImportYear() {
    if (!currentAnalysis) return restoreManualWorkflow();
    const changedYear = currentAnalysis.masterId !== activeMaster().id;
    if ($("documentImportDialog").open) $("documentImportDialog").close();
    closePdfCandidateChoice();
    closeManualMapper();
    $("pdfClickPages").inert = changedYear;
    $("pdfManualMapper").hidden = changedYear;
    $("pdfClickSelectedList").inert = changedYear;
    $("documentImportProgress").hidden = false;
    $("documentImportStatus").textContent = changedYear
      ? "「" + currentAnalysis.masterLabel + "」の資料を保留中です。元の年度に戻すと再開できます。現在の年度で使う場合は資料を再読込みしてください。"
      : "元の年度に戻りました。反映待ちの作業を再開できます。";
    updatePdfClickSelection();
  }

  async function analyzeFile(file) {
    if (running) return;
    if (currentAnalysis?.candidates.some((item) => item.selected && !item.applied)
      && !confirm("資料を入れ替えると反映待ちの項目が消えます。入れ替えますか？")) {
      $("documentFileInput").value = "";
      return;
    }
    const generation = ++importGeneration;
    const master = activeMaster();
    running = true;
    $("documentDropZone").disabled = true;
    $("pdfClickWorkbench").inert = true;
    try {
      updateProgress({ message: "資料を読み込んでいます…", progress: 0 });
      const extracted = await reader.read(file, (status) => {
        if (generation === importGeneration) updateProgress(status);
      });
      if (generation !== importGeneration) return;
      if (master.id !== activeMaster().id) throw new Error("読取り中に年度が変わりました。使用する年度で資料を再読込みしてください。");
      const analysis = analyzer.analyze(extracted.pages, master, consultingMaster, window.SEKISAN_JURISDICTIONS || []);
      // Keep the previous file and its pending rows until the replacement is readable.
      clearDocumentWorkbench();
      $("pdfClickPages").inert = false;
      $("pdfClickSelectedList").inert = false;
      if (analysis.metadata.autoProjectName && app.applyImportedProjectNameIfEmpty?.(analysis.metadata.autoProjectName)) {
        app.notify(`業務名に「${analysis.metadata.autoProjectName}」を入力しました`);
      }
      if (extracted.pages.some((page) => page.preview?.imageDataUrl)) renderPdfClickWorkbench(extracted, analysis);
      else renderReview(extracted.fileName, analysis);
    } catch (error) {
      if (generation !== importGeneration) return;
      updateProgress({ message: `読取り失敗：${error.message}`, progress: 0 });
      app.notify(error.message || "資料を読み取れませんでした");
    } finally {
      if (generation === importGeneration) {
        running = false;
        $("pdfClickWorkbench").inert = false;
        $("documentDropZone").disabled = false;
        $("documentFileInput").value = "";
      }
    }
  }

  function applyImport() {
    if ($("applyDocumentImportButton").dataset.action === "close") {
      $("documentImportDialog").close();
      return;
    }
    const survey = [];
    const consulting = [];
    const costs = {};
    document.querySelectorAll(".import-candidate").forEach((row) => {
      if (!row.querySelector(".import-candidate-select")?.checked) return;
      const original = currentAnalysis?.candidates.find((candidate) => candidate.id === row.dataset.candidateId) || {};
      const source = { fileName: currentFileName, page: original.page, method: original.method, confidence: original.confidence, sourceText: original.sourceText };
      if (row.dataset.kind === "survey") survey.push({ ...source, code: row.querySelector(".import-survey-code").value, quantity: row.querySelector(".import-survey-quantity").value });
      if (row.dataset.kind === "consulting") consulting.push({ ...source, serviceType: row.querySelector(".import-consulting-service").value, taskName: row.querySelector(".import-consulting-task").value, role: row.querySelector(".import-consulting-role").value, days: row.querySelector(".import-consulting-days").value });
      if (row.dataset.kind === "consultingCost") costs[row.querySelector(".import-cost-key").value] = Math.max(0, Math.floor(Number(row.querySelector(".import-cost-amount").value) || 0));
    });
    const surveyResult = app.importSurveyLines(survey, { fileName: currentFileName });
    const detail = { fileName: currentFileName, lines: consulting, costs, includeSurvey: survey.length > 0 && consulting.length > 0, result: { added: 0, rejected: 0 } };
    document.dispatchEvent(new CustomEvent("ezsekisan:consultingimport", { detail }));
    const stayOnPdf = !$("pdfClickWorkbench").hidden;
    $("documentImportDialog").close();
    const totalAdded = surveyResult.added + (detail.result?.added || 0) + Object.keys(costs).length;
    $("lastImportSummary").hidden = false;
    $("lastImportSummary").innerHTML = `<strong>直近の取込</strong><br>${h(currentFileName)}から、測量${surveyResult.added}件、設計・調査・地質${detail.result?.added || 0}件、積上費用${Object.keys(costs).length}件を反映しました。原文照合済みとして自動確定はしていません。`;
    app.notify(`${totalAdded}件を積算へ反映しました`);
    if (stayOnPdf) {
      allClickTargets().filter((target) => target.item.selected).forEach((target) => { target.item.selected = false; target.item.applied = true; });
      updatePdfClickSelection();
    } else {
      const target = consulting.length || Object.keys(costs).length ? "consulting" : "estimate";
      document.querySelector(`.view-tab[data-view="${target}"]`)?.click();
    }
  }

  function bindEvents() {
    const zone = $("documentDropZone");
    zone.addEventListener("click", () => $("documentFileInput").click());
    $("documentFileInput").addEventListener("change", (event) => { if (event.target.files?.[0]) analyzeFile(event.target.files[0]); });
    ["dragenter", "dragover"].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); if (!running) zone.classList.add("drag-over"); }));
    ["dragleave", "drop"].forEach((name) => zone.addEventListener(name, (event) => { event.preventDefault(); zone.classList.remove("drag-over"); }));
    zone.addEventListener("drop", (event) => { if (!running && event.dataTransfer?.files?.[0]) analyzeFile(event.dataTransfer.files[0]); });
    $("pdfClickPages").addEventListener("dragstart", (event) => {
      const button = event.target.closest(".pdf-line-hotspot");
      if (!button || button.dataset.applied === "true") { event.preventDefault(); return; }
      const line = clickLines.get(button.dataset.pdfLineId);
      if (!line || !event.dataTransfer) { event.preventDefault(); return; }
      event.dataTransfer.effectAllowed = "copy";
      pointerPdfDrag = null;
      event.dataTransfer.setData(PDF_LINE_DRAG_TYPE, button.dataset.pdfLineId);
      event.dataTransfer.setData("text/plain", line.text);
      button.dataset.dragging = "true";
    });
    $("pdfClickPages").addEventListener("dragend", (event) => {
      const button = event.target.closest(".pdf-line-hotspot");
      if (button) button.dataset.dragging = "false";
      document.querySelectorAll(".pdf-field-drop-target.drag-over").forEach((target) => target.classList.remove("drag-over"));
    });
    $("pdfClickPages").addEventListener("pointerdown", (event) => {
      const button = event.target.closest(".pdf-line-hotspot");
      if (!button || button.dataset.applied === "true") return;
      pointerPdfDrag = { lineId: button.dataset.pdfLineId, startX: event.clientX, startY: event.clientY, moved: false };
    });
    document.addEventListener("pointermove", (event) => {
      if (!pointerPdfDrag) return;
      const distance = Math.hypot(event.clientX - pointerPdfDrag.startX, event.clientY - pointerPdfDrag.startY);
      if (distance < 7) return;
      pointerPdfDrag.moved = true;
      const button = document.querySelector(`[data-pdf-line-id="${pointerPdfDrag.lineId}"]`);
      if (button) button.dataset.dragging = "true";
      document.querySelectorAll(".pdf-field-drop-target.drag-over").forEach((target) => target.classList.remove("drag-over"));
      document.elementFromPoint(event.clientX, event.clientY)?.closest?.("[data-pdf-drop-target]")?.classList.add("drag-over");
    });
    document.addEventListener("pointerup", finishPointerPdfDrag);
    document.addEventListener("pointercancel", () => {
      pointerPdfDrag = null;
      document.querySelectorAll(".pdf-field-drop-target.drag-over").forEach((target) => target.classList.remove("drag-over"));
      document.querySelectorAll('.pdf-line-hotspot[data-dragging="true"]').forEach((button) => { button.dataset.dragging = "false"; });
    });
    document.querySelectorAll("[data-pdf-drop-target]").forEach((target) => {
      ["dragenter", "dragover"].forEach((name) => target.addEventListener(name, (event) => {
        if (!event.dataTransfer?.types?.includes(PDF_LINE_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        target.classList.add("drag-over");
      }));
      target.addEventListener("dragleave", () => target.classList.remove("drag-over"));
      target.addEventListener("drop", (event) => {
        const lineId = event.dataTransfer?.getData(PDF_LINE_DRAG_TYPE);
        if (!lineId) return;
        event.preventDefault();
        event.stopPropagation();
        target.classList.remove("drag-over");
        applyDraggedPdfLine(lineId, target.dataset.pdfDropTarget);
      });
    });
    $("pdfClickPages").addEventListener("click", (event) => {
      const button = event.target.closest(".pdf-line-hotspot");
      if (!button) return;
      if (suppressPdfClickLineId === button.dataset.pdfLineId) { suppressPdfClickLineId = ""; return; }
      const lineId = button.dataset.pdfLineId;
      const existing = activeTargetForLine(lineId);
      if (existing?.item.applied) { app.notify("この行はすでに積算へ追加済みです"); return; }
      const targets = clickLineTargets.get(lineId) || [];
      const kind = $("pdfManualKind").value;
      const available = targets.filter(({ item }) => !item.applied && !item.manual && (
        item.kind === "survey" ? kind === "survey" : item.kind === "consulting"
          ? businessKindForService(item.serviceType) === kind
          : item.costKey.startsWith("geology") ? kind === "geology" : kind === "design" || kind === "planning"
      ));
      if (existing) {
        if (targets.some((target) => target.item === existing.item)) existing.item.selected = false;
        else openSelectedTargetEditor(existing);
        updatePdfClickSelection();
        return;
      }
      if (!available.length) {
        openManualMapper(lineId);
        updatePdfClickSelection();
        return;
      }
      const select = !available.some((target) => target.item.selected);
      available.forEach((target) => { target.item.selected = select; });
      closeManualMapper();
      updatePdfClickSelection();
    });
    $("pdfManualKind").addEventListener("change", () => {
      manualSourceLineIds.clear();
      currentManualLineId = manualItemLineId = manualQuantityLineId = manualUnitLineId = manualConsultingTaskLineId = "";
      $("clearPdfManualLineSelectionButton").disabled = true;
      updateManualKind();
      clearManualInputValues();
      rememberManualWorkflow();
      updatePdfClickSelection();
    });
    $("pdfManualKeywordList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-pdf-manual-keyword]");
      if (!button) return;
      const kind = $("pdfManualKind").value;
      activeManualKeywords[kind] = button.dataset.pdfManualKeyword;
      renderManualKeywords();
      if (kind === "survey") {
        $("pdfManualSurveyRegulationGroup").value = "";
        $("pdfManualSurveyCategory").innerHTML = surveyCategoryOptions("", "survey", "");
        $("pdfManualSurveyCategory").value = "";
        populateManualSurveyItems();
      } else if (isConsultingBusinessKind(kind)) {
        $("pdfManualConsultingRuleGroup").value = "";
        updateManualConsultingTasks();
        updatePdfRowStatuses();
      }
      rememberManualWorkflow();
    });
    $("pdfManualSurveyRegulationGroup").addEventListener("change", () => { populateManualSurveyCategories(); rememberManualWorkflow(); });
    $("pdfManualSurveyCategory").addEventListener("change", () => { populateManualSurveyItems(); rememberManualWorkflow(); });
    $("pdfManualSurveyCode").addEventListener("change", () => {
      if (manualUnitLineId !== manualQuantityLineId) manualSourceLineIds.delete(manualUnitLineId);
      manualUnitLineId = "";
      $("pdfManualSurveySourceUnit").value = "";
      updateManualSurveyRule();
      updateManualAddButtonState();
      updatePdfClickSelection();
    });
    $("pdfManualSurveySourceUnit").addEventListener("change", () => {
      if (manualUnitLineId !== manualQuantityLineId) manualSourceLineIds.delete(manualUnitLineId);
      manualUnitLineId = "";
      updateManualSurveyRule($("pdfManualSurveySourceUnit").value);
      updatePdfClickSelection();
    });
    $("pdfManualSurveyQuantity").addEventListener("input", () => {
      if (manualQuantityLineId !== manualUnitLineId) manualSourceLineIds.delete(manualQuantityLineId);
      manualQuantityLineId = "";
      updateManualSurveyConversion();
      updatePdfClickSelection();
    });
    $("pdfManualConsultingDays").addEventListener("input", (event) => { enforceDecimalInput(event.target, 3, (value) => Math.round(Math.max(0, Number(value) || 0) * 1000) / 1000); updatePdfRowStatuses(); });
    $("pdfManualConsultingRole").addEventListener("change", updatePdfRowStatuses);
    $("pdfManualConsultingRuleGroup").addEventListener("change", () => { updateManualConsultingItemsForGroup(); rememberManualWorkflow(); updatePdfRowStatuses(); });
    $("pdfManualConsultingTaskTemplate").addEventListener("change", () => { syncManualConsultingRule(); updatePdfRowStatuses(); });
    $("addPdfManualCandidateButton").addEventListener("click", addManualCandidate);
    $("pdfClickSelectedList").addEventListener("click", (event) => {
      const removeButton = event.target.closest("[data-pdf-remove-target]");
      if (removeButton) {
        const target = editablePdfTargets.get(removeButton.dataset.pdfRemoveTarget);
        if (target) target.item.selected = false;
        closeManualMapper();
        updatePdfClickSelection();
        return;
      }
      const button = event.target.closest("[data-pdf-edit-target]");
      if (!button) return;
      const target = editablePdfTargets.get(button.dataset.pdfEditTarget);
      if (target) openSelectedTargetEditor(target);
    });
    $("cancelPdfManualLineButton").addEventListener("click", closeManualMapper);
    $("clearPdfManualLineSelectionButton").addEventListener("click", () => {
      if (!currentManualLineId || currentEditingTarget) return;
      const lineIds = manualSourceLineIds.size ? [...manualSourceLineIds] : [currentManualLineId];
      lineIds.filter(Boolean).forEach((lineId) => draggedPdfLines.delete(lineId));
      closeManualMapper();
      updatePdfClickSelection();
    });
    $("applyPdfSelectionNowButton").addEventListener("click", applyPdfClickSelection);
    $("pdfCandidateChoiceList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-pdf-candidate-choice]");
      if (button) applyPdfCandidateChoice(button.dataset.pdfCandidateChoice);
    });
    ["closePdfCandidateChoiceButton", "cancelPdfCandidateChoiceButton"].forEach((id) => $(id).addEventListener("click", closePdfCandidateChoice));
    $("pdfCandidateChoiceDialog").addEventListener("click", (event) => { if (event.target === $("pdfCandidateChoiceDialog")) closePdfCandidateChoice(); });
    $("pdfCandidateChoiceDialog").addEventListener("close", () => { pendingCandidateChoice = null; });
    ["closeDocumentImportDialogButton", "cancelDocumentImportButton"].forEach((id) => $(id).addEventListener("click", () => $("documentImportDialog").close()));
    $("documentImportDialog").addEventListener("click", (event) => { if (event.target === $("documentImportDialog")) $("documentImportDialog").close(); });
    $("toggleAllImportCandidates").addEventListener("change", (event) => { document.querySelectorAll(".import-candidate-select").forEach((box) => { box.checked = event.target.checked; }); updateSelectionState(); });
    $("documentImportCandidateList").addEventListener("change", (event) => {
      const row = event.target.closest(".import-candidate");
      if (event.target.classList.contains("import-candidate-select")) updateSelectionState();
      if (event.target.classList.contains("import-survey-code")) {
        const item = activeMaster().workItems.find((entry) => entry.code === event.target.value);
        const quantity = row.querySelector(".import-survey-quantity");
        const rule = window.SekisanEngine.quantityRule(item, activeMaster());
        quantity.min = rule.min;
        quantity.step = rule.step;
        quantity.value = window.SekisanEngine.normalizeQuantity(quantity.value, item, activeMaster());
        row.querySelector(".import-survey-unit").textContent = item.unit;
      }
      if (event.target.classList.contains("import-consulting-service")) row.querySelector(".import-consulting-role").innerHTML = roleOptions(event.target.value, "");
    });
    $("documentImportCandidateList").addEventListener("input", (event) => {
      const row = event.target.closest(".import-candidate");
      if (event.target.classList.contains("import-survey-quantity")) {
        const item = activeMaster().workItems.find((entry) => entry.code === row.querySelector(".import-survey-code").value);
        const rule = window.SekisanEngine.quantityRule(item, activeMaster());
        enforceDecimalInput(event.target, rule.decimals, (value) => window.SekisanEngine.normalizeQuantity(value, item, activeMaster()));
      }
      if (event.target.classList.contains("import-consulting-days")) {
        enforceDecimalInput(event.target, 3, (value) => Math.round(Math.max(0, Number(value) || 0) * 1000) / 1000);
      }
    });
    $("applyDocumentImportButton").addEventListener("click", applyImport);
  }

  async function loadQaImportFixture() {
    if (new URLSearchParams(location.search).get("__qa_import") !== "demo") return;
    if (app.canUseDocumentImport?.() === false) return;
    document.querySelector('.view-tab[data-view="import"]')?.click();
    const response = await fetch("media/intro-assets/web-sekisan-demo.pdf");
    if (!response.ok) throw new Error(`QA用PDFを取得できません（${response.status}）`);
    const file = new File([await response.blob()], "web-sekisan-demo.pdf", { type: "application/pdf" });
    await analyzeFile(file);
  }

  restoreManualWorkflow();
  bindEvents();
  document.addEventListener("ezsekisan:estimatechange", () => { if (!currentAnalysis) restoreManualWorkflow(); });
  document.addEventListener("ezsekisan:draftrestored", restoreManualWorkflow);
  document.addEventListener("ezsekisan:projectchanged", resetDocumentImport);
  document.addEventListener("ezsekisan:fiscalyearchange", syncImportYear);
  loadQaImportFixture().catch((error) => app.notify(error.message || "QA用PDFを読み込めませんでした"));
})();
