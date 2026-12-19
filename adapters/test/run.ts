import { join } from "node:path";

// What the provider is asked: the address the adapter meant, and what it sent there.
export type Asked = { url: URL; method: string; headers: Headers; body: unknown };
// What the provider answers: a body as JSON, a status with one, or a response of its own from a
// provider that does not answer JSON.
export type Answered = unknown | { status: number; body: unknown } | Response;

const status = (answer: Answered): answer is { status: number; body: unknown } =>
  typeof answer === "object" && answer !== null && "status" in answer && "body" in answer;

// One request to a service's adapter as Ryra sends it, with a provider that answers from
// `provider`. Gives what the adapter answered and every request the provider saw, in order.
// Every environment value is a credential the answer must not hold, but for those named in
// `shown`: a site or a shop's address, which a row's link is right to carry. `args` is what the
// index's command gives an adapter after its name, where it gives it any.
export async function run(
  service: string, request: object, environment: Record<string, string>,
  provider: (asked: Asked) => Answered, shown: string[] = [], args: string[] = [],
): Promise<{ result: any; asked: Asked[] }> {
  const asked: Asked[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (incoming) => {
      const text = await incoming.text();
      let body: unknown = text;
      try { body = JSON.parse(text); } catch { /* A form or nothing stays as text. */ }
      const one = { url: new URL(incoming.headers.get("x-original-url") ?? ""), method: incoming.method, headers: incoming.headers, body };
      asked.push(one);
      const answer = provider(one);
      if (answer instanceof Response) return answer;
      return status(answer) ? Response.json(answer.body, { status: answer.status }) : Response.json(answer);
    },
  });
  try {
    const root = join(import.meta.dir, "../..");
    const child = Bun.spawn(
      ["bun", "--no-install", "--preload", join(import.meta.dir, "preload.ts"), join(root, "services", service, "adapter.ts"), ...args],
      { stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "", ...environment, RYRA_ADAPTER_FIXTURE: `http://127.0.0.1:${server.port}` } },
    );
    child.stdin.write(JSON.stringify({ version: 1, request }));
    child.stdin.end();
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0 || err !== "") throw new Error(`adapter ${service} ended ${code}: ${err}`);
    for (const [name, secret] of Object.entries(environment)) {
      if (!shown.includes(name) && out.includes(secret)) throw new Error(`adapter ${service} answered with a credential`);
    }
    return { result: JSON.parse(out).result, asked };
  } finally { await server.stop(true); }
}
