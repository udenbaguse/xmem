import fs from "node:fs/promises";
import path from "node:path";
import { getAdapter } from "../adapters/index.js";
import { upsertAgentsMd } from "../core/agents-md.js";
import { readConfig } from "../core/config.js";
import {
  parseFrontmatter,
  readFeatureFiles,
  serializeFrontmatter,
} from "../core/frontmatter.js";
import { collectGitSnapshot } from "../core/git.js";
import {
  estimateTokens,
  fileExists,
  formatSnapshotTimestamp,
  normalizeLineEndings,
  resolveXmemPaths,
  slugifyFeature,
  truncateText,
} from "../core/paths.js";
import { redactSecrets } from "../core/redactor.js";
import type {
  AgentName,
  FeatureFrontmatter,
  GitSnapshot,
  NormalizedSession,
  SessionTurn,
  SnapshotArchive,
  XmemConfig,
  XmemState,
} from "../types.js";

export interface SaveOptions {
  agent?: string;
  message?: string;
  feature?: string;
  saveFeature?: boolean;
}

export interface SaveResult {
  agent: AgentName;
  state: XmemState;
  activeContextPath: string;
  snapshotPath: string;
  featurePath: string | null;
  redactedCount: number;
}

function maybeRedact(
  text: string,
  enabled: boolean
): { text: string; count: number } {
  if (!enabled || !text) {
    return { text, count: 0 };
  }
  const res = redactSecrets(text);
  return { text: res.text, count: res.redactedCount };
}

