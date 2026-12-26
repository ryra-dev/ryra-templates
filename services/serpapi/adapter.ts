import { AdapterError, credential, serve, z } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const Account = z.object({ account_id: z.string(), account_email: z.string() });

await serve({
  "rows.list": async ({ view, next }) => {
    if (view !== "account" || next !== null) throw new AdapterError("invalid_request");
    // The one request SerpApi does not count against the plan.
    const url = new URL("https://serpapi.com/account.json");
    url.searchParams.set("api_key", credential("SERPAPI_API_KEY"));
    const account = await json(url, {}, Account);
    return { operation: "rows.list", columns: [], rows: [{ id: account.account_id, title: `Account ${account.account_email}`, link: null, values: {} }], next: null };
  },
});
