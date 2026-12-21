"use client";

import dynamic from "next/dynamic";
import { memo, useEffect, useState, type ComponentProps, type ComponentType } from "react";
import { LazyPartMessage, useLazyPartLate } from "@/components/LazyPartWait";
import { lazyPart } from "@/lib/chunks/lazyPart";
import { useHydrated } from "@/lib/storefront/cartStore";
import { useShopLang } from "../ShopLangProvider";
import type { StudioShop } from "./StudioShop";

type Props = ComponentProps<typeof StudioShop>;

const part = lazyPart();
let loaded: ComponentType<Props> | null = null;
/** The Studio's code; a link to the Studio asks for it along with the page. */
export const loadStudioShop = (): Promise<ComponentType<Props>> =>
  part.load(() =>
    import("./StudioShop").then((m) => {
      loaded = m.StudioShop;
      return m.StudioShop;
    }),
  );

function Loading() {
  const { t } = useShopLang();
  return (
    <p className="m-0 py-16 text-center text-(--muted2)" aria-busy="true">
      {t("editorLoading")}
    </p>
  );
}

/** Opened by its address: rendered on the server too, so that the page names the Studio's chunks at once. */
const FromServer = memo(dynamic<Props>(() => part.load(() => import("./StudioShop").then((m) => m.StudioShop)), { loading: () => <Loading /> }));

/** Opened from another page: without Suspense, which holds back what comes right after its fallback (~300 ms, twice here). */
function FromLink(props: Props) {
  const [Studio, setStudio] = useState<ComponentType<Props> | null>(() => loaded);
  const [fault, setFault] = useState<{ error: unknown } | null>(null);
  useEffect(() => {
    if (!Studio) loadStudioShop().then((c) => setStudio(() => c), (error: unknown) => setFault({ error }));
  }, [Studio]);
  if (fault) throw fault.error;
  return Studio ? <Studio {...props} /> : <Loading />;
}

/** The shop's Studio, apart from the page: its header and text are there while the editor loads, and a message if it does not. */
export function StudioShopLazy(props: Props) {
  const { lang } = useShopLang();
  const late: boolean = useLazyPartLate(part);
  const hydrated: boolean = useHydrated();
  // For good: switching would start the Studio anew.
  const [Studio] = useState<ComponentType<Props>>(() => (hydrated ? FromLink : FromServer));
  // Beside the Studio, not as its fallback: React keeps the server's text on the page until the code is here.
  return (
    <>
      {/* `own`: the file the product page handed over is in memory only. */}
      {late ? (
        <div className="flex min-h-[45vh]">
          <LazyPartMessage part={part} lang={lang} reload={{ note: new URLSearchParams(window.location.search).has("own") ? "losesFile" : "losesNothing" }} />
        </div>
      ) : null}
      <div className={late ? "hidden" : "contents"}>
        <Studio {...props} />
      </div>
    </>
  );
}
