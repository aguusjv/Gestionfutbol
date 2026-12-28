/**
 * CSV en UTF-8 con BOM y punto y coma (Excel en español). Las celdas que una
 * planilla interpretaría como fórmula se neutralizan con un apóstrofo.
 */
export function toCsv(headers: string[], rows: (string | null)[][]) {
  const cell = (value: string | null) => {
    let text = value ?? "";
    if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(cell).join(";")).join("\r\n") + "\r\n";
}
