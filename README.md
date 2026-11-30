# pabrikin-core-ops

Web app manajemen operasional Pabrikin Core Ops berbasis Google Apps Script dan Google Sheets.

## Deploy

1. Pastikan project Apps Script menggunakan manifest `appsscript.json` dan file `.gs`/`.html` dari repository ini.
2. Deploy project sebagai **Web app** dengan akses yang sesuai kebutuhan organisasi. Otorisasi akses Google Sheets saat diminta.
3. Pastikan akun yang menjalankan web app memiliki akses editor ke spreadsheet yang ID-nya diatur di `Database.gs`.

Tab `Master_Config`, `BOM_Catalog`, `Orders_Queue`, `Machine_Log`, `Inventory`, dan `Content_Pipeline` dibuat otomatis bersama header saat pertama kali data dibaca atau disimpan.

Antarmuka menggunakan Tailwind CSS, Lucide Icons, dan Google Fonts melalui CDN.

Saat dibuka, aplikasi berada dalam mode **Viewer (Read-Only)**. Gunakan **Admin Unlock** pada bagian bawah sidebar untuk mengaktifkan formulir; PIN admin saat ini dikonfigurasi sebagai `ADMIN_PIN` di `Database.gs`. Status admin berlaku selama sesi tab browser dan bisa diakhiri dengan tombol **Lock**. Endpoint penulisan tetap memvalidasi PIN di server.

Preferensi tema terang/gelap disimpan di `localStorage` browser.