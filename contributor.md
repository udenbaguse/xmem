# Panduan Kontributor (`xmem`)

Terima kasih sudah tertarik berkontribusi pada **`xmem`**! Dokumen ini menjelaskan alur lengkap berkontribusi mulai dari **fork**, **clone**, pengembangan, pengujian, hingga membuat **Pull Request (PR)**.

---

## Prasyarat

- **Node.js `>= 20.0.0`**
- **Git**
- Akun **GitHub**

Sebelum menulis kode, luangkan waktu untuk membaca spesifikasi dan aturan repositori di:
- [PRD.md](PRD.md) — Kebutuhan produk & cakupan fitur
- [DESIGN.md](DESIGN.md) — Arsitektur & skema data
- [AGENT.md](AGENT.md) & [AGENTS.md](AGENTS.md) — Guardrail teknis wajib

---

## Alur Kontribusi Langkah demi Langkah

### 1. Fork Repositori
1. Buka repositori utama di GitHub: `https://github.com/udenbaguse/xmem`
2. Klik tombol **Fork** di pojok kanan atas untuk membuat salinan repositori ke akun GitHub kamu (`https://github.com/<username-github>/xmem`).

### 2. Clone Fork ke Lokal & Atur Remote `upstream`
Ganti `<username-github>` dengan username GitHub kamu:

```bash
git clone https://github.com/<username-github>/xmem.git
cd xmem
git remote add upstream https://github.com/udenbaguse/xmem.git
git remote -v
```

Pastikan kamu melihat dua remote:
- `origin` → fork milik kamu
- `upstream` → `https://github.com/udenbaguse/xmem.git`

### 3. Pasang Dependensi & Cek Kondisi Awal

```bash
npm install
npm run build
npm test
```

Pastikan seluruh test awal lulus sebelum mulai mengubah kode.

### 4. Sinkronkan `main` & Buat Branch Kerja Baru
Selalu buat branch baru dari `main` terbaru (hindari mengedit langsung di branch `main`):

```bash
git checkout main
git pull upstream main
git checkout -b feat/nama-fitur-singkat
```

Konvensi penamaan branch yang disarankan:
- `feat/<topik>` untuk fitur baru (contoh: `feat/gemini-cli-adapter`)
- `fix/<topik>` untuk perbaikan bug (contoh: `fix/git-drift-crlf`)
- `docs/<topik>` untuk dokumentasi (contoh: `docs/update-readme`)
- `test/<topik>` untuk penambahan/perbaikan pengujian

### 5. Kembangkan Perubahan dengan Mematuhi Guardrail Teknis
Setiap kontribusi kode **wajib** mematuhi seluruh aturan berikut:

1. **Zero Runtime Dependencies:**
   - Jangan menambahkan bagian `dependencies` di `package.json`.
   - Gunakan modul bawaan Node.js (`node:fs/promises`, `node:path`, `node:os`, `node:util`, `node:child_process`, `node:test`, `node:assert/strict`).
   - `devDependencies` hanya boleh berisi `typescript` dan `@types/node`.
2. **TypeScript ESM Ketat (`NodeNext`):**
   - Semua *relative import* di dalam `src/` dan `tests/` **wajib** memakai ekstensi `.js` (contoh: `import { runSave } from "./commands/save.js";`).
   - Kompilasi `tsc` dengan `"strict": true` harus bersih tanpa `any` implisit.
3. **Kompatibilitas Lintas OS (Windows, macOS, Linux):**
   - Selalu normalisasi `\r\n` → `\n` saat mem-parsing Markdown dan YAML frontmatter.
   - Gunakan `path.join` / `path.resolve` untuk seluruh operasi path.
   - Pastikan pemanggilan biner eksternal (`git`, `codex`, utilitas clipboard) memiliki *graceful fallback* jika tidak terpasang.
4. **Keamanan Data:**
   - Lewatkan seluruh teks yang ditulis ke `.xmem/local/`, `.xmem/features/`, atau bundel ekspor melalui `redactSecrets()`.
   - Jangan pernah memodifikasi atau menghapus `.xmem/features/` saat `clear` dijalankan.
5. **Pengujian Otomatis:**
   - Tambahkan atau perbarui unit/integration test di folder `tests/` menggunakan `node:test` dan `node:assert/strict`.

### 6. Verifikasi Sebelum Commit
Jalankan seluruh pemeriksaan lokal sebelum melakukan commit:

```bash
npm run build
npm test
node ./dist/cli.js --help
```

Jika kamu mengubah `package.json`, periksa juga isi paket yang akan ter-publish dengan:

```bash
npm publish --dry-run
```

Lalu cek file yang berubah agar tidak ada file sementara (seperti `.xmem/local/` atau `xmem-export-*.md`) yang ikut terbawa:

```bash
git status
git diff
```

### 7. Commit & Push ke Fork Kamu

```bash
git add <file-yang-relevan>
git commit -m "feat: jelaskan perubahan secara ringkas"
git push -u origin feat/nama-fitur-singkat
```

Jika selama pengerjaan ada commit baru di repositori utama, lakukan rebase agar riwayat tetap bersih:

```bash
git fetch upstream
git rebase upstream/main
git push --force-with-lease
```

### 8. Buat Pull Request (PR)
1. Buka halaman fork kamu di GitHub (`https://github.com/<username-github>/xmem`).
2. Klik **Compare & pull request** (atau buka tab **Pull requests → New pull request**).
3. Pastikan arah PR sudah benar:
   - **base repository:** `udenbaguse/xmem` · **base:** `main`
   - **head repository:** `<username-github>/xmem` · **compare:** `feat/nama-fitur-singkat`
4. Isi deskripsi PR dengan jelas (masalah yang diselesaikan, ringkasan perubahan, dan bukti hasil `npm test`), lalu klik **Create pull request**.

---

## Checklist Pull Request

Sebelum menekan tombol **Create pull request**, pastikan seluruh poin berikut terpenuhi:

- [ ] Perubahan dibuat di branch khusus (bukan langsung di `main`).
- [ ] Tidak ada *runtime dependency* baru di `package.json`.
- [ ] Semua *relative import* di `src/` dan `tests/` memakai ekstensi `.js`.
- [ ] `npm run build` selesai dengan exit code `0`.
- [ ] `npm test` seluruh unit & integration test lulus 100%.
- [ ] `node ./dist/cli.js --help` berjalan normal.
- [ ] Tidak ada rahasia, API key, atau isi `.xmem/local/` yang ikut ter-commit.
