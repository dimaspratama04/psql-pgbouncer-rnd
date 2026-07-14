import postgres from 'postgres';

const PG_HOST = process.env.PG_HOST || 'localhost';

// Variabel untuk menangkap notice dari pgbouncer secara real-time
let lastSessionNotice = '';
let lastTransactionNotice = '';

// Kita tangkap event `onnotice` agar error message asli dari PgBouncer (NOTICE 00000) 
// bisa kita tangkap dan tampilkan tanpa di-hardcode JS
const sqlSession = postgres(`postgres://myuser:mypassword@${PG_HOST}:6432/mydb_session`, { 
    max: 20,
    onnotice: (notice) => {
        if (notice.message) lastSessionNotice = notice.message;
    }
});
const sqlTransaction = postgres(`postgres://myuser:mypassword@${PG_HOST}:6432/mydb_transaction`, { 
    max: 20,
    onnotice: (notice) => {
        if (notice.message) lastTransactionNotice = notice.message;
    }
});

const server = Bun.serve({
  port: 3000,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === '/') {
      return new Response('API is running.\nTry endpoints:\n1. /test-state?mode=session\n2. /test-state?mode=transaction\n3. /test-concurrency?mode=session\n4. /test-concurrency?mode=transaction');
    }

    if (url.pathname === '/test-state') {
        const modeName = url.searchParams.get('mode') === 'session' ? 'session' : 'transaction';
        const db = modeName === 'session' ? sqlSession : sqlTransaction;
        
        try {
            const conn = await db.reserve();
            await conn`SET application_name = 'RND_AWESOME_APP'`;
            const result = await conn`SHOW application_name`;
            conn.release();

            const appName = result[0].application_name;
            return Response.json({
                mode: modeName,
                application_name_result: appName,
                explanation: appName === 'RND_AWESOME_APP' 
                    ? "✅ Berhasil! State tersimpan antar-query. Ini karakteristik SESSION MODE karena koneksi backend di-lock ke user." 
                    : "❌ State hilang! Ini karakteristik TRANSACTION MODE, karena koneksi backend diputus ke pool setelah query pertama selesai, lalu di-reset."
            });
        } catch (err) {
            return Response.json({ error: (err as Error).message }, { status: 500 });
        }
    }

    if (url.pathname === '/test-concurrency') {
        const modeName = url.searchParams.get('mode') === 'session' ? 'session' : 'transaction';
        const db = modeName === 'session' ? sqlSession : sqlTransaction;
        
        // Reset last notice
        if (modeName === 'session') lastSessionNotice = '';
        else lastTransactionNotice = '';

        try {
            const start = performance.now();
            
            const promises = [];
            for (let i = 0; i < 12; i++) {
                promises.push((async () => {
                   const conn = await db.reserve();
                   await conn`SELECT pg_sleep(0.5)`;
                   conn.release();
                   return i;
                })());
            }
            
            // KITA HAPUS hardcoded setTimeout dari JavaScript.
            // Biarkan murni PgBouncer yang melempar Exception/Notice 
            // berdasarkan setting query_wait_timeout = 2 di .ini
            await Promise.all(promises);
            
            const end = performance.now();
            
            return Response.json({
                mode: modeName,
                status: "Success",
                time_taken_ms: Math.round(end - start),
                explanation: modeName === 'transaction' 
                    ? "🚀 Cepat & Sukses! PgBouncer meminjamkan 5 koneksi bergantian untuk 12 request TCP."
                    : "Sukses di mode session"
            });
        } catch (err: any) {
            // Ambil notice dan error SEBENARNYA (Real Error/Notice) dari pgbouncer backend
            const noticeMsg = modeName === 'session' ? lastSessionNotice : lastTransactionNotice;
            
            return Response.json({ 
                mode: modeName,
                pgbouncer_notice_message: noticeMsg || "Tidak ada notice dari pgbouncer",
                pgbouncer_fatal_error: err.message,
                postgres_code: err.code,
                explanation: "Di Session Mode, pgbouncer mengikat 5 backend DB ke 5 request awal. Karena kita request 12 koneksi, request sisanya harus mengantri (Notice muncul). Saat antrian melewati batas 'query_wait_timeout', PgBouncer memutusnya secara fatal."
            }, { status: 500 });
        }
    }

    return new Response('Not found', { status: 404 });
  },
});

console.log(`Listening on http://localhost:${server.port} ...`);
