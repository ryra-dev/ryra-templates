import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

// Domain of https://api.domeneshop.no/docs
const Domain = z.object({
  id: z.number(),
  domain: z.string(),
  status: z.string().optional(),
  expiry_date: z.string().optional(),
  registered_date: z.string().optional(),
  renew: z.boolean().optional(),
  nameservers: z.array(z.string()).optional(),
});

const columns: Column[] = [
  { key: "status", label: "Status", kind: "text" },
  { key: "expires", label: "Expires", kind: "date" },
  { key: "renews", label: "Renews", kind: "text" },
  { key: "registered", label: "Registered", kind: "date" },
  { key: "nameservers", label: "Name servers", kind: "list" },
];

// Domeneshop answers every domain at once, so words keep those whose name holds each one.
await serve({
  "rows.list": async ({ view, words, next }) => {
    if (view !== "domains" || next !== null) throw new AdapterError("invalid_request");
    const basic = Buffer.from(`${credential("DOMENESHOP_API_TOKEN")}:${credential("DOMENESHOP_API_SECRET")}`).toString("base64");
    const listed = await json(new URL("https://api.domeneshop.no/v0/domains"), { Authorization: `Basic ${basic}` }, z.array(Domain));
    const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const rows = listed
      .filter((one) => wanted.every((word) => one.domain.toLowerCase().includes(word)))
      .map((one): Row => ({
        id: String(one.id),
        title: one.domain,
        link: null,
        values: {
          status: one.status ?? null,
          expires: one.expiry_date ?? null,
          renews: one.renew === undefined ? null : one.renew ? "yes" : "no",
          registered: one.registered_date ?? null,
          nameservers: one.nameservers ?? [],
        },
      }));
    return { operation: "rows.list", columns, rows, next: null };
  },
});
