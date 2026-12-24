# Aplikasi Pembayaran Bulanan Sewa Kamar Kos (Google Apps Script + Google Sheets)

Aplikasi web berbasis Google Apps Script dengan database Google Sheets dan penyimpanan foto meteran listrik (KWH) di Google Drive.

## Fitur Utama

1. **Rincian Biaya Lengkap**:
   - Biaya sewa kamar
   - Biaya pemakaian air
   - Biaya iuran sampah
   - Biaya keamanan / banjar
   - Biaya listrik per KWH (otomatis menghitung `(KWH Akhir - KWH Awal) × Tarif per KWH`)
   - Total biaya sewa yang harus dibayar penyewa
2. **Alur Awal Periode (Owner)**:
   - Owner mengelola data kamar, penyewa, rincian biaya, dan **angka KWH meter awal** di Panel Owner (atau langsung di Google Sheet `Kamar`).
   - Owner melakukan **Generate Tagihan Bulanan** untuk semua kamar terisi atau membuat tagihan satuan dengan angka KWH awal periode.
3. **Alur Akhir Periode / Pembayaran (Penyewa)**:
   - Penyewa memilih kamar (dan memasukkan PIN kamar jika diaktifkan).
   - Penyewa melihat rincian tagihan, menginput **angka KWH meter akhir** saat tanggal pembayaran, dan **mengupload foto KWH meter** (otomatis dikompresi agar cepat diupload dan tersimpan di Google Drive).
   - Aplikasi otomatis menghitung pemakaian KWH, biaya listrik, dan total tagihan secara real-time maupun di server.
4. **Verifikasi & Estafet KWH Bulan Berikutnya**:
   - Owner dapat melihat langsung foto KWH meter yang diupload penyewa di Panel Owner.
   - Saat Owner menandai tagihan sebagai **Lunas**, angka `kwh_akhir` bulan tersebut otomatis disimpan ke `kwh_awal_terakhir` kamar untuk tagihan bulan berikutnya.

## Struktur File Project

- `Code.gs` — Backend Google Apps Script (mendukung mode Web App Apps Script sekaligus JSON API `doGet` & `doPost` untuk Cloudflare Pages).
- `index.html`, `styles.html`, `scripts.html` — Versi Web App bawaan Apps Script.
- `appsscript.json` — Konfigurasi manifest Apps Script (zona waktu `Asia/Makassar` / WITA).
- `cloudflare-pages/` — Versi frontend statis untuk **Cloudflare Pages** (bebas error multi-akun Google):
  - `cloudflare-pages/index.html`
  - `cloudflare-pages/styles.css`
  - `cloudflare-pages/app.js`
  - `cloudflare-pages/config.js`

## Cara Deploy ke Cloudflare Pages (Gratis & Kebal Multi-Akun Google)

Dengan menghosting tampilan di Cloudflare Pages (`*.pages.dev`) dan menjadikan Apps Script sebagai backend API (`credentials: 'omit'`), penyewa dan owner tetap bisa membuka aplikasi dengan lancar meskipun login banyak akun Google di browser.

### Langkah 1: Update & Deploy Ulang `Code.gs` di Apps Script
1. Salin ulang isi terbaru `Code.gs` ke editor Apps Script Google Sheet Anda, lalu **Save** (`Ctrl+S`).
2. Klik **Deploy** > **Manage deployments** > klik ikon **Edit (pensil)**.
3. Pada **Version**, pilih **New version** (wajib agar fungsi `doPost` aktif).
4. Pastikan **Execute as**: `Me` dan **Who has access**: `Anyone`, lalu klik **Deploy**.
5. Salin **Web app URL** yang berakhiran `/exec`.

### Langkah 2: Isi URL di `cloudflare-pages/config.js`
1. Buka `cloudflare-pages/config.js`.
2. Ganti nilai `APPS_SCRIPT_URL` dengan URL `/exec` Anda:
   ```js
   window.APP_CONFIG = {
     APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycb.../exec"
   };
   ```

