import { isAscii, isUtf8 } from "node:buffer";
import { z } from "../../adapters/src/index.ts";

export type Part = {
  mimeType?: string | undefined; filename?: string | undefined;
  headers?: { name: string; value: string }[] | undefined;
  body?: { data?: string | undefined } | undefined; parts?: Part[] | undefined;
};
export const Part: z.ZodType<Part> = z.object({
  mimeType: z.string().optional(), filename: z.string().optional(),
  headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
  body: z.object({ data: z.string().optional() }).optional(),
  get parts() { return z.array(Part).optional(); },
});

const latin = new TextDecoder("windows-1252");

// Google does not say whether it hands a part over in the charset its header names or in UTF-8.
// Bytes past ASCII that read as UTF-8 are UTF-8, whatever the header says.
function decoded(data: Buffer, type: string): string {
  if (isUtf8(data) && !isAscii(data)) return new TextDecoder().decode(data);
  const charset = /charset\s*=\s*"?([^\s";]+)/i.exec(type)?.[1] ?? "windows-1252";
  try { return new TextDecoder(charset as "utf-8").decode(data); } catch { return latin.decode(data); }
}

const named: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", euro: "\u20ac", hellip: "\u2026", bull: "\u2022", trade: "\u2122",
  ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", sbquo: "\u201a", ldquo: "\u201c", rdquo: "\u201d", bdquo: "\u201e",
};
// The names HTML gives the characters from 160 to 255, in their order.
`nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest
Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig
agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml`
  .split(/\s/).forEach((name, at) => { named[name] = String.fromCharCode(160 + at); });

const unescaped = (text: string) => text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,7}));?/g, (all, ten, sixteen, name) => {
  if (name) return Object.hasOwn(named, name) ? named[name]! : all;
  const code = ten ? Number(ten) : parseInt(sixteen, 16);
  if (code < 256) return latin.decode(Uint8Array.of(code));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

export function plain(html: string): string {
  const lines = [""];
  let hidden = 0;
  const line = () => { if (lines.at(-1)!.trim()) lines.push(""); };
  const paragraph = () => { line(); if (lines.at(-2)?.trim()) lines.push(""); };
  new HTMLRewriter()
    .on("style, script, title", { element(one) { hidden++; one.onEndTag(() => { hidden--; }); } })
    .on("br", { element() { lines.push(""); } })
    .on("td, th", { element() { lines[lines.length - 1] += " "; } })
    .on("div, tr, li", { element(one) { line(); one.onEndTag(line); } })
    .on("p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre", { element(one) { paragraph(); one.onEndTag(paragraph); } })
    .onDocument({ text(one) { if (hidden === 0) lines[lines.length - 1] += one.text.replace(/\s+/g, " "); } })
    .transform(html);
  return lines.map((one) => unescaped(one).replace(/\s+/g, " ").trim()).join("\n");
}

// As much as a value may hold. Ryra refuses an answer with half an emoji in it, as a cut or an
// entity leaves, so the text goes through UTF-8, which has no halves.
const tidy = (text: string) =>
  Buffer.from(text.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 65536)).toString();

function said(part: Part): string {
  const header = (name: string) => part.headers?.find((one) => one.name.toLowerCase() === name)?.value ?? "";
  if (part.filename || /^\s*attachment/i.test(header("content-disposition"))) return "";
  const mime = part.mimeType?.toLowerCase() ?? "";
  if (mime.startsWith("multipart/")) {
    const parts = part.parts ?? [];
    const texts = parts.map(said);
    if (mime !== "multipart/alternative") return texts.filter((text) => text.trim()).join("\n\n");
    const bare = texts.find((text, at) => text.trim() && parts[at]!.mimeType?.toLowerCase() === "text/plain");
    return bare ?? texts.find((text) => text.trim()) ?? "";
  }
  if (mime !== "text/plain" && mime !== "text/html") return "";
  const text = decoded(Buffer.from(part.body?.data ?? "", "base64url"), header("content-type"));
  return mime === "text/html" ? plain(text) : text;
}

export const words = (part: Part): string => tidy(said(part));

// A calendar's description is plain text or HTML, and nothing says which.
export const described = (text: string): string =>
  tidy(/<\/?(?:a|b|br|div|em|html-blob|i|li|ol|p|span|strong|table|u|ul)[\s/>]/i.test(text) ? plain(text.replace(/\r?\n/g, "<br>")) : text);
