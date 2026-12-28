import "server-only";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

/** Las fuentes estándar sólo cubren Latin-1: lo que no entra se reemplaza en vez de romper el archivo. */
const latin = (text: string) => text.normalize("NFC").replace(/[\u202f\u2009]/g, " ").replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "?");
const ink = rgb(0.09, 0.13, 0.11);

type WriteOptions = { x?: number; size?: number; strong?: boolean; right?: boolean; max?: number };

/** Hoja con un cursor que baja; `need` pasa de página cuando no queda lugar. */
export async function pdfSheet([width, height]: [number, number], title: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(latin(title));
  const [regular, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  const margin = 36;
  let page = doc.addPage([width, height]);
  let y = height - margin - 12;
  return {
    margin,
    write(text: string, { x = margin, size = 10, strong, right, max = width - margin - x }: WriteOptions = {}) {
      const font = strong ? bold : regular;
      let shown = latin(text);
      while (shown.length > 1 && font.widthOfTextAtSize(shown, size) > max) shown = shown.slice(0, -1);
      page.drawText(shown, { x: right ? width - margin - font.widthOfTextAtSize(shown, size) : x, y, size, font, color: ink });
    },
    rule() { page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 1, color: ink }); },
    down(points: number) { y -= points; },
    need(points: number) { if (y < margin + points) { page = doc.addPage([width, height]); y = height - margin - 12; } },
    toBottom() { y = margin; },
    /** Parte el texto en renglones que entran en el ancho. */
    lines(text: string, size = 10, max = width - margin * 2) {
      const out: string[] = [];
      for (const word of latin(text.replace(/\s+/g, " ")).split(" ")) {
        const last = out.at(-1);
        if (last !== undefined && regular.widthOfTextAtSize(`${last} ${word}`, size) <= max) out[out.length - 1] = `${last} ${word}`;
        else out.push(word);
      }
      return out;
    },
    save: () => doc.save(),
  };
}
