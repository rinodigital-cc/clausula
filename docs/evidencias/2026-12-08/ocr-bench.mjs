import { createWorker } from "tesseract.js";
import { readFileSync, readdirSync } from "node:fs";
const dir = "/tmp/ocrbench";
const files = readdirSync(dir).filter(f => f.startsWith("scan-")).sort();
const t0 = Date.now();
const worker = await createWorker("por", 1, { langPath: dir + "/node_modules/@tesseract.js-data/por/4.0.0", gzip: true, cachePath: "/tmp/ocrbench/cache" });
const tInit = Date.now() - t0;
let all = "";
const per = [];
for (const f of files) {
  const s = Date.now();
  const { data } = await worker.recognize(readFileSync(`${dir}/${f}`));
  per.push({ f, ms: Date.now() - s, conf: Math.round(data.confidence) });
  all += data.text + "\n";
}
await worker.terminate();
const norm = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
const ref = new Set(norm(readFileSync(dir + "/ref.txt", "utf8")));
const got = norm(all);
const hit = got.filter(w => ref.has(w)).length;
console.log(JSON.stringify({ init_ms: tInit, pages: per, precisao_palavras: +(hit / got.length).toFixed(3), cobertura_vocab: +(new Set(got.filter(w => ref.has(w))).size / ref.size).toFixed(3), rss_mb: Math.round(process.memoryUsage().rss / 1e6) }, null, 1));
