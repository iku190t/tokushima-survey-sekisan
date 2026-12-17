// 国交省 第2編・第2章第2節。規格と積算単位だけを収録し、市場の価格そのものは保存しない。
((root) => {
  "use strict";
  const base = "https://www.mlit.go.jp/common/001122924.pdf";
  const method = "https://www.mlit.go.jp/common/001331109.pdf";
  const test = "https://www.mlit.go.jp/tec/content/001984390.pdf";
  const rows = [];
  const selection = (id, label, choices) => ({
    type: "select-rate", id, label, required: true,
    options: choices.map(([value, label, rate]) => ({value, label, rate}))
  });
  function add(key, familyCode, label, unit, url, page, note, inputs = [], extra = []) {
    const rule = {
      id: "market-" + key, title: "市場単価の適用条件", inputs, method: "product",
      calculationNote: note,
      sources: [{label:"規格・適用範囲", url, pages:[page]}, ...extra]
    };
    for (const fiscalYear of [2024,2025,2026]) rows.push({
      id: "geologyGeneral-" + fiscalYear + "-market-" + key, fiscalYear, serviceType:"geologyGeneral", costSystem:"geology",
      label, familyCode, standardUnit:"1" + unit + "当り", quantitySpec:[{baseQuantity:1, unit, decimals:unit === "m" || unit === "t" ? 3 : 0}],
      roles:{}, source:{url, page, confidence:"high"}, indirectMarket:["2-4","2-5","2-6"].includes(familyCode), marketOnly:true, marketUnit:unit, marketRule:rule, verificationStatus:"verified"
    });
  }
  const soil = ["粘性土・シルト","砂・砂質土","礫混じり土砂","玉石混じり土砂","固結シルト・固結粘土"];
  const rock = ["軟岩","中硬岩","硬岩","極硬岩","破砕帯"];
  const boreDirection = selection("boringDirection","せん孔方向",[
    ["down","鉛直下方",0],["inclined","斜め下方",0.15],["horizontal","水平",0.20],["upward","斜め上方",0.40]
  ]);
  // 表2.1.1～2.1.4。岩盤φ86では軟岩・中硬岩のみ。深度は各地層の延長ではなく孔全体で判定。
  for (const isRock of [false,true]) {
    const depth = selection(isRock ? "rockBoreDepth" : "soilBoreDepth","孔全体のせん孔深度",[
      ["50","50m以下",0],["80","50m超～80m",0.10],
      ...(isRock ? [["120","80m超～120m",0.15],["over","120m超",0.25]] : [["100","80m超～100m",0.15]])
    ]);
    for (const diameter of isRock ? [66,76,86] : [66,86,116]) {
      const materials = isRock ? rock.slice(0, diameter === 86 ? 2 : 5) : soil;
      materials.forEach((material,index) => add(
        (isRock ? "rock" : "soil") + "-" + diameter + "-" + index, "2-1",
        (isRock ? "岩盤" : "土質") + "ボーリング φ" + diameter + "mm " + material, "m", base,3,
        (isRock ? "オールコア対象。" : "ノンコア・オールコア対象。100m超は別途積算。") +
        "地層ごとの延長と補正前の市場単価を入力します。孔全体の深度係数と方向係数を掛け合わせ、全延長に適用します。",
        [depth,boreDirection], [{label:"深度・方向の係数",url:base,pages:[4]}, {label:"設計価格の算出例",url:method,pages:[2]}]
      ));
    }
  }
  [
    ["thin","シンウォールサンプリング","固定ピストン式。軟弱な粘性土、N値0～4、孔径86mm以上。"],
    ["denison","デニソンサンプリング","ロータリー式二重管。硬質な粘性土、N値4超、孔径116mm以上。"],
    ["triple","トリプルサンプリング","ロータリー式三重管。砂質土、孔径116mm以上。"]
  ].forEach(([key,label,note]) => add(key,"2-2",label,"本",method,2,note));
  const field = (key,label,unit,note,inputs=[]) => add(key,"2-3",label,unit,test,1,note,inputs,
    inputs.length ? [{label:"現場透水試験の補正",url:base,pages:[9]}] : []);
  [...soil,"軟岩"].forEach((material,i) => field("spt-" + i,"標準貫入試験 " + material,"回","地層ごとに試験回数を入力します。"));
  ["普通載荷（2.5MN/m²以下）","中圧載荷（2.5～10MN/m²）","高圧載荷（10～20MN/m²）"].forEach((spec,i) =>
    field("loading-" + i,"孔内載荷試験 " + spec,"回","プレッシャーメータ試験・ボアホールジャッキ試験。地表から50m以内。"));
  const shallow = selection("casingDepth","試験深度",[
    ["10","10m以内",0],["20","10m超～20m",0.10],["30","20m超～30m",0.15],["40","30m超～40m",0.25],["50","40m超～50m",0.30]
  ]);
  const deep = selection("permeabilityDepth","試験深度",[["20","20m以内",0],["40","20m超～40m",0.15]]);
  [["オーガー法",10],["ケーシング法",50,shallow],["一重管式",20],["二重管式",40,deep],["揚水法",40,deep]].forEach(([spec,limit,depth],i) =>
    field("water-" + i,"現場透水試験 " + spec,"回","地表から" + limit + "m以内。資料整理と孔内洗浄を含みます。" +
      (depth ? "補正前の市場単価を入力してください。" : ""),depth ? [depth] : []));
  field("sws","スクリューウエイト貫入試験（旧スウェーデン式サウンディング試験）","m","地表から10m以内、N値4以内。");
  for(const spec of [20,100]) field("cone-" + spec,"機械式コーン貫入試験 " + spec + "kN","m","オランダ式二重管コーン。地表から30m以内。");
  for(const [i,spec] of ["単管式","二重管式"].entries()) field("portable-" + i,"ポータブルコーン貫入試験 " + spec,"m","地表から5m以内。");
  // 第2編 2-4〜2-6の費用は間接調査費。安全費率を掛ける直接調査費に含めない。
  const transport = "https://www.mlit.go.jp/tec/content/001476736.pdf";
  const distance = "https://www.mlit.go.jp/tec/content/001589930.pdf";
  const rail = [50,100,200,300,500,1000];
  function steps(key, name, limits, unit, page, note) {
    limits.forEach((limit,index)=>{
      const range = (index ? limits[index-1]+"m超～" : "") + limit + "m以下";
      add(key + "-" + limit,"2-4",name+" "+range,unit,page===2 ? transport : distance,page,note,[],
        [{label:"距離の換算と間接調査費", url:distance, pages:[3]}]);
    });
  }
  steps("carry","人肩運搬",[50,100],"t",2,"運搬距離に標高差（1m単位）の5倍を加えた距離で規格を選び、総重量を入力します。");
  steps("crawler","特装車運搬（クローラ）",[100,300,500,1000],"t",2,"運搬距離に標高差（1m単位）の3倍を加えた距離で規格を選び、総重量を入力します。");
  steps("rail","モノレール運搬",rail,"t",2,"総運搬距離で規格を選び、総重量を入力します。架設・撤去、機械器具損料は別に計上します。");
  steps("rail-install","モノレール架設・撤去",rail,"箇所",3,"総設置距離で規格を選び、箇所数を入力します。運搬と損料は別に計上します。");
  steps("rail-hire","モノレール機械器具損料",rail,"日",3,"総設置距離で規格を選び、特別調査による日額と架設・調査・撤去を含む供用日数を入力します。休暇など撤去不能期間も考慮してください。");
  const platformDepth = selection("platformDepth","ボーリング深度",[
    ["50","50m以下",0],["80","50m超～80m",0.05],["120","80m超～120m",0.10],["over","120m超",0.20]
  ]);
  ["平坦地足場 高さ0.3m以下","平坦地足場 高さ0.3m超","湿地足場","傾斜地足場 15°以上30°未満","傾斜地足場 30°以上45°未満",
    "傾斜地足場 45°以上60°以下","水上足場 水深1m以下","水上足場 水深1m超～3m以下","水上足場 水深3m超～5m以下"].forEach((name,i)=>
    add("platform-" + i,"2-5",name,"箇所",transport,5,"補正前の市場単価を入力します。水深5mを超える水上足場は別途計上してください。",
      [platformDepth],[{label:"深度による補正",url:base,pages:[15]}]));
  [
    ["setup","準備及び跡片付け","業務","機材の準備・保管、地点の整地、許可・申請、位置出しを含みます。"],
    ["clear","搬入路伐採等 幅3m以下","m","積算数量には道路延長に標高差（1m単位）の6倍を加えた換算距離を入力します。"],
    ["enclosure","環境保全（仮囲い）","箇所","交通誘導員の費用を含みません。安全費との二重計上に注意してください。"],
    ["close","調査孔閉塞","箇所","閉塞の必要な箇所数を入力します。"],
    ["pump","給水費（ポンプ運転）","箇所","水源まで20～150mが対象。20m未満はせん孔に含み、150m超や給水運搬は別途計上します。"]
  ].forEach(([key,name,unit,note])=> add(key,"2-6",name,unit,base,17,note,[],[{label:"適用範囲",url:method,pages:[5]}]));
  if (typeof module !== "undefined" && module.exports) module.exports = rows;
  else root.CONSULTING_RULE_PACK.rules.push(...rows);
})(globalThis);
