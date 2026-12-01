import JsBarcode from "jsbarcode";

// Web version of the "Barcode Printing System" desktop app (BARCODE/ folder).
// The desktop app read BARCODE/Barcode/Label.prn, replaced <BARCODE> with each selected
// barcode and sent the ZPL raw to the "ZDesigner ZD220-203dpi ZPL" printer.
// The template below is that Label.prn, byte for byte (DLE prefix + CRLF line endings),
// with the heading text ("ZORUCCI") made configurable.

export const LABEL_WIDTH_DOTS = 735; // ^PW735
export const LABEL_HEIGHT_DOTS = 96; // ^LL0096
export const LABEL_PAGE_WIDTH = "3.62in"; // 735 dots @ 203 dpi (same stock as the jewellery tags in Bills)
export const LABEL_PAGE_HEIGHT = "0.47in"; // 96 dots @ 203 dpi
export const DEFAULT_HEADING = "ZORUCCI";

const CRLF = "\r\n";
const SVG_NS = "http://www.w3.org/2000/svg";

// Characters that would break the ZPL ^FD field or Code 128 encoding
const INVALID_BARCODE_CHARS = /[^\x20-\x7E]|[\^~>]/;

export function validateBarcode(value) {
  const code = String(value ?? "").trim();
  if (!code) return "Empty barcode";
  if (INVALID_BARCODE_CHARS.test(code)) return "Contains characters that cannot be printed (^ ~ > or non-English letters)";
  return null;
}

// Text fields use ^FH\ so \ ^ ~ must be hex-escaped; non-ASCII is dropped (^CI0 charset)
const zplText = (value) =>
  String(value ?? "")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/[\\^~]/g, (c) => `\\${c.charCodeAt(0).toString(16).toUpperCase()}`);

const toInt = (value, fallback = 0) => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? n : fallback;
};

/** ZPL for one barcode, identical to what the desktop app wrote to PrintBarcode.txt. */
export function buildLabelZpl(barcode, { heading = DEFAULT_HEADING, copies = 1, offsetX = 0, offsetY = 0 } = {}) {
  const code = String(barcode).trim();
  // Alignment offsets are added to each field origin (^LH can't go negative); 0,0 keeps the template exact
  const ft = (fx, fy) => `^FT${Math.max(0, fx + toInt(offsetX))},${Math.max(0, fy + toInt(offsetY))}`;
  const lines = [
    "\x10CT~~CD,~CC^~CT~",
    "^XA~TA000~JSN^LT0^MNW^MTT^PON^PMN^LH0,0^JMA^PR2,2~SD28^JUS^LRN^CI0^XZ",
    "^XA",
    "^MMT",
    `^PW${LABEL_WIDTH_DOTS}`,
    "^LL0096",
    "^LS0",
    `^BY1,3,32${ft(6, 78)}^BCN,,N,N`,
    `^FD${code}^FS`,
    ...(String(heading).trim() ? [`${ft(21, 29)}^ACN,18,10^FH\\^FD${zplText(String(heading).trim())}^FS`] : []),
    `${ft(214, 66)}^ACN,18,10^FH\\^FD${zplText(code)}^FS`,
    `^PQ${Math.max(1, toInt(copies, 1))},0,1,Y^XZ`,
  ];
  return lines.join(CRLF) + CRLF;
}

/** One .prn file containing every selected barcode, ready to send raw to the Zebra printer. */
export const buildBatchZpl = (barcodes, options) => barcodes.map((code) => buildLabelZpl(code, options)).join("");

const escapeXml = (value) =>
  String(value ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]);

// ZPL font C (^ACN,18,10) is 10 dots wide + 2 dots gap per character
const textSvg = (x, baseline, value) => {
  const text = String(value);
  const length = Math.max(1, text.length * 12 - 2);
  // inline !important beats the app-wide font-family !important rule in index.css (preview only)
  return `<text x="${x}" y="${baseline}" style="font-family: 'Courier New', Courier, monospace !important; font-weight: 700;" font-size="19" textLength="${length}" lengthAdjust="spacingAndGlyphs" fill="#000">${escapeXml(text)}</text>`;
};

