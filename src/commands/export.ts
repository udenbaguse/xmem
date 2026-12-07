import fs from "node:fs/promises";
import path from "node:path";
import { readConfig, readState } from "../core/config.js";
import { readFeatureFiles } from "../core/frontmatter.js";
import {
  fileExists,
  formatSnapshotTimestamp,
  normalizeLineEndings,
  resolveXmemPaths,
} from "../core/paths.js";
import { redactSecrets } from "../core/redactor.js";

export interface ExportOptions {
  out?: string;
}

export interface ExportResult {
  outputPath: string;
  featureCount: number;
  decisionCount: number;
  hasActiveContext: boolean;
}

async function readMarkdownFolder(
  dirPath: string
): Promise<Array<{ name: string; content: string }>> {
  if (!(await fileExists(dirPath))) {
    return [];
  }
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const docs: Array<{ name: string; content: string }> = [];
  for (const name of files) {
    const content = normalizeLineEndings(
      await fs.readFile(path.join(dirPath, name), "utf8")
    ).trim();
    docs.push({ name, content });
  }
  return docs;
}

export async function runExport(
  projectRoot: string,
  options: ExportOptions = {}
): Promise<ExportResult> {
  const paths = resolveXmemPaths(projectRoot);
  const [config, state, features, decisions] = await Promise.all([
    readConfig(projectRoot),
    readState(projectRoot),
    readFeatureFiles(projectRoot),
    readMarkdownFolder(paths.decisionsDir),
  ]);

  const now = new Date();
  const defaultFileName = `xmem-export-${formatSnapshotTimestamp(now)}.md`;
  const outputPath = options.out
    ? path.resolve(paths.projectRoot, options.out)
    : path.join(paths.projectRoot, defaultFileName);

  const hasActiveContext = await fileExists(paths.activeContextFile);
  const activeContextContent = hasActiveContext
    ? normalizeLineEndings(
        await fs.readFile(paths.activeContextFile, "utf8")
      ).trim()
    : "";

  const sections: string[] = [
    `# XMEM Memory Bundle Export`,
    "",
    `- **Exported At:** ${now.toISOString()}`,
    `- **Project:** ${path.basename(paths.projectRoot)}`,
    `- **Last Agent:** ${state?.lastAgent ?? "none"}`,
    `- **Active Branch:** ${state?.activeBranch ?? "unknown"}`,
    "",
    "## Configuration (`.xmem/config.json`)",
    "```json",
    JSON.stringify(config, null, 2),
    "```",
  ];

  sections.push("", "## Active Local Context");
  if (activeContextContent) {
    sections.push(activeContextContent);
  } else {
    sections.push("_(No active local context found)_");
  }

  sections.push("", `## Features (${features.length})`);
  if (features.length === 0) {
    sections.push("_(No tracked features)_");
  } else {
    for (const feat of features) {
      sections.push("", `### Feature: ${feat.fileName}`, feat.raw.trim());
    }
  }

  sections.push("", `## Decisions (${decisions.length})`);
  if (decisions.length === 0) {
    sections.push("_(No recorded decisions)_");
  } else {
    for (const dec of decisions) {
      sections.push("", `### Decision: ${dec.name}`, dec.content);
    }
  }

  let bundle = `${sections.join("\n").trimEnd()}\n`;
  if (config.redactSecrets) {
    bundle = redactSecrets(bundle).text;
  }

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, bundle, "utf8");

  console.log(`Exported xmem bundle to ${outputPath}`);
  console.log(
    `- Features: ${features.length} | Decisions: ${decisions.length} | Active context: ${hasActiveContext ? "yes" : "no"}`
  );

  return {
    outputPath,
    featureCount: features.length,
    decisionCount: decisions.length,
    hasActiveContext,
  };
}
