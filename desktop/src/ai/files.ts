// The files of one question. The page reads them and gives us only the content, which is checked here again, goes to Claude
// Code through its input and is never written anywhere.
import type { AiFile } from "./types.js";

// The same as in src/features/desktop-ai/attachments.ts
const MAX_FILES = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ALL_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 300_000;
const MAX_NAME_CHARS = 200;
// 10 MB in base64, the limit of Anthropic for one image
const MAX_IMAGE_BYTES = 7_500_000;

const SIGNATURES: Record<Exclude<AiFile["type"], "text/plain">, RegExp> = {
  "image/png": /^\x89PNG\r\n\x1a\n/,
  "image/jpeg": /^\xff\xd8\xff/,
  "image/gif": /^GIF8[79]a/,
  "image/webp": /^RIFF[^]{4}WEBP/,
  "application/pdf": /^%PDF-/,
};

export function readFiles(value: unknown): AiFile[] {
  if (value === undefined) return [];
  const refuse = () => new Error("Not a file");
  if (!Array.isArray(value) || value.length > MAX_FILES) throw refuse();
  let bytes = 0;
  let chars = 0;
  return value.map((one: unknown): AiFile => {
    const { name, type, data } = Object(one) as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || name.length > MAX_NAME_CHARS || /\p{C}/u.test(name) || typeof type !== "string" || typeof data !== "string") throw refuse();
    if (type === "text/plain") {
      chars += data.length;
      if (!data.trim() || chars > MAX_TEXT_CHARS) throw refuse();
      return { name, type, data };
    }
    if (!Object.hasOwn(SIGNATURES, type) || data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw refuse();
    const known = type as keyof typeof SIGNATURES;
    const content = Buffer.from(data, "base64");
    bytes += content.length;
    // Decoding skips what is not base64, so only the same text back means that all of it was
    if (content.toString("base64") !== data || !SIGNATURES[known].test(content.toString("latin1", 0, 16))) throw refuse();
    if (content.length > (known === "application/pdf" ? MAX_FILE_BYTES : MAX_IMAGE_BYTES) || bytes > MAX_ALL_BYTES) throw refuse();
    return { name, type: known, data };
  });
}

// Claude Code itself puts files, MCP resources and agents behind an @name in a message, before the model and its tools. An @
// inside an address like a@b.pl is left alone; after any other an invisible character (word joiner) breaks the name
export const withoutMentions = (text: string) => text.replace(/(?<![\p{L}\p{N}])@/gu, "@\u2060");

export type Block =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
  | { type: "document"; title: string; source: { type: "base64" | "text"; media_type: string; data: string } };

// An image has no title of its own, so its name stands before it
export const fileBlocks = (files: AiFile[]) =>
  files.flatMap(({ name, type, data }): Block[] =>
    type.startsWith("image/")
      ? [{ type: "text", text: `Zdjęcie z pliku: ${withoutMentions(name)}` }, { type: "image", source: { type: "base64", media_type: type, data } }]
      : [{ type: "document", title: name, source: { type: type === "text/plain" ? "text" : "base64", media_type: type, data } }],
  );
