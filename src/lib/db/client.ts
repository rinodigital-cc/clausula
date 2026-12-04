import postgres from "postgres";
import { isSession, InvalidSessionError, type Session } from "@/lib/auth/session";

type Pool = ReturnType<typeof postgres>;
type QueryRows<T extends readonly unknown[] = readonly Record<string, unknown>[]> = T & { count: number };
export type SqlClient = {
  <T extends readonly unknown[] = readonly Record<string, unknown>[]>(strings: TemplateStringsArray, ...values: unknown[]): Promise<QueryRows<T>>;
  begin<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
};
export type TenantSql = SqlClient;
export type PrivilegedSql = SqlClient;

const pools = new Map<string, Pool>();

/**
 * Limpa erros comuns de colar a URL no painel (aspas, espaços, quebra de
 * linha, "NOME=" na frente). Não altera uma URL já correta.
 */
export function normalizeDbUrl(raw: string): string {
  let v = raw.trim();
  v = v.replace(/^[A-Z_]+\s*=\s*/, "");
  v = v.replace(/^["'`]+|["'`]+$/g, "").trim();
  return v.replace(/\s+/g, "");
}

/** Diagnóstico SEM expor valores: diz só o que há de errado no formato. */
export function dbUrlProblem(raw: string | undefined): string | null {
  if (!raw) return "ausente";
  const v = normalizeDbUrl(raw);
  if (!/^postgres(ql)?:\/\//.test(v)) return "nao_comeca_com_postgres";
  if (/\[|\]|YOUR-PASSWORD/i.test(v)) return "senha_de_exemplo_no_lugar_da_real";
  try {
    const u = new URL(v);
    if (!u.username || !u.password) return "sem_usuario_ou_senha";
    if (!u.hostname.includes("pooler.supabase.com") && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return "host_inesperado";
    return null;
  } catch {
    return "url_invalida";
  }
}

function pool(envVar: string, max: number): Pool {
  const existing = pools.get(envVar);
  if (existing) return existing;
  const raw = process.env[envVar];
  if (!raw) throw new Error(`${envVar} não definida`);
  const url = normalizeDbUrl(raw);
  const p = postgres(url, {
    max: process.env.VERCEL ? 1 : max,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    onnotice: () => {},
  });
  pools.set(envVar, p);
  return p;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

function directClient(envVar: string, max: number): SqlClient {
  const p = pool(envVar, max);
  return p as unknown as SqlClient;
}

function normalizeParam(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(value)) return value.toString("base64");
  if (Array.isArray(value)) return value.map(normalizeParam);
  return value;
}

function revive(value: unknown): unknown {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, revive(v)]));
  }
  return value;
}

function compile(strings: TemplateStringsArray, values: unknown[]) {
  let sql = strings[0] ?? "";
  for (let i = 0; i < values.length; i++) sql += `$${i + 1}${strings[i + 1] ?? ""}`;
  return { sql, params: values.map(normalizeParam) };
}

type RemoteKind = "tenant" | "bootstrap" | "platform" | "public" | "worker";

export async function vercelOidcToken(): Promise<string> {
  try {
    const { headers } = await import("next/headers");
    const token = (await headers()).get("x-vercel-oidc-token");
    if (token) return token;
  } catch {}
  const file = process.env.VERCEL_OIDC_TOKEN_FILE;
  if (file) {
    try {
      const { readFile } = await import("node:fs/promises");
      const token = (await readFile(file, "utf8")).trim();
      if (token) return token;
    } catch {}
  }
  return process.env.VERCEL_OIDC_TOKEN ?? "";
}

function remoteClient(kind: RemoteKind, context?: { orgId?: string; userId?: string }): SqlClient {
  const endpoint = (process.env.SUPABASE_URL ?? process.env.SUPABASE_AUTH_URL ?? "").replace(/\/$/, "") + "/functions/v1/db-gateway";

  const tagged = (async <T extends readonly unknown[] = readonly Record<string, unknown>[]>(
    strings: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<QueryRows<T>> => {
    if (!endpoint.startsWith("https://")) throw new Error("SUPABASE_URL não definida");
    const token = await vercelOidcToken();
    if (!token) throw new Error("OIDC da Vercel não disponível");
    const body = compile(strings, values);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ kind, ...context, ...body }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null) as { ok?: boolean; rows?: unknown[]; count?: number; error?: string } | null;
    if (!response.ok || !payload?.ok || !Array.isArray(payload.rows)) {
      throw new Error(`DB Gateway indisponível (${response.status}:${payload?.error ?? "unknown"})`);
    }
    const rows = payload.rows.map(revive) as unknown as T & { count: number };
    Object.defineProperty(rows, "count", { value: payload.count ?? rows.length, enumerable: false });
    return rows;
  }) as SqlClient;

  // ATENÇÃO: pelo gateway HTTP, begin() NÃO é transação (cada comando é uma
  // requisição). Fica registrado para que a homologação migre às conexões diretas.
  tagged.begin = async <T>(fn: (tx: SqlClient) => Promise<T>) => {
    console.warn(JSON.stringify({ event: "db_gateway_non_atomic_transaction", kind }));
    return fn(tagged);
  };
  return tagged;
}

