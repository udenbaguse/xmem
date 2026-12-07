# System & Technical Design Document: `xmem`

## 1. Arsitektur Tingkat Tinggi

`xmem` menggunakan arsitektur **Two-Tier Local-First Memory** yang memisahkan memori sesi pribadi yang cepat berubah dari memori fitur tim yang persisten di Git.

```text
+-------------------------------------------------------------------+
|                        Developer / CLI                            |
|   npx xmem init | save | load | status | export | clear           |
+---------------------------------+---------------------------------+
                                  |
                 +----------------+----------------+
                 v                                 v
+---------------------------------+ +-------------------------------+
|       Agent Adapter Layer       | |      Git & Core Engine        |
|  - AntigravityAdapter           | |  - Git Snapshot Collector     |
|  - CodexAdapter                 | |  - Frontmatter Parser         |
|  - Extensible Registry          | |  - Secret Redactor            |
+----------------+----------------+ |  - Token Estimator            |
                 |                  +---------------+---------------+
                 +----------------+-----------------+
                                  v
+-------------------------------------------------------------------+
|                   Project Storage (.xmem/)                        |
|  [Gitignored] .xmem/local/     -> active-context.md, state.json   |
|  [Tracked]    .xmem/features/  -> <feature-slug>.md               |
|  [Tracked]    .xmem/decisions/ -> <id>-<decision>.md              |
|  [Tracked]    AGENTS.md        -> Pointer untuk semua AI agent    |
+-------------------------------------------------------------------+
```

---

## 2. Struktur Direktori Repository (`xmem`)

```text
xmem/
├── package.json
├── tsconfig.json
├── .gitignore
├── PRD.md
├── DESIGN.md
├── AGENT.md
├── src/
│   ├── cli.ts                  # Entry point CLI & argument parser
│   ├── types.ts                # Definisi tipe data & interface kontrak
│   ├── core/
│   │   ├── paths.ts            # Resolver path proyek, slugifier, token estimator
│   │   ├── config.ts           # Pembaca & default generator .xmem/config.json
│   │   ├── frontmatter.ts      # Parser & serializer YAML frontmatter (CRLF-safe)
│   │   ├── redactor.ts         # Penyaring pola secret/kredensial berbasis regex
│   │   ├── git.ts              # Ekstraktor branch, HEAD, dirty files, diff stat
│   │   ├── clipboard.ts        # Utilitas salin clipboard lintas OS (Win/Mac/Linux)
│   │   └── agents-md.ts        # Manajemen blok marker di AGENTS.md
│   ├── adapters/
│   │   ├── index.ts            # Registry & resolver adapter berdasarkan nama agent
│   │   ├── antigravity.ts      # Ekstraksi artifak lokal & injeksi handoff Antigravity
│   │   └── codex.ts            # Ekstraksi sesi JSONL & launcher CLI Codex
│   └── commands/
│       ├── init.ts             # Implementasi xmem init
│       ├── save.ts             # Implementasi xmem save
│       ├── load.ts             # Implementasi xmem load
│       ├── status.ts           # Implementasi xmem status
│       ├── export.ts           # Implementasi xmem export
│       └── clear.ts            # Implementasi xmem clear
└── tests/
    ├── frontmatter.test.ts     # Unit test parser & serializer frontmatter
    ├── redactor.test.ts        # Unit test sensor API key, JWT, & env secret
    └── workflow.test.ts        # Integration test init -> save -> status -> load -> clear
```

---

## 3. Struktur Direktori di dalam Proyek Pengguna

```text
target-project/
├── .xmem/
│   ├── config.json                 # [Git-tracked] Konfigurasi anggaran token & opsi
│   ├── decisions/                  # [Git-tracked] Keputusan teknis lintas fitur
│   ├── features/                   # [Git-tracked] 1 file per fitur/branch tim
│   │   ├── feat-a-auth.md
│   │   └── feat-b-payment.md
│   └── local/                      # [Gitignored] Handoff pribadi antar agent
│       ├── state.json
│       ├── active-context.md
│       └── snapshots/
│           └── YYYYMMDD-HHmmss_<agent>.json
├── AGENTS.md                       # [Git-tracked] Pointer otomatis ke .xmem/
└── .gitignore                      # Otomatis memuat ".xmem/local/"
```

---

## 4. Skema Data & Kontrak Interface

### A. `.xmem/config.json`
```json
{
  "schemaVersion": 1,
  "tokenBudget": 1800,
  "maxSnapshots": 10,
  "redactSecrets": true,
  "defaultAgent": "codex"
}
```

### B. `.xmem/local/state.json`
```json
{
  "schemaVersion": 1,
  "activeBranch": "feat/payment-webhook",
  "linkedFeature": "feat-payment-webhook",
  "lastAgent": "antigravity",
  "savedAt": "2026-12-07T13:20:00.000Z",
  "git": {
    "head": "9f3a1c2",
    "dirtyFiles": ["src/payments/webhook.ts"]
  },
  "tokens": {
    "activeContext": 420,
    "budgetLimit": 1800
  },
  "latestSnapshot": "snapshots/20261207-132000_antigravity.json"
}
```

