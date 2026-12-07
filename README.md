# `xmem` — Memori Lintas AI Coding Agent (*Local-First*)

`xmem` adalah alat baris perintah (CLI) berbasis Node.js & TypeScript ESM yang berjalan 100% lokal tanpa server (*daemon*) dan tanpa *runtime dependency* eksternal untuk menyimpan, meringkas, dan memindahkan konteks pengerjaan proyek antar AI coding agent (**Antigravity** ↔ **Codex**).

---

## Mengapa `xmem`?

1. **Handoff mulus saat terkena *rate limit*:** Simpan progres sesi dan kondisi Git dari satu agent (misalnya Antigravity), lalu muat kembali ke agent lain (misalnya Codex) tanpa kehilangan konteks.
2. **Mengurangi *context rot*:** Kompresi ekstraktif deterministik menjaga ukuran konteks tetap sesuai `tokenBudget` sambil mempertahankan **Fokus Saat Ini** dan **Jejak Perubahan Git**.
3. **Aman untuk kolaborasi Git:** Memisahkan memori sesi lokal sementara (`.xmem/local/` yang masuk `.gitignore`) dari memori fitur tim (`.xmem/features/` dan `.xmem/decisions/` yang aman di-*commit*).
4. **Penyaringan rahasia otomatis:** Seluruh konten yang ditulis ke `.xmem/` dan hasil ekspor melewati `redactSecrets()` untuk menyensor API key, token GitHub, JWT, header `Bearer`, private key, dan kredensial env.

---

## Prasyarat

- **Node.js `>= 20.0.0`**
- **Git** (opsional; `xmem` tetap berjalan aman di direktori non-Git dengan fallback `no-git`)

---

## Instalasi & Build Lokal

```bash
npm install
npm run build
```

Untuk memeriksa bantuan CLI langsung dari hasil build:

```bash
node ./dist/cli.js --help
```

Atau jalankan melalui `npx` / tautan lokal (`npm link`):

```bash
npm link
xmem --help
```

---

## Alur Kerja Cepat (*Quick Start*)

### 1. Inisialisasi di proyek target

```bash
xmem init
```

Perintah ini membuat struktur:
- `.xmem/config.json`
- `.xmem/features/`
- `.xmem/decisions/`
- `.xmem/local/snapshots/`
- Menambahkan `.xmem/local/` ke `.gitignore` (jika belum ada)
- Menyisipkan/memperbarui blok idempoten `<!-- xmem:start --> ... <!-- xmem:end -->` di `AGENTS.md`

### 2. Simpan konteks sesi (`save`)

```bash
# Ekstrak sesi Antigravity + status Git + catatan fokus manual
xmem save -a antigravity -m "Lanjutkan verifikasi HMAC SHA-256"

# Simpan konteks sesi Codex sekaligus dokumentasi fitur tim (.xmem/features/<slug>.md)
xmem save -a codex --feature
# atau dengan nama fitur eksplisit:
xmem save -a codex -f payment-webhook -m "Selesaikan validasi signature"
```

### 3. Cek status memori & *Git drift* (`status`)

```bash
xmem status
```

Menampilkan branch aktif, `HEAD` commit, waktu & agent penyimpanan terakhir, estimasi token vs `tokenBudget`, status *Git drift* (file berubah/bertambah sejak `save` terakhir), serta daftar fitur di `.xmem/features/`.

### 4. Muat konteks ke agent berikutnya (`load`)

```bash
# Salin handoff prompt ke clipboard sistem secara default
xmem load -a codex

# Cetak langsung ke terminal (stdout)
xmem load -a codex --stdout

# Sertakan isi penuh fitur tambahan tertentu (dapat diulang)
xmem load -a antigravity -i feat-auth -i feat-payment-webhook --stdout

# Jalankan Codex CLI langsung (fallback aman ke clipboard/pointer jika biner codex tidak ditemukan)
xmem load -a codex --run
```

`load` menerapkan *progressive loading*: seluruh `.xmem/features/*.md` diringkas sebagai indeks 1 baris, sementara isi penuh hanya dimuat untuk fitur yang cocok dengan branch aktif, `linkedFeature`, atau opsi `--include`.

