/** Test helper: inventory of the App Router API routes (used by the accountant guard tests). Node only. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface ApiRouteInfo {
  /** Absolute path of route.ts. */
  file: string;
  /** URL pattern, e.g. `/api/admin/settlements/[idno]`. */
  route: string;
  /** Pattern with sample params, e.g. `/api/admin/settlements/x1`. */
  sample: string;
  /** Exported HTTP handlers. */
  methods: string[];
  /** Dynamic segment names (`id`, `idno`, …). */
  params: string[];
}

const API_ROOT = path.resolve(__dirname, "../app/api");

/** Every `route.ts` under src/app/api → { url path with sample params, exported HTTP methods }. */
export function listApiRoutes(root = API_ROOT): ApiRouteInfo[] {
  const out: ApiRouteInfo[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name === "route.ts") {
        const rel = path.relative(path.resolve(root, ".."), path.dirname(p)).split(path.sep).join("/");
        const route = `/${rel}`;
        const sample = route.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "x1");
        const src = readFileSync(p, "utf8");
        const methods = [
          ...[...src.matchAll(/export\s+(?:async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]!),
          // `export { POST as GET };`
          ...[...src.matchAll(/\bas\s+(GET|POST|PUT|PATCH|DELETE)\b(?=[^;]*\}\s*;)/g)].map((m) => m[1]!),
        ];
        const params = [...route.matchAll(/\[(?:\.\.\.)?([^\]]+)\]/g)].map((m) => m[1]!);
        out.push({ file: p, route, sample, methods: [...new Set(methods)], params });
      }
    }
  };
  walk(root);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}
