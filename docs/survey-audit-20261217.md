# 測量の積算検証　2026年12月17日

全国標準の令和6・7・8年度を対象とした。検証版は `national-reference.2`。各年度のファイルとSHA-256は[配信カタログ](../data/master-catalog.json)に記録した。

## 原表と照合した内容

| 対象 | 確認・修正した計算 | 国土交通省の根拠 |
| --- | --- | --- |
| 水準測量 | 1～4級の観測は道路上16組、3・4級のみ道路外7組を追加。空欄は選択不可。水準点設置には適用しない | [水準測量変化率 p.30](https://www.mlit.go.jp/common/001122923.pdf#page=30) |
| 路線測量 | 作業別の変化率、中心杭間隔、横断測量の幅16区分と測点間隔5区分を確認 | [路線測量変化率 pp.45–47](https://www.mlit.go.jp/common/001122923.pdf#page=45) |
| 河川測量 | 現地踏査は流心延長30km以内で10km分が上限。定期横断の平地は水面幅を除く2～800m。450m以上は450m分の歩掛で幅係数1.13。山地は直接水準100m、間接水準200mが上限。山地で水深1m以上は全幅から水面幅を控除 | [適用範囲と計算例 pp.48–66](https://www.mlit.go.jp/common/001122923.pdf#page=48)、[山地の幅の改定 p.1](https://www.mlit.go.jp/common/001387356.pdf#page=1) |
| 深浅測量・航空レーザ | 深浅はダム・貯水池と河川が400m、海岸が1,500mまで。航空レーザは計測面積100km²以上。時間・日・箇所数の明細でも面積で判定 | [深浅測量 pp.69–77](https://www.mlit.go.jp/common/001122923.pdf#page=69)、[航空レーザ pp.10–11](https://www.mlit.go.jp/tec/content/001589929.pdf#page=10) |
| 用地測量 | 現況実測平面図作成の縮尺1/1,000は−20%。用地実測図原図・用地平面図の−10%と区別。面積18項目はm²で保存し、10,000m²当たりで単価を確定 | [縮尺の変化率 pp.90–94](https://www.mlit.go.jp/common/001122923.pdf#page=90)、[公表単価表](https://www.cgr.mlit.go.jp/cgsekkei/jimusyo/765_hirokoku/gyoumu/R6/sekkeisyo/32_sekkeisyo.pdf) |
| 精度管理費 | 作業別の対象と係数を確認。直接人件費と機械経費の合計が対象。UAV写真点群は機械経費等の70%、地上レーザは75%を機械経費に使用。UAVレーザは作業計画と面積当たり8工程の人工を確認 | [精度管理費 pp.7–8](https://www.mlit.go.jp/tec/content/001867424.pdf#page=7)、[UAVレーザ p.13、機械経費等 p.18](https://www.mlit.go.jp/tec/content/001867427.pdf#page=13) |

## 金額の計算と検証

水準6項目、路線13項目、河川10項目、深浅7項目の延べ人工は、3年度とも[標準歩掛の表 pp.18–75](https://www.mlit.go.jp/common/001122923.pdf#page=18)とその後の[路線測量の改定 pp.3–6](https://www.mlit.go.jp/common/001387356.pdf#page=3)、[作業計画・現地踏査の改定 pp.3–5](https://www.mlit.go.jp/tec/content/001589929.pdf#page=3)の合計欄を比較し、各行で空欄を除いた人工の並びが一致した。

全国標準の通常の比例計算では、標準直接費と標準精度管理費を合算し、単位数量への換算と変化率の適用後に有効4桁で切り捨てる。採用単価に数量を掛け、円未満を切り捨てる。内訳に示す精度管理費は合計に含まれる。旅費と電子成果品作成費の基礎となる直接人件費も、補正した人件費単価を丸めてから数量を掛ける。[基準点測量の単価表 p.17](https://www.kkr.mlit.go.jp/n_info/sekkeishiyo/r7/kensetsu/c9us5e000000h2gg-att/a1773378788012.pdf#page=17)と[用地測量の公表単価表](https://www.cgr.mlit.go.jp/cgsekkei/jimusyo/765_hirokoku/gyoumu/R6/sekkeisyo/32_sekkeisyo.pdf)で丸め順を確認した。

- 令和6年度の公表設計書の第1～24号単価表を同年度マスターと照合し、採用単価・明細金額・直接人件費の3値が24行とも円単位で一致した。地域が混在する行は設計書の加重変化率を入力。第25～27号と契約総額は照合対象外。回帰試験には合成数量を使用した。
- [総則 p.2](https://www.mlit.go.jp/common/001082359.pdf#page=2)に従い、業務価格は原則1万円単位で諸経費から調整する。単価契約は対象外。少額で諸経費が端数に満たない場合は調整前の金額を表示し、要確認とする。
- [諸経費率 p.3、安全費・電子成果品作成費 p.9](https://www.mlit.go.jp/tec/content/001867424.pdf#page=3)を照合。諸経費の対象から成果検定費を除き、安全費の対象から安全費自体・往復経費・成果検定費・登記手数料を除く。電子成果品作成費は直接人件費と算出額の双方で千円未満を切り捨てる。
- [宿泊なしの旅費率](https://www.mlit.go.jp/tec/content/001465953.pdf#page=1)は0.56%で上限23万円。[宿泊ありの旅費率](https://www.mlit.go.jp/tec/content/001984385.pdf#page=1)は0.83%で上限31万3千円。宿泊費等と往復旅行時間の人件費は別途計上する。適用年度の支給規程と発注条件を確認する。

## 再現試験

`node tests/test-survey-all-conditions.js --source-pdfs` で[令和6年度 pp.3–7](https://www.mlit.go.jp/tec/content/001984389.pdf#page=3)、[令和7年度 pp.8–12](https://www.mlit.go.jp/tec/content/001984381.pdf#page=8)、[令和8年度 pp.14–18](https://www.mlit.go.jp/tec/content/001867427.pdf#page=14)の改正後の表と比較した。各年度108行の機械経費率・通信運搬費等率・材料費率の計972値が全て一致し、率が空欄の4行は各年度とも個別単価入力と確認した。再実行には `pdftotext` と `tmp/pdfs/mlit-all/` 配下の各原本が必要。原本は処理前に公式資料台帳のSHA-256と照合する。

`node tests/test-survey-all-conditions.js` で画面と同じ項目展開を行い、各項目の選択式補正と精度係数の全組合せ、数値の適用範囲・上限・未入力、金額の整合、旅費・安全費の組合せを検査した。令和8年度のみUAVレーザの集約行を8工程に展開する。

| 年度 | 検査項目 | 選択条件の組合せ | 範囲・未入力等の検査 |
| --- | ---: | ---: | ---: |
| 令和6年度 | 134 | 27,071 | 301 |
| 令和7年度 | 134 | 27,071 | 301 |
| 令和8年度 | 141 | 27,078 | 322 |

上記に加え、`tests` 内の `test-nationwide-standard.js`、`test-engine.js`、`test-work-item-expansions.js`、`test-role-prices.js`、`test-master-catalog.js`、`test-official-formula-examples.js`、`test-ui-static.js` をNode.jsで実行し、全て合格した。

## 照合上の制限

全組合せの試験は、収録済みの条件で係数と金額が成立するかを確認する。連続する全入力値、全歩掛の人工・率、個別契約の最終金額を原表と照合した範囲は上記に限られる。複数地域の加重率、河川の測点間隔・勾配・水深、適用範囲を超える作業は案件ごとの判断が必要。航空レーザの地図情報レベル500とUAVレーザの精度管理係数、運航費などの別途計上項目は自動推定しない。
