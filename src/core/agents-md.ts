import fs from "node:fs/promises";
import type { AgentName } from "../types.js";
import { fileExists, normalizeLineEndings, resolveXmemPaths } from "./paths.js";

const START_MARKER = "<!-- xmem:start -->";
const END_MARKER = "<!-- xmem:end -->";

export interface AgentsPointerInfo {
  activeBranch?: string;
  linkedFeature?: string | null;
  lastAgent?: AgentName;
  savedAt?: string;
}

export function buildXmemAgentsBlock(pointer?: AgentsPointerInfo): string {
  const lines: string[] = [
    START_MARKER,
    "## xmem Cross-Agent Memory Protocol",
    "",
    "- **Before starting work:** Read `.xmem/local/active-context.md` (if present) for the latest session handoff, and check `.xmem/features/` and `.xmem/decisions/` for shared project context.",
    "- **Proactive checkpointing:** When completing a major subtask or approaching context/rate limits, update `.xmem/local/active-context.md` or run `npx @udenbaguse/xmem save -a <agent>` so another agent can resume seamlessly.",
    "- **Security rule:** Never store API keys, tokens, passwords, or private keys in `.xmem/` files.",
  ];

  if (pointer?.lastAgent || pointer?.activeBranch || pointer?.savedAt) {
    const parts: string[] = [];
    if (pointer.activeBranch) parts.push(`branch=${pointer.activeBranch}`);
    if (pointer.linkedFeature) parts.push(`feature=${pointer.linkedFeature}`);
    if (pointer.lastAgent) parts.push(`last_agent=${pointer.lastAgent}`);
    if (pointer.savedAt) parts.push(`saved_at=${pointer.savedAt}`);
    lines.push(`- **Latest pointer:** \`${parts.join(" | ")}\``);
  }

  lines.push(END_MARKER);
  return lines.join("\n");
}

export async function upsertAgentsMd(
  projectRoot: string,
  pointer?: AgentsPointerInfo
): Promise<{ updated: boolean; created: boolean; filePath: string }> {
  const paths = resolveXmemPaths(projectRoot);
  const exists = await fileExists(paths.agentsMdFile);
  const existing = exists
    ? normalizeLineEndings(await fs.readFile(paths.agentsMdFile, "utf8"))
    : "";

  const block = buildXmemAgentsBlock(pointer);
  const startIdx = existing.indexOf(START_MARKER);
  const endIdx = existing.indexOf(END_MARKER);

  let nextContent: string;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existing.slice(0, startIdx);
    const after = existing.slice(endIdx + END_MARKER.length);
    nextContent = `${before}${block}${after}`;
    if (!nextContent.endsWith("\n")) {
      nextContent += "\n";
    }
  } else if (!exists || existing.trim().length === 0) {
    nextContent = `# AGENTS.md\n\n${block}\n`;
  } else {
    const trimmed = existing.trimEnd();
    nextContent = `${trimmed}\n\n${block}\n`;
  }

  if (exists && nextContent === existing) {
    return { updated: false, created: false, filePath: paths.agentsMdFile };
  }

  await fs.writeFile(paths.agentsMdFile, nextContent, "utf8");
  return {
    updated: true,
    created: !exists,
    filePath: paths.agentsMdFile,
  };
}
