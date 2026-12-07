# Product Requirements Document (PRD): `xmem`

## 1. Ringkasan Produk
`xmem` adalah alat baris perintah (CLI) berbasis Node.js/TypeScript yang berjalan lokal tanpa server latar belakang (*daemon*) untuk menyimpan, meringkas, dan memindahkan konteks memori pengerjaan proyek antar berbagai AI coding agent (fokus MVP: **Antigravity** dan **Codex**).

### Latar Belakang Masalah
1. **Terputusnya konteks saat terkena *rate limit*:** Ketika satu AI agent mencapai batas penggunaan di tengah pengerjaan tugas, pengembang beralih ke model/agent lain yang tidak memiliki riwayat sesi sebelumnya.
2. **Degradasi konteks (*context rot*) dan halusinasi:** Percakapan panjang yang mendekati batas *context window* menurunkan akurasi penalaran model karena menumpuknya log lama yang tidak relevan.
3. **Kolaborasi tim pada repositori Git:** Pengembang yang mengerjakan fitur berbeda pada branch paralel membutuhkan konteks fitur rekan satu tim tanpa memicu *Git merge conflict* atau membocorkan kredensial sensitif.

### Tujuan MVP (v0.1.0)
- Menyediakan alur *handoff* konteks lintas agent (`Antigravity` ↔ `Codex`) dalam satu perintah terminal via `npx xmem`.
- Memisahkan memori sesi lokal sementara (`.xmem/local/`) dari memori fitur tim yang aman di-commit ke Git (`.xmem/features/`).
- Berjalan 100% *local-first* tanpa server eksternal dan tanpa *runtime dependency* pihak ketiga.

---

## 2. Target Pengguna & Skenario Utama

### Persona Pengguna
- **Solo Developer / Indie Builder:** Sering berpindah antar AI agent saat terkena limit kuota harian/jam dan butuh melanjutkan pekerjaan persis dari titik terakhir.
- **Software Engineering Team (Git Workflow):** Tim yang mengerjakan fitur paralel (Fitur A, B, C) dan membutuhkan dokumentasi konteks hidup (*living context*) per fitur di dalam repositori.

### User Stories & Acceptance Criteria

| ID | User Story | Acceptance Criteria |
|---|---|---|
| **US-01** | Sebagai developer, saya ingin menginisialisasi `xmem` di proyek saya dengan satu perintah. | `npx xmem init` membuat struktur `.xmem/`, menambahkan `.xmem/local/` ke `.gitignore`, dan menyisipkan blok instruksi ke `AGENTS.md`. |
| **US-02** | Sebagai developer yang terkena limit di Antigravity, saya ingin menyimpan progres terakhir dan memuatnya ke Codex. | `npx xmem save -a antigravity` mengekstrak sesi & status Git ke `.xmem/local/active-context.md`; `npx xmem load -a codex` menyusun *handoff prompt* dan menyalinnya ke clipboard (atau langsung menjalankan `codex` dengan `--run`). |
| **US-03** | Sebagai developer, saya ingin mengecek kondisi memori dan perubahan kode yang belum tersimpan. | `npx xmem status` menampilkan agent terakhir, estimasi ukuran token, peringatan *Git drift*, dan daftar fitur tim. |
| **US-04** | Sebagai anggota tim di branch fitur, saya ingin menyimpan ringkasan fitur ke Git tanpa konflik dengan branch rekan lain. | `npx xmem save -a codex --feature` menulis file terpisah `.xmem/features/<feature-slug>.md` dengan metadata YAML frontmatter standar. |
| **US-05** | Sebagai developer baru yang melakukan *clone* repo, saya ingin agent saya memahami fitur yang sudah dibangun tim sebelumnya. | `npx xmem load -a antigravity` otomatis menyertakan indeks 1 baris seluruh `.xmem/features/*.md` dan memuat penuh fitur aktif/terpilih (`--include`). |
| **US-06** | Sebagai developer, saya ingin mencadangkan atau mereset memori lokal saat memulai tugas baru. | `npx xmem export` menghasilkan bundel cadangan Markdown; `npx xmem clear` menghapus state lokal dengan aman tanpa menghapus memori fitur tim (kecuali diminta eksplisit). |

