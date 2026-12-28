/**
 * `next/font/local` registrations of the fonts only the Studio offers, on top
 * of the shared editor fonts (`editorNextFonts.ts`). The files in `src/fonts/`
 * hold latin, latin-ext and cyrillic (Allura and Bebas Neue have no Cyrillic).
 * Families with a Reserved Font Name (Raleway, Lora, Tenor Sans, Forum,
 * Yeseva One, Gabriela, Pattaya) are the whole original font,
 * only compressed to woff2.
 *
 * Keep in sync with `STUDIO_ONLY_FONTS` in `fontCatalog.ts` (tested).
 * `preload: false`: a file is fetched when a design or a sample draws it.
 */
import localFont from "next/font/local";
import { EDITOR_FONT_VARIABLE_CLASSES } from "@/lib/editor/editorNextFonts";

const raleway = localFont({
  src: "../../fonts/raleway/Raleway-wght.woff2",
  weight: "100 900",
  variable: "--font-studio-raleway",
  preload: false,
});
const rubik = localFont({
  src: "../../fonts/rubik/Rubik-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-rubik",
  preload: false,
});
const exo2 = localFont({
  src: "../../fonts/exo2/Exo2-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-exo2",
  preload: false,
});
const firaSansCondensed = localFont({
  src: [
    { path: "../../fonts/firasanscondensed/FiraSansCondensed-Regular.woff2", weight: "400" },
    { path: "../../fonts/firasanscondensed/FiraSansCondensed-Bold.woff2", weight: "700" },
  ],
  variable: "--font-studio-fira-sans-condensed",
  preload: false,
});
const tenorSans = localFont({
  src: "../../fonts/tenorsans/TenorSans-Regular.woff2",
  weight: "400",
  variable: "--font-studio-tenor-sans",
  preload: false,
});
const lora = localFont({
  src: "../../fonts/lora/Lora-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-lora",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const spectral = localFont({
  src: [
    { path: "../../fonts/spectral/Spectral-Regular.woff2", weight: "400" },
    { path: "../../fonts/spectral/Spectral-Bold.woff2", weight: "700" },
  ],
  variable: "--font-studio-spectral",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const oldStandard = localFont({
  src: [
    { path: "../../fonts/oldstandardtt/OldStandard-Regular.woff2", weight: "400" },
    { path: "../../fonts/oldstandardtt/OldStandard-Bold.woff2", weight: "700" },
  ],
  variable: "--font-studio-old-standard",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const forum = localFont({
  src: "../../fonts/forum/Forum-Regular.woff2",
  weight: "400",
  variable: "--font-studio-forum",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const kurale = localFont({
  src: "../../fonts/kurale/Kurale-Regular.woff2",
  weight: "400",
  variable: "--font-studio-kurale",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const gabriela = localFont({
  src: "../../fonts/gabriela/Gabriela-Regular.woff2",
  weight: "400",
  variable: "--font-studio-gabriela",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const yesevaOne = localFont({
  src: "../../fonts/yesevaone/YesevaOne-Regular.woff2",
  weight: "400",
  variable: "--font-studio-yeseva-one",
  adjustFontFallback: "Times New Roman",
  preload: false,
});
const poiretOne = localFont({
  src: "../../fonts/poiretone/PoiretOne-Regular.woff2",
  weight: "400",
  variable: "--font-studio-poiret-one",
  preload: false,
});
const comforter = localFont({
  src: "../../fonts/comforter/Comforter-Regular.woff2",
  weight: "400",
  variable: "--font-studio-comforter",
  preload: false,
});
const comforterBrush = localFont({
  src: "../../fonts/comforterbrush/ComforterBrush-Regular.woff2",
  weight: "400",
  variable: "--font-studio-comforter-brush",
  preload: false,
});
const pattaya = localFont({
  src: "../../fonts/pattaya/Pattaya-Regular.woff2",
  weight: "400",
  variable: "--font-studio-pattaya",
  preload: false,
});
const allura = localFont({
  src: "../../fonts/allura/Allura-Regular.woff2",
  weight: "400",
  variable: "--font-studio-allura",
  preload: false,
});
const badScript = localFont({
  src: "../../fonts/badscript/BadScript-Regular.woff2",
  weight: "400",
  variable: "--font-studio-bad-script",
  preload: false,
});
const amaticSc = localFont({
  src: [
    { path: "../../fonts/amaticsc/AmaticSC-Regular.woff2", weight: "400" },
    { path: "../../fonts/amaticsc/AmaticSC-Bold.woff2", weight: "700" },
  ],
  variable: "--font-studio-amatic-sc",
  preload: false,
});
const shantellSans = localFont({
  src: "../../fonts/shantellsans/ShantellSans-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-shantell-sans",
  preload: false,
});
const nunito = localFont({
  src: "../../fonts/nunito/Nunito-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-nunito",
  preload: false,
});
const balsamiqSans = localFont({
  src: [
    { path: "../../fonts/balsamiqsans/BalsamiqSans-Regular.woff2", weight: "400" },
    { path: "../../fonts/balsamiqsans/BalsamiqSans-Bold.woff2", weight: "700" },
  ],
  variable: "--font-studio-balsamiq-sans",
  preload: false,
});
const playpenSans = localFont({
  src: "../../fonts/playpensans/PlaypenSans-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-playpen-sans",
  preload: false,
});
const rubikBubbles = localFont({
  src: "../../fonts/rubikbubbles/RubikBubbles-Regular.woff2",
  weight: "400",
  variable: "--font-studio-rubik-bubbles",
  preload: false,
});
const unbounded = localFont({
  src: "../../fonts/unbounded/Unbounded-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-unbounded",
  preload: false,
});
const bebasNeue = localFont({
  src: "../../fonts/bebasneue/BebasNeue-Regular.woff2",
  weight: "400",
  variable: "--font-studio-bebas-neue",
  preload: false,
});
const rubikMonoOne = localFont({
  src: "../../fonts/rubikmonoone/RubikMonoOne-Regular.woff2",
  weight: "400",
  variable: "--font-studio-rubik-mono-one",
  preload: false,
});
const delaGothicOne = localFont({
  src: "../../fonts/delagothicone/DelaGothicOne-Regular.woff2",
  weight: "400",
  variable: "--font-studio-dela-gothic-one",
  preload: false,
});
const tektur = localFont({
  src: "../../fonts/tektur/Tektur-wght.woff2",
  weight: "400 700",
  variable: "--font-studio-tektur",
  preload: false,
});
const seymourOne = localFont({
  src: "../../fonts/seymourone/SeymourOne-Regular.woff2",
  weight: "400",
  variable: "--font-studio-seymour-one",
  preload: false,
});
const rubikWetPaint = localFont({
  src: "../../fonts/rubikwetpaint/RubikWetPaint-Regular.woff2",
  weight: "400",
  variable: "--font-studio-rubik-wet-paint",
  preload: false,
});

/** Class names that expose every Studio font CSS variable (shared editor fonts included). */
export const STUDIO_FONT_VARIABLE_CLASSES: readonly string[] = [
  ...EDITOR_FONT_VARIABLE_CLASSES,
  raleway.variable,
  rubik.variable,
  exo2.variable,
  firaSansCondensed.variable,
  tenorSans.variable,
  lora.variable,
  spectral.variable,
  oldStandard.variable,
  forum.variable,
  kurale.variable,
  gabriela.variable,
  yesevaOne.variable,
  poiretOne.variable,
  comforter.variable,
  comforterBrush.variable,
  pattaya.variable,
  allura.variable,
  badScript.variable,
  amaticSc.variable,
  shantellSans.variable,
  nunito.variable,
  balsamiqSans.variable,
  playpenSans.variable,
  rubikBubbles.variable,
  unbounded.variable,
  bebasNeue.variable,
  rubikMonoOne.variable,
  delaGothicOne.variable,
  tektur.variable,
  seymourOne.variable,
  rubikWetPaint.variable,
];
