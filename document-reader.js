(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DocumentReader = api;
})(typeof self !== "undefined" ? self : this, function (root) {
  "use strict";

  const PDF_MODULE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
  const PDF_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
  const TESSERACT_SCRIPT = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
  const TESSERACT_WORKER = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js";
  const TESSERACT_CORE = "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1";
  const TESSERACT_LANG = "https://tessdata.projectnaptha.com/4.0.0";
  const MAX_FILE_BYTES = 30 * 1024 * 1024;
  const MAX_PAGES = 60;

  function report(callback, message, progress = null) {
    if (typeof callback === "function") callback({ message, progress });
  }

  function textItemRows(items) {
    const rows = [];
    (items || []).forEach((item) => {
      const text = String(item.str || "").trim();
      if (!text) return;
      const x = Number(item.transform?.[4]) || 0;
      const y = Number(item.transform?.[5]) || 0;
      let row = rows.find((entry) => Math.abs(entry.y - y) <= 2.5);
      if (!row) { row = { y, cells: [] }; rows.push(row); }
      row.cells.push({ x, y, text, width: Math.max(0, Number(item.width) || 0), height: Math.max(0, Number(item.height) || 0) });
    });
    return rows.sort((a, b) => b.y - a.y).map((row) => ({ ...row, cells: row.cells.sort((a, b) => a.x - b.x) }));
  }

  function textItemsToLines(items) {
    return textItemRows(items)
      .map((row) => segmentPdfRow(row).map((cell) => cell.text).join(" ").replace(/\s+/g, " ").trim())
      .filter(Boolean).join("\n");
  }

  function normalizedBox(left, top, width, height, pageWidth, pageHeight) {
    const safeWidth = Math.max(1, Number(pageWidth) || 1);
    const safeHeight = Math.max(1, Number(pageHeight) || 1);
    return {
      left: Math.max(0, Math.min(1, left / safeWidth)),
      top: Math.max(0, Math.min(1, top / safeHeight)),
      width: Math.max(0.004, Math.min(1, width / safeWidth)),
      height: Math.max(0.008, Math.min(1, height / safeHeight))
    };
  }

  function joinSegmentText(previous, next, gap) {
    const left = String(previous || "");
    const right = String(next || "");
    const needsSpace = gap > 1 && /[A-Za-z0-9）)]$/.test(left) && /^[A-Za-z0-9（(]/.test(right);
    return `${left}${needsSpace ? " " : ""}${right}`;
  }

  function segmentPdfRow(row) {
    const groups = [];
    (row.cells || []).forEach((cell) => {
      const estimatedWidth = Math.max(cell.width, cell.height * Math.max(1, Array.from(cell.text).length) * 0.48);
      const right = cell.x + estimatedWidth;
      const previous = groups[groups.length - 1];
      if (!previous) {
        groups.push({ text: cell.text, cells: [cell], right, height: cell.height });
        return;
      }
      const gap = cell.x - previous.right;
      const mergeGap = Math.max(6, Math.min(24, Math.max(previous.height, cell.height) * 1.6));
      if (gap > mergeGap) groups.push({ text: cell.text, cells: [cell], right, height: cell.height });
      else {
        previous.text = joinSegmentText(previous.text, cell.text, gap);
        previous.cells.push(cell);
        previous.right = Math.max(previous.right, right);
        previous.height = Math.max(previous.height, cell.height);
      }
    });
    return groups;
  }

  function textItemsToLayout(items, viewport) {
    if (!viewport || typeof viewport.convertToViewportPoint !== "function") return [];
    const parts = [];
    textItemRows(items).forEach((row, rowIndex) => {
      const groups = segmentPdfRow(row);
      const contextText = groups.map((group) => group.text).join(" ").replace(/\s+/g, " ").trim();
      groups.forEach((group, segmentIndex) => {
        const boxes = group.cells.map((cell) => {
          const point = viewport.convertToViewportPoint(cell.x, cell.y);
          const height = Math.max(8, cell.height * (Number(viewport.scale) || 1));
          const width = Math.max(height * Math.max(1, Array.from(cell.text).length) * 0.45, cell.width * (Number(viewport.scale) || 1));
          return { left: point[0], top: point[1] - height, right: point[0] + width, bottom: point[1] + Math.max(2, height * 0.18) };
        });
        const left = Math.min(...boxes.map((box) => box.left));
        const top = Math.min(...boxes.map((box) => box.top));
        const right = Math.max(...boxes.map((box) => box.right));
        const bottom = Math.max(...boxes.map((box) => box.bottom));
        parts.push({ text: group.text.trim(), contextText, rowIndex, segmentIndex, segmentCount: groups.length, ...normalizedBox(left - 3, top - 2, right - left + 6, bottom - top + 4, viewport.width, viewport.height) });
      });
    });
    return parts.filter((part) => part.text);
  }

  function ocrLinesToLayout(data, width, height) {
    const lines = [];
    let nextRow = 0;
    (data?.blocks || []).forEach((block) => {
      (block.paragraphs || []).forEach((paragraph) => {
        (paragraph.lines || []).forEach((line) => {
          let contextText = String(line.text || "").replace(/\s+/g, " ").trim();
          const words = (line.words || []).filter((word) => {
            const box = word.bbox || {};
            return String(word.text || "").trim() && Number.isFinite(box.x0) && Number.isFinite(box.y0) && Number.isFinite(box.x1) && Number.isFinite(box.y1);
          }).sort((a, b) => a.bbox.x0 - b.bbox.x0);
          const groups = [];
          words.forEach((word) => {
            const box = word.bbox;
            const previous = groups[groups.length - 1];
            const gap = previous ? box.x0 - previous.x1 : 0;
            const mergeGap = Math.max(6, Math.min(24, (box.y1 - box.y0) * 0.7));
            if (!previous || gap > mergeGap) groups.push({ text: String(word.text).trim(), x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 });
            else {
              previous.text = joinSegmentText(previous.text, String(word.text).trim(), gap);
              previous.x1 = Math.max(previous.x1, box.x1);
              previous.y0 = Math.min(previous.y0, box.y0);
              previous.y1 = Math.max(previous.y1, box.y1);
            }
          });
          if (!groups.length) {
            const box = line.bbox || {};
            if (!contextText || !Number.isFinite(box.x0) || !Number.isFinite(box.y0) || !Number.isFinite(box.x1) || !Number.isFinite(box.y1)) return;
            groups.push({ text: contextText, x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 });
          }
          if (!contextText) contextText = groups.map((group) => group.text).join(" ");
          const rowIndex = nextRow++;
          groups.forEach((group, segmentIndex) => {
            lines.push({ text: group.text, contextText, rowIndex, segmentIndex, segmentCount: groups.length, ...normalizedBox(group.x0 - 3, group.y0 - 2, group.x1 - group.x0 + 6, group.y1 - group.y0 + 4, width, height) });
          });
        });
      });
    });
    return lines;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-document-reader="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === "true") resolve();
        else {
          existing.addEventListener("load", resolve, { once: true });
          existing.addEventListener("error", () => reject(new Error("OCRプログラムを取得できませんでした。")), { once: true });
        }
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.documentReader = src;
      script.addEventListener("load", () => { script.dataset.loaded = "true"; resolve(); }, { once: true });
      script.addEventListener("error", () => {
        script.remove();
        reject(new Error("OCRプログラムを取得できませんでした。ネット接続を確認して、もう一度ファイルを読み込んでください。"));
      }, { once: true });
      document.head.appendChild(script);
    });
  }

  async function createOcrWorker(onStatus) {
    if (!root.Tesseract) await loadScript(TESSERACT_SCRIPT);
    report(onStatus, "日本語OCRを準備しています…", 0);
    return root.Tesseract.createWorker(["eng", "jpn"], 1, {
      workerPath: TESSERACT_WORKER,
      corePath: TESSERACT_CORE,
      langPath: TESSERACT_LANG,
      logger: (message) => {
        if (message?.status === "recognizing text") report(onStatus, "OCRで文字を読み取っています…", Number(message.progress) || 0);
      }
    });
  }

  async function renderPage(page) {
    const original = page.getViewport({ scale: 1 });
    const maxDimension = 2600;
    const scale = Math.min(2.2, maxDimension / Math.max(original.width, original.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    return { canvas, viewport };
  }

  function assertFile(file) {
    if (!file) throw new Error("ファイルが選択されていません。");
    if (file.size > MAX_FILE_BYTES) throw new Error("30MBを超える資料は読み込めません。分割して取り込んでください。");
    const type = String(file.type || "").toLowerCase();
    const extension = String(file.name || "").toLowerCase().split(".").pop();
    if (type && type !== "application/octet-stream"
      ? !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(type)
      : !["pdf", "png", "jpg", "jpeg", "webp"].includes(extension)) {
      throw new Error("PDF、PNG、JPEG、WebPのいずれかを選択してください。");
    }
  }

  async function recognizeCanvas(worker, canvas) {
    // OCR and the overlay must use the same image orientation and coordinates.
    const { data } = await worker.recognize(canvas, { rotateAuto: false }, { blocks: true, text: true });
    const lines = ocrLinesToLayout(data, canvas.width, canvas.height);
    const text = lines.filter((line) => line.segmentIndex === 0).map((line) => line.contextText).join("\n")
      || String(data?.text || "").trim();
    return { lines, text };
  }

  async function hasScannedContent(page, pdfjs, text) {
    // A printed page number or stamp can be the only selectable text on a scan.
    // Keep short native pages intact when there is no image to recognize.
    if (text.replace(/\s+/g, "").length >= 20) return false;
    const ops = pdfjs.OPS;
    const images = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageXObjectRepeat].filter(Number.isInteger));
    const list = await page.getOperatorList();
    return list.fnArray.some((op) => images.has(op));
  }

  async function readPdf(file, onStatus) {
    report(onStatus, "PDFの文字情報を確認しています…", 0);
    let pdfjs;
    try { pdfjs = await import(PDF_MODULE); }
    catch (_) { throw new Error("PDF解析プログラムを取得できませんでした。ネット接続を確認して、もう一度ファイルを読み込んでください。"); }
    pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    const data = new Uint8Array(await file.arrayBuffer());
    const documentTask = pdfjs.getDocument({
      data,
      isEvalSupported: false,
      cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/"
    });
    const pages = [];
    let ocrWorker = null;
    try {
      const pdf = await documentTask.promise;
      if (pdf.numPages > MAX_PAGES) throw new Error(`全${pdf.numPages}ページです。安全のため1回60ページ以下に分割してください。`);
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        report(onStatus, `PDF ${pageNumber}/${pdf.numPages}ページを解析しています…`, (pageNumber - 1) / pdf.numPages);
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent({ includeMarkedContent: false });
        let text = textItemsToLines(content.items);
        let method = "text";
        const rendered = await renderPage(page);
        let previewLines = textItemsToLayout(content.items, rendered.viewport);
        let ocrWarning = "";
        const needsOcr = !text || !previewLines.length;
        if (needsOcr || await hasScannedContent(page, pdfjs, text)) {
          try {
            if (!ocrWorker) ocrWorker = await createOcrWorker(onStatus);
            const result = await recognizeCanvas(ocrWorker, rendered.canvas);
            if (needsOcr || (result.lines.length && result.text.replace(/\s/g, "").length > text.replace(/\s/g, "").length)) {
              text = result.text;
              method = "ocr";
              previewLines = result.lines;
            }
          } catch (error) {
            if (needsOcr) throw error;
            ocrWarning = "画像部分のOCRに失敗したため、文字データのみ選択できます。";
          }
        }
        const preview = {
          width: rendered.canvas.width,
          height: rendered.canvas.height,
          imageDataUrl: rendered.canvas.toDataURL("image/jpeg", 0.88),
          lines: previewLines
        };
        pages.push({ pageNumber, text, method, preview, ocrWarning });
        rendered.canvas.width = 1;
        rendered.canvas.height = 1;
        page.cleanup();
      }
    } finally {
      try { if (ocrWorker) await ocrWorker.terminate(); }
      finally { await documentTask.destroy(); }
    }
    return pages;
  }

  async function readImage(file, onStatus) {
    const image = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    let worker;
    try {
      const scale = Math.min(1, 3000 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      worker = await createOcrWorker(onStatus);
      report(onStatus, "写真をOCRで解析しています…", 0.05);
      const { text, lines } = await recognizeCanvas(worker, canvas);
      const preview = { width: canvas.width, height: canvas.height, imageDataUrl: canvas.toDataURL("image/jpeg", 0.88), lines };
      return [{ pageNumber: 1, text, method: "ocr", preview }];
    } finally {
      image.close();
      canvas.width = canvas.height = 1;
      if (worker) await worker.terminate();
    }
  }

  async function read(file, onStatus) {
    assertFile(file);
    const isPdf = String(file.type || "").toLowerCase().includes("pdf") || String(file.name || "").toLowerCase().endsWith(".pdf");
    const pages = isPdf ? await readPdf(file, onStatus) : await readImage(file, onStatus);
    report(onStatus, "資料の読取りが完了しました。抽出候補を確認してください。", 1);
    return { fileName: file.name, fileSize: file.size, pages };
  }

  return { read, textItemsToLines, textItemsToLayout, ocrLinesToLayout, constants: { MAX_FILE_BYTES, MAX_PAGES } };
});
