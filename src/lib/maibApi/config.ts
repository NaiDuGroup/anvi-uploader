/**
 * MAIB Business API settings from the server environment (see `.env.example`).
 * Use: account lists and statements; since bookkeeping stage 4 also ordinary
 * MDL transfers to suppliers that wait for the owner's signature in maib business.
 *
 * `MAIB_API_ENV=mock` + `MAIB_API_MOCK_URL=http://127.0.0.1:<port>` sends every
 * call to a local fake bank (screenshots / manual checks on a developer's
 * machine). Only loopback URLs are accepted; anything else → not configured.
 */

export type MaibApiEnvName = "production" | "test" | "mock";

export interface MaibApiConfig {
  clientId: string;
  clientSecret: string;
  env: MaibApiEnvName;
  ssoBase: string;
  apiBase: string;
  /** `UseActualTransactionDate`: "Y" = calendar date, "N" = bank operational date. */
  actualDate: "Y" | "N";
}

/** `http://127.0.0.1:4010/` → `http://127.0.0.1:4010`; null unless http(s) on a loopback host. */
export function loopbackBase(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

const HOSTS: Record<"production" | "test", { sso: string; api: string }> = {
  production: {
    sso: "https://business-sso.maib.md",
    api: "https://business-api.maib.md",
  },
  test: {
    sso: "https://test-business-sso.maib.md",
    api: "https://test-bb-transfers-gateway.maib.md",
  },
};

type Env = Record<string, string | undefined>;

export function getMaibApiConfig(env: Env = process.env): MaibApiConfig | null {
  const clientId = env.MAIB_API_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.MAIB_API_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) return null;
  const rawEnv = env.MAIB_API_ENV?.trim().toLowerCase();
  const actualDate = env.MAIB_API_ACTUAL_DATE?.trim().toUpperCase() === "Y" ? "Y" : "N";
  if (rawEnv === "mock") {
    const base = loopbackBase(env.MAIB_API_MOCK_URL);
    if (!base) return null;
    return { clientId, clientSecret, env: "mock", ssoBase: base, apiBase: base, actualDate };
  }
  const envName: "production" | "test" = rawEnv === "test" ? "test" : "production";
  return {
    clientId,
    clientSecret,
    env: envName,
    ssoBase: HOSTS[envName].sso,
    apiBase: HOSTS[envName].api,
    actualDate,
  };
}

export function isMaibApiConfigured(env: Env = process.env): boolean {
  return getMaibApiConfig(env) !== null;
}

/** Daily cron import is on only when keys are set AND MAIB_API_AUTO_IMPORT=1. */
export function isMaibAutoImportEnabled(env: Env = process.env): boolean {
  return isMaibApiConfigured(env) && env.MAIB_API_AUTO_IMPORT?.trim() === "1";
}
