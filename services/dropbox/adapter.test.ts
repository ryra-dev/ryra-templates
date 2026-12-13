import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const file = {
  ".tag": "file", name: "Prime_Numbers.txt", id: "id:a4ayc_80_OEAAAAAAAAAXw", path_lower: "/homework/math/prime_numbers.txt",
  path_display: "/Homework/math/Prime_Numbers.txt", client_modified: "2015-05-12T15:50:38Z", server_modified: "2015-05-12T15:50:38Z",
  rev: "a1c10ce0dd78", size: 7, is_downloadable: true,
};
const folder = { ".tag": "folder", name: "math", id: "id:a4ayc_80_OEAAAAAAAAAXz", path_lower: "/homework/math", path_display: "/Homework/math" };

test("a folder is listed and a file downloaded through a temporary link that carries no credential", async () => {
  const environment = { DROPBOX_ACCESS_TOKEN: "private-test-token", DROPBOX_ACCOUNT_EMAIL: "ada@example.com" };
  const listed = await run("dropbox", { operation: "files.list", location: { kind: "root" }, next: null }, environment,
    () => ({ entries: [folder, file, { ".tag": "deleted", name: "old.txt" }], cursor: "ZtkX9_EHj3x7PMkVuFIhwKYXEpwpLwyxp9vMKomUhllil9q7eWiAu", has_more: true }));
  expect(listed.asked[0]?.url.href).toBe("https://api.dropboxapi.com/2/files/list_folder");
  expect(listed.asked[0]?.body).toEqual({ path: "", limit: 100 });
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.files).toEqual([
    { id: { drive: "", item: folder.id }, name: "math", kind: "folder", size: 0, mime: null, source_url: "https://www.dropbox.com/home/Homework/math" },
    { id: { drive: "", item: file.id }, name: "Prime_Numbers.txt", kind: "file", size: 7, mime: null, source_url: "https://www.dropbox.com/home/Homework/math?preview=Prime_Numbers.txt" },
  ]);
  expect(listed.result.next).toBe("ZtkX9_EHj3x7PMkVuFIhwKYXEpwpLwyxp9vMKomUhllil9q7eWiAu");

  const link = "https://uc0123456789.dl.dropboxusercontent.com/cd/0/get/temporary";
  const downloaded = await run("dropbox", { operation: "files.download", id: { drive: "", item: file.id } }, environment,
    ({ url }) => url.href === link ? "2 3 5 7" : { metadata: file, link });
  expect(downloaded.asked[0]?.body).toEqual({ path: file.id });
  expect(downloaded.asked[1]?.url.href).toBe(link);
  expect(downloaded.asked[1]?.headers.get("authorization")).toBeNull();
  expect(Buffer.from(downloaded.result.data, "base64").toString()).toBe('"2 3 5 7"');
});