/**
 * SVG drawing of the label using the same dot coordinates as the ZPL template,
 * so the on-screen preview and the browser print match the Zebra output.
 */
export function buildLabelSvg(barcode, { heading = DEFAULT_HEADING, offsetX = 0, offsetY = 0, width = LABEL_PAGE_WIDTH, height = LABEL_PAGE_HEIGHT } = {}) {
  const code = String(barcode ?? "").trim();
  let bars = "";
  if (code && !validateBarcode(code)) {
    try {
      const node = document.createElementNS(SVG_NS, "svg");
      JsBarcode(node, code, {
        format: "CODE128",
        width: 1, // ^BY1 -> 1 dot module width
        height: 32, // ^BY1,3,32
        margin: 0,
        displayValue: false,
        background: "transparent",
        lineColor: "#000000",
      });
      node.removeAttribute("style");
      node.setAttribute("x", "6"); // ^FT6,78 -> bottom-left at (6,78), top at 78-32
      node.setAttribute("y", "46");
      bars = node.outerHTML;
    } catch (err) {
      console.error("Barcode render error:", err);
    }
  }

  const headingText = String(heading ?? "").trim();
  return (
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${LABEL_WIDTH_DOTS} ${LABEL_HEIGHT_DOTS}" width="${width}" height="${height}" preserveAspectRatio="none" shape-rendering="crispEdges">` +
    `<rect width="${LABEL_WIDTH_DOTS}" height="${LABEL_HEIGHT_DOTS}" fill="#ffffff"/>` +
    `<g transform="translate(${toInt(offsetX)},${toInt(offsetY)})">` +
    (headingText ? textSvg(21, 29, headingText) : "") +
    bars +
    (code ? textSvg(214, 66, code) : "") +
    `</g></svg>`
  );
}

/** Full HTML document with one page per label, sized for the label stock. */
export function buildLabelsPrintHtml(barcodes, { copies = 1, ...options } = {}) {
  const count = Math.max(1, toInt(copies, 1));
  const pages = barcodes
    .flatMap((code) => {
      const svg = buildLabelSvg(code, options);
      return Array.from({ length: count }, () => `<div class="label">${svg}</div>`);
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Barcode Labels</title>
<style>
  @page { size: ${LABEL_PAGE_WIDTH} ${LABEL_PAGE_HEIGHT}; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { background: #ffffff; width: ${LABEL_PAGE_WIDTH}; }
  .label { width: ${LABEL_PAGE_WIDTH}; height: ${LABEL_PAGE_HEIGHT}; overflow: hidden; page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid; }
  .label:last-child { page-break-after: auto; break-after: auto; }
  .label svg { display: block; width: ${LABEL_PAGE_WIDTH}; height: ${LABEL_PAGE_HEIGHT}; }
</style>
</head>
<body>${pages}</body>
</html>`;
}

/** Prints an HTML document through a hidden iframe (same approach as the jewellery tag print in Bills). */
export function printHtmlDocument(html) {
  return new Promise((resolve, reject) => {
    document.getElementById("barcode-label-print-frame")?.remove();

    const iframe = document.createElement("iframe");
    iframe.id = "barcode-label-print-frame";
    Object.assign(iframe.style, {
      position: "fixed",
      right: "0",
      bottom: "0",
      width: "400px",
      height: "100px",
      border: "0",
      opacity: "0.01",
      zIndex: "-999",
      pointerEvents: "none",
    });

    iframe.onload = async () => {
      try {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        resolve();
      } catch (err) {
        reject(err);
      }
    };
    document.body.appendChild(iframe);
    iframe.srcdoc = html;
  });
}

export function downloadTextFile(content, filename) {
  const blob = new Blob([content], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
