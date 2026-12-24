/**
 * Tiny XML reader for MAIB Business API answers (no dependency: the bank's
 * documents are small, flat and namespace-free apart from `xmlns:xsi` /
 * `xmlns:xsd` on the root). Not a general XML parser: no DTDs, no namespaces
 * (prefixes are dropped from element names), entities limited to the five
 * predefined ones plus numeric references.
 */

export interface XmlNode {
  /** Element name without namespace prefix. */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** Concatenated direct text content (entities decoded, not trimmed). */
  text: string;
}

export class XmlParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XmlParseError";
  }
}

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|quot|apos|amp);/g, (_, ent: string) => {
    switch (ent) {
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "amp":
        return "&";
      default: {
        const code = ent.startsWith("#x") ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      }
    }
  });
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function localName(qname: string): string {
  const i = qname.indexOf(":");
  return i >= 0 ? qname.slice(i + 1) : qname;
}

const ATTR_RE = /([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;

function parseAttrs(src: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of src.matchAll(ATTR_RE)) {
    const name = m[1]!;
    if (name === "xmlns" || name.startsWith("xmlns:")) continue;
    attrs[localName(name)] = decodeXmlEntities(m[3] ?? m[4] ?? "");
  }
  return attrs;
}

/** Parses an XML document and returns its root element. Throws XmlParseError. */
export function parseXml(input: string): XmlNode {
  const src = input.replace(/^\uFEFF/, "");
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let i = 0;

  const appendText = (t: string) => {
    const top = stack[stack.length - 1];
    if (top) top.text += t;
    else if (t.trim()) throw new XmlParseError("Text outside the root element");
  };

  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      appendText(decodeXmlEntities(src.slice(i)));
      break;
    }
    if (lt > i) appendText(decodeXmlEntities(src.slice(i, lt)));

    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2);
      if (end < 0) throw new XmlParseError("Unclosed processing instruction");
      i = end + 2;
      continue;
    }
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end < 0) throw new XmlParseError("Unclosed comment");
      i = end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9);
      if (end < 0) throw new XmlParseError("Unclosed CDATA");
      appendText(src.slice(lt + 9, end));
      i = end + 3;
      continue;
    }
    if (src.startsWith("<!", lt)) {
      const end = src.indexOf(">", lt + 2);
      if (end < 0) throw new XmlParseError("Unclosed declaration");
      i = end + 1;
      continue;
    }

    const gt = src.indexOf(">", lt + 1);
    if (gt < 0) throw new XmlParseError("Unclosed tag");
    const inner = src.slice(lt + 1, gt);

    if (inner.startsWith("/")) {
      const name = localName(inner.slice(1).trim());
      const open = stack.pop();
      if (!open || open.name !== name) {
        throw new XmlParseError(`Unexpected closing tag </${name}>`);
      }
      if (stack.length === 0) root = open;
      i = gt + 1;
      continue;
    }

    const selfClosing = inner.endsWith("/");
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const nameMatch = body.match(/^\s*([A-Za-z_][\w.:-]*)/);
    if (!nameMatch) throw new XmlParseError("Malformed tag");
    const node: XmlNode = {
      name: localName(nameMatch[1]!),
      attrs: parseAttrs(body.slice(nameMatch[0].length)),
      children: [],
      text: "",
    };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (root) throw new XmlParseError("More than one root element");

    if (selfClosing) {
      if (!parent) root = node;
    } else {
      stack.push(node);
    }
    i = gt + 1;
  }

  if (stack.length > 0) throw new XmlParseError(`Unclosed element <${stack[stack.length - 1]!.name}>`);
  if (!root) throw new XmlParseError("Empty document");
  return root;
}

export function xmlChild(node: XmlNode | null | undefined, name: string): XmlNode | null {
  return node?.children.find((c) => c.name === name) ?? null;
}

export function xmlChildren(node: XmlNode | null | undefined, name: string): XmlNode[] {
  return node ? node.children.filter((c) => c.name === name) : [];
}

/** Trimmed text of a direct child element, or null when absent/empty. */
export function xmlText(node: XmlNode | null | undefined, name: string): string | null {
  const t = xmlChild(node, name)?.text.trim();
  return t ? t : null;
}
