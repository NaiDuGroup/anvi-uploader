import { EDITOR_FONT_VARIABLE_CLASSES } from "@/lib/editor/editorNextFonts";
import { manrope } from "@/components/shop/shopFont";
import "../shop/shop.css";

export default function ThermosLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-studio-fonts className={`${manrope.variable} ${EDITOR_FONT_VARIABLE_CLASSES.join(" ")}`}>
      {children}
    </div>
  );
}
