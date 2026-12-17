(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const app = window.EzSekisanApp;
  const dialog = $("workCatalog");
  // 4業務で同じダイアログを利用する。非表示の業務タブの内側には置かない。
  document.body.append(dialog);
  const list = $("workCatalogList");
  const familyFilter = $("workCatalogFamily");
  const modeFilter = $("workCatalogMode");
  const query = $("workCatalogQuery");
  const normalize = str => String(str || "").normalize("NFKC").toLowerCase().replace(/[\s・／/（()）|｜-]+/g,"");
  const engine = window.ConsultingEngine;
  const modes = {auto:"条件・数量で計算", market:"単価を入力", manual:"人工を入力", reference:"参照用の表"};
  let entries = [];

  function select(id, value) {
    const control = $(id);
    control.value = value;
    if (control.value !== value) throw new Error("現在の年度・業務の候補を確認してください");
    control.dispatchEvent(new Event("change", {bubbles:true}));
  }

  function useEntry({survey, groupId, id}) {
    dialog.close();
    try {
      const control = survey ? "itemSelect" : "consultingPreset";
      if (!Array.from($(control).options).some(o=>o.value===id)) {
        document.querySelector(survey ? '[data-survey-keyword="all"]' : '[data-consulting-keyword="all"]').click();
        select(survey ? "categorySelect" : "consultingRuleGroup", groupId);
      }
      if ($(control).value !== id) select(control,id);
      const target = document.querySelector(survey ? "#newItemQuantity" : "#consultingQuantityFields input:not(:disabled), .manual-walk-days, #consultingMarketUnit:not(:disabled)") || $(control);
      target.focus({preventScroll:true});
      $(control).scrollIntoView({block:"center"});
    } catch (e) { app.notify(e.message); }
  }

  function render() {
    const fragment = document.createDocumentFragment();
    const terms = query.value.trim().split(/[\s　]+/).map(normalize).filter(Boolean);
    for (const entry of entries) {
      const {groupId,label,mode,unit,source} = entry;
      if (familyFilter.value && familyFilter.value !== groupId) continue;
      if (modeFilter.value !== "all" && modeFilter.value !== mode) continue;
      if (!terms.every(term=>entry.words.includes(term))) continue;
      const row = document.createElement("article");
      const body = document.createElement("div");
      const heading = document.createElement("strong");
      heading.textContent = label;
      const subtitle = document.createElement("small");
      subtitle.textContent = [entry.group, unit, modes[mode]].filter(Boolean).join("　／　");
      body.append(heading,subtitle);
      const {url, page, standardPage} = source || {};
      if (/^https:\/\/(?:[a-z0-9.-]+\.)?mlit\.go\.jp\//i.test(url)) {
        const link = document.createElement("a");
        const number = page || standardPage;
        link.href = number ? url.split("#")[0] + "#page=" + number : url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "国交省資料" + (number ? " p." + number : "");
        body.append(link);
      }
      row.append(body);
      if (mode === "reference") {
        const note = document.createElement("span");
        note.textContent = "単独積算の対象外";
        row.append(note);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "button" + (mode === "auto" ? " primary" : "");
        button.textContent = mode === "auto" ? "この工種を選択" : modes[mode];
        button.setAttribute("aria-label",label + "　" + button.textContent);
        button.addEventListener("click",()=>useEntry(entry));
        row.append(button);
      }
      fragment.append(row);
    }
    if (!fragment.childNodes.length) fragment.append("一致する工種がありません。作業区分や検索語を変えてください。");
    list.replaceChildren(fragment);
    list.scrollTop = 0;
  }

  function open(survey) {
    const master = app.getActiveSurveyMaster();
    const year = Number(survey ? master.fiscalYear : app.getEstimate().consulting.fiscalYear);
    const services = new Set([...$("consultingServiceType").options].map(option=>option.value));
    const pack = window.CONSULTING_RULE_PACK;
    entries = survey ? app.getSurveyItemsForScope("survey",master).map(item=>({
      survey, id:item.code, groupId:item.category, group:item.category, label:item.code + "｜" + item.name,
      unit:item.standardQuantity + item.unit + "当り", mode:item.pricingMode === "manualUnitPrice" ? "market" : "auto",
      source:app.getSurveySource(item), aliases:app.getSurveyRegulationPath(item)
    })) : pack.rules.filter(p=>Number(p.fiscalYear)===year && services.has(p.serviceType)).map(preset=>{
      const family = pack.families.find(f=>Number(f.fiscalYear)===year && f.serviceType===preset.serviceType && f.familyCode===preset.familyCode);
      const rule = engine.findConditionRule(preset,window.CONSULTING_CONDITION_RULES,year);
      const coverage = engine.classifyPresetCoverage(preset,rule,family);
      const type = services.size > 1 ? (preset.serviceType==="geologyGeneral" ? "地質一般　" : "地質解析　") : "";
      return {
        id:preset.id, groupId:preset.familyCode, group:preset.familyCode + " " + (family?.title || "共通"), label:type + preset.label,
        unit:preset.standardUnit, source:preset.source, aliases:preset.originalLabel,
        mode:coverage.status==="market-rate-input" ? "market" : coverage.canCalculate ? "auto" : coverage.status==="reference-only" ? "reference" : "manual"
      };
    });
    const groups = new Map();
    for (const entry of entries) {
      groups.set(entry.groupId,entry.group);
      entry.words = normalize([entry.label,entry.group,entry.unit,entry.aliases].join(" "));
    }
    if (!survey) entries.sort((a,b)=>a.groupId.localeCompare(b.groupId,"ja",{numeric:true}));
    $("workCatalogTitle").textContent = "令和" + (year-2018) + "年度 " + (survey ? "測量業務" : document.querySelector(".view-tab.active").textContent.trim()) + "の収録項目";
    const sorted = [...groups].sort(([a],[b])=>a.localeCompare(b,"ja",{numeric:true}));
    familyFilter.replaceChildren(new Option("すべての作業区分",""), ...sorted.map(([key,title])=>new Option(title,key)));
    modeFilter.replaceChildren(new Option("すべての計算方法","all"), ...Object.entries(modes).filter(([mode])=>entries.some(e=>e.mode===mode)).map(([mode,title])=>new Option(title,mode)));
    query.value = "";
    render();
    dialog.showModal();
    if (matchMedia("(pointer:fine)").matches) query.focus();
  }
  $("openWorkCatalog").addEventListener("click",()=>open(false));
  $("openSurveyCatalog").addEventListener("click",()=>open(true));
  query.addEventListener("input",render);
  query.addEventListener("keydown",event=>{
    if (event.isComposing || event.key !== "Enter") return;
    const buttons = list.querySelectorAll("button");
    if (buttons.length === 1) buttons[0].click();
    else if (buttons.length) buttons[0].focus();
  });
  familyFilter.addEventListener("change",render);
  modeFilter.addEventListener("change",render);
})();
