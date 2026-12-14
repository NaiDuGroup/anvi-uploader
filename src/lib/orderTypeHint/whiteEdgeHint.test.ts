import { describe, expect, it } from "vitest";
import { asksForWhiteEdge, whiteEdgeReminder } from "./whiteEdgeHint";

describe("asksForWhiteEdge", () => {
  it.each([
    "Prin părți alb să fie",
    "60x80 CU ALB PRIN PARTI LA PRINDERE.jpg",
    "panza_40x60_margini_albe.png",
    "Tablou 50x70, marginile să fie albe",
    "părţile laterale albe", // cedilla ţ
    "pe laterale alb",
    "Холст 60×80, бока белые",
    "белый край",
    "по краям белым, пожалуйста",
    "края сделать белыми",
    "с белыми краями.jpg",
    "боковые стороны — белые",
    "торцы белые",
    "white sides please",
    "canvas_white_edges.jpg",
    "edges: white",
    "Livrare joi\nprin parti alb",
  ])("fires on «%s»", (text) => {
    expect(asksForWhiteEdge([text])).toBe(true);
  });

  it.each([
    "fundal alb",
    "белая кружка",
    "Бельцы, край города",
    "бокал белого вина",
    "белка на краю леса", // «белка» is not a colour
    "Alba ca zapada 30x40",
    "albastru pe margini", // blue
    "album 2 parti",
    "fundal alb, margini în oglindă",
    "белый фон, края зеркальные",
    "fundal alb. Livrare din partea noastra",
    "margini 4 cm",
    "черно-белый портрет по краям рамка",
    "portret alb-negru, pe margini nimic",
    "alb-negru margini",
    "fără margini albe",
    "без белых краёв",
    "не надо белые бока",
    "no white edges",
    "alb este fundalul si mai jos scrie ceva pe margini", // too far apart
    "IMG_2041.jpg",
    "",
  ])("stays silent on «%s»", (text) => {
    expect(asksForWhiteEdge([text])).toBe(false);
  });

  it("reads each text on its own and skips empty ones", () => {
    expect(asksForWhiteEdge([null, undefined, "alb.jpg", "prin parti"])).toBe(false);
    expect(asksForWhiteEdge([null, "foto.jpg", "prin parti alb"])).toBe(true);
  });
});

describe("whiteEdgeReminder", () => {
  it("only while the mirror is chosen on a canvas line", () => {
    expect(whiteEdgeReminder("mirror", ["белый край"])).toBe(true);
    expect(whiteEdgeReminder("white", ["белый край"])).toBe(false);
    expect(whiteEdgeReminder(null, ["белый край"])).toBe(false);
  });
});
