import fs from "node:fs/promises";
import path from "node:path";
import { getAdapter } from "../adapters/index.js";
import { upsertAgentsMd } from "../core/agents-md.js";
import { readConfig, readState } from "../core/config.js";
import { readFeatureFiles } from "../core/frontmatter.js";
import { collectGitSnapshot } from "../core/git.js";
import {
  estimateTokens,
  fileExists,
  normalizeLineEndings,
  resolveXmemPaths,
  slugifyFeature,
  truncateText,
} from "../core/paths.js";
import type { AgentName, InjectResult } from "../types.js";

export interface LoadOptions {
  agent?: string;
  include?: string[];
  run?: boolean;
  stdout?: boolean;
}

export interface LoadResult {
  agent: AgentName;
  handoffPrompt: string;
  injectResult: InjectResult;
  tokens: number;
  includedFeatures: string[];
}

async function readDecisionsSummary(decisionsDir: string): Promise<string[]> {
  if (!(await fileExists(decisionsDir))) {
    return [];
  }

  const entries = await fs.readdir(decisionsDir, { withFileTypes: true });
  const mdFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const summaries: string[] = [];
  for (const fileName of mdFiles.slice(0, 10)) {
    const content = normalizeLineEndings(
      await fs.readFile(path.join(decisionsDir, fileName), "utf8")
    ).trim();
    const firstLine =
      content
        .split("\n")
        .map((l) => l.replace(/^#+\s*/, "").trim())
        .find((l) => l.length > 0) ?? fileName;
    summaries.push(`- **${fileName}:** ${truncateText(firstLine, 140)}`);
  }
  return summaries;
}

export async function runLoad(
  projectRoot: string,
  options: LoadOptions = {}
): Promise<LoadResult> {
  const paths = resolveXmemPaths(projectRoot);
  const config = await readConfig(projectRoot);
  const targetAgent = options.agent ?? config.defaultAgent;
  const adapter = getAdapter(targetAgent);

  const [git, state, features, decisionLines] = await Promise.all([
    collectGitSnapshot(projectRoot),
    readState(projectRoot),
    readFeatureFiles(projectRoot),
    readDecisionsSummary(paths.decisionsDir),
  ]);

  const activeContext = (await fileExists(paths.activeContextFile))
    ? normalizeLineEndings(
        await fs.readFile(paths.activeContextFile, "utf8")
      ).trim()
    : "";

  const includeSlugs = new Set(
    (options.include ?? []).map((s) => slugifyFeature(s))
  );
  const activeBranchSlug =
    git.isRepo && git.branch !== "no-git" ? slugifyFeature(git.branch) : "";

  const fullFeatures = features.filter((f) => {
    const slug = slugifyFeature(f.slug);
    if (includeSlugs.has(slug) || includeSlugs.has(f.slug)) {
      return true;
    }
    if (state?.linkedFeature && state.linkedFeature === f.slug) {
      return true;
    }
    if (
      git.isRepo &&
      ((f.frontmatter.branch && f.frontmatter.branch === git.branch) ||
        (activeBranchSlug && slug === activeBranchSlug))
    ) {
      return true;
    }
    return false;
  });

  const sections: string[] = [
    `# XMEM Cross-Agent Handoff (Target: ${adapter.name})`,
    "",
    `- **Project:** ${path.basename(paths.projectRoot)}`,
    `- **Git Branch:** ${git.branch} (${git.head})`,
    `- **Previous Agent:** ${state?.lastAgent ?? "unknown"}`,
    `- **Last Saved:** ${state?.savedAt ?? "never"}`,
  ];

  sections.push("", "## Active Local Context");
  if (activeContext) {
    sections.push(activeContext);
  } else {
    sections.push(
      `No saved local active-context.md found. Current working branch is \`${git.branch}\` (${git.dirtyFiles.length} dirty file(s)).`
    );
  }

  sections.push("", "## Features Index");
  if (features.length === 0) {
    sections.push("- (no tracked features in .xmem/features/)");
  } else {
    for (const feat of features) {
      const summary = feat.frontmatter.summary || "(no summary)";
      sections.push(
        `- [${feat.frontmatter.status}] ${feat.slug}: ${summary}`
      );
    }
  }

  if (fullFeatures.length > 0) {
    sections.push("", "## Active / Included Feature Details");
    for (const feat of fullFeatures) {
      sections.push(
        "",
        `### ${feat.frontmatter.title} (\`${feat.slug}\`)`,
        `- **Status:** ${feat.frontmatter.status} | **Branch:** ${feat.frontmatter.branch || "n/a"} | **Last Agent:** ${feat.frontmatter.last_agent || "n/a"}`,
        `- **Key Files:** ${feat.frontmatter.key_files.length > 0 ? feat.frontmatter.key_files.join(", ") : "none"}`,
        "",
        feat.body.trim() || feat.frontmatter.summary
      );
    }
  }

  if (decisionLines.length > 0) {
    sections.push("", "## Architecture Decisions", ...decisionLines);
  }

  sections.push(
    "",
    "## Handoff Instructions",
    `1. Continue directly from **Fokus Saat Ini** above without repeating completed steps.`,
    `2. Respect existing decisions and key files listed for the active feature.`,
    `3. Before switching agents or reaching limits, run \`npx @udenbaguse/xmem save -a ${adapter.name}\`.`
  );

  const handoffPrompt = `${sections.join("\n").trimEnd()}\n`;

  await upsertAgentsMd(projectRoot, {
    activeBranch: git.branch,
    linkedFeature: state?.linkedFeature ?? fullFeatures[0]?.slug ?? null,
    lastAgent: state?.lastAgent ?? adapter.name,
    savedAt: state?.savedAt,
  });

  const injectResult = await adapter.inject(projectRoot, handoffPrompt, {
    run: options.run,
    stdout: options.stdout,
  });

  if (!options.stdout) {
    console.log(
      `Loaded handoff context for ${adapter.name} (~${estimateTokens(handoffPrompt)} tokens)`
    );
    console.log(`- Delivery (${injectResult.method}): ${injectResult.detail}`);
  }

  return {
    agent: adapter.name,
    handoffPrompt,
    injectResult,
    tokens: estimateTokens(handoffPrompt),
    includedFeatures: fullFeatures.map((f) => f.slug),
  };
}
