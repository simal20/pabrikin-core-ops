# Pabrikin Core Ops

Web app manajemen operasional berbasis Google Apps Script. Data disimpan sebagai JSON di `PropertiesService.getScriptProperties()`; Google Sheets tidak lagi digunakan.

## Deploy

1. Pastikan project Apps Script menggunakan manifest `appsscript.json` serta seluruh file `.gs`/`.html` dari repository ini.
2. Deploy sebagai **Web app** dengan akses sesuai kebijakan organisasi dan otorisasi Google Apps Script saat diminta.
3. `getInitialData()` membuat seed data contoh otomatis pada pemanggilan pertama. Seed bisa diubah atau dihapus dari tampilan Admin.

Database menyimpan tiap record dalam properti terpisah per koleksi dan membagi indeks ID ke beberapa properti agar nilai individual tetap di bawah batas ukuran properti. Tetap perhatikan kuota total Properties Service Apps Script saat volume data bertambah.

## Akses dan operasi Admin

Secara default aplikasi berjalan dalam mode **Viewer (Read-Only)**. Gunakan **Admin Unlock** untuk membuat, mengubah, dan menghapus record. PIN (`ADMIN_PIN` di `Database.gs`) divalidasi kembali oleh endpoint backend untuk setiap operasi tulis.

Di halaman O&M, Admin dapat mengunduh backup melalui **Export backup JSON** atau memulihkan backup melalui **Import backup JSON**. Restore mengganti seluruh koleksi database, jadi aplikasi meminta konfirmasi sebelum mengirim file. Simpan backup di lokasi organisasi yang aman.

## Modul O&M

- KPI kualitas menghitung berat sukses dibanding total berat cetak; waste 8% atau lebih menampilkan peringatan. KPI ketepatan waktu membandingkan waktu handover dengan deadline.
- Job bergerak satu tahap per aksi: `Queued` → `Print` → `Post-Processing` → `QC Passed` → `Handover ke WarePack`. Checklist QC harus lengkap sebelum tahap QC Passed.
- Berat cetak, sukses, dan reject/waste dapat dicatat dari aksi **Edit** pada job.
- Log mesin mencatat Running Hours, PM, kalibrasi, serta pergantian sparepart. Progress PM ditampilkan terhadap interval 100 jam.
- Filter material dan warna mengelompokkan job untuk batch printing.
- Viewport printer 3D dapat di-orbit dengan drag dan di-zoom dengan scroll. Animasi memakai anime.js dan Three.js dari CDN.

Tema terang/gelap disimpan di `localStorage` browser.
