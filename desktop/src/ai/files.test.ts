import { describe, expect, it } from "vitest";

import { fileBlocks, readFiles } from "./files";

const MB = 1024 * 1024;
const coded = (start: string, size = 20) => Buffer.concat([Buffer.from(start, "latin1"), Buffer.alloc(size - start.length)]).toString("base64");
const pdf = (size?: number) => ({ name: "a.pdf", type: "application/pdf", data: coded("%PDF-1.4", size) });
const png = (size?: number) => ({ name: "a.png", type: "image/png", data: coded("\x89PNG\r\n\x1a\n", size) });
const text = (data: string) => ({ name: "a.txt", type: "text/plain", data });

describe("readFiles", () => {
  it("keeps only what it knows", () => {
    expect(readFiles(undefined)).toEqual([]);
    expect(readFiles([{ ...pdf(), path: "C:/evil" }, png(), text("Hej")])).toEqual([pdf(), png(), text("Hej")]);
    expect(readFiles([pdf(10 * MB), pdf(10 * MB)])).toHaveLength(2);
  });

  it.each([
    [null],
    ["C:/a.txt"],
    [["C:/a.txt"]],
    [Array(11).fill(text("a"))],
    [[{ ...text("a"), name: "" }]],
    [[{ ...text("a"), name: "a".repeat(201) }]],
    [[{ ...text("a"), name: "a\n/config" }]],
    [[text(" ")]],
    [[text("a".repeat(200_000)), text("a".repeat(100_001))]],
    [[{ ...pdf(), type: "application/zip" }]],
    [[{ ...pdf(), type: "constructor" }]],
    [[{ ...pdf(), type: "image/png" }]],
    [[{ ...png(), type: "image/webp" }]],
    [[{ ...pdf(), data: `${pdf().data}\n` }]],
    [[{ ...pdf(), data: pdf().data.replace("=", "") }]],
    [[{ ...pdf(), data: `!${pdf().data}` }]],
    [[{ ...pdf(), data: 1 }]],
    [[pdf(10 * MB + 1)]],
    [[png(7_500_001)]],
    [[pdf(7 * MB), pdf(7 * MB), pdf(7 * MB)]],
  ])("refuses %#", (value) => {
    expect(() => readFiles(value)).toThrow("Not a file");
  });
});

it("names every file for Claude, and a name cannot point to another file", () => {
  expect(fileBlocks(readFiles([{ ...png(), name: "@C:/a.png" }, pdf(), text("@C:/b.txt")]))).toEqual([
    { type: "text", text: "Zdjęcie z pliku: @\u2060C:/a.png" },
    { type: "image", source: { type: "base64", media_type: "image/png", data: png().data } },
    { type: "document", title: "a.pdf", source: { type: "base64", media_type: "application/pdf", data: pdf().data } },
    { type: "document", title: "a.txt", source: { type: "text", media_type: "text/plain", data: "@C:/b.txt" } },
  ]);
});
