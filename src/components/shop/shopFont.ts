import localFont from "next/font/local";

/**
 * Variable Manrope 400–800, latin + latin-ext + cyrillic (src/fonts/manrope).
 * The layout puts `.variable` on the storefront root; anything rendered
 * straight on `<body>` needs it on its own `shop-root` wrapper.
 */
export const manrope = localFont({
  src: "../../fonts/manrope/Manrope-wght.woff2",
  weight: "400 800",
  variable: "--font-manrope",
  display: "swap",
});
