"use strict";

// Offline Edge integration. Playwright must be available in NODE_PATH.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const expected = { design: 226, planning: 67, geology: 27 };

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(5500);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => { errors.push(dialog.message()); return dialog.accept(); });
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://localhost") return route.abort();
      const local = path.resolve(root, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
      return local.startsWith(root + path.sep) ? route.fulfill({ path: local }) : route.abort();
    });
    await page.goto("http://localhost/");
    const options = (selector) => page.locator(selector).evaluate((select) => Array.from(select.options, (item) => item.value));
    const group = "#consultingRuleGroup";
    const preset = "#consultingPreset";
    const add = "#addConsultingPresetButton";
    const remove = "#consultingLineBody .delete-consulting-line";
    const result = () => page.evaluate(() => {
      const data = window.EzSekisanConsulting.getResult();
      return { totals: data.totals, lines: data.lines, excluded: data.excludedLines.length };
    });
    const clear = async () => {
      await page.locator(remove).first().click();
      assert.equal(await page.locator(remove).count(), 0);
      assert.equal((await result()).totals.total, 0);
    };
    for (const year of [2026, 2025, 2024]) {
      if ((await page.inputValue("#consultingFiscalYear")) !== String(year)) await page.selectOption("#consultingFiscalYear", String(year));
      for (const [scope, count] of Object.entries(expected)) {
        await page.click(`.view-tab[data-business-scope="${scope}"]`);
        await page.click('[data-consulting-keyword="all"]');
        const test = await page.evaluate(({scope,year}) => {
          const app=window.EzSekisanApp, consulting=window.EzSekisanConsulting;
          const get=id=>document.getElementById(id);
          const all=s=>[...document.querySelectorAll(s)];
          const enter=(el,value,event="change")=>{
            el.value=String(value);
            if(el.value!==String(value))throw new Error("Missing option "+value);
            el.dispatchEvent(new Event(event,{bubbles:true}));
          };
          const group=get("consultingRuleGroup"), preset=get("consultingPreset");
          const counts={auto:0,manual:0,market:0};
          const ids=new Set(), failures=[];
          for (const family of [...group.options].map(o=>o.value)) {
            enter(group,family);
            for (const {value:id,dataset:{mode}} of [...preset.options]) {
              try {
                if(ids.has(id)) throw new Error("Duplicate "+id);
                ids.add(id);
                enter(preset,id);
                if(mode==="manual"){
                  const fields=all(".manual-walk-days");
                  if(!fields.length || fields.some(el=>el.value)) throw new Error("人工欄");
                  enter(fields[0],1.25,"input");
                  enter(get("manualWalkBasis"),"合成例　原表と条件を確認して算出","input");
                } else if (mode==="market"){
                  const unit=get("consultingMarketUnit");
                  if (!unit.value) enter(unit,"m");
                  if(get("consultingMarketQuantity").value) throw new Error("数量の初期値");
                  enter(get("consultingMarketQuantity"),2,"input");
                  enter(get("consultingMarketUnitPrice"),18000,"input");
                  enter(get("consultingMarketSource"),"試験用単価","input");
                } else {
                  const fields=all(".consulting-rule-quantity");
                  if(!fields.length || fields.some(el=>el.value)) throw new Error("数量欄");
                  for(const el of fields) enter(el,Math.max(1,Number(el.min||0)),"input");
                }
                for (const el of all("select.consulting-rule-condition")) enter(el,el.options[1].value);
                for (const el of all("input.consulting-rule-condition[type=number]")) enter(el,Math.max(0.5, Number(el.min||0)),"input");
                get("addConsultingPresetButton").click();
                const result=consulting.getResult(), data=app.getEstimate().consulting;
                if(!result.lines.length || result.excludedLines.length || result.lines.some(row=>!(row.amount>0)) ||
                  !(result.totals.total>0) || !Number.isSafeInteger(result.totals.total) ||
                  result.lines.length!==get("consultingLineBody").rows.length ||
                  !get("consultingTotalAmount").textContent.includes(result.totals.total.toLocaleString("ja-JP")) ||
                  /NaN|undefined|\[object Object\]/.test(get("consultingLineBody").textContent) ||
                  data.lines.some(row=>row.standardWalk?.id!==id || row.standardWalk?.fiscalYear!==year)){
                  throw new Error(JSON.stringify([get("consultingPresetStatus").textContent,result.excludedLines[0]?.reason,result.lines.map(l=>l.amount)]));
                }
                if (mode==="manual" && !data.lines[0].standardWalk?.manualLabor) throw new Error("人工モード");
                if (mode==="market" && result.lines[0].amount!==36000) throw new Error("単価");
                if (mode==="market" && (["2-4","2-5","2-6"].includes(family) ?
                  result.totals.geologyIndirect!==36000 || result.totals.geologyLabor!==0 :
                  result.totals.geologyIndirect!==0 || result.totals.geologyLabor!==36000)) throw new Error("間接調査費と直接調査費の分類");
                if (mode==="manual" && !window.checkedManual) {
                  window.checkedManual=true;
                  document.querySelector(".edit-consulting-preset").click();
                  if(get("manualWalkBasis").value!==data.lines[0].standardWalk.manualBasis || +all(".manual-walk-days")[0].value!==1.25) throw new Error("人工編集の復元");
                  enter(all(".manual-walk-days")[0],2.5,"input");
                  get("addConsultingPresetButton").click();
                  if(data.lines.length!==1 || +data.lines[0].days!==2.5) throw new Error("人工更新");
                }
                if (family==="2-3" && scope==="design" && result.totals.computerUse!==Math.floor(result.totals.designLabor*2/100)) throw new Error("計算機");
                if (family==="4-2" && scope==="geology" && !(result.totals.softGroundLabor>0)) throw new Error("軟弱地盤");
                document.querySelector(".delete-consulting-line").click();
                if(consulting.getResult().totals.total!==0 || data.lines.length) throw new Error("削除");
                counts[mode]++;
              } catch(err){
                failures.push([id,mode,err.message]);
                if(failures.length>5) return {failures};
                app.getEstimate().consulting.lines=[];
                document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
              }
            }
          }
          const expectedIds=window.CONSULTING_RULE_PACK.rules.filter(p=>p.fiscalYear===year && (scope==="geology"?p.serviceType.startsWith("geology"):p.serviceType===scope)).filter(p=>{
            const family=window.CONSULTING_RULE_PACK.families.find(f=>f.serviceType===p.serviceType && f.familyCode===p.familyCode && f.fiscalYear===year);
            return window.ConsultingEngine.classifyPresetCoverage(p,window.ConsultingEngine.findConditionRule(p,window.CONSULTING_CONDITION_RULES,year),family).status!=="reference-only";
          }).map(p=>p.id);
          return {failures,counts,missing:expectedIds.filter(id=>!ids.has(id)),n:ids.size};
        },{scope,year});
        assert.deepEqual(test.failures,[],String(year)+" "+scope+" "+JSON.stringify(test.failures));
        assert.deepEqual(test.missing,[]);
        assert.deepEqual(errors,[]);
        assert.equal(test.counts.auto, count, scope);
        assert.equal(test.n, {design:321, planning:year === 2026 ? 122 : 114, geology:116}[scope]);
        assert.equal(test.counts.market,scope==="geology"?87:0);
        console.log(year,scope,test.n,test.counts);
        if (scope==="design") {
          await page.selectOption(group,"2-3");
          await page.fill(".consulting-rule-quantity","1");
          await page.selectOption('[data-condition-id="terrain"]',{index:1});
          await page.click(add);
          const {lines}=await result();
          await page.locator(".edit-consulting-preset").last().click();
          assert.equal(await page.inputValue(".consulting-rule-quantity"),"1");
          await page.fill(".consulting-rule-quantity","2");
          await page.selectOption('[data-condition-id="terrain"]',"mountain");
          await page.click(add);
          const updated=await result();
          assert.equal(updated.lines.length,lines.length);
          assert.ok(updated.lines.every((line,i)=>line.days>2*lines[i].days));
          assert.equal(await page.inputValue('[data-condition-id="terrain"]'),"mountain");
          await clear();
          await page.selectOption(group,"8-2");
          const bridge = await page.locator(preset).evaluate(select => [...select.options].find(o=>o.text.includes("3径間連続ポストテンションT桁橋"))?.value);
          assert.ok(bridge);
          await page.selectOption(preset,bridge);
          const condition = id => page.locator('[data-condition-id="'+id+'"]');
          await page.fill(".consulting-rule-quantity","1");
          await condition("count-structure").selectOption("3");
          assert.equal(await condition("count-shape").isVisible(),false);
          await condition("count-spans").selectOption("3");
          await condition("bridgeLength").fill("168");
          assert.ok((await page.textContent("#consultingConditionSummary")).includes("0.6倍"));
          await condition("count-structure").selectOption("1");
          await condition("count-prelim").selectOption("2");
          await condition("count-shape").selectOption("4");
          await page.click(add);
          const bridgeFactor = () => page.evaluate(() => window.EzSekisanApp.getEstimate().consulting.lines[0].standardWalk.correctionFactor);
          assert.equal(await bridgeFactor(),2.048);
          const basicBridge = await result();
          assert.ok(basicBridge.lines.length>0 && !basicBridge.excluded);
          await page.locator(".edit-consulting-preset").first().click();
          assert.equal(await condition("bridgeLength").inputValue(),"168");
          await condition("count-structure").selectOption("2");
          await condition("bridgeLength").fill("160");
          await page.click(add);
          assert.equal(await bridgeFactor(),1.31235);
          const similarBridge = await result();
          assert.equal(similarBridge.lines.length,basicBridge.lines.length);
          assert.ok(similarBridge.totals.total>0 && similarBridge.totals.total<basicBridge.totals.total);
          await clear();
        }
      }
    }
    await page.selectOption(group,"2-1");
    await page.selectOption(preset,"geologyGeneral-2024-market-rock-66-0");
    await page.selectOption('[data-condition-id="rockBoreDepth"]',"80");
    await page.selectOption('[data-condition-id="boringDirection"]',"inclined");
    await page.fill("#consultingMarketQuantity","60");
    await page.fill("#consultingMarketUnitPrice","10001");
    await page.fill("#consultingMarketSource","試験用単価");
    await page.click(add);
    assert.equal((await result()).lines[0].amount,12701*60);
    await page.click(".edit-consulting-preset");
    assert.equal(await page.inputValue('[data-condition-id="rockBoreDepth"]'),"80");
    assert.equal(await page.inputValue("#consultingMarketQuantity"),"60");
    await clear();
    await page.selectOption(group, "3-5");
    await page.selectOption("#consultingPricingMode", "market");
    await page.selectOption("#consultingMarketUnit", "km");
    await page.fill("#consultingMarketQuantity", "2.5");
    await page.fill("#consultingMarketUnitPrice", "48000");
    await page.fill("#consultingMarketSource", "匿名見積書 2024-04-02");
    await page.click(add);
    assert.equal((await result()).lines[0].amount, 120000, "市場単価入力時は職種や人工不要");
    await page.click(".edit-consulting-preset");
    assert.equal(await page.inputValue("#consultingMarketQuantity"), "2.5");
    await page.fill("#consultingMarketQuantity", "3");
    await page.click(add);
    assert.equal((await result()).lines[0].amount, 144000);
    await page.selectOption("#consultingFiscalYear", "2026");
    assert.equal((await result()).excluded, 1);
    assert.equal((await result()).totals.total, 0);
    await page.selectOption("#consultingFiscalYear", "2024");
    assert.equal((await result()).lines[0].amount, 144000);
    await clear();
    await page.fill('[data-cost="geologyDirectNonLabor"]', "150000");
    await page.selectOption('[data-safety="mode"]', "weighted");
    assert.ok((await result()).totals.geologySafetyIssue);
    await page.fill('[data-safety="directExpenses"]', "50000");
    await page.fill('[data-safety="cityA"]', "100");
    await page.fill('[data-safety="cityB"]', "200");
    await page.fill('[data-safety="other"]', "300");
    assert.equal((await result()).totals.geologySafety, 7100);
    await page.selectOption('[data-safety="mode"]', "other");
    assert.equal((await result()).totals.geologySafety, 4500);
    await page.selectOption('[data-safety="mode"]', "none");
    assert.equal((await result()).totals.geologySafety, 0);
    await page.fill('[data-cost="geologyDirectNonLabor"]', "");
    await page.selectOption(group, "5-5");
    await page.fill(".consulting-rule-quantity", "1");
    await page.selectOption("select.consulting-rule-condition", { index: 4 });
    await page.fill("input.consulting-rule-condition[type=number]", "0.601");
    assert.ok((await page.locator("#consultingPresetStatus").textContent()).includes("0.6km²以下"));
    await page.fill("input.consulting-rule-condition[type=number]", "0.6");
    await page.click(add);
    assert.equal((await result()).lines[0].days, 2.7);
    await clear();
    await page.evaluate(() => {
      window.EzSekisanApp.getEstimate().consulting.additionalCosts.push({
        id: "bad", name: "旧ファイルの不正費用", costBucket: "geologyDirectNonLabor",
        quantity: -2, unitPrice: 10000, unit: "本", category: "material", source: "匿名資料"
      });
      document.dispatchEvent(new CustomEvent("ezsekisan:estimatechange"));
    });
    assert.equal((await result()).totals.total, 0);
    assert.match(await page.locator("#consultingAdditionalCostBody").textContent(), /計算対象外/);
    assert.ok(await page.evaluate(() => window.EzSekisanConsulting.getIssues().some((issue) => issue.includes("計算対象外"))));
    await page.click(".edit-additional-cost");
    await page.fill("#consultingAdditionalQuantity", "2");
    await page.click("#addConsultingAdditionalCost");
    assert.equal((await result()).totals.geologyDirectNonLabor, 20000);
    assert.equal(await page.locator(".edit-additional-cost").count(), 1);
    await page.click(".delete-additional-cost");
    assert.equal((await result()).totals.total, 0);
    await page.fill("#consultingTaxRate", "101");
    await page.locator("#consultingTaxRate").blur();
    assert.equal(await page.inputValue("#consultingTaxRate"), "10");
    assert.equal((await result()).totals.taxRate, 0.1);
    assert.deepEqual(errors, []);
    console.log("OK: consulting browser coverage and market-price restoration");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
