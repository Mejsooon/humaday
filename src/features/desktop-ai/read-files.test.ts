import { crc32, deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { joinFiles, MAX_TEXT_CHARS, type Attachment } from "./attachments";
import { readFiles } from "./read-files";

const MB = 1024 * 1024;
const UNKNOWN = "Tego pliku AI nie odczyta. Działają zdjęcia, PDF, Word, Excel i tekst.";
const file = (content: string | Uint8Array | Buffer, name = "a.bin") => new File([content as BlobPart], name);
const bytes = (text: string, size = text.length) => Buffer.concat([Buffer.from(text, "latin1"), Buffer.alloc(size - text.length)]);
const pdf = (size?: number) => file(bytes("%PDF-1.4", size), "a.pdf");
const one = async (added: File) => (await readFiles([added], []))[0];
const whyNot = ({ file, note }: Attachment) => (file ? "goes" : note);

function zip(parts: Record<string, string | Buffer>, { method = 8, flags = 0 } = {}): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(parts)) {
    const raw = Buffer.from(content);
    const packed = method === 8 ? deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(packed.length, 20);
    // What it claims to unpack to is a lie, and is not trusted
    entry.writeUInt32LE(1, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    locals.push(head, Buffer.from(name), packed);
    central.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, ...central, end]);
}
const docx = (body: string, more: Record<string, string> = {}) => zip({ "word/document.xml": `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`, ...more });
const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

afterEach(() => void vi.unstubAllGlobals());

describe("what a file is", () => {
  it.each([
    ["utf-8", Buffer.from("żółw;1\n"), "żółw;1\n"],
    ["utf-8 with a mark", Buffer.from("\ufeffżółw"), "żółw"],
    ["utf-16", Buffer.from("\ufeffżółw", "utf16le"), "żółw"],
    ["windows-1250", Buffer.from([0xbf, 0xf3, 0xb3, 0x77]), "żółw"],
  ])("a text in %s goes as a text, whatever its name is", async (_, content, text) => {
    expect(await one(file(content, "zdjęcie.png"))).toMatchObject({ note: "Tekst · 1 KB", file: { name: "zdjęcie.png", type: "text/plain", data: text } });
  });

  it.each([
    ["a recording", bytes("\x00\x00\x00\x20ftypM4A ")],
    ["another zip", zip({ "a.txt": "Hej" })],
    ["an old .doc", bytes("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", 600)],
  ])("%s is rejected, also with a name of a text", async (_, content) => {
    expect(whyNot(await one(file(content, "a.txt")))).toBe(UNKNOWN);
  });

  it("a PDF goes as it is, but not an encrypted one", async () => {
    expect((await one(pdf())).file).toEqual({ name: "a.pdf", type: "application/pdf", data: btoa("%PDF-1.4") });
    expect((await one(file("%PDF-1.4 trailer << /Encrypt 5 0 R >>"))).note).toBe("Ten PDF jest zabezpieczony, więc AI go nie odczyta.");
  });

  it("says why an empty, a blank and an unreadable file do not go", async () => {
    const broken = Object.assign(file("a"), { arrayBuffer: () => Promise.reject(new Error("a folder")) });
    expect((await readFiles([file(""), file(" \n"), broken, file(bytes("PK\x03\x04", 40))], [])).map(({ note }) => note)).toEqual(["Ten plik jest pusty.", "W tym pliku nie ma tekstu.", "Nie udało się odczytać tego pliku.", "Nie udało się odczytać tego pliku."]);
  });
});

describe("images", () => {
  const draw = vi.fn();
  const png = (size?: number) => file(bytes("\x89PNG\r\n\x1a\n", size), "a.png");
  const withSize = (width: number, height: number) => {
    draw.mockReset();
    vi.stubGlobal("createImageBitmap", async () => ({ width, height, close() {} }));
    vi.stubGlobal("OffscreenCanvas", class {
      constructor(width: number, height: number) {
        draw(width, height);
      }
      getContext = () => ({ fillRect() {}, drawImage() {} });
      convertToBlob = async () => new Blob(["small"]);
    });
  };

  it("one that Anthropic takes is not touched", async () => {
    withSize(8000, 100);
    expect(await one(png())).toMatchObject({ note: "Zdjęcie · 1 KB", file: { type: "image/png", data: btoa("\x89PNG\r\n\x1a\n") } });
    expect(draw).not.toHaveBeenCalled();
  });

  it.each([["too wide", 9000, 4500, 20, 2576, 1288], ["too heavy", 1000, 500, 9 * MB, 1000, 500]])("one %s is made smaller", async (_, width, height, size, ...expected) => {
    withSize(width, height);
    expect((await one(png(size))).file).toMatchObject({ type: "image/jpeg", data: btoa("small") });
    expect(draw).toHaveBeenCalledExactlyOnceWith(...expected);
  });

  it("a broken one is rejected", async () => {
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error()));
    expect(whyNot(await one(png()))).toBe("Nie udało się odczytać tego pliku.");
  });
});

