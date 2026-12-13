import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const Post = z.object({
  id: z.string(),
  text: z.string(),
  author_id: z.string().optional(),
  created_at: z.string().optional(),
  public_metrics: z.object({
    like_count: z.number(), repost_count: z.number(), reply_count: z.number(), impression_count: z.number(),
  }).partial().optional(),
});
// X leaves `data` out of a search that found nothing.
const Found = z.object({
  data: z.array(Post).default([]),
  includes: z.object({ users: z.array(z.object({ id: z.string(), username: z.string() })).default([]) }).optional(),
  meta: z.object({ next_token: z.string().optional() }).optional(),
});

const columns: Column[] = [
  { key: "author", label: "Author", kind: "text" },
  { key: "posted", label: "Posted", kind: "date" },
  { key: "likes", label: "Likes", kind: "number" },
  { key: "reposts", label: "Reposts", kind: "number" },
  { key: "replies", label: "Replies", kind: "number" },
  { key: "views", label: "Views", kind: "number" },
];
// X bills its developer app for every post it answers, so a page is small.
const PAGE = 20;

await serve({
  "rows.list": async ({ view, parameters, next }) => {
    const search = parameters.search?.trim();
    if (view !== "posts" || !search) throw new AdapterError("invalid_request");
    const url = new URL("https://api.x.com/2/tweets/search/recent");
    url.searchParams.set("query", search);
    url.searchParams.set("max_results", String(PAGE));
    url.searchParams.set("sort_order", "recency");
    url.searchParams.set("post.fields", "created_at,author_id,public_metrics");
    url.searchParams.set("expansions", "author_id");
    url.searchParams.set("user.fields", "username");
    if (next !== null) url.searchParams.set("next_token", next);
    const found = await json(url, credential("X_BEARER_TOKEN"), Found);
    const names = new Map((found.includes?.users ?? []).map((user) => [user.id, user.username]));
    const rows = found.data.map((post): Row => {
      const author = post.author_id === undefined ? undefined : names.get(post.author_id);
      return {
        id: post.id,
        title: post.text,
        link: `https://x.com/${author ?? "i"}/status/${post.id}`,
        values: {
          author: author ? `@${author}` : null,
          posted: post.created_at ?? null,
          likes: post.public_metrics?.like_count ?? null,
          reposts: post.public_metrics?.repost_count ?? null,
          replies: post.public_metrics?.reply_count ?? null,
          views: post.public_metrics?.impression_count ?? null,
        },
      };
    });
    return { operation: "rows.list", columns, rows, next: found.meta?.next_token ?? null };
  },
});
