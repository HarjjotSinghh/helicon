import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MASK,
  McpInputError,
  maskArgs,
  maskText,
  maskUrl,
  mcpListError,
  parseMcpInput,
  parseMcpList,
  readServerEntry,
  serverEntry,
  withServerEnabled,
  withServerEntry,
} from "../src/mcp.js";

/** Made up for these tests, in the shape real keys have. */
const FAKE_KEY = "zq81Hd02Lm55Xc09Vb47Rt63";

const shown = (args: string[]) => maskArgs(args).map((arg) => arg.text);

describe("masking what Muse prints as it is", () => {
  it("masks keys given as arguments and leaves the rest readable", () => {
    assert.deepEqual(shown(["-y", "@scope/server@1.2.3", "--api-key", FAKE_KEY]), ["-y", "@scope/server@1.2.3", "--api-key", MASK]);
    assert.deepEqual(shown([`--token=${FAKE_KEY}`, "--port=8080"]), [`--token=${MASK}`, "--port=8080"]);
    assert.deepEqual(shown(["API_KEY=short", "NODE_ENV=production"]), [`API_KEY=${MASK}`, "NODE_ENV=production"]);
    assert.deepEqual(shown(["--header", "Authorization: Bearer abc"]), ["--header", `Authorization: ${MASK}`]);
    assert.deepEqual(shown([FAKE_KEY, "/Users/someone/projects/2024/notes"]), [MASK, "/Users/someone/projects/2024/notes"]);
  });

  it("shows a reference to a variable, which is not a secret itself", () => {
    assert.deepEqual(shown(["--api-key", "${MY_KEY}", "--header", "Authorization: Bearer ${TOKEN}"]), [
      "--api-key",
      "${MY_KEY}",
      "--header",
      "Authorization: Bearer ${TOKEN}",
    ]);
  });

  it("does not take a flag after a secret flag for its value", () => {
    assert.deepEqual(shown(["--token", "--verbose", "fast"]), ["--token", "--verbose", "fast"]);
  });

  it("masks passwords, secret query values and key-like path parts in an address", () => {
    assert.deepEqual(maskUrl("https://mcp.example.com/v1/mcp?region=eu"), {
      text: "https://mcp.example.com/v1/mcp?region=eu",
      masked: false,
    });
    assert.equal(maskUrl("https://mcp.example.com/mcp?region=eu&apiKey=abc").text, `https://mcp.example.com/mcp?region=eu&apiKey=${MASK}`);
    assert.equal(maskUrl("https://me:pw@mcp.example.com/mcp").text, `https://${MASK}@mcp.example.com/mcp`);
    assert.equal(maskUrl(`https://mcp.example.com/s/${FAKE_KEY}/mcp`).text, `https://mcp.example.com/s/${MASK}/mcp`);
    assert.equal(maskUrl("postgresql://admin:hunter2@localhost/db").text, `postgresql://${MASK}@localhost/db`);
  });

  it("masks a secret inside a setting that is itself a setting", () => {
    assert.deepEqual(shown(["--header=Authorization: Bearer abc", "--env=API_KEY=abc", "--set=a=b=token=abc", "-HX-Api-Key: abc"]), [
      `--header=Authorization: ${MASK}`,
      `--env=API_KEY=${MASK}`,
      `--set=a=b=token=${MASK}`,
      `-HX-Api-Key: ${MASK}`,
    ]);
    assert.deepEqual(shown(["--header=Authorization: Bearer ${TOKEN}", "--env=MODE=fast", "note: a b", "C:\\tools\\a=b"]), [
      "--header=Authorization: Bearer ${TOKEN}",
      "--env=MODE=fast",
      "note: a b",
      "C:\\tools\\a=b",
    ]);
  });

  it("masks secrets in a whole command or JSON given as one argument", () => {
    assert.deepEqual(shown(["-c", "server --token abc --port 80", '--config={"apiKey":"abc","port":80}', `${FAKE_KEY}==`]), [
      "-c",
      `server --token ${MASK} --port 80`,
      `--config={"apiKey":"${MASK}","port":80}`,
      MASK,
    ]);
    assert.ok(shown([`${"a=".repeat(50_000)}abc`])[0]!.endsWith(MASK));
  });

  it("masks a sign-in with a quote or a space in it", () => {
    const safe = `https://${MASK}@example.com/mcp`;
    assert.deepEqual(shown(["https://me:it's@example.com/mcp", '--url=https://me:a"b@example.com/mcp', "https://me:a b@example.com/mcp"]), [
      safe,
      `--url=${safe}`,
      safe,
    ]);
    assert.equal(maskText("could not reach https://me:it's@example.com/mcp twice"), `could not reach ${safe} twice`);
    assert.deepEqual(shown(['["http://localhost:3000","@scope/tool"]', "https://${env:SIGN_IN}@example.com"]), [
      '["http://localhost:3000","@scope/tool"]',
      "https://${env:SIGN_IN}@example.com",
    ]);
    assert.ok(maskText(`x${"://a:".repeat(20_000)}`));
  });

  it("masks only the secret part of an address, wherever else its text appears", () => {
    assert.equal(maskUrl("https://api.example.com/api?token=api").text, `https://api.example.com/api?token=${MASK}`);
    assert.equal(maskUrl("https://e:e@example.com/e").text, `https://${MASK}@example.com/e`);
    assert.equal(maskUrl(`https://example.com/%7A${FAKE_KEY.slice(1)}/mcp`).text, `https://example.com/${MASK}/mcp`);
    assert.equal(maskUrl("https://${HOST}/mcp?accessToken=abc&team=${TEAM}#access_token=abc").text, `https://\${HOST}/mcp?accessToken=${MASK}&team=\${TEAM}#access_token=${MASK}`);
    assert.equal(maskUrl("postgres://me:p/w@localhost/db").text, `postgres://${MASK}`);
    assert.equal(maskUrl("npm:tool@1.2.3").text, "npm:tool@1.2.3");
  });

  it("masks a secret in a message by the name in front of it", () => {
    for (const [said, expected] of [
      ["failed to connect with --password hunter2", `failed to connect with --password ${MASK}`],
      ['ran server --password "hunter 2" --port 80', `ran server --password "${MASK}" --port 80`],
      ["Authorization: Bearer hunter2 was refused", `Authorization: Bearer ${MASK} was refused`],
      ["sent Bearer hunter2.", `sent Bearer ${MASK}.`],
      ['["--token","hunter2","--port","80"]', `["--token","${MASK}","--port","80"]`],
      ['{"password":"hunter2","port":1}', `{"password":"${MASK}","port":1}`],
      ["DB_PASSWORD=hunter2 server", `DB_PASSWORD=${MASK} server`],
      ["GET /mcp?token=hunter2&page=1 404", `GET /mcp?token=${MASK}&page=1 404`],
    ] as const) {
      assert.equal(maskText(said), expected);
    }
  });

  it("leaves messages without a secret as they are", () => {
    for (const said of [
      "invalid_token: The access token expired",
      'Bearer error="invalid_token", scope="read"',
      "a value is required for '--token <TOKEN>'",
      "--password --port 80",
      "Authorization: Bearer ${API_TOKEN}",
      "connection refused: 127.0.0.1:80",
    ]) {
      assert.equal(maskText(said), said);
    }
  });
});

