import fs from "node:fs/promises";
import path from "node:path";
import { readConfig, readState } from "../core/config.js";
import { readFeatureFiles } from "../core/frontmatter.js";
import { collectGitSnapshot } from "../core/git.js";
import { estimateTokens, fileExists, resolveXmemPaths } from "../core/paths.js";
import type { GitSnapshot, XmemConfig, XmemState } from "../types.js";

export interface GitDriftInfo {
  hasDrift: boolean;
  reasons: string[];
  changedFiles: string[];
}

export interface StatusResult {
  initialized: boolean;
  git: GitSnapshot;
  config: XmemConfig;
  state: XmemState | null;
  activeContextTokens: number;
  drift: GitDriftInfo;
  features: Array<{ slug: string; status: string; summary: string }>;
  snapshotCount: number;
}

async function detectGitDrift(
  projectRoot: string,
  state: XmemState | null,
  git: GitSnapshot
): Promise<GitDriftInfo> {
  if (!state) {
    return {
      hasDrift: git.dirtyFiles.length > 0,
      reasons:
        git.dirtyFiles.length > 0
          ? ["No saved xmem state yet, but working tree has uncommitted files."]
          : [],
      changedFiles: git.dirtyFiles,
    };
  }

  const reasons: string[] = [];
  const changedFiles = new Set<string>();

  if (git.isRepo && state.git.head !== git.head) {
    reasons.push(`HEAD changed (${state.git.head} -> ${git.head})`);
  }

  const prevDirty = new Set(state.git.dirtyFiles);
  const currDirty = new Set(git.dirtyFiles);

  for (const file of currDirty) {
    if (!prevDirty.has(file)) {
      changedFiles.add(file);
    }
  }

  for (const file of prevDirty) {
    if (!currDirty.has(file)) {
      changedFiles.add(file);
    }
  }

  const savedAtMs = Date.parse(state.savedAt);
  if (Number.isFinite(savedAtMs)) {
    for (const file of currDirty) {
      const normalized = file.replace(/\\/g, "/");
      if (normalized === "AGENTS.md" || normalized.startsWith(".xmem/")) {
        continue;
      }
      try {
        const stat = await fs.stat(path.join(projectRoot, file));
        if (stat.mtimeMs > savedAtMs + 50) {
          changedFiles.add(file);
        }
      } catch {
        continue;
      }
    }
  }

  const changedList = Array.from(changedFiles);
  if (changedList.length > 0) {
    reasons.push(
      `${changedList.length} file(s) modified/added since last save`
    );
  }

  return {
    hasDrift: reasons.length > 0,
    reasons,
    changedFiles: changedList,
  };
}

export async function runStatus(projectRoot: string): Promise<StatusResult> {
  const paths = resolveXmemPaths(projectRoot);
  const initialized = await fileExists(paths.xmemDir);
  const [config, state, git, featureDocs] = await Promise.all([
    readConfig(projectRoot),
    readState(projectRoot),
    collectGitSnapshot(projectRoot),
    readFeatureFiles(projectRoot),
  ]);

  let activeContextTokens = 0;
  if (await fileExists(paths.activeContextFile)) {
    const content = await fs.readFile(paths.activeContextFile, "utf8");
    activeContextTokens = estimateTokens(content);
  }

  let snapshotCount = 0;
  if (await fileExists(paths.snapshotsDir)) {
    const entries = await fs.readdir(paths.snapshotsDir, { withFileTypes: true });
    snapshotCount = entries.filter(
      (e) => e.isFile() && e.name.toLowerCase().endsWith(".json")
    ).length;
  }

  const drift = await detectGitDrift(projectRoot, state, git);
  const features = featureDocs.map((f) => ({
    slug: f.slug,
    status: f.frontmatter.status,
    summary: f.frontmatter.summary,
  }));

  const budgetPct = Math.round(
    (activeContextTokens / Math.max(1, config.tokenBudget)) * 100
  );

  console.log(`xmem Status (${paths.projectRoot})`);
  console.log(`- Initialized: ${initialized ? "yes" : "no (run xmem init)"}`);
  console.log(`- Git Branch: ${git.branch} | HEAD: ${git.head}`);

  if (state) {
    console.log(
      `- Last Saved: ${state.savedAt} by ${state.lastAgent} (linked feature: ${state.linkedFeature ?? "none"})`
    );
  } else {
    console.log("- Last Saved: never");
  }

  console.log(
    `- Token Usage: ${activeContextTokens} / ${config.tokenBudget} tokens (${budgetPct}%)`
  );
  console.log(`- Snapshots: ${snapshotCount} / ${config.maxSnapshots}`);

  if (drift.hasDrift) {
    console.log(`- Git Drift: DETECTED (${drift.reasons.join("; ")})`);
    for (const file of drift.changedFiles) {
      console.log(`  * ${file}`);
    }
  } else {
    console.log("- Git Drift: clean");
  }

  console.log(`- Team Features (${features.length}):`);
  if (features.length === 0) {
    console.log("  (none)");
  } else {
    for (const feat of features) {
      console.log(
        `  - [${feat.status}] ${feat.slug}: ${feat.summary || "(no summary)"}`
      );
    }
  }

  return {
    initialized,
    git,
    config,
    state,
    activeContextTokens,
    drift,
    features,
    snapshotCount,
  };
}