### 5. Ekspor cadangan & bersihkan sesi lokal (`export` & `clear`)

```bash
# Gabungkan config, active-context, features, dan decisions ke satu file Markdown
xmem export
xmem export --out backup-xmem.md

# Hapus active-context.md dan state.json (snapshots & .xmem/features/ tetap aman)
xmem clear

# Hapus juga arsip di .xmem/local/snapshots/ (.xmem/features/ tetap dipertahankan)
xmem clear --all --force
```

---

## Referensi Perintah & Opsi CLI

| Perintah | Opsi Utama | Deskripsi |
|---|---|---|
| `init` | — | Membuat direktori `.xmem/`, `.gitignore`, dan blok pointer `AGENTS.md` |
| `save` | `-a, --agent <antigravity\|codex>`, `-m, --message <teks>`, `-f, --feature [nama]`, `--save-feature` | Mengekstrak sesi agent & Git, menyensor secret, memutar snapshot, dan menyimpan `.xmem/local/` |
| `load` | `-a, --agent <antigravity\|codex>`, `-i, --include <slug>`, `--stdout`, `--run` | Merakit *handoff prompt* bertingkat, memperbarui `AGENTS.md`, dan mengirim ke agent target |
| `status` | — | Menampilkan kondisi sesi, penggunaan token, *Git drift*, dan indeks fitur |
| `export` | `-o, --out <filepath>` | Mengekspor seluruh memori terkurasi ke satu berkas Markdown portabel |
| `clear` | `--all`, `-f, --force` | Membersihkan state sesi lokal secara aman tanpa menghapus `.xmem/features/` |

**Opsi Global:**
- `--cwd <dir>`: Menentukan direktori proyek target (default: direktori aktif saat ini)
- `-h, --help`: Menampilkan ringkasan bantuan CLI
- `-v, --version`: Menampilkan versi CLI (`0.1.0`)

---

## Konfigurasi (`.xmem/config.json`)

```json
{
  "schemaVersion": 1,
  "tokenBudget": 1800,
  "maxSnapshots": 10,
  "redactSecrets": true,
  "defaultAgent": "codex"
}
```

- `tokenBudget`: Batas estimasi token (`Math.ceil(text.length / 4)`) untuk `.xmem/local/active-context.md`.
- `maxSnapshots`: Jumlah maksimum arsip JSON yang disimpan di `.xmem/local/snapshots/`.
- `redactSecrets`: Mengaktifkan penyaringan kredensial sebelum penulisan file ke disk.
- `defaultAgent`: Agent bawaan jika `-a / --agent` tidak diberikan (`"antigravity"` atau `"codex"`).

### Variabel Lingkungan (*Environment Variables*)

- `XMEM_ANTIGRAVITY_DIR`: Menimpa lokasi direktori sesi Antigravity (default: `~/.gemini/antigravity/brain`).
- `XMEM_CODEX_DIR`: Menimpa lokasi direktori sesi Codex `.jsonl` (default: `~/.codex/sessions`).
- `XMEM_DISABLE_CLIPBOARD=1`: Menonaktifkan penyalinan clipboard sistem dan langsung memakai fallback pointer file.

---

## Struktur Proyek & Arsitektur

```text
xmem/
├── package.json              # Zero runtime dependencies, TypeScript ESM
├── tsconfig.json             # Kompilasi src/ -> dist/
├── tsconfig.test.json        # Kompilasi unit & integration tests
├── AGENTS.md                 # Aturan repositori untuk AI coding agent
├── src/
│   ├── cli.ts                # Entry point CLI & parser argumen (node:util parseArgs)
│   ├── types.ts              # Kontrak interface & tipe data
│   ├── core/                 # paths, config, frontmatter, redactor, git, clipboard, agents-md
│   ├── adapters/             # Adapter Antigravity, Codex, dan registry
│   └── commands/             # Implementasi init, save, load, status, export, clear
└── tests/                    # Unit & integration tests menggunakan node:test
```

---

## Pengembangan & Pengujian

```bash
# Kompilasi TypeScript
npm run build

# Jalankan seluruh unit & integration test (node --test)
npm test
```
