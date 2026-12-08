# Changelog

Seluruh perubahan penting pada proyek **`xmem`** dicatat di berkas ini.
Format mengacu pada prinsip [Keep a Changelog](https://keepachangelog.com/id-ID/1.0.0/) dan [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-07

### Ditambahkan
- **Inisialisasi proyek TypeScript ESM (*Zero Runtime Dependencies*):**
  - Konfigurasi `package.json` untuk paket npm `@udenbaguse/xmem` (`"type": "module"`, `"bin": { "xmem": "./dist/cli.js" }`, `"publishConfig": { "access": "public" }`) tanpa dependensi runtime eksternal, serta `tsconfig.json` dan `tsconfig.test.json` (`NodeNext`, `strict: true`).
  - Kontrak tipe data lengkap di `src/types.ts` dan aturan repositori di `AGENTS.md`.
- **Modul Inti (`src/core/`):**
  - `paths.ts`: Resolver direktori `.xmem/`, `slugifyFeature()`, estimator token deterministik (`Math.ceil(text.length / 4)`), normalisasi *line ending* (`\r\n` → `\n`), dan utilitas path lintas OS.
  - `config.ts`: Pembaca dan penulis `.xmem/config.json` beserta pembaca `state.json` dengan nilai default yang aman.
  - `frontmatter.ts`: Parser & serializer YAML frontmatter yang mendukung skalar string, array list (`- item`), serta pembaca koleksi `.xmem/features/*.md`.
  - `redactor.ts`: Penyaring rahasia berbasis regex (`redactSecrets`) untuk private key block, API key (`sk-...`, `sk-proj-...`, `sk-ant-...`, `AIza...`), token GitHub (`ghp_...`, `gho_...`, `github_pat_...`), JWT (`eyJ...`), header `Bearer`, dan variabel kredensial env/JSON.
  - `git.ts`: Ekstraktor status Git (`branch`, `head`, `dirtyFiles`, `diffStat`) menggunakan `git status --porcelain -uall -- .` dengan fallback aman untuk direktori non-Git dan repo tanpa commit awal.
  - `clipboard.ts`: Utilitas salin clipboard lintas OS (`clip` di Windows, `pbcopy` di macOS, `wl-copy`/`xclip`/`xsel` di Linux) dengan *graceful fallback*.
  - `agents-md.ts`: Manajemen idempoten blok `<!-- xmem:start --> ... <!-- xmem:end -->` di `AGENTS.md`.
- **Adapter Agent (`src/adapters/`):**
  - `antigravity.ts`: Ekstraksi log sesi (`transcript.jsonl`) dan artifak `.md` lokal (mendukung `XMEM_ANTIGRAVITY_DIR`) serta injeksi handoff ke `AGENTS.md`, clipboard, atau `--stdout`.
  - `codex.ts`: Pemindai file sesi `.jsonl` Codex berdasarkan kecocokan `cwd` (mendukung `XMEM_CODEX_DIR`, hingga 10 giliran terakhir) serta injeksi `--stdout`, clipboard, dan `--run` dengan fallback aman jika biner `codex` tidak tersedia.
  - `index.ts`: Registry `getAdapter()` dan daftar agent yang didukung (`antigravity`, `codex`).
- **Perintah CLI (`src/commands/` & `src/cli.ts`):**
  - `init`: Menyiapkan `.xmem/`, memperbarui `.gitignore`, dan menuliskan blok instruksi ke `AGENTS.md`.
  - `save`: Ekstraksi 3 lapis (adapter sesi → konteks lokal → fallback Git/manual `-m`), sensor secret, kompresi ekstraktif sesuai `tokenBudget`, rotasi `snapshots/`, dan penulisan opsional `.xmem/features/<slug>.md` via `--feature` / `-f` / `--save-feature`.
  - `load`: *Progressive loading* (indeks 1 baris seluruh fitur + muat penuh fitur aktif/`--include` + `active-context.md`) dan penyaluran prompt ke agent target.
  - `status`: Laporan branch/HEAD, agent terakhir, penggunaan token, deteksi *Git drift*, dan daftar fitur tim.
  - `export`: Ekspor portabel `config.json`, `active-context.md`, `features/`, dan `decisions/` ke satu file Markdown yang tersensor.
  - `clear`: Pembersihan aman state lokal aktif (`--all` untuk ikut menghapus `snapshots/`) tanpa menyentuh `.xmem/features/`.
  - `cli.ts`: Entry point CLI berbasis `node:util` `parseArgs` lengkap dengan `--help`, `--version`, dan `--cwd`.
- **Dokumentasi, Lisensi & Pengujian Otomatis (`tests/`):**
  - Unit test untuk parser/serializer frontmatter (`tests/frontmatter.test.ts`) dan penyaring rahasia (`tests/redactor.test.ts`).
  - Integration test end-to-end (`tests/workflow.test.ts`) untuk alur `init` → `save` → `status` (*Git drift*) → `load` → `save --feature` → `export` → `clear`, pemangkasan `tokenBudget`, rotasi snapshot, serta fallback non-Git.
  - Dokumentasi proyek berbahasa Indonesia di `README.md`, `CHANGELOG.md`, `contributor.md`, lisensi `LICENSE` (MIT), serta metadata repositori lengkap (`repository`, `homepage`, `bugs`) di `package.json` yang tertaut ke `https://github.com/udenbaguse/xmem`.

[0.1.0]: https://github.com/udenbaguse/xmem/releases/tag/v0.1.0