function toTitleCase(slug: string): string {
  return slug
    .split("-")
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function readExistingFocusFallback(
  activeContextFile: string
): Promise<string | undefined> {
  if (!(await fileExists(activeContextFile))) {
    return undefined;
  }
  try {
    const raw = normalizeLineEndings(
      await fs.readFile(activeContextFile, "utf8")
    );
    const match = /## Fokus Saat Ini\n+([^\n#]+)/.exec(raw);
    const line = match?.[1]?.trim();
    return line || undefined;
  } catch {
    return undefined;
  }
}

function renderActiveContext(params: {
  agent: AgentName;
  savedAt: string;
  linkedFeature: string | null;
  focusText: string;
  git: GitSnapshot;
  sourcePath: string | null;
  turns: SessionTurn[];
  omittedCount: number;
  lastError?: string;
  artifacts?: string[];
}): string {
  const lines: string[] = [
    "# Active Context",
    "",
    `- **Saved At:** ${params.savedAt}`,
    `- **Agent:** ${params.agent}`,
    `- **Branch:** ${params.git.branch}`,
    `- **HEAD:** ${params.git.head}`,
    `- **Linked Feature:** ${params.linkedFeature ?? "none"}`,
    `- **Session Source:** ${params.sourcePath ?? "git-manual-fallback"}`,
    "",
    "## Fokus Saat Ini",
    params.focusText,
    "",
    "## Jejak Perubahan Git",
    `- **Git Repo:** ${params.git.isRepo ? "yes" : "no"}`,
    `- **Dirty Files (${params.git.dirtyFiles.length}):**`,
  ];

  if (params.git.dirtyFiles.length === 0) {
    lines.push("  - (clean working tree)");
  } else {
    for (const file of params.git.dirtyFiles.slice(0, 25)) {
      lines.push(`  - ${file}`);
    }
    if (params.git.dirtyFiles.length > 25) {
      lines.push(`  - ... (+${params.git.dirtyFiles.length - 25} more files)`);
    }
  }

  if (params.git.diffStat) {
    lines.push("", "```text", params.git.diffStat, "```");
  }

  lines.push("", `## Ringkasan Sesi Terakhir (${params.agent})`);

  if (params.artifacts && params.artifacts.length > 0) {
    lines.push(`- **Artifacts:** ${params.artifacts.join(", ")}`);
  }
  if (params.lastError) {
    lines.push(`- **Last Error:** ${params.lastError}`);
  }

  if (params.omittedCount > 0) {
    lines.push(
      `_(Omitted ${params.omittedCount} earlier turn(s) to fit token budget)_`
    );
  }

  if (params.turns.length === 0) {
    lines.push(
      "No local session transcript found; preserved Git state and manual focus note."
    );
  } else {
    for (const turn of params.turns) {
      const label = turn.role === "user" ? "User" : "Assistant";
      lines.push("", `### ${label}`, turn.text);
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function buildBudgetedActiveContext(params: {
  agent: AgentName;
  savedAt: string;
  linkedFeature: string | null;
  focusText: string;
  git: GitSnapshot;
  session: NormalizedSession | null;
  config: XmemConfig;
}): string {
  const allTurns = (params.session?.turns ?? []).map((t) => ({
    ...t,
    text: truncateText(t.text, 600),
  }));

  const keptTurns = [...allTurns];
  let omittedCount = 0;

  let rendered = renderActiveContext({
    agent: params.agent,
    savedAt: params.savedAt,
    linkedFeature: params.linkedFeature,
    focusText: params.focusText,
    git: params.git,
    sourcePath: params.session?.sourcePath ?? null,
    turns: keptTurns,
    omittedCount,
    lastError: params.session?.lastError,
    artifacts: params.session?.artifacts,
  });

  while (
    estimateTokens(rendered) > params.config.tokenBudget &&
    keptTurns.length > 0
  ) {
    keptTurns.shift();
    omittedCount += 1;
    rendered = renderActiveContext({
      agent: params.agent,
      savedAt: params.savedAt,
      linkedFeature: params.linkedFeature,
      focusText: params.focusText,
      git: params.git,
      sourcePath: params.session?.sourcePath ?? null,
      turns: keptTurns,
      omittedCount,
      lastError: params.session?.lastError,
      artifacts: params.session?.artifacts,
    });
  }

  if (estimateTokens(rendered) > params.config.tokenBudget && params.git.diffStat) {
    const trimmedGit: GitSnapshot = {
      ...params.git,
      diffStat: truncateText(params.git.diffStat, 400),
    };
    rendered = renderActiveContext({
      agent: params.agent,
      savedAt: params.savedAt,
      linkedFeature: params.linkedFeature,
      focusText: params.focusText,
      git: trimmedGit,
      sourcePath: params.session?.sourcePath ?? null,
      turns: keptTurns,
      omittedCount,
      lastError: params.session?.lastError,
      artifacts: params.session?.artifacts,
    });
  }

  return rendered;
}

async function rotateSnapshots(
  snapshotsDir: string,
  maxSnapshots: number
): Promise<void> {
  const entries = await fs.readdir(snapshotsDir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".json"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  while (files.length > maxSnapshots) {
    const oldest = files.shift();
    if (oldest) {
      await fs.unlink(path.join(snapshotsDir, oldest)).catch(() => undefined);
    }
  }
}

async function writeUniqueSnapshot(
  snapshotsDir: string,
  agent: AgentName,
  now: Date,
  content: string
): Promise<string> {
  const baseName = `${formatSnapshotTimestamp(now)}_${agent}`;
  let fileName = `${baseName}.json`;
  let targetPath = path.join(snapshotsDir, fileName);

  if (await fileExists(targetPath)) {
    const ms = String(now.getUTCMilliseconds()).padStart(3, "0");
    fileName = `${baseName}-${ms}.json`;
    targetPath = path.join(snapshotsDir, fileName);
  }

  await fs.writeFile(targetPath, content, "utf8");
  return fileName;
}

async function upsertFeatureFile(params: {
  projectRoot: string;
  slug: string;
  rawTitle?: string;
  agent: AgentName;
  savedAt: string;
  git: GitSnapshot;
  summaryText: string;
  redactEnabled: boolean;
}): Promise<{ filePath: string; redactedCount: number }> {
  const paths = resolveXmemPaths(params.projectRoot);
  const filePath = path.join(paths.featuresDir, `${params.slug}.md`);

  let existingTitle = params.rawTitle?.trim() || toTitleCase(params.slug);
  let existingStatus = "in-progress";
  let existingKeyFiles: string[] = [];
  let existingBody = "";

  if (await fileExists(filePath)) {
    const existingRaw = await fs.readFile(filePath, "utf8");
    const parsed = parseFrontmatter(existingRaw);
    if (typeof parsed.data.title === "string" && parsed.data.title.trim()) {
      existingTitle = params.rawTitle?.trim() || parsed.data.title.trim();
    }
    if (typeof parsed.data.status === "string" && parsed.data.status.trim()) {
      existingStatus = parsed.data.status.trim();
    }
    if (Array.isArray(parsed.data.key_files)) {
      existingKeyFiles = parsed.data.key_files;
    }
    existingBody = parsed.body.trim();
  }

  const mergedKeyFiles = Array.from(
    new Set([...existingKeyFiles, ...params.git.dirtyFiles])
  );

  const frontmatter: FeatureFrontmatter = {
    feature: params.slug,
    title: existingTitle,
    status: existingStatus,
    branch: params.git.branch,
    updated_at: params.savedAt,
    last_agent: params.agent,
    summary: truncateText(params.summaryText.replace(/\s+/g, " ").trim(), 220),
    key_files: mergedKeyFiles,
  };

  const body =
    existingBody ||
    [
      "## Ringkasan Fitur",
      params.summaryText,
      "",
      "## Keputusan Teknis & Batasan",
      `- Dikerjakan pada branch \`${params.git.branch}\` (terakhir disimpan oleh \`${params.agent}\`).`,
    ].join("\n");

  const serialized = serializeFrontmatter(frontmatter, body);
  const redacted = maybeRedact(serialized, params.redactEnabled);
  await fs.writeFile(filePath, redacted.text, "utf8");

  return { filePath, redactedCount: redacted.count };
}

export async function runSave(
  projectRoot: string,
  options: SaveOptions = {}
): Promise<SaveResult> {
  const paths = resolveXmemPaths(projectRoot);
  const config = await readConfig(projectRoot);
  const agentInput = options.agent ?? config.defaultAgent;
  const adapter = getAdapter(agentInput);

  await fs.mkdir(paths.snapshotsDir, { recursive: true });
  await fs.mkdir(paths.featuresDir, { recursive: true });
  await fs.mkdir(paths.decisionsDir, { recursive: true });

  const now = new Date();
  const savedAt = now.toISOString();

  const rawSession = await adapter.extract(projectRoot);
  const git = await collectGitSnapshot(projectRoot);

  let totalRedacted = 0;

  const redactedMessage = maybeRedact(
    options.message?.trim() ?? "",
    config.redactSecrets
  );
  totalRedacted += redactedMessage.count;

  let sanitizedSession: NormalizedSession | null = null;
  if (rawSession) {
    const sanitizedTurns: SessionTurn[] = rawSession.turns.map((turn) => {
      const r = maybeRedact(turn.text, config.redactSecrets);
      totalRedacted += r.count;
      return { ...turn, text: r.text };
    });

    const summaryRes = maybeRedact(
      rawSession.summary ?? "",
      config.redactSecrets
    );
    totalRedacted += summaryRes.count;

    const errorRes = maybeRedact(
      rawSession.lastError ?? "",
      config.redactSecrets
    );
    totalRedacted += errorRes.count;

    sanitizedSession = {
      ...rawSession,
      turns: sanitizedTurns,
      summary: rawSession.summary ? summaryRes.text : undefined,
      lastError: rawSession.lastError ? errorRes.text : undefined,
    };
  }

  const diffStatRes = maybeRedact(git.diffStat, config.redactSecrets);
  totalRedacted += diffStatRes.count;
  const sanitizedGit: GitSnapshot = {
    ...git,
    diffStat: diffStatRes.text,
  };

  let focusText = redactedMessage.text;
  if (!focusText && sanitizedSession && sanitizedSession.turns.length > 0) {
    const latestUserTurn = [...sanitizedSession.turns]
      .reverse()
      .find((t) => t.role === "user");
    focusText = truncateText(
      latestUserTurn?.text ??
        sanitizedSession.turns[sanitizedSession.turns.length - 1].text,
      280
    );
  }
  if (!focusText) {
    focusText =
      (await readExistingFocusFallback(paths.activeContextFile)) ??
      `Continue work on branch ${sanitizedGit.branch} (HEAD ${sanitizedGit.head}).`;
  }

  const shouldSaveFeature = Boolean(
    options.saveFeature || (options.feature && options.feature.trim())
  );

  let linkedFeature: string | null = null;
  if (shouldSaveFeature) {
    const rawFeatureSource =
      options.feature?.trim() ||
      (sanitizedGit.isRepo && sanitizedGit.branch !== "no-git"
        ? sanitizedGit.branch
        : "default-feature");
    linkedFeature = slugifyFeature(rawFeatureSource);
  } else {
    const existingFeatures = await readFeatureFiles(projectRoot);
    const branchMatch = existingFeatures.find(
      (f) =>
        (sanitizedGit.isRepo &&
          f.frontmatter.branch &&
          f.frontmatter.branch === sanitizedGit.branch) ||
        f.slug === slugifyFeature(sanitizedGit.branch)
    );
    linkedFeature = branchMatch?.slug ?? null;
  }

  const builtContext = buildBudgetedActiveContext({
    agent: adapter.name,
    savedAt,
    linkedFeature,
    focusText,
    git: sanitizedGit,
    session: sanitizedSession,
    config,
  });

  const finalContextRes = maybeRedact(builtContext, config.redactSecrets);
  totalRedacted += finalContextRes.count;

  await fs.writeFile(paths.activeContextFile, finalContextRes.text, "utf8");

  const snapshotPayload: SnapshotArchive = {
    schemaVersion: 1,
    savedAt,
    agent: adapter.name,
    branch: sanitizedGit.branch,
    head: sanitizedGit.head,
    message: focusText,
    session: sanitizedSession,
    git: sanitizedGit,
    redactedCount: totalRedacted,
  };

  const rawSnapshotJson = `${JSON.stringify(snapshotPayload, null, 2)}\n`;
  const finalSnapshotRes = maybeRedact(rawSnapshotJson, config.redactSecrets);
  totalRedacted += finalSnapshotRes.count;

  const snapshotFileName = await writeUniqueSnapshot(
    paths.snapshotsDir,
    adapter.name,
    now,
    finalSnapshotRes.text
  );
  await rotateSnapshots(paths.snapshotsDir, config.maxSnapshots);

  let featurePath: string | null = null;
  if (shouldSaveFeature && linkedFeature) {
    const featureRes = await upsertFeatureFile({
      projectRoot,
      slug: linkedFeature,
      rawTitle: options.feature,
      agent: adapter.name,
      savedAt,
      git: sanitizedGit,
      summaryText: focusText,
      redactEnabled: config.redactSecrets,
    });
    featurePath = featureRes.filePath;
    totalRedacted += featureRes.redactedCount;
  }

  if (await fileExists(paths.agentsMdFile)) {
    await upsertAgentsMd(projectRoot, {
      activeBranch: sanitizedGit.branch,
      linkedFeature,
      lastAgent: adapter.name,
      savedAt,
    });
  }

  const finalGit = await collectGitSnapshot(projectRoot);
  const finalSavedAt = new Date().toISOString();
  const activeTokens = estimateTokens(finalContextRes.text);
  const state: XmemState = {
    schemaVersion: 1,
    activeBranch: finalGit.branch,
    linkedFeature,
    lastAgent: adapter.name,
    savedAt: finalSavedAt,
    git: {
      head: finalGit.head,
      dirtyFiles: finalGit.dirtyFiles,
    },
    tokens: {
      activeContext: activeTokens,
      budgetLimit: config.tokenBudget,
    },
    latestSnapshot: `snapshots/${snapshotFileName}`,
    message: redactedMessage.text || undefined,
  };

  await fs.writeFile(
    paths.stateFile,
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8"
  );

  console.log(`Saved ${adapter.name} context to .xmem/local/active-context.md`);
  console.log(
    `- Tokens: ${activeTokens} / ${config.tokenBudget} | Branch: ${sanitizedGit.branch} (${sanitizedGit.head})`
  );
  console.log(
    `- Session source: ${sanitizedSession?.sourcePath ?? "git/manual fallback"}`
  );
  if (totalRedacted > 0) {
    console.log(`- Secrets redacted: ${totalRedacted}`);
  }
  if (featurePath) {
    console.log(`- Feature saved: ${path.relative(projectRoot, featurePath)}`);
  }

  return {
    agent: adapter.name,
    state,
    activeContextPath: paths.activeContextFile,
    snapshotPath: path.join(paths.snapshotsDir, snapshotFileName),
    featurePath,
    redactedCount: totalRedacted,
  };
}
