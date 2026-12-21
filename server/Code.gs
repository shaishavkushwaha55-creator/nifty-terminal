/**
 * NIFTY Terminal — Gatekeeper ("Darbaan"), version 2 (21 Dec 2026).
 *   v2: live sync between devices: every write is noted in a short change list (CacheService), and
 *   "changes" returns what changed since a time, with the new documents. The spreadsheet layout is unchanged.
 *
 * What this is: a small program that lives in YOUR Google account (Google Apps Script).
 * The terminal website talks to it. It checks your user ID and password, and only then
 * reads or writes your spreadsheet NIFTY_Terminal_Data in Google Drive.
 *
 * Deploy it as: Web app · Execute as: Me · Who has access: Anyone.
 * "Anyone" only means the website can reach it. Nothing is returned without your password.
 *
 * Security:
 *  - Your password is never stored. Only a salted, repeated SHA-256 fingerprint is kept
 *    (Script Properties, visible only to you).
 *  - 5 wrong tries lock sign-in for 15 minutes.
 *  - Each signed-in device gets a random pass. You can sign out one device or all devices.
 *  - First setup, and a forgotten password, need a setup code that only you can see:
 *    run the function `setup` in this editor and read the code in the Execution log.
 *
 * No Zerodha keys, passwords or other secrets are written into this file.
 */

var SHEET_ID = '1Xm3kLQvrYTLe2Q2t1gkM8jOka0PpS-TAqvjOCtHD88I';  // NIFTY_Terminal_Data (yours, private)
var GATE_VERSION = 2;   // 2.1 (app 0.15.2): no false reset in the first seconds
var CHUNK = 45000;           // a cell holds 50,000 characters
var MAX_COLS = 26;           // A..Z: path, savedAt, then up to 24 pieces (about 1 MB per document)
var MAX_FAILS = 5;
var LOCKOUT_MS = 15 * 60 * 1000;
var SETUP_CODE_MS = 30 * 60 * 1000;
var SESSION_IDLE_MS = 180 * 24 * 60 * 60 * 1000;   // a device unused for 180 days is signed out
var SEEN_EVERY_MS = 6 * 60 * 60 * 1000;
var LOCK_PATH = 'sync/lock';
var LOCK_STALE_MS = 3 * 60 * 1000;
var HASH_ROUNDS = 400;
var LOG_KEY = 'changes';      // the recent-changes list for live sync (v2)
var LOG_MAX = 400;           // entries kept
var LOG_TTL = 21600;         // seconds (6 hours, the cache maximum)

// ---------------------------------------------------------------- run this once from the editor
/** Checks access to your spreadsheet and shows a one-time setup code (valid 30 minutes). */
function setup() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var code = String(100000 + (parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000));
  props_().setProperty('setupCode', JSON.stringify({ code: code, until: now_() + SETUP_CODE_MS }));
  console.log('Spreadsheet found: ' + ss.getName());
  console.log('YOUR SETUP CODE: ' + code + '   (type it on the terminal website within 30 minutes)');
  return code;
}

// ---------------------------------------------------------------- web entry points
function doGet() {
  return out_({ ok: true, app: 'nifty-terminal-gatekeeper', version: GATE_VERSION });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e && e.postData && e.postData.contents || ''); }
  catch (x) { return out_({ ok: false, code: 'bad_request' }); }
  try { return out_(handle_(req || {})); }
  catch (x) { return out_({ ok: false, code: 'server_error', message: String(x && x.message || x) }); }
}

