(function () {
  "use strict";

  const MASTER_KEY = "surveySekisanMastersV1";
  const ESTIMATE_KEY = "surveySekisanEstimateV1";
  const ISSUER_PROFILE_KEY = "surveySekisanIssuerProfileV1";
  const issuerProfileFields = ["companyName", "representative", "postalCode", "address", "phone", "email", "registrationNumber"];
  const defaultMasterId = "standard-r8-2026";
  const legacyMlitMasterId = "r8-mlit-2026-reference";
  const defaultJurisdictionCode = "mlit";
  const masterCatalogPath = "data/master-catalog.json";
  const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY", maximumFractionDigits: 0 });
  const numberFormat = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 3 });
  const defaultDocumentTitle = document.title;
  const MOBILE_IMPORT_QUERY = "(max-width: 720px)";
  const officialSourceCatalog = window.OFFICIAL_SOURCE_CATALOG || { sources: [] };
  const $ = (id) => document.getElementById(id);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const h = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const surveyRegulationGroups = [
    { id: "common", label: "積算共通（作業規程の測量種別外）", categories: ["共通"] },
    { id: "control", label: "第2編 基準点測量", categories: ["基準点測量", "水準測量"] },
    { id: "terrain-map", label: "第3編 地形測量及び写真測量", categories: ["現地測量", "空中写真測量"] },
    { id: "terrain-pointcloud", label: "第4編 地形測量及び写真測量（三次元点群測量）", categories: ["地上レーザ測量", "UAV写真点群測量", "UAVレーザ測量", "航空レーザ測量"] },
    { id: "applied", label: "第5編 応用測量", categories: ["路線測量", "河川測量", "深浅測量", "用地測量"] }
  ];
  const surveyKeywordDefinitions = [
    { id: "all", label: "すべて", categories: [] },
    { id: "common", label: "共通", categories: ["共通"] },
    { id: "control", label: "基準点", categories: ["基準点測量"] },
    { id: "level", label: "水準", categories: ["水準測量"] },
    { id: "field", label: "現地", categories: ["現地測量"] },
    { id: "photo", label: "写真", categories: ["空中写真測量"] },
    { id: "pointcloud", label: "UAV・レーザ", categories: ["地上レーザ測量", "UAV写真点群測量", "UAVレーザ測量", "航空レーザ測量"] },
    { id: "route", label: "路線", categories: ["路線測量"] },
    { id: "river", label: "河川", categories: ["河川測量"] },
    { id: "land", label: "用地", categories: ["用地測量"] },
    { id: "bathymetry", label: "深浅", categories: ["深浅測量"] }
  ];
  let activeSurveyKeyword = "all";
  let selectedSurveyQuantityKey = "";

  const surveyRegulationPaths = {
    "共通": "積算基準 第2章 第1節 共通（作業規程の測量種別外）",
    "基準点測量": "作業規程 第2編 第2章 基準点測量",
    "水準測量": "作業規程 第2編 第3章 レベル等による水準測量",
    "現地測量": "作業規程 第3編 第2章 現地測量",
    "空中写真測量": "作業規程 第3編 第4章 空中写真測量",
    "地上レーザ測量": "作業規程 第4編 第2章 地上レーザ点群測量",
    "UAV写真点群測量": "作業規程 第4編 第3章 UAV写真点群測量",
    "UAVレーザ測量": "作業規程 第4編 第4章 UAVレーザ測量",
    "航空レーザ測量": "作業規程 第4編 第6章 航空レーザ測量",
    "路線測量": "作業規程 第5編 第2章 路線測量",
    "河川測量": "作業規程 第5編 第3章 河川測量",
    "深浅測量": "作業規程 第5編 第3章 第7節 深浅測量",
    "用地測量": "作業規程 第5編 第4章 用地測量"
  };

  function regulationGroupForItem(item) {
    return surveyRegulationGroups.find((group) => group.categories.includes(item?.category)) || null;
  }

  function regulationPathForItem(item) {
    return surveyRegulationPaths[item?.category] || "積算基準の作業区分（作業規程との対応要確認）";
  }

  function surveyItemsForScope(master = activeMaster()) {
    return master.workItems;
  }

  function surveyKeywordDefinition(id = activeSurveyKeyword) {
    return surveyKeywordDefinitions.find((entry) => entry.id === id) || surveyKeywordDefinitions[0];
  }

  function surveyItemsForKeyword(items, keywordId = activeSurveyKeyword) {
    const keyword = surveyKeywordDefinition(keywordId);
    return keyword.id === "all" ? items : items.filter((item) => keyword.categories.includes(item.category));
  }

  function renderSurveyKeywords(items) {
    const available = surveyKeywordDefinitions.filter((keyword) => keyword.id === "all" || items.some((item) => keyword.categories.includes(item.category)));
    if (!available.some((keyword) => keyword.id === activeSurveyKeyword)) activeSurveyKeyword = "all";
    $("surveyKeywordList").innerHTML = available.map((keyword) => {
      const count = keyword.id === "all" ? items.length : surveyItemsForKeyword(items, keyword.id).length;
      return `<button class="work-keyword-button" type="button" data-survey-keyword="${h(keyword.id)}" aria-pressed="${keyword.id === activeSurveyKeyword}">${h(keyword.label)}<small>${count}</small></button>`;
    }).join("");
  }

  function renderSurveyScopeLabels() {
    $("surveyWorkItemHeading").textContent = "測量作業項目を追加";
    $("surveyDetailHeading").textContent = "測量業務の積算内訳";
    $("surveyEmptyText").textContent = "上の「測量作業項目を追加」から積算を始めます。";
    $("surveySummaryHeading").textContent = "測量業務の積算結果";
  }

  function quantityRule(item, master = activeMaster()) {
    return window.SekisanEngine.quantityRule(item, master);
  }

  function validatedQuantity(value, item, master = activeMaster()) {
    if (value === "" || value === null || value === undefined) return null;
    const rule = quantityRule(item, master);
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed < rule.min || parsed > Number.MAX_SAFE_INTEGER) return null;
    if (rule.integer && !Number.isInteger(parsed)) return null;
    if (Math.abs(parsed - Number(parsed.toFixed(rule.decimals))) >= 1e-9) return null;
    return parsed;
  }

  function quantityLabel(rule) {
    return rule.integer ? "整数のみ" : `小数第${rule.decimals}位まで`;
  }

  function quantityInputItem(input) {
    if (input.id === "newItemQuantity") return activeMaster().workItems.find((item) => item.code === $("itemSelect").value);
    const lineId = input.closest("tr")?.dataset.lineId;
    const line = estimate.lines.find((entry) => entry.id === lineId);
    return activeMaster().workItems.find((item) => item.code === line?.code);
  }

  function applyQuantityInputRule(input, item) {
    if (!item) return;
    const rule = quantityRule(item);
    input.step = String(rule.step);
    input.min = String(rule.min);
    input.inputMode = rule.integer ? "numeric" : "decimal";
    input.dataset.quantityDecimals = String(rule.decimals);
    input.setAttribute("aria-description", `${item.unit}は${quantityLabel(rule)}`);
  }

  function normalizeQuantityInput(input, item, announce = false) {
    if (!item || input.value === "") return null;
    const before = input.value;
    const normalized = window.SekisanEngine.normalizeQuantity(before, item, activeMaster());
    input.value = String(normalized);
    if (announce && num(before) !== normalized) showToast(`${item.unit}の数量を${quantityLabel(quantityRule(item))}に補正しました`);
    return normalized;
  }

  function enforceQuantityPrecision(input, item, announce = false) {
    if (!item || input.value === "") return null;
    const rule = quantityRule(item);
    const raw = input.value;
    const fraction = raw.split(".")[1] || "";
    const exceeds = rule.integer ? raw.includes(".") : fraction.length > rule.decimals;
    const normalized = window.SekisanEngine.normalizeQuantity(raw, item, activeMaster());
    if (exceeds) {
      input.value = String(normalized);
      if (announce) showToast(`${item.unit}の数量は${quantityLabel(rule)}です`);
    }
    return normalized;
  }

  function blockInvalidQuantityKey(event) {
    const input = event.target.closest(".line-quantity, #newItemQuantity");
    if (!input) return;
    const item = quantityInputItem(input);
    if (!item) return;
    const rule = quantityRule(item);
    if (["e", "E", "+", "-"].includes(event.key) || (rule.integer && [".", ","].includes(event.key))) {
      event.preventDefault();
      showToast(`${item.unit}の数量は${quantityLabel(rule)}です`);
    }
  }

  function blockInvalidQuantityPaste(event) {
    const input = event.target.closest(".line-quantity, #newItemQuantity");
    if (!input) return;
    const item = quantityInputItem(input);
    if (!item) return;
    const rule = quantityRule(item);
    const pasted = event.clipboardData?.getData("text")?.trim() || "";
    const pattern = rule.integer ? /^\d+$/ : new RegExp(`^\\d+(?:[.]\\d{0,${rule.decimals}})?$`);
    if (!pattern.test(pasted)) {
      event.preventDefault();
      showToast(`${item.unit}の数量は${quantityLabel(rule)}です`);
    }
  }

  let toastTimer;
  let masters = loadMasters();
  let recoverableDraft = loadSavedEstimate();
  let estimate = emptyEstimate();
  let editorMasterId = estimate.masterId;
  let saveTimer;
  let sessionDirty = false;
  const recentlyImportedSurveyLineIds = new Set();

  function eraLabel(year) {
    return `令和${year - 2018}年度`;
  }

  function verificationLabel(master) {
    if (master.verificationStatus === "verified") return "検証済み";
    if (master.verificationStatus === "standard-reference") return "全国標準";
    if (master.verificationStatus === "official-reference") return "公開基準参照・要確認";
    return "利用者作成";
  }

  function sourceListHtml(master) {
    const entries = Array.isArray(master.sourceLinks) && master.sourceLinks.length ? master.sourceLinks : (master.sources || []);
    return entries.map((entry) => {
      if (typeof entry === "string") return `<li>${h(entry)}</li>`;
      const label = h(entry.label || entry.note || "出典");
      const url = String(entry.url || "");
      if (!/^https:\/\//i.test(url)) return `<li>${label}</li>`;
      return `<li><a href="${h(url)}" target="_blank" rel="noopener noreferrer">${label}</a></li>`;
    }).join("");
  }

  function sourceTableHtml(master) {
    const entries = Array.isArray(master.sourceLinks) && master.sourceLinks.length ? master.sourceLinks : (master.sources || []);
    return entries.map((entry) => {
      const normalized = typeof entry === "string" ? { label: entry, url: "" } : entry;
      const label = normalized.label || normalized.note || "出典";
      const url = String(normalized.url || "");
      const catalogSource = (officialSourceCatalog.sources || []).find((source) => source.url === url);
      const link = /^https:\/\//i.test(url) ? `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(label)}</a>` : h(label);
      const usage = catalogSource ? officialSourceUsage(catalogSource) : "選択マスターの出典・照合資料";
      const pages = catalogSource?.pages ? `${h(catalogSource.pages)}頁` : "—";
      const [status] = catalogSource ? officialSourceStatus(catalogSource) : ["マスター記載"];
      return `<tr><td>${link}</td><td>${h(usage)}</td><td>${pages}</td><td>${h(status)}</td></tr>`;
    }).join("") || '<tr><td colspan="4">出典資料が登録されていません。</td></tr>';
  }

  const sourceKindLabels = {
    standard: "積算基準書全編",
    reference: "積算基準参考資料",
    "measurement-material": "測量関係資料",
    "measurement-standard": "測量業務積算基準",
    "design-standard": "土木設計業務等積算基準",
    "geology-standard": "地質調査積算基準",
    "reference-amendment": "参考資料改定内容",
    "standard-amendment-1": "標準積算基準書改定内容（1）",
    "standard-amendment-2": "標準積算基準書改定内容（2）",
    "standard-amendment-3": "標準積算基準書改定内容（3）",
    "standard-amendment-4": "標準積算基準書改定内容（4）",
    "role-prices": "設計業務委託等技術者単価"
  };

  function eraYear(year) {
    return `令和${Number(year) - 2018}年度`;
  }

  function officialSourceTitle(source) {
    return source.title || `${eraYear(source.fiscalYear)} ${source.jurisdictionName || "公式公開元"} ${sourceKindLabels[source.kind] || source.kind || "資料"}`;
  }

  function officialSourceUsage(source) {
    if (source.kind === "role-prices") return "技術者の日額単価に使用";
    if (source.jurisdictionCode === "gsi") return "作業規程・測量分類の確認資料";
    if (source.kind === "design-standard") return "設計歩掛の年度改定監査・一部固定値歩掛に使用";
    if (source.kind === "measurement-standard") return "測量歩掛・率の年度改定監査";
    if (source.kind === "geology-standard") return "地質歩掛・諸経費の年度改定監査";
    if (String(source.kind || "").includes("amendment")) return "年度改定差分の監査資料";
    return "原資料台帳・照合資料";
  }

  function officialSourceStatus(source) {
    if (source.kind === "role-prices") return ["計算採用", "verified"];
    if (source.auditStatus === "indexed") return ["取得・索引済み", "indexed"];
    if (source.acquisitionStatus === "acquired") return ["取得済み", "acquired"];
    return ["要確認", "pending"];
  }

  function surveySourceUsage(entry, source) {
    const label = String(entry?.label || "");
    if (label.includes("技術者単価") || source?.kind === "role-prices") return "測量技術者の日額単価";
    if (label.includes("第1編") || source?.kind === "base-measurement-standard") return "全国標準の基準書本体（継続適用部分）";
    if (label.includes("参考資料 第2編") || source?.kind === "base-reference-measurement") return "測量の補正式・適用条件の参考資料";
    if (label.includes("測量業務積算基準") || source?.kind === "measurement-standard") return "当該年度の測量積算基準・改定確認";
    if (label.includes("年度別")) return "国土交通省の年度別公式掲載ページ";
    return "測量マスターの出典・照合資料";
  }

  function selectedSurveySourceRows(master, item) {
    const links = Array.isArray(master.sourceLinks) ? master.sourceLinks.filter((entry) => typeof entry === "object") : [];
    const findLink = (word) => links.find((entry) => String(entry.label || "").includes(word));
    const fullBook = item?.source?.url ? item.source : findLink("第1編 測量業務") || links[0];
    const measurementStandard = findLink("測量業務積算基準");
    const rolePrices = findLink("技術者単価");
    const gsiRegulation = (officialSourceCatalog.sources || []).find((source) => source.jurisdictionCode === "gsi" && Number(source.fiscalYear) === Number(master.fiscalYear));
    const sourceLink = (entry, fallback) => entry?.url && /^https:\/\//i.test(entry.url)
      ? `<a href="${h(entry.url)}" target="_blank" rel="noopener noreferrer">${h(entry.label || fallback)}</a>`
      : h(entry?.label || fallback);
    const sourcePage = item?.source?.standardPage ? `p.${h(item.source.standardPage)}${item.source.ratioPage ? `／直接経費率 p.${h(item.source.ratioPage)}` : ""}` : "現行全編の項目別ページ未対応";
    const rows = [
      ["基準書本体・歩掛", sourceLink(fullBook, "国土交通省 標準積算基準書 第1編 測量業務"), sourcePage],
      ["年度の積算基準・改定確認", sourceLink(measurementStandard, `${eraYear(master.fiscalYear)} 国土交通省 測量業務積算基準`), "年度・適用内容を確認"],
      ["技術者単価", sourceLink(rolePrices, `${eraYear(master.fiscalYear)} 設計業務委託等技術者単価`), `${eraYear(master.rateYear || master.fiscalYear)}適用`]
    ];
    if (item?.source?.ratioUrl) rows.push(["機械経費等", sourceLink({url:item.source.ratioUrl}, "国土交通省　経費の算出方法"), "対象工程の共通経費"]);
    if (gsiRegulation) rows.push(["作業規程上の分類", `<a href="${h(gsiRegulation.url)}" target="_blank" rel="noopener noreferrer">${h(officialSourceTitle(gsiRegulation))}</a>`, h(regulationPathForItem(item))]);
    return rows;
  }

  function renderSelectedSurveySources(item) {
    const body = $("selectedItemSourceBody");
    if (!body) return;
    body.innerHTML = item ? selectedSurveySourceRows(activeMaster(), item).map(([use, source, location]) => `<li><strong>${h(use)}</strong>${source}<small>${location}</small></li>`).join("") : "<li>測量項目を選択してください。</li>";
  }

  function renderGuideSourceLedger(resetYear = false) {
    const yearSelect = $("guideSourceYear");
    const body = $("guideSourceLedgerBody");
    if (!yearSelect || !body) return;
    const preferredYear = Number(estimate.consulting?.fiscalYear || activeMaster().fiscalYear || 2026);
    if (resetYear || !yearSelect.value) yearSelect.value = String(preferredYear);
    const fiscalYear = Number(yearSelect.value || preferredYear);
    const surveyMaster = masters.find((master) => Number(master.fiscalYear) === fiscalYear && master.scopeStatus === "national-standard-reference") || activeMaster();
    const rows = (surveyMaster.sourceLinks || []).filter((entry) => typeof entry === "object");
    body.innerHTML = rows.map((entry) => {
      const source = (officialSourceCatalog.sources || []).find((candidate) => candidate.url === entry.url);
      const [status, statusClass] = source ? officialSourceStatus(source) : [String(entry.label || "").includes("年度別") ? "公式掲載ページ" : "マスター記載", "pending"];
      const sha = source?.sha256 ? `<small>SHA-256 ${h(source.sha256.slice(0, 12))}…</small>` : "";
      const link = /^https:\/\//i.test(entry.url || "") ? `<a href="${h(entry.url)}" target="_blank" rel="noopener noreferrer">${h(entry.label || officialSourceTitle(source || {}))}</a>` : h(entry.label || "出典資料");
      return `<tr><td>${h(source?.jurisdictionName || (String(entry.label || "").includes("国土交通省") ? "国土交通省" : surveyMaster.authority || "—"))}</td><td>${link}${sha}</td><td class="source-use-status">${h(surveySourceUsage(entry, source))}</td><td class="source-page">${source?.pages ? `${h(source.pages)}頁` : "—"}</td><td><span class="scope-status ${h(statusClass)}">${h(status)}</span></td></tr>`;
    }).join("") || '<tr><td colspan="5">この年度の公式資料台帳は未収録です。</td></tr>';
    $("guideSourceLedgerSummary").textContent = `${eraYear(fiscalYear)}：この測量マスターが使用・照合する公式PDF・資料 ${rows.length}件。`;
  }

  function jurisdictionName(code) {
    return window.SEKISAN_JURISDICTIONS?.find((entry) => entry.code === String(code))?.name || "地域未設定";
  }

  function submissionJurisdictions() {
    return (window.SEKISAN_JURISDICTIONS || []).filter((entry) => entry.code === "mlit");
  }

  function normalizeSubmissionJurisdictionCode(code) {
    return submissionJurisdictions().some((entry) => entry.code === String(code)) ? String(code) : "";
  }

  function applyVerifiedWorkItemExpansions(master) {
    if (!Array.isArray(master.workItems)) return master;
    (window.SEKISAN_VERIFIED_WORK_ITEM_EXPANSIONS || [])
      .filter((entry) => Number(entry.fiscalYear) === Number(master.fiscalYear))
      .forEach((entry) => {
        const replaceIndex = master.workItems.findIndex((item) => item.code === entry.replaceCode);
        if (replaceIndex < 0 || master.workItems.some((item) => entry.items.some((expanded) => expanded.code === item.code))) return;
        master.workItems.splice(replaceIndex, 1, ...clone(entry.items));
        master.runtimeExpansions = [...(master.runtimeExpansions || []), {
          replaceCode: entry.replaceCode,
          itemCount: entry.items.length,
          sourceLabel: entry.sourceLabel,
          sourceUrl: entry.sourceUrl
        }];
      });
    return master;
  }

  function normalizeMasterMetadata(master, fallbackCode = defaultJurisdictionCode) {
    master.jurisdictionCode = String(master.jurisdictionCode || fallbackCode).padStart(2, "0");
    master.jurisdictionName = jurisdictionName(master.jurisdictionCode);
    master.jurisdictionType = master.jurisdictionCode === "mlit" ? "national" : "prefecture";
    master.verificationStatus = master.verificationStatus || "user-supplied";
    master.scopeStatus = master.scopeStatus === "rate-comparison" ? "retired-comparison" : (master.scopeStatus || "user-custom");
    return applyVerifiedWorkItemExpansions(master);
  }

  function bundledNationalStandardMasters() {
    return (window.SEKISAN_NATIONAL_STANDARD_MASTERS || []).map((entry) => {
      const master = clone(entry);
      master.catalogEntryId = master.id;
      master.catalogManaged = true;
      master.bundled = true;
      master.virtualReference = false;
      return normalizeMasterMetadata(master, "mlit");
    });
  }

  function loadMasters() {
    let stored = [];
    try { stored = JSON.parse(localStorage.getItem(MASTER_KEY) || "[]"); } catch (_) { stored = []; }
    if (!Array.isArray(stored)) stored = [];
    const national = bundledNationalStandardMasters();
    const reservedIds = new Set(national.map((master) => master.id));
    const downloadedStandards = stored
      .filter((master) => master && !reservedIds.has(master.id) && master.catalogManaged && master.jurisdictionCode === "mlit" && master.verificationStatus === "standard-reference")
      .map((master) => normalizeMasterMetadata(master, "mlit"));
    const custom = stored
      .filter((master) => master && !reservedIds.has(master.id) && master.id !== legacyMlitMasterId && master.id !== "r8-tokushima-2026" && (!master.catalogManaged || master.scopeStatus === "user-custom" && master.verificationStatus === "user-supplied") && master.scopeStatus !== "rate-comparison" && master.scopeStatus !== "retired-comparison" && master.scopeStatus !== "national-standard-reference")
      .map((master) => markCustomMaster(master));
    return [...national, ...downloadedStandards, ...custom].sort((a, b) => num(b.fiscalYear) - num(a.fiscalYear));
  }

  function emptyEstimate() {
    const today = new Date();
    const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return {
      schemaVersion: 4,
      masterId: masters.find((master) => master.id === defaultMasterId)?.id || masters[0]?.id || defaultMasterId,
      submissionJurisdictionCode: "mlit",
      projectName: "",
      projectInfo: defaultProjectInfo(),
      caseFile: defaultCaseFile(),
      date: localDate,
      memo: "",
      report: defaultReportSettings(localDate),
      lines: [],
      consulting: defaultConsultingState(),
      conditionMemory: defaultConditionMemory(),
      workflowState: defaultWorkflowState(),
      costs: { travel: 0, lodging: 0, registration: 0, roundtrip: 0, baseCost: 0, other: 0, inspection: 0 },
      options: { useElectronicDeliverable: true, useFourSignificantDigits: true, adjustBusinessPrice: true, travelMode: "noLodging", safetyRate: 0, taxRate: masters.find((master) => master.id === defaultMasterId)?.taxRate ?? masters[0]?.taxRate ?? .1 }
    };
  }

  function defaultProjectInfo() {
    return { orderingParty: "", department: "", contactName: "", workLocation: "", contractPeriod: "", documentNumber: "", documentDate: "" };
  }

  function defaultCaseFile() {
    return { schemaVersion: 1, sources: [] };
  }

  function defaultConsultingState() {
    return {
      schemaVersion: 1,
      fiscalYear: 2026,
      lines: [],
      costs: { designDirectExpenses: 0, geologyDirectNonLabor: 0, geologyIndirect: 0, geologyExcluded: 0 },
      options: { includeSurvey: false, electronicMode: "none", adjustBusinessPrice: true, taxRate: 0.1 }
    };
  }

  function defaultConditionMemory() {
    return {
      survey: { values: {} },
      design: { values: {} },
      planning: { values: {} },
      geology: { values: {} }
    };
  }

  function normalizedConditionMemory(saved = {}) {
    const defaults = defaultConditionMemory();
    Object.keys(defaults).forEach((scope) => {
      const values = saved?.[scope]?.values;
      if (values && typeof values === "object" && !Array.isArray(values)) defaults[scope].values = clone(values);
    });
    return defaults;
  }

  function defaultWorkflowState() {
    return {
      survey: { keyword: "all", category: "" },
      consulting: {
        keywords: { design: "all", planning: "all", geology: "all" },
        groups: { design: "", planning: "", geology: "" }
      },
      documentImport: {
        kind: "survey",
        keywords: { design: "all", survey: "all", planning: "all", geology: "all" },
        surveyRegulationGroup: "",
        surveyCategory: "",
        consultingGroups: { design: "", planning: "", geology: "" }
      }
    };
  }

  function normalizedWorkflowState(saved = {}) {
    const defaults = defaultWorkflowState();
    defaults.survey = Object.assign(defaults.survey, saved.survey || {});
    defaults.consulting.keywords = Object.assign(defaults.consulting.keywords, saved.consulting?.keywords || {});
    defaults.consulting.groups = Object.assign(defaults.consulting.groups, saved.consulting?.groups || {});
    defaults.documentImport = Object.assign(defaults.documentImport, saved.documentImport || {});
    defaults.documentImport.keywords = Object.assign(defaultWorkflowState().documentImport.keywords, saved.documentImport?.keywords || {});
    defaults.documentImport.consultingGroups = Object.assign(defaultWorkflowState().documentImport.consultingGroups, saved.documentImport?.consultingGroups || {});
    return defaults;
  }

  function conditionMemory(scope) {
    estimate.conditionMemory = normalizedConditionMemory(estimate.conditionMemory);
    return estimate.conditionMemory[scope];
  }

  function workflowState() {
    estimate.workflowState = normalizedWorkflowState(estimate.workflowState);
    return estimate.workflowState;
  }

  function emptyIssuerProfile() {
    return Object.fromEntries(issuerProfileFields.map((field) => [field, ""]));
  }

  function loadIssuerProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(ISSUER_PROFILE_KEY) || "null");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return emptyIssuerProfile();
      return Object.fromEntries(issuerProfileFields.map((field) => [field, String(saved[field] || "").slice(0, 300)]));
    } catch (_) {
      return emptyIssuerProfile();
    }
  }

  function persistIssuerProfile(report = {}) {
    const profile = Object.fromEntries(issuerProfileFields.map((field) => [field, String(report[field] || "").slice(0, 300)]));
    try { localStorage.setItem(ISSUER_PROFILE_KEY, JSON.stringify(profile)); }
    catch (_) { showToast("自社情報を端末に保存できません。積算書ファイルを保存してください"); }
  }

  function defaultReportSettings(localDate = "") {
    return {
      clientName: "",
      quoteNumber: "",
      issueDate: localDate,
      validity: "見積日より30日間",
      delivery: "別途協議",
      paymentTerms: "成果品納入・検収後",
      remarks: "",
      ...loadIssuerProfile(),
      sections: { quote: true, summary: true, breakdown: true, unitDetail: false, conditions: false }
    };
  }

  function readData(text) {
    return JSON.parse(text, (key, value) => {
      if (["__proto__", "prototype", "constructor"].includes(key)) throw new Error("データに不正なキーがあります");
      return value;
    });
  }

  function markCustomMaster(master) {
    delete master.catalogManaged;
    delete master.catalogEntryId;
    master.bundled = false;
    master.scopeStatus = "user-custom";
    master.verificationStatus = "user-supplied";
    return normalizeMasterMetadata(master);
  }

  function validateCustomMaster(master) {
    if (!master?.roles || !master.workItems?.length || !Array.isArray(master.workItems) ||
        !Number.isInteger(master.fiscalYear) || master.fiscalYear < 2000 || master.fiscalYear > 2200 ||
        !Object.keys(master.roles).length || Object.values(master.roles).some(r => !Number.isSafeInteger(r?.price) || r.price <= 0)) {
      throw new Error("年度、技術者単価または作業項目を確認してください");
    }
    if (!master.overhead || !["a", "b", "lowerRate", "upperRate", "lowerLimit", "upperLimit"].every(key => Number.isFinite(master.overhead[key])) ||
        !Array.isArray(master.safetyRates) || !master.safetyRates.some(row => row.rate === 0) ||
        master.safetyRates.some(row => !Number.isFinite(row.rate) || row.rate < 0 || row.rate > 1) ||
        !Number.isFinite(master.taxRate) || master.taxRate < 0 || master.taxRate > 1) throw new Error("諸経費率・安全費率・税率の定義を確認してください");
    const codes = new Set();
    for (const item of master.workItems) {
      if (typeof item?.code !== "string" || !item.code || codes.has(item.code) || !(item.standardQuantity > 0) || !item.unit || !item.name ||
          !Array.isArray(item.correctionRules || []) || (item.correctionRules || []).some(rule => !rule.id || !(isMatrixRule(rule) ? rule.rates && rule.dimensions.every(d => d.options?.length) : rule.options?.length)) ||
          Object.keys(item.laborDays || {}).some(key => !Object.hasOwn(master.roles, key))) {
        throw new Error("作業コード、標準数量または職種に誤りがあります");
      }
      codes.add(item.code);
    }
    if (master.sourceLinks && !Array.isArray(master.sourceLinks)) throw new Error("資料一覧の形式を確認してください");
    return markCustomMaster(master);
  }

  function normalizeDraft(saved) {
    if (!Array.isArray(saved?.lines) || !Array.isArray(saved.consulting?.lines ?? []) || !Array.isArray(saved.consulting?.additionalCosts ?? [])) throw new Error("積算書の明細形式が違います");
    const base = emptyEstimate();
    const draft = { ...base, ...saved };
    if ([legacyMlitMasterId, "r8-tokushima-2026"].includes(draft.masterId)) draft.masterId = defaultMasterId;
    const master = masters.find(entry => entry.id === draft.masterId);
    if (!master) throw new Error("積算書に指定された単価セットが見つかりません。元の端末で編集版の単価を含む積算書を保存してください");
    draft.submissionJurisdictionCode = normalizeSubmissionJurisdictionCode(draft.submissionJurisdictionCode);
    draft.projectInfo = { ...base.projectInfo, ...saved.projectInfo };
    draft.caseFile = { ...base.caseFile, ...saved.caseFile, sources: Array.isArray(saved.caseFile?.sources) ? saved.caseFile.sources : [] };
    draft.costs = { ...base.costs, ...saved.costs };
    draft.options = { ...base.options, ...saved.options };
    if (!Number.isFinite(draft.options.safetyRate) || draft.options.safetyRate < 0 || draft.options.safetyRate > 1 || !["noLodging","lodging","manual"].includes(draft.options.travelMode)) throw new Error("旅費または安全費の条件を確認してください");
    draft.consulting = { ...base.consulting, ...saved.consulting, fiscalYear: master.fiscalYear,
      costs: { ...base.consulting.costs, ...saved.consulting?.costs },
      options: { ...base.consulting.options, ...saved.consulting?.options } };
    draft.conditionMemory = normalizedConditionMemory(saved.conditionMemory);
    draft.workflowState = normalizedWorkflowState(saved.workflowState);
    draft.report = { ...defaultReportSettings(draft.date), ...saved.report, sections: { ...base.report.sections, ...saved.report?.sections } };
    if ([draft.projectName, draft.memo, draft.date, draft.report.clientName, draft.report.companyName].some(value => typeof value !== "string") ||
        [draft.options, draft.consulting.options].some(options => !(options.taxRate >= 0 && options.taxRate <= 1)) ||
        [draft.costs, draft.consulting.costs].some(group => Object.values(group).some(value => !(Number.isFinite(Number(value)) && value >= 0)))) throw new Error("基本情報、税率または費用が不正です");
    for (const lines of [draft.lines, draft.consulting.lines, draft.consulting.additionalCosts || []]) {
      const ids = new Set();
      for (const [index, line] of lines.entries()) {
        if (!line || typeof line !== "object" || Array.isArray(line)) throw new Error("明細の形式を確認してください");
        line.id = String(line.id || "restored-" + index);
        if (ids.has(line.id)) throw new Error("明細の識別子が重複しています");
        ids.add(line.id);
      }
    }
    draft.lines = draft.lines.map(line => {
      if (!line.code || typeof line.code !== "string") throw new Error("作業コードがありません");
      const item = master.workItems.find(entry => entry.code === line.code);
      if (!item || line.unavailable) return line;
      const quantity = line.inputPending ? null : validatedQuantity(line.quantity, item, master);
      return { ...migrateSurveyLineToMaster(line, item, item), quantity, inputPending: quantity == null };
    });
    delete draft.customMaster;
    return draft;
  }

  function loadSavedEstimate() {
    try {
      const saved = readData(localStorage.getItem(ESTIMATE_KEY) || "null");
      if (!saved) return null;
      if (localStorage.getItem(ISSUER_PROFILE_KEY) === null && issuerProfileFields.some((field) => String(saved.report?.[field] || "").trim())) persistIssuerProfile(saved.report);
      return normalizeDraft(saved);
    } catch (error) {
      document.addEventListener("DOMContentLoaded", () => showToast("自動保存を復元できません。" + error.message), { once: true });
      return null;
    }
  }

  function hasDraftContent(draft) {
    if (!draft) return false;
    const hasConditionMemory = JSON.stringify(normalizedConditionMemory(draft.conditionMemory)) !== JSON.stringify(defaultConditionMemory());
    const workflow = normalizedWorkflowState(draft.workflowState);
    const hasWorkflowSelection = workflow.survey.keyword !== "all" || workflow.survey.category ||
      Object.values(workflow.consulting.keywords).some(keyword => keyword !== "all") ||
      JSON.stringify(workflow.documentImport) !== JSON.stringify(defaultWorkflowState().documentImport);
    const base = emptyEstimate();
    const changed = (group, defaults) => Object.keys(defaults).some(key => JSON.stringify(group?.[key]) !== JSON.stringify(defaults[key]));
    const extra = draft.consulting?.options;
    return Boolean(
      extra?.computerUseManual || (extra?.geologySafety?.mode && extra.geologySafety.mode !== "none") ||
      draft.masterId !== base.masterId || draft.consulting?.additionalCosts?.length || changed(draft.options, base.options) ||
      changed(draft.consulting?.options, base.consulting.options) || changed(draft.report, base.report) ||
      draft.projectName?.trim() || draft.memo?.trim() || Object.values(draft.projectInfo || {}).some((value) => String(value || "").trim()) || draft.caseFile?.sources?.length || draft.lines?.length ||
      draft.consulting?.lines?.length || Object.values(draft.consulting?.costs || {}).some((value) => num(value) !== 0) ||
      Object.values(draft.costs || {}).some((value) => num(value) !== 0) || hasConditionMemory || hasWorkflowSelection
    );
  }

  function activeMaster() {
    return masters.find((master) => master.id === estimate.masterId) || masters[0];
  }

  function editorMaster() {
    return masters.find((master) => master.id === editorMasterId) || activeMaster();
  }

  function persistMasters() {
    const stored = masters.filter((master) => !master.bundled && (master.catalogManaged || master.scopeStatus !== "national-standard-reference"));
    localStorage.setItem(MASTER_KEY, JSON.stringify(stored));
  }

  function persistEstimate() {
    const payload = Object.assign({}, estimate, { masterVersion: activeMaster().masterVersion, autosavedAt: new Date().toISOString() });
    clearTimeout(saveTimer);
    try { localStorage.setItem(ESTIMATE_KEY, JSON.stringify(payload)); }
    catch (_) {
      sessionDirty = true;
      $("saveState").textContent = "自動保存できません。積算書をファイルに保存してください";
      return false;
    }
    sessionDirty = false;
    $("saveState").textContent = "自動保存済み";
    return true;
  }

  function scheduleSave() {
    sessionDirty = true;
    $("saveState").textContent = "保存中…";
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persistEstimate, 250);
  }

  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
  }

  function renderDraftRecovery() {
    const panel = $("draftRecoveryPanel");
    const available = hasDraftContent(recoverableDraft);
    panel.hidden = !available;
    if (!available) return;
    const name = recoverableDraft.projectName?.trim() || "名称未入力の積算";
    const date = recoverableDraft.autosavedAt ? displayDate(recoverableDraft.autosavedAt.slice(0, 10)) : displayDate(recoverableDraft.date);
    $("draftRecoveryText").textContent = `「${name}」／${date}。必要な場合だけ復元してください。現在の入力画面は新規です。`;
  }

  function restoreSavedDraft() {
    if (!hasDraftContent(recoverableDraft)) return;
    if (hasDraftContent(estimate) && !confirm("現在の入力を前回の自動保存に置き換えますか？")) return;
    estimate = clone(recoverableDraft);
    projectChanged();
    editorMasterId = estimate.masterId;
    recoverableDraft = null;
    renderAll();
    document.dispatchEvent(new CustomEvent("ezsekisan:draftrestored"));
    renderDraftRecovery();
    persistEstimate();
    showToast("前回の自動保存データを復元しました");
  }

  function projectChanged() {
    clearTimeout(saveTimer);
    recentlyImportedSurveyLineIds.clear();
    if ($("surveyCloudGroup")) $("surveyCloudGroup").value = "";
    selectedSurveyQuantityKey = "";
    $("newItemQuantity").value = "";
    document.dispatchEvent(new CustomEvent("ezsekisan:projectchanged"));
  }

  function dismissSavedDraft() {
    recoverableDraft = null;
    renderDraftRecovery();
    showToast("新規画面のまま続けます");
  }

  function needsWorkArea(item) {
    return item.applicability?.unit === "km²" && item.unit !== "km²";
  }

  function applicabilityError(item, quantity, workArea) {
    const range = item.applicability;
    if (!range) return "";
    if (range.unit && range.unit !== item.unit && !needsWorkArea(item)) return "数量と適用範囲の単位が異なります。";
    const value = needsWorkArea(item) ? Number(workArea) : quantity;
    if (needsWorkArea(item) && (!(value > 0) || !Number.isFinite(value))) return "適用範囲を確認するため作業面積を入力してください。";
    return (range.minimum != null && value < range.minimum) || (range.maximum != null && value > range.maximum)
      ? "適用範囲は" + range.note + "です。" : "";
  }

  function conditionError(formula, raw) {
    if (!formula) return "";
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return formula.label + "に0より大きい値を入力してください。";
    if (formula.minimum != null && value < formula.minimum) return formula.label + "は" + formula.minimum + formula.unit + "以上です。";
    if (formula.maximum != null && value > formula.maximum) return formula.label + "は" + formula.maximum + formula.unit + "以下です。";
    return "";
  }

  function surveyLineError(line, item, master) {
    if (!item || line.unavailable) return "選択年度に対応する作業項目がありません。";
    if (!Number.isFinite(Number(line.correctionRate || 0))) return "手動変化率を確認してください。";
    if (line.inputPending || validatedQuantity(line.quantity, item, master) == null) return "数量未入力";
    const error = applicabilityError(item, line.quantity, line.workArea) || conditionError(item.conditionFormula, line.conditionValue);
    if (error) return error;
    for (const rule of item.correctionRules || []) {
      const rate = line.correctionSelections?.[rule.id];
      const values = line.correctionSelectionValues?.[rule.id];
      const missing = isMatrixRule(rule) ? !values || matrixRuleRate(rule, values) !== rate
        : !rule.options.some(opt => opt.rate === rate && opt.label === line.correctionSelectionLabels?.[rule.id]);
      if (missing) return rule.label + "を選択してください。";
    }
    if (item.pricingMode === "manualUnitPrice" && (!(line.manualUnitPrice > 0) || !Number.isSafeInteger(Number(line.manualUnitPrice)))) return "別途算定単価に1円以上の整数を入力してください。";
    const calculated = window.SekisanEngine.calculateItem({ ...line, masterItem: item }, master, estimate.options);
    if (!Number.isSafeInteger(calculated.total)) return "金額が計算できる範囲を超えています。";
    if (!(calculated.correctionFactor > 0)) return "適用係数が0以下です。手動追加率と条件を確認してください。";
    if (calculated.total <= 0) return "金額が0円です。数量と条件を確認してください。";
    return "";
  }

  function currentResult() {
    const master = activeMaster();
    const lines = estimate.lines.map((line) => ({ ...line, masterItem: master.workItems.find((item) => item.code === line.code) }))
      .filter((line) => !line.inputPending && !surveyLineError(line, line.masterItem, master));
    const result = window.SekisanEngine.calculateEstimate({ ...estimate, lines }, master);
    result.pointCloudIssues = new Map();
    for (const line of lines) {
      if (!line.masterItem.pointCloudDetail) continue;
      const reason = window.SekisanEngine.pointCloudIssue(line,lines);
      if (reason) result.pointCloudIssues.set(line.id, reason);
    }
    return result;
  }

  function populateMasterSelects() {
    const active = activeMaster();
    estimate.submissionJurisdictionCode = normalizeSubmissionJurisdictionCode(estimate.submissionJurisdictionCode);
    $("jurisdictionSelect").innerHTML = `<option value="">提出先を選択しない</option>` + submissionJurisdictions().map((region) => `<option value="${region.code}">${h(region.name)}</option>`).join("");
    $("jurisdictionSelect").value = estimate.submissionJurisdictionCode;
    const selectableMasters = masters.slice().sort((a, b) => num(b.fiscalYear) - num(a.fiscalYear) || String(a.label).localeCompare(String(b.label), "ja"));
    $("fiscalYearSelect").innerHTML = selectableMasters.map((master) => `<option value="${h(master.id)}">${h(eraLabel(master.fiscalYear))}｜${h(master.verificationStatus === "standard-reference" ? "国土交通省・全国標準" : "編集版・" + master.label)}</option>`).join("");
    $("fiscalYearSelect").value = active.id;
    const editorMasters = masters;
    if (!editorMasters.some((master) => master.id === editorMasterId)) editorMasterId = active.id;
    const options = editorMasters.map((master) => `<option value="${h(master.id)}">${h(master.jurisdictionName)}｜${h(eraLabel(master.fiscalYear))}｜${h(master.label)}${master.bundled ? "（初期収録）" : ""}</option>`).join("");
    $("masterEditorSelect").innerHTML = options;
    $("masterEditorSelect").value = editorMasterId;
    $("masterJurisdiction").innerHTML = (window.SEKISAN_JURISDICTIONS || []).map((region) => `<option value="${region.code}">${h(region.name)}</option>`).join("");
    const standardYears = [...new Set(masters.filter((master) => master.jurisdictionCode === "mlit" && master.verificationStatus === "standard-reference").map((master) => master.fiscalYear))].sort();
    $("masterCoverageStatus").textContent = `国土交通省・全国標準の令和${standardYears.map((year) => year - 2018).join("・")}年度を収録。見積提出先は「選択しない」または「国土交通省（全国標準）」だけです。`;
  }

  function populateCategories() {
    const master = activeMaster();
    const scopedItems = surveyItemsForScope(master);
    renderSurveyKeywords(scopedItems);
    const keywordItems = surveyItemsForKeyword(scopedItems);
    const categories = [...new Set(keywordItems.map((item) => item.category))];
    const savedCategory = workflowState().survey.category;
    const previous = savedCategory;
    $("categorySelect").innerHTML = (categories.length > 1 ? `<option value="">すべての作業区分</option>` : "") + categories.map((category) => `<option>${h(category)}</option>`).join("");
    $("categorySelect").value = categories.includes(previous) ? previous : (categories.length === 1 ? categories[0] : "");
    workflowState().survey.category = $("categorySelect").value;
    populateItems();
    renderSurveyScopeLabels();
  }

  function populateItems() {
    const master = activeMaster();
    const category = $("categorySelect").value;
    const previous = $("itemSelect").value;
    const filtered = surveyItemsForKeyword(surveyItemsForScope(master)).filter((item) =>
      !category || item.category === category
    );
    $("itemSelect").innerHTML = filtered.map((item) => `<option value="${h(item.code)}">${h(item.code)}｜${h(item.name)}</option>`).join("");
    if (filtered.some((item) => item.code === previous)) $("itemSelect").value = previous;
    updateSelectedItemMeta();
  }

  function updateSelectedItemMeta() {
    const item = activeMaster().workItems.find((entry) => entry.code === $("itemSelect").value);
    if (!item) {
      selectedSurveyQuantityKey = "";
      $("newItemQuantityLabel").textContent = "積算数量";
      $("newItemQuantity").value = "";
      $("selectedItemMeta").innerHTML = "<strong>適用できる測量歩掛がありません。</strong>";
      $("surveyConditionFields").innerHTML = "";
      updateSurveyAddState(null);
      renderSelectedSurveySources(null);
      return;
    }
    $("newItemQuantityLabel").textContent = `積算数量（${item.unit}）`;
    const quantityKey = `${activeMaster().id}:${item.code}`;
    if (selectedSurveyQuantityKey !== quantityKey) $("newItemQuantity").value = "";
    selectedSurveyQuantityKey = quantityKey;
    applyQuantityInputRule($("newItemQuantity"), item);
    const qRule = quantityRule(item);
    const standard = window.SekisanEngine.calculateItem({ masterItem: item, quantity: item.standardQuantity, correctionRate: 0, conditionValue: item.conditionFormula?.default }, activeMaster(), estimate.options);
    $("selectedItemMeta").innerHTML = `<strong>${h(item.name)}</strong><span>標準単位：${numberFormat.format(item.standardQuantity)} ${h(item.unit)}／数量入力：${h(quantityLabel(qRule))}</span><small>${h(regulationPathForItem(item))}</small><small>${item.pricingMode === "manualUnitPrice" ? "追加後に明細の入力単価欄で金額を入力してください。" : `標準直接費 ${yen.format(standard.standardDirect)}${standard.totalUnitPrice != null && standard.standardPrecision ? " ＋ 標準精度管理費 " + yen.format(standard.standardPrecision) : ""} → ${numberFormat.format(standard.priceQuantity)}${h(item.unit)}当り ${yen.format(standard.totalUnitPrice ?? standard.standardUnitPrice)}（補正前）`}</small>`;
    renderSurveyConditionFields(item);
    updateSurveyAddState(item);
    renderSelectedSurveySources(item);
  }

  function isMatrixRule(rule) {
    return rule?.type === "matrix" && Array.isArray(rule.dimensions) && rule.dimensions.length > 0;
  }

  function matrixRuleValues(rule, source = null) {
    return Object.fromEntries((rule.dimensions || []).map((dimension) => {
      const requested = source?.[dimension.id] ?? rule.defaultValues?.[dimension.id] ?? "";
      const valid = (dimension.options || []).some((option) => String(option.value) === String(requested));
      return [dimension.id, valid ? String(requested) : ""];
    }));
  }

  function matrixRuleKey(rule, values) {
    return (rule.dimensions || []).map((dimension) => String(values?.[dimension.id] ?? "")).join("|");
  }

  function matrixRuleRate(rule, values) {
    const value = rule.rates?.[matrixRuleKey(rule, values)];
    return Number.isFinite(value) ? value : null;
  }

  function matrixRuleLabel(rule, values) {
    return (rule.dimensions || []).map((dimension) => {
      const option = (dimension.options || []).find((entry) => String(entry.value) === String(values?.[dimension.id]));
      return `${dimension.label}：${option?.label || "未選択"}`;
    }).join("／");
  }

  function matrixValuesFrom(root, rule, selectorClass) {
    const values = {};
    for (const dimension of rule.dimensions || []) {
      const select = root.querySelector(`.${selectorClass}[data-rule="${CSS.escape(rule.id)}"][data-dimension="${CSS.escape(dimension.id)}"]`);
      if (!select?.value) return null;
      values[dimension.id] = select.value;
    }
    return values;
  }

  function renderSurveyConditionFields(item) {
    const applicability = item.applicability
      ? `<details class="consulting-applicability"><summary>適用範囲</summary><ol><li>${h(item.applicability.note)}</li></ol></details>`
      : "";
    const lastGroup = $("surveyCloudGroup")?.value || "";
    const groupField = item.pointCloudBundle ? `<label class="field"><span>作業グループ（任意）</span><input id="surveyCloudGroup" type="text" maxlength="60" value="${h(lastGroup)}" placeholder="例　A工区"><small>同じ範囲の工程は同じ名前と面積にします。空欄同士も同じグループです。${item.pointCloudDetail && item.expenseFormula ? "一部工程だけでも共通機械経費等は1回分を計上します。部分委託時は計上範囲を確認してください。" : ""}</small></label>` : "";
    const areaInput = needsWorkArea(item) ? '<label class="field"><span>作業面積（km²）</span><input type="number" id="surveyWorkArea" min="0" step=".001" placeholder="適用範囲の確認用"></label>' : "";
    const conditionInput = item.conditionFormula
      ? `<label class="field"><span>${h(item.conditionFormula.label)}（${h(item.conditionFormula.unit)}）</span><input id="surveyConditionValue" type="number" min="0" step="0.1" inputmode="decimal" value="${h(item.conditionFormula.default)}"><small>${h(item.conditionFormula.note || "入力値から規定の補正係数を自動計算します。")}</small></label>`
      : "";
    const correctionInputs = (item.correctionRules || []).map((rule) => {
      if (!isMatrixRule(rule)) return `<label class="field"><span>${h(rule.label)}</span><select class="survey-rule-condition" data-rule="${h(rule.id)}"><option value="">選択してください</option>${(rule.options || []).map((option) => `<option value="${h(option.rate)}" data-condition-label="${h(option.label)}">${h(option.label)}（${option.rate >= 0 ? "+" : ""}${h(enginePercent(option.rate))}%）</option>`).join("")}</select></label>`;
      const defaults = matrixRuleValues(rule);
      const dimensions = rule.dimensions.map((dimension) => `<label class="field survey-matrix-dimension"><span>${h(dimension.label)}</span><select class="survey-rule-matrix" data-rule="${h(rule.id)}" data-dimension="${h(dimension.id)}"><option value="">選択してください</option>${(dimension.options || []).map((option) => `<option value="${h(option.value)}" ${String(option.value) === defaults[dimension.id] ? "selected" : ""}>${h(option.label)}</option>`).join("")}</select></label>`).join("");
      return `<div class="survey-matrix-field"><strong>${h(rule.label)}</strong><div class="survey-matrix-grid">${dimensions}</div>${rule.note ? `<small>${h(rule.note)}</small>` : ""}</div>`;
    }).join("");
    const formulas = [];
    if (item.correctionRules?.some(rule => rule.id === "curves")) formulas.push("1km当たりの曲線数は（単曲線数＋クロソイド数×2）÷延長kmを整数に四捨五入します。");
    if (item.conditionFormula) formulas.push(`${item.conditionFormula.label}：補正係数＝${item.conditionFormula.a}×入力値${item.conditionFormula.b >= 0 ? "+" : ""}${item.conditionFormula.b}`);
    if (item.quantityFormula?.note) formulas.push(item.quantityFormula.note);
    const formulaDetails = formulas.length ? `<details class="consulting-formula-list"><summary>基準書の補正式・数量式</summary><ol>${formulas.map((formula) => `<li>${h(formula)}</li>`).join("")}</ol></details>` : "";
    const manualNote = item.manualCostNote ? `<p class="consulting-incomplete-rule">要確認：${h(item.manualCostNote)}</p>` : "";
    const noConditions = !applicability && !conditionInput && !correctionInputs && !formulaDetails
      ? "<p>この作業項目に選択が必要な適用条件・補正はありません。</p>"
      : "";
    $("surveyConditionFields").innerHTML = `<fieldset><legend>測量積算基準の適用範囲・条件表・補正</legend>${groupField}${areaInput}${conditionInput}${correctionInputs}${applicability}${formulaDetails}${manualNote}${noConditions}</fieldset>`;
    applySurveyConditionMemory(item);
  }

  function normalizedConditionLabel(label) {
    return String(label || "").replace(/^標準[：・]?\s*/, "").replace(/（標準）/g, "").trim();
  }

  function surveyConditionValueMemoryKey(item) {
    if (!item?.conditionFormula) return "";
    return `condition-value:${normalizedConditionLabel(item.conditionFormula.label)}:${String(item.conditionFormula.unit || "").trim()}`;
  }

  function applySurveyConditionMemory(item) {
    const memory = conditionMemory("survey").values;
    for (const rule of item.correctionRules || []) {
      const saved = memory[rule.id];
      if (isMatrixRule(rule)) {
        const values = matrixRuleValues(rule, saved?.values);
        for (const dimension of rule.dimensions) {
          const select = $("surveyConditionFields").querySelector(`.survey-rule-matrix[data-rule="${CSS.escape(rule.id)}"][data-dimension="${CSS.escape(dimension.id)}"]`);
          if (select) select.value = values[dimension.id];
        }
        continue;
      }
      if (!saved?.label) continue;
      const select = $("surveyConditionFields").querySelector(`.survey-rule-condition[data-rule="${CSS.escape(rule.id)}"]`);
      const option = [...(select?.options || [])].find((candidate) => candidate.dataset.conditionLabel
        && normalizedConditionLabel(candidate.dataset.conditionLabel) === normalizedConditionLabel(saved.label));
      if (option) select.selectedIndex = option.index;
    }
    const valueKey = surveyConditionValueMemoryKey(item);
    const valueInput = $("surveyConditionFields").querySelector("#surveyConditionValue");
    if (valueKey && valueInput && Object.prototype.hasOwnProperty.call(memory, valueKey)) valueInput.value = String(memory[valueKey]);
  }

  function rememberSurveyConditionSelections(item = activeMaster().workItems.find((entry) => entry.code === $("itemSelect").value)) {
    const memory = conditionMemory("survey").values;
    $("surveyConditionFields").querySelectorAll(".survey-rule-condition").forEach((select) => {
      const selected = select.selectedOptions[0];
      if (!select.value || !selected?.dataset.conditionLabel) delete memory[select.dataset.rule];
      else memory[select.dataset.rule] = { label: selected.dataset.conditionLabel, rate: num(select.value) };
    });
    for (const rule of item?.correctionRules || []) {
      if (!isMatrixRule(rule)) continue;
      const values = matrixValuesFrom($("surveyConditionFields"), rule, "survey-rule-matrix");
      const rate = values ? matrixRuleRate(rule, values) : null;
      if (!values || rate === null) delete memory[rule.id];
      else memory[rule.id] = { label: matrixRuleLabel(rule, values), rate, values };
    }
    const valueKey = surveyConditionValueMemoryKey(item);
    const valueInput = $("surveyConditionFields").querySelector("#surveyConditionValue");
    if (valueKey && valueInput) {
      if (String(valueInput.value || "").trim() === "") delete memory[valueKey];
      else memory[valueKey] = Math.max(0, num(valueInput.value));
    }
    scheduleSave();
  }

  function enginePercent(rate) {
    return Number((num(rate) * 100).toFixed(3));
  }

  function surveyPresetValidation(item = activeMaster().workItems.find((entry) => entry.code === $("itemSelect").value)) {
    if (!item) return { valid: false, reason: "作業項目を選択してください。", focusSelector: "#itemSelect" };
    if (String($("newItemQuantity").value || "").trim() === "") return { valid: false, reason: "積算数量を入力してください。", focusSelector: "#newItemQuantity" };
    const quantity = validatedQuantity($("newItemQuantity").value, item);
    if (!(quantity > 0)) return { valid: false, reason: "積算数量は0より大きい値を入力してください。", focusSelector: "#newItemQuantity" };
    const area = $("surveyWorkArea")?.value;
    const rangeError = applicabilityError(item, quantity, area);
    if (rangeError) return { valid: false, reason: rangeError, focusSelector: needsWorkArea(item) ? "#surveyWorkArea" : "#newItemQuantity" };
    const correctionSelections = {};
    const correctionSelectionLabels = {};
    const correctionSelectionValues = {};
    for (const rule of item.correctionRules || []) {
      if (isMatrixRule(rule)) {
        const values = matrixValuesFrom($("surveyConditionFields"), rule, "survey-rule-matrix");
        if (!values) return { valid: false, reason: `条件表「${rule.label}」の測量幅と測点間隔を選択してください。`, focusSelector: `.survey-rule-matrix[data-rule="${CSS.escape(rule.id)}"]` };
        const rate = matrixRuleRate(rule, values);
        if (rate === null) return { valid: false, reason: `条件表「${rule.label}」の組合せを確認してください。`, focusSelector: `.survey-rule-matrix[data-rule="${CSS.escape(rule.id)}"]` };
        correctionSelections[rule.id] = rate;
        correctionSelectionLabels[rule.id] = matrixRuleLabel(rule, values);
        correctionSelectionValues[rule.id] = values;
        continue;
      }
      const select = $("surveyConditionFields").querySelector(`.survey-rule-condition[data-rule="${CSS.escape(rule.id)}"]`);
      if (!select || select.value === "") return { valid: false, reason: `条件表「${rule.label}」を選択してください。`, focusSelector: `.survey-rule-condition[data-rule="${CSS.escape(rule.id)}"]` };
      const selected = select.selectedOptions[0];
      correctionSelections[rule.id] = num(select.value);
      correctionSelectionLabels[rule.id] = selected?.dataset.conditionLabel || selected?.textContent?.trim() || "";
    }
    const conditionInput = $("surveyConditionFields").querySelector("#surveyConditionValue");
    const conditionValue = conditionInput ? Number(conditionInput.value) : item.conditionFormula?.default;
    const valueError = conditionError(item.conditionFormula, conditionValue);
    if (valueError) return { valid: false, reason: valueError, focusSelector: "#surveyConditionValue" };
    return { valid: true, reason: "必要な数量・条件が入力済みです。追加できます。", quantity, workArea: area ? Number(area) : undefined, correctionSelections, correctionSelectionLabels, correctionSelectionValues, conditionValue };
  }

  function setAddButtonValidationState(button, validation) {
    button.disabled = false;
    button.dataset.inputValid = validation.valid ? "true" : "false";
    button.classList.toggle("needs-input", !validation.valid);
    button.title = validation.valid ? "この作業項目を追加" : `クリックして未入力を確認：${validation.reason}`;
  }

  function showMissingInputPopup(validation) {
    alert(`追加できません。\n\n${validation?.reason || "未入力の項目を確認してください。"}`);
    const target = validation?.focusSelector ? document.querySelector(validation.focusSelector) : null;
    if (!target) return;
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
      target.classList.remove("missing-input-focus");
      void target.offsetWidth;
      target.classList.add("missing-input-focus");
      setTimeout(() => target.classList.remove("missing-input-focus"), 2400);
    });
  }

  function updateSurveyAddState(item) {
    const validation = surveyPresetValidation(item || undefined);
    setAddButtonValidationState($("addItemButton"), validation);
    $("surveyPresetStatus").textContent = validation.reason;
    return validation;
  }

  function populateSafetyRates() {
    const current = num(estimate.options.safetyRate);
    $("safetyRate").innerHTML = activeMaster().safetyRates.map((entry) => {
      const percent = Number((entry.rate * 100).toFixed(3));
      return `<option value="${entry.rate}">${h(entry.name)}（${percent}%）</option>`;
    }).join("");
    $("safetyRate").value = String(current);
    if ($("safetyRate").selectedIndex < 0) {
      $("safetyRate").add(new Option("以前の設定 " + enginePercent(current) + "%（要確認）", String(current)));
      $("safetyRate").value = String(current);
    }
  }

  function renderCorrectionRule(rule, line) {
    if (isMatrixRule(rule)) {
      const values = line.correctionSelectionValues?.[rule.id] || {};
      const dimensions = rule.dimensions.map((dimension) => {
        const choices = (dimension.options || []).map((option) => `<option value="${h(option.value)}" ${String(option.value) === values[dimension.id] ? "selected" : ""}>${h(option.label)}</option>`).join("");
        return `<label class="mini-field">${h(dimension.label)} <select class="line-rule-matrix" data-rule="${h(rule.id)}" data-dimension="${h(dimension.id)}"><option disabled value="" ${!values[dimension.id] ? "selected" : ""}>選択してください</option>${choices}</select></label>`;
      }).join("");
      return `<div class="line-matrix-rule"><strong>${h(rule.label)}</strong>${dimensions}</div>`;
    }
    const current = line.correctionSelections?.[rule.id];
    const savedLabel = normalizedConditionLabel(line.correctionSelectionLabels?.[rule.id]);
    const exactIndex = savedLabel ? rule.options.findIndex((option) => normalizedConditionLabel(option.label) === savedLabel) : -1;
    const selectedIndex = exactIndex >= 0 && rule.options[exactIndex].rate === current ? exactIndex : -1;
    const choices = rule.options.map((option, index) => `<option value="${index}" data-rate="${h(option.rate)}" data-condition-label="${h(option.label)}" ${index === selectedIndex ? "selected" : ""}>${h(option.label)}（${option.rate >= 0 ? "+" : ""}${h(enginePercent(option.rate))}%）</option>`).join("");
    return `<label class="mini-field">${h(rule.label)} <select class="line-rule" data-rule="${h(rule.id)}"><option value="" disabled ${selectedIndex < 0 ? "selected" : ""}>選択してください</option>${choices}</select></label>`;
  }

  function renderLines(result) {
    const master = activeMaster();
    const byId = new Map(result.lines.map(entry => [entry.id, entry]));
    const rows = estimate.lines.map((line) => {
      const calculated = byId.get(line.id);
      const item = master.workItems.find((entry) => entry.code === line.code);
      if (!item || line.unavailable) {
        const info = line.unavailable || {};
        return `<tr class="pending-input-row" data-line-id="${h(line.id)}"><td colspan="6"><b>${h(info.name || line.code)}</b> ${h(line.quantity)} ${h(info.unit)}
          <span class="pending-input-label">選択中の年度・単価セットでは計算対象外です。${h(info.masterLabel || "元の単価セット")}に戻すと再確認できます。</span></td>
          <td><button type="button" class="delete-line" aria-label="対象外の明細を削除">×</button></td></tr>`;
      }
      const qRule = quantityRule(item, master);
      const itemEditorOptions = surveyItemsForScope(master).map((candidate) => `<option value="${h(candidate.code)}" ${candidate.code === line.code ? "selected" : ""}>${h(candidate.code)}｜${h(candidate.name)}</option>`).join("");
      const areaInput = needsWorkArea(item) ? `<label class="mini-field">作業面積（km²）<input type="number" min="0" step=".001" class="table-input line-area" value="${h(line.workArea ?? "")}"></label>` : "";
      const cloudGroup = item.pointCloudBundle ? `<label class="mini-field">作業グループ<input class="table-input line-cloud-group" type="text" maxlength="60" placeholder="指定なし" value="${h(line.pointCloudGroup || "")}"></label>` : "";
      const conditionInput = cloudGroup + areaInput + (item.conditionFormula ? `<label class="mini-field">${h(item.conditionFormula.label)} <input class="table-input line-condition" type="number" min="0" step=".1" value="${h(line.conditionValue ?? "")}">${h(item.conditionFormula.unit)}</label><small>${h(item.conditionFormula.note)}</small>` : "");
      const rulesInput = (item.correctionRules || []).map((rule) => renderCorrectionRule(rule, line)).join("");
      const precisionInput = item.precisionRateOptions ? `<label class="mini-field">精度係数 <select class="line-precision">${item.precisionRateOptions.map((option) => `<option value="${option.rate}" ${num(line.precisionRate, item.precisionRate) === option.rate ? "selected" : ""}>${h(option.label)} ${(option.rate * 100).toFixed(0)}%</option>`).join("")}</select></label>` : `<small>精度係数：${item.precisionEligible ? `${(num(calculated?.precisionRate, item.precisionRate) * 100).toFixed(0)}%` : item.manualCostRequired ? "別途計上" : "対象外"}</small>`;
      const priceCell = item.pricingMode === "manualUnitPrice" ? `<label class="mini-field">入力単価 <input class="table-input line-manual-price" type="number" min="0" step="1" value="${h(line.manualUnitPrice || "")}">円</label>` : `<strong>${yen.format(calculated?.totalUnitPrice ?? calculated?.unitPrice ?? 0)}</strong><small>${numberFormat.format(calculated?.priceQuantity || 1)}${h(item.unit)}当り${calculated?.totalUnitPrice != null && calculated?.precision ? "（精度込）" : ""}</small>`;
      const manualInput = `<label class="mini-field">手動追加 <span class="percent-wrap"><input class="table-input line-correction" type="number" step=".1" value="${h(enginePercent(line.correctionRate))}"><span>%</span></span></label>`;
      if (!calculated) {
        const reason = result.pointCloudIssues?.get(line.id) || surveyLineError(line, item, master);
        const message = reason === "数量未入力" ? "数量未入力（計算対象外）" : reason + "（計算対象外）";
        return `<tr data-line-id="${h(line.id)}" class="pending-input-row ${recentlyImportedSurveyLineIds.has(line.id) ? "recently-imported-line" : ""}">
          <td><select class="line-code table-item-select" aria-label="作業項目を変更">${itemEditorOptions}</select>
          ${line.importSource ? `<small>資料取込：${h(line.importSource.fileName)} p.${h(line.importSource.page)}</small>` : ""}
          <span class="pending-input-label">${h(message)}</span></td>
          <td><input class="table-input line-quantity" aria-label="積算数量" type="number" min="${qRule.min}" step="${qRule.step}" inputmode="${qRule.integer ? "numeric" : "decimal"}" value="${h(line.quantity ?? "")}" placeholder="未入力"> ${h(item.unit)}<small>${h(quantityLabel(qRule))}</small></td>
          <td>${conditionInput}${rulesInput}${manualInput}</td><td>${item.pricingMode === "manualUnitPrice" ? priceCell : "—"}</td><td>—</td><td>—</td>
          <td class="no-print"><button class="delete-line" type="button" aria-label="${h(item.name)}を削除">×</button></td></tr>`;
      }
      const linearPricing = !item.quantityFormula && !item.expenseFormula && item.pricingMode !== "manualUnitPrice";
      const directFormula = linearPricing
        ? `${yen.format(calculated.totalUnitPrice ?? calculated.unitPrice)} × ${numberFormat.format(calculated.appliedQuantity)}${h(item.unit)}${calculated.priceQuantity > 1 ? " ÷ " + numberFormat.format(calculated.priceQuantity) + h(item.unit) : ""}`
        : item.pricingMode === "manualUnitPrice" ? "入力単価 × 数量" : "規定の数量補正式で算定";
      const unitAudit = item.pricingMode === "manualUnitPrice"
        ? `<p><b>入力した1${h(item.unit)}当り単価</b>${yen.format(calculated.unitPrice)}</p>`
        : `<p><b>補正後の${numberFormat.format(calculated.priceQuantity)}${h(item.unit)}当り</b>${yen.format(calculated.rawTotalUnitPrice ?? calculated.rawUnitPrice)} → ${yen.format(calculated.totalUnitPrice ?? calculated.unitPrice)}（${estimate.options.useFourSignificantDigits === false ? "円未満切捨て" : "有効4桁止め"}）</p>`;
      const groupMemo = item.pointCloudDetail ? `<small class="point-cloud-memo">${item.expenseFormula ? (calculated.sharedExpenseApplied ? "この工程に共通機械経費等を計上" : "共通機械経費等は同じグループに計上済み") : "機械経費等は別途計上"}${calculated.groupAdjustment ? " ／ 合算調整 " + yen.format(calculated.groupAdjustment) : ""}</small>` : "";
      const auditDetail = `<details class="calc-detail"><summary>計算根拠を見る</summary><div class="calc-detail-body">
        <p><b>標準直接人件費</b>${yen.format(calculated.standardLabor)}</p>
        <p><b>標準機械経費</b>${yen.format(calculated.standardMachine)}</p>
        <p><b>標準通信運搬費</b>${yen.format(calculated.standardCommunication)}</p>
        <p><b>標準材料費</b>${yen.format(calculated.standardMaterial)}</p>
        <p class="calc-total"><b>標準 ${numberFormat.format(item.standardQuantity)}${h(item.unit)} の直接費</b>${yen.format(calculated.standardDirect)}</p>
        ${calculated.quantity !== calculated.appliedQuantity ? "<p><b>計算上限を適用</b>" + h(calculated.appliedQuantity) + h(item.unit) + "</p>" : ""}
        ${item.conditionFormula && calculated.appliedConditionValue !== Number(line.conditionValue) ? "<p><b>補正に使う幅の上限</b>" + h(calculated.appliedConditionValue) + h(item.conditionFormula.unit) + "</p>" : ""}
        ${calculated.totalUnitPrice != null ? `<p><b>標準精度管理費</b>${yen.format(calculated.standardPrecision)}</p>` : ""}
        ${unitAudit}
        ${calculated.totalUnitPrice != null ? `
        <p><b>精度管理費を含む金額</b>${directFormula}${calculated.groupAdjustment ? " ＋ 工程合算調整 " + yen.format(calculated.groupAdjustment) : ""} ＝ ${yen.format(calculated.total)}</p>
        <p><b>うち精度管理費</b>${yen.format(calculated.standardPrecision)} × ${calculated.correctionFactor} × ${calculated.appliedQuantity} ÷ ${calculated.standardQuantity}${calculated.groupPrecisionAdjustment ? " ＋ 工程合算調整 " + yen.format(calculated.groupPrecisionAdjustment) : ""} ＝ ${yen.format(calculated.precision)}</p>
        <p><b>直接作業費</b>${yen.format(calculated.total)} − ${yen.format(calculated.precision)} ＝ ${yen.format(calculated.directWork)}</p>` : `
        <p><b>直接作業費</b>${directFormula}${calculated.groupAdjustment ? "（工程合算調整含む）" : ""} ＝ ${yen.format(calculated.directWork)}</p>
        <p><b>精度管理費</b>(${yen.format(calculated.precisionLabor)}＋${yen.format(calculated.precisionMachine)}) × ${(calculated.precisionRate * 100).toFixed(0)}%${calculated.groupPrecisionAdjustment ? " ＋ 工程合算調整 " + yen.format(calculated.groupPrecisionAdjustment) : ""} ＝ ${yen.format(calculated.precision)}</p>`}
        <p class="calc-source">${(() => { const source = item.source?.url ? item.source : (master.sourceLinks || []).find((entry) => typeof entry === "object" && String(entry.label || "").includes("第1編 測量業務")) || (master.sourceLinks || [])[0]; const label = source?.label || "国土交通省 標準積算基準書 第1編 測量業務"; const pageText = item.source?.standardPage ? `p.${h(item.source.standardPage)}${item.source.ratioPage ? `／直接経費率 p.${h(item.source.ratioPage)}` : ""}` : "現行全編の項目別ページ未対応"; return source?.url && /^https:\/\//i.test(source.url) ? `出典：<a href="${h(source.url)}" target="_blank" rel="noopener noreferrer">${h(label)}</a> ${pageText}` : `出典：${h(label)} ${pageText}`; })()}</p>
      </div></details>`;
      const importSource = line.importSource ? `<small>資料取込：${h(line.importSource.fileName || "貼付け原文")} p.${h(line.importSource.page || 1)}／${line.importSource.method === "ocr" ? "OCR" : "文字抽出"}／要原文照合</small>` : "";
      return `<tr data-line-id="${h(line.id)}" class="${recentlyImportedSurveyLineIds.has(line.id) ? "recently-imported-line" : ""}">
        <td><select class="line-code table-item-select" aria-label="作業項目を変更">${itemEditorOptions}</select><span class="item-code">クリックして作業項目を変更 ｜ 標準歩掛 ${numberFormat.format(item.standardQuantity)} ${h(item.unit)} 一式＝${yen.format(calculated.standardDirect)}</span>${importSource}${precisionInput}${groupMemo}${item.manualCostNote ? `<span class="limit-warning">${h(item.manualCostNote)}</span>` : ""}${auditDetail}</td>
        <td><input class="table-input line-quantity" type="number" min="${qRule.min}" step="${qRule.step}" inputmode="${qRule.integer ? "numeric" : "decimal"}" data-quantity-decimals="${qRule.decimals}" aria-description="${h(item.unit)}は${h(quantityLabel(qRule))}" value="${h(calculated.quantity)}"><span> ${h(item.unit)}</span><small>${h(quantityLabel(qRule))}</small></td>
        <td>${conditionInput}${rulesInput}${manualInput}<small>規定変化率 ${(calculated.ruleCorrectionRate * 100).toFixed(1)}%／適用係数 ${calculated.correctionFactor.toFixed(2)}</small>${item.quantityFormula ? `<small>${h(item.quantityFormula.note)}／数量係数 ${calculated.quantityFactor.toFixed(2)}</small>` : ""}</td>
        <td>${priceCell}</td>
        <td><strong>${yen.format(calculated.directWork)}</strong><small>${calculated.totalUnitPrice != null && calculated.precision ? "精度管理費込 " + yen.format(calculated.total) : directFormula}</small></td>
        <td>${yen.format(calculated.precision)}</td>
        <td class="no-print"><button class="delete-line" type="button" title="削除" aria-label="${h(calculated.name)}を削除">×</button></td>
      </tr>`;
    }).join("");
    $("lineTableBody").innerHTML = rows;
    $("emptyState").classList.toggle("hidden", estimate.lines.length > 0);
  }

  function renderSummary(result) {
    const t = result.totals;
    $("totalAmount").textContent = yen.format(t.total);
    const rows = [
      ["直接人件費", t.directLabor],
      ["機械経費", t.machine],
      ["通信運搬費", t.communication],
      ["材料費", t.material],
      ...(t.roundingAdjustment ? [["単価の端数調整", t.roundingAdjustment]] : []),
      ["直接作業費", t.directWork],
      ["精度管理費", t.precision],
      ["電子成果品作成費", t.electronic],
      ["旅費交通費", t.travel],
      ...(t.lodging ? [["宿泊費・宿泊手当", t.lodging]] : []),
      ...(t.registration ? [["登記手数料", t.registration]] : []),
      ["その他の直接測量費", t.roundtrip + t.baseCost + t.other + t.inspection],
      ["安全費", t.safety],
      ["直接測量費", t.directMeasurement, true],
      ["諸経費", t.overhead],
      ["業務価格", t.businessPrice, true],
      [`消費税（${(t.taxRate * 100).toFixed(1).replace(".0", "")}%）`, t.tax]
    ];
    $("summaryList").innerHTML = rows.map(([label, value, emphasis]) => `<div${emphasis ? ' class="summary-emphasis"' : ""}><dt>${h(label)}</dt><dd>${yen.format(value)}</dd></div>`).join("");
    $("overheadRateDisplay").textContent = t.overheadBase > 0 ? `${t.overheadRate.toFixed(1)}%` : "—";
    const travel = document.querySelector('[data-cost="travel"]');
    const automatic = t.travelMode !== "manual";
    $("lodgingField").hidden = t.travelMode !== "lodging";
    $("travelLabel").textContent = automatic ? "旅費交通費（自動計算・円）" : "旅費交通費（実費積上げ・円）";
    if (automatic || travel.disabled) travel.value = automatic ? t.travel : estimate.costs.travel || "";
    travel.disabled = automatic;
    renderValidation(result);
  }

  function validationIssues(result) {
    const issues = [];
    if (!activeMaster().safetyRates.some(entry => entry.rate === result.totals.safetyRate)) issues.push({ severity:"warn", text:"以前の安全費率を引き継いでいます。選択中の単価セットの安全費率を確認してください。" });
    if (result.totals.travelMode === "lodging" && !result.totals.lodging) issues.push({ severity: "warn", text: "宿泊費と宿泊手当が未計上です。旅費率に含まれないため金額を確認してください。" });
    if (result.totals.adjustmentSkipped) issues.push({ severity: "warn", text: priceRoundingLabel() + "止めの調整額が諸経費を超えるため、調整前の金額を表示しています。" });
    const master = activeMaster();
    if (master.scopeStatus === "user-custom" && master.jurisdictionCode === "mlit" &&
        !masters.some(entry => entry.bundled && entry.masterVersion === master.masterVersion)) {
      issues.push({ severity: "warn", text: "編集版の歩掛・条件表が現在の全国標準と異なる可能性があります。年度と単価セットを確認してください。" });
    }
    if (master.verificationStatus === "standard-reference") issues.push({ severity: "warn", text: "全国標準単価セットです。地域条件、普通作業員単価、材料・市場・機械単価、補正、適用通知を発注図書で確認してください。" });
    else if (master.verificationStatus === "official-reference") issues.push({ severity: "warn", text: "国土交通省の公開基準参照版です。地方整備局等の適用通知・特記仕様・正解積算と照合してください。" });
    else if (master.verificationStatus !== "verified") issues.push({ severity: "warn", text: "利用者作成マスターです。発注機関・年度・出典と正解積算を照合してください。" });
    if (!estimate.lines.length) issues.push({ severity: "info", text: "作業項目がまだありません。" });
    estimate.lines.forEach((line) => {
      const item = master.workItems.find((entry) => entry.code === line.code);
      const reason = result.pointCloudIssues?.get(line.id) || surveyLineError(line, item, master);
      if (reason) issues.push({ severity: "error", text: (item?.name || line.unavailable?.name || line.code) + "：" + reason + "（計算対象外）" });
      else if (item.manualCostRequired) issues.push({ severity: "warn", text: `${item.name}：別途計上費・係数を原資料で確認してください。` });
      if (item && Math.abs(num(line.correctionRate)) > 1e-12) issues.push({ severity: "warn", text: `${item.name}：手動変化率の根拠確認が必要です。` });
    });
    return issues;
  }

  function renderValidation(result) {
    const issues = validationIssues(result);
    const panel = $("validationPanel");
    const hasError = issues.some((issue) => issue.severity === "error");
    const hasWarning = issues.some((issue) => issue.severity === "warn");
    panel.className = `validation-panel ${hasError ? "error" : hasWarning ? "warning" : "good"}`;
    $("validationTitle").textContent = hasError ? "未確定項目があります" : hasWarning ? "確認が必要です" : estimate.lines.length ? "自動計算範囲は入力済み" : "提出前チェック";
    issues.sort((a,b) => Number(b.severity === "error") - Number(a.severity === "error"));
    const visible = issues.slice(0, 5);
    $("validationList").innerHTML = visible.length
      ? visible.map((issue) => `<li>${h(issue.text)}</li>`).join("") + (issues.length > visible.length ? `<li>ほか${issues.length - visible.length}件</li>` : "")
      : "<li>案件の特記仕様書・成果検定費・旅費条件を最終照合してください。</li>";
  }

  function renderEstimate() {
    $("projectName").value = estimate.projectName || "";
    $("estimateDate").value = estimate.date || "";
    $("projectMemo").value = estimate.memo || "";
    const projectInfo = estimate.projectInfo || (estimate.projectInfo = defaultProjectInfo());
    document.querySelectorAll(".project-info-input").forEach((input) => { input.value = projectInfo[input.dataset.projectInfo] || ""; });
    document.querySelectorAll(".cost-input").forEach((input) => { input.value = estimate.costs[input.dataset.cost] || ""; });
    $("taxRate").value = Number((num(estimate.options.taxRate, activeMaster().taxRate) * 100).toFixed(1));
    $("useElectronic").checked = estimate.options.useElectronicDeliverable !== false;
    $("useFourDigits").checked = estimate.options.useFourSignificantDigits !== false;
    $("adjustBusinessPrice").checked = estimate.options.adjustBusinessPrice !== false;
    $("adjustBusinessPrice").nextElementSibling.textContent = "業務価格を" + priceRoundingLabel() + "止め（単価契約は外す）";
    $("travelMode").value = estimate.options.travelMode || activeMaster().travel?.defaultMode || "manual";
    populateSafetyRates();
    const result = currentResult();
    renderLines(result);
    renderSummary(result);
  }

  function priceRoundingLabel() {
    const unit = activeMaster().rounding?.businessPriceUnit ?? 10000;
    return unit === 10000 ? "1万円" : numberFormat.format(unit) + "円";
  }

  function renderReportSettings() {
    const report = estimate.report || (estimate.report = defaultReportSettings(estimate.date));
    document.querySelectorAll(".report-input").forEach((input) => { input.value = report[input.dataset.report] || ""; });
    document.querySelectorAll(".report-section-input").forEach((input) => { input.checked = report.sections?.[input.dataset.section] !== false; });
    renderReportCompleteness();
  }

  function hasConsultingContent() {
    const { lines, additionalCosts, costs } = estimate.consulting;
    return Boolean(lines.length || additionalCosts?.length || Object.values(costs).some(value => value > 0));
  }

  function suggestedReport(scope) {
    if (hasConsultingContent() && (scope !== "survey" || !estimate.lines.length)) return "combined";
    return "survey";
  }

  function reportData() {
    const combined = $("reportScope").value === "combined" && window.EzSekisanConsulting;
    const result = combined ? combined.getResult() : currentResult();
    const issues = combined ? combined.getExcludedIssues(result)
      : validationIssues(result).filter(issue => issue.severity === "error").map(issue => issue.text);
    return { combined, result, issues };
  }

  function renderReportTarget() {
    const { combined, result, issues } = reportData();
    const withSurvey = estimate.consulting.options.includeSurvey;
    $("reportScope").options[1].text = "設計・調査計画・地質" + (withSurvey ? " ＋ 測量" : "（測量を除く）");
    $("reportAmount").textContent = (issues.length ? "未確定項目あり ／ 暫定 " : "") + "税込 " + money(result.totals.total);
    for (const input of document.querySelectorAll(".report-section-input")) {
      const type = input.dataset.section;
      const choice = input.closest("label");
      const surveyOnly = type === "unitDetail" || type === "conditions";
      choice.hidden = input.disabled = Boolean(combined && surveyOnly && !withSurvey);
      if (surveyOnly) choice.querySelector("strong").textContent = (combined ? "測量の" : "") + (type === "conditions" ? "積算条件書" : "単価・歩掛内訳書");
      if (type === "breakdown") choice.querySelector("small").textContent = combined ? "作業別内訳と積上げ費用台帳" : "作業項目、数量、単価、金額";
    }
  }

  function renderReportCompleteness() {
    if ($("reportView").classList.contains("active")) renderReportTarget();
    const report = estimate.report || {};
    const missing = [];
    if (!estimate.projectName?.trim()) missing.push("業務名");
    if (!report.clientName?.trim()) missing.push("宛名");
    if (!report.companyName?.trim()) missing.push("会社名");
    const panel = $("reportCompleteness");
    if (!missing.length) {
      panel.className = "report-completeness good";
      panel.textContent = "提出用の基本情報は入力済みです。積算画面の提出前チェックも確認してください。";
    } else {
      panel.className = "report-completeness warning";
      panel.textContent = `PDF作成前の未入力項目：${missing.join("、")}（空欄のままでも出力できます）`;
    }
  }

  function displayDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return value || "—";
    const [year, month, day] = value.split("-").map(Number);
    return `${year}年${month}月${day}日`;
  }

  function reportHeader(title, subtitle = "") {
    return `<header class="report-page-header"><div><p>${$("reportScope").value === "combined" && title.includes("見 積") ? "総合業務" : "測量業務"} 提出用帳票</p><h1>${h(title)}</h1>${subtitle ? `<span>${h(subtitle)}</span>` : ""}</div><div class="report-header-meta"><b>${h(estimate.report?.quoteNumber || "")}</b><span>${h(displayDate(estimate.report?.issueDate || estimate.date))}</span></div></header>`;
  }

  function reportFooter(label) {
    return `<footer class="report-page-footer"><span>${h(estimate.projectName || "測量業務")}</span><span>参考試算・公式資料要照合 ／ ${h(label)}</span></footer>`;
  }

  function projectInfoRows(includeEstimateDate = false) {
    const info = estimate.projectInfo || {};
    const rows = [
      ["業務名", estimate.projectName], ["発注者", info.orderingParty], ["担当部署", info.department],
      ["担当者", info.contactName], ["業務場所", info.workLocation], ["履行期間", info.contractPeriod],
      ["文書・業務番号", info.documentNumber], ["公告・資料日", info.documentDate]
    ];
    if (includeEstimateDate) rows.push(["積算日", displayDate(estimate.date)]);
    return rows.filter(([, value]) => String(value || "").trim()).map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join("") || "<div><dt>業務名</dt><dd>—</dd></div>";
  }

  function money(value) {
    return yen.format(num(value));
  }

  function renderQuoteReport(result) {
    const report = estimate.report;
    const t = result.totals;
    const issuerLines = [report.companyName, report.representative, report.postalCode, report.address, report.phone && `TEL ${report.phone}`, report.email, report.registrationNumber && `登録番号 ${report.registrationNumber}`].filter(Boolean);
    return `<section class="report-page report-quote-page">
      ${reportHeader("御 見 積 書")}
      <div class="quote-parties"><div class="quote-client"><strong>${h(report.clientName || "（宛名未入力）")}</strong><span>下記のとおりお見積り申し上げます。</span></div><div class="quote-issuer">${issuerLines.map((line, index) => index === 0 ? `<strong>${h(line)}</strong>` : `<span>${h(line)}</span>`).join("") || "<span>（発行者情報未入力）</span>"}</div></div>
      <dl class="quote-main"><div><dt>件名</dt><dd>${h(estimate.projectName || "（業務名未入力）")}</dd></div><div class="quote-total-row"><dt>御見積金額</dt><dd>${money(t.total)}<small>（消費税込）</small></dd></div></dl>
      <table class="report-table quote-summary-table"><thead><tr><th>税抜金額</th><th>消費税（${h((t.taxRate * 100).toFixed(1).replace(".0", ""))}%）</th><th>税込合計</th></tr></thead><tbody><tr><td>${money(t.businessPrice)}</td><td>${money(t.tax)}</td><td class="strong-cell">${money(t.total)}</td></tr></tbody></table>
      <table class="report-table quote-terms-table"><tbody><tr><th>履行期限・納期</th><td>${h(report.delivery || "—")}</td><th>見積有効期限</th><td>${h(report.validity || "—")}</td></tr><tr><th>支払条件</th><td colspan="3">${h(report.paymentTerms || "—")}</td></tr></tbody></table>
      <section class="report-note-block"><h2>見積条件・備考</h2><p>${h(report.remarks || estimate.memo || "特記事項なし").replace(/\n/g, "<br>")}</p></section>
      ${reportFooter("見積書")}
    </section>`;
  }

  function renderSummaryReport(result) {
    const t = result.totals;
    const rows = [
      ["測量作業費", "直接測量費", "直接人件費", t.directLabor],
      ["", "", "機械経費", t.machine], ["", "", "通信運搬費等", t.communication], ["", "", "材料費", t.material],
      ["", "", "端数調整額", t.roundingAdjustment], ["", "", "直接作業費 計", t.directWork],
      ["", "技術管理費", "精度管理費", t.precision], ["", "", "電子成果品作成費", t.electronic],
      ["", "", "旅費交通費", t.travel], ["", "", "往復経費", t.roundtrip], ["", "", "基地関係費", t.baseCost],
      ...(t.lodging ? [["", "", "宿泊費・宿泊手当", t.lodging]] : []),
      ...(t.registration ? [["", "", "登記手数料", t.registration]] : []),
      ["", "", "その他", t.other], ["", "", "成果検定費", t.inspection], ["", "", "安全費", t.safety],
      ["", "", "直接測量費 計", t.directMeasurement, true], ["", "間接測量費", "諸経費", t.overhead],
      ["測量業務価格", "", "業務価格", t.businessPrice, true], ["消費税相当額", "", `消費税 ${(t.taxRate * 100).toFixed(1).replace(".0", "")}%`, t.tax],
      ["測量業務費", "", "税込合計", t.total, true]
    ];
    return `<section class="report-page">${reportHeader("積 算 総 括 表", activeMaster().label)}
      <dl class="report-project-meta">${projectInfoRows(true)}</dl>
      <table class="report-table summary-report-table"><thead><tr><th>大区分</th><th>中区分</th><th>費目</th><th>金額</th></tr></thead><tbody>${rows.map(([major, middle, label, value, strong]) => `<tr${strong ? ' class="total-row"' : ""}><td>${h(major)}</td><td>${h(middle)}</td><td>${h(label)}</td><td>${money(value)}</td></tr>`).join("")}</tbody></table>
      <p class="report-caption">諸経費率 ${t.overheadBase > 0 ? `${t.overheadRate.toFixed(1)}%` : "—"} ／ 諸経費対象額 ${money(t.overheadBase)} ／ ${h(priceRoundingLabel())}止め調整 ${money(t.adjustment)}</p>
      ${reportFooter("積算総括表")}</section>`;
  }

  function priceUnit(line) {
    return (line.priceQuantity > 1 ? numberFormat.format(line.priceQuantity) : "") + line.unit;
  }

  function priceMultiplier(line) {
    return Number((line.appliedQuantity / line.priceQuantity).toFixed(8));
  }

  function renderBreakdownReport(result) {
    const groups = new Map();
    result.lines.forEach((line) => {
      if (!groups.has(line.category)) groups.set(line.category, []);
      groups.get(line.category).push(line);
    });
    let rowNumber = 0;
    const workRows = [...groups.entries()].map(([category, lines]) => {
      const detail = lines.map((line) => `<tr><td>${++rowNumber}</td><td><b>${h(line.name)}</b><small>${h(line.code)}／${h(line.category)}${line.pointCloudGroup ? "／" + h(line.pointCloudGroup) : ""}</small></td><td>${priceMultiplier(line)}${line.priceQuantity > 1 || line.quantity !== line.appliedQuantity ? `<small>入力 ${numberFormat.format(line.quantity)}${h(line.unit)}</small>` : ""}</td><td>${h(priceUnit(line))}</td><td>${money(line.totalUnitPrice ?? line.unitPrice)}${line.totalUnitPrice != null && line.precision ? "<small>精度込</small>" : ""}</td><td>${money(line.directWork)}</td><td>${money(line.total)}</td></tr>`).join("");
      const subtotal = lines.reduce((sum, line) => sum + line.total, 0);
      return `${detail}<tr class="subtotal-row"><td colspan="6">${h(category)} 小計</td><td>${money(subtotal)}</td></tr>`;
    }).join("");
    const t = result.totals;
    const extraItems = [
      ["電子成果品作成費", t.electronic], ["旅費交通費", t.travel], ["往復経費", t.roundtrip], ["基地関係費", t.baseCost],
      ["宿泊費・宿泊手当", t.lodging], ["登記手数料", t.registration], ["その他の直接測量費", t.other], ["成果検定費", t.inspection], ["安全費", t.safety]
    ].filter(([, value]) => num(value) !== 0);
    const extraRows = extraItems.map(([label, value]) => `<tr class="expense-row"><td>—</td><td><b>${h(label)}</b><small>直接測量費</small></td><td>1</td><td>式</td><td>${money(value)}</td><td>${money(value)}</td><td>${money(value)}</td></tr>`).join("");
    const rows = `${workRows}${extraRows}`;
    return `<section class="report-page report-long-table">${reportHeader("業 務 費 内 訳 書", activeMaster().label)}
      <dl class="report-project-meta">${projectInfoRows(false)}</dl>
      <table class="report-table breakdown-report-table"><thead><tr><th>No.</th><th>作業項目</th><th>数量</th><th>単位</th><th>単価</th><th>直接作業費</th><th>金額<br><small>精度管理費含む</small></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="empty-report-cell">作業項目がありません</td></tr>'}</tbody><tfoot><tr><th colspan="6">直接測量費</th><th>${money(t.directMeasurement)}</th></tr><tr><th colspan="6">諸経費</th><th>${money(t.overhead)}</th></tr><tr><th colspan="6">業務価格（税抜）</th><th>${money(t.businessPrice)}</th></tr><tr><th colspan="6">消費税</th><th>${money(t.tax)}</th></tr><tr class="grand-row"><th colspan="6">税込合計</th><th>${money(t.total)}</th></tr></tfoot></table>
      ${reportFooter("業務費内訳書")}</section>`;
  }

  function renderUnitDetailReport(result) {
    const rows = result.lines.map((line, index) => `<tr><td>${index + 1}</td><td><b>${h(line.name)}</b><small>${h(line.code)}／標準 ${numberFormat.format(line.standardQuantity)}${h(line.unit)}</small></td><td>${money(line.standardLabor)}</td><td>${money(line.standardMachine)}</td><td>${money(line.standardCommunication)}</td><td>${money(line.standardMaterial)}</td><td>${money(line.standardDirect)}</td><td>${h(line.correctionFactor.toFixed(2))}</td><td>${money(line.totalUnitPrice ?? line.unitPrice)}${line.totalUnitPrice != null && line.precision ? "<small>精度込</small>" : ""}<small>／${h(priceUnit(line))}</small></td><td><small>基準書 p.${h(line.source?.standardPage || "—")}${line.source?.ratioPage ? `<br>経費率 p.${h(line.source.ratioPage)}` : ""}</small></td></tr>`).join("");
    return `<section class="report-page report-landscape-page report-long-table">${reportHeader("単 価・歩 掛 内 訳 書", activeMaster().label)}
      <table class="report-table unit-detail-table"><thead><tr><th>No.</th><th>作業項目・標準数量</th><th>人件費</th><th>機械</th><th>通信</th><th>材料</th><th>標準直接費</th><th>補正係数</th><th>採用単価</th><th>出典</th></tr></thead><tbody>${rows || '<tr><td colspan="10" class="empty-report-cell">作業項目がありません</td></tr>'}</tbody></table>
      <p class="report-caption">人件費・機械・通信・材料は標準数量一式当り。採用単価は数量補正・変化率・端数処理後の採用値です。</p>${reportFooter("単価・歩掛内訳書")}</section>`;
  }

  function renderConditionsReport(result) {
    const master = activeMaster();
    const issues = validationIssues(result);
    const travelLabels = { noLodging: "宿泊なし（直接人件費×0.56%、上限23万円）", lodging: "宿泊あり（直接人件費×0.83%、上限31.3万円）", manual: "実費積上げ" };
    const conditionRows = [
      ["見積提出先", estimate.submissionJurisdictionCode ? jurisdictionName(estimate.submissionJurisdictionCode) : "未設定"],
      ["使用マスター", master.label], ["検証状態", verificationLabel(master)], ["歩掛年度", eraLabel(master.walkYear || master.fiscalYear)], ["技術者単価年度", eraLabel(master.rateYear || master.fiscalYear)],
      ["適用開始日", displayDate(master.effectiveFrom)], ["積算数量の桁", "点・箇所・回等は整数、km・km²・時間は小数第3位まで"],
      ["測量単価の端数", estimate.options.useFourSignificantDigits === false ? "円未満切捨て" : "有効4桁止め"],
      ["業務価格の端数", estimate.options.adjustBusinessPrice === false ? "円単位" : result.totals.adjustmentSkipped ? "諸経費不足のため未調整" : priceRoundingLabel() + "未満切捨て（諸経費で調整）"],
      ["電子成果品作成費", estimate.options.useElectronicDeliverable === false ? "計上しない" : "自動計上"],
      ["旅費交通費", travelLabels[result.totals.travelMode] || result.totals.travelMode],
      ["安全費", `${(result.totals.safetyRate * 100).toFixed(3).replace(/0+$/, "").replace(/[.]$/, "")}%`], ["消費税率", `${(result.totals.taxRate * 100).toFixed(1).replace(".0", "")}%`]
    ];
    for (const line of estimate.lines) {
      const item = master.workItems.find(entry => entry.code === line.code);
      if (!item || line.unavailable) continue;
      const labels = Object.values(line.correctionSelectionLabels || {});
      if (item.conditionFormula && line.conditionValue != null) labels.push(item.conditionFormula.label + " " + line.conditionValue + item.conditionFormula.unit);
      if (item.pointCloudBundle) labels.push("作業グループ " + (line.pointCloudGroup || "指定なし"));
      if (line.workArea != null) labels.push("作業面積 " + line.workArea + "km²");
      if (line.correctionRate) labels.push("手動 " + enginePercent(line.correctionRate) + "%");
      if (labels.length) conditionRows.push([line.code + " " + item.name, labels.join(" ／ ")]);
    }
    return `<section class="report-page report-long-table">${reportHeader("積 算 条 件 書", master.label)}
      <table class="report-table conditions-table"><tbody>${conditionRows.map(([label, value]) => `<tr><th>${h(label)}</th><td>${h(value)}</td></tr>`).join("")}</tbody></table>
      <section class="report-note-block"><h2>提出前の確認事項</h2><ul>${issues.length ? issues.map((issue) => `<li>${h(issue.text)}</li>`).join("") : "<li>案件の特記仕様書、成果検定費、旅費条件を最終照合すること。</li>"}</ul></section>
      <section class="report-note-block source-note"><h2>公式PDF・計算根拠一覧</h2><p>資料の取得状態と、実際の計算への使用状況を分けて記載しています。</p><table class="report-table source-report-table"><thead><tr><th>PDF・資料名</th><th>計算での用途</th><th>頁数</th><th>確認状態</th></tr></thead><tbody>${sourceTableHtml(master)}</tbody></table></section>
      <p class="report-disclaimer"><strong>参考試算用・公式帳票ではありません。</strong> 本書は選択中の年度マスターと入力条件に基づく積算条件を記録したものです。計算結果等を保証するものではありません。実務利用時は、最新の公式基準、案件固有の特記仕様、貸与資料、現場条件、発注機関の運用および検証済みの正解積算を優先し、利用者の責任で照合してください。</p>
      ${reportFooter("積算条件書")}</section>`;
  }

  function renderPrintDocument() {
    const { combined, result, issues } = reportData();
    const target = $("printDocument");
    const sections = estimate.report?.sections || {};
    const pages = [];
    if (sections.quote) pages.push(renderQuoteReport(result));
    if (combined) {
      combined.renderCombinedReport();
      const [summary, breakdown, costs] = target.children;
      if (sections.summary) pages.push(summary.outerHTML);
      if (sections.breakdown) pages.push(breakdown.outerHTML, costs.outerHTML);
    }
    if (!combined || estimate.consulting.options.includeSurvey) {
      const survey = combined ? currentResult() : result;
      if (!combined && sections.summary) pages.push(renderSummaryReport(survey));
      if (sections.breakdown) pages.push(renderBreakdownReport(survey));
      if (sections.unitDetail) pages.push(renderUnitDetailReport(survey));
      if (sections.conditions) pages.push(renderConditionsReport(survey));
    }
    target.dataset.mode = combined ? "consulting" : "survey";
    target.innerHTML = pages.join("") || `<section class="report-page">${reportHeader("帳票未選択")}<p class="empty-report-message">出力する帳票を選択してください。</p></section>`;
    if (issues.length) {
      for (const header of target.querySelectorAll(".report-page-header")) {
        if (header.nextElementSibling?.classList.contains("report-disclaimer")) continue;
        const note = document.createElement("p");
        note.className = "report-disclaimer";
        note.textContent = "未確定項目を除いた参考金額です。" + issues.slice(0, 2).join(" ／ ") + (issues.length > 2 ? " ほか" + (issues.length - 2) + "件" : "");
        header.after(note);
      }
    }
  }

  function updateReportSettings() {
    estimate.report = estimate.report || defaultReportSettings(estimate.date);
    document.querySelectorAll(".report-input").forEach((input) => { estimate.report[input.dataset.report] = input.value; });
    document.querySelectorAll(".report-section-input").forEach((input) => { estimate.report.sections[input.dataset.section] = input.checked; });
    persistIssuerProfile(estimate.report);
    renderReportCompleteness();
    scheduleSave();
  }

  function clearIssuerProfile() {
    localStorage.removeItem(ISSUER_PROFILE_KEY);
    estimate.report = { ...estimate.report, ...emptyIssuerProfile() };
    document.querySelectorAll(".report-input").forEach((input) => {
      if (issuerProfileFields.includes(input.dataset.report)) input.value = "";
    });
    renderReportCompleteness();
    scheduleSave();
    showToast("この端末に保存した自社・発行者情報を消去しました");
  }

  function setReportSections(selected) {
    document.querySelectorAll(".report-section-input").forEach((input) => { input.checked = selected.includes(input.dataset.section); });
    updateReportSettings();
  }

  function openReportView(scope = "survey") {
    const button = document.querySelector('.view-tab[data-view="report"]');
    button?.click();
    $("reportScope").value = scope === "combined" ? "combined" : "survey";
    renderReportTarget();
    document.querySelector("#reportView")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function printReport() {
    updateReportSettings();
    renderPrintDocument();
    if (!document.querySelector(".report-section-input:checked:enabled")) {
      showToast("出力する帳票を1つ以上選択してください");
      return;
    }
    document.title = `${safeName()}_見積・積算内訳`;
    window.print();
  }

  function renderMasterEditor() {
    const master = editorMaster();
    editorMasterId = master.id;
    $("masterEditorSelect").value = master.id;
    $("masterJurisdiction").value = master.jurisdictionCode;
    $("masterYear").value = master.fiscalYear;
    $("masterLabel").value = master.label;
    $("masterEffective").value = master.effectiveFrom || "";
    $("rolePriceGrid").innerHTML = Object.entries(master.roles).map(([key, role]) => `<div class="role-price-row"><label for="role-${h(key)}">${h(role.name)}</label><div class="price-input-wrap"><input id="role-${h(key)}" class="role-price-input" data-role="${h(key)}" type="number" min="1" step="1" value="${h(role.price)}"><span>円</span></div></div>`).join("");
    $("masterItemCount").textContent = master.workItems.length;
    $("masterRateYear").textContent = `R${num(master.rateYear, master.fiscalYear) - 2018}`;
    $("masterWalkYear").textContent = `R${num(master.walkYear, master.fiscalYear) - 2018}`;
    $("sourceList").innerHTML = sourceListHtml(master);
  }

  function renderAll() {
    const workflow = workflowState();
    activeSurveyKeyword = workflow.survey.keyword || "all";
    populateMasterSelects();
    populateCategories();
    renderEstimate();
    renderMasterEditor();
    renderReportSettings();
    renderGuideSourceLedger(false);
    document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
  }

  function recalculate() {
    const result = currentResult();
    renderLines(result);
    renderSummary(result);
    scheduleSave();
  }

  function addItem() {
    const code = $("itemSelect").value;
    const item = activeMaster().workItems.find((entry) => entry.code === code);
    const validation = updateSurveyAddState(item);
    if (!validation.valid) { showMissingInputPopup(validation); return; }
    estimate.lines.push({ id: `line-${Date.now()}-${Math.random().toString(16).slice(2)}`, code, quantity: validation.quantity, ...(item.pointCloudBundle ? { pointCloudGroup: $("surveyCloudGroup")?.value.trim() || "" } : {}), workArea: validation.workArea, correctionRate: 0, correctionSelections: validation.correctionSelections, correctionSelectionLabels: validation.correctionSelectionLabels, correctionSelectionValues: validation.correctionSelectionValues, conditionValue: validation.conditionValue, precisionRate: item.precisionRate, manualUnitPrice: 0 });
    $("newItemQuantity").value = "";
    updateSelectedItemMeta();
    recalculate();
    showToast("作業項目を追加しました");
  }

  function importSurveyLines(entries, metadata = {}) {
    const master = activeMaster();
    let added = 0;
    let rejected = 0;
    const addedIndexes = [];
    (Array.isArray(entries) ? entries : []).forEach((entry, index) => {
      const item = master.workItems.find((candidate) => candidate.code === entry.code);
      if (!item) { rejected += 1; return; }
      const requestedPending = entry.inputPending === true || entry.quantity == null || String(entry.quantity).trim() === "";
      const quantity = requestedPending ? null : validatedQuantity(entry.quantity, item, master);
      if (!requestedPending && !(quantity > 0)) { rejected += 1; return; }
      const id = `line-import-${Date.now()}-${added}-${Math.random().toString(16).slice(2)}`;
      addedIndexes.push(index);
      recentlyImportedSurveyLineIds.add(id);
      estimate.lines.push({
        id,
        code: item.code,
        quantity,
        inputPending: requestedPending,
        correctionRate: 0,
        ...inheritedSurveyConditions(item),
        precisionRate: item.precisionRate,
        manualUnitPrice: 0,
        importSource: {
          fileName: String(entry.fileName || metadata.fileName || "").slice(0, 180),
          page: Math.max(1, Math.floor(num(entry.page, 1))),
          method: entry.method === "ocr" ? "ocr" : "text",
          confidence: ["high", "medium", "low"].includes(entry.confidence) ? entry.confidence : "low"
        }
      });
      added += 1;
    });
    renderAll();
    scheduleSave();
    if (recentlyImportedSurveyLineIds.size) setTimeout(() => {
      recentlyImportedSurveyLineIds.forEach((id) => document.querySelector(`[data-line-id="${CSS.escape(id)}"]`)?.classList.remove("recently-imported-line"));
      recentlyImportedSurveyLineIds.clear();
    }, 4500);
    return { added, rejected, addedIndexes };
  }

  function preferredMaster(_jurisdictionCode, fiscalYear) {
    const priority = (master) => master.verificationStatus === "standard-reference" ? 30 : 10;
    return masters.filter((master) => master.jurisdictionCode === "mlit" && (!fiscalYear || master.fiscalYear === fiscalYear))
      .sort((a, b) => priority(b) - priority(a) || num(b.fiscalYear) - num(a.fiscalYear))[0] || null;
  }

  function addCaseSources(entries = []) {
    estimate.caseFile = estimate.caseFile || defaultCaseFile();
    estimate.caseFile.sources = Array.isArray(estimate.caseFile.sources) ? estimate.caseFile.sources : [];
    let added = 0;
    let duplicate = 0;
    entries.forEach((entry) => {
      const url = String(entry.url || "").trim().slice(0, 1000);
      const sha256 = String(entry.sha256 || "").trim().toUpperCase().slice(0, 64);
      if (!url && !sha256) return;
      if (estimate.caseFile.sources.some((source) => (url && source.url === url) || (sha256 && source.sha256 === sha256))) { duplicate += 1; return; }
      estimate.caseFile.sources.push({
        id: `source-${Date.now()}-${added}-${Math.random().toString(16).slice(2)}`,
        title: String(entry.title || "公式資料").trim().slice(0, 180) || "公式資料",
        url,
        documentType: ["notice", "instructions", "specification", "quantity", "designDocument", "qa", "correction", "other", "local"].includes(entry.documentType) ? entry.documentType : "other",
        organization: String(entry.organization || "").trim().slice(0, 120),
        publishedDate: String(entry.publishedDate || "").trim().slice(0, 10),
        acquiredAt: new Date().toISOString(),
        discoveredVia: String(entry.discoveredVia || "手動登録").trim().slice(0, 80),
        portalKey: String(entry.portalKey || "").trim().slice(0, 240),
        matchScore: Math.max(0, Math.min(100, Math.floor(num(entry.matchScore)))),
        sha256,
        status: ["adopted", "review", "rejected"].includes(entry.status) ? entry.status : "review",
        note: String(entry.note || "").trim().slice(0, 240)
      });
      added += 1;
    });
    if (added) { renderAll(); scheduleSave(); }
    return { added, duplicate };
  }

  function updateCaseSource(id, patch = {}) {
    const source = estimate.caseFile?.sources?.find((entry) => entry.id === id);
    if (!source) return false;
    if (["adopted", "review", "rejected"].includes(patch.status)) source.status = patch.status;
    if (["notice", "instructions", "specification", "quantity", "designDocument", "qa", "correction", "other", "local"].includes(patch.documentType)) source.documentType = patch.documentType;
    if (patch.note != null) source.note = String(patch.note).trim().slice(0, 240);
    scheduleSave();
    document.dispatchEvent(new CustomEvent("ezsekisan:casefilechange"));
    return true;
  }

  function removeCaseSource(id) {
    if (!estimate.caseFile?.sources) return false;
    const before = estimate.caseFile.sources.length;
    estimate.caseFile.sources = estimate.caseFile.sources.filter((entry) => entry.id !== id);
    if (estimate.caseFile.sources.length === before) return false;
    scheduleSave();
    document.dispatchEvent(new CustomEvent("ezsekisan:casefilechange"));
    return true;
  }

  function updateEstimateField() {
    estimate.projectName = $("projectName").value;
    const previousDate = estimate.date;
    estimate.date = $("estimateDate").value;
    estimate.memo = $("projectMemo").value;
    if (!estimate.report.issueDate || estimate.report.issueDate === previousDate) estimate.report.issueDate = estimate.date;
    renderReportCompleteness();
    scheduleSave();
  }

  function applyImportedProjectNameIfEmpty(projectName) {
    const value = String(projectName || "").replace(/\s+/g, " ").trim().slice(0, 180);
    if (!value.endsWith("業務") || estimate.projectName?.trim()) return false;
    estimate.projectName = value;
    $("projectName").value = value;
    const consultingProjectName = $("consultingProjectName");
    if (consultingProjectName) consultingProjectName.value = value;
    renderReportCompleteness();
    scheduleSave();
    document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
    return true;
  }

  function updateProjectInfo(event) {
    const input = event.target;
    estimate.projectInfo = estimate.projectInfo || defaultProjectInfo();
    const previous = estimate.projectInfo[input.dataset.projectInfo];
    estimate.projectInfo[input.dataset.projectInfo] = input.value;
    document.querySelectorAll(`.project-info-input[data-project-info="${input.dataset.projectInfo}"]`).forEach((peer) => {
      if (peer !== input) peer.value = input.value;
    });
    const field = { orderingParty: "clientName", contractPeriod: "delivery" }[input.dataset.projectInfo];
    if (field && (!estimate.report[field] || estimate.report[field] === previous || (field === "delivery" && estimate.report.delivery === "別途協議"))) estimate.report[field] = input.value;
    renderReportCompleteness();
    scheduleSave();
  }

  function updateOptions() {
    estimate.options.useElectronicDeliverable = $("useElectronic").checked;
    const roundingChanged = estimate.options.useFourSignificantDigits !== $("useFourDigits").checked;
    estimate.options.useFourSignificantDigits = $("useFourDigits").checked;
    if (roundingChanged) updateSelectedItemMeta();
    estimate.options.adjustBusinessPrice = $("adjustBusinessPrice").checked;
    estimate.options.travelMode = $("travelMode").value;
    estimate.options.safetyRate = num($("safetyRate").value);
    const tax = $("taxRate");
    if (!tax.value || !tax.checkValidity()) tax.value = Number((estimate.options.taxRate * 100).toFixed(1));
    estimate.options.taxRate = Number(tax.value) / 100;
    document.querySelectorAll(".cost-input:not(:disabled)").forEach((input) => {
      if (input.value && !input.validity.valid) input.value = Math.floor(Math.max(0, num(input.value)));
      estimate.costs[input.dataset.cost] = num(input.value);
    });
    recalculate();
  }

  function inheritedSurveyConditions(item) {
    const memory = conditionMemory("survey").values;
    const labels = {}, values = {};
    for (const rule of item.correctionRules || []) {
      if (isMatrixRule(rule)) values[rule.id] = memory[rule.id]?.values || rule.defaultValues;
      else if (memory[rule.id]?.label) labels[rule.id] = memory[rule.id].label;
    }
    return migrateSurveyLineToMaster({
      correctionSelectionLabels: labels, correctionSelectionValues: values,
      conditionValue: memory[surveyConditionValueMemoryKey(item)] ?? item.conditionFormula?.default,
      precisionRate: item.precisionRate
    }, item, item);
  }

  function migrateSurveyLineToMaster(line, previousItem, nextItem) {
    const correctionSelections = {};
    const correctionSelectionLabels = {};
    const correctionSelectionValues = {};
    for (const rule of nextItem.correctionRules || []) {
      if (isMatrixRule(rule)) {
        if (!line.correctionSelectionValues?.[rule.id]) continue;
        const values = matrixRuleValues(rule, line.correctionSelectionValues[rule.id]);
        const rate = matrixRuleRate(rule, values);
        if (rate !== null) {
          correctionSelections[rule.id] = rate;
          correctionSelectionLabels[rule.id] = matrixRuleLabel(rule, values);
          correctionSelectionValues[rule.id] = values;
        }
        continue;
      }
      const savedLabel = normalizedConditionLabel(line.correctionSelectionLabels?.[rule.id]);
      const savedRate = num(line.correctionSelections?.[rule.id], Number.NaN);
      const matches = (rule.options || []).filter((entry) => savedLabel
        ? normalizedConditionLabel(entry.label) === savedLabel
        : Number.isFinite(savedRate) && num(entry.rate) === savedRate);
      const option = matches.length === 1 ? matches[0] : null;
      if (!option) continue;
      correctionSelections[rule.id] = num(option.rate);
      correctionSelectionLabels[rule.id] = option.label;
    }
    const sameCondition = previousItem?.conditionFormula && nextItem.conditionFormula
      && normalizedConditionLabel(previousItem.conditionFormula.label) === normalizedConditionLabel(nextItem.conditionFormula.label)
      && String(previousItem.conditionFormula.unit || "") === String(nextItem.conditionFormula.unit || "");
    const allowedPrecision = nextItem.precisionRateOptions?.some((option) => num(option.rate) === num(line.precisionRate));
    return {
      ...line,
      correctionRate: num(line.correctionRate),
      correctionSelections,
      correctionSelectionLabels,
      correctionSelectionValues,
      conditionValue: sameCondition ? line.conditionValue : undefined,
      precisionRate: allowedPrecision ? num(line.precisionRate, nextItem.precisionRate) : nextItem.precisionRate,
      manualUnitPrice: nextItem.pricingMode === "manualUnitPrice" ? Math.max(0, num(line.manualUnitPrice)) : 0
    };
  }

  function switchMaster(id, options = {}) {
    const next = masters.find((master) => master.id === id);
    if (!next) return false;
    const previous = activeMaster();
    estimate.masterId = id;
    if (estimate.options.taxRate == null || estimate.options.taxRate === previous.taxRate) estimate.options.taxRate = next.taxRate;
    estimate.lines = estimate.lines.map((line) => {
      const item = next.workItems.find((entry) => entry.code === line.code);
      const origin = line.unavailable ? masters.find(entry => entry.id === line.unavailable.masterId) : previous;
      const previousItem = origin?.workItems.find((entry) => entry.code === line.code);
      const unit = previousItem?.unit || line.unavailable?.unit;
      if (!item || (unit && unit !== item.unit)) return {
        ...line, unavailable: line.unavailable || { name: previousItem?.name || line.code, unit, masterId: previous.id, masterLabel: previous.label }
      };
      const value = validatedQuantity(line.quantity, item, next);
      const validQuantity = value !== null;
      return {
        ...migrateSurveyLineToMaster(line, previousItem, item),
        unavailable: undefined,
        quantity: validQuantity ? value : null,
        inputPending: !validQuantity
      };
    });
    if (options.syncConsulting !== false && estimate.consulting) estimate.consulting.fiscalYear = Number(next.fiscalYear);
    populateMasterSelects();
    populateCategories();
    renderEstimate();
    scheduleSave();
    document.dispatchEvent(new CustomEvent("ezsekisan:fiscalyearchange", { detail: { fiscalYear: Number(next.fiscalYear), masterId: next.id } }));
    const pendingCount = estimate.lines.length - currentResult().lines.length;
    showToast(next.label + "に切り替えました" + (pendingCount ? "。測量明細" + pendingCount + "件が計算対象外です" : ""));
    return true;
  }

  function setUnifiedFiscalYear(year) {
    const next = preferredMaster("mlit", Number(year));
    if (!next) return false;
    return switchMaster(next.id);
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 500);
  }

  function safeName() {
    return (estimate.projectName || "測量積算書").trim() || "測量積算書";
  }

  function saveEstimateFile() {
    const payload = clone(estimate);
    payload.masterVersion = activeMaster().masterVersion;
    payload.exportedAt = new Date().toISOString();
    payload.masterLabel = activeMaster().label;
    if (activeMaster().scopeStatus === "user-custom") payload.customMaster = clone(activeMaster());
    download(`${safeName()}.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    showToast("積算書JSONを保存しました");
  }

  function importEstimate(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const before = { estimate, editorMasterId, masters };
      try {
        const imported = readData(reader.result);
        if (imported?.customMaster) {
          const custom = validateCustomMaster(imported.customMaster);
          const existing = masters.find(master => master.id === custom.id);
          if (!existing || JSON.stringify(existing) !== JSON.stringify(custom)) {
            custom.id = "import-" + custom.fiscalYear + "-" + Date.now();
            masters = [...masters, custom];
          }
          imported.masterId = custom.id;
        }
        const candidate = normalizeDraft(imported);
        if (hasDraftContent(estimate) && !confirm("現在の入力を読み込んだ積算書に置き換えますか？")) {
          masters = before.masters;
          return;
        }
        estimate = candidate;
        editorMasterId = candidate.masterId;
        renderAll();
        if (masters !== before.masters) persistMasters();
        projectChanged();
        recoverableDraft = null;
        renderDraftRecovery();
        persistEstimate();
        const excluded = estimate.lines.length - currentResult().lines.length;
        showToast("積算書を読み込みました" + (excluded ? "。測量明細" + excluded + "件は計算対象外です" : ""));
      } catch (error) {
        const restore = estimate !== before.estimate;
        ({ estimate, editorMasterId, masters } = before);
        if (restore) renderAll();
        alert("積算書を読み込めませんでした。\n" + error.message);
      }
    };
    reader.onerror = () => alert("ファイルを開けませんでした");
    reader.readAsText(file, "utf-8");
  }

  function exportCsv() {
    const result = currentResult();
    const quote = (value) => `"${String(value ?? "").replace(/^\s*[=+@-]/, prefix => typeof value === "string" ? "'" + prefix : prefix).replace(/"/g, '""')}"`;
    const master = activeMaster();
    const rows = [["使用マスター", master.label], ["歩掛年度", master.walkYear || master.fiscalYear], ["技術者単価年度", master.rateYear || master.fiscalYear], [], ["コード", "分類", "作業項目", "標準数量", "適用数量", "計算単位", "変化率", "標準直接人件費", "標準機械経費", "標準通信運搬費", "標準材料費", "標準直接費", "採用単価", "直接作業費", "精度管理費", "合計", "基準書頁", "直接経費率頁", "入力数量", "入力単位", "単価備考"]];
    result.lines.forEach((line) => rows.push([line.code, line.category, line.name, line.standardQuantity, priceMultiplier(line), priceUnit(line), line.totalCorrectionRate, line.standardLabor, line.standardMachine, line.standardCommunication, line.standardMaterial, line.standardDirect, line.totalUnitPrice ?? line.unitPrice, line.directWork, line.precision, line.total, line.source?.standardPage || "", line.source?.ratioPage || "", line.quantity, line.unit, line.totalUnitPrice != null && line.precision ? "精度管理費込" : ""]));
    for (const issue of validationIssues(result)) if (issue.severity === "error") rows.push(["計算対象外", issue.text]);
    const t = result.totals;
    rows.push([], ["", "", "直接測量費", "", "", "", "", "", "", t.directMeasurement], ["", "", "諸経費", "", "", "", "", "", "", t.overhead], ["", "", "業務価格", "", "", "", "", "", "", t.businessPrice], ["", "", "消費税", "", "", "", "", "", "", t.tax], ["", "", "税込合計", "", "", "", "", "", "", t.total]);
    download(`${safeName()}.csv`, "\ufeff" + rows.map((row) => row.map(quote).join(",")).join("\r\n"), "text/csv;charset=utf-8");
    showToast("CSVを出力しました");
  }

  function saveMasterMeta() {
    if (!$("masterYear").value || !$("masterYear").reportValidity()) return;
    const master = editableMasterCopy();
    master.jurisdictionCode = $("masterJurisdiction").value;
    master.jurisdictionName = jurisdictionName(master.jurisdictionCode);
    master.jurisdictionType = master.jurisdictionCode === "mlit" ? "national" : "prefecture";
    master.fiscalYear = Math.trunc(num($("masterYear").value, master.fiscalYear));
    master.label = $("masterLabel").value.trim() || `${master.fiscalYear}年度マスター`;
    master.effectiveFrom = $("masterEffective").value;
    master.bundled = false;
    master.verificationStatus = "user-supplied";
    master.scopeStatus = "user-custom";
    if (!saveEditedMaster(master)) return;
    if (master.id === estimate.masterId) switchMaster(master.id);
    else populateMasterSelects();
    renderMasterEditor();
    showToast("年度情報を保存しました");
  }

  function saveRolePrices() {
    for (const input of document.querySelectorAll(".role-price-input")) {
      if (!Number.isSafeInteger(Number(input.value)) || Number(input.value) <= 0) {
        input.focus();
        return showToast("日額には1円以上の整数を入力してください");
      }
    }
    const master = editableMasterCopy();
    document.querySelectorAll(".role-price-input").forEach((input) => { master.roles[input.dataset.role].price = Math.max(0, Math.floor(num(input.value))); });
    master.bundled = false;
    if (!saveEditedMaster(master)) return;
    if (master.id === estimate.masterId) { renderEstimate(); updateSelectedItemMeta(); scheduleSave(); document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange")); }
    populateMasterSelects();
    renderMasterEditor();
    showToast("技術者単価を保存しました");
  }

  function editableMasterCopy() {
    const source = editorMaster();
    const copy = markCustomMaster(clone(source));
    if (source.bundled || source.catalogManaged) {
      copy.id = "custom-" + (copy.rateYear || copy.fiscalYear) + "-" + Date.now();
      copy.label += "（編集用）";
    }
    return copy;
  }

  function saveEditedMaster(copy) {
    const previous = masters;
    const source = editorMaster();
    masters = source.id === copy.id ? masters.map(entry => entry === source ? copy : entry) : [...masters, copy];
    try { persistMasters(); }
    catch (_) {
      masters = previous;
      showToast("端末に単価セットを保存できません。保存容量を確認してください");
      return false;
    }
    editorMasterId = copy.id;
    if (estimate.masterId === source.id) estimate.masterId = copy.id;
    return true;
  }

  function exportMaster() {
    const master = clone(editorMaster());
    delete master.bundled;
    download(`${master.label}.json`, JSON.stringify(master, null, 2), "application/json;charset=utf-8");
    showToast("年度マスターを書き出しました");
  }

  function importMaster(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const master = validateCustomMaster(readData(reader.result));
        master.id = `import-${master.fiscalYear || "year"}-${Date.now()}`;
        master.label = master.label || `${master.fiscalYear || "新"}年度マスター`;
        master.bundled = false;
        normalizeMasterMetadata(master, $("masterJurisdiction").value || activeMaster().jurisdictionCode);
        master.verificationStatus = "user-supplied";
        master.scopeStatus = "user-custom";
        masters.push(master);
        try { persistMasters(); } catch (error) { masters.pop(); throw error; }
        editorMasterId = master.id;
        switchMaster(master.id);
        renderMasterEditor();
        showToast("年度マスターを読み込みました");
      } catch (error) { alert(`マスターを読み込めませんでした。\n${error.message}`); }
    };
    reader.readAsText(file, "utf-8");
  }

  async function sha256Hex(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function validatedCatalogPath(path) {
    if (!/^data\/[a-z0-9._/-]+$/i.test(path) || path.includes("..")) throw new Error("配信パスが不正です");
    const url = new URL(path, location.href);
    if (url.origin !== location.origin) throw new Error("外部配信先は使用できません");
    return url.href;
  }

  function validateCatalogMaster(master, entry) {
    if (!master?.roles || !Array.isArray(master.workItems) || !master.workItems.length) throw new Error("マスター形式が不正です");
    if (entry.jurisdictionCode !== "mlit" || entry.verificationStatus !== "standard-reference") throw new Error("全国標準以外のマスターは自動追加できません");
    if (master.verificationStatus !== "standard-reference") throw new Error("全国標準の検証状態が一致しません");
    if (String(master.jurisdictionCode) !== String(entry.jurisdictionCode) || num(master.fiscalYear) !== num(entry.fiscalYear)) throw new Error("地域または年度がカタログと一致しません");
  }

  async function checkForMasterUpdates({ silent = false } = {}) {
    const status = $("masterUpdateStatus");
    const button = $("checkMasterUpdatesButton");
    if (location.protocol === "file:") {
      status.textContent = "ローカルファイル版では自動更新できません。GitHub Pages公開版で起動すると検証済み年度マスターを確認します。";
      if (!silent) showToast("公開版で年度マスターを更新確認できます");
      return;
    }
    button.disabled = true;
    if (!silent) status.textContent = "検証済みマスターの配信カタログを確認しています…";
    try {
      const response = await fetch(validatedCatalogPath(masterCatalogPath), { cache: "no-store" });
      if (!response.ok) throw new Error(`カタログ取得失敗（${response.status}）`);
      const catalog = await response.json();
      if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.masters)) throw new Error("カタログ形式が不正です");
      let added = 0;
      for (const entry of catalog.masters) {
        if (entry.jurisdictionCode !== "mlit" || entry.verificationStatus !== "standard-reference") continue;
        const alreadyInstalled = masters.some((master) => (master.catalogEntryId || master.id) === entry.id && String(master.masterVersion || "") === String(entry.version));
        if (alreadyInstalled) continue;
        const masterResponse = await fetch(validatedCatalogPath(entry.path), { cache: "no-store" });
        if (!masterResponse.ok) throw new Error(`${entry.jurisdictionName} ${entry.fiscalYear}年度の取得に失敗しました`);
        const raw = await masterResponse.text();
        if ((await sha256Hex(raw)) !== String(entry.sha256).toLowerCase()) throw new Error(`${entry.jurisdictionName} ${entry.fiscalYear}年度の検証値が一致しません`);
        const master = JSON.parse(raw);
        validateCatalogMaster(master, entry);
        master.catalogEntryId = entry.id;
        master.id = masters.some((installed) => installed.id === entry.id) ? `${entry.id}@${entry.version}` : entry.id;
        master.masterVersion = entry.version;
        master.verificationStatus = "standard-reference";
        master.scopeStatus = "national-standard-reference";
        master.catalogManaged = true;
        master.bundled = false;
        normalizeMasterMetadata(master, entry.jurisdictionCode);
        masters.push(master);
        added += 1;
      }
      if (added) {
        persistMasters();
        populateMasterSelects();
        status.textContent = `${added}件の全国標準単価セットを追加しました。標準単価セットから選択できます。`;
        showToast(`検証済みマスターを${added}件追加しました`);
      } else {
        status.textContent = `更新確認済み（${catalog.updatedAt || "更新日不明"}）。利用可能な検証済みマスターは最新です。`;
        if (!silent) showToast("年度マスターは最新です");
      }
    } catch (error) {
      status.textContent = `更新確認に失敗しました：${error.message}。現在収録済みのマスターはそのまま使用できます。`;
      if (!silent) showToast("年度マスターを更新できませんでした");
    } finally {
      button.disabled = false;
    }
  }

  function deleteMaster() {
    const master = editorMaster();
    if (master.id === estimate.masterId || master.id === recoverableDraft?.masterId) return showToast("使用中のマスターです。先に別の単価セットに切り替えてください");
    if (master.bundled) {
      showToast("初期収録マスターは削除できません");
      return;
    } else {
      if (!confirm(`「${master.label}」を削除しますか？`)) return;
      masters = masters.filter((entry) => entry.id !== master.id);
      editorMasterId = estimate.masterId;
      showToast("年度マスターを削除しました");
    }
    persistMasters();
    renderAll();
    scheduleSave();
  }

  function canUseDocumentImport() {
    return !window.matchMedia(MOBILE_IMPORT_QUERY).matches;
  }

  function activateViewButton(button) {
    if (!button || (button.dataset.view === "import" && !canUseDocumentImport())) return false;
    document.querySelectorAll(".view-tab").forEach((entry) => entry.classList.toggle("active", entry === button));
    document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
    $(`${button.dataset.view}View`).classList.add("active");
    if (button.dataset.view === "report") $("reportScope").value = suggestedReport(document.body.dataset.businessScope);
    const businessScope = button.dataset.businessScope || "";
    document.body.dataset.businessScope = businessScope;
    if (businessScope === "survey") {
      populateCategories();
      renderEstimate();
    }
    document.dispatchEvent(new CustomEvent("ezsekisan:businessscope", { detail: { scope: businessScope } }));
    if (button.dataset.view === "master") { editorMasterId = estimate.masterId; populateMasterSelects(); renderMasterEditor(); }
    if (button.dataset.view === "guide") renderGuideSourceLedger(true);
    if (button.dataset.view === "report") renderReportSettings();
    if (button.dataset.view === "consulting") document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
    return true;
  }

  function enforceMobileImportAvailability() {
    const importButton = document.querySelector('.view-tab[data-view="import"]');
    const unavailable = !canUseDocumentImport();
    importButton?.toggleAttribute("hidden", unavailable);
    if (importButton) {
      importButton.tabIndex = unavailable ? -1 : 0;
      if (unavailable) importButton.setAttribute("aria-hidden", "true");
      else importButton.removeAttribute("aria-hidden");
    }
    if (unavailable && $("importView").classList.contains("active")) {
      activateViewButton(document.querySelector('.view-tab[data-business-scope="design"]'));
    }
  }

  function bindEvents() {
    const openAboutTool = () => {
      const dialog = $("aboutToolDialog");
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    };
    ["aboutToolButton", "publisherInfoButton"].forEach((id) => $(id).addEventListener("click", openAboutTool));
    $("closeAboutToolButton").addEventListener("click", () => $("aboutToolDialog").close());
    $("aboutToolDialog").addEventListener("click", (event) => { if (event.target === $("aboutToolDialog")) $("aboutToolDialog").close(); });
    document.querySelectorAll(".view-tab").forEach((button) => button.addEventListener("click", () => activateViewButton(button)));
    const mobileImportMedia = window.matchMedia(MOBILE_IMPORT_QUERY);
    mobileImportMedia.addEventListener?.("change", enforceMobileImportAvailability);
    enforceMobileImportAvailability();
    $("guideSourceYear").addEventListener("change", () => renderGuideSourceLedger(false));
    $("surveyKeywordList").addEventListener("click", (event) => {
      const button = event.target.closest("[data-survey-keyword]");
      if (!button) return;
      activeSurveyKeyword = button.dataset.surveyKeyword;
      workflowState().survey.keyword = activeSurveyKeyword;
      workflowState().survey.category = "";
      populateCategories();
      scheduleSave();
    });
    $("categorySelect").addEventListener("change", () => { workflowState().survey.category = $("categorySelect").value; populateItems(); scheduleSave(); });
    $("itemSelect").addEventListener("change", updateSelectedItemMeta);
    $("newItemQuantity").addEventListener("keydown", blockInvalidQuantityKey);
    $("newItemQuantity").addEventListener("paste", blockInvalidQuantityPaste);
    $("newItemQuantity").addEventListener("input", (event) => { enforceQuantityPrecision(event.target, quantityInputItem(event.target), true); updateSurveyAddState(); });
    $("newItemQuantity").addEventListener("change", (event) => { normalizeQuantityInput(event.target, quantityInputItem(event.target), true); updateSurveyAddState(); });
    $("surveyConditionFields").addEventListener("input", (event) => {
      if (event.target.id === "surveyConditionValue") rememberSurveyConditionSelections();
      updateSurveyAddState();
    });
    $("surveyConditionFields").addEventListener("change", (event) => {
      if (event.target.classList.contains("survey-rule-condition") || event.target.classList.contains("survey-rule-matrix") || event.target.id === "surveyConditionValue") rememberSurveyConditionSelections();
      updateSurveyAddState();
    });
    $("addItemButton").addEventListener("click", addItem);
    $("jurisdictionSelect").addEventListener("change", (event) => {
      estimate.submissionJurisdictionCode = event.target.value;
      scheduleSave();
      document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
      showToast(event.target.value ? `見積提出先を${jurisdictionName(event.target.value)}に設定しました（単価は全国標準のままです）` : "見積提出先を未設定にしました");
    });
    $("fiscalYearSelect").addEventListener("change", (event) => switchMaster(event.target.value));
    ["projectName", "estimateDate", "projectMemo"].forEach((id) => $(id).addEventListener("input", updateEstimateField));
    document.querySelectorAll(".project-info-input").forEach((input) => input.addEventListener("input", updateProjectInfo));
    document.querySelectorAll(".cost-input").forEach((input) => input.addEventListener("input", updateOptions));
    ["taxRate", "useElectronic", "useFourDigits", "adjustBusinessPrice", "travelMode", "safetyRate"].forEach((id) => $(id).addEventListener("change", updateOptions));
    $("lineTableBody").addEventListener("input", (event) => {
      const row = event.target.closest("tr");
      const line = estimate.lines.find((entry) => entry.id === row?.dataset.lineId);
      if (!line) return;
      if (event.target.classList.contains("line-quantity")) {
        const item = activeMaster().workItems.find((entry) => entry.code === line.code);
        if (event.target.value === "") {
          line.quantity = null;
          line.inputPending = true;
        } else {
          const quantity = enforceQuantityPrecision(event.target, item, true);
          line.quantity = quantity > 0 ? quantity : null;
          line.inputPending = !line.quantity;
        }
      }
      if (event.target.classList.contains("line-correction")) line.correctionRate = num(event.target.value) / 100;
      if (event.target.classList.contains("line-condition")) {
        line.conditionValue = event.target.value === "" ? null : num(event.target.value);
        const item = activeMaster().workItems.find((entry) => entry.code === line.code);
        const valueKey = surveyConditionValueMemoryKey(item);
        if (valueKey) conditionMemory("survey").values[valueKey] = line.conditionValue;
      }
      if (event.target.classList.contains("line-cloud-group")) line.pointCloudGroup = event.target.value.trim();
      if (event.target.classList.contains("line-area")) line.workArea = event.target.value === "" ? null : num(event.target.value);
      if (event.target.classList.contains("line-manual-price")) line.manualUnitPrice = Math.max(0, num(event.target.value));
      const result = currentResult();
      renderSummary(result);
      scheduleSave();
    });
    $("lineTableBody").addEventListener("keydown", blockInvalidQuantityKey);
    $("lineTableBody").addEventListener("paste", blockInvalidQuantityPaste);
    $("lineTableBody").addEventListener("change", (event) => {
      const row = event.target.closest("tr");
      const line = estimate.lines.find((entry) => entry.id === row?.dataset.lineId);
      if (line && event.target.classList.contains("line-code")) {
        const item = activeMaster().workItems.find((entry) => entry.code === event.target.value);
        if (item) {
          line.code = item.code;
          line.quantity = null;
          line.inputPending = true;
          line.correctionRate = 0;
          Object.assign(line, inheritedSurveyConditions(item));
          delete line.workArea;
          delete line.pointCloudGroup;
          line.precisionRate = item.precisionRate;
          line.manualUnitPrice = 0;
          showToast(`作業項目を「${item.name}」へ変更しました。積算数量を入力してください`);
        }
      }
      if (line && event.target.classList.contains("line-quantity")) {
        const item = activeMaster().workItems.find((entry) => entry.code === line.code);
        const quantity = normalizeQuantityInput(event.target, item, true);
        line.quantity = quantity > 0 ? quantity : null;
        line.inputPending = !(quantity > 0);
      }
      if (line && event.target.classList.contains("line-precision")) line.precisionRate = num(event.target.value);
      if (line && event.target.classList.contains("line-rule")) {
        const selected = event.target.selectedOptions[0];
        const rate = num(selected?.dataset.rate);
        const label = selected?.dataset.conditionLabel || selected?.textContent?.trim() || "";
        line.correctionSelections = line.correctionSelections || {};
        line.correctionSelectionLabels = line.correctionSelectionLabels || {};
        line.correctionSelections[event.target.dataset.rule] = rate;
        line.correctionSelectionLabels[event.target.dataset.rule] = label;
        conditionMemory("survey").values[event.target.dataset.rule] = { label, rate };
      }
      if (line && event.target.classList.contains("line-rule-matrix")) {
        const item = activeMaster().workItems.find((entry) => entry.code === line.code);
        const rule = (item?.correctionRules || []).find((entry) => entry.id === event.target.dataset.rule);
        const values = rule ? matrixValuesFrom(row, rule, "line-rule-matrix") : null;
        const rate = values && rule ? matrixRuleRate(rule, values) : null;
        if (rule && !values) {
          const partial = Object.fromEntries(Array.from(row.querySelectorAll(".line-rule-matrix"), select => [select.dataset.dimension, select.value]));
          (line.correctionSelectionValues ||= {})[rule.id] = partial;
        }
        if (rule && values && rate !== null) {
          const label = matrixRuleLabel(rule, values);
          line.correctionSelections = line.correctionSelections || {};
          line.correctionSelectionLabels = line.correctionSelectionLabels || {};
          line.correctionSelectionValues = line.correctionSelectionValues || {};
          line.correctionSelections[rule.id] = rate;
          line.correctionSelectionLabels[rule.id] = label;
          line.correctionSelectionValues[rule.id] = values;
          conditionMemory("survey").values[rule.id] = { label, rate, values };
        }
      }
      if (line && event.target.matches(".line-rule, .line-rule-matrix, .line-condition")) {
        const adding = activeMaster().workItems.find(entry => entry.code === $("itemSelect").value);
        if (adding) { applySurveyConditionMemory(adding); updateSurveyAddState(); }
      }
      const updated = currentResult();
      renderLines(updated);
      renderSummary(updated);
      scheduleSave();
    });
    $("lineTableBody").addEventListener("click", (event) => {
      const button = event.target.closest(".delete-line");
      if (!button) return;
      const row = button.closest("tr");
      estimate.lines = estimate.lines.filter((line) => line.id !== row.dataset.lineId);
      recalculate();
    });
    $("newEstimateButton").addEventListener("click", () => {
      if (hasDraftContent(estimate) && !confirm("現在の積算内容を消して新規作成しますか？")) return;
      recoverableDraft = null; estimate = emptyEstimate(); projectChanged(); editorMasterId = estimate.masterId; renderAll(); renderDraftRecovery(); persistEstimate(); showToast("新しい積算書を作成しました");
    });
    $("restoreDraftButton").addEventListener("click", restoreSavedDraft);
    $("dismissDraftButton").addEventListener("click", dismissSavedDraft);
    $("saveEstimateButton").addEventListener("click", saveEstimateFile);
    $("loadEstimateButton").addEventListener("click", () => $("estimateFileInput").click());
    $("estimateFileInput").addEventListener("change", (event) => { if (event.target.files[0]) importEstimate(event.target.files[0]); event.target.value = ""; });
    $("exportCsvButton").addEventListener("click", exportCsv);
    $("reportScope").addEventListener("change", renderReportTarget);
    $("printButton").addEventListener("click", openReportView);
    document.querySelectorAll(".report-input, .report-section-input").forEach((input) => input.addEventListener("input", updateReportSettings));
    document.querySelectorAll(".report-section-input").forEach((input) => input.addEventListener("change", updateReportSettings));
    $("clearIssuerProfileButton").addEventListener("click", clearIssuerProfile);
    $("selectClientSetButton").addEventListener("click", () => setReportSections(["quote", "summary", "breakdown"]));
    $("selectFullSetButton").addEventListener("click", () => setReportSections(["quote", "summary", "breakdown", "unitDetail", "conditions"]));
    $("previewPrintButton").addEventListener("click", printReport);
    $("masterEditorSelect").addEventListener("change", (event) => { editorMasterId = event.target.value; renderMasterEditor(); });
    $("applyMasterMetaButton").addEventListener("click", saveMasterMeta);
    $("saveRolePricesButton").addEventListener("click", saveRolePrices);
    $("checkMasterUpdatesButton").addEventListener("click", () => checkForMasterUpdates());
    $("exportMasterButton").addEventListener("click", exportMaster);
    $("importMasterButton").addEventListener("click", () => $("masterFileInput").click());
    $("masterFileInput").addEventListener("change", (event) => { if (event.target.files[0]) importMaster(event.target.files[0]); event.target.value = ""; });
    $("deleteMasterButton").addEventListener("click", deleteMaster);
    window.addEventListener("beforeunload", () => { if (sessionDirty) persistEstimate(); });
    window.addEventListener("beforeprint", () => {
      if (new URLSearchParams(location.search).get("__qa_report") && $("printDocument").children.length) return;
      if (!$("reportView").classList.contains("active")) $("reportScope").value = suggestedReport(document.body.dataset.businessScope);
      renderPrintDocument();
    });
    window.addEventListener("afterprint", () => { delete $("printDocument").dataset.mode; document.title = defaultDocumentTitle; });
  }

  window.EzSekisanApp = {
    getEstimate: () => estimate,
    openReportView,
    getSurveyResult: currentResult,
    getSurveyIssues: () => validationIssues(currentResult()).filter(issue => issue.severity === "error").map(issue => issue.text),
    getActiveSurveyMaster: activeMaster,
    setUnifiedFiscalYear,
    getSubmissionJurisdictionCode: () => estimate.submissionJurisdictionCode || "",
    getSubmissionJurisdictionName: () => estimate.submissionJurisdictionCode ? jurisdictionName(estimate.submissionJurisdictionCode) : "",
    getSurveyItemsForScope: (scope, master = activeMaster()) => surveyItemsForScope(master, scope),
    getSurveyKeywordDefinitions: () => clone(surveyKeywordDefinitions),
    getSurveyRegulationGroups: () => clone(surveyRegulationGroups),
    getSurveyRegulationGroup: (item) => clone(regulationGroupForItem(item)),
    getSurveyRegulationPath: regulationPathForItem,
    getSurveySource: item => item.source?.url ? item.source : (activeMaster().sourceLinks || []).find(link => String(link?.label || "").includes("第1編 測量業務")),
    getConditionMemory: (scope) => conditionMemory(scope),
    getWorkflowState: workflowState,
    saveDraft: scheduleSave,
    notify: showToast,
    canUseDocumentImport,
    setAddButtonValidationState,
    showMissingInputPopup,
    applyImportedProjectNameIfEmpty,
    importSurveyLines,
    addCaseSources,
    updateCaseSource,
    removeCaseSource,
    safeName
  };

  bindEvents();
  renderAll();
  if (new URLSearchParams(location.search).get("__qa_report") === "survey") {
    const item = activeMaster().workItems.find((entry) => entry.code === "2-2-1-1");
    estimate.projectName = "匿名化・帳票QA測量業務";
    estimate.projectInfo = { ...defaultProjectInfo(), orderingParty: "匿名発注機関", department: "検査用部署", workLocation: "匿名化済み", contractPeriod: "令和8年度" };
    estimate.lines = item ? [{ id: "qa-survey-line", code: item.code, quantity: 10, correctionRate: 0, correctionSelections: Object.fromEntries(item.correctionRules.map(rule => [rule.id, rule.options[0].rate])), correctionSelectionLabels: Object.fromEntries(item.correctionRules.map(rule => [rule.id, rule.options[0].label])), conditionValue: item.conditionFormula?.default, precisionRate: item.precisionRate, manualUnitPrice: 0 }] : [];
    estimate.report = { ...defaultReportSettings(estimate.date), ...emptyIssuerProfile(), clientName: "匿名発注機関 御中", companyName: "株式会社アイズ測量", quoteNumber: "QA-2026-001", delivery: "契約条件による", validity: "発行日から30日", paymentTerms: "契約条件による", remarks: "帳票レイアウト検査用の匿名化データです。", sections: { quote: true, summary: true, breakdown: true, unitDetail: true, conditions: true } };
    renderAll();
    renderPrintDocument();
  }
  renderDraftRecovery();
  checkForMasterUpdates({ silent: true });
})();