### C. `.xmem/features/<feature-slug>.md`
```markdown
---
feature: feat-payment-webhook
title: Payment Webhook Verification
status: in-progress
branch: feat/payment-webhook
updated_at: 2026-12-07T13:30:00.000Z
last_agent: codex
summary: Verifikasi signature HMAC SHA-256 memakai raw body buffer sebelum JSON parsing.
key_files:
  - src/payments/webhook.ts
  - src/payments/signature.ts
---

## Ringkasan Fitur
Deskripsi singkat tujuan fitur.

## Keputusan Teknis & Batasan
- Batasan arsitektur yang wajib dipatuhi agent berikutnya.
```

### D. Kontrak Adapter (`src/types.ts`)
```ts
export type AgentName = "antigravity" | "codex";

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
  touchedFiles?: string[];
}

export interface NormalizedSession {
  agent: AgentName;
  capturedAt: string;
  sourcePath: string | null;
  turns: SessionTurn[];
  lastError?: string;
}

export interface InjectResult {
  method: "clipboard" | "pointer-file" | "cli-spawn" | "stdout";
  detail: string;
}

export interface AgentAdapter {
  readonly name: AgentName;
  extract(projectRoot: string): Promise<NormalizedSession null |>;
  inject(
    projectRoot: string,
    handoffPrompt: string,
    options: { run?: boolean; stdout?: boolean }
  ): Promise<InjectResult>;
}
```

---

## 5. Detail Mekanisme Inti

### 1. Ekstraksi 3 Lapis pada `xmem save`
1. **Lapisan 1 — Native Session Adapter:**
   - **Antigravity:** Memindai direktori sesi/artifak lokal (default `~/.gemini/antigravity/brain` atau override via `XMEM_ANTIGRAVITY_DIR`) yang cocok dengan nama/path proyek dan mengambil artifak tugas terbaru.
   - **Codex:** Memindai file sesi `.jsonl` (default `~/.codex/sessions` atau override via `XMEM_CODEX_DIR`), mencocokkan `cwd` dengan `projectRoot`, dan mengekstrak 10 giliran percakapan terakhir.
2. **Lapisan 2 — Proactive Rule Hook (`AGENTS.md`):**
   - Blok instruksi di `AGENTS.md` mengarahkan agent aktif untuk menjaga ringkasan progres di `.xmem/local/active-context.md` saat menyelesaikan subtugas, sehingga data tetap aman jika terkena limit mendadak.
3. **Lapisan 3 — Git & Manual Fallback:**
   - Jika log sesi lokal tidak ditemukan, `save` tetap berjalan sukses menggunakan `git branch`, `git status --porcelain`, `git diff --stat`, serta pesan manual dari flag `-m`.

### 2. Kompresi Ekstraktif & Manajemen Anggaran Token
- Output log panjang dipotong (*truncate*) pada batas karakter per giliran agar noise terminal tidak menyita ruang konteks.
- Estimasi token dihitung secara deterministik (`Math.ceil(text.length / 4)`). Jika melebihi `tokenBudget` di `config.json`, giliran terlama dipangkas terlebih dahulu sambil mempertahankan bagian **Fokus Saat Ini** dan **Jejak Perubahan Git**.
- Rotasi snapshot: Hanya menyimpan `maxSnapshots` file terbaru di `.xmem/local/snapshots/` dan menghapus yang paling lama secara otomatis.

### 3. Progressive Loading pada `xmem load`
Untuk mencegah pembengkakan konteks pada repositori dengan banyak fitur:
1. Membaca *YAML frontmatter* seluruh file di `.xmem/features/*.md` dan menyusun **indeks 1 baris** (`- [status] feature: summary`).
2. Memuat isi tubuh (*body*) lengkap **hanya** untuk fitur yang cocok dengan branch Git aktif saat ini dan fitur yang diminta eksplisit lewat `--include <slug>`.
3. Menyertakan isi penuh `.xmem/local/active-context.md`.
4. Menyalin hasil prompt ke clipboard sistem (`clip` di Windows, `pbcopy` di macOS, `xclip`/`xsel`/`wl-copy` di Linux) dengan *graceful fallback* ke pesan petunjuk manual jika utilitas clipboard tidak tersedia.

### 4. Penyaringan Rahasia (*Secret Redactor*)
Sebelum penulisan file ke disk, fungsi `redactSecrets()` menyensor pola berikut menjadi `[REDACTED:<TYPE>]`:
- Blok kunci privat (`-----BEGIN ... PRIVATE KEY-----`)
- API Key (`sk-...`, `sk-proj-...`, `sk-ant-...`, `AIza...`)
- Token GitHub (`ghp_...`, `gho_...`, `github_pat_...`)
- Token JWT (`eyJ...`) & header otorisasi (`Bearer ...`)
- Variabel sensitif (`SECRET=...`, `TOKEN=...`, `PASSWORD=...`, `API_KEY=...`)