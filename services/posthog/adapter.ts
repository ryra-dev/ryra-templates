import { AdapterError, z } from "../../adapters/src/index.ts";
import { selfRegistered, serveAuth } from "../../adapters/src/auth.ts";
import { json } from "../../adapters/src/http.ts";

// A sign-in is good in the cloud that gave it only, as a personal API key is.
const region = process.argv[2];
if (region !== "us" && region !== "eu") throw new AdapterError("invalid_request");
const cloud = `https://${region}.posthog.com`;

// An access token reaches what was asked for here and no more, where a personal API key reaches
// what its maker ticked: the everyday reads and writes of a project, and nothing of its billing,
// members or keys.
const scope = [
  "user:read", "organization:read", "project:read", "query:read", "person:read", "cohort:read",
  "event_definition:read", "property_definition:read", "session_recording:read", "error_tracking:read",
  "insight:read", "insight:write", "dashboard:read", "dashboard:write", "annotation:read", "annotation:write",
  "feature_flag:read", "feature_flag:write", "experiment:read", "experiment:write", "survey:read", "survey:write",
].join(" ");

await serveAuth(selfRegistered({
  register: `${cloud}/oauth/register/`, authorize: `${cloud}/oauth/authorize/`, token: `${cloud}/oauth/token/`,
  field: "api_key", scope,
  check: (access) => json(new URL(`${cloud}/api/users/@me/`), access, z.object({ uuid: z.string() })),
}));
