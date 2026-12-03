// Copia os PDFs originais para uma pasta (somente leitura na origem).
// Uso: node storage-export.mjs <destino>  → imprime a quantidade de arquivos.
// local: copia STORAGE_DIR. supabase: lista o bucket pela API e baixa cada objeto.
import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const dest = process.argv[2];
if (!dest) throw new Error("destino obrigatório");
const KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/;

async function local() {
  const root = path.resolve(process.env.STORAGE_DIR ?? "./storage");
  let n = 0;
  for (const org of await readdir(root, { withFileTypes: true })) {
    if (!org.isDirectory()) continue;
    for (const f of await readdir(path.join(root, org.name))) {
      const key = `${org.name}/${f}`;
      if (!KEY.test(key)) continue;
      await mkdir(path.join(dest, org.name), { recursive: true });
      await cp(path.join(root, key), path.join(dest, key));
      n++;
    }
  }
  return n;
}

async function supabase() {
  const base = (process.env.SUPABASE_URL ?? "").replace(/\/$/, "");
  const key = process.env.SUPABASE_STORAGE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET;
  if (!base.startsWith("https://") || !key || !bucket) throw new Error("Storage Supabase não configurado");
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  const list = async (prefix) => {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await fetch(`${base}/storage/v1/object/list/${bucket}`, {
        method: "POST", headers: { ...h, "content-type": "application/json" },
        body: JSON.stringify({ prefix, limit: 1000, offset }),
      });
      if (!r.ok) throw new Error(`listagem falhou: HTTP ${r.status}`);
      const page = await r.json();
      all.push(...page);
      if (page.length < 1000) return all;
    }
  };
  let n = 0;
  for (const org of await list("")) {
    if (org.id) continue; // pastas não têm id
    for (const obj of await list(org.name)) {
      const k = `${org.name}/${obj.name}`;
      if (!KEY.test(k)) continue;
      const r = await fetch(`${base}/storage/v1/object/authenticated/${bucket}/${k}`, { headers: h });
      if (!r.ok) throw new Error(`download falhou: HTTP ${r.status}`);
      await mkdir(path.join(dest, org.name), { recursive: true });
      await writeFile(path.join(dest, k), Buffer.from(await r.arrayBuffer()));
      n++;
    }
  }
  return n;
}

const driver = process.env.STORAGE_DRIVER;
const n = driver === "supabase" ? await supabase() : await local();
process.stdout.write(String(n));
