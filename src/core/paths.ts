import fs from "node:fs/promises";
import path from "node:path";

export interface XmemPaths {
  projectRoot: string;
  xmemDir: string;
  configFile: string;
  decisionsDir: string;
  featuresDir: string;
  localDir: string;
  stateFile: string;
  activeContextFile: string;
  snapshotsDir: string;
  agentsMdFile: string;
  gitignoreFile: string;
}

export function resolveXmemPaths(projectRoot: string): XmemPaths {
  const root = path.resolve(projectRoot);
  const xmemDir = path.join(root, ".xmem");
  const localDir = path.join(xmemDir, "local");
  return {
    projectRoot: root,
    xmemDir,
    configFile: path.join(xmemDir, "config.json"),
    decisionsDir: path.join(xmemDir, "decisions"),
    featuresDir: path.join(xmemDir, "features"),
    localDir,
    stateFile: path.join(localDir, "state.json"),
    activeContextFile: path.join(localDir, "active-context.md"),
    snapshotsDir: path.join(localDir, "snapshots"),
    agentsMdFile: path.join(root, "AGENTS.md"),
    gitignoreFile: path.join(root, ".gitignore"),
  };
}

export function slugifyFeature(input: string): string {
  const normalized = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "feature";
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function normalizeLineEndings(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  if (text.length <= maxChars) return text;
  const suffix = "... [truncated]";
  const sliceLen = Math.max(0, maxChars - suffix.length);
  return text.slice(0, sliceLen).trimEnd() + suffix;
}

export function formatSnapshotTimestamp(date: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const year = date.getUTCFullYear();
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  const hours = pad(date.getUTCHours());
  const minutes = pad(date.getUTCMinutes());
  const seconds = pad(date.getUTCSeconds());
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

export async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function normalizePathForCompare(targetPath: string): string {
  const resolved = path.resolve(targetPath).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function pathsEqual(a: string, b: string): boolean {
  return normalizePathForCompare(a) === normalizePathForCompare(b);
}
