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
      const lines = cells.map((row, i) => ({ text: row.join(" "), words: row.map((text, n) => ({
        text, bbox: { x0: n * 225 + 20, x1: n * 225 + 170, y0: i * 42 + 5, y1: i * 42 + 28 }
      })) }));
      window.Tesseract = { createWorker: async () => ({
        recognize: async () => ({ data: { text: lines.map((x) => x.text).join("\n"), blocks: [{ paragraphs: [{ lines }] }] } }),
        terminate: async () => {}
      }) };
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
    assert.deepEqual(errors, []);
    console.log("OK: 4 services, photo preview, drops, scale, duplicate rows, yearly hold, partial import, reset, PDF text, scanned pages");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
