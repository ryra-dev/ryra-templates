import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const types = ["presentation", "doc", "whiteboard", "sheet", "email", "custom", "unknown"] as const;
const Design = z.object({
  id: z.string(),
  title: z.string().optional(),
  urls: z.object({ edit_url: z.string(), view_url: z.string() }),
  updated_at: z.number().int(),
  page_count: z.number().int().optional(),
  // Canva says the list of types grows; one it has not named yet reads as unknown.
  design_types: z.array(z.string()),
});
const Listed = z.object({ items: z.array(Design), continuation: z.string().optional() });

const columns: Column[] = [
  { key: "type", label: "Type", kind: { choice: [...types] } },
  { key: "pages", label: "Pages", kind: "number" },
  { key: "updated", label: "Updated", kind: "date" },
];
const ownerships = ["any", "owned", "shared"];

await serve({
  "rows.list": async ({ view, parameters, words, next }) => {
    const ownership = parameters.ownership || "any";
    if (view !== "designs" || !ownerships.includes(ownership)) throw new AdapterError("invalid_request");
    const url = new URL("https://api.canva.com/rest/v1/designs");
    url.searchParams.set("ownership", ownership);
    url.searchParams.set("sort_by", "modified_descending");
    url.searchParams.set("limit", "100");
    if (words) url.searchParams.set("query", words.slice(0, 255));
    if (next !== null) url.searchParams.set("continuation", next);
    const listed = await json(url, credential("CANVA_ACCESS_TOKEN"), Listed);
    const rows = listed.items.map((one): Row => {
      const type = one.design_types[0] ?? "unknown";
      return {
        id: one.id,
        title: one.title ?? "",
        // A temporary address, good for thirty days, that opens the design to edit as this person.
        link: one.urls.edit_url.startsWith("https://www.canva.com/") ? one.urls.edit_url : null,
        values: {
          type: (types as readonly string[]).includes(type) ? type : "unknown",
          pages: one.page_count ?? null,
          updated: new Date(one.updated_at * 1000).toISOString(),
        },
      };
    });
    return { operation: "rows.list", columns, rows, next: listed.continuation ?? null };
  },
});
