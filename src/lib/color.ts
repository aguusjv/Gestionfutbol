const INK = "#16201c";
const WHITE = "#ffffff";

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Blanco, tinta o negro: el primero que cumple AA. Entre blanco y negro siempre hay uno. */
export function readableOn(hex: string) {
  return [WHITE, INK].find((color) => contrast(hex, color) >= 4.5) ?? "#000000";
}

/** Versión del color apta para texto sobre blanco (contraste AA 4,5:1). */
export function asTextColor(hex: string) {
  let current = hex;
  for (let step = 0; step < 40 && contrast(current, "#f3f5f4") < 4.5; step++) {
    current = `#${channels(current).map((c) => Math.round(c * 0.92).toString(16).padStart(2, "0")).join("")}`;
  }
  return current;
}

/** Variables CSS de marca de un club. */
export function brandStyle(primary: string, secondary: string) {
  return {
    "--brand": primary,
    "--on-brand": readableOn(primary),
    "--brand-text": asTextColor(primary),
    "--brand-2": secondary,
  } as React.CSSProperties;
}
