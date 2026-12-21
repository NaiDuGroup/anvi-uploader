import { ChunkRescue } from "@/components/ChunkRescue";
import { EDITOR_FONT_VARIABLE_CLASSES } from "@/lib/editor/editorNextFonts";
import { manrope } from "@/components/shop/shopFont";
import "@/app/shop/shop.css";

/** Layout of the constructor pages: the shop's styles and the fonts of the designs. */
export default function WalkInLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-studio-fonts className={`${manrope.variable} ${EDITOR_FONT_VARIABLE_CLASSES.join(" ")}`}>
      <ChunkRescue />
      {children}
    </div>
  );
}
