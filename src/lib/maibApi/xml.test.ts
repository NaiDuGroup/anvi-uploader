import { describe, expect, it } from "vitest";
import { escapeXml, parseXml, xmlChild, xmlChildren, xmlText, XmlParseError } from "./xml";

describe("parseXml", () => {
  it("reads declaration, namespaces on root, attributes, entities, self-closing tags and CDATA", () => {
    const root = parseXml(
      `\uFEFF<?xml version="1.0" encoding="utf-8"?>
      <!-- comment -->
      <root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
        <a:Item value="X &amp; Y" other='1'>Text &lt;1&gt; &#65;&#x42;</a:Item>
        <Empty />
        <Data><![CDATA[<raw>]]></Data>
        <Item value="2"/>
      </root>`,
    );
    expect(root.name).toBe("root");
    expect(root.attrs).toEqual({});
    const items = xmlChildren(root, "Item");
    expect(items).toHaveLength(2);
    expect(items[0]!.attrs).toEqual({ value: "X & Y", other: "1" });
    expect(xmlText(root, "Item")).toBe("Text <1> AB");
    expect(xmlChild(root, "Empty")?.children).toEqual([]);
    expect(xmlText(root, "Empty")).toBeNull();
    expect(xmlText(root, "Data")).toBe("<raw>");
    expect(xmlText(root, "Missing")).toBeNull();
  });

  it("self-closing root", () => {
    expect(parseXml("<root />").name).toBe("root");
  });

  it("throws on broken documents", () => {
    expect(() => parseXml("")).toThrow(XmlParseError);
    expect(() => parseXml("<root><a></root>")).toThrow(XmlParseError);
    expect(() => parseXml("<root>")).toThrow(XmlParseError);
    expect(() => parseXml("<a/><b/>")).toThrow(XmlParseError);
    expect(() => parseXml("hello")).toThrow(XmlParseError);
  });

  it("escapeXml", () => {
    expect(escapeXml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
  });
});