---

## 3. Spesifikasi Fungsional CLI

### Daftar Perintah MVP
1. **`npx xmem init`**
   - Membuat `.xmem/config.json`, `.xmem/local/snapshots/`, `.xmem/features/`, dan `.xmem/decisions/`.
   - Menambahkan baris `.xmem/local/` ke `.gitignore` (jika belum ada).
   - Menambahkan atau memperbarui blok marker `<!-- xmem:start --> ... <!-- xmem:end -->` di `AGENTS.md`.
2. **`npx xmem save --agent <antigravity|codex> [options]`**
   - Shorthand: `-a <agent>`, `-m <message>`, `-f <feature-name>`, `--save-feature`.
   - Mengambil konteks melalui adapter agent, menggabungkan status Git, menyaring rahasia (*secret redaction*), dan menyimpan `.xmem/local/active-context.md`, `state.json`, serta arsip `snapshots/`.
   - Jika `--save-feature` atau `-f` digunakan, menulis/memperbarui `.xmem/features/<slug>.md`.
3. **`npx xmem load --agent <antigravity|codex> [options]`**
   - Shorthand: `-a <agent>`, `-i <feature-slug>` (dapat diulang), `--run`, `--stdout`.
   - Merakit konteks bertingkat (*progressive loading*), memperbarui pointer `AGENTS.md`, menyalin *handoff prompt* ke clipboard sistem secara default, mencetak ke terminal jika `--stdout`, atau menjalankan CLI agent jika `--run`.
4. **`npx xmem status`**
   - Menampilkan branch Git aktif, `HEAD` commit, waktu & agent penyimpanan terakhir, estimasi token vs batas anggaran, status *Git drift* (file berubah sejak `save` terakhir), serta daftar fitur di `.xmem/features/`.
5. **`npx xmem export [--out <filepath>]`**
   - Menggabungkan `config.json`, `decisions/`, `features/`, dan `local/active-context.md` menjadi satu file Markdown portabel (default: `xmem-export-<timestamp>.md`).
6. **`npx xmem clear [--all] [--force]`**
   - Secara default membersihkan `.xmem/local/active-context.md` dan `state.json` (arsip `snapshots/` tetap disimpan atau dipindah kecuali `--all` diberikan).
   - Flag `--all` ikut membersihkan `snapshots/`. Tidak menghapus `.xmem/features/` demi keamanan data tim.

---

## 4. Persyaratan Non-Fungsional & Batasan

- **Runtime & Zero-Dependency:** Target Node.js versi 20 ke atas menggunakan TypeScript ESM (`NodeNext`). Dilarang menambahkan *runtime dependency* eksternal di `package.json` agar instalasi via `npx` instan.
- **Keamanan & Privasi:** Semua teks yang ditulis ke `.xmem/local/` maupun `.xmem/features/` wajib melewati *secret redactor* untuk menyensor pola API key, token GitHub/Bearer, JWT, dan private key.
- **Kompatibilitas Lintas OS:** Wajib berjalan konsisten di Windows (PowerShell, CMD, Git Bash), macOS, dan Linux (normalisasi `\r\n`, path separator, dan clipboard).
- **Performa:** Eksekusi `save`, `load`, dan `status` selesai dalam waktu kurang dari 300 ms pada proyek repositori menengah.

### Out of Scope (Bukan Bagian MVP v0.1.0)
- Sinkronisasi cloud / server API terpusat.
- Pencarian vektor / embedding model.
- Pemanggilan LLM berbayar otomatis saat `save` (kompresi MVP menggunakan metode ekstraktif deterministik).
- Adapter agent selain `antigravity` dan `codex` (arsitektur disiapkan untuk penambahan di v0.2+).