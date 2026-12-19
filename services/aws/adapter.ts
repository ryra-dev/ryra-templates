import { AdapterError, credential, serve, stamp, type Column, type FailureCode, type Row } from "../../adapters/src/index.ts";
import { bytes, get } from "../../adapters/src/http.ts";

const PAGE = 100;
// What EC2 calls an instance's states, from starting to gone.
const states = ["pending", "running", "stopping", "stopped", "shutting-down", "terminated"];
const columns: Column[] = [
  { key: "state", label: "State", kind: { choice: states } },
  { key: "type", label: "Type", kind: "text" },
  { key: "zone", label: "Zone", kind: "text" },
  { key: "address", label: "Public IPv4", kind: "text" },
  { key: "private", label: "Private IPv4", kind: "text" },
  { key: "launched", label: "Launched", kind: "date" },
];

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
async function hmac(key: BufferSource, text: string): Promise<ArrayBuffer> {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", imported, encoder.encode(text));
}
// As Signature Version 4 writes a query: every character escaped but letters, digits and -._~
const escaped = (text: string) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`);

// The headers that sign a GET of `url` for `service`, whose query is already written as the
// signature wants it: escaped as above, its parameters in the order of their names.
async function signed(url: URL, region: string, service = "ec2"): Promise<Record<string, string>> {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  const day = stamp.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const request = ["GET", "/", url.search.slice(1), `host:${url.host}\nx-amz-date:${stamp}\n`, "host;x-amz-date", await sha256("")].join("\n");
  const signing = ["AWS4-HMAC-SHA256", stamp, scope, await sha256(request)].join("\n");
  let key = await hmac(encoder.encode(`AWS4${credential("AWS_SECRET_ACCESS_KEY")}`), day);
  for (const part of [region, service, "aws4_request", signing]) key = await hmac(key, part);
  return {
    "X-Amz-Date": stamp,
    Authorization: `AWS4-HMAC-SHA256 Credential=${credential("AWS_ACCESS_KEY_ID")}/${scope}, SignedHeaders=host;x-amz-date, Signature=${hex(key)}`,
  };
}

// EC2 answers XML. This reads the elements of one answer into a tree, each with the text it
// holds and the elements under it, which is all a row needs. Attributes are passed over, and a
// CDATA section, which EC2's published answers have none of, is not read as text.
type Element = { name: string; text: string; under: Element[] };
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) => text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (whole, name: string) =>
  name.startsWith("#x") ? String.fromCodePoint(parseInt(name.slice(2), 16))
    : name.startsWith("#") ? String.fromCodePoint(Number(name.slice(1))) : entities[name] ?? whole);
function parsed(xml: string): Element {
  const root: Element = { name: "", text: "", under: [] };
  const open = [root];
  for (const [, skipped, closing, name, empty, text] of xml.matchAll(/<([?!])[^>]*>|<(\/?)([A-Za-z_][\w.:-]*)[^<>]*?(\/?)>|([^<]+)/g)) {
    const within = open[open.length - 1];
    if (skipped || !within) continue;
    if (text !== undefined) within.text += plain(text);
    else if (closing) {
      if (open.length < 2 || within.name !== name) throw new AdapterError("invalid_response");
      open.pop();
    } else {
      const element = { name: name ?? "", text: "", under: [] };
      within.under.push(element);
      if (!empty) open.push(element);
    }
  }
  if (open.length !== 1) throw new AdapterError("invalid_response");
  return root;
}
const under = (element: Element | undefined, name: string) => element?.under.find((one) => one.name === name);
// EC2 lists things as <item> elements under one named for the list.
const items = (element: Element | undefined, name: string) => (under(element, name)?.under ?? []).filter((one) => one.name === "item");
const text = (element: Element | undefined, name: string) => under(element, name)?.text || null;

// What a 401 or 403 of EC2's is, from the code in its answer and not its status: it gives a key
// it knows, signed with a wrong secret, the same 403 as a read that key may not make. Only
// UnauthorizedOperation says the key is good and the read is what was refused, and Ryra takes
// `denied` for credentials that work, so every other refusal is of the credentials.
// https://docs.aws.amazon.com/AWSEC2/latest/APIReference/errors-overview.html
async function refusal(response: Response): Promise<FailureCode | undefined> {
  if (response.status !== 401 && response.status !== 403) return undefined;
  let code: string | null = null;
  try {
    const answer = under(parsed((await bytes(response, 64 * 1024)).toString("utf8")), "Response");
    code = text(under(under(answer, "Errors"), "Error"), "Code");
  } catch { /* An answer that is not EC2's names no code. */ }
  return code === "UnauthorizedOperation" ? "denied" : "unauthorized";
}

// What a service that has one address for every region answers an action with: STS and IAM
// both sign for us-east-1 there, and answer under elements named for the action.
async function answered(service: string, action: string, version: string): Promise<Element | undefined> {
  const url = new URL(`https://${service}.amazonaws.com/?Action=${action}&Version=${version}`);
  const response = await get(url, await signed(url, "us-east-1", service));
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError("invalid_response"); }
  return under(under(parsed((await bytes(response, 64 * 1024)).toString("utf8")), `${action}Response`), `${action}Result`);
}