function handle_(req) {
  switch (req.op) {
    case 'status': return { ok: true, version: GATE_VERSION, ready: !!getJson_('auth') };
    case 'setup': return withLock_(function () { return setupLogin_(req); });
    case 'login': return withLock_(function () { return login_(req); });
  }
  var s = session_(req.token);
  if (!s) return { ok: false, code: 'signed_out' };
  switch (req.op) {
    case 'whoami': return { ok: true, id: getJson_('auth').id, session: s.sid };
    case 'load': return { ok: true, docs: loadDocs_() };
    case 'changes': return changes_(Number(req.since), req.seen == null ? null : Number(req.seen));
    case 'put': return withLock_(function () { return putDocs_(req.docs || [], String(req.device || '')); });
    case 'remove': return withLock_(function () { return removeDoc_(String(req.path || '')); });
    case 'devices': return { ok: true, devices: listSessions_(s.sid) };
    case 'logout': return withLock_(function () { dropSessions_(function (sid) { return sid === s.sid; }); return { ok: true }; });
    case 'logoutAll': return withLock_(function () { dropSessions_(function () { return true; }); return { ok: true }; });
    case 'revoke': return withLock_(function () { dropSessions_(function (sid) { return sid === String(req.session || ''); }); return { ok: true }; });
    case 'password': return withLock_(function () { return changePassword_(req, s.sid); });
  }
  return { ok: false, code: 'bad_request' };
}

// ---------------------------------------------------------------- sign-in
function validId_(id) { return typeof id === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(id); }
function validPw_(pw) { return typeof pw === 'string' && pw.length >= 8 && pw.length <= 200; }

function lockedOut_() {
  var f = getJson_('fails');
  return f && f.until && f.until > now_() ? f.until : 0;
}
function failed_() {
  var f = getJson_('fails') || { n: 0, until: 0 };
  f.n = (f.n || 0) + 1;
  if (f.n >= MAX_FAILS) { f.n = 0; f.until = now_() + LOCKOUT_MS; }
  setJson_('fails', f);
  return f.until > now_() ? { ok: false, code: 'locked', until: f.until } : { ok: false, code: 'wrong', left: MAX_FAILS - f.n };
}

function setupLogin_(req) {
  var until = lockedOut_();
  if (until) return { ok: false, code: 'locked', until: until };
  var sc = getJson_('setupCode');
  if (!sc || sc.until < now_()) return { ok: false, code: 'no_setup_code' };
  if (String(req.code || '').trim() !== sc.code) return failed_();
  if (!validId_(req.id)) return { ok: false, code: 'bad_id' };
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  var salt = Utilities.getUuid();
  setJson_('auth', { id: req.id, salt: salt, rounds: HASH_ROUNDS, hash: hashPw_(req.password, salt, HASH_ROUNDS), at: now_() });
  props_().deleteProperty('setupCode');
  props_().deleteProperty('fails');
  dropSessions_(function () { return true; });     // a new password signs every old device out
  return newSession_(req.label);
}

function login_(req) {
  var auth = getJson_('auth');
  if (!auth) return { ok: false, code: 'not_ready' };
  var until = lockedOut_();
  if (until) return { ok: false, code: 'locked', until: until };
  var idOk = typeof req.id === 'string' && req.id.trim().toLowerCase() === auth.id.toLowerCase();
  var pwOk = typeof req.password === 'string' && same_(hashPw_(req.password, auth.salt, auth.rounds), auth.hash);
  if (!idOk || !pwOk) return failed_();
  props_().deleteProperty('fails');
  return newSession_(req.label);
}

function changePassword_(req, keepSid) {
  var auth = getJson_('auth');
  if (!same_(hashPw_(String(req.old || ''), auth.salt, auth.rounds), auth.hash)) return failed_();
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  var salt = Utilities.getUuid();
  auth.salt = salt; auth.rounds = HASH_ROUNDS; auth.hash = hashPw_(req.password, salt, HASH_ROUNDS); auth.at = now_();
  setJson_('auth', auth);
  dropSessions_(function (sid) { return sid !== keepSid; });   // other devices must sign in again
  return { ok: true };
}

function hashPw_(pw, salt, rounds) {
  var h = salt;
  for (var i = 0; i < rounds; i++) h = sha_(h + '|' + pw);
  return h;
}
function sha_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}
function same_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------------------------------------------------------------- device sessions
function newSession_(label) {
  var token = Utilities.getUuid() + Utilities.getUuid();
  var key = sha_(token), sid = key.replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  var all = getJson_('sessions') || {};
  all[key] = { sid: sid, label: String(label || 'Device').slice(0, 60), created: now_(), seen: now_() };
  setJson_('sessions', all);
  return { ok: true, token: token, session: sid };
}