describe("muse mcp list --json", () => {
  const list = {
    servers: [
      { name: "files", enabled: true, required: false, type: "stdio", command: "npx", args: ["-y", "x"], env: { ROOT: "[REDACTED]" }, source: "user", auth: null },
      { name: "docs", enabled: false, type: "streamable-http", url: "https://docs.example.com/mcp", headers: { "X-Team": "[REDACTED]" }, source: "/w/.mcp.json", auth: "logged-out" },
      { type: "stdio" },
    ],
  };

  it("reads each server, with noise before the JSON", () => {
    const rows = parseMcpList(`shell greeting\n${JSON.stringify(list)}\n`);
    assert.equal(rows?.length, 2);
    assert.match(rows![0]!.revision, /^[0-9a-f]{32}$/);
    assert.deepEqual(rows![0], {
      name: "files",
      enabled: true,
      required: false,
      transport: "stdio",
      command: "npx",
      args: [
        { text: "-y", masked: false },
        { text: "x", masked: false },
      ],
      url: null,
      urlMasked: false,
      env: ["ROOT"],
      headers: [],
      source: "user",
      auth: "none",
      revision: rows![0]!.revision,
      file: null,
    });
    assert.equal(rows![1]!.source, "project");
    assert.equal(rows![1]!.file, "/w/.mcp.json");
    assert.equal(rows![1]!.enabled, false);
    assert.equal(rows![1]!.auth, "logged-out");
  });

  it("does not take the note Muse prints for a hidden address for the address", () => {
    const [row] = parseMcpList(JSON.stringify({ servers: [{ name: "off", enabled: false, url: "[REDACTED_URL]", source: "user" }] }))!;
    assert.deepEqual([row!.transport, row!.url, row!.urlMasked], ["http", MASK, true]);
  });

  it("tells output that is not a list from an empty list", () => {
    assert.deepEqual(parseMcpList('{"servers":[]}'), []);
    assert.equal(parseMcpList(""), null);
    assert.equal(parseMcpList("error: unrecognized subcommand 'mcp'"), null);
    assert.equal(parseMcpList('{"error":{"kind":"x"}}'), null);
  });

  it("says which file Muse could not read", () => {
    const out = '{"error":{"kind":"mcp_configuration_fault","source":"/h/settings.json","failure":"invalid_json"}}';
    assert.equal(mcpListError(out), "Muse could not read /h/settings.json: invalid json.");
    assert.equal(mcpListError("nonsense"), null);
  });
});

