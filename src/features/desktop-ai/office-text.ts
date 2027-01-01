// The text of a .docx or .xlsx, which are zips of XML. Nothing is written anywhere, and the XML is only cut into tags, so
// no entity of its own and nothing outside the file is ever followed.

// A small file can unpack to gigabytes
const MAX_UNPACKED_BYTES = 50 * 1024 * 1024;
const MAX_ENTRIES = 5000;

export class TooLarge extends Error {}

type Entry = { method: number; packed: Uint8Array<ArrayBuffer> };
type Zip = { has(name: string): boolean; read(name: string): Promise<string> };

async function inflate(packed: Uint8Array<ArrayBuffer>, left: number): Promise<Uint8Array> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > left) {
      await reader.cancel();
      throw new TooLarge();
    }
    parts.push(value);
  }
  const whole = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

// Throws when it is broken or encrypted
function openZip(bytes: Uint8Array<ArrayBuffer>): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not a zip");
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ENTRIES) throw new TooLarge();
  const entries = new Map<string, Entry>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("Broken zip");
    const isEncrypted = (view.getUint16(at + 8, true) & 1) === 1;
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (!isEncrypted && view.getUint32(local, true) === 0x04034b50) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      entries.set(name, { method: view.getUint16(at + 10, true), packed: bytes.subarray(start, start + size) });
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = MAX_UNPACKED_BYTES;
  return {
    has: (name) => entries.has(name),
    async read(name) {
      const entry = entries.get(name);
      if (!entry) return "";
      if (entry.method !== 0 && entry.method !== 8) throw new Error("Unknown compression");
      const data = entry.method === 0 ? entry.packed : await inflate(entry.packed, left);
      left -= data.length;
      if (left < 0) throw new TooLarge();
      return new TextDecoder().decode(data);
    },
  };
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex?: string, decimal?: string, name?: string) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
const attribute = (tag: string, name: string) => plain(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");

// tag: "p" for <w:p …>, "/p" for </w:p>, "" for the text between tags
function* pieces(xml: string): Generator<{ tag: string; raw: string }> {
  for (const [raw] of xml.matchAll(/<[^>]*>|[^<]+/g)) yield { raw, tag: raw[0] === "<" ? (/^<(\/?)(?:[\w.-]+:)?([\w.-]+)/.exec(raw)?.slice(1).join("") ?? "?") : "" };
}

function wordText(xml: string, limit: number): string {
  let text = "";
  let inText = false;
  let cells = 0;
  // The same words again, for an older Word
  let inFallback = false;
  for (const { tag, raw } of pieces(xml)) {
    if (text.length > limit) break;
    if (tag === "Fallback" || tag === "/Fallback") inFallback = tag === "Fallback";
    if (inFallback) continue;
    if (tag === "") text += inText ? plain(raw) : "";
    else if (tag === "t" || tag === "/t") inText = tag === "t" && !raw.endsWith("/>");
    else if (tag === "tab") text += "\t";
    else if (tag === "br" || tag === "cr") text += "\n";
    else if (tag === "tc") cells++;
    else if (tag === "/tc") {
      cells--;
      text = `${text.trimEnd()}\t`;
    } else if (tag === "/tr") text += "\n";
    else if (tag === "/p") text += cells > 0 ? " " : "\n";
  }
  return text;
}

// The words of every shared text, in order
function sharedTexts(xml: string): string[] {
  const texts: string[] = [];
  let text = "";
  let inText = false;
  let inReading = false;
  for (const { tag, raw } of pieces(xml)) {
    if (tag === "si") text = "";
    else if (tag === "rPh" || tag === "/rPh") inReading = tag === "rPh";
    else if (tag === "t" || tag === "/t") inText = tag === "t" && !raw.endsWith("/>");
    else if (tag === "/si") texts.push(text);
    else if (tag === "" && inText && !inReading) text += plain(raw);
    if (tag === "si" && raw.endsWith("/>")) texts.push("");
  }
  return texts;
}

// Which styles of a cell show its number as a date or a time
function dateStyles(xml: string): boolean[] {
  const custom = new Map<string, string>();
  const styles: boolean[] = [];
  let inCells = false;
  for (const { tag, raw } of pieces(xml)) {
    if (tag === "numFmt") custom.set(attribute(raw, "numFmtId"), attribute(raw, "formatCode"));
    else if (tag === "cellXfs" || tag === "/cellXfs") inCells = tag === "cellXfs";
    else if (tag === "xf" && inCells) {
      const id = Number(attribute(raw, "numFmtId"));
      const code = (custom.get(String(id)) ?? "").replace(/"[^"]*"|\[(?![hms]+\])[^\]]*\]|[\\_*]./gi, "");
      styles.push((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ymdhs]/i.test(code));
    }
  }
  return styles;
}

// Excel counts the days since the end of 1899, and some older files since 1904
function dateText(serial: number, since1904: boolean): string {
  const minutes = Math.round((serial + (since1904 ? 1462 : 0)) * 1440);
  const date = new Date(Date.UTC(1899, 11, 30) + minutes * 60_000);
  if (Number.isNaN(date.getTime())) return String(serial);
  const [day, time] = date.toISOString().split("T");
  if (serial >= 0 && serial < 1) return time.slice(0, 5);
  return minutes % 1440 === 0 ? day : `${day} ${time.slice(0, 5)}`;
}

const columnOf = (place: string) => [.../^[A-Z]{1,3}/.exec(place)?.[0] ?? ""].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

function sheetText(xml: string, { shared, dates, since1904, limit }: { shared: string[]; dates: boolean[]; since1904: boolean; limit: number }): string {
  let text = "";
  let row = "";
  let column = 1;
  let cell = "";
  let value = "";
  let inValue = false;
  for (const { tag, raw } of pieces(xml)) {
    if (text.length + row.length > limit) break;
    if (tag === "row") [row, column] = ["", 1];
    else if (tag === "c") {
      [cell, value] = [raw, ""];
      const place = columnOf(attribute(raw, "r"));
      if (place > column) {
        row += "\t".repeat(place - column);
        column = place;
      }
    } else if (["v", "t", "/v", "/t"].includes(tag)) inValue = !tag.startsWith("/") && !raw.endsWith("/>");
    else if (tag === "" && inValue) value += plain(raw);
    else if (tag === "/c") {
      const type = attribute(cell, "t");
      const isDate = value !== "" && (type === "" || type === "n") && dates[Number(attribute(cell, "s"))];
      row += (type === "s" ? (shared[Number(value)] ?? "") : type === "b" ? (value === "1" ? "TAK" : "NIE") : isDate ? dateText(Number(value), since1904) : value).replace(/\s+/g, " ");
    } else if (tag === "/row") text += row.trim() ? `${row.trimEnd()}\n` : "";
  }
  return text + (row && !text.endsWith(`${row.trimEnd()}\n`) ? row : "");
}

async function excelText(zip: Zip, limit: number): Promise<string> {
  const targets = new Map<string, string>();
  for (const { tag, raw } of pieces(await zip.read("xl/_rels/workbook.xml.rels"))) if (tag === "Relationship") targets.set(attribute(raw, "Id"), attribute(raw, "Target"));
  const shared = sharedTexts(await zip.read("xl/sharedStrings.xml"));
  const dates = dateStyles(await zip.read("xl/styles.xml"));
  let since1904 = false;
  let text = "";
  for (const { tag, raw } of pieces(await zip.read("xl/workbook.xml"))) {
    if (tag === "workbookPr") since1904 = ["1", "true"].includes(attribute(raw, "date1904"));
    if (tag !== "sheet" || text.length > limit) continue;
    const target = targets.get(attribute(raw, "r:id")) ?? "";
    const rows = sheetText(await zip.read(target.startsWith("/") ? target.slice(1) : `xl/${target}`), { shared, dates, since1904, limit: limit - text.length });
    if (rows.trim()) text += `Arkusz: ${attribute(raw, "name")}\n${rows}\n`;
  }
  return text;
}

// null = a zip that is neither of the two. The text may be a little longer than the limit, which means that it was cut.
// Throws TooLarge, and another error when the file is broken
export async function officeText(bytes: Uint8Array<ArrayBuffer>, limit: number): Promise<{ kind: "Word" | "Excel"; text: string } | null> {
  const zip = openZip(bytes);
  if (zip.has("xl/workbook.xml")) return { kind: "Excel", text: await excelText(zip, limit) };
  if (!zip.has("word/document.xml")) return null;
  let text = "";
  for (const part of ["document", "footnotes", "endnotes"]) text += text.length > limit ? "" : wordText(await zip.read(`word/${part}.xml`), limit - text.length);
  return { kind: "Word", text };
}
