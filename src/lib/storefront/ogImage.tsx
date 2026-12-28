import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

/**
 * Branded link-preview image (Viber, Facebook, Telegram…): navy #14213d,
 * gold accents, the round ANVI logo and the page title. Used by the
 * storefront's `opengraph-image` routes and by print.anvi.md. Always Romanian: preview bots send
 * no language cookie. Noto Sans (from /public/fonts) covers ă, â, î, ș, ț.
 */

export const SHOP_OG_SIZE = { width: 1200, height: 630 };
export const SHOP_OG_CONTENT_TYPE = "image/png";

const NAVY = "#14213d";
const GOLD = "#cdac21";

async function asset(rel: string): Promise<Buffer> {
  return readFile(join(process.cwd(), "public", rel));
}

export async function shopOgImage(o: { title: string; subtitle?: string; eyebrow?: string; site?: string }): Promise<ImageResponse> {
  const [bold, regular, logo] = await Promise.all([
    asset("fonts/NotoSans-Bold.ttf"),
    asset("fonts/NotoSans-Regular.ttf"),
    asset("logo.png"),
  ]);
  const logoSrc = `data:image/png;base64,${logo.toString("base64")}`;
  const titleSize: number = o.title.length > 40 ? 56 : o.title.length > 24 ? 66 : 80;
  // Everything on the centre line: messengers that crop the card to a square keep the whole logo.
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          background: NAVY,
          color: "#ffffff",
          padding: "36px 72px",
          fontFamily: "Noto Sans",
          borderBottom: `14px solid ${GOLD}`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered by ImageResponse, not the browser */}
        <img src={logoSrc} width={270} height={270} alt="" />
        <span style={{ marginTop: 14, fontSize: 28, color: GOLD, fontWeight: 700, letterSpacing: 1 }}>
          {o.eyebrow ? `${o.site ?? "anvi.md"} · ${o.eyebrow}` : (o.site ?? "anvi.md")}
        </span>
        <span style={{ marginTop: 6, fontSize: titleSize, fontWeight: 700, lineHeight: 1.1 }}>{o.title}</span>
        {o.subtitle ? (
          <span style={{ marginTop: 12, fontSize: 28, color: "#c9d1de", lineHeight: 1.3, fontWeight: 400 }}>{o.subtitle}</span>
        ) : null}
      </div>
    ),
    {
      ...SHOP_OG_SIZE,
      fonts: [
        { name: "Noto Sans", data: bold, weight: 700, style: "normal" },
        { name: "Noto Sans", data: regular, weight: 400, style: "normal" },
      ],
    },
  );
}
