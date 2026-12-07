import { spawn } from "node:child_process";
import type { InjectResult } from "../types.js";

export interface ClipboardResult {
  ok: boolean;
  utility?: string;
  error?: string;
}

function runClipboardCommand(
  command: string,
  args: string[],
  text: string
): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: { ok: boolean; error?: string }): void => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    try {
      const child = spawn(command, args, {
        stdio: ["pipe", "ignore", "pipe"],
        windowsHide: true,
      });

      let stderr = "";
      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });

      child.on("error", (err) => {
        finish({ ok: false, error: err.message });
      });

      child.stdin?.on("error", (err) => {
        finish({ ok: false, error: err.message });
      });

      child.on("close", (code) => {
        if (code === 0) {
          finish({ ok: true });
        } else {
          finish({
            ok: false,
            error: stderr.trim() || `${command} exited with code ${code ?? "unknown"}`,
          });
        }
      });

      child.stdin?.end(text, "utf8");
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

export async function copyToClipboard(text: string): Promise<ClipboardResult> {
  if (process.env.XMEM_DISABLE_CLIPBOARD === "1") {
    return {
      ok: false,
      error: "Clipboard copy skipped because XMEM_DISABLE_CLIPBOARD=1.",
    };
  }

  const candidates: Array<{ command: string; args: string[] }> =
    process.platform === "win32"
      ? [{ command: "clip", args: [] }]
      : process.platform === "darwin"
        ? [{ command: "pbcopy", args: [] }]
        : [
            { command: "wl-copy", args: [] },
            { command: "xclip", args: ["-selection", "clipboard"] },
            { command: "xsel", args: ["--clipboard", "--input"] },
          ];

  let lastError = "No clipboard utility available.";
  for (const candidate of candidates) {
    const res = await runClipboardCommand(candidate.command, candidate.args, text);
    if (res.ok) {
      return { ok: true, utility: candidate.command };
    }
    if (res.error) {
      lastError = res.error;
    }
  }

  return { ok: false, error: lastError };
}

export async function deliverClipboardOrStdout(
  handoffPrompt: string,
  options: { stdout?: boolean; extraNote?: string }
): Promise<InjectResult> {
  if (options.stdout) {
    process.stdout.write(
      handoffPrompt.endsWith("\n") ? handoffPrompt : `${handoffPrompt}\n`
    );
    return {
      method: "stdout",
      detail: "Printed handoff prompt to stdout.",
    };
  }

  const clipRes = await copyToClipboard(handoffPrompt);
  const prefix = options.extraNote ? `${options.extraNote} ` : "";
  if (clipRes.ok) {
    return {
      method: "clipboard",
      detail: `${prefix}Copied handoff prompt to clipboard via ${clipRes.utility ?? "system clipboard"} and updated AGENTS.md.`,
    };
  }

  return {
    method: "pointer-file",
    detail: `${prefix}Clipboard unavailable (${clipRes.error ?? "no utility"}). Context is ready in AGENTS.md and .xmem/local/active-context.md.`,
  };
}
