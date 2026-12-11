import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scanner = fileURLToPath(new URL("../scripts/check-tree.mjs", import.meta.url));
const spec = fileURLToPath(new URL("../PROJECT_SPEC.md", import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "agentshield-review-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(root, "empty.gitconfig") };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) delete env[name];
  function run(bin, args) {
    const result = spawnSync(bin, args, { cwd: root, env, encoding: "utf8", windowsHide: true });
    assert.ifError(result.error);
    return { code: result.status, output: result.stdout + result.stderr };
  }
  function git(...args) {
    const result = run("git", args);
    assert.equal(result.code, 0, "Fixture Git operation failed");
  }
  git("init", "-q");
  git("config", "user.name", "AgentShield Test");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "core.autocrlf", "false");
  copyFileSync(spec, join(root, "PROJECT_SPEC.md"));
  git("add", "--", "PROJECT_SPEC.md");
  git("commit", "-qm", "Fixture baseline");
  return {
    git,
    write: (path, bytes) => writeFileSync(join(root, path), bytes),
    scan: (...args) => run(process.execPath, [scanner, ...args]),
  };
}

function expectFinding(result, category, privateText) {
  assert.equal(result.code, 1);
  assert.match(result.output, category);
  if (privateText) assert.equal(result.output.includes(privateText), false);
}

test("index and committed snapshots are inspected independently of the working tree", t => {
  const { git, write, scan } = fixture(t);
  const marker = "gh" + "p_" + "9".repeat(36);
  write("draft.txt", marker);
  assert.equal(scan("--staged").code, 0);
  git("add", "--", "draft.txt");
  write("draft.txt", "reviewed\n");
  expectFinding(scan("--staged"), /Potential credential/, marker);
  assert.equal(scan("--commit", "HEAD").code, 0);
  git("commit", "-qm", "Disposable fixture");
  git("add", "--", "draft.txt");
  assert.equal(scan("--staged").code, 0);
  expectFinding(scan("--commit", "HEAD"), /Potential credential/, marker);
});

test("private filenames and generated artifacts do not enter diagnostics", t => {
  const { git, write, scan } = fixture(t);
  const path = ".env.private-contact";
  write(path, "safe\n");
  git("add", "--", path);
  expectFinding(scan(), /Private or generated artifact path/, path);
});

test("a blob over the review size limit is refused", t => {
  const { git, write, scan } = fixture(t);
  write("dump.bin", Buffer.alloc(5 * 1024 * 1024 + 1));
  git("add", "--", "dump.bin");
  expectFinding(scan(), /5 MiB review threshold/);
});

test("modified frozen specification fails its digest check", t => {
  const { git, write, scan } = fixture(t);
  write("PROJECT_SPEC.md", "fixture\n");
  git("add", "--", "PROJECT_SPEC.md");
  expectFinding(scan(), /Frozen spec digest mismatch/);
});

test("owner home paths are redacted, while declared placeholders pass", t => {
  const { git, write, scan } = fixture(t);
  write(".env.example", "API_KEY=<set-by-user>\n");
  git("add", "--", ".env.example");
  assert.equal(scan().code, 0);
  const name = "test-user-private";
  write("sample.txt", ["C:", "Users", name, "downloads"].join("\\"));
  git("add", "--", "sample.txt");
  expectFinding(scan(), /Private local home path/, name);
});

test("BOM-marked UTF-16 and unquoted configuration literals receive the same checks", t => {
  const { git, write, scan } = fixture(t);
  const value = "unsafe" + "value" + "example";
  const body = "API_" + "KEY=" + value;
  const le = Buffer.from("\ufeff" + body, "utf16le");
  for (const bytes of [le, Buffer.from(le).swap16(), Buffer.from(body)]) {
    write("sample.properties", bytes);
    git("add", "--", "sample.properties");
    expectFinding(scan(), /Potential credential/, value);
  }
});

test("submodule URL and revision must match the public upstream pin", t => {
  const { git, write, scan } = fixture(t);
  const path = "vendor/upstream";
  const pin = "7d99d6361743812963d071c65705a151e1e09293";
  const modules = url => '[submodule "upstream"]\n\tpath = ' + path + "\n\turl = " + url + "\n";
  git("update-index", "--add", "--cacheinfo", "160000," + pin + "," + path);
  expectFinding(scan(), /Incomplete upstream submodule/);
  write(".gitmodules", modules("https://example.invalid/unrelated.git"));
  git("add", "--", ".gitmodules");
  expectFinding(scan(), /Unapproved submodule/);
  write(".gitmodules", modules("https://github.com/cognizant-ai-labs/agentic-web.git"));
  git("add", "--", ".gitmodules");
  assert.equal(scan().code, 0);
  git("update-index", "--cacheinfo", "160000," + "b".repeat(40) + "," + path);
  expectFinding(scan(), /Unrecognized submodule/);
});
