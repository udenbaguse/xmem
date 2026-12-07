# AGENT.md — Panduan Implementasi `xmem` untuk AI Coding Agent

Dokumen ini adalah instruksi kerja bagi AI coding agent untuk membangun proyek **`xmem`** dari awal hingga lolos pengujian otomatis sesuai spesifikasi di `PRD.md` dan `DESIGN.md`.

> **Catatan:** Setelah `xmem` selesai dibangun, salin atau sinkronkan aturan penting repositori ini ke `AGENTS.md` agar kompatibel dengan seluruh AI agent (termasuk Codex CLI dan Antigravity).

---

## 1. Peran & Konteks Proyek
Kamu bertugas mengimplementasikan **`xmem`**, sebuah CLI tool lintas agent (*local-first*, tanpa server) dalam **TypeScript ESM** untuk Node.js versi 20 ke atas. Referensi spesifikasi lengkap tersedia di `PRD.md` dan `DESIGN.md`.

---

## 2. Aturan Teknis Wajib (Guardrails)
1. **Zero Runtime Dependencies:**
   - `package.json` **tidak boleh** memiliki bagian `dependencies` (atau harus kosong `{}`).
   - Gunakan modul bawaan Node.js (`node:fs/promises`, `node:path`, `node:os`, `node:util`, `node:child_process`, `node:test`, `node:assert/strict`).
   - `devDependencies` hanya boleh berisi `typescript` dan `@types/node`.
2. **TypeScript ESM Ketat:**
   - Gunakan `"type": "module"` di `package.json` serta `"module": "NodeNext"` dan `"moduleResolution": "NodeNext"` di `tsconfig.json`.
   - Semua *relative import* di dalam `src/` dan `tests/` **wajib** menggunakan ekstensi `.js` (contoh: `import { runSave } from "./commands/save.js";`).
   - Aktifkan `"strict": true` dan pastikan kompilasi `npm run build` bebas error tanpa `any` implisit.
3. **Kompatibilitas Lintas OS (Windows, macOS, Linux):**
   - Selalu normalisasi *line ending* `\r\n` menjadi `\n` saat mem-parsing Markdown/YAML frontmatter.
   - Gunakan `path.join` / `path.resolve` untuk seluruh operasi path file.
   - Saat menjalankan perintah eksternal (`codex` atau utilitas clipboard), tangani perbedaan platform (`process.platform === "win32"`, `"darwin"`, `"linux"`) dengan *fallback* aman tanpa crash jika binary eksternal tidak terpasang.
4. **Keamanan Data:**
   - Wajib memanggil `redactSecrets()` pada seluruh konten sebelum menulis ke `.xmem/local/` maupun `.xmem/features/`.
   - Jangan pernah memodifikasi atau menghapus `.xmem/features/` saat `xmem clear` dijalankan.

---

## 3. Rencana Eksekusi Bertahap (Step-by-Step Milestones)

Kerjakan proyek secara berurutan sesuai tahapan berikut:

### Tahap 1: Inisialisasi Struktur Proyek & Kontrak Tipe
- [ ] Buat `package.json` dengan `"bin": { "xmem": "./dist/cli.js" }` dan scripts:
  - `"build": "tsc"`
  - `"test": "npm run build && node --test dist/tests/*.test.js"`
- [ ] Buat `tsconfig.json` (`target: "ES2022"`, `module: "NodeNext"`, `outDir: "dist"`, `strict: true`).
- [ ] Implementasikan `src/types.ts` sesuai kontrak di `DESIGN.md`.

### Tahap 2: Implementasi Core Modules (`src/core/`)
- [ ] `src/core/paths.ts`: Resolver path `.xmem/`, `slugifyFeature()`, dan `estimateTokens()`.
- [ ] `src/core/config.ts`: Baca/tulis `.xmem/config.json` dengan nilai default aman.
- [ ] `src/core/frontmatter.ts`: Parser & serializer YAML frontmatter yang mendukung scalar string dan array list (`- item`).
- [ ] `src/core/redactor.ts`: Implementasi regex sensor rahasia beserta penghitung `redactedCount`.
- [ ] `src/core/git.ts`: Ekstraktor `branch`, `head`, `dirtyFiles`, dan `diffStat` (aman jika dijalankan di direktori non-Git).
- [ ] `src/core/clipboard.ts`: Helper salin teks ke clipboard lintas OS dengan *graceful fallback*.
- [ ] `src/core/agents-md.ts`: Manajemen blok `<!-- xmem:start --> ... <!-- xmem:end -->` di `AGENTS.md` secara idempotent.

