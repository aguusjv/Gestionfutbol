import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/**
 * Archivo cifrado con AES-256-GCM: marca, vector de 12 bytes, contenido y sello de 16 bytes.
 * El sello hace que un archivo alterado, cortado o abierto con otra clave se rechace.
 */
const MAGIC = Buffer.from("CLUBES01");
const HEADER = MAGIC.length + 12;
const TAG = 16;

export function backupKey(value: string | undefined) {
  if (!value || !/^[0-9a-f]{64}$/.test(value)) throw new Error("Falta BACKUP_KEY: 64 caracteres hexadecimales. `pnpm env:local` la genera en local.");
  return Buffer.from(value, "hex");
}

export async function encryptFile(source: string, target: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(MAGIC);
  const out = createWriteStream(target, { mode: 0o600, flags: "wx" });
  out.write(Buffer.concat([MAGIC, iv]));
  // El sello se conoce al terminar: se agrega como último bloque.
  const seal = new Transform({
    transform: (chunk, _, done) => done(null, chunk),
    flush(done) { this.push(cipher.getAuthTag()); done(); },
  });
  await pipeline(createReadStream(source), cipher, seal, out);
}

export async function decryptFile(source: string, target: string, key: Buffer) {
  const { size } = await stat(source);
  if (size < HEADER + TAG) throw new Error("La copia está incompleta.");
  const file = await open(source);
  const head = Buffer.alloc(HEADER), tag = Buffer.alloc(TAG);
  await file.read(head, 0, HEADER, 0);
  await file.read(tag, 0, TAG, size - TAG);
  await file.close();
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("El archivo no es una copia de esta plataforma.");
  const decipher = createDecipheriv("aes-256-gcm", key, head.subarray(MAGIC.length));
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  const body = size - TAG > HEADER ? createReadStream(source, { start: HEADER, end: size - TAG - 1 }) : [];
  try {
    await pipeline(body, decipher, createWriteStream(target, { mode: 0o600 }));
  } catch {
    throw new Error("La copia está dañada o la clave no es la correcta.");
  }
}

export async function sha256(path: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

const NAME = /^clubes-(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z\.backup$/;
export const backupName = (at: Date) => `clubes-${at.toISOString().slice(0, 19).replaceAll(":", "")}Z.backup`;
export function backupDate(name: string) {
  const m = NAME.exec(name);
  return m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!)) : null;
}

/** Quedan todas las de 7 días, la última de cada semana por 5 semanas y la última de cada mes por 12 meses. Lo que no reconoce no se toca. */
export function expiredBackups(names: string[], now: Date) {
  const day = 86_400_000;
  const found = names.map((name) => ({ name, at: backupDate(name) })).filter((b): b is { name: string; at: Date } => b.at !== null)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const keep = new Set<string>(found.slice(0, 1).map((b) => b.name));
  const weeks = new Set<number>(), months = new Set<string>();
  for (const { name, at } of found) {
    const age = (now.getTime() - at.getTime()) / day;
    // Semanas de lunes a domingo: el día cero de la época fue jueves.
    const week = Math.floor((at.getTime() / day + 3) / 7), month = at.toISOString().slice(0, 7);
    if (age <= 7) keep.add(name);
    if (age <= 35 && !weeks.has(week)) { weeks.add(week); keep.add(name); }
    if (age <= 366 && !months.has(month)) { months.add(month); keep.add(name); }
  }
  return found.filter((b) => !keep.has(b.name)).map((b) => b.name);
}
