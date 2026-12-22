# Wawan Quiz

Kuis online langsung. Host membuat soal, peserta bergabung dengan PIN atau kode QR, tanpa login dan tanpa memasang aplikasi.

## Memasang secara online

Bisa di layanan hosting mana pun yang menjalankan Node.js 18 ke atas. Contoh dengan GitHub dan Render:

1. Buat repositori baru di github.com, lalu unggah semua berkas di folder ini.
2. Di render.com pilih New, lalu Web Service, dan hubungkan repositori itu.
3. Build Command: `npm install`. Start Command: `npm start`.
4. Sangat disarankan: tambahkan Environment Variable `HOST_CODE` berisi kode rahasia. Hanya orang yang tahu kode ini yang bisa membuka kuis.
5. Buka alamat yang diberikan Render. Itulah alamat untuk host dan peserta.

## Mencoba di komputer sendiri

Pasang Node.js, buka terminal di folder ini, jalankan `npm start`, lalu buka http://localhost:3000. HP di Wi-Fi yang sama bisa bergabung lewat alamat IP komputer, misalnya http://192.168.1.10:3000. Untuk kode QR yang benar, buka juga layar host lewat alamat IP itu.

## Yang perlu diketahui

- Soal bisa diimpor dari file .xlsx atau .csv. Contohnya ada di `template-soal.xlsx`. File dibaca di browser host, tidak diunggah ke server.
- Kuis tersimpan di browser perangkat host. Pakai Salin teks untuk cadangan.
- Permainan berjalan di memori server. Bila server dimulai ulang, permainan yang sedang berlangsung hilang.
- Jalankan satu instance server saja.
- Maksimal 500 peserta per kuis dan 100 soal. Ruang kuis ditutup otomatis setelah 4 jam.
- Skor jawaban benar: 1.000 poin bila seketika, turun sampai 500 poin di akhir waktu.
