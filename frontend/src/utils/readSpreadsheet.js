// Dependency-free reader for .xlsx and .csv files, used by the Barcode Printing page.
// .xlsx files are zip archives of XML; we unzip them with the browser's built-in
// DecompressionStream and read the first worksheet (preferring one named "Sheet1",
// which is what the old desktop Barcode Printing System read).

const XLSX_MIME_HINT = "Save the file as Excel Workbook (.xlsx) or CSV and try again.";

const decoder = new TextDecoder("utf-8");

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot open .xlsx files. Use the latest Chrome or Edge, or import a CSV file.");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Returns an async reader: (entryName) => string | null
function openZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // Locate the End Of Central Directory record (it sits within the last 64 KB + 22 bytes).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`This is not a valid .xlsx file. ${XLSX_MIME_HINT}`);

  const entryCount = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  const entries = new Map();

  for (let n = 0; n < entryCount; n++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) throw new Error(`The .xlsx file is damaged. ${XLSX_MIME_HINT}`);
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.set(name.toLowerCase(), { method, compressedSize, localOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return async (name) => {
    const entry = entries.get(name.replace(/^\//, "").toLowerCase());
    if (!entry) return null;
    const { method, compressedSize, localOffset } = entry;
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const data = bytes.subarray(start, start + compressedSize);
    if (method === 0) return decoder.decode(data);
    if (method === 8) return decoder.decode(await inflateRaw(data));
    throw new Error(`The .xlsx file uses an unsupported compression. ${XLSX_MIME_HINT}`);
  };
}

const parseXml = (text) => new DOMParser().parseFromString(text, "application/xml");
// Namespace-agnostic tag lookup (some writers prefix tags, e.g. <x:row>)
const byTag = (node, localName) => Array.from(node.getElementsByTagNameNS("*", localName));

function columnIndexFromRef(ref) {
  const letters = /^[A-Z]+/i.exec(ref || "");
  if (!letters) return -1;
  let index = 0;
  for (const ch of letters[0].toUpperCase()) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
}

// Excel stores numbers in full float precision; show them the way Excel does.
function formatNumber(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  if (Number.isInteger(num) && Math.abs(num) < 1e21) return num.toFixed(0);
  return String(Number(num.toPrecision(15)));
}

function readSharedStrings(xml) {
  if (!xml) return [];
  return byTag(parseXml(xml), "si").map((si) =>
    byTag(si, "t")
      .filter((t) => t.parentNode?.localName !== "rPh") // skip phonetic hints
      .map((t) => t.textContent)
      .join("")
  );
}

function readSheetRows(xml, sharedStrings) {
  const rows = [];
  for (const rowNode of byTag(parseXml(xml), "row")) {
    const cells = [];
    let nextIndex = 0;
    for (const c of byTag(rowNode, "c")) {
      const ref = c.getAttribute("r");
      const col = ref ? columnIndexFromRef(ref) : nextIndex;
      nextIndex = col + 1;
      const type = c.getAttribute("t");
      const v = byTag(c, "v")[0]?.textContent ?? "";
      let value;
      if (type === "s") value = sharedStrings[Number(v)] ?? "";
      else if (type === "inlineStr") value = byTag(c, "t").map((t) => t.textContent).join("");
      else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
      else if (type === "str" || type === "e") value = v;
      else value = v === "" ? "" : formatNumber(v);
      cells[col] = value;
    }
    rows.push(Array.from(cells, (v) => (v == null ? "" : String(v))));
  }
  return rows;
}

async function readXlsx(buffer) {
  const read = openZip(buffer);

  const workbook = parseXml((await read("xl/workbook.xml")) || "");
  const sheets = byTag(workbook, "sheet").map((s) => ({
    name: s.getAttribute("name") || "",
    relId:
      s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") ||
      s.getAttribute("r:id"),
  }));
  if (!sheets.length) throw new Error(`No worksheets found in the file. ${XLSX_MIME_HINT}`);

  const sheet = sheets.find((s) => s.name.trim().toLowerCase() === "sheet1") || sheets[0];

  const rels = parseXml((await read("xl/_rels/workbook.xml.rels")) || "");
  const target = byTag(rels, "Relationship").find((r) => r.getAttribute("Id") === sheet.relId)?.getAttribute("Target");
  const sheetPath = target
    ? target.startsWith("/")
      ? target.slice(1)
      : `xl/${target.replace(/^\.\//, "")}`
    : "xl/worksheets/sheet1.xml";

  const sheetXml = await read(sheetPath);
  if (!sheetXml) throw new Error(`Could not read worksheet "${sheet.name}". ${XLSX_MIME_HINT}`);

  const sharedStrings = readSharedStrings(await read("xl/sharedStrings.xml"));
  return { sheetName: sheet.name, rows: readSheetRows(sheetXml, sharedStrings) };
}

function readCsv(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] || "";
  const delimiter = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? "\t" : ",";

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return { sheetName: "", rows };
}

// Turns raw rows into { columns, records }. The first non-empty row is the header row.
function toRecords(rows) {
  const nonEmpty = rows.filter((r) => r.some((v) => String(v).trim() !== ""));
  if (!nonEmpty.length) return { columns: [], records: [] };

  const [headerRow, ...dataRows] = nonEmpty;
  const width = Math.max(...nonEmpty.map((r) => r.length));
  const seen = new Map();
  const columns = Array.from({ length: width }, (_, i) => {
    const base = String(headerRow[i] ?? "").trim() || `Column ${i + 1}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count > 1 ? `${base} (${count})` : base;
  });

  const records = dataRows.map((r) =>
    Object.fromEntries(columns.map((col, i) => [col, String(r[i] ?? "").trim()]))
  );
  return { columns, records };
}

/**
 * Reads an uploaded .xlsx or .csv file.
 * @returns {Promise<{ sheetName: string, columns: string[], records: Record<string,string>[] }>}
 */
export async function readSpreadsheet(file) {
  const name = (file?.name || "").toLowerCase();
  const buffer = await file.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));

  // Legacy Excel 97-2003 (.xls) is a binary format, not a zip
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    throw new Error(`Old Excel 97-2003 (.xls) files are not supported. ${XLSX_MIME_HINT}`);
  }

  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const parsed = isZip ? await readXlsx(buffer) : name.endsWith(".csv") || name.endsWith(".txt") ? readCsv(decoder.decode(buffer)) : null;
  if (!parsed) throw new Error(`Unsupported file type. ${XLSX_MIME_HINT}`);

  return { sheetName: parsed.sheetName, ...toRecords(parsed.rows) };
}

export default readSpreadsheet;