describe("what the add and edit forms send", () => {
  const input = (body: Record<string, unknown>) => parseMcpInput({ name: "files", transport: "stdio", command: "npx", ...body });

  it("refuses what Muse could not use, in words for the form", () => {
    for (const [body, message] of [
      [{ name: "" }, /name/],
      [{ name: "../x/y" }, /name/],
      [{ command: " " }, /command/],
      [{ transport: "http", url: "docs.example.com" }, /https:\/\//],
      [{ transport: "http", url: "file:///etc/passwd" }, /https:\/\//],
      [{ values: [{ name: "BAD-NAME", value: "x" }] }, /variable name/],
      [{ transport: "http", url: "https://a.b", values: [{ name: "a b", value: "x" }] }, /header name/],
      [{ values: [{ name: "A", value: "1" }, { name: "A", value: "2" }] }, /twice/],
      [{ values: [{ name: "A" }] }, /value for A/],
      [{ args: [4] }, /argument/],
    ] as [Record<string, unknown>, RegExp][]) {
      assert.throws(() => input(body), (error: unknown) => error instanceof McpInputError && message.test(error.message));
    }
  });

  it("keeps saved values it was not shown, and settings Helicon does not know", () => {
    const previous = { type: "stdio", command: "npx", args: ["-y", "old", "--api-key", "s3cret"], env: { TOKEN: "t0ken", OLD: "x" }, tool_timeout_sec: 90 };
    const next = serverEntry(
      input({
        args: ["-y", "new", "--api-key", { keep: 3 }],
        values: [{ name: "TOKEN", value: { keep: true } }, { name: "MODE", value: "fast" }],
      }),
      previous,
    );
    assert.deepEqual(next, {
      type: "stdio",
      command: "npx",
      args: ["-y", "new", "--api-key", "s3cret"],
      env: { TOKEN: "t0ken", MODE: "fast" },
      tool_timeout_sec: 90,
    });
    assert.throws(() => serverEntry(input({ args: [{ keep: 9 }] }), previous), McpInputError);
    assert.throws(() => serverEntry(input({ values: [{ name: "GONE", value: { keep: true } }] }), previous), McpInputError);

    const saved = { url: "https://a.example.com/mcp", headers: { "X-Key": "k" } };
    const moved = (url: string, value: unknown) => serverEntry(input({ transport: "http", url, values: [{ name: "X-Key", value }] }), saved);
    assert.deepEqual(moved("https://a.example.com/v2/mcp", { keep: true })["headers"], { "X-Key": "k" });
    assert.throws(() => moved("https://b.example.com/mcp", { keep: true }), /different site.*X-Key/);
    assert.deepEqual(moved("https://b.example.com/mcp", "typed")["headers"], { "X-Key": "typed" });
  });

  it("switches a server from a command to an address without leaving the old one behind", () => {
    const next = serverEntry(input({ transport: "http", url: "https://a.b/mcp", values: [{ name: "X-Key", value: "k" }] }), {
      command: "npx",
      args: ["x"],
      env: { A: "1" },
    });
    assert.deepEqual(next, { type: "streamable-http", url: "https://a.b/mcp", headers: { "X-Key": "k" } });
  });
});

describe("the settings file", () => {
  it("starts a file Muse will accept", () => {
    const entry = { type: "stdio", command: "x", args: [] };
    assert.deepEqual(JSON.parse(withServerEntry(null, "a", entry, "user")), { schema_version: 1, mcpServers: { a: entry } });
    assert.deepEqual(JSON.parse(withServerEntry(null, "a", entry, "project")), { mcpServers: { a: entry } });
  });

  it("changes one server and keeps the rest of the file, its order and its indentation", () => {
    const text = `${JSON.stringify({ schema_version: 1, model: "m", mcpServers: { a: { command: "a", future: [1] }, b: { command: "b" } }, theme: "t" }, null, 4)}\n`;
    const off = withServerEnabled(text, "a", false, "user")!;
    assert.equal(off, `${JSON.stringify({ schema_version: 1, model: "m", mcpServers: { a: { command: "a", future: [1], enabled: false }, b: { command: "b" } }, theme: "t" }, null, 4)}\n`);
    assert.equal(withServerEnabled(off, "a", true, "user"), text);
    assert.deepEqual(readServerEntry(withServerEntry(text, "a", null, "user"), "a"), null);
    assert.equal(withServerEnabled(text, "missing", false, "user"), null);
  });

  it("leaves a file it cannot read alone", () => {
    assert.throws(() => withServerEntry("{ // note\n}", "a", {}, "user"), McpInputError);
    assert.throws(() => withServerEntry('{"mcpServers":[]}', "a", {}, "user"), McpInputError);
  });

  it("treats a server called like an object built-in as only a name", () => {
    assert.equal(readServerEntry('{"mcpServers":{}}', "constructor"), null);
    const text = withServerEntry(null, "__proto__", { command: "x" }, "user");
    assert.deepEqual(readServerEntry(text, "__proto__"), { command: "x" });
  });
});
