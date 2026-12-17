(function (root, factory) {
  const catalog = typeof module === "object" && module.exports ? require("./data/unit-catalog.js") : root.SekisanUnitCatalog;
  const api = factory(catalog);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.SekisanEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (unitCatalog) {
  "use strict";

  const number = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  // 乗除算でちょうど整数になる金額が浮動小数点誤差で1円欠けるのを防ぐ。
  function floorYen(value) {
    const amount = Math.max(0, number(value));
    const nearest = Math.round(amount);
    return Math.abs(nearest - amount) <= Math.max(1e-9, Number.EPSILON * amount * 2) ? nearest : Math.floor(amount);
  }

  function roundHalfUp(value, decimals = 0) {
    const factor = 10 ** decimals;
    return Math.floor(number(value) * factor + 0.5 + 1e-10) / factor;
  }

  function truncateSignificant(value, digits = 4) {
    const source = floorYen(value);
    if (!source) return 0;
    const magnitude = Math.floor(Math.log10(source));
    const place = 10 ** Math.max(0, magnitude - digits + 1);
    return Math.floor(source / place) * place;
  }

  const defaultIntegerUnits = unitCatalog?.integerUnits || new Set(["式", "点", "箇所", "回", "機関", "業務", "戸", "人", "測線", "断面", "本", "枚", "筆", "日", "橋", "基", "社", "件", "ケース", "施設", "トンネル"]);

  function quantityRule(item, master = {}) {
    const unit = unitCatalog?.normalize(item?.unit || "式", "式") || item?.unit || "式";
    const configured = master.quantityRules?.[unit] || {};
    const decimals = Number.isInteger(item?.quantityDecimals)
      ? item.quantityDecimals
      : Number.isInteger(configured.decimals)
      ? configured.decimals
      : defaultIntegerUnits.has(unit)
      ? 0
      : master.rounding?.correctedQuantityDecimals ?? 3;
    return {
      decimals: Math.max(0, Math.min(6, decimals)),
      step: number(configured.step, decimals === 0 ? 1 : 10 ** -decimals),
      min: Math.max(0, number(configured.min, 0)),
      integer: decimals === 0,
    };
  }

  function normalizeQuantity(value, item, master = {}) {
    if (!(number(value) > 0)) return 0;
    const rule = quantityRule(item, master);
    return roundHalfUp(Math.max(rule.min, number(value)), rule.decimals);
  }

  function overheadRate(base, rule) {
    const x = floorYen(base);
    if (x <= number(rule.lowerLimit)) return number(rule.lowerRate);
    if (x > number(rule.upperLimit)) return number(rule.upperRate);
    return roundHalfUp(number(rule.a) * x ** number(rule.b), number(rule.rateDecimals, 1));
  }

  function electronicDeliverableCost(directLabor, rule) {
    if (!rule) return 0;
    const inputUnit = number(rule.inputUnit, 1000);
    const outputUnit = number(rule.outputUnit, 1000);
    const laborInThousands = Math.floor(floorYen(directLabor) / inputUnit);
    if (laborInThousands <= 0) return 0;
    const thousands = Math.floor(number(rule.coefficient) * laborInThousands ** number(rule.exponent));
    const raw = thousands * outputUnit;
    return Math.min(number(rule.maximum), Math.max(number(rule.minimum), raw));
  }

  function travelCost(directLabor, mode, manualAmount, rule) {
    if (mode === "manual") return floorYen(manualAmount);
    const selected = rule?.[mode] || rule?.[rule?.defaultMode || "noLodging"];
    if (!selected) return floorYen(manualAmount);
    return Math.min(number(selected.maximum, Infinity), floorYen(floorYen(directLabor) * number(selected.rate)));
  }

  function roleCost(laborDays, roles) {
    return Object.entries(laborDays || {}).reduce((sum, [role, days]) => {
      return sum + number(days) * number(roles?.[role]?.price);
    }, 0);
  }

  // 点群の測定面積に掛ける式には定額分も含まれる。同じ測量・作業グループの
  // 工程間でのみ共用し、別工区の機械経費等が消えないようグループ名で区別する。
  function pointCloudKey(line) {
    const item = line.masterItem || line;
    return item.pointCloudBundle + "|" + String(line.pointCloudGroup ?? "").trim();
  }

  function pointCloudActive(line) {
    const item = line.masterItem || line;
    return item.pointCloudBundle && !line.inputPending && !line.unavailable
      && number(line.quantity) > 0 && number(line.quantity) <= item.applicability.maximum
      && roundHalfUp(1 + number(line.correctionRate), 2) > 0;
  }

  function pointCloudIssue(line, lines) {
    const item = line.masterItem || line;
    if (!item.pointCloudDetail || !pointCloudActive(line)) return "";
    const key = pointCloudKey(line);
    const group = lines.filter((row) => pointCloudActive(row) && pointCloudKey(row) === key);
    if (group.some((row) => !(row.masterItem || row).pointCloudDetail)) {
      return "同じ作業グループに作業一式があるため、個別工程は計上しません。一式を削除するか、別作業ならグループ名を変えてください。";
    }
    if (new Set(group.map((row) => (row.masterItem || row).code)).size !== group.length) {
      return "同じ作業グループで工程が重複しています。重複行を削除するか、別作業ならグループ名を変えてください。";
    }
    if (group.some((row) => number(row.quantity) !== number(line.quantity))) {
      return "同じ作業グループの測定面積が異なります。面積をそろえるか、別作業ならグループ名を変えてください。";
    }
    return "";
  }

  function calculateItem(line, master, options = {}, includeSharedExpense = true) {
    const item = line.masterItem || line;
    const quantity = line.inputPending ? 0 : normalizeQuantity(line.quantity, item, master);
    const standardQuantity = Math.max(1e-9, number(item.standardQuantity, 1));
    const correctionRate = number(line.correctionRate, 0);
    const ruleCorrectionRate = Object.values(line.correctionSelections || {}).reduce((sum, value) => sum + number(value), 0);
    const formula = item.conditionFormula;
    const conditionValue = line.conditionValue === undefined ? formula?.default : number(line.conditionValue);
    const appliedConditionValue = formula ? Math.min(conditionValue, formula.cap ?? Infinity) : undefined;
    const conditionFactor = formula
      ? roundHalfUp(number(formula.a) * appliedConditionValue + number(formula.b), master.rounding?.correctionDecimals ?? 2)
      : 1;
    const correctionFactor = roundHalfUp(conditionFactor + ruleCorrectionRate + correctionRate, master.rounding?.correctionDecimals ?? 2);
    const range = item.applicability;
    const outside = (value, limits) => (limits.minimum != null && value < limits.minimum)
      || (limits.maximum != null && value > limits.maximum);
    // 標準単価は明細の入力途中も表示する。未入力・適用範囲外を固定費や切片で計上しない。
    const excluded = quantity <= 0 || correctionFactor <= 0
      || (formula && (!(conditionValue > 0) || outside(conditionValue, formula)))
      || (range && range.unit === item.unit && outside(quantity, range))
      || (range?.unit === "km²" && item.unit !== "km²" && line.workArea !== undefined && outside(number(line.workArea), range));
    const appliedQuantity = excluded ? 0 : Math.min(quantity, item.quantityCap ?? Infinity);

    const standardLabor = floorYen(roleCost(item.laborDays, master.roles));
    const applyExpense = Boolean(item.expenseFormula && includeSharedExpense);
    const standardMachine = applyExpense
      ? floorYen((number(item.expenseFormula.a) * standardQuantity + number(item.expenseFormula.b)) * number(item.expenseFormula.unit, 1000))
      : floorYen(standardLabor * number(item.machineRate));
    const standardCommunication = floorYen(standardLabor * number(item.communicationRate));
    const standardMaterial = floorYen(standardLabor * number(item.materialRate));
    const standardDirect = standardLabor + standardMachine + standardCommunication + standardMaterial;
    const nonlinearPricing = Boolean(item.quantityFormula || item.expenseFormula || item.pricingMode === "manualUnitPrice");
    const nationalUnitTable = master.jurisdictionCode === "mlit" && !nonlinearPricing;
    // 用地測量の面積はm²で保存し、査定単価は原表どおり10,000m²当りで丸める。
    const priceQuantity = nationalUnitTable && item.unit === "m²" && standardQuantity === 10000 ? 10000 : 1;
    const priceScale = priceQuantity / standardQuantity;
    const priceCount = appliedQuantity / priceQuantity;
    const digits = master.rounding?.surveyUnitPriceSignificantDigits || 4;
    const adoptPrice = (value) => options.useFourSignificantDigits === false ? floorYen(value) : truncateSignificant(value, digits);
    const precisionRate = number(line.precisionRate ?? item.precisionRate);
    const precisionShare = number(item.expenseFormula?.precisionMachineShare, 1);
    const standardPrecision = item.precisionEligible
      ? floorYen((standardLabor + floorYen(standardMachine * precisionShare)) * precisionRate)
      : 0;

    let quantityFactor = appliedQuantity / standardQuantity;
    if (appliedQuantity > 0 && item.quantityFormula?.type === "linearPercent") {
      quantityFactor = roundHalfUp(
        (number(item.quantityFormula.a) * appliedQuantity + number(item.quantityFormula.b)) / 100,
        master.rounding?.correctionDecimals ?? 2
      );
    }
    // 電子成果品・旅費用の直接人件費も補正済み単価を採用してから数量を掛ける。
    const laborUnitPrice = nationalUnitTable ? adoptPrice(standardLabor * priceScale * correctionFactor) : null;
    let labor = nationalUnitTable
      ? floorYen(laborUnitPrice * priceCount)
      : floorYen(standardLabor * quantityFactor * correctionFactor);
    let machine = applyExpense && appliedQuantity > 0
      ? floorYen((number(item.expenseFormula.a) * appliedQuantity + number(item.expenseFormula.b)) * number(item.expenseFormula.unit, 1000))
      : floorYen(labor * number(item.machineRate));
    let communication = floorYen(labor * number(item.communicationRate));
    let material = floorYen(labor * number(item.materialRate));
    if (item.pricingMode === "manualUnitPrice") {
      labor = 0;
      machine = item.manualCostComponent === "machine" ? floorYen(number(line.manualUnitPrice) * appliedQuantity) : 0;
      communication = 0;
      material = 0;
    }
    const rawCalculatedDirect = labor + machine + communication + material;
    const rawUnitPrice = nonlinearPricing
      ? floorYen(rawCalculatedDirect / Math.max(appliedQuantity, 1e-9))
      : floorYen(standardDirect * priceScale * correctionFactor);
    const unitPrice = item.pricingMode === "manualUnitPrice"
      ? floorYen(line.manualUnitPrice)
      : adoptPrice(rawUnitPrice);

    const precisionLabor = item.precisionEligible ? labor : 0;
    const precisionMachine = item.precisionEligible ? floorYen(machine * precisionShare) : 0;
    const precision = nationalUnitTable
      ? floorYen(standardPrecision * quantityFactor * correctionFactor)
      : floorYen((precisionLabor + precisionMachine) * precisionRate);
    // 国交省の単価表は精度管理費を含む合計に変化率を掛けてから有効桁を処理する。
    // 精度管理費は内訳として取り出し、合計へ二重に加算しない。
    const rawTotalUnitPrice = nationalUnitTable ? floorYen((standardDirect + standardPrecision) * priceScale * correctionFactor) : null;
    const totalUnitPrice = nationalUnitTable ? adoptPrice(rawTotalUnitPrice) : null;
    const directWork = nationalUnitTable
      ? floorYen(totalUnitPrice * priceCount) - precision
      : item.pricingMode === "manualUnitPrice"
      ? rawCalculatedDirect
      : nonlinearPricing ? adoptPrice(rawCalculatedDirect) : floorYen(unitPrice * priceCount);
    const roundingAdjustment = directWork - rawCalculatedDirect;

    return {
      id: line.id,
      code: item.code,
      name: item.name,
      category: item.category,
      ...(item.pointCloudBundle ? {
        pointCloudGroup: String(line.pointCloudGroup ?? "").trim(),
        pointCloudDetail: Boolean(item.pointCloudDetail),
        sharedExpenseApplied: applyExpense && appliedQuantity > 0
      } : {}),
      standard: item.standard,
      standardQuantity,
      unit: item.unit || "式",
      quantity,
      appliedQuantity,
      correctionRate,
      ruleCorrectionRate,
      totalCorrectionRate: ruleCorrectionRate + correctionRate,
      conditionValue,
      appliedConditionValue,
      conditionFactor,
      correctionFactor,
      quantityFactor,
      manualUnitPrice: number(line.manualUnitPrice),
      standardLabor,
      standardMachine,
      standardCommunication,
      standardMaterial,
      standardDirect,
      standardPrecision,
      standardUnitPrice: truncateSignificant(standardDirect * priceScale, digits),
      priceQuantity,
      laborUnitPrice,
      rawTotalUnitPrice,
      totalUnitPrice,
      rawUnitPrice,
      unitPrice,
      labor,
      machine,
      communication,
      material,
      roundingAdjustment,
      precision,
      precisionLabor,
      precisionMachine,
      precisionRate,
      directWork,
      total: directWork + precision,
      source: item.source,
    };
  }

  function calculateSurveyLines(input, master, options) {
    const groups = new Map();
    const valid = input.filter((line) => !pointCloudIssue(line, input));
    for (const line of valid) {
      if (!(line.masterItem || line).pointCloudDetail || !pointCloudActive(line)) continue;
      const key = pointCloudKey(line);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(line);
    }
    // 原表で先の工程に機械経費等を集約。画面の並べ替えで金額が変わらない。
    const details = new Map();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const item = (row) => row.masterItem || row;
      group.sort((a, b) => item(a).code.localeCompare(item(b).code));
      group.forEach((line, i) => details.set(line, calculateItem(line, master, options, i === 0)));
      const rows = group.map((line) => details.get(line));
      const first = rows[0];
      if (!rows.every((row) => row.correctionFactor === first.correctionFactor && row.precisionRate === first.precisionRate)) continue;
      // 同一補正の工程は選択した人工を合算して一度だけ端数処理する。
      // 全工程を選んだときに従来の作業一式と一致し、単独の工程を削除しても再計算できる。
      const laborDays = {};
      for (const line of group) {
        for (const [role, days] of Object.entries(item(line).laborDays)) {
          laborDays[role] = (laborDays[role] || 0) + number(days);
        }
      }
      const merged = calculateItem({ ...group[0], masterItem: { ...item(group[0]), laborDays } }, master, options);
      const difference = (field) => merged[field] - rows.reduce((amount, row) => amount + row[field], 0);
      first.groupAdjustment = difference("total");
      first.groupPrecisionAdjustment = difference("precision");
      for (const field of ["labor", "precisionLabor", "precision", "roundingAdjustment", "directWork", "total"]) {
        first[field] += difference(field);
      }
    }
    return valid.map((line) => details.get(line) || calculateItem(line, master, options));
  }

  function calculateEstimate(estimate, master) {
    const options = estimate.options || {};
    const lines = calculateSurveyLines(estimate.lines || [], master, options);
    const sum = (field) => lines.reduce((total, line) => total + number(line[field]), 0);
    const directLabor = sum("labor");
    const machine = sum("machine");
    const communication = sum("communication");
    const material = sum("material");
    const roundingAdjustment = sum("roundingAdjustment");
    const directWork = sum("directWork");
    const precision = sum("precision");

    const travelMode = options.travelMode || master.travel?.defaultMode || "manual";
    const travel = travelCost(directLabor, travelMode, estimate.costs?.travel, master.travel);
    const lodging = travelMode === "lodging" ? floorYen(estimate.costs?.lodging) : 0;
    const registration = floorYen(estimate.costs?.registration);
    const roundtrip = floorYen(estimate.costs?.roundtrip);
    const baseCost = floorYen(estimate.costs?.baseCost);
    const other = floorYen(estimate.costs?.other);
    const inspection = floorYen(estimate.costs?.inspection);
    const electronic = options.useElectronicDeliverable
      ? electronicDeliverableCost(directLabor, master.electronicDeliverable)
      : 0;
    const safetyRate = number(options.safetyRate, 0);
    const safetyBase = directWork + precision + electronic + travel + lodging + baseCost + other;
    const safety = floorYen(safetyBase * safetyRate);

    const directMeasurement = directWork + precision + electronic + travel + lodging + roundtrip + baseCost + other + registration + inspection + safety;
    const overheadBase = Math.max(0, directMeasurement - inspection);
    const calculatedOverheadRate = overheadRate(overheadBase, master.overhead);
    const overheadBeforeAdjustment = floorYen(overheadBase * calculatedOverheadRate / 100);
    const workFeeBeforeAdjustment = directMeasurement + overheadBeforeAdjustment;
    const adjustmentUnit = options.adjustBusinessPrice === false ? 1 : Math.max(1, floorYen(master.rounding?.businessPriceUnit ?? 10000));
    const requestedAdjustment = workFeeBeforeAdjustment % adjustmentUnit;
    // 端数は諸経費からのみ差し引く。少額明細で諸経費が足りないときは調整前の額を保つ。
    const adjustmentSkipped = requestedAdjustment > overheadBeforeAdjustment;
    const adjustment = adjustmentSkipped ? 0 : requestedAdjustment;
    const overhead = overheadBeforeAdjustment - adjustment;
    const businessPrice = directMeasurement + overhead;
    const taxRate = number(options.taxRate, master.taxRate);
    const tax = floorYen(businessPrice * taxRate);
    const total = businessPrice + tax;

    return {
      lines,
      totals: {
        directLabor,
        machine,
        communication,
        material,
        roundingAdjustment,
        directWork,
        precision,
        electronic,
        travel,
        travelMode,
        lodging,
        registration,
        roundtrip,
        baseCost,
        other,
        inspection,
        safetyBase,
        safetyRate,
        safety,
        directMeasurement,
        overheadBase,
        overheadRate: calculatedOverheadRate,
        overheadBeforeAdjustment,
        adjustmentUnit,
        adjustmentSkipped,
        adjustment,
        overhead,
        businessPrice,
        taxRate,
        tax,
        total,
      },
    };
  }

  return {
    floorYen,
    roundHalfUp,
    truncateSignificant,
    quantityRule,
    normalizeQuantity,
    overheadRate,
    electronicDeliverableCost,
    travelCost,
    pointCloudIssue,
    calculateItem,
    calculateEstimate,
  };
});
