import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deliverClipboardOrStdout } from "../core/clipboard.js";
import {
  fileExists,
  normalizeLineEndings,
  pathsEqual,
  truncateText,
} from "../core/paths.js";
import type {
  AgentAdapter,
  InjectOptions,
  InjectResult,
  NormalizedSession,
  SessionTurn,
} from "../types.js";

const MAX_TURNS = 10;
const MAX_TURN_CHARS = 800;
const HEADER_PROBE_BYTES = 131072;

function getCodexBaseDir(): string {
  const override = process.env.XMEM_CODEX_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".codex", "sessions");
}

async function collectJsonlFiles(dirPath: string): Promise<Array<{ filePath: string; mtimeMs: number }>> {
  const results: Array<{ filePath: string; mtimeMs: number }> = [];

  async function walk(current: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".jsonl")) {
        try {
          const stat = await fs.stat(fullPath);
          results.push({ filePath: fullPath, mtimeMs: stat.mtimeMs });
        } catch {
          continue;
        }
      }
    }
  }

  await walk(dirPath);
  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results;
}

async function readHeadProbe(filePath: string): Promise<string> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(filePath, "r");
    const stat = await handle.stat();
    const length = Math.min(stat.size, HEADER_PROBE_BYTES);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } catch {
    return "";
  } finally {
    await handle?.close();
  }
}

function extractCwdsFromRecord(obj: Record<string, unknown>): string[] {
  const cwds: string[] = [];
  if (typeof obj.cwd === "string" && obj.cwd.trim()) {
    cwds.push(obj.cwd.trim());
  }
  const payload =
    obj.payload && typeof obj.payload === "object" && !Array.isArray(obj.payload)
      ? (obj.payload as Record<string, unknown>)
      : null;

  if (payload) {
    if (typeof payload.cwd === "string" && payload.cwd.trim()) {
      cwds.push(payload.cwd.trim());
    }
    if (Array.isArray(payload.runtime_workspace_roots)) {
      for (const root of payload.runtime_workspace_roots) {
        if (typeof root === "string" && root.trim()) {
          cwds.push(root.trim());
        }
      }
    }
  }

  return cwds;
}

function recordMatchesProject(
  records: Record<string, unknown>[],
  projectRoot: string
): { matched: boolean; hasExplicitCwd: boolean } {
  let hasExplicitCwd = false;
  for (const obj of records) {
    const cwds = extractCwdsFromRecord(obj);
    if (cwds.length > 0) {
      hasExplicitCwd = true;
      for (const cwd of cwds) {
        if (pathsEqual(cwd, projectRoot)) {
          return { matched: true, hasExplicitCwd: true };
        }
      }
    }
  }
  return { matched: false, hasExplicitCwd };
}

function parseJsonlObjects(raw: string): Record<string, unknown>[] {
  const objects: Record<string, unknown>[] = [];
  for (const line of normalizeLineEndings(raw).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        objects.push(parsed as Record<string, unknown>);
      }
    } catch {
      continue;
    }
  }
  return objects;
}

function extractContentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const item of content) {
      if (typeof item === "string") {
        parts.push(item);
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        if (typeof rec.text === "string") {
          parts.push(rec.text);
        }
      }
    }
    return parts.join("\n");
  }
  return "";
}

function isCodexBoilerplate(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.startsWith("<environment_context>") ||
    trimmed.startsWith("<permissions instructions>") ||
    trimmed.startsWith("# AGENTS.md instructions")
  );
}

function extractCodexTurns(records: Record<string, unknown>[]): {
  turns: SessionTurn[];
  lastError?: string;
} {
  const responseTurns: SessionTurn[] = [];
  const fallbackTurns: SessionTurn[] = [];
  let lastError: string | undefined;

  for (const obj of records) {
    const type = typeof obj.type === "string" ? obj.type : "";
    const timestamp = typeof obj.timestamp === "string" ? obj.timestamp : undefined;
    const payload =
      obj.payload && typeof obj.payload === "object" && !Array.isArray(obj.payload)
        ? (obj.payload as Record<string, unknown>)
        : null;

    if (type === "response_item" && payload?.type === "message") {
      const role = payload.role;
      if (role === "user" || role === "assistant") {
        const text = extractContentText(payload.content).trim();
        if (text && !isCodexBoilerplate(text)) {
          responseTurns.push({
            role,
            text: truncateText(text, MAX_TURN_CHARS),
            timestamp,
          });
        }
      }
      continue;
    }

    if (type === "event_msg" && payload) {
      if (payload.type === "user_message" && typeof payload.message === "string") {
        const text = payload.message.trim();
        if (text && !isCodexBoilerplate(text)) {
          fallbackTurns.push({
            role: "user",
            text: truncateText(text, MAX_TURN_CHARS),
            timestamp,
          });
        }
      } else if (
        payload.type === "agent_message" &&
        typeof payload.message === "string"
      ) {
        const text = payload.message.trim();
        if (text) {
          fallbackTurns.push({
            role: "assistant",
            text: truncateText(text, MAX_TURN_CHARS),
            timestamp,
          });
        }
      } else if (payload.type === "error" && typeof payload.message === "string") {
        lastError = truncateText(payload.message.trim(), 300);
      }
      continue;
    }

    const directRole = obj.role;
    if (directRole === "user" || directRole === "assistant") {
      const text = extractContentText(obj.text ?? obj.content ?? obj.message).trim();
      if (text && !isCodexBoilerplate(text)) {
        fallbackTurns.push({
          role: directRole,
          text: truncateText(text, MAX_TURN_CHARS),
          timestamp,
        });
      }
    }
  }

  const chosen = responseTurns.length > 0 ? responseTurns : fallbackTurns;
  return {
    turns: chosen.slice(-MAX_TURNS),
    lastError,
  };
}

