// Reads the text in a bet screenshot, in this browser. The reader (tesseract.js, about 7 MB the first time) is served by
// this site from /ocr (scripts/copy-ocr.mjs) and loads only when someone picks a picture. The picture is never uploaded.
import { mergeShots, parseShot, type Shot } from "@/lib/bet-shot";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** Phone screenshots are read at about 1,200 px wide: smaller ones are enlarged, huge ones shrunk. */
async function toCanvas(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(3, Math.max(1000, Math.min(1400, img.naturalWidth)) / img.naturalWidth), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext("2d");
    if (!g) throw new Error("no canvas");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

export async function readShots(files: File[], onProgress: (share: number) => void): Promise<Shot> {
  const { createWorker, PSM } = await import("tesseract.js");
  const root = `${window.location.origin}${BASE}/ocr`;
  let i = 0;
  const worker = await createWorker("eng", 1, {
    workerPath: `${root}/worker.min.js`, corePath: root, langPath: root, workerBlobURL: false, gzip: true,
    logger: m => { if (m.status === "recognizing text") onProgress((i + m.progress) / files.length); },
  });
  try {
    // One uniform block keeps each leg's name and its price on the same line.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const shots: Shot[] = [];
    for (; i < files.length; i++) shots.push(parseShot((await worker.recognize(await toCanvas(files[i]))).data.text));
    return mergeShots(shots);
  } finally { await worker.terminate(); }
}
