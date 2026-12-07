import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { deliverClipboardOrStdout } from "../core/clipboard.js";
import {
  fileExists,
  normalizeLineEndings,
  slugifyFeature,
  truncateText,
} from "../core/paths.js";
import type {
  AgentAdapter,
  InjectOptions,
  InjectResult,
  NormalizedSession,
  SessionTurn,
} from "../types.js";

const MAX_DIRS_TO_SCAN = 40;
const MAX_TURNS = 10;
const MAX_TURN_CHARS = 800;

interface CandidateMatch {
  sourcePath: string;
  score: number;
  mtimeMs: number;
  isDirectory: boolean;
}

function getAntigravityBaseDir(): string {
  const override = process.env.XMEM_ANTIGRAVITY_DIR?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".gemini", "antigravity", "brain");
}

function buildProjectMatchers(projectRoot: string): {
  exactPaths: string[];
  projectName: string;
  projectSlug: string;
} {
  const resolved = path.resolve(projectRoot);
  const forward = resolved.replace(/\\/g, "/");
  const back = resolved.replace(/\//g, "\\");
  const escapedBack = back.replace(/\\/g, "\\\\");
  const exactPaths = Array.from(new Set([resolved, forward, back, escapedBack]));
  const projectName = path.basename(resolved);
  const projectSlug = slugifyFeature(projectName);
  return { exactPaths, projectName, projectSlug };
}

function scoreTextForProject(
  rawText: string,
  matchers: ReturnType<typeof buildProjectMatchers>
): number {
  if (!rawText) return 0;
  const text = process.platform === "win32" ? rawText.toLowerCase() : rawText;

  for (const candidate of matchers.exactPaths) {
    const needle = process.platform === "win32" ? candidate.toLowerCase() : candidate;
    if (needle && text.includes(needle)) {
      return 100;
    }
  }

  if (matchers.projectName.length >= 3) {
    const nameNeedle =
      process.platform === "win32"
        ? matchers.projectName.toLowerCase()
        : matchers.projectName;
    const escaped = nameNeedle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRegex = new RegExp(`(?:^|[\\\\/\\s"'\\\`])${escaped}(?:[\\\\/\\s"'\\\`]|$)`);
    if (boundaryRegex.test(text)) {
      return 40;
    }
  }

  return 0;
}

async function readBoundedText(filePath: string, maxBytes = 131072): Promise<string> {
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(filePath, "r");
    const stat = await handle.stat();
    if (stat.size <= maxBytes) {
      return await handle.readFile({ encoding: "utf8" });
    }
    const offset = Math.max(0, stat.size - maxBytes);
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, offset);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } catch {
    return "";
  } finally {
    await handle?.close();
  }
}

function extractTextField(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => extractTextField(item))
      .filter((s) => s.length > 0)
      .join("\n");
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.text === "string") return record.text;
    if (typeof record.content === "string") return record.content;
    if (typeof record.message === "string") return record.message;
    if (typeof record.user_input === "string") return record.user_input;
    if (typeof record.response === "string") return record.response;
  }
  return "";
}

function parseAntigravityJsonl(raw: string): {
  turns: SessionTurn[];
  lastError?: string;
} {
  const turns: SessionTurn[] = [];
  let lastError: string | undefined;

  for (const line of normalizeLineEndings(raw).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let obj: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        continue;
      }
      obj = parsed as Record<string, unknown>;
    } catch {
      continue;
    }

    const typeVal = typeof obj.type === "string" ? obj.type.toUpperCase() : "";
    const roleVal = typeof obj.role === "string" ? obj.role.toLowerCase() : "";
    const timestamp =
      typeof obj.created_at === "string"
        ? obj.created_at
        : typeof obj.timestamp === "string"
          ? obj.timestamp
          : undefined;

    let role: "user" | "assistant" | null = null;
    if (typeVal === "USER_INPUT" || roleVal === "user") {
      role = "user";
    } else if (
      typeVal === "PLANNER_RESPONSE" ||
      typeVal === "MODEL_RESPONSE" ||
      typeVal === "ASSISTANT_RESPONSE" ||
      roleVal === "assistant" ||
      roleVal === "model"
    ) {
      role = "assistant";
    }

    if (typeof obj.error === "string" && obj.error.trim()) {
      lastError = truncateText(obj.error.trim(), 300);
    }

    if (!role) continue;

    const text = extractTextField(obj.content ?? obj.text ?? obj.message).trim();
    if (!text) continue;

    turns.push({
      role,
      text: truncateText(text, MAX_TURN_CHARS),
      timestamp,
    });
  }

  return { turns: turns.slice(-MAX_TURNS), lastError };
}

async function listSessionFiles(
  dirPath: string
): Promise<{ jsonlFiles: string[]; mdFiles: string[]; jsonFiles: string[] }> {
  const jsonlFiles: string[] = [];
  const mdFiles: string[] = [];
  const jsonFiles: string[] = [];

  const transcriptPath = path.join(
    dirPath,
    ".system_generated",
    "logs",
    "transcript.jsonl"
  );
  if (await fileExists(transcriptPath)) {
    jsonlFiles.push(transcriptPath);
  }

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const fullPath = path.join(dirPath, entry.name);
      const lower = entry.name.toLowerCase();
      if (lower.endsWith(".jsonl")) {
        jsonlFiles.push(fullPath);
      } else if (lower.endsWith(".md")) {
        mdFiles.push(fullPath);
      } else if (lower.endsWith(".json")) {
        jsonFiles.push(fullPath);
      }
    }
  } catch {
    // Ignore unreadable directory entries
  }

  return { jsonlFiles, mdFiles, jsonFiles };
}

