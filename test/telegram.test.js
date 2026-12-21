import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { scryptSync } from 'node:crypto';
let status = 200; const sent = [];
const fake = http.createServer(async (q, r) => { let b = ''; for await (const x of q) b += x; sent.push(JSON.parse(b)); r.writeHead(status); r.end(JSON.stringify({ ok: status === 200 })); });
await new Promise(r => fake.listen(0, r));
process.env.TELEGRAM_API_URL = `http://127.0.0.1:${fake.address().port}`; process.env.SETTINGS_ENCRYPTION_KEY = 'ab'.repeat(32);
const { server, pool } = await import('../src/server.js');
test('telegram settings, preview and send', async () => {
  try {
    for (const [n, role] of [['tgowner', 'OWNER'], ['tgstaff', 'STAFF']]) await pool.query('INSERT INTO users(username,password_hash,role) VALUES($1,$2,$3)', [n, 's:' + scryptSync('test-password-1', 's', 32).toString('hex'), role]);
    await new Promise(r => server.listen(0, r));
    let token = '';
    const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }); return { status: r.status, ...await r.json() }; };
    const as = async u => token = (await call('auth/login', { username: u, password: 'test-password-1' })).data.token;
    await as('tgstaff'); assert.equal((await call('telegram/settings')).status, 403);
    await as('tgowner');
    const botToken = '123:' + 'A'.repeat(30);
    const saved = await call('telegram/settings', { botToken, chatId: '99999' });
    assert.equal(saved.data.maskedToken, '••••AAAA');
    assert.ok(!(await pool.query(`SELECT value FROM settings WHERE key='telegram_token'`)).rows[0].value.includes(botToken));
    let teacherId = (await pool.query('SELECT id FROM teachers LIMIT 1')).rows[0]?.id;
    if (!teacherId) teacherId = (await pool.query(`INSERT INTO teachers(name) VALUES('مدرس تيليجرام') RETURNING id`)).rows[0].id;
    const p = (await call(`telegram/preview?teacherId=${teacherId}&reportType=FINANCIAL`)).data;
    assert.match(p.message, /تقرير الحساب المالي للمدرس/);
    assert.equal((await call('telegram/send', { teacherId, reportType: 'FINANCIAL', ...p })).status, 200);
    assert.deepEqual([sent[0].chat_id, sent[0].text], ['99999', p.message]);
    status = 400; assert.equal((await call('telegram/test', {})).status, 502);
  } finally {
    server.closeAllConnections(); server.close(); fake.close(); await pool.end();
  }
});
