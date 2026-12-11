// Before committing: node scripts/check-tree.mjs --staged
// Before pushing: review git diff for EACH outgoing commit, then run
// node scripts/check-tree.mjs --commit <sha> for each. CI can scan --commit HEAD.
// Diagnostics identify paths by SHA-256 prefix. To locate a finding privately,
// hash the UTF-8 repository-relative paths in git ls-files, without newlines.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const specDigest = "4366b0a49a304a7b2767498a484d6db53b19c787c531f1c1a14a7014b1184736";
const upstreamPath = "vendor/upstream";
const upstreamUrl = "https://github.com/cognizant-ai-labs/agentic-web.git";
const upstreamPin = "7d99d6361743812963d071c65705a151e1e09293";
const maxBlobBytes = 5 * 1024 * 1024;
const digest = (value) => createHash("sha256").update(value).digest("hex");

function git(args, maxBuffer = 16 * 1024 * 1024) {
  const child = spawnSync("git", args, {
    maxBuffer, windowsHide: true, env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" },
  });
  if (child.status !== 0 || child.error) throw new Error("Git object inspection failed.");
  return child.stdout;
}

function listEntries(args) {
  const index = !args.length || (args.length === 1 && args[0] === "--staged");
  let listing;
  if (index) {
    listing = git(["ls-files", "--stage", "--full-name", "-z", "--", ":/"]);
  } else {
    if (args.length !== 2 || args[0] !== "--commit") {
      throw new Error("Usage: node scripts/check-tree.mjs [--staged | --commit <sha-or-ref>]");
    }
    const commit = git(["rev-parse", "--verify", "--end-of-options", args[1] + "^{commit}"]).toString().trim();
    listing = git(["ls-tree", "--full-tree", "-r", "-z", commit]);
  }
  return listing.toString("utf8").split("\0").filter(Boolean).map((record) => {
    const tab = record.indexOf("\t");
    const [mode, second, third] = record.slice(0, tab).split(" ");
    if (index && third !== "0") throw new Error("Unmerged index entries require review.");
    return { path: record.slice(tab + 1), mode, oid: index ? second : third };
  });
}

function privatePath(path) {
  return path.split("/").some((part) =>
    /^(?:\.env(?:$|[.-])|\.envrc$)/i.test(part) && part !== ".env.example" ||
    /^(?:\.ssh|\.aws|\.gnupg|\.secrets?|playwright-report|test-results|node_modules|\.auth|browser-profile|private[-_]data|raw[-_]prompts)$/i.test(part) ||
    /^(?:(?:credentials?|client[-_]secret|service[-_]account|auth[-_]state|storage[-_]state|cookies?)\.(?:json|ya?ml|txt|sqlite)|\.netrc|\.npmrc\.local|id_(?:rsa|ed25519|ecdsa))$/i.test(part) ||
    /\.(?:p12|pfx|key|pem|kdbx|har|log|db|sqlite3?|dmp)$/i.test(part));
}

