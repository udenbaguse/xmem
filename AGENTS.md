# AGENTS.md — Repository Rules for `xmem`

This project implements `xmem`, a zero-runtime-dependency, local-first CLI tool for cross-agent context handoff (`antigravity` <-> `codex`) on Node.js 20+.

## Mandatory Engineering Guardrails

1. **Zero Runtime Dependencies:**
   - Do not add a `dependencies` section to `package.json`. Use only Node.js built-in modules (`node:fs/promises`, `node:path`, `node:os`, `node:util`, `node:child_process`, `node:test`, `node:assert/strict`).
   - `devDependencies` must contain only `typescript` and `@types/node`.
2. **Strict TypeScript ESM (`NodeNext`):**
   - `package.json` uses `"type": "module"`; `tsconfig.json` uses `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, and `"strict": true`.
   - All relative imports inside `src/` and `tests/` must include the `.js` extension.
3. **Cross-OS Compatibility (Windows, macOS, Linux):**
   - Always normalize `\r\n` to `\n` when parsing Markdown and YAML frontmatter.
   - Use `path.join` / `path.resolve` for all path operations.
   - Wrap external binaries (`git`, `codex`, `clip`, `pbcopy`, `wl-copy`, `xclip`, `xsel`) with safe platform handling and graceful fallbacks.
4. **Data Security:**
   - Always pass content through `redactSecrets()` before writing to `.xmem/local/`, `.xmem/features/`, or export bundles.
   - Never modify or delete `.xmem/features/` during `xmem clear`.

## Build & Verification Commands

- Build: `npm run build`
- Test: `npm test`
- CLI help check: `node ./dist/cli.js --help`
