// Files added to a question to the AI of the person. What is in them goes only to the program on this computer; the
// server and the saved conversation get the names, at the end of the text of the question.
import type { AiFile } from "@/lib/desktop";

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ALL_BYTES = 20 * 1024 * 1024;
// Of all the files together, about 100 000 tokens. The desktop app has the same limits (desktop/src/ai/files.ts)
export const MAX_TEXT_CHARS = 300_000;
export const MAX_NAME_CHARS = 80;

// size: of the file as it was added. Without `file` it was rejected, and `note` says why
export type Attachment = { id: string; name: string; note: string; size: number; file?: AiFile };

const NAMES = /\n\n\[Dołączone pliki: "([^"\n]+(?:", "[^"\n]+)*)"\]$/;

// A name is someone else's text: on one line, without invisible characters and without what ends it in the saved question
export function cleanName(name: string): string {
  const letters = [...name.normalize("NFC").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").replaceAll('"', "'").replace(/\s+/g, " ").trim()];
  if (letters.length === 0) return "plik";
  return letters.length <= MAX_NAME_CHARS ? letters.join("") : `${letters.slice(0, MAX_NAME_CHARS - 16).join("")}…${letters.slice(-15).join("")}`;
}

export const withNames = (text: string, names: string[]) => (names.length > 0 ? `${text}\n\n[Dołączone pliki: ${names.map((name) => `"${name}"`).join(", ")}]` : text);

export function splitNames(saved: string): { text: string; names: string[] } {
  const found = NAMES.exec(saved);
  return found ? { text: saved.slice(0, found.index), names: found[1].split('", "') } : { text: saved, names: [] };
}

const KINDS: Record<string, string> = { pdf: "PDF", docx: "Word", xlsx: "Excel", png: "Zdjęcie", jpg: "Zdjęcie", jpeg: "Zdjęcie", webp: "Zdjęcie", gif: "Zdjęcie" };
// For a saved question, where only the name is known
export function kindOfName(name: string): string {
  const ending = name.split(".").at(-1)!.toLowerCase();
  return Object.hasOwn(KINDS, ending) ? KINDS[ending] : "Tekst";
}

const charsOf = ({ file }: Attachment) => (file?.type === "text/plain" ? file.data.length : 0);
export const isFull = (files: Attachment[]) => files.filter(({ file }) => file).length >= MAX_FILES;
export const sumChars = (files: Attachment[]) => files.reduce((sum, file) => sum + charsOf(file), 0);

// Why one more file cannot go with these, null when it can
export function limitProblem(files: Attachment[], size: number, chars = 0): string | null {
  const sent = files.filter(({ file }) => file);
  if (size > MAX_FILE_BYTES) return "Ten plik ma ponad 10 MB.";
  if (isFull(files)) return "Do jednego pytania dodasz najwyżej 10 plików.";
  if (sent.reduce((sum, file) => sum + file.size, size) > MAX_ALL_BYTES) return "Razem z tym plikiem jest ponad 20 MB.";
  return sumChars(sent) + chars > MAX_TEXT_CHARS ? "Razem z tym plikiem jest za dużo tekstu." : null;
}

export const joinFiles = (files: Attachment[], added: Attachment[]) =>
  added.reduce((all, one) => {
    const problem = one.file && limitProblem(all, one.size, charsOf(one));
    return [...all, problem ? { ...one, note: problem, file: undefined } : one];
  }, files);
