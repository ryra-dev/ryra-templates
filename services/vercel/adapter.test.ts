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

// A token's own metadata, a team and the user, with the fields https://openapi.vercel.sh requires
// of AuthToken, Team and AuthUser that the adapter reads, and its example identifiers.
test("a token made for one team is told by that team, and any other by its owner", async () => {
  const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
  const environment = { VERCEL_TOKEN: "private-test-token" };
  const token = (scopes: object[]) => ({ token: { id: "5d9f2ebd38ddca62e5d51e9c1704c72530bdc8bfdd41e782a6687c48399e8391", name: "ryra", type: "token", activeAt: 1632816536002, createdAt: 1632816536002, scopes } });
  const vercel = (scopes: object[]) => ({ url }: { url: URL }) =>
    url.pathname === "/v5/user/tokens/current" ? token(scopes)
      : url.pathname === "/v2/user" ? { user: { id: "AEIIDYVk59zbFF2Sxfyxxmua", email: "me@example.com", name: null, username: "jane-doe", defaultTeamId: null } }
        : { id: "team_nllPyCtREAqxxdyFKbbMDlxd", slug: "my-team", name: "My Team" };

  const team = await run("vercel", request, environment, vercel([{ type: "team", teamId: "team_nllPyCtREAqxxdyFKbbMDlxd", createdAt: 1632816536002 }]));
  expect(team.asked.map((one) => one.url.pathname)).toEqual(["/v5/user/tokens/current", "/v2/teams/team_nllPyCtREAqxxdyFKbbMDlxd"]);
  expect(team.asked[1]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(team.result.rows).toEqual([{ id: "team_nllPyCtREAqxxdyFKbbMDlxd", title: "Team My Team", link: null, values: {} }]);

  const whole = await run("vercel", request, environment, vercel([{ type: "user", createdAt: 1632816536002 }]));
  expect(whole.asked.map((one) => one.url.pathname)).toEqual(["/v5/user/tokens/current", "/v2/user"]);
  expect(whole.result.rows).toEqual([{ id: "AEIIDYVk59zbFF2Sxfyxxmua", title: "Account jane-doe", link: null, values: {} }]);
});