### Langkah 3: Upload ke Cloudflare Pages (Gratis)
1. Login ke [Cloudflare Dashboard](https://dash.cloudflare.com/) (daftar gratis jika belum punya akun).
2. Di menu kiri, buka **Workers & Pages** > **Create** > pilih tab **Pages** > klik **Direct Upload** (*Upload assets*).
3. Beri nama project (misalnya `pembayaran-kos`, nanti URL-nya menjadi `https://pembayaran-kos.pages.dev`).
4. Drag & drop folder `cloudflare-pages` (berisi `index.html`, `styles.css`, `app.js`, `config.js`) ke area upload, lalu klik **Deploy site**.
5. Selesai! Bagikan URL `https://pembayaran-kos.pages.dev` ke penyewa.

*(Alternatif: jika memakai GitHub, hubungkan repo ke Cloudflare Pages dengan **Build command** kosong dan **Build output directory** diisi `cloudflare-pages`).*

## Cara Deploy ke Google Sheets & Apps Script

1. **Buat Google Sheet Baru**:
   - Buka [Google Sheets](https://sheets.google.com) dan buat spreadsheet baru, misalnya beri nama `Database Pembayaran Kos`.
2. **Buka Editor Apps Script**:
   - Di menu Google Sheet, klik **Ekstensi (Extensions)** > **Apps Script**.
3. **Salin File Project**:
   - Ganti isi `Code.gs` bawaan dengan isi file `Code.gs` dari folder ini.
   - Klik ikon **+** di sebelah *Files* > **HTML**, lalu buat 3 file HTML:
     - `index` (salin isi `index.html`)
     - `styles` (salin isi `styles.html`)
     - `scripts` (salin isi `scripts.html`)
   - *(Opsional)* Di **Setelan Proyek (Project Settings)**, centang *"Tampilkan file manifes 'appsscript.json' di editor"*, lalu salin isi `appsscript.json`. (Anda bisa menyesuaikan `timeZone`, misalnya `Asia/Jakarta` untuk WIB atau `Asia/Makassar` untuk WITA).
4. **Inisialisasi Database Sheet**:
   - Kembali ke `Code.gs`, pilih fungsi `setupDatabase` di toolbar atas lalu klik **Run (Jalankan)**.
   - Berikan izin akses (Google Sheets & Google Drive) saat diminta.
   - Setelah selesai, spreadsheet Anda otomatis memiliki 3 tab: `Pengaturan`, `Kamar`, dan `Tagihan`.
5. **Deploy sebagai Web App**:
   - Klik **Deploy** > **New deployment**.
   - Pilih tipe **Web app**.
   - **Execute as**: `Me` (akun pemilik kos).
   - **Who has access**: `Anyone` (agar penyewa bisa mengakses via link tanpa perlu login akun Google, namun tetap aman karena kamar bisa diberi PIN dan Panel Owner dilindungi PIN Owner).
   - Klik **Deploy** dan salin URL Web App untuk dibagikan ke penyewa.

## Tagihan Otomatis Tanggal 1 Setiap Bulan

Aplikasi ini mendukung pembuatan tagihan otomatis setiap tanggal 1 untuk seluruh kamar berstatus `Terisi`:

1. Pastikan file `appsscript.json` di editor Apps Script juga diperbarui (memiliki scope `https://www.googleapis.com/auth/script.scriptapp`) bersama `Code.gs`.
2. Di editor Apps Script, jalankan fungsi `enableAutoMonthlyTriggerMenu` (atau buka menu Google Sheet **Aplikasi Kos > Aktifkan Tagihan Otomatis (Tgl 1)**) **satu kali** untuk menyetujui izin pembuatan trigger terjadwal.
3. Deploy ulang Web App (**Manage deployments > Edit > New version > Deploy**), dan jika memakai Cloudflare Pages, upload ulang folder `cloudflare-pages` yang sudah diperbarui.
4. Selanjutnya Anda bisa mengaktifkan, menonaktifkan, atau mengubah jam eksekusi langsung dari **Panel Owner > Tagihan Bulanan** di aplikasi web.

## Akses Awal Default

- **PIN Owner default**: `1234` — segera ubah melalui tab **Panel Owner > Pengaturan Kos**.
- **Folder Foto Google Drive**: otomatis dibuat bernama `Foto KWH Meter Kos` saat pertama kali penyewa mengupload foto (atau lewat menu `Aplikasi Kos > Buat Folder Foto Drive` di Google Sheet).

## Troubleshooting Error "Maaf, saat ini tidak dapat membuka file"

Jika muncul pesan *"Maaf, saat ini tidak dapat membuka file. Periksa alamatnya, lalu coba lagi."* saat membuka link Web App, cek 4 hal berikut:

1. **Konflik Multi-Akun Google di Browser (Paling Sering)**:
   - Terjadi jika di browser Anda login lebih dari 1 akun Google sekaligus.
   - **Tes cepat**: buka link Web App di **Mode Incognito / Penyamaran**. Jika terbuka di Incognito, artinya link sudah benar dan masalahnya hanya bentrok sesi multi-akun Google di browser biasa (solusi: logout akun lain atau pakai profil Chrome terpisah).
2. **Pastikan Memakai Link `/exec` (Bukan `/dev`)**:
   - Link berakhiran `/dev` hanya bisa dibuka oleh akun pembuat script.
   - Buka editor Apps Script > **Deploy** > **Kelola deployment (Manage deployments)** > salin **Web app URL** yang berakhiran **`/exec`**.
3. **Pastikan Akses Deployment = `Anyone` (Siapa saja)**:
   - Di menu **Manage deployments** > klik ikon **Edit (pensil)**:
     - **Execute as**: `Me`
     - **Who has access**: `Anyone` *(jika memakai akun Google Workspace kantor/kampus, opsi `Anyone` kadang dibatasi oleh admin IT — gunakan akun `@gmail.com` pribadi untuk membuat Sheet & Apps Script)*.
4. **Pastikan Deployment Aktif & Tidak Terpotong**:
   - Pastikan URL `/exec` disalin utuh dan deployment tersebut belum diarsipkan (*Archived*).
   - Pastikan Apps Script dibuat dari dalam Google Sheet (**Ekstensi > Apps Script**), bukan project terpisah di `script.google.com`.
