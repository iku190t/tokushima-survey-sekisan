"use strict";
// Requires Playwright and Chrome. No real user data or requests to other sites.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "tmp", "browser");
fs.mkdirSync(output, {recursive:true});

(async () => {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || "chrome", headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1440, height:940}});
    const errors = [], alerts = [];
    page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
    page.on("dialog", dialog => {
      if (dialog.type() === "alert") alerts.push(dialog.message());
      return dialog.accept();
    });
    page.setDefaultTimeout(6000);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://localhost") return route.abort();
      const file = path.resolve(root, url.pathname.slice(1) || "index.html");
      return file.startsWith(root + path.sep) && fs.existsSync(file) ? route.fulfill({path:file}) : route.abort();
    });
    const app = "http://localhost/";
    await page.goto(app);
    assert.deepEqual(errors, []);
    const tab = scope => page.locator('.view-tab[data-business-scope="' + scope + '"]').click();
    const view = name => page.locator('.view-tab[data-view="' + name + '"]').first().click();
    const total = () => page.evaluate(() => window.EzSekisanApp.getSurveyResult().totals.total);
    for (const [scope, expected] of Object.entries({design:332,planning:122,geology:127})) {
      await tab(scope);
      await page.click("#openWorkCatalog");
      const rows = page.locator("#workCatalogList article");
      assert.equal(await rows.count(), expected, scope);
      await page.selectOption("#workCatalogMode","auto");
      console.log(scope, "automatic", await rows.count(), "/", expected);
      const selected = await rows.first().locator("strong").textContent();
      await rows.first().locator("button").click();
      assert.ok((await page.locator("#consultingPreset option:checked").textContent()).includes(selected.replace(/^地質(?:解析|一般)　/,"")));
      await page.click("#openWorkCatalog");
      await page.selectOption("#workCatalogMode","manual");
      if (await rows.count()) {
        const task = await rows.first().locator("strong").textContent();
        await rows.first().locator("button").click();
        assert.ok(task.includes(await page.locator("#consultingPresetBasis strong").textContent().then(t=>t.replace(/^人工入力　/,""))));
        assert.equal(await page.locator(".manual-walk-days").first().inputValue(),"");
      } else await page.keyboard.press("Escape");
    }
    await tab("survey");
    await page.click("#openSurveyCatalog");
    assert.equal(await page.locator("#workCatalogList article").count(),152);
    await page.fill("#workCatalogQuery","11-1-2-1");
    assert.equal(await page.locator("#workCatalogList article").count(),1);
    await page.press("#workCatalogQuery","Enter");
    assert.equal(await page.inputValue("#itemSelect"),"11-1-2-1");
    const runSurvey = ({ codes, masterId }) => page.evaluate(({ codes, masterId }) => {
      const app = window.EzSekisanApp;
      const get = id => document.getElementById(id);
      function change(input, value, type = "change") {
        input.value = String(value);
        input.dispatchEvent(new Event(type, {bubbles:true}));
      }
      if (masterId) change(get("fiscalYearSelect"),masterId);
      document.querySelector('[data-survey-keyword="all"]').click();
      change(get("categorySelect"), "");
      const master = app.getActiveSurveyMaster();
      const failures = [];
      const items = codes ? codes.map(code => master.workItems.find(i => i.code === code)) : master.workItems;
      for (const item of items) {
        change(get("itemSelect"),item.code);
        if (get("itemSelect").value !== item.code) throw Error("unavailable " + item.code);
        const area = item.applicability || {};
        const q = item.unit === area.unit ? Math.max(area.minimum || 0, Math.min(area.maximum ?? Infinity, item.standardQuantity)) : item.standardQuantity;
        change(get("newItemQuantity"),q,"input");
        if (get("surveyWorkArea")) change(get("surveyWorkArea"),120,"input");
        if (get("surveyConditionValue")) change(get("surveyConditionValue"),item.conditionFormula.default,"input");
        for (const input of document.querySelectorAll("#surveyConditionFields select")) {
          if (input.classList.contains("survey-rule-matrix")) {
            change(input,input.dataset.dimension === "width" ? "95-105" : "25");
          } else {
            input.selectedIndex = Math.min(2,input.options.length-1);
            input.dispatchEvent(new Event("change",{bubbles:true}));
          }
        }
        const before = app.getEstimate().lines.length;
        get("addItemButton").click();
        if (app.getEstimate().lines.length !== before + 1) {
          failures.push([item.code,get("surveyPresetStatus").textContent]); continue;
        }
        const row = get("lineTableBody").lastElementChild;
        const manual = row.querySelector(".line-manual-price");
        if (manual) {
          change(manual,34500,"input");
          change(manual,34500);
        }
        const result = app.getSurveyResult();
        if (result.lines.length !== before + 1 || !(result.lines.at(-1).total > 0) ||
            !Number.isSafeInteger(result.totals.total) || /NaN|undefined/.test(get("lineTableBody").textContent)) {
          failures.push([item.code,app.getSurveyIssues(),result.lines.at(-1)?.total]);
        }
        if (!codes) get("lineTableBody").lastElementChild.querySelector(".delete-line").click();
      }
      return {master:master.id, count:items.length, failures};
    },{ codes, masterId });
    const ids = await page.locator("#fiscalYearSelect option").evaluateAll(options => options.map(o=>o.value));
    assert.equal(ids.length,3);
    if (!process.env.QUICK) for (const id of [...ids].reverse()) {
      const check = await runSurvey({masterId:id});
      console.log(check.master,check.count);
      assert.equal(check.count,id === "standard-r8-2026" ? 152 : 150);
      assert.deepEqual(check.failures,[]);
    }
    await page.click("#newEstimateButton");
    const cloud = await runSurvey({codes:["11-1-2-1","11-1-2-2"]});
    assert.deepEqual(cloud.failures,[]);
    assert.equal(await page.evaluate(()=>window.EzSekisanApp.getSurveyResult().lines.filter(x=>x.sharedExpenseApplied).length),1);
    await page.locator(".line-cloud-group").last().fill("B");
    await page.locator(".line-cloud-group").last().press("Tab");
    assert.equal(await page.evaluate(()=>window.EzSekisanApp.getSurveyResult().lines.filter(x=>x.sharedExpenseApplied).length),2);
    await page.click("#newEstimateButton");
    await page.selectOption("#itemSelect","9-1-2");
    await page.fill("#newItemQuantity","0.1");
    const selector = '.survey-rule-condition[data-rule="scaleRegion"]';
    async function region(input, label) {
      const index = await page.locator(input).evaluate((s,label)=>[...s.options].findIndex(o=>o.dataset.conditionLabel===label),label);
      assert.ok(index>0);
      await page.selectOption(input,{index});
    }
    await region(selector,"1/200 耕地／平地");
    await region(selector,"1/500 都市近郊／平地");
    await page.click("#addItemButton");
    const selectedRegion = () => page.locator(".line-rule option:checked").getAttribute("data-condition-label");
    assert.equal(await selectedRegion(),"1/500 都市近郊／平地");
    await region(".line-rule","1/500 大市街地／平地");
    assert.equal(await page.locator(selector+" option:checked").getAttribute("data-condition-label"),"1/500 大市街地／平地");
    await page.selectOption("#fiscalYearSelect",ids[1]);
    assert.equal(await selectedRegion(),"1/500 大市街地／平地");
    await page.click("#newEstimateButton");
    const checks = await runSurvey({codes:["4-1-10","7-1-2-7","10-2-1-5","11-3-2-1"]});
    assert.deepEqual(checks.failures,[]);
    const rate = page.locator(".line-correction").first();
    await rate.fill("12.5");
    await rate.press("Tab");
    const csvDownload = page.waitForEvent("download");
    await page.click("#exportCsvButton");
    const csv = fs.readFileSync(await (await csvDownload).path(),"utf8");
    assert.match(csv,/10,000m²/);
    assert.doesNotMatch(csv,/NaN|undefined/);
    const initial = await total();
    assert.ok(initial > 0);
    const snapshot = () => page.evaluate(() => {
      const app = window.EzSekisanApp;
      const lines = app.getEstimate().lines;
      const first = lines[0];
      return [lines.length,app.getSurveyResult().lines.length,first.correctionRate,first.correctionSelectionLabels,first.correctionSelectionValues];
    });
    const saved = await snapshot();
    assert.equal(saved[2],0.125);
    assert.deepEqual(saved[4].crossSectionWidthInterval,{width:"95-105", interval:"25"});
    await page.selectOption("#fiscalYearSelect",ids[1]);
    assert.deepEqual(await snapshot(),[4,3,...saved.slice(2)]);
    await page.selectOption("#fiscalYearSelect",ids[0]);
    assert.deepEqual(await snapshot(),saved);
    assert.equal(await total(),initial);
    await page.locator(".line-area").fill("99");
    await page.locator(".line-area").press("Tab");
    assert.equal((await snapshot())[1],3);
    await page.locator(".line-area").fill("120");
    await page.locator(".line-area").press("Tab");
    assert.equal(await total(),initial);
    await page.selectOption("#travelMode","manual");
    await page.fill('[data-cost="travel"]',"76543");
    await page.selectOption("#travelMode","lodging");
    assert.ok(await page.isDisabled('[data-cost="travel"]'));
    assert.ok(await page.isVisible("#lodgingField"));
    await page.fill('[data-cost="lodging"]',"12000");
    assert.equal(await page.evaluate(()=>window.EzSekisanApp.getSurveyResult().totals.lodging),12000);
    await page.selectOption("#travelMode","manual");
    assert.equal(await page.inputValue('[data-cost="travel"]'),"76543");
    assert.ok(await page.isHidden("#lodgingField"));
    assert.equal(await page.evaluate(()=>window.EzSekisanApp.getSurveyResult().totals.lodging),0);
    await page.fill("#projectName","匿名検証業務");
    await view("master");
    await page.fill("#role-surveyEngineer","86400");
    await page.click("#saveRolePricesButton");
    const edited = await total();
    assert.ok(edited > initial);
    await page.waitForFunction(()=>document.getElementById("saveState").textContent==="自動保存済み");
    const download = page.waitForEvent("download");
    await page.click("#saveEstimateButton");
    const file = await (await download).path();
    const json = JSON.parse(fs.readFileSync(file));
    assert.equal(json.customMaster.roles.surveyEngineer.price,86400);
    await page.reload();
    await page.click("#restoreDraftButton");
    assert.equal(await total(),edited);
    assert.deepEqual(await snapshot(),saved);
    await page.click("#newEstimateButton");
    assert.equal(await total(),0);
    await page.setInputFiles("#estimateFileInput",{name:"QA.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(json))});
    await page.waitForFunction(()=>window.EzSekisanApp.getEstimate().projectName === "匿名検証業務");
    assert.equal(await total(),edited);
    assert.deepEqual(await snapshot(),saved);
    await page.setInputFiles("#estimateFileInput",{name:"bad.json",mimeType:"application/json",buffer:Buffer.from('{"lines":[null]}')});
    await page.waitForTimeout(150);
    assert.match(alerts.pop(),/読み込めません/);
    assert.equal(await total(),edited);
    await tab("survey");
    await page.click("#printButton");
    assert.equal(await page.inputValue("#reportScope"),"survey");
    await page.click("#selectFullSetButton");
    await page.evaluate(()=>{ window.print=()=>window.dispatchEvent(new Event("beforeprint")); });
    await page.click("#previewPrintButton");
    const checkQuote = async expected => {
      const quote = await page.locator(".quote-total-row dd").textContent();
      assert.equal(Number(quote.replace(/\D/g,"")),expected);
      assert.doesNotMatch(await page.locator("#printDocument").textContent(),/NaN|undefined/);
    };
    await checkQuote(edited);
    assert.equal(await page.locator("#printDocument > section").count(),5);
    await page.pdf({path:path.join(output,"survey.pdf"),preferCSSPageSize:true,printBackground:true});
    await tab("survey");
    await page.locator(".line-code").first().selectOption("1-1-1");
    assert.equal(await page.locator(".line-quantity").first().inputValue(),"");
    await page.click("#printButton");
    await page.click("#previewPrintButton");
    assert.match(await page.locator(".report-quote-page").textContent(),/未確定/);
    await tab("design");
    await page.locator(".consulting-manual-entry summary").click();
    await page.fill("#consultingTaskName","試験項目");
    await page.fill("#consultingDays","4");
    await page.click("#addConsultingLineButton");
    await page.click("#consultingPrintButton");
    assert.equal(await page.inputValue("#reportScope"),"combined");
    await page.click("#previewPrintButton");
    const combinedTotal = () => page.evaluate(()=>window.EzSekisanConsulting.getResult().totals.total);
    assert.ok(await combinedTotal() > 0);
    await checkQuote(await combinedTotal());
    await page.pdf({path:path.join(output,"combined.pdf"),preferCSSPageSize:true,printBackground:true});
    await tab("design");
    await page.check("#consultingIncludeSurvey");
    await view("report");
    await page.click("#previewPrintButton");
    await checkQuote(await combinedTotal());
    assert.match(await page.locator(".report-quote-page").textContent(),/未確定/);
    for (const width of [360,390,720,768,1024,1152,1366,1920]) {
      await page.setViewportSize({width,height:840});
      for (const scope of ["survey","planning","geology","design","master","guide","report"]) {
        if (["master","guide","report"].includes(scope)) await view(scope); else await tab(scope);
        if (!await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1)) {
          console.log(scope, width, await page.evaluate(()=>[document.documentElement.scrollWidth,...[...document.querySelectorAll("body *")].filter(el => el.getBoundingClientRect().right>innerWidth+1 && el.clientWidth>0 && !el.closest(".table-scroll")).slice(0,7).map(el=>[el.tagName,el.id,el.className,Math.round(el.getBoundingClientRect().right)])]));
          errors.push(scope+" overflows at "+width);
        }
        if (width===390 && scope==="design") {
          assert.ok(await page.locator('[data-view="import"]').isHidden());
          await page.click("#openWorkCatalog");
          assert.ok(await page.evaluate(()=>{const d=document.getElementById("workCatalog");return d.scrollWidth===d.clientWidth;}));
          await page.screenshot({path:path.join(output,"mobile.png")});
          await page.keyboard.press("Escape");
        }
      }
    }
    await page.click("#aboutToolButton");
    await page.click("#closeAboutToolButton");
    await view("master");
    await page.click("#checkMasterUpdatesButton");
    await page.waitForFunction(()=>!document.getElementById("checkMasterUpdatesButton").disabled);
    const masterDownload = page.waitForEvent("download");
    await page.click("#exportMasterButton");
    const masterFile = fs.readFileSync(await (await masterDownload).path());
    await page.setInputFiles("#masterFileInput",{name:"master.json",mimeType:"application/json",buffer:masterFile});
    await page.waitForFunction(()=>window.EzSekisanApp.getEstimate().masterId.startsWith("import-"));
    assert.equal(await page.evaluate(()=>window.EzSekisanApp.getActiveSurveyMaster().roles.surveyEngineer.price),86400);
    await page.fill("#masterLabel","テスト版");
    await page.click("#applyMasterMetaButton");
    const importedId = await page.inputValue("#masterEditorSelect");
    await tab("survey");
    await page.selectOption("#fiscalYearSelect",ids[0]);
    await view("master");
    await page.selectOption("#masterEditorSelect",importedId);
    await page.click("#deleteMasterButton");
    assert.equal(await page.locator('#masterEditorSelect option[value="'+importedId+'"]').count(),0);
    assert.deepEqual(alerts,[]);
    assert.deepEqual(errors,[]);
    console.log("PASS survey UI, catalog, years, drafts, custom prices, print and responsive layouts");
  } finally {await browser.close();}
})().catch(error => {console.error(error);process.exitCode=1;});
