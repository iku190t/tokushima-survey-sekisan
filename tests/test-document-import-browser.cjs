"use strict";

// Optional integration test. Run with playwright, pdfjs-dist and pdf-lib in
// NODE_PATH and Edge installed. The OCR provider is simulated and the PDF
// renderer is served from the locally installed package. No external requests.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { PDFDocument } = require("pdf-lib");
const pdfRoot = path.dirname(require.resolve("pdfjs-dist/package.json"));
const root = path.resolve(__dirname, "..");

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const pdfPath = url.pathname.match(/^\/npm\/pdfjs-dist@[\d.]+\/((?:build|cmaps|standard_fonts)\/[\w.-]+)$/);
      if (url.origin === "https://cdn.jsdelivr.net" && pdfPath) {
        return route.fulfill({
          path: path.resolve(pdfRoot, pdfPath[1]),
          headers: { "Access-Control-Allow-Origin": "*" },
          contentType: pdfPath[1].endsWith(".mjs") ? "text/javascript" : "application/octet-stream"
        });
      }
      if (url.origin !== "http://localhost") return route.abort();
      const pathname = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      const local = path.resolve(root, pathname);
      return local.startsWith(root + path.sep) ? route.fulfill({ path: local }) : route.abort();
    });
    const rows = [
      ["令和８年度 試験地区道路設計業務"],
      ["公図等の転写", "10,000㎡", "６．９"],
      ["作業計画", "㎡", "不明"],
      ["業務着手時"], ["中間打合せ"], ["打合せ"],
      ["路線測量 横断測量", "km", "5.5"],
      ["路線測量 横断測量", "km", "5.5"]
    ];
    await page.addInitScript((cells) => {
      window.testOcrRows = cells;
      window.Tesseract = { createWorker: async () => {
        const lines = window.testOcrRows.map((row, i) => ({ text: row.join(" "), words: row.map((text, n) => ({
          text, bbox: { x0: n * 225 + 20, x1: n * 225 + 170, y0: i * 42 + 5, y1: i * 42 + 28 }
        })) }));
        return {
          recognize: async () => ({ data: { text: lines.map((x) => x.text).join("\n"), blocks: [{ paragraphs: [{ lines }] }] } }),
          terminate: async () => {}
        };
      } };
    }, rows);
    await page.goto("http://localhost/");
    const loc = (id) => page.locator("#" + id);
    const input = (id) => loc(id).inputValue();
    const count = () => loc("pdfClickSelectedCount").textContent();
    const cell = (n) => page.locator('[data-pdf-line-id="p1-l' + n + '"]');
    const drag = (n, target) => cell(n).dragTo(page.locator('[data-pdf-drop-target="' + target + '"]'));
    const add = () => loc("addPdfManualCandidateButton").click();
    const apply = () => loc("applyPdfSelectionNowButton").click();
    const go = (name) => page.locator('.view-tab[data-view="' + name + '"]').click();
    const data = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 700;
      canvas.height = 400;
      return canvas.toDataURL().split(",")[1];
    });
    const file = { name: "test.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
    const manualSamples = [];
    const mismatches = [];
    for (const year of [2024, 2025, 2026]) {
      await go("estimate");
      await loc("fiscalYearSelect").selectOption("standard-r" + (year - 2018) + "-" + year);
      for (const kind of ["design", "planning", "geology"]) {
        const check = await page.evaluate(({ kind, year }) => {
          const el = (id) => document.getElementById(id);
          const change = (id, value) => {
            el(id).value = value;
            el(id).dispatchEvent(new Event("change", { bubbles: true }));
          };
          const packs = window.CONSULTING_RULE_PACK;
          const allowed = window.CONSULTING_WORK_CATALOG.serviceIdsByScope[kind];
          const expected = [], manual = [], market = [];
          for (const rule of packs.rules) {
            if (!allowed.includes(rule.serviceType) || Number(rule.fiscalYear) !== year) continue;
            const family = packs.families.find((f) => f.serviceType === rule.serviceType && f.fiscalYear === year && f.familyCode === rule.familyCode);
            const condition = window.ConsultingEngine.findConditionRule(rule, window.CONSULTING_CONDITION_RULES, year);
            const coverage = window.ConsultingEngine.classifyPresetCoverage(rule, condition, family);
            if (coverage.status === "reference-only" || coverage.status === "unavailable") continue;
            expected.push(rule.id);
            const sample = { label: rule.label, id: rule.id, kind, service: rule.serviceType };
            if (coverage.status === "incomplete-rule") manual.push(sample);
            if (coverage.status === "market-rate-input") market.push(sample);
          }
          const collect = (group, work) => {
            const ids = [];
            for (const option of [...el(group).options]) {
              change(group, option.value);
              ids.push(...[...el(work).options].map((x) => x.value).filter(Boolean));
            }
            return ids.sort();
          };
          document.querySelector('.view-tab[data-business-scope="' + kind + '"]').click();
          document.querySelector('[data-consulting-keyword="all"]').click();
          const regular = collect("consultingRuleGroup", "consultingPreset");
          change("pdfManualKind", kind);
          document.querySelector('[data-pdf-manual-keyword="all"]').click();
          const pdf = collect("pdfManualConsultingRuleGroup", "pdfManualConsultingTaskTemplate");
          const keywords = [...document.querySelectorAll("[data-pdf-manual-keyword]")]
            .map((button) => button.dataset.pdfManualKeyword).filter((id) => id !== "all");
          const grouped = keywords.flatMap((id) => {
            document.querySelector('[data-pdf-manual-keyword="' + id + '"]').click();
            return collect("pdfManualConsultingRuleGroup", "pdfManualConsultingTaskTemplate");
          });
          document.querySelector('[data-pdf-manual-keyword="all"]').click();
          const samples = [];
          for (const service of allowed) {
            const example = manual.find((item) => item.service === service);
            if (example) samples.push({ ...example, input: "人工入力" });
          }
          if (market.length) samples.push({ ...market[0], input: "市場単価" });
          return { regular, pdf, grouped: [...new Set(grouped)].sort(), expected: expected.sort(), samples };
        }, { year, kind });
        assert.deepEqual(check.pdf, check.expected, year + "/" + kind + " PDF selectable tasks");
        assert.deepEqual(check.grouped, check.expected, year + "/" + kind + " PDF grouped tasks");
        if (check.pdf.join("|") !== check.regular.join("|")) mismatches.push(year + "/" + kind);
        if (year === 2026) manualSamples.push(...check.samples);
        console.log(year + "/" + kind + " PDF " + check.pdf.length + " estimate " + check.regular.length + " selectable tasks");
      }
    }
    await loc("pdfManualKind").selectOption("survey", { force: true });
    await go("import");
    await loc("documentFileInput").setInputFiles(file);
    await cell(1).waitFor();
    assert.equal(await input("projectName"), "令和8年度 試験地区道路設計業務");
    await drag(1, "item");
    assert.equal(await input("pdfManualSurveyCode"), "7-1-2-1");
    const rowStatus = () => page.locator('.pdf-row-status-highlight[data-pdf-row-id="p1-r1"]').textContent();
    assert.match(await rowStatus(), /数量未入力/);
    assert.equal(await cell(1).getAttribute("data-dragged"), "true");
    assert.ok(await loc("addPdfManualCandidateButton").isEnabled());
    await drag(5, "unit");
    assert.equal(await input("pdfManualSurveyQuantity"), "");
    await drag(2, "unit");
    assert.equal(await cell(5).getAttribute("data-dragged"), "false");
    await drag(3, "quantity");
    assert.equal(await rowStatus(), "入力完了");
    assert.equal(await input("pdfManualSurveyQuantity"), "6.9");
    assert.match(await loc("pdfManualSurveyConversion").innerText(), /69,000/);
    await add();
    assert.equal(await count(), "1件");
    await drag(1, "item");
    assert.equal(await loc("addPdfManualCandidateButton").textContent(), "変更を保存");
    await loc("pdfManualSurveyQuantity").fill("");
    assert.match(await rowStatus(), /数量未入力/);
    assert.equal(await cell(3).getAttribute("data-dragged"), "true", "original saved value remains highlighted until change is saved");
    await drag(3, "quantity");
    await add();
    assert.equal(await count(), "1件");
    await drag(4, "item");
    await loc("pdfCandidateChoiceList").locator("button").first().click();
    await add();
    assert.equal(await count(), "2件");
    await loc("documentFileInput").setInputFiles({ name: "unsupported.txt", mimeType: "text/plain", buffer: Buffer.from("test") });
    await page.getByText(/読取り失敗/).waitFor();
    assert.equal(await count(), "2件", "failed replacement keeps the pending items");
    for (const [kind, i] of [["design", 7], ["planning", 8], ["geology", 9]]) {
      await loc("pdfManualKind").selectOption(kind);
      await drag(i, "consulting-task");
      if (await loc("pdfCandidateChoiceDialog").isVisible()) await loc("pdfCandidateChoiceList").locator("button").first().click();
      assert.ok(await input("pdfManualConsultingTaskTemplate"), kind);
      await add();
    }
    assert.equal(await count(), "5件");
    await loc("pdfManualKind").selectOption("survey");
    await cell(10).click();
    await cell(13).click();
    assert.equal(await count(), "7件");
    assert.equal(await page.locator('.pdf-row-status-highlight[data-status="complete"]').count(), 3);
    await go("estimate");
    await loc("fiscalYearSelect").selectOption("standard-r7-2025");
    await go("import");
    assert.ok(await loc("applyPdfSelectionNowButton").isDisabled());
    await go("estimate");
    await loc("fiscalYearSelect").selectOption("standard-r8-2026");
    await go("import");
    assert.equal(await count(), "7件");
    await page.evaluate(() => {
      const stop = (event) => {
        if (event.detail.lines.length) event.detail.lines[0].referenceRuleId = "no-such-id";
        document.removeEventListener("ezsekisan:consultingimport", stop, true);
      };
      document.addEventListener("ezsekisan:consultingimport", stop, true);
    });
    await apply();
    assert.equal(await count(), "1件");
    await apply();
    assert.equal(await count(), "0件");
    const result = await page.evaluate(() => {
      const estimate = window.EzSekisanApp.getEstimate();
      return { survey: estimate.lines.map((x) => x.quantity), services: estimate.consulting.lines.map((x) => x.serviceType).sort() };
    });
    assert.deepEqual(result.survey, [5.5, 5.5, 69000, null]);
    assert.deepEqual(result.services, ["design", "geologyAnalysis", "planning"]);
    await cell(10).click();
    assert.equal(await count(), "0件");
    await loc("newEstimateButton").click();
    assert.equal(await page.locator(".pdf-line-hotspot").count(), 0);
    await go("import");
    assert.ok(manualSamples.some((sample) => sample.input === "市場単価"));
    assert.ok(manualSamples.some((sample) => sample.input === "人工入力"));
    await page.evaluate((samples) => { window.testOcrRows = samples.map((sample) => [sample.label]); }, manualSamples);
    await loc("documentFileInput").setInputFiles(file);
    for (const [i, sample] of manualSamples.entries()) {
      await loc("pdfManualKind").selectOption(sample.kind);
      await drag(i, "consulting-task");
      if (await loc("pdfCandidateChoiceDialog").isVisible()) {
        const labels = await loc("pdfCandidateChoiceList").locator("button").allInnerTexts();
        assert.equal(new Set(labels).size, labels.length, "same name and unit must still identify a unique task");
        await page.locator('[data-pdf-candidate-choice="' + sample.id + '"]').click();
      }
      assert.equal(await input("pdfManualConsultingTaskTemplate"), sample.id);
      assert.match(await loc("pdfManualConsultingFields").innerText(), new RegExp(sample.input));
      await add();
      await drag(i, "consulting-task");
      assert.equal(await input("pdfManualConsultingTaskTemplate"), sample.id, "edit must retain the exact manual or market-rate task");
      await add();
    }
    assert.equal(await count(), manualSamples.length + "件");
    await apply();
    assert.equal(await count(), "0件");
    const pending = await page.evaluate(() => window.EzSekisanApp.getEstimate().consulting.lines.map((line) =>
      [line.serviceType, line.referenceRuleId, line.inputPending, line.days, line.amount ?? null]));
    assert.deepEqual(pending, manualSamples.map((s) => [s.service, s.id, true, null, null]));
    const lineIds = await page.evaluate(() => window.EzSekisanApp.getEstimate().consulting.lines.map((line) => line.id));
    for (const [i, sample] of manualSamples.entries()) {
      await page.locator('.view-tab[data-business-scope="' + sample.kind + '"]').click();
      const button = page.locator('[data-consulting-line="' + lineIds[i] + '"] .complete-consulting-preset');
      assert.equal(await button.innerText(), sample.input === "人工入力" ? "人工・根拠を入力" : "数量・単価を入力");
      await button.click();
      assert.equal(await input("consultingPreset"), sample.id);
      if (sample.input === "人工入力") {
        assert.ok(await page.locator(".manual-walk-days").count() > 0);
        assert.equal(await input("manualWalkBasis"), "");
      } else {
        assert.equal(await input("consultingMarketUnitPrice"), "");
        assert.equal(await input("consultingMarketSource"), "");
      }
    }
    await loc("newEstimateButton").click();
    await page.evaluate((cells) => { window.testOcrRows = cells; }, rows);
    await go("import");
    await loc("documentFileInput").setInputFiles(path.join(root, "media/intro-assets/web-sekisan-demo.pdf"));
    await cell(0).waitFor();
    assert.ok(await page.locator(".pdf-click-page").count() > 0);
    assert.match(await page.locator(".pdf-click-page header").first().innerText(), /PDF文字抽出/);
    const pdf = await PDFDocument.create();
    pdf.addPage([700, 400]).drawText("100m", { x: 80, y: 280, size: 14 });
    const scanned = pdf.addPage([700, 400]);
    scanned.drawImage(await pdf.embedPng(file.buffer), { x: 0, y: 0, width: 700, height: 400 });
    scanned.drawText("2", { x: 20, y: 15, size: 12 });
    await loc("documentFileInput").setInputFiles({ name: "mixed.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
    await page.locator('[data-pdf-line-id="p2-l1"]').waitFor();
    assert.match(await page.locator(".pdf-click-page header").first().innerText(), /PDF文字抽出/);
    assert.match(await page.locator(".pdf-click-page header").last().innerText(), /OCR/);
    assert.match(await cell(0).getAttribute("title"), /100m/);
    assert.deepEqual(mismatches, [], "PDF and estimate must offer exactly the same task IDs");
    assert.deepEqual(errors, []);
    console.log("OK: 4 services, photo preview, drops, scale, duplicate rows, yearly hold, partial import, reset, PDF text, scanned pages");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
