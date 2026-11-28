// SVG -> PNG for the badge, so it shows in email apps (Gmail and Outlook drop SVG images).
// Uses the vendored resvg WebAssembly build and three subset Inter weights, so the result
// is the same on any machine and needs no npm install.
const fs = require("fs");
const path = require("path");
const { initWasm, Resvg } = require("./resvg/index.js");

const FONT_FILES = ["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf"];
let ready = null;
let fonts = null;

function init() {
  if (!ready) {
    ready = initWasm(fs.readFileSync(path.join(__dirname, "resvg", "index_bg.wasm"))).then(() => {
      fonts = FONT_FILES.map((f) => new Uint8Array(fs.readFileSync(path.join(__dirname, "fonts", f))));
    });
    ready.catch(() => { ready = null; });
  }
  return ready;
}

// scale 2 gives a 600x144 image for the 300x72 badge, which stays sharp on high-density screens.
async function svgToPng(svg, scale = 2) {
  await init();
  const r = new Resvg(svg, {
    fitTo: { mode: "zoom", value: scale },
    font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Inter", sansSerifFamily: "Inter" },
  });
  const img = r.render();
  const png = Buffer.from(img.asPng());
  img.free();
  r.free();
  return png;
}

module.exports = { svgToPng };