export class AntigravityAdapter implements AgentAdapter {
  readonly name = "antigravity" as const;

  async extract(projectRoot: string): Promise<NormalizedSession | null> {
    const baseDir = getAntigravityBaseDir();
    if (!(await fileExists(baseDir))) {
      return null;
    }

    const matchers = buildProjectMatchers(projectRoot);
    let entries;
    try {
      entries = await fs.readdir(baseDir, { withFileTypes: true });
    } catch {
      return null;
    }

    const dirsWithTime: Array<{ name: string; fullPath: string; mtimeMs: number }> = [];
    const directFiles: Array<{ name: string; fullPath: string; mtimeMs: number }> = [];

    for (const entry of entries) {
      const fullPath = path.join(baseDir, entry.name);
      try {
        const stat = await fs.stat(fullPath);
        if (entry.isDirectory()) {
          dirsWithTime.push({ name: entry.name, fullPath, mtimeMs: stat.mtimeMs });
        } else if (entry.isFile() && /\.(md|jsonl|json)$/i.test(entry.name)) {
          directFiles.push({ name: entry.name, fullPath, mtimeMs: stat.mtimeMs });
        }
      } catch {
        continue;
      }
    }

    dirsWithTime.sort((a, b) => b.mtimeMs - a.mtimeMs);
    directFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);

    const candidates: CandidateMatch[] = [];

    for (const dir of dirsWithTime.slice(0, MAX_DIRS_TO_SCAN)) {
      let score = 0;
      const lowerDir = dir.name.toLowerCase();
      if (
        lowerDir === matchers.projectName.toLowerCase() ||
        slugifyFeature(dir.name) === matchers.projectSlug
      ) {
        score = Math.max(score, 80);
      }

      const files = await listSessionFiles(dir.fullPath);
      for (const filePath of [...files.jsonlFiles, ...files.mdFiles, ...files.jsonFiles]) {
        const sample = await readBoundedText(filePath, 65536);
        score = Math.max(score, scoreTextForProject(sample, matchers));
        if (score >= 100) break;
      }

      if (score > 0) {
        candidates.push({
          sourcePath: dir.fullPath,
          score,
          mtimeMs: dir.mtimeMs,
          isDirectory: true,
        });
      }
    }

    for (const file of directFiles.slice(0, MAX_DIRS_TO_SCAN)) {
      const sample = await readBoundedText(file.fullPath, 65536);
      const score = scoreTextForProject(sample, matchers);
      if (score > 0) {
        candidates.push({
          sourcePath: file.fullPath,
          score,
          mtimeMs: file.mtimeMs,
          isDirectory: false,
        });
      }
    }

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.mtimeMs - a.mtimeMs;
    });

    const winner = candidates[0];
    let turns: SessionTurn[] = [];
    let lastError: string | undefined;
    let summary: string | undefined;
    const artifacts: string[] = [];

    if (winner.isDirectory) {
      const files = await listSessionFiles(winner.sourcePath);
      for (const jsonlPath of files.jsonlFiles) {
        const content = await readBoundedText(jsonlPath, 262144);
        const parsed = parseAntigravityJsonl(content);
        if (parsed.turns.length > 0) {
          turns = parsed.turns;
          lastError = parsed.lastError;
          break;
        }
      }

      const mdStats: Array<{ filePath: string; mtimeMs: number }> = [];
      for (const mdPath of files.mdFiles) {
        try {
          const stat = await fs.stat(mdPath);
          mdStats.push({ filePath: mdPath, mtimeMs: stat.mtimeMs });
        } catch {
          continue;
        }
      }
      mdStats.sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (const item of mdStats.slice(0, 3)) {
        artifacts.push(path.basename(item.filePath));
        if (!summary) {
          const rawMd = normalizeLineEndings(await readBoundedText(item.filePath, 16384)).trim();
          if (rawMd) {
            summary = truncateText(rawMd, MAX_TURN_CHARS);
          }
        }
      }

      if (turns.length === 0 && summary) {
        turns.push({
          role: "assistant",
          text: summary,
        });
      }
    } else {
      const raw = await readBoundedText(winner.sourcePath, 262144);
      if (winner.sourcePath.toLowerCase().endsWith(".jsonl")) {
        const parsed = parseAntigravityJsonl(raw);
        turns = parsed.turns;
        lastError = parsed.lastError;
      } else {
        const trimmed = normalizeLineEndings(raw).trim();
        if (trimmed) {
          summary = truncateText(trimmed, MAX_TURN_CHARS);
          artifacts.push(path.basename(winner.sourcePath));
          turns.push({
            role: "assistant",
            text: summary,
          });
        }
      }
    }

    return {
      agent: "antigravity",
      capturedAt: new Date(winner.mtimeMs).toISOString(),
      sourcePath: winner.sourcePath,
      turns,
      lastError,
      summary,
      artifacts: artifacts.length > 0 ? artifacts : undefined,
    };
  }

  async inject(
    _projectRoot: string,
    handoffPrompt: string,
    options: InjectOptions
  ): Promise<InjectResult> {
    const extraNote = options.run
      ? "Antigravity IDE does not support headless --run spawn; using handoff delivery instead."
      : undefined;

    return deliverClipboardOrStdout(handoffPrompt, {
      stdout: options.stdout,
      extraNote,
    });
  }
}
