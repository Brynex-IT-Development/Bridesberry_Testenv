import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileSpreadsheet,
  ScanBarcode,
  Printer,
  Download,
  Search,
  X,
  Plus,
  Trash2,
  AlertTriangle,
  CircleCheck,
  Settings2,
} from "lucide-react";
import Head from "../components/Head";
import useSidebar from "../hooks/useSidebar";
import readSpreadsheet from "../utils/readSpreadsheet";
import {
  DEFAULT_HEADING,
  LABEL_WIDTH_DOTS,
  LABEL_HEIGHT_DOTS,
  buildBatchZpl,
  buildLabelSvg,
  buildLabelsPrintHtml,
  downloadTextFile,
  printHtmlDocument,
  validateBarcode,
} from "../utils/barcodeLabel";

// Web version of the desktop "Barcode Printing System" (BARCODE/ folder):
// import an Excel sheet -> tick the barcodes -> set "No Of Prints" -> Print Barcode.

const SETTINGS_KEY = "barcode_print_settings";
const SAMPLE_BARCODE = "ZJM060VNB150";
const MAX_VISIBLE_ROWS = 1000;
const MAX_COPIES = 999;

const loadSettings = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      heading: typeof saved.heading === "string" ? saved.heading : DEFAULT_HEADING,
      offsetX: Number(saved.offsetX) || 0,
      offsetY: Number(saved.offsetY) || 0,
    };
  } catch {
    return { heading: DEFAULT_HEADING, offsetX: 0, offsetY: 0 };
  }
};

const guessBarcodeColumn = (columns) =>
  columns.find((c) => c.trim().toLowerCase() === "barcode") ||
  columns.find((c) => c.toLowerCase().includes("barcode")) ||
  columns.find((c) => /(item\s*code|sku|code)/i.test(c)) ||
  columns[0] ||
  "";

const timestamp = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
};

const inputClass =
  "h-9 w-full rounded-md border border-[#d1d5db] bg-white px-3 text-sm text-[#111827] placeholder:text-[#9ca3af] focus:border-[#9B48D7] focus:outline-none focus:ring-1 focus:ring-[#9B48D7]";
const labelClass = "mb-1 block text-xs font-medium text-[#374151]";
const cardClass = "rounded-lg border border-[#e5e7eb] bg-white";
const secondaryButton =
  "inline-flex h-9 items-center gap-2 rounded-md border border-[#d1d5db] bg-white px-3 text-sm font-medium text-[#374151] transition hover:bg-[#f9fafb] disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex h-9 items-center gap-2 rounded-md border border-[#8637c3] bg-[#9B48D7] px-4 text-sm font-semibold text-white transition hover:bg-[#8637c3] disabled:cursor-not-allowed disabled:opacity-50";

