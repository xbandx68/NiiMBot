import {
  Utils,
  RequestCommandId,
  ResponseCommandId,
  NiimbotBluetoothClient,
  ImageEncoder,
  NiimbotSerialClient,
} from "@mmote/niimbluelib";

let client = null;

const LABEL_TYPE_NAMES = {
  0: "Invalid",
  1: "WithGaps",
  2: "Black",
  3: "Continuous",
  4: "Perforated",
  5: "Transparent",
  6: "PvcTag",
  10: "BlackMarkGap",
  11: "HeatShrinkTube",
};

const bleConnectButton = document.querySelector("button.connect.ble");
const serialConnectButton = document.querySelector("button.connect.serial");
const disconnectButton = document.querySelector("button.disconnect");
const printButton = document.querySelector("button.print");
const logPane = document.querySelector(".logger");
const canvas = document.querySelector("canvas");
const labelInfoPane = document.querySelector(".label-info");
const labelTextInput = document.querySelector("#labelText");
const labelWidthInput = document.querySelector("#labelWidth");
const labelHeightInput = document.querySelector("#labelHeight");
const applySizeButton = document.querySelector("button.apply-size");
const presetFormatSelect = document.querySelector("#presetFormat");
const applyPresetButton = document.querySelector("button.apply-preset");
const presetTableBody = document.querySelector("#presetTableBody");
const marginLeftInput = document.querySelector("#marginLeft");
const marginRightInput = document.querySelector("#marginRight");
const marginTopInput = document.querySelector("#marginTop");
const marginBottomInput = document.querySelector("#marginBottom");
const applyMarginsButton = document.querySelector("button.apply-margins");
const svgFileInput = document.querySelector("#svgFile");
const clearSvgButton = document.querySelector("button.clear-svg");

let loadedSvgImage = null;
let loadedSvgSize = null;