describe("limits", () => {
  const ready = (size: number): Attachment => ({ id: "1", name: "a.pdf", note: "", size, file: { name: "a.pdf", type: "application/pdf", data: "" } });
  it("rejects what is over them, and the others stay", async () => {
    const big = await readFiles([pdf(10 * MB + 1), pdf(3 * MB), pdf()], [ready(10 * MB), ready(7 * MB)]);
    expect(big.map(({ note }) => note)).toEqual(["Ten plik ma ponad 10 MB.", "PDF · 3 MB", "Razem z tym plikiem jest ponad 20 MB."]);
    const many = await readFiles(Array.from({ length: 11 }, () => pdf()), []);
    expect(many.map(({ file }) => Boolean(file))).toEqual([...Array(10).fill(true), false]);
    expect(many[10].note).toBe("Do jednego pytania dodasz najwyżej 10 plików.");
  });

  it("cuts a long text and says so to the person and to the AI", async () => {
    const [cut, later] = await readFiles([file("a".repeat(MAX_TEXT_CHARS + 1)), file("b")], []);
    expect(cut.note).toBe("Tekst · 293 KB · za długi, AI dostanie tylko początek");
    expect(cut.file!.data).toHaveLength(MAX_TEXT_CHARS);
    expect(cut.file!.data).toMatch(/a\n\n\[Dalszej części pliku nie ma, bo był za długi\.\]$/);
    expect(whyNot(later)).toBe("Razem z tym plikiem jest za dużo tekstu.");
  });

  it("count again when a refused question comes back to newer files", () => {
    expect(joinFiles([ready(10 * MB), ready(6 * MB)], [ready(5 * MB), ready(1)]).map(({ file }) => Boolean(file))).toEqual([true, true, false, true]);
  });
});

describe("Word", () => {
  it("gives the text with its lines and tables, and each word once", async () => {
    const body = `${p("Zażółć &amp; &#x119;&#281; &lt;b&gt;")}<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:delText>usunięte</w:delText><w:instrText>PAGE</w:instrText><w:t/></w:r></w:p>
      <w:tbl><w:tr><w:tc>${p("Termin")}</w:tc><w:tc>${p("20.11")}</w:tc></w:tr></w:tbl><mc:AlternateContent><mc:Choice>${p("ramka")}</mc:Choice><mc:Fallback>${p("ramka")}</mc:Fallback></mc:AlternateContent>`;
    const { note, file: sent } = await one(file(docx(body, { "word/footnotes.xml": p("przypis") }), "a.docx"));
    expect(note).toBe("Word · 1 KB");
    expect(sent).toEqual({ name: "a.docx", type: "text/plain", data: "Zażółć & ęę <b>\na\tb\n\nTermin\t20.11\t\nramka\nprzypis\n" });
  });

  it("follows no entity of the file", async () => {
    const xml = `<!DOCTYPE x [<!ENTITY a SYSTEM "file:///C:/Windows/win.ini">]><w:document>${p("&a;")}</w:document>`;
    expect((await one(file(zip({ "word/document.xml": xml })))).file!.data).toBe("&a;\n");
  });

  it("stops unpacking a bomb, and refuses an encrypted one", async () => {
    const bomb = zip({ "word/document.xml": Buffer.alloc(60 * MB, " ") });
    expect(bomb.length).toBeLessThan(MB);
    expect((await one(file(bomb))).note).toBe("Ten plik jest za duży po rozpakowaniu.");
    expect((await one(file(zip({ "word/document.xml": p("a") }, { flags: 1 })))).note).toBe(UNKNOWN);
  });
});

it("Excel gives every sheet with its values, and dates as dates", async () => {
  const sheet = `<worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
    <row r="2"><c r="A2" s="1"><v>46023</v></c><c r="B2" s="2"><v>46023.5</v></c><c r="C2"><f>1+1</f><v>2.5</v></c><c r="D2" t="b"><v>1</v></c><c r="E2" t="inlineStr"><is><t>tu &amp; tam</t></is></c><c r="F2" s="3"><v>7</v></c></row>
    <row r="3"/></sheetData></worksheet>`;
  const content = zip({
    "xl/workbook.xml": `<workbook><workbookPr/><sheets><sheet name="Plan &amp; terminy" sheetId="1" r:id="rId1"/><sheet name="Pusty" sheetId="2" r:id="rId9"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>Termin</t></si><si><r><t>Ile </t></r><r><t>osób</t></r><rPh><t>x</t></rPh></si></sst>`,
    "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd hh:mm"/><numFmt numFmtId="165" formatCode="0 &quot;dni&quot;;[Red]0"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": sheet,
  });
  expect((await one(file(content, "a.xlsx"))).file).toEqual({ name: "a.xlsx", type: "text/plain", data: "Arkusz: Plan & terminy\nTermin\t\tIle osób\n2026-01-01\t2026-01-01 12:00\t2.5\tTAK\ttu & tam\t7\n\n" });
});
