/**
 * MAIB Business API settings from the server environment (see `.env.example`).
 * Read-only use: this app only pulls account lists and statements.
 */

export type MaibApiEnvName = "production" | "test";

export interface MaibApiConfig {
  clientId: string;
  clientSecret: string;
  env: MaibApiEnvName;
  ssoBase: string;
  apiBase: string;
  /** `UseActualTransactionDate`: "Y" = calendar date, "N" = bank operational date. */
  actualDate: "Y" | "N";
}

const HOSTS: Record<MaibApiEnvName, { sso: string; api: string }> = {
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
  const envName: MaibApiEnvName =
    env.MAIB_API_ENV?.trim().toLowerCase() === "test" ? "test" : "production";
  const actualDate = env.MAIB_API_ACTUAL_DATE?.trim().toUpperCase() === "Y" ? "Y" : "N";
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
