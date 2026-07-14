# PgBouncer Pool Mode Study Case

Project ini adalah wadah eksperimen (RnD) untuk memahami secara mendalam cara kerja **PgBouncer**, sebuah *connection pooler* populer untuk PostgreSQL. Secara khusus, proyek ini menyoroti perbedaan krusial antara `session` dan `transaction` pool mode, termasuk kelebihan (pros) dan kekurangannya (cons).

## 🚀 Tech Stack
* **Database**: PostgreSQL 15 (Alpine)
* **Pooler**: PgBouncer (menggunakan custom `pgbouncer.ini`)
* **API**: Bun + TypeScript (menggunakan library `postgres.js`)
* **Deployment**: Docker Compose

## 🛠️ Cara Menjalankan

1. Pastikan port `3000` (API), `6432` (PgBouncer), dan `5432` (PostgreSQL) tidak digunakan oleh aplikasi lain.
2. Build dan jalankan menggunakan Docker Compose:
   ```bash
   docker compose up -d --build
   ```
3. API akan berjalan di `http://localhost:3000`.

---

## 🧪 Study Cases & Endpoints

Proyek ini mengekspos API untuk langsung menguji perilaku PgBouncer. Pada `pgbouncer.ini`, pool PgBouncer dibatasi sangat ketat (hanya `default_pool_size = 5` backend connection) agar fenomena antrian (queue) mudah diamati.

### 1. Uji Coba Konteks / Session State
Endpoint ini menguji apakah _session variable_ (`SET application_name = 'RND_AWESOME_APP'`) yang dibuat pada satu query akan tetap bertahan di query selanjutnya.

* **Transaction Mode**: `curl "http://localhost:3000/test-state?mode=transaction"`
* **Session Mode**: `curl "http://localhost:3000/test-state?mode=session"`

### 2. Uji Coba Konkurensi / Pool Starvation
Endpoint ini melakukan simulasi beban di mana 12 request masuk secara paralel (sedangkan limit koneksi backend DB cuma 5).

* **Transaction Mode**: `curl "http://localhost:3000/test-concurrency?mode=transaction"`
* **Session Mode**: `curl "http://localhost:3000/test-concurrency?mode=session"`

---

## ⚖️ Analisis Pool Mode: Pros & Cons

Di bawah ini adalah penjelasan mendalam mengenai mode pool yang ada di PgBouncer berdasarkan hasil observasi Study Case di atas.

### A. Session Mode
Dalam **Session Mode**, PgBouncer akan "meminjamkan" satu koneksi murni (backend) PostgreSQL ke satu client TCP (aplikasi kita). Koneksi ini akan terus diikat/dipegang erat oleh client tersebut **sampai client benar-benar terputus** (disconnect/close TCP).

**✅ Pros (Kelebihan):**
- **Stateful / Konteks Terjaga**: Sepenuhnya mendukung fitur PostgreSQL berbasis sesi, seperti `Prepared Statements`, `Temporary Tables`, `Advisory Locks`, dan perintah `SET` (misal: `SET search_path`, `SET timezone`). Semua state ini tidak hilang, karena backend connection-nya tidak diganti.
- **Transparan 100%**: Aplikasi (ORM/Driver) merasa seperti terkoneksi langsung ke PostgreSQL aslinya. Tidak ada fitur query SQL yang rusak.

**❌ Cons (Kekurangan):**
- **Sangat Boros Koneksi**: Mode ini menghilangkan kemampuan multiplexing (berbagi koneksi). Jika Anda punya 100 instance server API dan masing-masing membuka internal pool sebanyak 10 TCP, PgBouncer harus melempar 1000 koneksi nyata ke PostgreSQL. Ini mengalahkan tujuan utama PgBouncer.
- **Rentan Starvation (Deadlock)**: Jika jumlah koneksi aplikasi melebihi kapasitas backend `pool_size`, request sisanya akan **menggantung (hang)**. Jika antrian melebihi `query_wait_timeout`, PgBouncer akan memutus paksa dengan error *FATAL*.

---

### B. Transaction Mode
Dalam **Transaction Mode**, PgBouncer meminjamkan koneksi PostgreSQL kepada client **hanya selama durasi sebuah transaksi atau satu query tunggal**. Setelah transaksi selesai, koneksi ditarik kembali ke dalam pool dan diberikan ke client lain secara estafet.

