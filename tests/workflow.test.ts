import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve("dist/cli.js");

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    windowsHide: true,
  });
  return stdout.trim();
}

async function runXmem(
  cwd: string,
  args: string[],
  envOverrides: Record<string, string | undefined> = {}
): Promise<{ stdout: string; stderr: string }> {
  const mergedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    XMEM_DISABLE_CLIPBOARD: "1",
    ...envOverrides,
  };
  return execFileAsync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env: mergedEnv,
    windowsHide: true,
  });
}

describe("xmem end-to-end CLI workflow", () => {
  const tempDirs: string[] = [];

  after(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("displays help documentation for all 6 commands", async () => {
    const { stdout } = await runXmem(process.cwd(), ["--help"]);
    for (const cmd of ["init", "save", "load", "status", "export", "clear"]) {
      assert.ok(stdout.includes(cmd), `Expected --help output to include "${cmd}"`);
    }
  });

  it("runs init -> save (antigravity) -> status (drift) -> load (codex --stdout) -> save --feature (codex) -> export -> clear", async () => {
    const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), "xmem-e2e-"));
    tempDirs.push(tempBase);

    const projectDir = path.join(tempBase, "demo-payments-app");
    const antigravityDir = path.join(tempBase, "antigravity-brain");
    const codexDir = path.join(tempBase, "codex-sessions");

    await fs.mkdir(projectDir, { recursive: true });
    await fs.mkdir(antigravityDir, { recursive: true });
    await fs.mkdir(codexDir, { recursive: true });

    // Setup temporary Git repo with an initial commit and feature branch
    await runGit(projectDir, ["init"]);
    await runGit(projectDir, ["config", "user.name", "Test User"]);
    await runGit(projectDir, ["config", "user.email", "test@example.com"]);
    await fs.writeFile(path.join(projectDir, "README.md"), "# Demo App\n", "utf8");
    await runGit(projectDir, ["add", "README.md"]);
    await runGit(projectDir, ["commit", "-m", "initial commit"]);
    await runGit(projectDir, ["checkout", "-b", "feat/payment-webhook"]);

    // 1. init
    await runXmem(projectDir, ["init"]);
    const configRaw = await fs.readFile(
      path.join(projectDir, ".xmem", "config.json"),
      "utf8"
    );
    const config = JSON.parse(configRaw) as { tokenBudget: number };
    assert.equal(config.tokenBudget, 1800);

    const gitignore = await fs.readFile(path.join(projectDir, ".gitignore"), "utf8");
    assert.ok(gitignore.includes(".xmem/local/"));

    const agentsMd = await fs.readFile(path.join(projectDir, "AGENTS.md"), "utf8");
    assert.ok(agentsMd.includes("<!-- xmem:start -->"));
    assert.ok(agentsMd.includes("<!-- xmem:end -->"));

    // Idempotent init check
    await runXmem(projectDir, ["init"]);
    const agentsMdAfter = await fs.readFile(
      path.join(projectDir, "AGENTS.md"),
      "utf8"
    );
    assert.equal(agentsMdAfter, agentsMd);

    // 2. Simulate Antigravity session containing a secret API key
    const convDir = path.join(
      antigravityDir,
      "session-1111",
      ".system_generated",
      "logs"
    );
    await fs.mkdir(convDir, { recursive: true });
    const antigravityLog = [
      JSON.stringify({
        type: "USER_INPUT",
        content: `Implement HMAC verification in ${projectDir} using STRIPE_KEY=sk-proj-secret1234567890abcd`,
        created_at: "2026-12-07T10:00:00.000Z",
      }),
      JSON.stringify({
        type: "PLANNER_RESPONSE",
        content:
          "Added raw body buffer check in src/webhook.ts. Never expose ghp_abcdefghij1234567890.",
        created_at: "2026-12-07T10:01:00.000Z",
      }),
    ].join("\n");
    await fs.writeFile(
      path.join(convDir, "transcript.jsonl"),
      `${antigravityLog}\n`,
      "utf8"
    );

    await fs.mkdir(path.join(projectDir, "src"), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, "src", "webhook.ts"),
      "export function verify() { return true; }\n",
      "utf8"
    );

    await runXmem(
      projectDir,
      ["save", "-a", "antigravity", "-m", "Verify HMAC SHA-256 signature"],
      {
        XMEM_ANTIGRAVITY_DIR: antigravityDir,
        XMEM_CODEX_DIR: codexDir,
      }
    );

    const activeContext = await fs.readFile(
      path.join(projectDir, ".xmem", "local", "active-context.md"),
      "utf8"
    );
    assert.ok(!activeContext.includes("sk-proj-secret1234567890abcd"));
    assert.ok(!activeContext.includes("ghp_abcdefghij1234567890"));
    assert.ok(activeContext.includes("[REDACTED:API_KEY]"));
    assert.ok(activeContext.includes("[REDACTED:GITHUB_TOKEN]"));
    assert.ok(activeContext.includes("Verify HMAC SHA-256 signature"));

    // 3. status detects last agent & Git drift when a new file is modified/created
    const statusClean = await runXmem(projectDir, ["status"]);
    assert.ok(statusClean.stdout.includes("antigravity"));
    assert.ok(statusClean.stdout.includes("Git Drift: clean"));

    await fs.writeFile(
      path.join(projectDir, "src", "signature.ts"),
      "export const algo = 'sha256';\n",
      "utf8"
    );
    const statusDrift = await runXmem(projectDir, ["status"]);
    assert.ok(statusDrift.stdout.includes("Git Drift: DETECTED"));
    assert.ok(statusDrift.stdout.includes("src/signature.ts"));

    // 4. load -a codex --stdout loads Antigravity context without losing data
    // First create another unrelated feature to verify progressive loading index
    await fs.writeFile(
      path.join(projectDir, ".xmem", "features", "other-unrelated.md"),
      [
        "---",
        "feature: other-unrelated",
        "title: Unrelated Feature",
        "status: done",
        "branch: feat/other",
        "updated_at: 2026-12-01T00:00:00.000Z",
        "last_agent: codex",
        "summary: Legacy auth module already shipped.",
        "key_files: []",
        "---",
        "",
        "## Ringkasan Fitur",
        "SECRET_BODY_SHOULD_NOT_LOAD_BY_DEFAULT",
      ].join("\n"),
      "utf8"
    );

    const loadRes = await runXmem(projectDir, ["load", "-a", "codex", "--stdout"]);
    assert.ok(loadRes.stdout.includes("Verify HMAC SHA-256 signature"));
    assert.ok(loadRes.stdout.includes("Added raw body buffer check in src/webhook.ts"));
    assert.ok(!loadRes.stdout.includes("sk-proj-secret1234567890abcd"));
    assert.ok(
      loadRes.stdout.includes("- [done] other-unrelated: Legacy auth module already shipped.")
    );
    assert.ok(!loadRes.stdout.includes("SECRET_BODY_SHOULD_NOT_LOAD_BY_DEFAULT"));

    // Verify explicit --include loads full body of the requested feature
    const loadIncludedRes = await runXmem(projectDir, [
      "load",
      "-a",
      "codex",
      "-i",
      "other-unrelated",
      "--stdout",
    ]);
    assert.ok(loadIncludedRes.stdout.includes("SECRET_BODY_SHOULD_NOT_LOAD_BY_DEFAULT"));

    // 5. Simulate Codex session JSONL & save -a codex --feature
    const codexSessionDir = path.join(codexDir, "2026", "12", "07");
    await fs.mkdir(codexSessionDir, { recursive: true });
    const codexJsonl = [
      JSON.stringify({
        type: "session_meta",
        timestamp: "2026-12-07T11:00:00.000Z",
        payload: {
          id: "codex-sess-1",
          cwd: projectDir,
        },
      }),
      JSON.stringify({
        type: "response_item",
        timestamp: "2026-12-07T11:01:00.000Z",
        payload: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: "Add constant-time HMAC comparison" }],
        },
      }),
      JSON.stringify({
        type: "response_item",
        timestamp: "2026-12-07T11:02:00.000Z",
        payload: {
          type: "message",
          role: "assistant",
          content: [
            {
              type: "output_text",
              text: "Implemented timingSafeEqual in src/signature.ts.",
            },
          ],
        },
      }),
    ].join("\n");
    await fs.writeFile(
      path.join(codexSessionDir, "rollout-test.jsonl"),
      `${codexJsonl}\n`,
      "utf8"
    );

    await runXmem(
      projectDir,
      ["save", "-a", "codex", "--feature", "-m", "Completed timingSafeEqual validation"],
      {
        XMEM_ANTIGRAVITY_DIR: antigravityDir,
        XMEM_CODEX_DIR: codexDir,
      }
    );

    const featureFile = path.join(
      projectDir,
      ".xmem",
      "features",
      "feat-payment-webhook.md"
    );
    const featureContent = await fs.readFile(featureFile, "utf8");
    assert.ok(featureContent.includes("feature: feat-payment-webhook"));
    assert.ok(featureContent.includes("last_agent: codex"));
    assert.ok(featureContent.includes("src/webhook.ts"));
    assert.ok(featureContent.includes("src/signature.ts"));

    // Verify load -a codex --run falls back cleanly without crashing when codex binary is absent
    const runFallback = await runXmem(
      projectDir,
      ["load", "-a", "codex", "--run"],
      { PATH: "" }
    );
    assert.ok(runFallback.stdout.includes("Loaded handoff context for codex"));

    // 6. export & clear
    await fs.writeFile(
      path.join(projectDir, ".xmem", "decisions", "001-hmac.md"),
      "# ADR 001: Raw Buffer HMAC\nAlways verify HMAC against raw request buffer.\n",
      "utf8"
    );

    const exportFile = path.join(projectDir, "backup-bundle.md");
    await runXmem(projectDir, ["export", "--out", "backup-bundle.md"]);
    const exported = await fs.readFile(exportFile, "utf8");
    assert.ok(exported.includes("# XMEM Memory Bundle Export"));
    assert.ok(exported.includes("feat-payment-webhook"));
    assert.ok(exported.includes("ADR 001: Raw Buffer HMAC"));
    assert.ok(!exported.includes("sk-proj-secret1234567890abcd"));

    // clear default preserves snapshots & features
    await runXmem(projectDir, ["clear"]);
    await assert.rejects(
      fs.access(path.join(projectDir, ".xmem", "local", "active-context.md"))
    );
    await assert.rejects(
      fs.access(path.join(projectDir, ".xmem", "local", "state.json"))
    );
    const snapshotsAfterClear = await fs.readdir(
      path.join(projectDir, ".xmem", "local", "snapshots")
    );
    assert.ok(snapshotsAfterClear.length >= 2);
    await fs.access(featureFile);

    // clear --all removes snapshots too, still preserves .xmem/features/
    await runXmem(projectDir, ["clear", "--all", "--force"]);
    const snapshotsAfterClearAll = await fs.readdir(
      path.join(projectDir, ".xmem", "local", "snapshots")
    );
    assert.equal(snapshotsAfterClearAll.length, 0);
    await fs.access(featureFile);
  });

  it("enforces tokenBudget trimming, snapshot rotation, and non-Git fallback safely", async () => {
    const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), "xmem-budget-"));
    tempDirs.push(tempBase);

    const nonGitDir = path.join(tempBase, "plain-folder");
    const codexDir = path.join(tempBase, "codex-sessions");
    await fs.mkdir(nonGitDir, { recursive: true });
    await fs.mkdir(codexDir, { recursive: true });

    const nonGitEnv = {
      GIT_CEILING_DIRECTORIES: tempBase,
      XMEM_CODEX_DIR: codexDir,
    };

    await runXmem(nonGitDir, ["init"], nonGitEnv);

    // Configure strict tokenBudget & maxSnapshots=2
    await fs.writeFile(
      path.join(nonGitDir, ".xmem", "config.json"),
      JSON.stringify(
        {
          schemaVersion: 1,
          tokenBudget: 160,
          maxSnapshots: 2,
          redactSecrets: true,
          defaultAgent: "codex",
        },
        null,
        2
      ),
      "utf8"
    );

    const sessionTurns = Array.from({ length: 8 }, (_, idx) => ({
      type: "response_item",
      timestamp: `2026-12-07T12:0${idx}:00.000Z`,
      payload: {
        type: "message",
        role: idx % 2 === 0 ? "user" : "assistant",
        content: [
          {
            type: "input_text",
            text: `Turn_${idx + 1}: ` + "x".repeat(180),
          },
        ],
      },
    }));

    await fs.writeFile(
      path.join(codexDir, "session.jsonl"),
      [
        JSON.stringify({
          type: "session_meta",
          payload: { cwd: nonGitDir },
        }),
        ...sessionTurns.map((t) => JSON.stringify(t)),
      ].join("\n") + "\n",
      "utf8"
    );

    // Run 3 saves to trigger maxSnapshots=2 rotation
    for (let i = 1; i <= 3; i++) {
      await runXmem(
        nonGitDir,
        ["save", "-a", "codex", "-m", `Focus checkpoint ${i}`],
        nonGitEnv
      );
    }

    const snapshots = await fs.readdir(
      path.join(nonGitDir, ".xmem", "local", "snapshots")
    );
    assert.equal(snapshots.length, 2);

    const activeCtx = await fs.readFile(
      path.join(nonGitDir, ".xmem", "local", "active-context.md"),
      "utf8"
    );
    assert.ok(activeCtx.includes("Focus checkpoint 3"));
    assert.ok(activeCtx.includes("## Jejak Perubahan Git"));
    assert.ok(!activeCtx.includes("Turn_1:"));

    const statusOut = await runXmem(nonGitDir, ["status"], nonGitEnv);
    assert.ok(statusOut.stdout.includes("Git Branch: no-git"));
  });
});
