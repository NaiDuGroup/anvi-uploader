"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConstructorFrame } from "@/components/constructor/ConstructorFrame";
import { useStepHistory, withStepMark } from "@/hooks/useStepHistory";
import { CART_MAX_QTY } from "@/lib/storefront/cart";
import type { ShopProduct } from "@/lib/storefront/types";
import type { StudioKind } from "@/lib/studio/document";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { CartButton } from "../ShopHeader";
import { useShopLang } from "../ShopLangProvider";
import { StudioHostContext, type StudioHostApi, type StudioHostPhase } from "./StudioHost";
import { StudioLangSwitch } from "./StudioUi";

/** The products made in the constructor's steps; cards, flyers and apparel keep their own flows. */
const FRAMED: readonly StudioKind[] = ["mug", "notebook", "pen", "thermos", "pillow", "puzzle", "mousepad"];
export const isFramedKind = (kind: StudioKind): boolean => FRAMED.includes(kind);

type FramePhase = StudioHostPhase | "resume" | "done";
type StepKey = "design" | "customise" | "check" | "cart";
const STEP_OF: Record<FramePhase, StepKey> = { resume: "design", start: "design", personalise: "customise", form: "customise", edit: "customise", verify: "check", done: "cart" };
const STEP_NAME = { design: "stepDesign", customise: "stepCustomise", check: "stepCheck", cart: "stepCart" } as const;
const RANK: Record<FramePhase, number> = { resume: 1, start: 1, personalise: 2, form: 2, edit: 3, verify: 4, done: 5 };

/**
 * The shop Studio in the steps of the constructor, the same ones as on the
 * walk-in pages of print.anvi.md: Дизайн → Оформление → Проверка → Корзина (a
 * pen has no Дизайн). The model was chosen on the product page. `children` is
 * the Studio: it tells its step (`onPhase`) and takes one (`bindPhase`).
 */
export function StudioShopFrame({
  kind,
  product,
  round,
  startQty,
  path,
  children,
}: {
  kind: StudioKind;
  product: ShopProduct;
  /** Another number: another design, or the line just added opened again. */
  round: string;
  /** Pieces of the cart line being changed. */
  startQty: number;
  /** The address this design has (it changes without a page load after «В корзину»); null = the one the page was opened with. */
  path: string | null;
  children: ReactNode;
}) {
  const { lang, href } = useShopLang();
  const tc = constructorT(lang);
  const router = useRouter();
  const customise: StudioHostPhase = kind === "pen" ? "form" : "personalise";
  const first: StudioHostPhase = kind === "pen" ? "form" : "start";
  const [phase, setPhase] = useState<FramePhase | null>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<{ round: string; n: number } | null>(null);
  const quantity: number = picked?.round === round ? picked.n : startQty;
  /** The design has left the first step: the later ones have something to show. */
  const [made, setMade] = useState<string | null>(null);
  const goTo = useRef<((p: StudioHostPhase) => void) | null>(null);
  const show = (p: StudioHostPhase) => goTo.current?.(p);

  const host: StudioHostApi = {
    footer,
    onChangeVariant: () => show(first),
    quantity,
    onQuantity: (n) => setPicked({ round, n }),
    maxQuantity: CART_MAX_QTY,
    onPhase: (p) => {
      setPhase(p);
      if (p !== "start" && p !== "resume") setMade(round);
    },
    bindPhase: (fn) => {
      goTo.current = fn;
    },
    onBusy: setBusy,
  };

  // The address goes with the design, whichever entry of the browser's history is in view.
  useEffect(() => {
    if (!path) return;
    const follow = () => {
      if (window.location.pathname + window.location.search === path) return;
      try {
        window.history.replaceState(withStepMark(null), "", path);
      } catch {
        /* the address only */
      }
    };
    follow();
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [path]);

  const productHref: string = href(`/shop/p/${product.slug}`);
  const back = () => {
    if (phase == null || phase === "resume" || phase === first || phase === "start") return router.push(productHref);
    show(phase === "done" ? "verify" : phase === "personalise" ? "start" : customise);
  };
  const steps = (["design", "customise", "check", "cart"] as const).filter((k) => k !== "design" || kind !== "pen").map((key) => ({ key, label: tc(STEP_NAME[key]) }));
  const here: StepKey = phase ? STEP_OF[phase] : "design";
  return (
    <StudioHostContext.Provider value={host}>
      <ConstructorFrame
        lang={lang}
        title={
          <Link href={productHref} className="line-clamp-2 text-[13px] leading-tight [overflow-wrap:normal] [word-break:normal] whitespace-normal no-underline min-[360px]:text-[14px] md:text-[17px]" data-studio-to-product>
            {product.name}
          </Link>
        }
        tools={
          <>
            <StudioLangSwitch />
            <CartButton compact />
          </>
        }
        steps={steps}
        current={Math.max(0, steps.findIndex((s) => s.key === here))}
        onStep={(key) => show(key === "design" ? "start" : key === "customise" ? customise : "verify")}
        onBack={back}
        backInFooter={phase != null && phase !== first && phase !== "done"}
        noFooter={phase == null || phase === "resume" || phase === "edit"}
        locked={busy}
        footerRef={setFooter}
      >
        {children}
      </ConstructorFrame>
      {phase ? <FrameHistory phase={phase === "resume" ? first : phase} first={first} customise={customise} hasDesign={made === round} busy={busy} onStep={show} /> : null}
    </StudioHostContext.Provider>
  );
}

/**
 * The browser's «back» (the swipe on a phone): one step back here before it
 * leaves. Opened on a later step (a cart line, a design from another product),
 * the steps before it are entries too: «back» leads to them, not out.
 */
function FrameHistory({ phase, first, customise, hasDesign, busy, onStep }: { phase: StudioHostPhase | "done"; first: StudioHostPhase; customise: StudioHostPhase; hasDesign: boolean; busy: boolean; onStep: (p: StudioHostPhase) => void }) {
  const [before] = useState<readonly string[]>(() => [first, customise].filter((k, i, all) => all.indexOf(k) === i && RANK[k] < RANK[phase]));
  useStepHistory({
    step: phase,
    before,
    rankOf: (k) => RANK[k as FramePhase],
    // The cart line is there: «back» opens it again, «forward» does not add it twice.
    available: (k) => (k === "done" ? false : k === "start" || k === "form" ? true : hasDesign),
    busy,
    onStep: (k) => onStep(k as StudioHostPhase),
  });
  return null;
}