const BarcodePrinting = () => {
  const isSidebarOpen = useSidebar();
  const fileInputRef = useRef(null);
  const nextId = useRef(1);

  const [fileName, setFileName] = useState("");
  const [sheetName, setSheetName] = useState("");
  const [columns, setColumns] = useState([]);
  const [rows, setRows] = useState([]);
  const [barcodeColumn, setBarcodeColumn] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [previewId, setPreviewId] = useState(null);
  const [search, setSearch] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [copies, setCopies] = useState("1");
  const [settings, setSettings] = useState(loadSettings);
  const [showAlignment, setShowAlignment] = useState(false);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState(null); // { type: "success" | "error" | "info", message }

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable: settings just won't persist */
    }
  }, [settings]);

  useEffect(() => {
    if (status?.type !== "success") return undefined;
    const t = setTimeout(() => setStatus(null), 6000);
    return () => clearTimeout(t);
  }, [status]);

  const getCode = (row) => String(row?.[barcodeColumn] ?? "").trim();
  const rowError = (row) => validateBarcode(getCode(row));

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => columns.some((c) => String(row[c] ?? "").toLowerCase().includes(q)));
  }, [rows, columns, search]);

  const visibleRows = filteredRows.slice(0, MAX_VISIBLE_ROWS);
  const selectableFiltered = filteredRows.filter((row) => !rowError(row));
  const allFilteredSelected = selectableFiltered.length > 0 && selectableFiltered.every((row) => selected.has(row._id));
  const someFilteredSelected = selectableFiltered.some((row) => selected.has(row._id));

  const printableCodes = rows.filter((row) => selected.has(row._id) && !rowError(row)).map(getCode);
  const copiesNum = Math.min(MAX_COPIES, Math.max(1, parseInt(copies, 10) || 1));
  const totalLabels = printableCodes.length * copiesNum;
  const invalidCount = barcodeColumn ? rows.filter((row) => rowError(row)).length : 0;

  const previewRow =
    rows.find((row) => row._id === previewId && !rowError(row)) ||
    rows.find((row) => selected.has(row._id) && !rowError(row)) ||
    rows.find((row) => !rowError(row));
  const previewCode = previewRow ? getCode(previewRow) : SAMPLE_BARCODE;

  const previewSvg = useMemo(
    () =>
      buildLabelSvg(previewCode, {
        heading: settings.heading,
        offsetX: settings.offsetX,
        offsetY: settings.offsetY,
        width: "100%",
        height: "100%",
      }),
    [previewCode, settings]
  );

  const selectValidRows = (rowList, column) =>
    new Set(rowList.filter((row) => !validateBarcode(String(row[column] ?? "").trim())).map((row) => row._id));

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // allow picking the same file again
    if (!file) return;

    setImporting(true);
    setStatus(null);
    try {
      const { sheetName: sheet, columns: cols, records } = await readSpreadsheet(file);
      if (!cols.length || !records.length) {
        setStatus({ type: "error", message: `"${file.name}" has no data rows. The first row should be the column headings (e.g. Barcode).` });
        return;
      }
      const newRows = records.map((record) => ({ _id: nextId.current++, ...record }));
      const column = guessBarcodeColumn(cols);
      setFileName(file.name);
      setSheetName(sheet);
      setColumns(cols);
      setRows(newRows);
      setBarcodeColumn(column);
      setSelected(selectValidRows(newRows, column));
      setPreviewId(null);
      setSearch("");

      const hasBarcodeHeading = cols.some((c) => c.toLowerCase().includes("barcode"));
      setStatus({
        type: hasBarcodeHeading ? "success" : "info",
        message: hasBarcodeHeading
          ? `Imported ${newRows.length} row${newRows.length === 1 ? "" : "s"} from ${file.name}${sheet ? ` (${sheet})` : ""}.`
          : `Imported ${newRows.length} rows. No "Barcode" column was found, so "${column}" is being used. Change it under "Barcode column" if needed.`,
      });
    } catch (err) {
      console.error("Excel import failed:", err);
      setStatus({ type: "error", message: err?.message || "Unable to read the file. Check the format and sheet name." });
    } finally {
      setImporting(false);
    }
  };

  const addCodes = (codes) => {
    const clean = codes.map((c) => c.trim()).filter(Boolean);
    if (!clean.length) return;

    const column = barcodeColumn || "Barcode";
    const baseColumns = columns.length ? columns : ["Barcode"];
    if (!columns.length) {
      setColumns(baseColumns);
      setBarcodeColumn(column);
    }

    const newRows = clean.map((code) => ({
      _id: nextId.current++,
      ...Object.fromEntries(baseColumns.map((c) => [c, ""])),
      [column]: code,
    }));
    setRows((prev) => [...prev, ...newRows]);
    setSelected((prev) => {
      const next = new Set(prev);
      newRows.forEach((row) => {
        if (!validateBarcode(row[column])) next.add(row._id);
      });
      return next;
    });
    setPreviewId(newRows[newRows.length - 1]._id);

    const bad = newRows.filter((row) => validateBarcode(row[column]));
    if (bad.length) {
      setStatus({ type: "error", message: `${bad.length} barcode${bad.length === 1 ? "" : "s"} added but cannot be printed: ${validateBarcode(bad[0][column])}.` });
    }
  };

  const handleManualSubmit = (event) => {
    event.preventDefault();
    addCodes([manualCode]);
    setManualCode("");
  };

  const handleManualPaste = (event) => {
    const text = event.clipboardData?.getData("text") || "";
    if (!/[\r\n]/.test(text.trim())) return; // single value: let it paste normally
    event.preventDefault();
    addCodes(text.split(/[\r\n]+/));
    setManualCode("");
  };

  const toggleRow = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAllFiltered = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) selectableFiltered.forEach((row) => next.delete(row._id));
      else selectableFiltered.forEach((row) => next.add(row._id));
      return next;
    });

  const removeRow = (id) => {
    setRows((prev) => prev.filter((row) => row._id !== id));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleBarcodeColumnChange = (column) => {
    setBarcodeColumn(column);
    setSelected(selectValidRows(rows, column));
  };

  const handleClear = () => {
    setFileName("");
    setSheetName("");
    setColumns([]);
    setRows([]);
    setBarcodeColumn("");
    setSelected(new Set());
    setPreviewId(null);
    setSearch("");
    setCopies("1");
    setStatus(null);
  };

  const labelOptions = { heading: settings.heading, offsetX: settings.offsetX, offsetY: settings.offsetY, copies: copiesNum };

  const handlePrint = async () => {
    if (!printableCodes.length) {
      setStatus({ type: "error", message: "Select at least one barcode to print." });
      return;
    }
    try {
      await printHtmlDocument(buildLabelsPrintHtml(printableCodes, labelOptions));
      setStatus({
        type: "success",
        message: `${totalLabels} label${totalLabels === 1 ? "" : "s"} sent to the print dialog. Choose the ZDesigner ZD220 printer.`,
      });
    } catch (err) {
      console.error("Label print failed:", err);
      setStatus({ type: "error", message: "Could not open the print dialog. Try Download .prn instead." });
    }
  };

  const handleDownloadPrn = () => {
    if (!printableCodes.length) {
      setStatus({ type: "error", message: "Select at least one barcode to download." });
      return;
    }
    downloadTextFile(buildBatchZpl(printableCodes, labelOptions), `Barcode-${timestamp()}.prn`);
    setStatus({ type: "success", message: `Downloaded ZPL for ${totalLabels} label${totalLabels === 1 ? "" : "s"}.` });
  };

  const updateSetting = (key, value) => setSettings((prev) => ({ ...prev, [key]: value }));
  const updateOffset = (key, raw) => {
    const n = Math.round(Number(raw));
    updateSetting(key, Number.isFinite(n) ? Math.max(-300, Math.min(300, n)) : 0);
  };

  const statusStyles = {
    success: "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]",
    error: "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]",
    info: "border-[#e9d5ff] bg-[#faf5ff] text-[#6b21a8]",
  };

  return (
    <div className={`min-h-screen bg-[#f8f9fa] transition-all duration-300 ${isSidebarOpen ? "ml-64" : "ml-0"}`}>
      <div className="px-6 pb-28 pt-6 lg:px-8">
        <Head
          title="Barcode Printing"
          description="Import an Excel sheet of barcodes, tick the ones you need and print labels on the Zebra label printer."
        />

        {status && (
          <div className={`mb-5 flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm ${statusStyles[status.type]}`} role="status">
            {status.type === "success" ? <CircleCheck size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
            <span className="flex-1">{status.message}</span>
            <button type="button" onClick={() => setStatus(null)} className="shrink-0 opacity-70 hover:opacity-100" aria-label="Dismiss">
              <X size={16} />
            </button>
          </div>
        )}

        {/* 1. Load barcodes */}
        <section className={`${cardClass} mb-5 p-5`}>
          <h2 className="mb-4 text-sm font-semibold text-[#111827]">Load barcodes</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            <div>
              <span className={labelClass}>Excel file</span>
              <input ref={fileInputRef} type="file" accept=".xlsx,.csv" onChange={handleFile} className="hidden" />
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={importing} className={`${secondaryButton} w-full justify-center`}>
                <FileSpreadsheet size={16} className="text-[#16a34a]" />
                {importing ? "Reading file..." : fileName ? "Choose another file" : "Choose Excel / CSV file"}
              </button>
              <p className="mt-1.5 truncate text-xs text-[#6b7280]" title={fileName}>
                {fileName ? `${fileName}${sheetName ? ` · ${sheetName}` : ""} · ${rows.length} rows` : "First row must be headings, with a column named Barcode."}
              </p>
            </div>

            <div>
              <label htmlFor="barcode-column" className={labelClass}>
                Barcode column
              </label>
              <select
                id="barcode-column"
                value={barcodeColumn}
                onChange={(e) => handleBarcodeColumnChange(e.target.value)}
                disabled={!columns.length}
                className={`${inputClass} disabled:bg-[#f9fafb] disabled:text-[#9ca3af]`}
              >
                {!columns.length && <option value="">Import a file first</option>}
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {invalidCount > 0 && (
                <p className="mt-1.5 text-xs text-[#b45309]">
                  {invalidCount} row{invalidCount === 1 ? "" : "s"} cannot be printed (empty or unsupported characters).
                </p>
              )}
            </div>

            <form onSubmit={handleManualSubmit}>
              <label htmlFor="manual-barcode" className={labelClass}>
                Scan or type a barcode
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <ScanBarcode size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
                  <input
                    id="manual-barcode"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    onPaste={handleManualPaste}
                    placeholder="e.g. ZJM060VNB150"
                    autoComplete="off"
                    className={`${inputClass} pl-9`}
                  />
                </div>
                <button type="submit" disabled={!manualCode.trim()} className={secondaryButton}>
                  <Plus size={16} />
                  Add
                </button>
              </div>
              <p className="mt-1.5 text-xs text-[#6b7280]">Press Enter to add. Paste a list to add many at once.</p>
            </form>
          </div>
        </section>

        {/* 2. Label */}
        <section className={`${cardClass} mb-5 p-5`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#111827]">Label</h2>
            <span className="text-xs text-[#6b7280]">
              {previewRow ? `Preview: ${previewCode}` : `Sample preview: ${SAMPLE_BARCODE}`} · 92 × 12 mm · Code 128
            </span>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <div className="min-w-0 flex-1 basis-[480px]">
              <div className="overflow-x-auto rounded-md border border-dashed border-[#d1d5db] bg-[#f3f4f6] p-3">
                <div
                  className="mx-auto bg-white shadow-sm"
                  style={{ width: LABEL_WIDTH_DOTS, maxWidth: "100%", aspectRatio: `${LABEL_WIDTH_DOTS} / ${LABEL_HEIGHT_DOTS}` }}
                  dangerouslySetInnerHTML={{ __html: previewSvg }}
                />
              </div>
              <p className="mt-2 text-xs text-[#6b7280]">Click a row in the list to preview it.</p>
            </div>

            <div className="grid w-full gap-4 sm:w-auto sm:min-w-[260px] sm:flex-none">
              <div>
                <label htmlFor="label-heading" className={labelClass}>
                  Heading text
                </label>
                <input
                  id="label-heading"
                  value={settings.heading}
                  onChange={(e) => updateSetting("heading", e.target.value)}
                  maxLength={24}
                  placeholder="Leave empty for no heading"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="no-of-prints" className={labelClass}>
                  No. of prints (per barcode)
                </label>
                <input
                  id="no-of-prints"
                  value={copies}
                  onChange={(e) => setCopies(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  onBlur={() => setCopies(String(copiesNum))}
                  inputMode="numeric"
                  className={inputClass}
                />
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => setShowAlignment((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7e22ce] hover:underline"
                >
                  <Settings2 size={14} />
                  {showAlignment ? "Hide printer alignment" : "Printer alignment"}
                  {(settings.offsetX || settings.offsetY) && !showAlignment ? ` (${settings.offsetX}, ${settings.offsetY})` : ""}
                </button>
                {showAlignment && (
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="offset-x" className={labelClass}>
                        Move right (dots)
                      </label>
                      <input id="offset-x" type="number" value={settings.offsetX} onChange={(e) => updateOffset("offsetX", e.target.value)} className={inputClass} />
                    </div>
                    <div>
                      <label htmlFor="offset-y" className={labelClass}>
                        Move down (dots)
                      </label>
                      <input id="offset-y" type="number" value={settings.offsetY} onChange={(e) => updateOffset("offsetY", e.target.value)} className={inputClass} />
                    </div>
                    <p className="col-span-2 text-xs text-[#6b7280]">8 dots ≈ 1 mm. Use negative numbers to move left / up.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Select */}
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] px-5 py-3">
            <h2 className="text-sm font-semibold text-[#111827]">
              Barcodes{" "}
              <span className="font-normal text-[#6b7280]">
                · {selected.size} of {rows.length} selected
              </span>
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search"
                  disabled={!rows.length}
                  className={`${inputClass} w-56 pl-8 disabled:bg-[#f9fafb]`}
                />
              </div>
              <button type="button" onClick={handleClear} disabled={!rows.length} className={secondaryButton}>
                <Trash2 size={15} />
                Clear
              </button>
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
              <FileSpreadsheet size={32} className="text-[#d1d5db]" />
              <p className="text-sm font-medium text-[#374151]">No barcodes yet</p>
              <p className="max-w-md text-xs text-[#6b7280]">
                Import an Excel sheet (.xlsx) or CSV with a Barcode column, or scan barcodes into the box above.
              </p>
            </div>
          ) : (
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-[#f9fafb] text-left text-xs font-semibold uppercase tracking-wide text-[#6b7280]">
                  <tr>
                    <th className="w-10 border-b border-[#e5e7eb] px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = !allFilteredSelected && someFilteredSelected;
                        }}
                        onChange={toggleAllFiltered}
                        disabled={!selectableFiltered.length}
                        aria-label="Select all"
                        className="h-4 w-4 cursor-pointer accent-[#9B48D7]"
                      />
                    </th>
                    <th className="w-12 border-b border-[#e5e7eb] px-2 py-2.5">#</th>
                    {columns.map((c) => (
                      <th key={c} className={`whitespace-nowrap border-b border-[#e5e7eb] px-3 py-2.5 ${c === barcodeColumn ? "text-[#7e22ce]" : ""}`}>
                        {c}
                      </th>
                    ))}
                    <th className="w-10 border-b border-[#e5e7eb] px-2 py-2.5" aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, index) => {
                    const error = rowError(row);
                    const isSelected = selected.has(row._id);
                    const isPreview = previewRow?._id === row._id;
                    return (
                      <tr
                        key={row._id}
                        onClick={() => !error && setPreviewId(row._id)}
                        className={`border-b border-[#f3f4f6] ${error ? "bg-[#fffbeb]" : isPreview ? "bg-[#faf5ff]" : "hover:bg-[#f9fafb]"} ${error ? "" : "cursor-pointer"}`}
                      >
                        <td className="px-4 py-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected && !error}
                            onChange={() => toggleRow(row._id)}
                            disabled={Boolean(error)}
                            aria-label={`Select ${getCode(row) || "row"}`}
                            className="h-4 w-4 cursor-pointer accent-[#9B48D7] disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-2 py-2 text-xs text-[#9ca3af]">{index + 1}</td>
                        {columns.map((c) => (
                          <td
                            key={c}
                            className={`whitespace-nowrap px-3 py-2 ${c === barcodeColumn ? "font-mono font-semibold text-[#111827]" : "text-[#374151]"}`}
                          >
                            {row[c]}
                            {c === barcodeColumn && error && (
                              <span className="ml-2 inline-flex items-center gap-1 font-sans text-xs font-normal text-[#b45309]" title={error}>
                                <AlertTriangle size={12} />
                                {error}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => removeRow(row._id)}
                            className="rounded p-1 text-[#9ca3af] hover:bg-[#fee2e2] hover:text-[#dc2626]"
                            aria-label="Remove row"
                            title="Remove row"
                          >
                            <X size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={columns.length + 3} className="px-4 py-10 text-center text-sm text-[#6b7280]">
                        {`No rows match "${search}".`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              {filteredRows.length > MAX_VISIBLE_ROWS && (
                <p className="px-5 py-3 text-xs text-[#6b7280]">
                  Showing the first {MAX_VISIBLE_ROWS.toLocaleString()} of {filteredRows.length.toLocaleString()} rows. Use search to find others; selection still applies to all rows.
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Sticky print bar */}
      <div className={`fixed bottom-0 right-0 z-20 border-t border-[#e5e7eb] bg-white/95 backdrop-blur transition-all duration-300 ${isSidebarOpen ? "left-64" : "left-0"}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 lg:px-8">
          <p className="text-sm text-[#374151]">
            <span className="font-semibold text-[#111827]">{printableCodes.length}</span> barcode{printableCodes.length === 1 ? "" : "s"} ×{" "}
            <span className="font-semibold text-[#111827]">{copiesNum}</span> = <span className="font-semibold text-[#7e22ce]">{totalLabels}</span> label
            {totalLabels === 1 ? "" : "s"}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPrn}
              disabled={!printableCodes.length}
              className={secondaryButton}
              title="ZPL file in the same format as the desktop app. Send it raw to the Zebra printer."
            >
              <Download size={16} />
              Download .prn
            </button>
            <button type="button" onClick={handlePrint} disabled={!printableCodes.length} className={primaryButton}>
              <Printer size={16} />
              Print Barcode
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BarcodePrinting;
