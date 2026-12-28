import Papa from "papaparse";
import { DomainError } from "@/lib/errors";

export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 5000;
const MAX_COLUMNS = 40;
const MAX_UNZIPPED = 60 * 1024 * 1024;

const fail = (message: string) => new DomainError("file_invalid", { message, fields: { file: message } });

/** Tamaño descomprimido que declara un ZIP, para no abrir una planilla que explote en memoria. */
export function unzippedSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return Infinity;
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  let total = 0;
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) return Infinity;
    total += view.getUint32(offset + 24, true);
    offset += 46 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  return total;
}

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel en español suele guardar CSV en Windows-1252.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const cellText = (value: unknown) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  // Una planilla guarda los importes como números binarios: 0,1 + 0,2 no debe llegar como 0,30000000000000004.
  if (typeof value === "number" && !Number.isInteger(value)) return value.toFixed(2);
  return String(value).trim().slice(0, 300);
};

async function readGrid(bytes: Uint8Array): Promise<unknown[][]> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    if (unzippedSize(bytes) > MAX_UNZIPPED) throw fail("La planilla es demasiado grande.");
    try {
      const { readSheet } = await import("read-excel-file/node");
      return await readSheet(Buffer.from(bytes));
    } catch {
      throw fail("No pudimos leer la planilla. Guardala de nuevo como .xlsx o .csv.");
    }
  }
  if (bytes.includes(0)) throw fail("Subí un archivo .csv o .xlsx.");
  const result = Papa.parse<string[]>(decode(bytes).replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy", delimitersToGuess: [";", ",", "\t"] });
  return result.data;
}

/** Todas las filas con algún dato, como texto. */
export async function readRows(bytes: Uint8Array) {
  if (bytes.byteLength > MAX_BYTES) throw fail("El archivo supera los 2 MB.");
  return (await readGrid(bytes)).map((row) => row.map(cellText)).filter((row) => row.some(Boolean));
}

/** Primera fila con títulos; el resto, datos como texto. */
export async function parseSheet(bytes: Uint8Array) {
  const grid = await readRows(bytes);
  const [headers, ...rows] = grid;
  if (!headers || rows.length === 0) throw fail("La planilla necesita una fila de títulos y al menos una de datos.");
  if (headers.length > MAX_COLUMNS) throw fail(`Usá hasta ${MAX_COLUMNS} columnas.`);
  if (rows.length > MAX_ROWS) throw fail(`Importá hasta ${MAX_ROWS.toLocaleString("es-AR")} filas por vez.`);
  return {
    headers: headers.map((h, i) => h || `Columna ${i + 1}`),
    rows: rows.map((row) => headers.map((_, i) => row[i] ?? "")),
  };
}
