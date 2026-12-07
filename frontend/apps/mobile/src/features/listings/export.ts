/**
 * Revenue and orders export: CSV (spreadsheets) and PDF (printable report),
 * written to the phone's cache and handed to the share sheet.
 */
import * as Sharing from "expo-sharing";
import * as Print from "expo-print";
import { File, Paths } from "expo-file-system";
import { toCsv } from "./format";

export async function shareCsv(name: string, rows: Array<Record<string, unknown>>, columns: string[]): Promise<void> {
  const file = new File(Paths.cache, `${name.replace(/[^a-z0-9-]+/gi, "-")}.csv`);
  if (file.exists) file.delete();
  file.create();
  file.write(toCsv(rows, columns));
  await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle: name, UTI: "public.comma-separated-values-text" });
}

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

export async function sharePdf(title: string, summary: Array<[string, string]>, rows: Array<Record<string, unknown>>, columns: Array<[string, string]>): Promise<void> {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:-apple-system,Roboto,Arial,sans-serif;color:#0A1023;padding:24px}
    h1{font-size:20px;margin:0 0 4px} p{color:#5A6A86;margin:0 0 16px;font-size:12px}
    .s{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px}.s div{border:1px solid #DCE3EE;border-radius:8px;padding:8px 12px}
    .s b{display:block;font-size:16px} table{border-collapse:collapse;width:100%;font-size:11px}
    th,td{border-bottom:1px solid #DCE3EE;padding:6px;text-align:left} th{background:#F1F4FA}
  </style></head><body><h1>${escape(title)}</h1><p>EPE LAWA · generated ${escape(new Date().toISOString().slice(0, 16).replace("T", " "))} UTC</p>
  <div class="s">${summary.map(([k, v]) => `<div>${escape(k)}<b>${escape(v)}</b></div>`).join("")}</div>
  <table><thead><tr>${columns.map(([, label]) => `<th>${escape(label)}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((row) => `<tr>${columns.map(([key]) => `<td>${escape(row[key])}</td>`).join("")}</tr>`).join("")}</tbody></table></body></html>`;
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: title, UTI: "com.adobe.pdf" });
}
