import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMaibApiConfig, isMaibApiConfigured, isMaibAutoImportEnabled, type MaibApiConfig } from "./config";
import {
  buildStatementRequestXml,
  fetchMaibStatements,
  getMaibAccessToken,
  listMaibAccounts,
  MAIB_ALLOWED_API_PATHS,
  parseMaibAccounts,
  pickStatementAccounts,
  planStatementRequests,
  postMaibXml,
  postMaibXmlOnce,
  resetMaibTokenCache,
  type MaibApiPath,
} from "./client";
import { MaibApiError, maibErrorTextRu } from "./errors";
import { parseXml } from "./xml";

const CONFIG: MaibApiConfig = getMaibApiConfig({
  MAIB_API_CLIENT_ID: "client-1",
  MAIB_API_CLIENT_SECRET: "secret-1",
})!;

function res(status: number, body: string): Response {
  return new Response(body, { status });
}
const TOKEN_OK = () => res(200, JSON.stringify({ access_token: "tok-A", token_type: "Bearer", expires_in: 7199 }));

type Call = { url: string; init: RequestInit };

function mockFetch(handler: (call: Call, index: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return handler(call, calls.length - 1);
  });
  return { fetchImpl: fn as unknown as typeof fetch, calls };
}

beforeEach(() => {
  resetMaibTokenCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("config", () => {
  it("needs both keys; production hosts by default; test hosts on MAIB_API_ENV=test", () => {
    expect(getMaibApiConfig({})).toBeNull();
    expect(isMaibApiConfigured({ MAIB_API_CLIENT_ID: "a" })).toBe(false);
    expect(CONFIG.env).toBe("production");
    expect(CONFIG.ssoBase).toBe("https://business-sso.maib.md");
    expect(CONFIG.apiBase).toBe("https://business-api.maib.md");
    expect(CONFIG.actualDate).toBe("N");
    const test = getMaibApiConfig({ MAIB_API_CLIENT_ID: "a", MAIB_API_CLIENT_SECRET: "b", MAIB_API_ENV: "test", MAIB_API_ACTUAL_DATE: "y" })!;
    expect(test.ssoBase).toBe("https://test-business-sso.maib.md");
    expect(test.apiBase).toBe("https://test-bb-transfers-gateway.maib.md");
    expect(test.actualDate).toBe("Y");
    // Local fake bank: loopback only.
    const mock = getMaibApiConfig({ MAIB_API_CLIENT_ID: "a", MAIB_API_CLIENT_SECRET: "b", MAIB_API_ENV: "mock", MAIB_API_MOCK_URL: "http://127.0.0.1:4010/" })!;
    expect(mock.apiBase).toBe("http://127.0.0.1:4010");
    expect(mock.ssoBase).toBe("http://127.0.0.1:4010");
    for (const url of ["https://business-api.maib.md", "http://10.0.0.5:4010", "", "ftp://127.0.0.1"]) {
      expect(getMaibApiConfig({ MAIB_API_CLIENT_ID: "a", MAIB_API_CLIENT_SECRET: "b", MAIB_API_ENV: "mock", MAIB_API_MOCK_URL: url })).toBeNull();
    }
  });

  it("auto import needs keys AND MAIB_API_AUTO_IMPORT=1", () => {
    expect(isMaibAutoImportEnabled({ MAIB_API_AUTO_IMPORT: "1" })).toBe(false);
    expect(isMaibAutoImportEnabled({ MAIB_API_CLIENT_ID: "a", MAIB_API_CLIENT_SECRET: "b" })).toBe(false);
    expect(isMaibAutoImportEnabled({ MAIB_API_CLIENT_ID: "a", MAIB_API_CLIENT_SECRET: "b", MAIB_API_AUTO_IMPORT: "1" })).toBe(true);
  });
});

describe("planStatementRequests", () => {
  const acc = (n: number) => ({ number: String(n), group: "Operational" as const });

  it("31 calendar days inclusive fit one request; 32 need two", () => {
    expect(planStatementRequests([acc(1)], "2026-03-10", "2026-04-09")).toEqual([
      { accounts: [acc(1)], from: "2026-03-10", to: "2026-04-09" },
    ]);
    expect(planStatementRequests([acc(1)], "2026-03-10", "2026-04-10")).toEqual([
      { accounts: [acc(1)], from: "2026-03-10", to: "2026-04-09" },
      { accounts: [acc(1)], from: "2026-04-10", to: "2026-04-10" },
    ]);
  });

  it("a single day is one window", () => {
    expect(planStatementRequests([acc(1)], "2026-12-24", "2026-12-24")).toHaveLength(1);
  });

  it("no window is longer than 31 days, windows touch without gaps", () => {
    const plans = planStatementRequests([acc(1)], "2026-01-01", "2026-12-31");
    let expected = "2026-01-01";
    for (const p of plans) {
      expect(p.from).toBe(expected);
      const days = (Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 + 1;
      expect(days).toBeLessThanOrEqual(31);
      expected = new Date(Date.parse(p.to) + 86_400_000).toISOString().slice(0, 10);
    }
    expect(plans.at(-1)!.to).toBe("2026-12-31");
  });

  it("at most 5 accounts per request", () => {
    const accounts = [1, 2, 3, 4, 5, 6, 7].map(acc);
    const plans = planStatementRequests(accounts, "2026-12-01", "2026-12-07");
    expect(plans.map((p) => p.accounts.length)).toEqual([5, 2]);
    const long = planStatementRequests(accounts, "2026-11-01", "2026-12-07");
    expect(long).toHaveLength(4);
    expect(long.every((p) => p.accounts.length <= 5)).toBe(true);
  });

  it("rejects reversed or malformed periods; no accounts → no requests", () => {
    expect(() => planStatementRequests([acc(1)], "2026-12-02", "2026-12-01")).toThrow();
    expect(() => planStatementRequests([acc(1)], "20261201", "2026-12-01")).toThrow();
    expect(planStatementRequests([], "2026-12-01", "2026-12-02")).toEqual([]);
  });
});

describe("buildStatementRequestXml", () => {
  it("groups accounts, yyyyMMdd dates, UseActualTransactionDate", () => {
    const xml = buildStatementRequestXml(
      {
        accounts: [
          { number: "22511396107", group: "Operational" },
          { number: "22586568012", group: "Card" },
        ],
        from: "2026-11-01",
        to: "2026-11-30",
      },
      "N",
    );
    expect(xml).toBe(
      "<root><Operational><Account>22511396107</Account></Operational><Card><Account>22586568012</Account></Card><Date><From>20261101</From><To>20261130</To></Date><UseActualTransactionDate>N</UseActualTransactionDate></root>",
    );
  });
});

describe("accounts", () => {
  const XML = `<root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
    <Operational>
      <Account value="22516850000"><Name>Cont curent</Name><IbanCode>MD11AG000000022516850000</IbanCode><Currency>MDL</Currency><Status>ACTIVE</Status></Account>
      <Account value="22516850001"><Name/><IbanCode>MD11AG000000022516850001</IbanCode><Currency>EUR</Currency><Status>ACTIVE</Status></Account>
      <Account value="22516850002"><Currency>MDL</Currency><Status>CLOSED</Status></Account>
    </Operational>
    <Loan><Account value="333"><Currency>MDL</Currency><Status>ACTIVE</Status></Account></Loan>
    <Card><Account value="22586568000"><Name/><Currency>MDL</Currency><Status>ACTIVE</Status><Pan>0000</Pan></Account></Card>
  </root>`;

  it("parses all groups and picks MDL current + card accounts, skipping closed", () => {
    const all = parseMaibAccounts(parseXml(XML));
    expect(all).toHaveLength(5);
    expect(all[0]).toMatchObject({ number: "22516850000", group: "Operational", iban: "MD11AG000000022516850000", currency: "MDL", status: "ACTIVE" });
    expect(all.find((a) => a.group === "Card")).toMatchObject({ number: "22586568000", pan: "0000" });
    expect(pickStatementAccounts(all).map((a) => a.number)).toEqual(["22516850000", "22586568000"]);
  });

  it("'No Accounts exist.' → empty list", async () => {
    const { fetchImpl } = mockFetch((_, i) => (i === 0 ? TOKEN_OK() : res(200, "<root><Message>No Accounts exist.</Message></root>")));
    expect(await listMaibAccounts({ config: CONFIG, fetchImpl })).toEqual([]);
  });
});

describe("token", () => {
  it("posts client credentials as a form and reuses the token until 60 s before expiry", async () => {
    let now = 1_000_000;
    const { fetchImpl, calls } = mockFetch((_, i) =>
      res(200, JSON.stringify({ access_token: `tok-${i}`, token_type: "Bearer", expires_in: 7199 })),
    );
    const opts = { config: CONFIG, fetchImpl, now: () => now };
    expect(await getMaibAccessToken(opts)).toBe("tok-0");
    expect(calls[0]!.url).toBe("https://business-sso.maib.md/connect/token");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>)["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const form = new URLSearchParams(String(calls[0]!.init.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "client_credentials",
      client_id: "client-1",
      client_secret: "secret-1",
      scope: "payments_gateway",
    });

    now += (7199 - 61) * 1000;
    expect(await getMaibAccessToken(opts)).toBe("tok-0");
    expect(calls).toHaveLength(1);
    now += 2000;
    expect(await getMaibAccessToken(opts)).toBe("tok-1");
    expect(calls).toHaveLength(2);
  });

  it("invalid_client → invalid_keys with the plain Russian text", async () => {
    const { fetchImpl } = mockFetch(() => res(400, JSON.stringify({ error: "invalid_client" })));
    const err = await getMaibAccessToken({ config: CONFIG, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(MaibApiError);
    expect(err.kind).toBe("invalid_keys");
    expect(maibErrorTextRu(err)).toBe(
      "Банк не принял ключи API — проверьте Client ID и Secret (ответ банка: token: invalid_client)",
    );
  });

  it("never logs the secret or the token", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { fetchImpl } = mockFetch((_, i) => (i === 0 ? TOKEN_OK() : res(500, "<html>proxy</html>")));
    await postMaibXml({ config: CONFIG, fetchImpl }, "/api/customer-accounts-queries", "<root />").catch(() => null);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain("secret-1");
    expect(logged).not.toContain("tok-A");
    expect(logged).toContain("HTTP 500");
  });
});

describe("postMaibXml errors", () => {
  const call = (handler: (call: Call, i: number) => Response | Promise<Response>, timeoutMs?: number) => {
    const { fetchImpl, calls } = mockFetch(handler);
    return {
      calls,
      run: () => postMaibXml({ config: CONFIG, fetchImpl, timeoutMs }, "/api/customer-accounts-queries", "<root />"),
    };
  };

  it("sends XML with bearer token to the API host", async () => {
    const { run, calls } = call((_, i) => (i === 0 ? TOKEN_OK() : res(200, "<root><Message>No Accounts exist.</Message></root>")));
    const { root } = await run();
    expect(root.name).toBe("root");
    expect(calls[1]!.url).toBe("https://business-api.maib.md/api/customer-accounts-queries");
    expect(calls[1]!.init.headers).toMatchObject({
      "Content-Type": "application/xml",
      Accept: "application/xml",
      Authorization: "Bearer tok-A",
    });
  });

  it("403 → forbidden", async () => {
    const { run } = call((_, i) => (i === 0 ? TOKEN_OK() : res(403, "")));
    await expect(run()).rejects.toMatchObject({ kind: "forbidden" });
    expect(maibErrorTextRu({ kind: "forbidden" })).toBe("Банк отказал в доступе (возможно, ограничение по IP)");
  });

  it("5xx with proxy HTML and 429 → unavailable", async () => {
    await expect(call((_, i) => (i === 0 ? TOKEN_OK() : res(502, "<html><body>Bad gateway</body></html>"))).run()).rejects.toMatchObject({
      kind: "unavailable",
    });
    resetMaibTokenCache();
    await expect(call((_, i) => (i === 0 ? TOKEN_OK() : res(429, ""))).run()).rejects.toMatchObject({ kind: "unavailable" });
    expect(maibErrorTextRu({ kind: "unavailable" })).toBe("Банк не ответил, попробуйте позже");
  });

  it("timeout → unavailable", async () => {
    const { run } = call((c, i) =>
      i === 0
        ? TOKEN_OK()
        : new Promise<Response>((_, reject) => {
            c.init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
          }),
      20,
    );
    await expect(run()).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("network failure → unavailable", async () => {
    const { run } = call((_, i) => {
      if (i === 0) return TOKEN_OK();
      throw new TypeError("fetch failed");
    });
    await expect(run()).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("XML <Error> → bank_error with the bank's message", async () => {
    const { run } = call((_, i) =>
      i === 0
        ? TOKEN_OK()
        : res(400, "<root><Error><ErrorCode>E42</ErrorCode><ErrorMessage>Period exceeds 31 days</ErrorMessage></Error></root>"),
    );
    const err = await run().catch((e) => e);
    expect(err).toMatchObject({ kind: "bank_error", code: "E42", bankMessage: "Period exceeds 31 days" });
    expect(maibErrorTextRu(err)).toBe("Банк вернул ошибку: Period exceeds 31 days");
  });

  it("401 once → fresh token and retry; 401 twice → invalid_keys", async () => {
    const ok = call((_, i) => {
      if (i === 0 || i === 2) return TOKEN_OK();
      if (i === 1) return res(401, "");
      return res(200, "<root />");
    });
    await expect(ok.run()).resolves.toBeTruthy();
    expect(ok.calls).toHaveLength(4);

    resetMaibTokenCache();
    const bad = call((c) => (c.url.endsWith("/connect/token") ? TOKEN_OK() : res(401, "")));
    await expect(bad.run()).rejects.toMatchObject({ kind: "invalid_keys" });
    expect(bad.calls).toHaveLength(4);
  });

  it("unreadable 200 → bad_response", async () => {
    await expect(call((_, i) => (i === 0 ? TOKEN_OK() : res(200, "not xml"))).run()).rejects.toMatchObject({ kind: "bad_response" });
  });

  it("allow-list: statements + ONLY the ordinary MDL transfer and its state query", () => {
    expect([...MAIB_ALLOWED_API_PATHS].sort()).toEqual(
      [
        "/api/account-statement-queries",
        "/api/customer-accounts-queries",
        "/api/transfers/mdl/ordinary",
        "/api/transfers/state-queries",
      ].sort(),
    );
    expect(MAIB_ALLOWED_API_PATHS.filter((p) => /transfer|payment/i.test(p))).toEqual([
      "/api/transfers/mdl/ordinary",
      "/api/transfers/state-queries",
    ]);
  });

  it("refuses every other transfer / payment path (between accounts, treasury, FX, signing …)", async () => {
    const refused = [
      "/api/transfers/create",
      "/api/transfers/mdl/between-accounts",
      "/api/transfers/mdl/treasury",
      "/api/transfers/fx/ordinary",
      "/api/transfers/details-queries",
      "/api/transfers/mdl/ordinary/sign",
      "/api/payments",
    ];
    for (const path of refused) {
      const { fetchImpl, calls } = mockFetch(() => TOKEN_OK());
      await expect(postMaibXml({ config: CONFIG, fetchImpl }, path as MaibApiPath, "<root />")).rejects.toThrow(/not allowed/);
      await expect(postMaibXmlOnce({ config: CONFIG, fetchImpl }, path as MaibApiPath, "<root />")).rejects.toThrow(/not allowed/);
      expect(calls).toHaveLength(0);
    }
  });

  it("creating a transfer is refused through the retrying postMaibXml (only postMaibXmlOnce)", async () => {
    const { fetchImpl, calls } = mockFetch(() => TOKEN_OK());
    await expect(postMaibXml({ config: CONFIG, fetchImpl }, "/api/transfers/mdl/ordinary", "<root />")).rejects.toThrow(/postMaibXmlOnce/);
    expect(calls).toHaveLength(0);
  });

  it("postMaibXmlOnce: a 401 is returned, never retried", async () => {
    const { fetchImpl, calls } = mockFetch((c) => (c.url.endsWith("/connect/token") ? TOKEN_OK() : res(401, "")));
    const r = await postMaibXmlOnce({ config: CONFIG, fetchImpl }, "/api/transfers/mdl/ordinary", "<root />");
    expect(r.status).toBe(401);
    expect(calls.filter((c) => c.url.endsWith("/api/transfers/mdl/ordinary"))).toHaveLength(1);
  });
});

describe("fetchMaibStatements", () => {
  it("one request per 31-day window × 5-account batch, with the configured date mode", async () => {
    const { fetchImpl, calls } = mockFetch((c) =>
      c.url.endsWith("/connect/token") ? TOKEN_OK() : res(200, "<root><Message>No Account Statements exist.</Message></root>"),
    );
    const accounts = [1, 2, 3, 4, 5, 6].map((n) => ({ number: String(n), group: "Operational" as const }));
    const chunks = await fetchMaibStatements(
      { config: { ...CONFIG, actualDate: "Y" }, fetchImpl },
      accounts,
      "2026-11-01",
      "2026-12-05",
    );
    expect(chunks).toHaveLength(4);
    const apiCalls = calls.filter((c) => c.url.endsWith("/api/account-statement-queries"));
    expect(apiCalls).toHaveLength(4);
    expect(calls.filter((c) => c.url.endsWith("/connect/token"))).toHaveLength(1);
    expect(String(apiCalls[0]!.init.body)).toContain("<From>20261101</From><To>20261201</To>");
    expect(String(apiCalls[0]!.init.body)).toContain("<UseActualTransactionDate>Y</UseActualTransactionDate>");
    expect(String(apiCalls[2]!.init.body)).toContain("<From>20261202</From><To>20261205</To>");
  });
});
