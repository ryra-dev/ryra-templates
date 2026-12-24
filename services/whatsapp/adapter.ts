import { AdapterError, credential, serve, z } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const PhoneNumber = z.object({ id: z.string(), display_phone_number: z.string(), verified_name: z.string().optional() });
const Refusal = z.object({ error: z.object({ code: z.number().int() }) });

await serve({
  "rows.list": async ({ view, next }) => {
    if (view !== "account" || next !== null) throw new AdapterError("invalid_request");
    const id = credential("WHATSAPP_PHONE_NUMBER_ID");
    if (!/^\d+$/.test(id)) throw new AdapterError("not_found");
    const url = new URL(`https://graph.facebook.com/v26.0/${id}?fields=id,display_phone_number,verified_name`);
    const number = await json(url, credential("WHATSAPP_ACCESS_TOKEN"), PhoneNumber, undefined, async (refusal) => {
      // Meta answers 400 to an expired token and to an ID the token does not reach alike.
      const said = Refusal.safeParse(await refusal.json().catch(() => undefined));
      return said.success ? ({ 190: "unauthorized", 100: "not_found" } as const)[said.data.error.code as 190 | 100] : undefined;
    });
    const title = number.verified_name === undefined ? number.display_phone_number : `${number.verified_name} (${number.display_phone_number})`;
    return { operation: "rows.list", columns: [], rows: [{ id: number.id, title, link: null, values: {} }], next: null };
  },
});
