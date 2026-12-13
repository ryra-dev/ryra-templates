import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

test("a search reads one small page of recent posts and names each author", async () => {
  const listed = await run("x", { operation: "rows.list", view: "posts", parameters: { search: "from:XDevelopers -is:retweet" }, next: "b26v89c19zqg8o3f" },
    { X_BEARER_TOKEN: "private-test-token" },
    () => ({
      data: [{
        id: "1346889436626259968", text: "Learn how to use the user Tweet timeline", author_id: "2244994945",
        created_at: "2021-01-06T18:40:40.000Z", edit_history_tweet_ids: ["1346889436626259968"],
        public_metrics: { repost_count: 3, reply_count: 1, like_count: 12, quote_count: 0, bookmark_count: 2, impression_count: 900 },
      }],
      includes: { users: [{ id: "2244994945", name: "Developers", username: "XDevelopers" }] },
      meta: { newest_id: "1346889436626259968", oldest_id: "1346889436626259968", result_count: 1, next_token: "b26v89c19zqg8o3g" },
    }));
  const asked = listed.asked[0];
  expect(asked?.url.pathname).toBe("/2/tweets/search/recent");
  expect(asked?.url.searchParams.get("query")).toBe("from:XDevelopers -is:retweet");
  expect(asked?.url.searchParams.get("max_results")).toBe("20");
  expect(asked?.url.searchParams.get("next_token")).toBe("b26v89c19zqg8o3f");
  expect(asked?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.next).toBe("b26v89c19zqg8o3g");
  expect(listed.result.rows).toEqual([{
    id: "1346889436626259968", title: "Learn how to use the user Tweet timeline",
    link: "https://x.com/XDevelopers/status/1346889436626259968",
    values: { author: "@XDevelopers", posted: "2021-01-06T18:40:40.000Z", likes: 12, reposts: 3, replies: 1, views: 900 },
  }]);
});
