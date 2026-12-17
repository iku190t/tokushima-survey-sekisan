"use strict";

// 比較元は工種拡張前の検証済み公開版。Git履歴を含むチェックアウトから実行する。
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const cwd = path.resolve(__dirname, "..");
const baseline = "a1773ca7d29483b1991b59eb3b161bca09aae2d3";
const years = [2024, 2025, 2026];

function inventory(previous) {
  const read = file => previous
    ? execFileSync("git", ["show", baseline + ":" + file], { cwd, encoding:"utf8", maxBuffer:32000000 })
    : fs.readFileSync(path.join(cwd, file), "utf8");
  const context = { EzSekisanApp:{} };
  context.window = context;
  const run = source => vm.runInNewContext(source, context);
  const libraries = ["data/official-role-prices", "data/consulting-master", "data/consulting-condition-rules",
    "data/consulting-rule-pack", ...previous ? [] : ["data/geology-market-items"],
    "data/unit-catalog", "consulting-engine", "data/verified-work-item-expansions"];
  libraries.forEach(file => run(read(file + ".js")));
  // 画面側で追加する留意書・追加歩掛・表示名の確定まで、各版の初期化をそのまま実行。
  const init = read("consulting.js").split("  const $ =");
  assert.ok(init.length >= 2, "consulting.js の初期化範囲を確認してください");
  run(init[0] + "})();");
  const pack = context.CONSULTING_RULE_PACK;
  const engine = context.ConsultingEngine;
  const rows = pack.rules.map(item => {
    const year = item.fiscalYear;
    const family = pack.families.find(f => f.fiscalYear === year && f.familyCode === item.familyCode && f.serviceType === item.serviceType);
    const rule = engine.findConditionRule(item, context.CONSULTING_CONDITION_RULES, year);
    const coverage = engine.classifyPresetCoverage(item, rule, family);
    return { id:item.id, year, service:item.serviceType, mode:coverage.canCalculate ? "calculate" : coverage.status };
  });
  for (const year of years) {
    const items = JSON.parse(read("data/master-standard-r" + (year - 2018) + ".json")).workItems;
    for (const expansion of context.SEKISAN_VERIFIED_WORK_ITEM_EXPANSIONS.filter(x => x.fiscalYear === year)) {
      const index = items.findIndex(item => item.code === expansion.replaceCode);
      if (index >= 0) items.splice(index, 1, ...expansion.items);
    }
    rows.push(...items.map(item => ({ id:"survey-" + year + "-" + item.code, year, service:"survey",
      mode:item.pricingMode === "manualUnitPrice" ? "price" : "calculate" })));
  }
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length, "工種IDの重複");
  return rows;
}

const before = inventory(true);
const current = inventory(false);
const byId = new Map(current.map(row => [row.id, row]));
for (const year of years) {
  const oldRows = before.filter(row => row.year === year);
  const newRows = current.filter(row => row.year === year);
  assert.equal(oldRows.length, [596,597,612][year - 2024]);
  assert.ok(newRows.length >= [722,723,733][year - 2024]);
  for (const row of oldRows) {
    const updated = byId.get(row.id);
    assert.ok(updated, "削除 " + row.id);
    assert.equal(updated.service, row.service, row.id);
    assert.equal(updated.year, row.year, row.id);
    if (row.mode === "calculate") assert.equal(updated.mode, "calculate", "計算方法の後退 " + row.id);
    if (row.mode === "price") assert.ok(["calculate","price"].includes(updated.mode), row.id);
  }
  console.log(year, oldRows.length, "→", newRows.length, "removed 0, lost calculations 0");
}