/**
 * Modo "runtime": UMA credencial de login (NOINHERIT, sem privilégio próprio)
 * que é membro dos cinco papéis app_*. Cada comando roda numa transação real
 * que primeiro assume o papel certo (SET LOCAL ROLE) — a mesma semântica do
 * DB Gateway, mas direto no pooler do Supabase em São Paulo e com begin()
 * atômico. Variável: DATABASE_URL_RUNTIME.
 */
const ROLE_OF: Record<RemoteKind, string> = {
  tenant: "app_user",
  bootstrap: "app_bootstrap",
  platform: "app_platform",
  public: "app_public",
  worker: "app_worker",
};

type Ctx = { orgId?: string; userId?: string };

async function enter(tx: SqlClient, kind: RemoteKind, context?: Ctx): Promise<void> {
  // set_config('role', ...) equivale a SET LOCAL ROLE e aceita parâmetro;
  // os três ajustes vão num único comando (uma ida ao banco).
  await tx`SELECT set_config('role', ${ROLE_OF[kind]}, true),
                  set_config('app.current_org', ${context?.orgId ?? ""}, true),
                  set_config('app.current_user', ${context?.userId ?? ""}, true)`;
}

export function runtimeEnabled(): boolean {
  return !!process.env.DATABASE_URL_RUNTIME;
}

function runtimeClient(kind: RemoteKind, context?: Ctx): SqlClient {
  const p = pool("DATABASE_URL_RUNTIME", 10);
  const tagged = (async (strings: TemplateStringsArray, ...values: unknown[]) =>
    p.begin(async (raw) => {
      const tx = raw as unknown as SqlClient;
      await enter(tx, kind, context);
      return tx(strings, ...values);
    })) as unknown as SqlClient;
  tagged.begin = <T>(fn: (tx: SqlClient) => Promise<T>) =>
    p.begin(async (raw) => {
      const tx = raw as unknown as SqlClient;
      await enter(tx, kind, context);
      return fn(tx);
    }) as Promise<T>;
  return tagged;
}

function client(envVar: string, max: number, kind: RemoteKind, context?: Ctx): SqlClient {
  if (runtimeEnabled()) return runtimeClient(kind, context);
  if (process.env[envVar]) return directClient(envVar, max);
  return remoteClient(kind, context);
}

/** Modo de acesso ao banco, para diagnóstico (nunca expõe valores). */
export function dbMode(): "direto" | "runtime" | "gateway" | "misto" {
  if (runtimeEnabled()) return "runtime";
  const vars = ["DATABASE_URL", "BOOTSTRAP_DATABASE_URL", "PLATFORM_DATABASE_URL", "WORKER_DATABASE_URL", "PUBLIC_DATABASE_URL"];
  const n = vars.filter((v) => !!process.env[v]).length;
  if (n === vars.length) return "direto";
  if (n === 0) return "gateway";
  return "misto";
}

export async function withTenant<T>(session: Session, fn: (tx: TenantSql) => Promise<T>): Promise<T> {
  if (!isSession(session)) throw new InvalidSessionError();
  if (!isUuid(session.orgId)) throw new Error("orgId inválido");
  if (!isUuid(session.userId)) throw new Error("userId inválido");

  if (runtimeEnabled()) {
    return runtimeClient("tenant", { orgId: session.orgId, userId: session.userId }).begin(fn);
  }
  if (process.env.DATABASE_URL) {
    return pool("DATABASE_URL", 10).begin(async (tx) => {
      await tx`SELECT set_config('app.current_org', ${session.orgId}, true)`;
      await tx`SELECT set_config('app.current_user', ${session.userId}, true)`;
      return fn(tx as unknown as TenantSql);
    }) as Promise<T>;
  }
  return fn(remoteClient("tenant", { orgId: session.orgId, userId: session.userId }));
}

export async function withBootstrap<T>(reason: string, fn: (db: PrivilegedSql) => Promise<T>): Promise<T> {
  logPrivileged("bootstrap", reason);
  return fn(client("BOOTSTRAP_DATABASE_URL", 4, "bootstrap"));
}

export async function withPlatform<T>(reason: string, fn: (db: PrivilegedSql) => Promise<T>): Promise<T> {
  logPrivileged("platform", reason);
  return fn(client("PLATFORM_DATABASE_URL", 3, "platform"));
}

export async function withPublic<T>(fn: (db: PrivilegedSql) => Promise<T>): Promise<T> {
  return fn(client("PUBLIC_DATABASE_URL", 2, "public"));
}

export function workerPool(): SqlClient {
  return client("WORKER_DATABASE_URL", 3, "worker");
}

export async function withWorkerTenant<T>(orgId: string, fn: (db: SqlClient) => Promise<T>): Promise<T> {
  if (!isUuid(orgId)) throw new Error("orgId inválido");
  if (runtimeEnabled()) return runtimeClient("worker", { orgId }).begin(fn);
  if (process.env.WORKER_DATABASE_URL) {
    return pool("WORKER_DATABASE_URL", 3).begin(async (tx) => {
      await tx`SELECT set_config('app.current_org', ${orgId}, true)`;
      return fn(tx as unknown as SqlClient);
    }) as Promise<T>;
  }
  return fn(remoteClient("worker", { orgId }));
}

function logPrivileged(kind: string, reason: string) {
  if (process.env.NODE_ENV === "test") return;
  console.info(JSON.stringify({ level: "info", event: "privileged_db_access", kind, reason }));
}

export async function closePools(): Promise<void> {
  await Promise.all([...pools.values()].map((p) => p.end({ timeout: 5 })));
  pools.clear();
}
