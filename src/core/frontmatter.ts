import fs from "node:fs/promises";
import path from "node:path";
import type { FeatureFrontmatter } from "../types.js";
import { fileExists, normalizeLineEndings, resolveXmemPaths } from "./paths.js";

export type FrontmatterValue = string | string[];
export type FrontmatterData = Record<string, FrontmatterValue>;

export interface ParsedFrontmatter {
  data: FrontmatterData;
  body: string;
  hasFrontmatter: boolean;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (typeof parsed === "string") {
          return parsed;
        }
      } catch {
        return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      }
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  return trimmed;
}

function parseInlineArray(raw: string): string[] {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  return inner
    .split(",")
    .map((item) => unquoteYamlScalar(item))
    .filter((item) => item.length > 0);
}

function formatYamlScalar(value: string): string {
  if (value.length === 0) return '""';
  const needsQuotes =
    value.includes("\n") ||
    value.includes(": ") ||
    value.endsWith(":") ||
    value.includes("#") ||
    value !== value.trim() ||
    /^["'{[\]>-]|^[*!&%@`|]/.test(value);

  return needsQuotes ? JSON.stringify(value) : value;
}

export function parseFrontmatter(markdown: string): ParsedFrontmatter {
  const normalized = normalizeLineEndings(markdown);
  if (!normalized.startsWith("---\n")) {
    return {
      data: {},
      body: normalized,
      hasFrontmatter: false,
    };
  }

  const lines = normalized.split("\n");
  let closingIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    return {
      data: {},
      body: normalized,
      hasFrontmatter: false,
    };
  }

  const yamlLines = lines.slice(1, closingIndex);
  const data: FrontmatterData = {};
  let currentArrayKey: string | null = null;

  for (const line of yamlLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const listMatch = /^\s*-\s+(.*)$/.exec(line);
    if (listMatch && currentArrayKey !== null) {
      const existing = data[currentArrayKey];
      const item = unquoteYamlScalar(listMatch[1]);
      if (Array.isArray(existing)) {
        existing.push(item);
      } else {
        data[currentArrayKey] = [item];
      }
      continue;
    }

    const kvMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kvMatch) {
      currentArrayKey = null;
      continue;
    }

    const [, key, rawValue] = kvMatch;
    const trimmedValue = rawValue.trim();

    if (trimmedValue.length === 0) {
      data[key] = [];
      currentArrayKey = key;
    } else if (trimmedValue.startsWith("[") && trimmedValue.endsWith("]")) {
      data[key] = parseInlineArray(trimmedValue);
      currentArrayKey = null;
    } else {
      data[key] = unquoteYamlScalar(trimmedValue);
      currentArrayKey = null;
    }
  }

  let bodyLines = lines.slice(closingIndex + 1);
  if (bodyLines.length > 0 && bodyLines[0] === "") {
    bodyLines = bodyLines.slice(1);
  }

  return {
    data,
    body: bodyLines.join("\n"),
    hasFrontmatter: true,
  };
}

export function serializeFrontmatter(
  data: Record<string, FrontmatterValue | undefined>,
  body: string
): string {
  const yamlLines: string[] = [];

  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      if (value.length === 0) {
        yamlLines.push(`${key}: []`);
      } else {
        yamlLines.push(`${key}:`);
        for (const item of value) {
          yamlLines.push(`  - ${formatYamlScalar(item)}`);
        }
      }
    } else {
      yamlLines.push(`${key}: ${formatYamlScalar(value)}`);
    }
  }

  const normalizedBody = normalizeLineEndings(body).replace(/^\n+/, "").trimEnd();
  if (!normalizedBody) {
    return `---\n${yamlLines.join("\n")}\n---\n`;
  }
  return `---\n${yamlLines.join("\n")}\n---\n\n${normalizedBody}\n`;
}

export interface FeatureDocument {
  slug: string;
  fileName: string;
  filePath: string;
  frontmatter: FeatureFrontmatter;
  body: string;
  raw: string;
}

function asString(value: FrontmatterValue | undefined, fallback: string): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length > 0) return value[0];
  return fallback;
}

function asStringArray(value: FrontmatterValue | undefined): string[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

export async function readFeatureFiles(
  projectRoot: string
): Promise<FeatureDocument[]> {
  const paths = resolveXmemPaths(projectRoot);
  if (!(await fileExists(paths.featuresDir))) {
    return [];
  }

  const entries = await fs.readdir(paths.featuresDir, { withFileTypes: true });
  const mdFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const features: FeatureDocument[] = [];
  for (const fileName of mdFiles) {
    const filePath = path.join(paths.featuresDir, fileName);
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = parseFrontmatter(raw);
    const defaultSlug = fileName.replace(/\.md$/i, "");

    const frontmatter: FeatureFrontmatter = {
      ...parsed.data,
      feature: asString(parsed.data.feature, defaultSlug),
      title: asString(parsed.data.title, defaultSlug),
      status: asString(parsed.data.status, "in-progress"),
      branch: asString(parsed.data.branch, ""),
      updated_at: asString(parsed.data.updated_at, ""),
      last_agent: asString(parsed.data.last_agent, ""),
      summary: asString(parsed.data.summary, ""),
      key_files: asStringArray(parsed.data.key_files),
    };

    features.push({
      slug: frontmatter.feature,
      fileName,
      filePath,
      frontmatter,
      body: parsed.body,
      raw,
    });
  }

  return features;
}
