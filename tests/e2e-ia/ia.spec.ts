import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/entrar");
  await page.getByLabel("E-mail", { exact: true }).fill("ana@aurora.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-simulacao-123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test("saúde informa IA generativa pelo Gemini", async ({ request }) => {
  const h = await (await request.get("/api/saude")).json();
  expect(h).toMatchObject({ ok: true, ia: "generativa", ia_provedor: "gemini" });
});

test("resposta interpretada em seções, com fonte, pendência e pergunta de continuação com contexto", async ({ page }) => {
  await login(page);
  await page.getByLabel("Sua pergunta").fill("Quais são as exclusões da cobertura de danos elétricos no residencial da Aurora?");
  await page.getByRole("button", { name: "Perguntar", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/consulta\//);
  await expect(page.getByText(/Resposta da IA, com base em/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Coberturas e exclusões" }).first()).toBeVisible();
  await expect(page.getByText("Confira antes de responder ao cliente").first()).toBeVisible();
  await expect(page.getByText(/No documento/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^No documento: .*Ver fonte 1/ }).first()).toBeVisible();

  // Continuação: a pergunta curta precisa chegar ao modelo com o histórico.
  const followUp = page.getByPlaceholder(/Pergunte mais um detalhe/);
  await followUp.fill("E se for por queda de raio?");
  await followUp.press("Enter");
  await expect(page.getByText("Considerando a pergunta anterior").first()).toBeVisible({ timeout: 20_000 });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByText("Considerando a pergunta anterior").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/e2e-ia/resposta-ia.png" });
});
