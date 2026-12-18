import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function login(page: Page, email = "ana@aurora.test") {
  await page.goto("/entrar");
  await page.getByLabel("E-mail", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-simulacao-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(email.startsWith("operacao") ? /\/plataforma$/ : /\/app$/);
}

test("saúde, páginas públicas e acesso anônimo", async ({ page, request }) => {
  const health = await request.get("/api/saude");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ ok: true, db: "ok" });
  for (const route of ["/", "/contato", "/privacidade", "/termos", "/login"]) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
  }
  for (const route of ["/admin", "/plataforma"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/entrar/);
  }
});

test("login rejeita senha errada e aceita a conta local", async ({ page }) => {
  await page.goto("/entrar");
  await page.getByLabel("E-mail", { exact: true }).fill("ana@aurora.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-incorreta-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator("#login-erro")).toContainText("E-mail ou senha incorretos");
  await login(page);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Ana");
});

test("consulta com fonte, grifo e PDF autorizado", async ({ page }) => {
  await login(page);
  await page.getByLabel("Sua pergunta").fill("Quais são as exclusões da cobertura de danos elétricos no residencial da Aurora?");
  await page.getByRole("button", { name: "Perguntar", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/consulta\//);
  await expect(page.getByRole("link", { name: /^Fonte 1:/ })).toBeVisible();
  await page.getByRole("link", { name: /^Fonte 1:/ }).click();
  await expect(page.locator("#trecho")).toBeVisible();
  const { docA } = JSON.parse(readFileSync("test-results/e2e-fixture.json", "utf8"));
  const pdf = await page.request.get(`/api/documentos/${docA.versionId}/arquivo`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("pergunta sem evidência não inventa resposta", async ({ page }) => {
  await login(page);
  await page.getByLabel("Sua pergunta").fill("Qual o prazo de portabilidade da previdência privada?");
  await page.getByRole("button", { name: "Perguntar", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/consulta\//);
  await expect(page.locator(".answer")).toContainText("Não encontrei");
  await expect(page.getByRole("link", { name: /^Fonte \d+:/ })).toHaveCount(0);
});

test("corretora B não acessa PDF ou biblioteca da A", async ({ page }) => {
  await login(page, "bia@cardeal.test");
  const { docA } = JSON.parse(readFileSync("test-results/e2e-fixture.json", "utf8"));
  const response = await page.request.get(`/api/documentos/${docA.versionId}/arquivo`);
  expect(response.status()).toBe(404);
  await page.goto("/app/biblioteca");
  await expect(page.getByRole("link", { name: /Vida Cardeal/ })).toBeVisible();
  await expect(page.getByText("Residencial Aurora (SIMULAÇÃO)", { exact: true })).toHaveCount(0);
});

test("administrador de corretora não acessa a plataforma", async ({ page }) => {
  await login(page);
  for (const route of ["/plataforma", "/plataforma/nova", "/plataforma/interessados"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/sem-permissao$/);
  }
});

test("operador cria corretora, reemite convite, suspende e reativa", async ({ page, browser }) => {
  await login(page, "operacao@apoia.test");
  await page.getByRole("link", { name: "Nova corretora", exact: true }).click();
  const run = uid();
  await page.getByLabel("Nome da corretora").fill(`Corretora E2E ${run} (SIMULAÇÃO)`);
  await page.getByLabel("E-mail do responsável").fill(`dono-${run}@e2e.test`);
  await page.getByRole("button", { name: "Criar corretora", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Corretora criada", exact: true })).toBeVisible();
  await expect(page.getByText("começa em modo teste")).toBeVisible();
  await expect(page.getByText("E-mail não configurado neste ambiente")).toBeVisible();
  const original = await page.locator("code").innerText();
  await page.getByRole("link", { name: "Ver corretoras", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: `Corretora E2E ${run} (SIMULAÇÃO)` });
  await expect(row.getByText("Não enviado · sem provedor", { exact: true })).toBeVisible();
  await row.getByText("Reenviar convite", { exact: true }).click();
  await row.getByRole("button", { name: "Enviar novo convite" }).click();
  await expect(row.getByRole("status")).toContainText("anterior deixou de valer");
  const renewed = await row.locator("code").innerText();
  expect(renewed).not.toBe(original);
  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(original);
  await expect(guestPage.getByRole("button", { name: "Criar acesso e entrar" })).toHaveCount(0);
  await guestPage.goto(renewed);
  await guestPage.getByLabel("Seu nome completo").fill("Dono (SIMULAÇÃO)");
  await guestPage.getByLabel("Crie uma senha", { exact: true }).fill("senha-simulacao-123");
  await guestPage.getByLabel("Confirme a senha").fill("senha-simulacao-123");
  await guestPage.getByRole("button", { name: "Criar acesso e entrar" }).click();
  await expect(guestPage).toHaveURL(/\/app\?bemvindo=1$/);
  await row.getByRole("button", { name: "Suspender", exact: true }).click();
  await expect(row.getByText("Suspensa", { exact: true })).toBeVisible();
  await guestPage.goto("http://localhost:3000/app");
  await expect(guestPage).toHaveURL(/\/sem-acesso$/);
  await row.getByRole("button", { name: "Reativar", exact: true }).click();
  await expect(row.getByText("Ativa", { exact: true })).toBeVisible();
  await guestPage.goto("http://localhost:3000/app");
  await expect(guestPage).toHaveURL(/\/app$/);
  await guest.close();
});

test("contato do site aparece no painel e pode ser qualificado", async ({ page }) => {
  const lead = `interessada-${uid()}@e2e.test`;
  await page.goto("/contato");
  await page.getByLabel("Seu nome", { exact: true }).fill("Interessada (SIMULAÇÃO)");
  await page.getByLabel("E-mail profissional").fill(lead);
  await page.getByRole("checkbox").check();
  // O formulário exige pelo menos 2,5 segundos de preenchimento humano.
  await page.waitForTimeout(2600);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Recebemos seu contato");
  await login(page, "operacao@apoia.test");
  await page.getByRole("link", { name: "Interessados", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: lead });
  await row.getByRole("combobox").selectOption("qualified");
  await row.getByRole("button", { name: "Salvar situação" }).click();
  await expect(row.getByRole("combobox")).toHaveValue("qualified");
});

test("PDF enviado pela administração é processado pelo worker", async ({ page }) => {
  await login(page);
  await page.goto("/admin/biblioteca?enviar=1");
  const run = uid();
  // Bytes únicos por execução (a biblioteca recusa arquivo idêntico, de propósito).
  const pdf = Buffer.concat([readFileSync("tests/fixtures/pdfs/atlantica-residencial-v2.pdf"), Buffer.from(`\n%e2e-${run}\n`)]);
  await page.getByLabel("Arquivo PDF").setInputFiles({ name: `atlantica-${run}.pdf`, mimeType: "application/pdf", buffer: pdf });
  await page.getByLabel("Título", { exact: true }).fill(`Upload E2E ${run} (SIMULAÇÃO)`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Enviar documento", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/biblioteca\//);
  execFileSync(process.execPath, ["--import", "tsx", "services/worker/index.ts", "--once"], { env: process.env, stdio: "pipe" });
  await page.reload();
  await expect(page.locator(".page-head")).toContainText("Pronto");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Upload E2E ${run} (SIMULAÇÃO)`);
});

async function uploadForm(page: Page, run: string) {
  const pdf = Buffer.concat([readFileSync("tests/fixtures/pdfs/atlantica-residencial-v2.pdf"), Buffer.from(`\n%e2e-${run}\n`)]);
  await page.getByLabel("Arquivo PDF").setInputFiles({ name: `escopo-${run}.pdf`, mimeType: "application/pdf", buffer: pdf });
  await page.getByLabel("Título", { exact: true }).fill(`Escopo ${run} (SIMULAÇÃO)`);
  await page.getByRole("checkbox").check();
}

test("Documentos mostram de qual corretora é a biblioteca e para onde vai o envio", async ({ page }) => {
  await login(page);
  await page.goto("/admin/biblioteca?enviar=1");
  await expect(page.getByTestId("org-scope")).toHaveText("Biblioteca da Corretora Aurora (SIMULAÇÃO). Só esta corretora vê estes documentos.");
  await expect(page.getByTestId("upload-destination")).toHaveText(/Enviando para\s*Corretora Aurora \(SIMULAÇÃO\)/);
  // Quem participa de uma corretora só vê o nome, sem seletor.
  await expect(page.getByRole("group", { name: "Trocar de corretora" })).toHaveCount(0);
  await page.goto("/app/biblioteca");
  await expect(page.getByTestId("org-scope")).toContainText("Biblioteca da Corretora Aurora (SIMULAÇÃO)");
});

test("implantador troca de corretora no cabeçalho e cada biblioteca fica separada", async ({ page }) => {
  await login(page, "imp@vera.test");
  await page.goto("/admin/biblioteca");
  await expect(page.getByTestId("org-scope")).toContainText("Corretora Aurora (SIMULAÇÃO)");
  await expect(page.getByRole("link", { name: "Residencial Aurora (SIMULAÇÃO)" })).toBeVisible();
  await expect(page.getByText("Vida Cardeal (SIMULAÇÃO)", { exact: true })).toHaveCount(0);

  // Troca num clique e continua em Documentos.
  await page.getByLabel(/^Corretora ativa: Corretora Aurora \(SIMULAÇÃO\)\. Trocar de corretora$/).click();
  await page.getByRole("button", { name: "Trocar para Corretora Cardeal (SIMULAÇÃO)" }).click();
  await expect(page).toHaveURL(/\/admin\/biblioteca$/);
  await expect(page.getByTestId("org-scope")).toContainText("Corretora Cardeal (SIMULAÇÃO)");
  await expect(page.getByRole("link", { name: "Vida Cardeal (SIMULAÇÃO)" })).toBeVisible();
  await expect(page.getByText("Residencial Aurora (SIMULAÇÃO)", { exact: true })).toHaveCount(0);

  // Envio vai para a corretora mostrada e não aparece na outra.
  const run = uid();
  await page.goto("/admin/biblioteca?enviar=1");
  await expect(page.getByTestId("upload-destination")).toContainText("Corretora Cardeal (SIMULAÇÃO)");
  await uploadForm(page, run);
  await page.getByRole("button", { name: "Enviar documento", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/biblioteca\//);
  await expect(page.getByText("Documento recebido na biblioteca da Corretora Cardeal (SIMULAÇÃO).", { exact: false })).toBeVisible();
  await expect(page.getByTestId("org-scope")).toHaveText("Documento da biblioteca da Corretora Cardeal (SIMULAÇÃO). Só esta corretora vê este documento.");

  await page.getByLabel(/^Corretora ativa: Corretora Cardeal \(SIMULAÇÃO\)\. Trocar de corretora$/).click();
  await page.getByRole("button", { name: "Trocar para Corretora Aurora (SIMULAÇÃO)" }).click();
  // Estava num documento da Cardeal: volta para a lista de Documentos da Aurora, nunca para o documento.
  await expect(page).toHaveURL(/\/admin\/biblioteca$/);
  await expect(page.getByText(`Escopo ${run} (SIMULAÇÃO)`, { exact: true })).toHaveCount(0);
});

test("envio é recusado se a corretora ativa mudou em outra aba", async ({ page, context }) => {
  await login(page, "imp@vera.test");
  await page.goto("/admin/biblioteca?enviar=1");
  const shown = (await page.getByTestId("upload-destination").innerText()).replace(/^Enviando para\s*/, "").trim();
  const other = shown.includes("Aurora") ? "Corretora Cardeal (SIMULAÇÃO)" : "Corretora Aurora (SIMULAÇÃO)";
  const run = uid();
  await uploadForm(page, run);

  const tab = await context.newPage();
  await tab.goto("/admin");
  await tab.getByLabel(/^Corretora ativa: .*Trocar de corretora$/).click();
  await tab.getByRole("button", { name: `Trocar para ${other}` }).click();
  await expect(tab).toHaveURL(/\/admin$/);

  await page.getByRole("button", { name: "Enviar documento", exact: true }).click();
  await expect(page.getByText("A corretora ativa mudou desde que esta página abriu")).toBeVisible();
  for (const org of [shown, other]) {
    await tab.goto("/admin/biblioteca");
    if (!(await tab.getByTestId("org-scope").innerText()).includes(org)) {
      await tab.getByLabel(/^Corretora ativa: .*Trocar de corretora$/).click();
      await tab.getByRole("button", { name: `Trocar para ${org}` }).click();
    }
    await expect(tab.getByTestId("org-scope")).toContainText(org);
    await expect(tab.getByText(`Escopo ${run} (SIMULAÇÃO)`, { exact: true })).toHaveCount(0);
  }
  await tab.close();
});

test("acessibilidade das telas públicas, consulta e plataforma", async ({ page }) => {
  const scan = async () => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations()
        .filter(animation => animation.effect instanceof KeyframeEffect
          && animation.effect.target instanceof Element
          && animation.effect.target.checkVisibility()
          && animation.effect.getComputedTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
    });
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations).toEqual([]);
  };
  for (const route of ["/", "/contato", "/entrar"]) { await page.goto(route); await scan(); }
  await login(page);
  await scan();
  await page.goto("/plataforma");
  await page.context().clearCookies();
  await login(page, "operacao@apoia.test");
  for (const route of ["/plataforma", "/plataforma/nova", "/plataforma/interessados"]) { await page.goto(route); await scan(); }
  // Biblioteca com faixa da corretora, destino do envio e seletor aberto.
  await page.context().clearCookies();
  await login(page, "imp@vera.test");
  await page.goto("/admin/biblioteca?enviar=1");
  await page.getByLabel(/^Corretora ativa: .*Trocar de corretora$/).click();
  await scan();
});


test("/admin encaminha operador para a administração central", async ({ page }) => {
  await login(page, "operacao@apoia.test");
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/plataforma$/);
  await expect(page.getByRole("heading", { name: "Corretoras", exact: true })).toBeVisible();
});

// Por último: deixa o operador como membro da Aurora (muda o destino de /admin).
test("operador vê os PDFs de cada corretora e entra na biblioteca dela", async ({ page }) => {
  await login(page, "operacao@apoia.test");
  await page.goto("/plataforma");
  await page.getByRole("link", { name: "Corretora Aurora (SIMULAÇÃO)" }).first().click();
  await expect(page).toHaveURL(/\/plataforma\/corretoras\//);
  const pdfs = page.getByRole("table", { name: "PDFs da corretora Corretora Aurora (SIMULAÇÃO)" });
  await expect(pdfs).toBeVisible();
  await expect(pdfs.getByText("Residencial Aurora (SIMULAÇÃO)", { exact: true })).toBeVisible();
  await expect(pdfs.getByText("Vida Cardeal (SIMULAÇÃO)", { exact: true })).toHaveCount(0);
  // Só cadastro: nenhum link para abrir ou baixar o PDF a partir do painel.
  await expect(pdfs.getByRole("link")).toHaveCount(0);

  await page.getByRole("button", { name: "Entrar nesta corretora" }).click();
  await expect(page).toHaveURL(/\/admin\/biblioteca$/);
  await expect(page.getByTestId("org-scope")).toContainText("Corretora Aurora (SIMULAÇÃO)");
  await expect(page.getByRole("link", { name: "Residencial Aurora (SIMULAÇÃO)" })).toBeVisible();
});

test("site permite o microfone para o ditado (só no próprio site)", async ({ request }) => {
  const res = await request.get("/entrar");
  const policy = res.headers()["permissions-policy"] ?? "";
  expect(policy).toContain("microphone=(self)");
  expect(policy).toContain("camera=()");
});

test("ditado mostra o texto enquanto a pessoa fala e troca pela versão final", async ({ page }) => {
  // Reconhecimento de voz simulado: um resultado parcial e depois o final.
  await page.addInitScript(() => {
    class FakeRecognition {
      lang = ""; continuous = false; interimResults = false;
      onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null;
      start() {
        const partial = Object.assign([{ transcript: "tem carência" }], { isFinal: false });
        const final = Object.assign([{ transcript: "tem carência para roubo" }], { isFinal: true });
        setTimeout(() => this.onresult?.({ results: [partial] }), 300);
        setTimeout(() => { this.onresult?.({ results: [final] }); this.onend?.(); }, 1500);
      }
      stop() { this.onend?.(); }
      abort() {}
    }
    const w = window as unknown as { SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
  });
  await login(page);
  const field = page.locator("#pergunta");
  await field.fill("Residencial:");
  await page.getByRole("button", { name: "Ditar pergunta" }).click();
  await expect(field).toHaveValue("Residencial: tem carência");
  await expect(field).toHaveValue("Residencial: tem carência para roubo");
  await expect(page.getByText("Revise a transcrição antes de enviar.")).toBeVisible();
});