const parseSvgLength = (value) => {
  if (!value) return null;
  const n = Number.parseFloat(String(value).trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};

const getSvgDimensions = (svgElement) => {
  if (!svgElement) return null;

  let width = parseSvgLength(svgElement.getAttribute("width"));
  let height = parseSvgLength(svgElement.getAttribute("height"));

  if ((!width || !height) && svgElement.hasAttribute("viewBox")) {
    const viewBox = svgElement
      .getAttribute("viewBox")
      ?.trim()
      .split(/\s+|,/)
      .map((n) => Number(n));

    if (viewBox?.length === 4) {
      const vbWidth = viewBox[2];
      const vbHeight = viewBox[3];
      if (!width && Number.isFinite(vbWidth) && vbWidth > 0) width = vbWidth;
      if (!height && Number.isFinite(vbHeight) && vbHeight > 0) height = vbHeight;
    }
  }

  return {
    width: width || canvas.width,
    height: height || canvas.height,
  };
};

const LABEL_PADDING = {
  top: 8,
  right: 8,
  bottom: 8,
  left: 8,
};

const FONT_FAMILY = "Arial";
const FONT_WEIGHT = "bold";
const MAX_FONT_SIZE = 24;
const MIN_FONT_SIZE = 10;
const LINE_HEIGHT_FACTOR = 1.2;
const FALLBACK_LABEL_WIDTH = 384;
const FALLBACK_LABEL_HEIGHT = 96;
const FALLBACK_DPI = 203;

const COMMON_MM_FORMATS = [
  { label: "30×20 mm", widthMm: 30, heightMm: 20 },
  { label: "40×30 mm", widthMm: 40, heightMm: 30 },
  { label: "50×30 mm", widthMm: 50, heightMm: 30 },
  { label: "60×40 mm", widthMm: 60, heightMm: 40 },
  { label: "70×50 mm", widthMm: 70, heightMm: 50 },
];

const getCurrentMargins = () => ({
  left: Math.max(0, Number(marginLeftInput?.value || LABEL_PADDING.left) || 0),
  right: Math.max(0, Number(marginRightInput?.value || LABEL_PADDING.right) || 0),
  top: Math.max(0, Number(marginTopInput?.value || LABEL_PADDING.top) || 0),
  bottom: Math.max(0, Number(marginBottomInput?.value || LABEL_PADDING.bottom) || 0),
});

const setDetectedLabelInfo = (text) => {
  if (labelInfoPane) {
    labelInfoPane.textContent = `Etichetta rilevata: ${text}`;
  }
};

const updateCanvasSize = (width, height) => {
  const safeWidth = Math.max(96, Math.min(1200, Math.floor(width || FALLBACK_LABEL_WIDTH)));
  const safeHeight = Math.max(32, Math.min(1200, Math.floor(height || FALLBACK_LABEL_HEIGHT)));

  canvas.width = safeWidth;
  canvas.height = safeHeight;

  if (labelWidthInput) labelWidthInput.value = String(safeWidth);
  if (labelHeightInput) labelHeightInput.value = String(safeHeight);
};

const applyDetectedCanvasSizeFromModel = () => {
  const meta = client?.getModelMetadata?.();
  const detectedWidth = meta?.printheadPixels ?? FALLBACK_LABEL_WIDTH;

  let desiredHeight = Number(labelHeightInput?.value || FALLBACK_LABEL_HEIGHT);
  if (!Number.isFinite(desiredHeight) || desiredHeight <= 0) {
    desiredHeight = FALLBACK_LABEL_HEIGHT;
  }

  updateCanvasSize(detectedWidth, desiredHeight);
  repaint();

  if (meta?.model) {
    logger(`Dimensione canvas impostata da modello ${meta.model}: ${detectedWidth}x${canvas.height}px`);
  } else {
    logger(`Dimensione canvas fallback: ${detectedWidth}x${canvas.height}px`);
  }

  renderPresetTable();
};

const getActiveDpi = () => client?.getModelMetadata?.()?.dpi ?? FALLBACK_DPI;

const mmToPx = (mm, dpi) => Math.max(1, Math.round((mm / 25.4) * dpi));

const renderPresetTable = () => {
  const dpi = getActiveDpi();

  if (presetFormatSelect) {
    presetFormatSelect.innerHTML = "";

    for (const format of COMMON_MM_FORMATS) {
      const widthPx = mmToPx(format.widthMm, dpi);
      const heightPx = mmToPx(format.heightMm, dpi);

      const option = document.createElement("option");
      option.value = `${format.widthMm}x${format.heightMm}`;
      option.textContent = `${format.label} (${widthPx}×${heightPx}px)`;
      presetFormatSelect.appendChild(option);
    }
  }

  if (!presetTableBody) return;
  presetTableBody.innerHTML = "";

  for (const format of COMMON_MM_FORMATS) {
    const widthPx = mmToPx(format.widthMm, dpi);
    const heightPx = mmToPx(format.heightMm, dpi);

    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${format.label}</td><td>${widthPx}×${heightPx} @ ${dpi}dpi</td>`;
    presetTableBody.appendChild(tr);
  }
};

const breakLongWord = (ctx, word, maxWidth) => {
  const chunks = [];
  let current = "";

  for (const char of word) {
    const candidate = current + char;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      chunks.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
};

const wrapText = (ctx, text, maxWidth) => {
  const normalized = (text ?? "").replace(/\r\n/g, "\n");
  const paragraphs = normalized.split("\n");
  const wrappedLines = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);

    if (words.length === 0) {
      wrappedLines.push("");
      continue;
    }

    let currentLine = "";

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;

      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        wrappedLines.push(currentLine);
        currentLine = "";
      }

      if (ctx.measureText(word).width <= maxWidth) {
        currentLine = word;
      } else {
        const chunks = breakLongWord(ctx, word, maxWidth);
        if (chunks.length > 1) {
          wrappedLines.push(...chunks.slice(0, -1));
        }
        currentLine = chunks[chunks.length - 1] ?? "";
      }
    }

    if (currentLine) {
      wrappedLines.push(currentLine);
    }
  }

  return wrappedLines.length ? wrappedLines : [""];
};

/** Draw canvas test content */
const repaint = () => {
  const ctx = canvas.getContext("2d");
  const text = labelTextInput?.value ?? "";
  const margins = getCurrentMargins();
  const contentWidth = Math.max(1, canvas.width - margins.left - margins.right);
  const contentHeight = Math.max(1, canvas.height - margins.top - margins.bottom);

  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // bordo etichetta
  ctx.strokeStyle = "black";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);

  // area stampabile interna ai margini
  ctx.strokeStyle = "#999";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 2]);
  ctx.strokeRect(margins.left + 0.5, margins.top + 0.5, contentWidth - 1, contentHeight - 1);
  ctx.setLineDash([]);

  if (loadedSvgImage) {
    const sourceWidth = loadedSvgSize?.width || loadedSvgImage.naturalWidth || loadedSvgImage.width || contentWidth;
    const sourceHeight = loadedSvgSize?.height || loadedSvgImage.naturalHeight || loadedSvgImage.height || contentHeight;
    const scale = Math.min(contentWidth / sourceWidth, contentHeight / sourceHeight);
    const drawWidth = Math.max(1, Math.round(sourceWidth * scale));
    const drawHeight = Math.max(1, Math.round(sourceHeight * scale));
    const x = margins.left + Math.floor((contentWidth - drawWidth) / 2);
    const y = margins.top + Math.floor((contentHeight - drawHeight) / 2);
    ctx.drawImage(loadedSvgImage, x, y, drawWidth, drawHeight);
  }

  // testo multilinea allineato a sinistra + word-wrap + auto-ridimensionamento
  let bestFontSize = MIN_FONT_SIZE;
  let wrappedLines = [""];

  for (let fontSize = MAX_FONT_SIZE; fontSize >= MIN_FONT_SIZE; fontSize--) {
    ctx.font = `${FONT_WEIGHT} ${fontSize}px ${FONT_FAMILY}`;
    const candidateLines = wrapText(ctx, text, contentWidth);
    const lineHeight = Math.ceil(fontSize * LINE_HEIGHT_FACTOR);
    const totalHeight = candidateLines.length * lineHeight;

    if (totalHeight <= contentHeight || fontSize === MIN_FONT_SIZE) {
      bestFontSize = fontSize;
      wrappedLines = candidateLines;
      break;
    }
  }

  ctx.fillStyle = "black";
  ctx.font = `${FONT_WEIGHT} ${bestFontSize}px ${FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  const lineHeight = Math.ceil(bestFontSize * LINE_HEIGHT_FACTOR);
  wrappedLines.forEach((line, index) => {
    const y = margins.top + index * lineHeight;
    if (y + lineHeight <= canvas.height - margins.bottom + 1) {
      ctx.fillText(line, margins.left, y);
    }
  });
};

if (labelTextInput) {
  labelTextInput.addEventListener("input", () => {
    repaint();
  });
}

if (applySizeButton) {
  applySizeButton.addEventListener("click", () => {
    const width = Number(labelWidthInput?.value || FALLBACK_LABEL_WIDTH);
    const height = Number(labelHeightInput?.value || FALLBACK_LABEL_HEIGHT);
    updateCanvasSize(width, height);
    repaint();
    renderPresetTable();
    logger(`Dimensione canvas manuale: ${canvas.width}x${canvas.height}px`);
  });
}

if (applyPresetButton) {
  applyPresetButton.addEventListener("click", () => {
    const selected = presetFormatSelect?.value;
    const dpi = getActiveDpi();

    if (!selected) {
      return;
    }

    const [wMm, hMm] = selected.split("x").map((n) => Number(n));
    if (!Number.isFinite(wMm) || !Number.isFinite(hMm)) {
      return;
    }

    const widthPx = mmToPx(wMm, dpi);
    const heightPx = mmToPx(hMm, dpi);

    updateCanvasSize(widthPx, heightPx);
    repaint();
    renderPresetTable();
    logger(`Preset applicato ${wMm}x${hMm}mm -> ${widthPx}x${heightPx}px @ ${dpi}dpi`);
  });
}

if (svgFileInput) {
  svgFileInput.addEventListener("change", async (event) => {
    const file = event.target?.files?.[0];
    if (!file) return;

    try {
      const svgText = await file.text();
      const parser = new DOMParser();
      const svgDoc = parser.parseFromString(svgText, "image/svg+xml");
      const svgElement = svgDoc.documentElement;

      if (!svgElement || svgElement.nodeName.toLowerCase() !== "svg") {
        throw new Error("Il file selezionato non è un SVG valido");
      }

      const svgDims = getSvgDimensions(svgElement);
      loadedSvgSize = svgDims;

      if (!svgElement.getAttribute("width")) {
        svgElement.setAttribute("width", String(svgDims.width));
      }
      if (!svgElement.getAttribute("height")) {
        svgElement.setAttribute("height", String(svgDims.height));
      }

      const serialized = new XMLSerializer().serializeToString(svgElement);
      const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);

      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = () => {
          URL.revokeObjectURL(blobUrl);
          resolve();
        };
        img.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          reject(new Error("File SVG non valido o non supportato"));
        };
        img.src = blobUrl;
      });

      loadedSvgImage = img;
      repaint();
      logger(`SVG caricato: ${file.name} (${svgDims.width}x${svgDims.height})`);
    } catch (e) {
      loadedSvgImage = null;
      loadedSvgSize = null;
      alert(e);
    }
  });
}