### Tahap 3: Implementasi Agent Adapters (`src/adapters/`)
- [ ] `src/adapters/antigravity.ts`: Implementasi ekstraksi sesi/artifak lokal (mendukung env `XMEM_ANTIGRAVITY_DIR`) dan injeksi handoff (`AGENTS.md` + clipboard + `--stdout`).
- [ ] `src/adapters/codex.ts`: Implementasi ekstraksi file `.jsonl` sesi lokal (mendukung env `XMEM_CODEX_DIR`) dan injeksi handoff (`AGENTS.md` + clipboard + `--stdout` + `--run` spawn CLI).
- [ ] `src/adapters/index.ts`: Registry `getAdapter(name)` dengan pesan error yang jelas jika nama agent tidak didukung.

### Tahap 4: Implementasi Commands & CLI Entry Point (`src/commands/` & `src/cli.ts`)
- [ ] `src/commands/init.ts`: Membuat folder `.xmem/`, `config.json`, memperbarui `.gitignore` (menambahkan `.xmem/local/`), dan memperbarui `AGENTS.md`.
- [ ] `src/commands/save.ts`: Menjalankan ekstraksi 3 lapis, redaksi secret, rotasi snapshot, penulisan `active-context.md` + `state.json`, dan penulisan opsional `.xmem/features/<slug>.md`.
- [ ] `src/commands/load.ts`: Menjalankan *progressive loading* (indeks semua fitur + fitur aktif/included + `active-context.md`) dan memanggil `adapter.inject()`.
- [ ] `src/commands/status.ts`: Menampilkan status sesi lokal, anggaran token, deteksi *Git drift*, dan daftar fitur tim.
- [ ] `src/commands/export.ts`: Mengekspor seluruh memori terkurasi ke satu file Markdown cadangan.
- [ ] `src/commands/clear.ts`: Menghapus state lokal aktif dengan aman (mendukung `--all` untuk ikut menghapus `snapshots/`).
- [ ] `src/cli.ts`: Tambahkan shebang `#!/usr/bin/env node` di baris pertama, parsing argumen menggunakan `node:util` `parseArgs`, dan tampilkan bantuan `--help` yang ringkas.

### Tahap 5: Pengujian Otomatis & Verifikasi Akhir
- [ ] Buat unit test di `tests/frontmatter.test.ts` dan `tests/redactor.test.ts`.
- [ ] Buat integration test di `tests/workflow.test.ts` menggunakan direktori temporer (`fs.mkdtemp`) yang menguji skenario penuh:
  1. `init` pada proyek Git temporer.
  2. `save -a antigravity` dengan simulasi log sesi berisi API key (pastikan key tersensor).
  3. `status` mendeteksi sesi terakhir dan *Git drift* saat file baru diubah.
  4. `load -a codex --stdout` memuat konteks dari Antigravity tanpa kehilangan data.
  5. `save -a codex --feature` membuat `.xmem/features/<slug>.md` yang siap di-commit tim.
  6. `export` menghasilkan file cadangan dan `clear` mereset state lokal tanpa menghapus `.xmem/features/`.

---

## 4. Definition of Done (Kriteria Selesai)
Tugas dinyatakan selesai hanya jika seluruh syarat berikut terpenuhi:
1. `npm run build` berjalan sukses dengan exit code `0`.
2. `npm test` menjalankan seluruh unit & integration test dengan hasil 100% lulus.
3. `node ./dist/cli.js --help` menampilkan dokumentasi seluruh perintah (`init`, `save`, `load`, `status`, `export`, `clear`).
4. Tidak ada *runtime dependency* eksternal di `package.json`.