// Report only rule categories. Content, command stderr and filenames may be private.
const credentials = [
  /-----BEGIN (?:[A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?|OPENSSH PRIVATE KEY)-----/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{45,}|sk-(?:proj-|or-v1-|ant-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{20,}|AIza[\w-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/,
  /\b(?:https?|ssh):\/\/[^\s/:@]+:[^\s/@]+@/i,
  /\bBearer\s+[a-z\d._~+/-]{20,}={0,2}/i,
];
const assignment = /(?:^|[,;{\n])\s*(?:(?:const|let|var|export)\s+)?["']?([\w.-]*(?:password|passwd|secret|token|api[_-]?key|access[_-]?key))["']?\s*[:=]\s*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([A-Za-z0-9_+/.=-]+))/gim;
const placeholder = /^(?:|null|undefined|false|true|changeme|replace[_-]?me|placeholder|example|dummy|redacted|your[_-][\w-]+|(?:test|example|dummy|fixture|synthetic|placeholder)[_-][\w-]+|<[^>]+>|\$\{[\w.-]+\})$/i;

function hasLiteralCredential(text, path) {
  if (credentials.some((rule) => rule.test(text))) return true;
  const sourceFile = /\.(?:[cm]?[jt]sx?|py|ps1)$/i.test(path);
  for (const match of text.matchAll(assignment)) {
    const quoted = match[2] ?? match[3];
    const value = quoted ?? match[4];
    if (placeholder.test(value)) continue;
    // Bare source identifiers and member references are runtime expressions.
    if (sourceFile && quoted === undefined && /^[A-Za-z_$][\w.$]*$/.test(value)) continue;
    if (value.length >= 8 && !/\s/.test(value)) return true;
  }
  return false;
}

function moduleMatches(blob) {
  const records = git(["config", "--no-includes", "--blob", blob, "--null", "--list"])
    .toString().split("\0").filter(Boolean);
  if (records.length !== 2) return false;
  const fields = records.map((record) => record.split("\n"));
  const path = fields.find(([key]) => /^submodule\.(?:upstream|vendor\/upstream)\.path$/.test(key));
  return path?.length === 2 && path[1] === upstreamPath && fields.some(([key, value, ...extra]) =>
    !extra.length && key === path[0].replace(/\.path$/, ".url") && value === upstreamUrl);
}

const reviewed = new Set();
let visitedEntries = 0;
function scan(args, history = false) {
  const entries = listEntries(args);
  const findings = [];
  const add = (entry, reason) => findings.push(reason + " at path ID " + digest(entry.path).slice(0, 12));
  const module = entries.find((entry) => entry.path === ".gitmodules");
  const linked = entries.find((entry) => entry.path === upstreamPath && entry.mode === "160000");
  if (!entries.some((entry) => entry.path === "PROJECT_SPEC.md" && entry.mode === "100644")) {
    throw new Error("The frozen PROJECT_SPEC.md is missing or has an unexpected file mode.");
  }
  if (Boolean(module) !== Boolean(linked)) throw new Error("Incomplete upstream submodule metadata.");
  for (const entry of entries) {
    if (entry.mode === "160000") {
      if (entry !== linked || entry.oid !== upstreamPin) add(entry, "Unrecognized submodule");
      continue;
    }
    if (entry.mode !== "100644" && entry.mode !== "100755") {
      add(entry, "Unexpected Git file mode");
      continue;
    }
    if (privatePath(entry.path)) add(entry, "Private or generated artifact path");
    // An identical blob may have different checks under another path.
    const classification = entry === module ? "submodule-metadata" : entry.path === "PROJECT_SPEC.md"
      ? "spec" : /\.(?:[cm]?[jt]sx?|py|ps1)$/i.test(entry.path) ? "source" : "data";
    const key = entry.oid + ":" + classification;
    if (history && reviewed.has(key)) continue;
    reviewed.add(key);
    const size = Number(git(["cat-file", "-s", entry.oid]).toString());
    if (!Number.isSafeInteger(size) || size > maxBlobBytes) {
      add(entry, "Blob exceeds the 5 MiB review threshold");
      continue;
    }
    const content = git(["cat-file", "blob", entry.oid], maxBlobBytes + 1);
    if (entry.path === "PROJECT_SPEC.md" && digest(content) !== specDigest) add(entry, "Frozen spec digest mismatch");
    if (entry === module && !moduleMatches(entry.oid)) add(entry, "Unapproved submodule configuration");
    const bom = content.length >= 2 ? content.readUInt16BE(0) : 0;
    const encoding = bom === 0xfffe ? "utf-16le" : bom === 0xfeff ? "utf-16be" : "utf-8";
    const text = new TextDecoder(encoding).decode(content);
    if (hasLiteralCredential(text, entry.path)) add(entry, "Potential credential");
    if (/(?:[A-Z]:[\\/]+Users[\\/]+(?!Public\b|Default\b|<)[^\s/\\<>"']+|\/(?:Users|home)\/(?!runner\b|<)[\w.-]+)\//i.test(text.replaceAll("\\", "/"))) {
      add(entry, "Private local home path");
    }
  }
  if (findings.length) throw new Error(findings.join("\n"));
  visitedEntries += entries.length;
  if (!history) console.log(`Tree review passed for ${entries.length} Git entries.`);
}

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--history") {
    const commits = git(["rev-list", "--all"]).toString().trim().split(/\s+/);
    const refs = git(["for-each-ref", "--format=%(objecttype) %(objectname) %(refname)"]).toString().trim().split("\n");
    let tags = 0;
    for (const commit of commits) {
      if (hasLiteralCredential(git(["cat-file", "commit", commit]).toString(), "")) throw Error("Potential credential in commit metadata");
      scan(["--commit", commit], true);
    }
    for (const ref of refs) {
      const [type, oid] = ref.split(" ");
      if (hasLiteralCredential(ref, "")) throw Error("Potential credential in reference name");
      if (type !== "tag") continue;
      tags++;
      if (hasLiteralCredential(git(["cat-file", "tag", oid]).toString(), "")) throw Error("Potential credential in tag metadata");
    }
    console.log(JSON.stringify({commits: commits.length, refs: refs.length, annotatedTags: tags,
      visitedEntries, distinctContentChecks: reviewed.size, findings: 0}));
  } else scan(args);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