async function findExecutableInPath(binName: string): Promise<string | null> {
  const pathEnv = process.env.PATH ?? "";
  const dirs = pathEnv.split(path.delimiter).filter((d) => d.length > 0);
  const candidates =
    process.platform === "win32"
      ? [`${binName}.exe`, `${binName}.cmd`, `${binName}.bat`, binName]
      : [binName];

  for (const dir of dirs) {
    for (const name of candidates) {
      const fullPath = path.join(dir, name);
      try {
        await fs.access(fullPath);
        return fullPath;
      } catch {
        continue;
      }
    }
  }

  return null;
}

function spawnCodexCli(
  binPath: string,
  projectRoot: string,
  handoffPrompt: string
): Promise<{ ok: boolean; code: number | null; error?: string }> {
  return new Promise((resolve) => {
    const needsShell =
      process.platform === "win32" && /\.(cmd|bat)$/i.test(binPath);

    try {
      const child = spawn(binPath, [handoffPrompt], {
        cwd: projectRoot,
        stdio: "inherit",
        shell: needsShell,
      });

      child.on("error", (err) => {
        resolve({ ok: false, code: null, error: err.message });
      });

      child.on("close", (code) => {
        resolve({ ok: code === 0, code });
      });
    } catch (err) {
      resolve({
        ok: false,
        code: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export class CodexAdapter implements AgentAdapter {
  readonly name = "codex" as const;

  async extract(projectRoot: string): Promise<NormalizedSession | null> {
    const baseDir = getCodexBaseDir();
    if (!(await fileExists(baseDir))) {
      return null;
    }

    const files = await collectJsonlFiles(baseDir);
    for (const file of files) {
      const headRaw = await readHeadProbe(file.filePath);
      if (!headRaw) continue;

      const headObjects = parseJsonlObjects(headRaw);
      const headMatch = recordMatchesProject(headObjects, projectRoot);

      if (headMatch.hasExplicitCwd && !headMatch.matched) {
        continue;
      }

      let allObjects = headObjects;
      const stat = await fs.stat(file.filePath).catch(() => null);
      if (stat && stat.size > HEADER_PROBE_BYTES) {
        const fullRaw = await fs.readFile(file.filePath, "utf8").catch(() => "");
        if (!fullRaw) continue;
        allObjects = parseJsonlObjects(fullRaw);
      }

      const fullMatch = headMatch.matched
        ? headMatch
        : recordMatchesProject(allObjects, projectRoot);

      if (!fullMatch.matched) {
        continue;
      }

      const { turns, lastError } = extractCodexTurns(allObjects);
      return {
        agent: "codex",
        capturedAt: new Date(file.mtimeMs).toISOString(),
        sourcePath: file.filePath,
        turns,
        lastError,
      };
    }

    return null;
  }

  async inject(
    projectRoot: string,
    handoffPrompt: string,
    options: InjectOptions
  ): Promise<InjectResult> {
    if (options.stdout) {
      return deliverClipboardOrStdout(handoffPrompt, { stdout: true });
    }

    if (options.run) {
      const codexBin = await findExecutableInPath("codex");
      if (codexBin) {
        const res = await spawnCodexCli(codexBin, projectRoot, handoffPrompt);
        if (res.ok) {
          return {
            method: "cli-spawn",
            detail: `Launched Codex CLI (${codexBin}) with handoff prompt.`,
          };
        }
        return deliverClipboardOrStdout(handoffPrompt, {
          extraNote: `Codex CLI exited (${res.error ?? `code ${res.code ?? "unknown"}`}).`,
        });
      }

      return deliverClipboardOrStdout(handoffPrompt, {
        extraNote: "Codex CLI binary ('codex') was not found in PATH.",
      });
    }

    return deliverClipboardOrStdout(handoffPrompt, {});
  }
}
