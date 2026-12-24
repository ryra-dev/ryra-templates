import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
const environment = { TELEGRAM_BOT_TOKEN: "123456:ABC-DEF1234ghIkl" };

test("a bot is told by its username, and a token Telegram does not know is refused", async () => {
  const told = await run("telegram", request, environment,
    () => ({ ok: true, result: { id: 123456, is_bot: true, first_name: "Front desk", username: "front_desk_bot" } }));
  expect(told.asked[0]?.url.href).toBe("https://api.telegram.org/bot123456:ABC-DEF1234ghIkl/getMe");
  expect(told.result.rows).toEqual([{ id: "123456", title: "Bot @front_desk_bot", link: null, values: {} }]);

  // Both as api.telegram.org answered on 2026-12-24.
  for (const [status, description] of [[401, "Unauthorized"], [404, "Not Found"]] as const) {
    const refused = await run("telegram", request, environment, () => ({ status, body: { ok: false, error_code: status, description } }));
    expect(refused.result).toEqual({ operation: "error", code: "unauthorized" });
  }
  const malformed = await run("telegram", request, { TELEGRAM_BOT_TOKEN: "../elsewhere" }, () => ({}));
  expect(malformed.result).toEqual({ operation: "error", code: "unauthorized" });
  expect(malformed.asked).toEqual([]);
});