if (clearSvgButton) {
  clearSvgButton.addEventListener("click", () => {
    loadedSvgImage = null;
    loadedSvgSize = null;
    if (svgFileInput) {
      svgFileInput.value = "";
    }
    repaint();
    logger("Rendering SVG disattivato: ripristinato il testo");
  });
}

if (applyMarginsButton) {
  applyMarginsButton.addEventListener("click", () => {
    repaint();
    renderPresetTable();
    const m = getCurrentMargins();
    logger(`Margini applicati L:${m.left}px R:${m.right}px T:${m.top}px B:${m.bottom}px`);
  });
}

/** Add text to log pane */
const logger = (text) => {
  console.log(text);
  logPane.innerText += text + "\n";
  logPane.scrollTop = logPane.scrollHeight;
};


/** Instantiate client */
const newClient = (transport) => {
  if (client) {
    client.disconnect();
  }

  if (transport === "ble") {
    client = new NiimbotBluetoothClient();
  } else if (transport === "serial") {
    client = new NiimbotSerialClient();
  }

  client.on("packetsent", (e) => {
    logger(`>> ${Utils.bufToHex(e.packet.toBytes())} (${RequestCommandId[e.packet.command]})`);
  });

  client.on("packetreceived", (e) => {
    logger(`<< ${Utils.bufToHex(e.packet.toBytes())} (${ResponseCommandId[e.packet.command]})`);
  });

  client.on("connect", () => {
    logger("connected");
    setDetectedLabelInfo("-");
    applyDetectedCanvasSizeFromModel();
    disconnectButton.disabled = false;
    printButton.disabled = false;
    bleConnectButton.disabled = true;
    serialConnectButton.disabled = true;
  });

  client.on("disconnect", () => {
    logger("disconnected");
    setDetectedLabelInfo("-");
    disconnectButton.disabled = true;
    printButton.disabled = true;
    bleConnectButton.disabled = false;
    serialConnectButton.disabled = false;
  });

  client.on("printprogress", (e) => {
    logger(`Page ${e.page}/${e.pagesTotal}, Page print ${e.pagePrintProgress}%, Page feed ${e.pageFeedProgress}%`);
  });
};