function session_(token) {
  if (typeof token !== 'string' || token.length < 40) return null;
  var key = sha_(token), cache = CacheService.getScriptCache(), hit = cache.get('s:' + key);
  if (hit) return { sid: hit, key: key };
  var all = getJson_('sessions') || {}, s = all[key];
  if (!s) return null;
  if (now_() - s.seen > SESSION_IDLE_MS) { delete all[key]; setJson_('sessions', all); return null; }
  if (now_() - s.seen > SEEN_EVERY_MS) { s.seen = now_(); setJson_('sessions', all); }
  cache.put('s:' + key, s.sid, 600);
  return { sid: s.sid, key: key };
}

function listSessions_(current) {
  var all = getJson_('sessions') || {}, list = [];
  for (var k in all) list.push({ session: all[k].sid, label: all[k].label, created: all[k].created, seen: all[k].seen, current: all[k].sid === current });
  list.sort(function (a, b) { return b.seen - a.seen; });
  return list;
}

function dropSessions_(match) {
  var all = getJson_('sessions') || {}, gone = [];
  for (var k in all) if (match(all[k].sid)) { gone.push('s:' + k); delete all[k]; }
  setJson_('sessions', all);
  if (gone.length) CacheService.getScriptCache().removeAll(gone);
}

// ---------------------------------------------------------------- documents in the spreadsheet
// Same layout the terminal has always used: one row per document.
// A = path, B = saved at, C.. = the document's JSON in pieces.
function sheet_() { return SpreadsheetApp.openById(SHEET_ID).getSheets()[0]; }

function readRows_(sh) {
  var last = sh.getLastRow();
  if (last < 1) return [];
  return sh.getRange(1, 1, last, Math.max(3, sh.getLastColumn())).getValues();
}

function loadDocs_() {
  var rows = readRows_(sheet_()), docs = [];
  for (var i = 1; i < rows.length; i++) {
    var p = rows[i][0];
    if (typeof p !== 'string' || !p || p.charAt(0) === '_') continue;
    var json = rows[i].slice(2).map(function (v) { return v == null ? '' : String(v); }).join('');
    if (json) docs.push({ path: p, json: json });
  }
  return docs;
}

/** Splits JSON into pieces that never start with a character a spreadsheet could read as a formula or number. */
function pieces_(json) {
  var out = [], i = 0;
  while (i < json.length) {
    var end = Math.min(i + CHUNK, json.length);
    while (end < json.length && end > i + 1 && !/[{}\[\]",:A-Za-z]/.test(json.charAt(end))) end--;
    out.push(json.slice(i, end));
    i = end;
  }
  return out;
}

function lockOf_(rows) {
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === LOCK_PATH) {
    try { return JSON.parse(rows[i].slice(2).map(String).join('')).data; } catch (x) { return null; }
  }
  return null;
}

function putDocs_(docs, device) {
  var sh = sheet_(), rows = readRows_(sh);
  if (!rows.length) { writeRow_(sh, 1, ['path', 'savedAt', 'json'], 3); rows = [['path', 'savedAt', 'json']]; }
  var lock = lockOf_(rows);
  for (var d = 0; d < docs.length; d++) {
    var doc = docs[d], path = String(doc.path || '');
    if (!path || path.charAt(0) === '_' || typeof doc.json !== 'string') return { ok: false, code: 'bad_request' };
    // Only the device that runs the market may change the market.
    if (path.indexOf('sim/') === 0 && lock && lock.deviceId !== device && now_() - Date.parse(lock.at) < LOCK_STALE_MS) {
      return { ok: false, code: 'not_holder', lock: lock };
    }
    var parts = pieces_(doc.json);
    if (parts.length > MAX_COLS - 2) return { ok: false, code: 'too_large', path: path };
    var r = -1;
    for (var i = 1; i < rows.length; i++) if (rows[i][0] === path) { r = i; break; }
    if (r < 0) { r = rows.length; rows.push([]); }
    var width = Math.max(2 + parts.length, rows[r].length);
    var vals = [path, String(doc.savedAt || '')].concat(parts);
    while (vals.length < width) vals.push('');
    writeRow_(sh, r + 1, vals, width);
    rows[r] = vals;
    if (path === LOCK_PATH) { try { lock = JSON.parse(doc.json).data; } catch (x) { /* keep old */ } }
    logChange_(path, false);
  }
  return { ok: true };
}

function removeDoc_(path) {
  var sh = sheet_(), rows = readRows_(sh);
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === path) {
    var blank = []; while (blank.length < rows[i].length) blank.push('');
    writeRow_(sh, i + 1, blank, rows[i].length);
  }
  logChange_(path, true);
  return { ok: true };
}

