import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const design = {
  id: "DAFVztcvd9z", title: "My summer holiday",
  owner: { user_id: "auDAbliZ2rQNNOsUl5OLu", team_id: "Oi2RJILTrKk0KRhRUZozX" },
  thumbnail: { width: 595, height: 335, url: "https://document-export.canva.com/thumbnail/0001.png" },
  urls: {
    edit_url: "https://www.canva.com/api/design/eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0/edit",
    view_url: "https://www.canva.com/api/design/eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0/view",
  },
  created_at: 1377396000, updated_at: 1692928800, page_count: 5, design_types: ["presentation"],
};

test("designs are found by Canva's own search, the last changed first, each opening to edit", async () => {
  const listed = await run("canva", {
    operation: "rows.list", view: "designs", parameters: { ownership: "owned" }, words: "holiday", next: "RkFGMgXlsVTDbMd",
  }, { CANVA_ACCESS_TOKEN: "private-test-token" }, () => ({ items: [design], continuation: "RkFGMgXlsVTDbMe" }));
  const asked = listed.asked[0]!;
  expect(asked.url.pathname).toBe("/rest/v1/designs");
  expect(Object.fromEntries(asked.url.searchParams)).toEqual({
    ownership: "owned", sort_by: "modified_descending", limit: "100", query: "holiday", continuation: "RkFGMgXlsVTDbMd",
  });
  expect(asked.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows[0]).toEqual({
    id: "DAFVztcvd9z", title: "My summer holiday", link: design.urls.edit_url,
    values: { type: "presentation", pages: 5, updated: "2023-08-25T02:00:00.000Z" },
  });
  expect(listed.result.next).toBe("RkFGMgXlsVTDbMe");
});
