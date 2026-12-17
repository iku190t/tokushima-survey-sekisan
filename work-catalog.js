(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const dialog = $("workCatalog");
  const list = $("workCatalogList");
  const familyFilter = $("workCatalogFamily");
  const modeFilter = $("workCatalogMode");
  const pack = window.CONSULTING_RULE_PACK;
  const engine = window.ConsultingEngine;
  let entries = [];

  function select(id, value) {
    const control = $(id);
    control.value = value;
    if (control.value !== value) throw new Error("現在の年度・業務の候補を確認してください");
    control.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function useEntry({ preset, mode }) {
    dialog.close();
    try {
      if (mode === "auto") {
        document.querySelector('#consultingKeywordList [data-consulting-keyword="all"]').click();
        select("consultingRuleGroup", preset.familyCode);
        select("consultingPreset", preset.id);
        $("consultingPreset").focus();
        $("consultingPreset").scrollIntoView({ block: "center" });
      } else if (mode === "manual") {
        document.querySelector(".consulting-manual-entry").open = true;
        select("consultingServiceType", preset.serviceType);
        $("consultingTaskName").value = preset.label;
        $("consultingDays").value = "";
        $("consultingRole").focus();
        $("consultingRole").scrollIntoView({ block: "center" });
        window.EzSekisanApp.notify("原表の条件・補正を確認して、職種別に人工を入力してください");
      }
    } catch (error) { window.EzSekisanApp.notify(error.message); }
  }

  function render() {
    const rows = document.createDocumentFragment();
    for (const entry of entries) {
      const { preset, coverage, mode } = entry;
      if (familyFilter.value && familyFilter.value !== preset.familyCode) continue;
      if (modeFilter.value !== "all" && modeFilter.value !== mode) continue;
      const row = document.createElement("article");
      const label = document.createElement("strong");
      label.textContent = preset.label;
      const explanation = document.createElement("small");
      explanation.textContent = (preset.standardUnit ? preset.standardUnit + " ／ " : "") +
        (coverage.status === "market-rate-input" ? "数量と市場単価、単価の根拠を入力します"
          : mode === "auto" ? "条件と数量から計算できます"
          : mode === "reference" ? "作業班や規格等を確認するための表です。単独では積算に追加できません。"
          : "原表で補正や追加・控除を確認し、必要な人工を職種ごとに入力してください。");
      const body = document.createElement("div");
      body.append(label, explanation);
      const { url, page } = preset.source || {};
      if (/^https:\/\/(?:[a-z.]+\.)?mlit\.go\.jp\//i.test(url)) {
        const link = document.createElement("a");
        link.href = url.split("#")[0] + (page ? "#page=" + page : "");
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "国交省資料" + (page ? " p." + page : "");
        body.append(link);
      }
      row.append(body);
      if (mode === "reference") {
        const note = document.createElement("span");
        note.textContent = "参照用";
        row.append(note);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = mode === "auto" ? "button primary" : "button";
        button.textContent = coverage.status === "market-rate-input" ? "市場単価を入力" : mode === "auto" ? "条件を入力" : "名称を手動欄へ";
        button.addEventListener("click", () => useEntry(entry));
        row.append(button);
      }
      rows.append(row);
    }
    if (!rows.childNodes.length) rows.append("この区分に該当する項目はありません。");
    list.replaceChildren(rows);
    list.scrollTop = 0;
  }

  $("openWorkCatalog").addEventListener("click", () => {
    const year = Number(window.EzSekisanApp.getEstimate().consulting.fiscalYear);
    const services = new Set([...$("consultingServiceType").options].map(option => option.value));
    const groups = new Map();
    entries = pack.rules.filter(p => p.fiscalYear === year && services.has(p.serviceType)).map(preset => {
      const family = pack.families.find(f => f.fiscalYear === year && f.serviceType === preset.serviceType && f.familyCode === preset.familyCode);
      const rule = engine.findConditionRule(preset, window.CONSULTING_CONDITION_RULES, year);
      const coverage = engine.classifyPresetCoverage(preset, rule, family);
      groups.set(preset.familyCode, family?.title || "");
      return { preset, coverage, mode: coverage.canCalculate ? "auto" : coverage.status === "reference-only" ? "reference" : "manual" };
    });
    $("workCatalogTitle").textContent = "令和" + (year - 2018) + "年度 " + document.querySelector(".view-tab.active").textContent + "の収録項目";
    familyFilter.replaceChildren(new Option("すべての作業区分", ""), ...[...groups].map(([code, title]) => new Option(code + " " + title, code)));
    modeFilter.value = "all";
    render();
    dialog.showModal();
  });
  familyFilter.addEventListener("change", render);
  modeFilter.addEventListener("change", render);
})();
