"use strict";

// Offline Edge integration. Playwright must be available in NODE_PATH.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const expected = { design: 38, planning: 33, geology: 14 };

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
        const seen = new Set();
        for (const family of await options(group)) {
          await page.selectOption(group, family);
          for (const id of await options(preset)) {
            assert.ok(id.includes("-" + year + "-") || id === "design-note-r" + (year - 2018), id);
            assert.ok(!seen.has(id), id);
            seen.add(id);
            await page.selectOption(preset, id);
            const amount = page.locator(".consulting-rule-quantity");
            assert.ok(await amount.count() > 0, id);
            for (const field of await amount.all()) {
              assert.equal(await field.inputValue(), "", id + " quantity must start empty");
              await field.fill("1");
            }
            for (const field of await page.locator("select.consulting-rule-condition").all()) await field.selectOption({ index: 1 });
            for (const field of await page.locator("input.consulting-rule-condition[type=number]").all()) await field.fill("0.5");
            await page.click(add);
            assert.deepEqual(errors, [], id + " " + errors);
            const { totals, lines, excluded } = await result();
            assert.ok(lines.length && lines.every((row) => row.amount > 0), id);
            assert.equal(excluded, 0, id);
            assert.ok(totals.total > 0, id);
            assert.equal(await page.locator("#consultingLineBody tr").count(), lines.length, id);
            assert.ok(!(await page.locator("#consultingLineBody").textContent()).includes("[object Object]"));
            assert.ok((await page.locator("#consultingTotalAmount").textContent()).includes(totals.total.toLocaleString("ja-JP")), id);
            if (family === "2-3" && scope === "design") {
              assert.equal(totals.computerUse, Math.floor(totals.designLabor * 2 / 100));
              await page.locator(".edit-consulting-preset").last().click();
              assert.equal(await page.inputValue(".consulting-rule-quantity"), "1");
              await page.fill(".consulting-rule-quantity", "2");
              await page.selectOption('[data-condition-id="terrain"]', "mountain");
              await page.click(add);
              const updated = await result();
              assert.equal(updated.lines.length, lines.length, "全職種をまとめて更新し元の明細を残さない");
              assert.ok(updated.lines.every((line, i) => line.days > 2 * lines[i].days));
              assert.equal(await page.inputValue('[data-condition-id="terrain"]'), "mountain");
            }
            await clear();
          }
        }
        assert.equal(seen.size, count, scope);
        console.log(year, scope, seen.size, "added, priced and removed");
      }
    }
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
    assert.ok((await page.locator("#consultingPresetStatus").textContent()).includes("上限"));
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
