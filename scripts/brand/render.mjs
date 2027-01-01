// Draws every image of the brand in public/ and desktop/ from its sources: src/components/brand/logo-paths.ts (the
// mark), src/components/brand/line-art.ts (the landscape and the assistant), app-icon.svg (the icon of the app
// installed from the browser), desktop-icon.webp (the painted icon of the desktop program) and desktop-icon-small.webp
// (the same up to 48 px, with a larger head and eyes).
// Usage: node scripts/brand/render.mjs
// After a change raise ?v= in src/app/layout.tsx, src/app/manifest.ts, public/sw.js and supabase/templates, because the
// browser remembers an image by its address.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import sharp from "sharp";

import { figure, landscape } from "../../src/components/brand/line-art.ts";
import { LOGO_INK, LOGO_WIDTH, MARK, WORDMARK } from "../../src/components/brand/logo-paths.ts";

const PUBLIC = new URL("../../public/", import.meta.url);
const DESKTOP = new URL("../../desktop/", import.meta.url);
const APP_ICON = readFileSync(new URL("app-icon.svg", import.meta.url));
const DESKTOP_ICON = readFileSync(new URL("desktop-icon.webp", import.meta.url));
const SMALL_DESKTOP_ICON = readFileSync(new URL("desktop-icon-small.webp", import.meta.url));

const element = ({ d, fill = "none", stroke, width = 1, opacity = 1 }) =>
  `<path d="${d}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${+width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"` : ""}${opacity === 1 ? "" : ` opacity="${opacity}"`}/>`;
const svg = (content, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${content}</svg>`;
const draw = (shapes) => shapes.map(element).join("");
const mark = (color) => svg(`<path fill="${color}" d="${MARK}"/>`, 256, 256);
const logo = `<path fill="${LOGO_INK}" d="${MARK}${WORDMARK}"/>`;

const save = (name, data, folder = PUBLIC) => writeFileSync(new URL(name, folder), data);
// The density keeps the edges sharp: the drawing is turned into pixels at its final size or larger
const png = (source, w, h = w) => sharp(Buffer.from(source), { density: 288 }).resize(w, h).png({ compressionLevel: 9 }).toBuffer();

// An .ico file is a list of PNG images with a header
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    // 256 is written as 0
    header.writeUInt8(size % 256, at);
    header.writeUInt8(size % 256, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(({ data }) => data)]);
}

save("icons/tab.png", await png(mark(LOGO_INK), 192));
// For a dark tab bar
save("icons/tab-night.png", await png(mark("#fff"), 192));
save("favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(mark(LOGO_INK), size) })))));

for (const [name, size] of [["icon-192", 192], ["icon-512", 512], ["maskable-512", 512], ["apple-touch-icon", 180]]) {
  // iOS paints transparent pixels black, so the background has no alpha channel
  save(`icons/${name}.png`, await sharp(APP_ICON).resize(size, size).removeAlpha().png({ compressionLevel: 9 }).toBuffer());
}
// Android shows only the shape of this one, in the status bar
const head = figure(1.2, 1.2, 1, { body: false }).map((shape) => (shape.stroke ? { ...shape, fill: "none", stroke: "#fff", width: 2 } : { ...shape, fill: "#fff" }));
save("icons/badge.png", await png(svg(`<g transform="translate(1.8 2.8)">${draw(head)}</g>`, 32, 32), 96));

const STRIP = { w: 2560, h: 108 };
["night", "dawn", "day"].forEach((name, time) => {
  const { w, h } = STRIP;
  const clouds = [[0.1, 0.4, 0.9], [0.3, 0.62, 0.8], [0.5, 0.3, 1], [0.62, 0.6, 0.9], [0.74, 0.4, 1], [0.82, 0.6, 0.7], [0.95, 0.32, 0.8]];
  const view = landscape(time, w, h, { horizon: 0.5, unit: 0.55, sunX: 1 - 330 / w, sunRadius: 17, lift: 0.8, gap: 11, clouds });
  const assistant = figure(w - 150, 44, 1.75, { closed: time === 0, hand: time === 1 ? 1 : 0, eyes: time ? [-1, 0.6] : [0, 0] });
  save(`landscape/${name}.svg`, svg(draw([...view, ...assistant]), w, h));
  if (name === "night") save("assets/landscape.svg", svg(draw([...view, ...assistant]), w, h), DESKTOP);
  rmSync(new URL(`landscape/${name}.png`, PUBLIC), { force: true });
});

// The banner of the e-mails; mail programs do not show SVG
const mail = landscape(1, 1120, 360, { horizon: 0.66, unit: 1.1, sunX: 0.86, sunRadius: 36, lift: 1.6, clouds: [[0.12, 0.3, 1], [0.7, 0.24, 0.7]] });
const mailLogo = `<g transform="translate(390 84) scale(${340 / LOGO_WIDTH})">${logo}</g>`;
save("landscape/mail.png", await sharp(Buffer.from(svg(draw(mail) + mailLogo, 1120, 360))).removeAlpha().png({ palette: true, quality: 95, compressionLevel: 9 }).toBuffer());

// The desktop program. Windows shows the icon as it is, so the corners are cut here; macOS also expects a margin
async function desktopIcon(size, margin = 0, corner = 0.22) {
  const inner = Math.round(size * (1 - 2 * margin));
  const shape = svg(`<rect width="${inner}" height="${inner}" rx="${inner * corner}"/>`, inner, inner);
  const source = await sharp(inner <= 48 ? SMALL_DESKTOP_ICON : DESKTOP_ICON).resize(inner, inner).png().toBuffer();
  const cut = await sharp(source).composite([{ input: Buffer.from(shape), blend: "dest-in" }]).png().toBuffer();
  const [before, after] = [Math.floor((size - inner) / 2), Math.ceil((size - inner) / 2)];
  return sharp(cut).extend({ top: before, left: before, bottom: after, right: after, background: "#0000" }).png({ compressionLevel: 9 }).toBuffer();
}
const desktopIco = async (sizes) => ico(await Promise.all(sizes.map(async (size) => ({ size, data: await desktopIcon(size) }))));
save("build/icon.ico", await desktopIco([16, 20, 24, 32, 40, 48, 64, 128, 256]), DESKTOP);
save("assets/tray.ico", await desktopIco([16, 20, 24, 32, 40, 48]), DESKTOP);

// An .icns file is a list of PNG images, each after its type and length
const ICNS = [["icp4", 16], ["icp5", 32], ["icp6", 64], ["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024], ["ic11", 32], ["ic12", 64], ["ic13", 256], ["ic14", 512]];
const block = (type, data) => {
  const header = Buffer.from(`${type}0000`, "latin1");
  header.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([header, data]);
};
save("build/icon.icns", block("icns", Buffer.concat(await Promise.all(ICNS.map(async ([type, size]) => block(type, await desktopIcon(size, 100 / 1024, 0.225)))))), DESKTOP);

// macOS colors this one itself, so only the shape counts: the head of the assistant
const template = svg('<rect x="1.75" y="2.25" width="12.5" height="11.5" rx="4" fill="none" stroke="#000" stroke-width="1.5"/><path d="M5 6h2v4H5ZM9 6h2v4H9Z"/>', 16, 16);
save("assets/trayTemplate.png", await png(template, 16), DESKTOP);
save("assets/trayTemplate@2x.png", await png(template, 32), DESKTOP);

save("assets/logo.svg", svg(logo, LOGO_WIDTH, 256), DESKTOP);
