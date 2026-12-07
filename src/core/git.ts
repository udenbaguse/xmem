import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitSnapshot } from "../types.js";

const execFileAsync = promisify(execFile);

async function runGit(
  projectRoot: string,
  args: string[]
): Promise<{ ok: boolean; stdout: string }> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd: projectRoot,
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    return { ok: true, stdout };
  } catch {
    return { ok: false, stdout: "" };
  }
}

function parsePorcelainStatus(rawOutput: string): string[] {
  const files: string[] = [];
  const lines = rawOutput.split(/\r?\n/);

  for (const line of lines) {
    if (line.length < 4) continue;
    let filePart = line.slice(3).trim();
    if (!filePart) continue;

    const arrowIndex = filePart.indexOf(" -> ");
    if (arrowIndex !== -1) {
      filePart = filePart.slice(arrowIndex + 4).trim();
    }

    if (filePart.startsWith('"') && filePart.endsWith('"') && filePart.length >= 2) {
      filePart = filePart.slice(1, -1);
    }

    files.push(filePart);
  }

  return Array.from(new Set(files));
}

export async function collectGitSnapshot(projectRoot: string): Promise<GitSnapshot> {
  const insideRes = await runGit(projectRoot, [
    "rev-parse",
    "--is-inside-work-tree",
  ]);
  if (!insideRes.ok || insideRes.stdout.trim() !== "true") {
    return {
      isRepo: false,
      branch: "no-git",
      head: "none",
      dirtyFiles: [],
      diffStat: "",
    };
  }

  let branch = "";
  const branchRes = await runGit(projectRoot, ["branch", "--show-current"]);
  if (branchRes.ok && branchRes.stdout.trim()) {
    branch = branchRes.stdout.trim();
  } else {
    const abbrevRes = await runGit(projectRoot, [
      "rev-parse",
      "--abbrev-ref",
      "HEAD",
    ]);
    branch = abbrevRes.ok && abbrevRes.stdout.trim() ? abbrevRes.stdout.trim() : "HEAD";
  }

  const headRes = await runGit(projectRoot, ["rev-parse", "--short", "HEAD"]);
  const head = headRes.ok && headRes.stdout.trim() ? headRes.stdout.trim() : "unborn";

  const statusRes = await runGit(projectRoot, [
    "status",
    "--porcelain",
    "-uall",
    "--",
    ".",
  ]);
  const dirtyFiles = statusRes.ok ? parsePorcelainStatus(statusRes.stdout) : [];

  let diffStat = "";
  if (head !== "unborn") {
    const diffRes = await runGit(projectRoot, ["diff", "HEAD", "--stat", "--", "."]);
    diffStat = diffRes.ok ? diffRes.stdout.trim() : "";
  } else {
    const cachedRes = await runGit(projectRoot, [
      "diff",
      "--cached",
      "--stat",
      "--",
      ".",
    ]);
    diffStat = cachedRes.ok ? cachedRes.stdout.trim() : "";
  }

  return {
    isRepo: true,
    branch,
    head,
    dirtyFiles,
    diffStat,
  };
}
