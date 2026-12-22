// Copies the on-device text reader (tesseract.js) into public/ocr so the site serves it itself: My parlays reads bet
// screenshots in the browser, and nothing about them, the picture included, goes to another server. Loaded only when
// someone adds a screenshot. Browsers pick one of the three core files.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const req = createRequire(import.meta.url), out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr");
const dirOf = name => dirname(req.resolve(`${name}/package.json`));
mkdirSync(out, { recursive: true });
copyFileSync(join(dirOf("tesseract.js"), "dist", "worker.min.js"), join(out, "worker.min.js"));
for (const v of ["", "-simd", "-relaxedsimd"]) copyFileSync(join(dirOf("tesseract.js-core"), `tesseract-core${v}-lstm.wasm.js`), join(out, `tesseract-core${v}-lstm.wasm.js`));
copyFileSync(join(dirOf("@tesseract.js-data/eng"), "4.0.0_best_int", "eng.traineddata.gz"), join(out, "eng.traineddata.gz"));
console.log("[ocr] Text reader copied to public/ocr.");