/** On "Disconnect" clicked */
disconnectButton.onclick = () => {
  client.disconnect();
  client = null;
}

/** On "Connect BLE" clicked */
bleConnectButton.onclick = async () => {
  newClient("ble");

  try {
    await client.connect();
  } catch (e) {
    alert(e);
  }
};

/** On "Connect Serial" clicked */
serialConnectButton.onclick = async () => {
  newClient("serial");

  try {
    await client.connect();
  } catch (e) {
    alert(e);
  }
};

/** On "Print" clicked */
printButton.onclick = async () => {
  /** left or top - auto dal modello stampante quando disponibile */
  const printDirection = client?.getModelMetadata()?.printDirection ?? "left";
  const quantity = 1;

  /** Convert image to black and white bits */
  const encoded = ImageEncoder.encodeCanvas(canvas, printDirection);

  /** todo: Auto-detection works only for a small set of printers so manual user selection is required */
  const printTaskName = client.getPrintTaskType() ?? "B1";

  const printTask = client.abstraction.newPrintTask(printTaskName, {
    totalPages: quantity,
    statusPollIntervalMs: 100,
    statusTimeoutMs: 8_000,
  });

  try {
    // Check "presenza etichetta" e tipo etichetta (quando supportato dal modello)
    const heartbeat = await client.abstraction.heartbeat().catch(() => null);
    if (heartbeat?.paperInserted === false) {
      throw new Error("Nessuna etichetta rilevata (paperInserted = false)");
    }

    const labelType = await client.abstraction.getLabelType().catch(() => null);
    const modelMeta = client?.getModelMetadata?.();

    if (modelMeta?.printheadPixels) {
      updateCanvasSize(modelMeta.printheadPixels, Number(labelHeightInput?.value || FALLBACK_LABEL_HEIGHT));
      repaint();
    }

    if (labelType !== null) {
      logger(`Label type rilevato: ${labelType} (${LABEL_TYPE_NAMES[labelType] ?? "Unknown"})`);
      setDetectedLabelInfo(
        `${labelType} (${LABEL_TYPE_NAMES[labelType] ?? "Unknown"}) • modello ${modelMeta?.model ?? "n/d"} • width ${canvas.width}px`
      );
    } else {
      setDetectedLabelInfo(`tipo non disponibile • modello ${modelMeta?.model ?? "n/d"} • width ${canvas.width}px`);
    }

    const rfid = await client.abstraction.rfidInfo2().catch(() => null);
    if (rfid?.tagPresent === true) {
      logger(`RFID etichetta rilevato (SN: ${rfid.serialNumber || "n/a"}, barcode: ${rfid.barCode || "n/a"})`);
      setDetectedLabelInfo(`RFID SN ${rfid.serialNumber || "n/a"} - ${LABEL_TYPE_NAMES[labelType] ?? "Unknown"}`);
    }

    await printTask.printInit();
    await printTask.printPage(encoded, quantity);
    await printTask.waitForPageFinished();
    await printTask.waitForFinished();
  } catch (e) {
    alert(e);
  } finally {
    await printTask.printEnd();
  }
};

repaint();
renderPresetTable();