**✅ Pros (Kelebihan):**
- **Super Efisien (High Concurrency)**: Kemampuan multiplexing sangat luar biasa! Ribuan client TCP/API dapat dilayani hanya dengan segelintir backend connection (misal: 10-20 koneksi).
- **Bebas Starvation**: Sangat lincah mendistribusikan koneksi bolak-balik tanpa ada aplikasi yang dikunci secara permanen.

**❌ Cons (Kekurangan):**
- **Stateless (Sesi Hilang)**: Tidak bisa menggunakan fitur yang bergantung pada sesi (karena koneksi berganti-ganti). Hal ini dibuktikan pada `/test-state?mode=transaction`.

---

### C. Issue "Prepared Statement" pada Transaction Mode (PENTING!) ⚠️
Salah satu isu paling berbahaya saat menggunakan `Transaction Mode` adalah masalah **Prepared Statements** (contoh error: `Prepared statement "stmt_1" does not exist` atau `already exists`). 

**Kenapa ini terjadi?**
Sebuah *Prepared Statement* (contoh: `PREPARE stmt_1 AS SELECT * FROM users WHERE id = $1`) disimpan/di-cache di level **sesi backend** PostgreSQL. Karena PgBouncer memutar koneksi backend untuk tiap transaksi:
- Jika Client A men-generate/PREPARE `stmt_1` di **Koneksi #1**, lalu querynya selesai...
- Saat Client A mencoba memanggil (`EXECUTE stmt_1`), PgBouncer mungkin malah memberikannya **Koneksi #2** (yang belum pernah mem-PREPARE apapun). Akibatnya muncul error **does not exist**.
- Lebih parahnya: Jika **Koneksi #1** tadi dilempar ke Client B (yang kebetulan memiliki query `stmt_1` yang berbeda), bisa terjadi **Inconsistent Data** atau *Cross-contamination* karena parameter query dieksekusi ke *Prepared Statement* milik user lain yang *cached* di memori koneksi tersebut!

**Solusi:**
1. **Disable Prepared Statements**: Pastikan Anda menonaktifkan fitur ini di ORM / Driver aplikasi Anda (memaksa aplikasi mengirimkan *simple query* polos tanpa cache nama statement).
2. **Modern PgBouncer Config**: Jika menggunakan PgBouncer v1.21+, aktifkan parameter `max_prepared_statements` pada `pgbouncer.ini` agar PgBouncer sendiri yang mencatat, mengatur, dan melacak status *prepared statement* antar pooler.

---

## 📝 Kesimpulan & Saran Penggunaan (Best Practice)

**Gunakan TRANSACTION MODE untuk:**
- **Serverless Apps**: Aplikasi seperti AWS Lambda, Google Cloud Functions, Vercel/Next.js Edge yang siklus hidupnya sangat singkat (mati-hidup). Mode ini sangat efisien menangani ribuan lonjakan (spike) koneksi mendadak (cold-start) tanpa membuat database tumbang (OOM/Connection limit).
- **Aplikasi yang Sering Scale-Out**: Microservices modern (misal di Kubernetes) yang sering bertambah secara dinamis (auto-scaling) sangat cocok di sini, karena berapapun jumlah pod yang hidup (ratusan koneksi), semuanya dikompres dan di-multiplex ke pool backend PgBouncer yang berjumlah statis (misal 50).
- **REST API / Stateless Web Services**: Arsitektur API pada umumnya yang tidak melempar/menyimpan state (seperti temp table) ke database di sela-sela request.

**Gunakan SESSION MODE untuk:**
- **Long-Running Apps / Monolith**: Aplikasi backend lawas atau raksasa yang *always-on* dan punya siklus hidup panjang (tidak sering scale-out secara barbar). Sangat baik untuk Job Scheduler (background workers) skala masif yang menjaga 1 TCP connection untuk tugas berat yang lama.
- **Aplikasi Legacy (Tua)**: Aplikasi yang struktur kodenya terlanjur kotor dan sangat bergantung pada fitur session-level seperti *Temporary Tables*, variabel lokal `SET`, atau logika *Advisory Lock* yang bertebaran di luar lingkup transaksi tunggal.
- **Aplikasi yang Mutlak Butuh Prepared Statements**: Jika mematikan prepared statements membuat performa API turun drastis (dan versi PgBouncer Anda lawas sehingga tidak mensupport bypass prepared statements di Transaction Mode), maka Session mode adalah satu-satunya pilihan yang stabil untuk mencegah bug korupsi data.