// Which account a key is of. STS says its number to any key it knows, with no permission asked:
// https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html
// The alias somebody gave the account is IAM's to say, which a key may not be let ask and an
// account need not have, so the number stands alone without it.
async function account() {
  const id = text(await answered("sts", "GetCallerIdentity", "2011-06-15"), "Account");
  if (!id || !/^\d{12}$/.test(id)) throw new AdapterError("invalid_response");
  let alias: string | null = null;
  try {
    alias = text(under(await answered("iam", "ListAccountAliases", "2010-05-08"), "AccountAliases"), "member");
  } catch { /* Told by its number. */ }
  const rows: Row[] = [{ id, title: alias ? `Account ${alias} (${id})` : `Account ${id}`, link: null, values: {} }];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

await serve({
  "rows.list": async ({ view, parameters, next }) => {
    if (view === "account" && next === null) return account();
    const region = parameters.region ?? "";
    if (view !== "instances" || !/^[a-z]{2,4}(-[a-z]+){1,3}-\d{1,2}$/.test(region)) throw new AdapterError("invalid_request");
    const query = `Action=DescribeInstances&MaxResults=${PAGE}${next === null ? "" : `&NextToken=${escaped(next)}`}&Version=2016-11-15`;
    const url = new URL(`https://ec2.${region}.amazonaws.com/?${query}`);
    const response = await get(url, await signed(url, region), refusal);
    if (!response.ok) { await response.body?.cancel(); throw new AdapterError("invalid_response"); }
    const answer = under(parsed((await bytes(response, 16 * 1024 * 1024)).toString("utf8")), "DescribeInstancesResponse");
    if (!answer) throw new AdapterError("invalid_response");
    // Instances come grouped by the launch that started them, which nobody looks for them by.
    const rows = items(answer, "reservationSet").flatMap((reservation) => items(reservation, "instancesSet")).map((one): Row => {
      const id = text(one, "instanceId");
      if (!id) throw new AdapterError("invalid_response");
      const named = items(one, "tagSet").find((tag) => text(tag, "key") === "Name");
      return {
        id,
        title: text(named, "value") ?? id,
        link: null,
        values: {
          state: text(under(one, "instanceState"), "name"),
          type: text(one, "instanceType"),
          zone: text(under(one, "placement"), "availabilityZone"),
          address: text(one, "ipAddress"),
          private: text(one, "privateIpAddress"),
          launched: stamp(text(one, "launchTime")),
        },
      };
    });
    return { operation: "rows.list", columns, rows, next: text(answer, "nextToken") };
  },
});
