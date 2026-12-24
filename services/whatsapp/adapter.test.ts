import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
const environment = { WHATSAPP_ACCESS_TOKEN: "private-test-token", WHATSAPP_PHONE_NUMBER_ID: "7794189252778687" };
const refusal = (code: number) => ({ status: 400, body: { error: { message: "", type: "OAuthException", code, fbtrace_id: "AXsgnV2Cm3ZMGF3dF_cfYIn" } } });

test("a number is told by its business, and a bad token is told from a bad number", async () => {
  const told = await run("whatsapp", request, environment,
    () => ({ id: "7794189252778687", display_phone_number: "+1 555-179-7781", verified_name: "Jasper's Market" }), ["WHATSAPP_PHONE_NUMBER_ID"]);
  expect(told.asked[0]?.url.href).toBe("https://graph.facebook.com/v26.0/7794189252778687?fields=id,display_phone_number,verified_name");
  expect(told.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(told.result.rows).toEqual([{ id: "7794189252778687", title: "Jasper's Market (+1 555-179-7781)", link: null, values: {} }]);

  expect((await run("whatsapp", request, environment, () => refusal(190))).result).toEqual({ operation: "error", code: "unauthorized" });
  expect((await run("whatsapp", request, environment, () => refusal(100))).result).toEqual({ operation: "error", code: "not_found" });
});
