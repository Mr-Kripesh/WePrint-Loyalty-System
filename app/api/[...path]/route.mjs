import { nfcDevice, nfcStaff } from '../../nfc.mjs';
import { storeResetStatements } from '../../store-reset.mjs';
import { env } from '../../local-db.mjs';
export const dynamic = 'force-dynamic';
const E = env;
class Failure extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const fail = (n, s) => { throw new Failure(n, s); };
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const clean = (x, n = 100) => typeof x === 'string' ? x.trim().slice(0, n) : '';
async function actor(req) { const uid = req.headers.get('oai-authenticated-user-id'), email = req.headers.get('oai-authenticated-user-email')?.toLowerCase(); if (!uid || !email)
    fail(401, 'Sign in with ChatGPT to use this workspace.'); if (!E.OWNER_EMAIL)
    fail(503, 'Store owner configuration is missing.'); if (email === E.OWNER_EMAIL.toLowerCase())
    return { uid, email, role: 'owner' }; const s = await E.DB.prepare('SELECT role FROM staff WHERE email=? AND active=1').bind(email).first(); if (!s)
    fail(403, 'This account is not authorized as WePrint staff.'); return { uid, email, role: s.role }; }
async function policy(space) { return await E.DB.prepare('SELECT * FROM policies WHERE space=?').bind(space).first() || { space, name: 'WePrint', zone: 'America/New_York', start: 1, end: 7, confirmed: 0, version: 1 }; }
async function state(space, a) { const [ms, ls, au, ss] = await Promise.all([E.DB.prepare('SELECT * FROM members WHERE space=? ORDER BY created DESC').bind(space).all(), E.DB.prepare('SELECT * FROM ledger WHERE space=? ORDER BY time DESC,id DESC LIMIT 500').bind(space).all(), E.DB.prepare('SELECT * FROM audit WHERE space=? ORDER BY time DESC LIMIT 150').bind(space).all(), a.role === 'owner' ? E.DB.prepare('SELECT email,role,active FROM staff ORDER BY email').all() : Promise.resolve({ results: [] })]); const p = await policy(space); return { members: ms.results, ledger: ls.results, audit: au.results, staff: ss.results, settings: { ...p, confirmed: !!p.confirmed }, user: { email: a.email, role: a.role }, space, hardwareReady: true, ledgerLimit: 500 }; }
const localDate = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
async function handle(req) {
    try {
        if (new URL(req.url).pathname.endsWith('/nfc-device'))
            return await nfcDevice(req, E.DB);
        const a = await actor(req);
        const url = new URL(req.url), path = url.pathname.split('/').pop(), space = 'live';
        if (url.searchParams.get('space') === 'sandbox')
            fail(410, 'Sandbox is no longer available. Use the Store workspace.');
        if (path === 'nfc-state' || path === 'nfc-command')
            return await nfcStaff(req, E.DB, a);
        if (req.method === 'GET') {
            if (path === 'state')
                return json(await state(space, a));
            if (path === 'erase-preview') {
                if (a.role !== 'owner')
                    fail(403, 'Owner permission required.');
                return json(await E.DB.prepare("SELECT (SELECT COUNT(*) FROM members WHERE space='live') AS members,(SELECT COUNT(*) FROM ledger WHERE space='live') AS ledger,(SELECT COUNT(*) FROM audit WHERE space='live') AS audit").first());
            }
            if (path === 'export') {
                if (a.role !== 'owner')
                    fail(403, 'Owner permission required.');
                const rows = await E.DB.prepare('SELECT * FROM ledger WHERE space=? ORDER BY time DESC LIMIT 10001').bind(space).all();
                if (rows.results.length > 10000)
                    fail(413, 'Export exceeds 10,000 records. Use a database export.');
                const safe = (v) => { let s = String(v ?? ''); if (/^[=+@-]/.test(s))
                    s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
                return new Response([['ID', 'Member ID', 'Member', 'Type', 'Points', 'Time', 'Actor', 'Reason'], ...rows.results.map(r => [r.id, r.member, r.name, r.type, r.points, r.time, r.actor, r.reason])].map(r => r.map(safe).join(',')).join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="weprint-' + space + '-ledger.csv"', 'Cache-Control': 'no-store' } });
            }
            fail(404, 'Unknown route.');
        }
        if (req.method !== 'POST' || path !== 'command')
            fail(405, 'Unsupported operation.');
        if (req.headers.get('Origin') !== url.origin)
            fail(403, 'Same-origin requests required.');
        if (!req.headers.get('Content-Type')?.startsWith('application/json'))
            fail(415, 'JSON required.');
        const raw = await req.text();
        if (raw.length > 12000)
            fail(413, 'Request too large.');
        const b = JSON.parse(raw);
        if (!b || typeof b !== 'object')
            fail(400, 'Invalid command.');
        const key = req.headers.get('Idempotency-Key') || '';
        if (!/^[\da-f-]{36}$/i.test(key))
            fail(400, 'A valid request key is required.');
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw + '|' + space)))).map(n => n.toString(16).padStart(2, '0')).join('');
        const old = await E.DB.prepare('SELECT actor,hash FROM requests WHERE id=?').bind(key).first();
        if (old) {
            if (old.actor !== a.uid || old.hash !== hash)
                fail(409, 'Request key already used for different data.');
            return json(await state(space, a));
        }
        const p = await policy(space), now = new Date().toISOString(), id = crypto.randomUUID();
        const sql = (q, ...v) => E.DB.prepare(q).bind(...v);
        let statements = [sql('INSERT INTO requests(id,actor,hash,time) VALUES(?,?,?,?)', key, a.uid, hash, now)];
        const owner = () => { if (a.role !== 'owner')
            fail(403, 'Owner permission required.'); };
        const m = b.id ? await E.DB.prepare('SELECT * FROM members WHERE id=? AND space=?').bind(b.id, space).first() : null;
        const member = () => { if (!m)
            fail(404, 'Member not found.'); return m; };
        const ledger = (type, points, day = null, reason = null) => sql('INSERT INTO ledger(id,space,member,name,type,points,time,actor,day,reason,policy_version,request_key) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', id, space, m.id, m.name, type, points, now, a.email, day, reason, p.version, key);
        switch (b.action) {
            case 'erase_store': {
                owner();
                if (space !== 'live' || b.confirmation !== 'ERASE STORE')
                    fail(400, 'Store erasure requires the exact confirmation phrase.');
                if (!b.expected || !['members', 'ledger', 'audit'].every(k => Number.isSafeInteger(b.expected[k]) && b.expected[k] >= 0))
                    fail(400, 'Review the current Store counts first.');
                statements.push(...storeResetStatements(key, b.expected).map(q => sql(q.sql, ...q.args)));
                break;
            }
            case 'create': {
                const name = clean(b.name, 80);
                if (!name)
                    fail(400, 'Member name is required.');
                const tier = b.tier === 'VIP' ? 'VIP' : 'Regular';
                if (tier === 'VIP')
                    owner();
                statements.push(sql('INSERT INTO members(id,space,name,phone,tier,status,card,points,last,created) VALUES(?,?,?,?,?,\'Active\',?,0,\'\',?)', id, space, name, clean(b.phone, 30), tier, null, now));
                break;
            }
            case 'visit': {
                fail(403, 'Visit awards require an authenticated NFC card tap.');
                break;
            }
            case 'payout': {
                member();
                if (!b.identityChecked || !b.cashConfirmed)
                    fail(400, 'Confirm identity and cash handover.');
                const amount = b.amount;
                if (!Number.isInteger(amount) || amount < 10 || amount > 100000)
                    fail(400, 'Enter a whole-dollar payout of at least $10.');
                if (m.status !== 'Active')
                    fail(409, 'Account is inactive.');
                statements.push(ledger('Cash payout', -amount * 10));
                break;
            }
            case 'edit': {
                owner();
                member();
                const name = clean(b.name, 80);
                if (!name)
                    fail(400, 'Member name is required.');
                if (!['Regular', 'VIP'].includes(b.tier))
                    fail(400, 'Invalid tier.');
                statements.push(sql('UPDATE members SET name=?,phone=?,tier=? WHERE id=?', name, clean(b.phone, 30), b.tier, m.id));
                break;
            }
            case 'setpoints': {
                owner();
                member();
                if (m.status !== 'Active')
                    fail(409, 'Restore or activate the member before editing points.');
                if (!Number.isInteger(b.total) || b.total < 0 || b.total > 1000000)
                    fail(400, 'Points must be a whole number from 0 to 1,000,000.');
                const reason = clean(b.reason, 300);
                if (reason.length < 5)
                    fail(400, 'Add a reason of at least five characters.');
                statements.push(sql('INSERT INTO ledger(id,space,member,name,type,points,time,actor,day,reason,policy_version,request_key) SELECT ?,space,id,name,\'Owner correction\',?-points,?,?,NULL,?,?,? FROM members WHERE id=? AND points<>?', id, b.total, now, a.email, reason, p.version, key, m.id, b.total));
                break;
            }
            case 'tier': {
                owner();
                member();
                if (!['Regular', 'VIP'].includes(b.tier))
                    fail(400, 'Invalid tier.');
                statements.push(sql('UPDATE members SET tier=? WHERE id=?', b.tier, m.id));
                break;
            }
            case 'status': {
                owner();
                member();
                if (!['Active', 'Suspended', 'Archived'].includes(b.status))
                    fail(400, 'Invalid status.');
                statements.push(sql('UPDATE members SET status=? WHERE id=?', b.status, m.id));
                break;
            }
            case 'replace': {
                fail(403, 'Use secure NFC enrollment from the member profile.');
                break;
            }
            case 'adjust': {
                owner();
                member();
                if (!Number.isInteger(b.points) || b.points === 0 || Math.abs(b.points) > 100000)
                    fail(400, 'Enter a nonzero integer adjustment, up to 100,000 points.');
                const reason = clean(b.reason, 300);
                if (reason.length < 5)
                    fail(400, 'A correction reason of at least five characters is required.');
                statements.push(ledger('Owner correction', b.points, null, reason));
                break;
            }
            case 'settings': {
                owner();
                const name = clean(b.name, 80), zone = clean(b.zone, 80);
                if (!name)
                    fail(400, 'Store name required.');
                try {
                    localDate(zone);
                }
                catch {
                    fail(400, 'Invalid timezone.');
                }
                statements.push(sql('INSERT INTO policies(space,name,zone,start,end,confirmed,version) VALUES(?,?,?,1,31,1,1) ON CONFLICT(space) DO UPDATE SET name=excluded.name,zone=excluded.zone,version=policies.version+1', space, name, zone));
                break;
            }
            case 'staff': {
                owner();
                const email = clean(b.email, 254).toLowerCase();
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email === E.OWNER_EMAIL.toLowerCase())
                    fail(400, 'Enter a valid employee email, different from the owner.');
                if (!['employee', 'payout'].includes(b.role))
                    fail(400, 'Invalid staff role.');
                statements.push(sql('INSERT INTO staff(email,role,active) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET role=excluded.role,active=excluded.active', email, b.role, b.active === false ? 0 : 1));
                break;
            }
            default: fail(400, 'Unknown action.');
        }
        if (b.action === 'payout' && !['owner', 'payout'].includes(a.role))
            fail(403, 'Cash payout permission required.');
        statements.push(sql('INSERT INTO audit(id,space,actor,event,details,time) VALUES(?,?,?,?,?,?)', crypto.randomUUID(), space, a.email, b.action, JSON.stringify({ ...b, phone: undefined }), now));
        try {
            await E.DB.batch(statements);
        }
        catch (error) {
            const exists = await E.DB.prepare('SELECT actor,hash FROM requests WHERE id=?').bind(key).first();
            if (exists && exists.actor === a.uid && exists.hash === hash)
                return json(await state(space, a));
            const msg = String(error);
            if (b.action === 'erase_store' && /NOT NULL.*requests.hash/.test(msg))
                fail(409, 'Store records changed after review. Review the current counts before erasing.');
            if (/already_rewarded|UNIQUE.*ledger.member/.test(msg))
                fail(409, 'Already rewarded today.');
            if (/insufficient_balance/.test(msg))
                fail(409, 'Insufficient points for that payout or adjustment.');
            if (/inactive_account/.test(msg))
                fail(409, 'Account is inactive.');
            if (/policy_changed/.test(msg))
                fail(409, 'Program policy changed. Refresh and try again.');
            throw error;
        }
        return json(await state(space, a));
    }
    catch (e) {
        if (e instanceof Failure)
            return json({ error: e.message }, e.status);
        if (e instanceof SyntaxError)
            return json({ error: 'Invalid JSON.' }, 400);
        console.error('WePrint API request failed', e instanceof Error ? e.message : 'Unknown failure');
        return json({ error: 'The request could not be completed. Refresh and retry; reuse the same request key after uncertain outcomes.' }, 500);
    }
}
export const GET = handle;
export const POST = handle;
