import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const deployment = {
  uid: "dpl_2euZBFqxYdDMDG1jTrHFnNZ2eUVa", id: "dpl_2euZBFqxYdDMDG1jTrHFnNZ2eUVa", name: "docs",
  url: "docs-9jaeg38me.vercel.app", created: 1609492210000, createdAt: 1609492210000,
  readyState: "BUILDING", state: "BUILDING", type: "LAMBDAS", target: null, projectId: "prj_12HKQaOmR5t5Uy6vdcQsNIiZgHGB",
  ownerId: "team_nllPyCtREAqxxdyFKbbMDlxd", team: { id: "team_nllPyCtREAqxxdyFKbbMDlxd", name: "Acme", slug: "acme" },
  inspectorUrl: "https://vercel.com/acme/docs/2euZBFqxYdDMDG1jTrHFnNZ2eUVa",
  creator: { uid: "eLrCnEgbKhsHyfbiNR7E8496", username: "johndoe", email: "example@example.com" },
  meta: { githubCommitMessage: "Fix the header\n\nIt overlapped.", githubCommitRef: "main", githubCommitSha: "dc36199b2234c6586ebe05ec94078a895c707e29" },
};

test("deployments of a project are asked for in the states a view keeps, and paged by time", async () => {
  const listed = await run("vercel", {
    operation: "rows.list", view: "deployments", parameters: { project: "docs", team: "acme" },
    where: [{ key: "state", test: "is", value: "ready", not: true }], next: null,
  }, { VERCEL_TOKEN: "private-test-token" }, () => ({
    deployments: [deployment], pagination: { count: 1, next: 1609492209999, prev: null },
  }));
  const asked = listed.asked[0]?.url;
  expect(asked?.pathname).toBe("/v7/deployments");
  expect(asked?.searchParams.get("projectId")).toBe("docs");
  expect(asked?.searchParams.get("slug")).toBe("acme");
  expect(asked?.searchParams.get("state")).toBe("QUEUED,INITIALIZING,BUILDING,ERROR,CANCELED,BLOCKED");
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows[0]).toMatchObject({
    title: "Fix the header", link: deployment.inspectorUrl,
    values: { state: "building", target: "preview", branch: "main", commit: "dc36199", creator: "johndoe", created: "2021-01-01T09:10:10.000Z" },
  });
  expect(listed.result.next).toBe("1609492209999");
});
