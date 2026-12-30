# Meowdiscens

Aplikasi belajar untuk dipakai sendiri: menulis hasil belajar, dirapikan AI menjadi catatan, diuji lewat soal dan kuis, dilihat sebagai peta. Ada halaman Bacaan, Audio, debat, dan asisten.

*A self-hosted personal learning app (Indonesian UI).*

## Yang dibutuhkan
1. Node.js 22.13 atau lebih baru. Server tidak memakai pustaka luar.
2. Gerbang AI yang cocok dengan API OpenAI (misalnya FreeLLMAPI) beserta kuncinya.

## Memasang
1. Bangun web:
   ```bash
   cd web-sumber && npm ci && npm run build && mkdir -p ../data/web && cp -r dist/. ../data/web/
   ```
2. Simpan kunci gerbang AI di sebuah berkas, lalu jalankan server dari folder utama:
   ```bash
   AI_KUNCI_FILE=/jalur/kunci AI_GATEWAY_URL=http://127.0.0.1:3001/v1 npm start
   ```
3. Daftarkan nomormu (dipakai sebagai nama akun):
   ```bash
   npm run akun -- 62xxxxxxxxxx
   ```
4. Di terminal lain jalankan `npm run kode`, lalu buka `http://127.0.0.1:3110/v1/web/`. Kode masuk tampil di terminal itu.

Untuk dipakai dari luar komputer, taruh di belakang proxy HTTPS (misalnya Caddy). Server sengaja hanya mendengar di `127.0.0.1`.

## Setelan (variabel lingkungan)
| Nama | Arti | Bawaan |
| --- | --- | --- |
| `APP_PORT` | port server | `3110` |
| `AI_GATEWAY_URL` | alamat gerbang AI | `http://127.0.0.1:3001/v1` |
| `AI_KUNCI_FILE` | berkas berisi kunci gerbang | kosong |
| `USERS_DIR` | folder data pengguna | `data/users` |
| `APP_KERJA` | `0` mematikan kerja latar AI | menyala |

## Yang tidak ikut
1. Pengiriman kode masuk lewat WhatsApp dan teman bicara AI "Cecilia" adalah layanan terpisah. Tanpa keduanya, kode tampil di terminal dan debat melawan AI tidak tersedia.
2. Aplikasi Android.

## Lisensi
AGPL-3.0-or-later (lihat `LICENSE`). Kode pinjaman dan lisensinya di `THIRD-PARTY.md`.
