import type { AiFile } from "@/lib/desktop";
import { cleanName, isFull, limitProblem, MAX_TEXT_CHARS, sumChars, type Attachment } from "./attachments";
import { officeText, TooLarge } from "./office-text";

const UNKNOWN = "Tego pliku AI nie odczyta. Działają zdjęcia, PDF, Word, Excel i tekst.";
const BROKEN = "Nie udało się odczytać tego pliku.";
const NO_TEXT = "W tym pliku nie ma tekstu.";
const CUT = "\n\n[Dalszej części pliku nie ma, bo był za długi.]";
// Anthropic takes an image up to 10 MB in base64 and 8000 px a side, and its models see at most 2576 px
const MAX_IMAGE_BYTES = 7_500_000;
const MAX_IMAGE_SIDE = 8000;
const SEEN_SIDE = 2576;

class Rejected extends Error {}

const startsWith = (bytes: Uint8Array, text: string, at = 0) => [...text].every((letter, i) => bytes[at + i] === letter.charCodeAt(0));

function imageType(bytes: Uint8Array): AiFile["type"] | null {
  if (startsWith(bytes, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (startsWith(bytes, "\xff\xd8\xff")) return "image/jpeg";
  if (startsWith(bytes, "GIF87a") || startsWith(bytes, "GIF89a")) return "image/gif";
  return startsWith(bytes, "RIFF") && startsWith(bytes, "WEBP", 8) ? "image/webp" : null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // More arguments at once would not fit on the stack
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// null = not a text. Windows-1250 is what older Polish programs write
function decodeText(bytes: Uint8Array): string | null {
  const isUtf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  for (const encoding of isUtf16 ? [bytes[0] === 0xff ? "utf-16le" : "utf-16be"] : ["utf-8", "windows-1250"])
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
      // Tabs, new lines, form feeds and the escape of a terminal are also in real texts
      return /[\x00-\x08\x0e-\x1a\x1c-\x1f]/.test(text) ? null : text;
    } catch {}
  return null;
}

async function imageData(file: File, bytes: Uint8Array, type: AiFile["type"]): Promise<Pick<AiFile, "type" | "data">> {
  const image = await createImageBitmap(file);
  try {
    const side = Math.max(image.width, image.height);
    if (bytes.length <= MAX_IMAGE_BYTES && side <= MAX_IMAGE_SIDE) return { type, data: toBase64(bytes) };
    const scale = Math.min(1, SEEN_SIDE / side);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    const context = canvas.getContext("2d")!;
    // JPEG has no transparency
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const smaller = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    return { type: "image/jpeg", data: toBase64(new Uint8Array(await smaller.arrayBuffer())) };
  } finally {
    image.close();
  }
}

// What the file is says its content, never its name
async function readContent(file: File, left: number): Promise<{ kind: string; isCut?: boolean } & Pick<AiFile, "type" | "data">> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new Rejected("Ten plik jest pusty.");
  const image = imageType(bytes);
  if (image) return { kind: "Zdjęcie", ...(await imageData(file, bytes, image)) };
  if (startsWith(bytes, "%PDF-")) {
    if (/\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(new TextDecoder("latin1").decode(bytes))) throw new Rejected("Ten PDF jest zabezpieczony, więc AI go nie odczyta.");
    return { kind: "PDF", type: "application/pdf", data: toBase64(bytes) };
  }
  let found: { kind: string; text: string } | null;
  if (startsWith(bytes, "PK\x03\x04")) found = await officeText(bytes, left);
  else {
    const text = decodeText(bytes);
    found = text === null ? null : { kind: "Tekst", text };
  }
  if (!found) throw new Rejected(UNKNOWN);
  if (!found.text.trim()) throw new Rejected(NO_TEXT);
  const isCut = found.text.length > left;
  return { kind: found.kind, type: "text/plain", isCut, data: (isCut ? found.text.slice(0, left - CUT.length) + CUT : found.text).toWellFormed() };
}

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString("pl-PL", { maximumFractionDigits: 1 })} MB`);

// One after another, so that the limits count the ones before. Never throws
export async function readFiles(files: File[], present: Attachment[]): Promise<Attachment[]> {
  const added: Attachment[] = [];
  for (const [i, file] of files.entries()) {
    const left = files.length - i;
    // One message for all of them
    if (left > 1 && isFull([...present, ...added])) return [...added, { id: crypto.randomUUID(), name: `Pozostałe pliki: ${left}`, size: 0, note: limitProblem([...present, ...added], 0)! }];
    const name = cleanName(file.name);
    const one = { id: crypto.randomUUID(), name, size: file.size };
    const before = [...present, ...added];
    const room = MAX_TEXT_CHARS - sumChars(before);
    // A file that fits by less than the sentence about the cut has no room for it
    const problem = limitProblem(before, file.size);
    if (problem) {
      added.push({ ...one, note: problem });
      continue;
    }
    try {
      const { kind, isCut, type, data } = await readContent(file, Math.max(room, CUT.length));
      const full = limitProblem(before, file.size, type === "text/plain" ? data.length : 0);
      added.push(full ? { ...one, note: full } : { ...one, note: `${kind} · ${sizeText(file.size)}${isCut ? " · za długi, AI dostanie tylko początek" : ""}`, file: { name, type, data } });
    } catch (error) {
      added.push({ ...one, note: error instanceof Rejected ? error.message : error instanceof TooLarge ? "Ten plik jest za duży po rozpakowaniu." : BROKEN });
    }
  }
  return added;
}
