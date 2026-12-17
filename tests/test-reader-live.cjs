"use strict";
// Optional live dependency smoke test. Only synthetic input and the repository's demo are used.
// CDN requests are limited to the application's fixed PDF.js / OCR packages and language data.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless:true });
  try {
    const page = await browser.newPage();
    const failures = [];
    page.on("pageerror", err=>failures.push(err.message));
    page.on("requestfailed", request=>failures.push([request.url().split("?")[0].slice(0,100),request.failure()?.errorText]));
    await page.context().route("**/*", route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== "GET") return route.abort();
      if (url.origin === "http://localhost") {
        const local = path.resolve(root, url.pathname.slice(1) || "index.html");
        return local.startsWith(root+path.sep) ? route.fulfill({path:local}) : route.abort();
      }
      if (url.origin === "https://cdn.jsdelivr.net" && /^\/npm\/(?:pdfjs-dist|tesseract\.js(?:-core)?)@[\d.]+\//.test(url.pathname)) return route.continue();
      if (url.origin === "https://tessdata.projectnaptha.com" && /^\/4\.0\.0\/(jpn|eng)\.traineddata\.gz$/.test(url.pathname)) return route.continue();
      return route.abort();
    });
    await page.goto("http://localhost/");
    const demo = await page.evaluate(async () => {
      const data = await fetch("media/intro-assets/web-sekisan-demo.pdf").then(r=>r.blob());
      const result = await DocumentReader.read(new File([data],"demo.pdf",{type:"application/pdf"}));
      return result.pages.map(p=>[p.method,p.preview.lines.length]);
    });
    assert.ok(demo.length && demo[0][0] === "text" && demo[0][1]>0);
    console.log("PDF.js",demo);
    const ocr = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width=1150;canvas.height=330;
      const c=canvas.getContext("2d");
      c.fillStyle="#fff"; c.fillRect(0,0,canvas.width,canvas.height);
      c.font="52px Meiryo"; c.fillStyle="#111";
      c.fillText("横断測量      12.5 km",60,110);
      c.fillText("水準測量      20.0 km",60,210);
      const png=await new Promise(resolve=>canvas.toBlob(resolve));
      const result=await Promise.race([DocumentReader.read(new File([png],"sample.png",{type:"image/png"})),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error("OCR timed out")),60000))]);
      const page = result.pages[0];
      const clean = DocumentImportEngine.normalizeCharacters(page.text).replace(/\s/g,"");
      const cells = page.preview.lines.map(line=>line.text);
      const quantities = cells.map(text=>DocumentImportEngine.splitSurveyQuantityUnit(text,{unit:"km",standardQuantity:1}).quantityText).filter(Boolean);
      return {clean,cells,quantities};
    });
    console.log("OCR",ocr);
    assert.match(ocr.clean,/横断測量.*12\.5.*水準測量.*20\.0/);
    assert.deepEqual(ocr.quantities.map(Number),[12.5,20]);
    assert.deepEqual(failures,[]);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
