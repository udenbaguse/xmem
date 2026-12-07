import fs from "node:fs/promises";
import { upsertAgentsMd } from "../core/agents-md.js";
import { writeConfig } from "../core/config.js";
import {
  fileExists,
  normalizeLineEndings,
  resolveXmemPaths,
} from "../core/paths.js";

export interface InitResult {
  xmemDir: string;
  configCreated: boolean;
  gitignoreUpdated: boolean;
  agentsMdUpdated: boolean;
}

async function ensureGitignoreEntry(gitignorePath: string): Promise<boolean> {
  const entry = ".xmem/local/";
  const exists = await fileExists(gitignorePath);
  const existing = exists
    ? normalizeLineEndings(await fs.readFile(gitignorePath, "utf8"))
    : "";

  const lines = existing.split("\n").map((line) => line.trim());
  if (lines.includes(".xmem/local/") || lines.includes(".xmem/local")) {
    return false;
  }

  let next: string;
  if (!existing) {
    next = `${entry}\n`;
  } else {
    const trimmed = existing.trimEnd();
    next = `${trimmed}\n${entry}\n`;
  }

  await fs.writeFile(gitignorePath, next, "utf8");
  return true;
}

export async function runInit(projectRoot: string): Promise<InitResult> {
  const paths = resolveXmemPaths(projectRoot);

  await fs.mkdir(paths.xmemDir, { recursive: true });
  await fs.mkdir(paths.decisionsDir, { recursive: true });
  await fs.mkdir(paths.featuresDir, { recursive: true });
  await fs.mkdir(paths.localDir, { recursive: true });
  await fs.mkdir(paths.snapshotsDir, { recursive: true });

  let configCreated = false;
  if (!(await fileExists(paths.configFile))) {
    await writeConfig(projectRoot);
    configCreated = true;
  }

  const gitignoreUpdated = await ensureGitignoreEntry(paths.gitignoreFile);
  const agentsRes = await upsertAgentsMd(projectRoot);

  console.log(`Initialized xmem in ${paths.xmemDir}`);
  console.log(
    `- config.json: ${configCreated ? "created" : "preserved existing"}`
  );
  console.log(
    `- .gitignore: ${gitignoreUpdated ? "added .xmem/local/" : "already ignores .xmem/local/"}`
  );
  console.log(
    `- AGENTS.md: ${agentsRes.created ? "created with xmem block" : agentsRes.updated ? "updated xmem block" : "up to date"}`
  );

  return {
    xmemDir: paths.xmemDir,
    configCreated,
    gitignoreUpdated,
    agentsMdUpdated: agentsRes.updated,
  };
}