// ---------------------------------------------------------------- live sync (v2)
function readLog_() {
  var raw = CacheService.getScriptCache().get(LOG_KEY);
  try { var log = raw ? JSON.parse(raw) : null; if (log && log.items) return log; } catch (x) { /* start again */ }
  return null;
}
function writeLog_(log) { CacheService.getScriptCache().put(LOG_KEY, JSON.stringify(log), LOG_TTL); }
/** Called inside the write lock after every write or removal. */
function logChange_(path, removed) {
  var log = readLog_() || { start: now_(), items: [] };
  log.items.push({ p: path, t: now_(), r: removed ? 1 : 0 });
  while (log.items.length > LOG_MAX) log.start = log.items.shift().t;
  writeLog_(log);
}
/** What changed after `since` (ms), with the new documents. since < 0: only the server time (a device starting to listen).
 *  reset: the list does not reach back that far (the cache was emptied): load everything again. */
function changes_(since, seen) {
  var t = now_(), log = readLog_();
  if (!log) { log = { start: t, items: [] }; writeLog_(log); }       // a device starts listening: the list starts now
  if (!(since >= 0)) return { ok: true, now: t, items: [] };
  // 'since' is a little earlier than what the device has really seen ('seen', its last answer), as a safety margin.
  // Only when even 'seen' is older than the list (the list was emptied or never reached back that far) can the
  // device have missed something: then it reloads everything (Darbaan 2.1; before, the margin alone caused resets).
  var known = seen != null && seen >= 0 ? seen : since;
  if (known < log.start) return { ok: true, now: t, items: [], reset: true };
  var last = {}, order = [];
  for (var i = 0; i < log.items.length; i++) { var e = log.items[i]; if (e.t > since) { if (!(e.p in last)) order.push(e.p); last[e.p] = e; } }
  if (!order.length) return { ok: true, now: t, items: [] };
  var rows = readRows_(sheet_()), json = {};
  for (var r = 1; r < rows.length; r++) {
    var p = rows[r][0];
    if (typeof p === 'string' && p && p.charAt(0) !== '_' && p in last) json[p] = rows[r].slice(2).map(function (v) { return v == null ? '' : String(v); }).join('');
  }
  var items = order.map(function (p) { return json[p] ? { path: p, t: last[p].t, json: json[p] } : { path: p, t: last[p].t, removed: true }; });
  return { ok: true, now: t, items: items };
}

function writeRow_(sh, row, vals, width) {
  var range = sh.getRange(row, 1, 1, width);
  range.setNumberFormat('@');          // plain text: no dates, numbers or formulas are guessed
  range.setValues([vals]);
}

// ---------------------------------------------------------------- helpers
function props_() { return PropertiesService.getScriptProperties(); }
function getJson_(k) { var v = props_().getProperty(k); return v ? JSON.parse(v) : null; }
function setJson_(k, v) { props_().setProperty(k, JSON.stringify(v)); }
function now_() { return Date.now(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function withLock_(fn) {
  var l = LockService.getScriptLock();
  l.waitLock(20000);
  try { return fn(); } finally { l.releaseLock(); }
}
