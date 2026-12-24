import { AdapterError, credential, serve, z } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const Me = z.object({ result: z.object({ id: z.number().int(), first_name: z.string(), username: z.string().optional() }) });

await serve({
  "rows.list": async ({ view, next }) => {
    if (view !== "account" || next !== null) throw new AdapterError("invalid_request");
    const token = credential("TELEGRAM_BOT_TOKEN");
    // Anything else in a path is another address, or a token Telegram answers 404 to.
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new AdapterError("unauthorized");
    const { result } = await json(new URL(`https://api.telegram.org/bot${token}/getMe`), {}, Me, undefined,
      async (refusal) => refusal.status === 404 ? "unauthorized" : undefined);
    const title = result.username === undefined ? `Bot ${result.first_name}` : `Bot @${result.username}`;
    return { operation: "rows.list", columns: [], rows: [{ id: String(result.id), title, link: null, values: {} }], next: null };
  },
});
