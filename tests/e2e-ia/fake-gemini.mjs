// Gemini de mentira para o teste de ponta a ponta: lê os trechos que a Vera
// mandou e devolve uma resposta estruturada citando o texto LITERAL deles.
import http from "node:http";

const port = Number(process.env.FAKE_GEMINI_PORT ?? 3999);
http.createServer((req, res) => {
  if (req.url === "/saude") { res.end("ok"); return; }
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    const prompt = body?.contents?.[0]?.parts?.[0]?.text ?? "";
    const okKey = req.headers["x-goog-api-key"] === "chave-e2e";
    if (!okKey || /key=/.test(req.url)) { res.writeHead(401); res.end(JSON.stringify({ error: { message: "chave" } })); return; }
    const blocks = [...prompt.matchAll(/<(trecho_[0-9a-f]+) id="([^"]+)"[^>]*tipo="([^"]+)">\n([\s\S]*?)\n<\/\1>/g)].map((m) => ({ id: m[2], kind: m[3], content: m[4] }));
    const quote = (t) => t.replace(/\s+/g, " ").trim().split(" ").slice(0, 9).join(" ");
    const history = prompt.includes("<historico>");
    const claims = [];
    if (blocks[0]) claims.push({ kind: "answer", secao: "coberturas", evidencia: "expresso", text: "O documento trata diretamente deste ponto.", chunk_id: blocks[0].id, quote: quote(blocks[0].content) });
    if (blocks[1]) claims.push({ kind: "detail", secao: "entendendo", evidencia: "interpretacao", text: "Na leitura conjunta das cláusulas, a condição depende do que foi contratado.", chunk_id: blocks[1].id, quote: quote(blocks[1].content) });
    claims.push({ kind: "detail", secao: "proceder", evidencia: "confirmar_apolice", text: "Confirme na apólice do cliente se a cobertura foi contratada e o limite.", chunk_id: "", quote: "" });
    const out = blocks.length
      ? { status: "answered", summary: history ? "Considerando a pergunta anterior, sim, com a condição de contratação." : "Sim, com a condição de contratação da cobertura.", claims }
      : { status: "not_found", summary: "", claims: [], suggested_rephrase: "Cite o nome da cobertura." };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 200 } }));
  });
}).listen(port, () => console.log(`fake gemini em ${port}`));
