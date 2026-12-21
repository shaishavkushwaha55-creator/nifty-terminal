/**
 * MAARG — Gatekeeper ("Darbaan"), version 3 (21 Dec 2026).
 *   v3: several users. You (the owner) are the admin. Friends sign up with an invite code you create; each one gets
 *       a separate tab in your spreadsheet with only their own data (their own simulated market, settings, journal).
 *       Master Control (admin only): the list of users, an activity log, sign anyone out, disable an account, reset a
 *       password, invite codes. Nobody can sign the admin out, and wrong-password tries lock only that one account.
 *   v2: live sync between devices: every write is noted in a short change list (CacheService), and "changes" returns
 *       what changed since a time, with the new documents. 2.1: no false reset in the first seconds.
 *
 * What this is: a small program that lives in YOUR Google account (Google Apps Script). The terminal website talks to
 * it. It checks the user ID and password, and only then reads or writes that user's part of the spreadsheet
 * NIFTY_Terminal_Data in your Google Drive. Your own data stays where it always was (the first tab).
 *
 * Deploy it as: Web app · Execute as: Me · Who has access: Anyone.
 * "Anyone" only means the website can reach it. Nothing is returned without a user's password.
 *
 * Security:
 *  - Passwords are never stored. Only a salted, repeated SHA-256 fingerprint is kept (Script Properties, visible only to you).
 *  - 5 wrong tries lock sign-in to that account for 15 minutes (other accounts are not affected).
 *  - Each signed-in device gets a random pass, stored only as a fingerprint.
 *  - Every request is answered from the signed-in user's own tab; a user cannot name another user's data.
 *  - Admin requests are refused unless the device pass belongs to the owner. No request can sign the owner out except
 *    the owner's own devices.
 *  - First setup, and a forgotten owner password, need a setup code that only you can see: run the function `setup`
 *    in this editor and read the code in the Execution log.
 *  - Text written into the activity tab can never become a formula.
 *
 * No Zerodha keys, passwords or other secrets are written into this file.
 */

var SHEET_ID = '1Xm3kLQvrYTLe2Q2t1gkM8jOka0PpS-TAqvjOCtHD88I';  // NIFTY_Terminal_Data (yours, private)
var GATE_VERSION = 3;
var ADMIN_UID = 'admin';          // the owner; their data is the first tab, as before
var CHUNK = 45000;                // a cell holds 50,000 characters
var MAX_COLS = 26;                // A..Z: path, savedAt, then up to 24 pieces (about 1 MB per document)
var MAX_FAILS = 5;
var LOCKOUT_MS = 15 * 60 * 1000;
var SETUP_CODE_MS = 30 * 60 * 1000;
var SESSION_IDLE_MS = 180 * 24 * 60 * 60 * 1000;   // a device unused for 180 days is signed out
var SEEN_EVERY_MS = 6 * 60 * 60 * 1000;
var SESSION_CACHE_S = 21600;      // a device pass is looked up in Properties at most every 6 hours (Google allows 50,000 reads a day)
var LOCK_PATH = 'sync/lock';
var LIVE_PATH = 'sim/live';       // where the market device is, written every 2 s: kept in the cache, not the sheet (v3)
var LOCK_STALE_MS = 3 * 60 * 1000;
var HASH_ROUNDS = 400;
var LOG_MAX = 400;                // live-sync list: entries kept per user
var LOG_TTL = 21600;              // seconds (6 hours, the cache maximum)
var MAX_PLAYERS = 100;
var MAX_DEVICES = 5;              // per player; the owner may have 30
var MAX_INVITES = 50;
var MAX_PLAYER_ROWS = 3000;       // documents per player (drawings count one each): one player cannot fill the spreadsheet
var ACT_TAB = '_activity';
var ACT_MAX = 5000;               // activity rows kept
var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// ---------------------------------------------------------------- run this once from the editor
/** Checks access to your spreadsheet and shows a one-time setup code (valid 30 minutes). */
function setup() {
  var ss = ss_();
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
  migrate_();
  switch (req.op) {
    case 'status': return { ok: true, version: GATE_VERSION, ready: !!getJson_('auth'), signup: signupOpen_() };
    case 'setup': return withLock_(function () { return setupLogin_(req); });
    case 'login': return withLock_(function () { return login_(req); });
    case 'signup': return withLock_(function () { return signup_(req); });
  }
  var s = session_(req.token);
  if (!s) return { ok: false, code: 'signed_out' };
  switch (req.op) {
    case 'whoami': return whoami_(s);
    case 'load': {
      var docs = loadDocs_(s.uid), c = CacheService.getScriptCache();
      if (!c.get('open:' + s.key)) { c.put('open:' + s.key, '1', 600); activity_(s, 'Opened the terminal', s.label); }   // at most every 10 minutes per device
      return { ok: true, docs: docs };
    }
    case 'changes': return changes_(s.uid, Number(req.since), req.seen == null ? null : Number(req.seen));
    case 'put': return withLock_(function () { return putDocs_(s.uid, req.docs || [], String(req.device || '')); });
    case 'remove': return withLock_(function () { return removeDoc_(s.uid, String(req.path || '')); });
    case 'devices': return { ok: true, devices: listSessions_(s) };
    case 'logout': return withLock_(function () { dropSessions_(function (x) { return x.key === s.key; }); activity_(s, 'Signed out', s.label); return { ok: true }; });
    case 'logoutAll': return withLock_(function () { dropSessions_(function (x) { return x.uid === s.uid; }); activity_(s, 'Signed out all devices', ''); return { ok: true }; });
    case 'revoke': return withLock_(function () { return revoke_(s, String(req.session || '')); });
    case 'password': return withLock_(function () { return changePassword_(req, s); });
    case 'profile': return withLock_(function () { return setName_(s, req.name); });
    case 'mpInfo': return mpInfo_(s);
    case 'mpBars': return mpBars_(s);
    case 'mpTick': return mpTick_(s, Number(req.k), Number(req.step), req.ver == null ? -1 : Number(req.ver));
    case 'mpOrder': return mpTrade_(s, 'order', req);
    case 'mpCancel': return mpTrade_(s, 'cancel', req);
    case 'mpExit': return mpTrade_(s, 'exit', req);
  }
  if (typeof req.op === 'string' && req.op.indexOf('admin') === 0) {
    if (s.uid !== ADMIN_UID) return { ok: false, code: 'forbidden' };
    switch (req.op) {
      case 'adminUsers': return { ok: true, users: adminUsers_() };
      case 'adminActivity': return { ok: true, items: readActivity_(req.uid ? String(req.uid) : '', Number(req.limit) || 200) };
      case 'adminSignOut': return withLock_(function () { return adminSignOut_(s, String(req.uid || '')); });
      case 'adminDisable': return withLock_(function () { return adminDisable_(s, String(req.uid || ''), !!req.disabled); });
      case 'adminResetPassword': return withLock_(function () { return adminResetPassword_(s, String(req.uid || '')); });
      case 'adminRename': return withLock_(function () { return adminRename_(s, String(req.uid || ''), req.name); });
      case 'adminInvites': return { ok: true, invites: listInvites_() };
      case 'adminInviteCreate': return withLock_(function () { return createInvite_(s, req); });
      case 'adminInviteRevoke': return withLock_(function () { return revokeInvite_(s, String(req.code || '')); });
      case 'adminMp': { var cf = mpConf_(); return { ok: true, mp: mpPublic_(cf), clock: mpClockNow_(cf), made: mpMade_(cf), standings: cf ? mpStandings_(cf, true) : [] }; }
      case 'adminMpStart': return withLock_(function () { return mpStart_(s, req); });
      case 'adminMpStop': return withLock_(function () { return mpStop_(s); });
    }
  }
  return { ok: false, code: 'bad_request' };
}

/** v2 → v3, once: the owner's signed-in devices move to one property each (the owner stays signed in). */
function migrate_() {
  var c = CacheService.getScriptCache();
  if (c.get('schema') === '3') return;
  if (props_().getProperty('schema') !== '3') withLock_(function () {
    var p = props_();
    if (p.getProperty('schema') === '3') return;
    var legacy = getJson_('sessions'), auth = getJson_('auth');
    if (legacy) {
      var add = {}, lid = auth ? auth.id.toLowerCase() : '';
      for (var k in legacy) add['S:' + k] = JSON.stringify({ uid: ADMIN_UID, lid: lid, sid: legacy[k].sid, label: legacy[k].label, created: legacy[k].created, seen: legacy[k].seen });
      p.setProperties(add);
      p.deleteProperty('sessions');
    }
    p.setProperty('schema', '3');
  });
  c.put('schema', '3', 21600);
}

// ---------------------------------------------------------------- accounts
function validId_(id) { return typeof id === 'string' && /^[A-Za-z0-9._-]{3,32}$/.test(id); }
function validPw_(pw) { return typeof pw === 'string' && pw.length >= 8 && pw.length <= 200; }
/** A display name: 2 to 24 characters, no control characters or < > " `, not starting with = + - @ ' (never a formula). */
function cleanName_(s) {
  if (typeof s !== 'string') return '';
  s = s.replace(/[\u0000-\u001f\u007f<>"`]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 24 || /^[=+\-@']/.test(s)) return '';
  return s;
}

/** Every player record (Script Properties "U:<user id in lower case>"). */
function players_(all) {
  all = all || props_().getProperties();
  var list = [];
  for (var k in all) if (k.indexOf('U:') === 0) { try { var u = JSON.parse(all[k]); u.lid = k.slice(2); list.push(u); } catch (x) { /* skip */ } }
  return list;
}
function owner_() { var a = getJson_('auth'); if (a) { a.uid = ADMIN_UID; a.lid = a.id.toLowerCase(); a.name = a.name || a.id; } return a; }
/** The account behind a user ID typed at sign-in, or null. */
function accountById_(lid) {
  var a = owner_();
  if (a && a.lid === lid) return a;
  var u = getJson_('U:' + lid);
  if (u) u.lid = lid;
  return u;
}
/** The account of a signed-in device. */
function accountOf_(s) { return s.uid === ADMIN_UID ? owner_() : accountById_(s.lid); }
function saveAccount_(acc) {
  var copy = {};
  for (var k in acc) if (k !== 'lid' && !(k === 'uid' && acc.uid === ADMIN_UID)) copy[k] = acc[k];
  if (acc.uid === ADMIN_UID) setJson_('auth', copy); else setJson_('U:' + acc.lid, copy);
}
function nameTaken_(name, exceptUid) {
  var n = name.toLowerCase(), o = owner_();
  if (o && o.uid !== exceptUid && o.name.toLowerCase() === n) return true;
  return players_().some(function (u) { return u.uid !== exceptUid && String(u.name).toLowerCase() === n; });
}

function whoami_(s) {
  var a = accountOf_(s);
  if (!a) return { ok: false, code: 'signed_out' };
  return { ok: true, id: a.id, uid: s.uid, name: a.name || a.id, role: s.uid === ADMIN_UID ? 'admin' : 'player', session: s.sid, version: GATE_VERSION, mustChange: !!a.mustChange };
}

// ---------------------------------------------------------------- sign-in, sign-up
/** Wrong tries are counted per account (in the cache), so nobody can lock another account by guessing at theirs. */
function failKey_(lid) { return 'f:' + sha_('fail|' + lid).slice(0, 24); }
function lockedOut_(lid) { var f = cacheJson_(failKey_(lid)); return f && f.until > now_() ? f.until : 0; }
function failed_(lid, code) {
  var k = failKey_(lid), f = cacheJson_(k) || { n: 0, until: 0 };
  f.n = (f.n || 0) + 1;
  if (f.n >= MAX_FAILS) { f.n = 0; f.until = now_() + LOCKOUT_MS; }
  CacheService.getScriptCache().put(k, JSON.stringify(f), Math.ceil(LOCKOUT_MS / 1000) + 60);
  return f.until > now_() ? { ok: false, code: 'locked', until: f.until } : { ok: false, code: code || 'wrong', left: MAX_FAILS - f.n };
}
function clearFails_(lid) { CacheService.getScriptCache().remove(failKey_(lid)); }

function setupLogin_(req) {
  var until = lockedOut_('@setup');
  if (until) return { ok: false, code: 'locked', until: until };
  var sc = getJson_('setupCode');
  if (!sc || sc.until < now_()) return { ok: false, code: 'no_setup_code' };
  if (String(req.code || '').trim() !== sc.code) return failed_('@setup');
  if (!validId_(req.id)) return { ok: false, code: 'bad_id' };
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  var lid = req.id.toLowerCase();
  if (getJson_('U:' + lid)) return { ok: false, code: 'id_taken' };
  var old = getJson_('auth') || {}, salt = Utilities.getUuid();
  setJson_('auth', { id: req.id, salt: salt, rounds: HASH_ROUNDS, hash: hashPw_(req.password, salt, HASH_ROUNDS), at: now_(), name: old.name || req.id });
  props_().deleteProperty('setupCode');
  clearFails_('@setup'); clearFails_(lid);
  dropSessions_(function (x) { return x.uid === ADMIN_UID; });    // a new owner password signs the owner's old devices out
  var acc = owner_();
  var r = newSession_(acc, req.label);
  activity_({ uid: ADMIN_UID, id: acc.id, name: acc.name, sid: r.session }, old.id ? 'Owner password reset with a setup code' : 'First setup', String(req.label || ''));
  return r;
}

function login_(req) {
  if (!getJson_('auth')) return { ok: false, code: 'not_ready' };
  var lid = typeof req.id === 'string' ? req.id.trim().toLowerCase() : '';
  if (!lid || lid.length > 64) return { ok: false, code: 'wrong', left: MAX_FAILS };
  var until = lockedOut_(lid);
  if (until) return { ok: false, code: 'locked', until: until };
  var acc = accountById_(lid);
  var pw = typeof req.password === 'string' ? req.password : '';
  var pwOk = acc ? same_(hashPw_(pw, acc.salt, acc.rounds), acc.hash) : (hashPw_(pw, 'none', HASH_ROUNDS), false);   // same work either way
  if (!pwOk) {
    var r = failed_(lid);
    if (acc && r.code === 'locked') activity_({ uid: acc.uid, id: acc.id, name: acc.name || acc.id }, '5 wrong passwords: sign-in locked for 15 minutes', String(req.label || ''));
    return r;
  }
  if (acc.disabled) return { ok: false, code: 'disabled' };
  clearFails_(lid);
  var res = newSession_(acc, req.label);
  activity_({ uid: acc.uid, id: acc.id, name: acc.name || acc.id, sid: res.session }, 'Signed in', String(req.label || ''));
  return res;
}

function normCode_(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function showCode_(c) { return c.slice(0, 4) + '-' + c.slice(4); }
function invites_() { return getJson_('invites') || {}; }
function inviteLive_(it) { return it && it.used < it.max && !(it.until && it.until < now_()); }
function signupOpen_() { var inv = invites_(); for (var k in inv) if (inviteLive_(inv[k])) return true; return false; }

function signup_(req) {
  var auth = getJson_('auth');
  if (!auth) return { ok: false, code: 'not_ready' };
  var until = lockedOut_('@signup');
  if (until) return { ok: false, code: 'locked', until: until };
  var code = normCode_(req.invite), inv = invites_(), it = inv[code];
  if (!inviteLive_(it)) return failed_('@signup', 'bad_invite');
  if (!validId_(req.id)) return { ok: false, code: 'bad_id' };
  var lid = req.id.toLowerCase();
  if (lid === auth.id.toLowerCase() || getJson_('U:' + lid)) return { ok: false, code: 'id_taken' };
  var name = cleanName_(req.name);
  if (!name) return { ok: false, code: 'bad_name' };
  if (nameTaken_(name, null)) return { ok: false, code: 'name_taken' };
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  if (players_().length >= MAX_PLAYERS) return { ok: false, code: 'full' };
  var uid = newUid_();
  tab_(uid, true);                                       // the player's own, empty tab
  var salt = Utilities.getUuid();
  var acc = { id: req.id, uid: uid, name: name, salt: salt, rounds: HASH_ROUNDS, hash: hashPw_(req.password, salt, HASH_ROUNDS), at: now_(), created: now_(), invite: code };
  setJson_('U:' + lid, acc);
  it.used = (it.used || 0) + 1; inv[code] = it; setJson_('invites', inv);
  clearFails_('@signup');
  acc.lid = lid;
  var r = newSession_(acc, req.label);
  activity_({ uid: uid, id: acc.id, name: name, sid: r.session }, 'Signed up', 'invite ' + showCode_(code) + (it.note ? ' (' + it.note + ')' : '') + ' · ' + String(req.label || ''));
  return r;
}
function newUid_() {
  var ss = ss_();
  for (;;) { var u = 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 8); if (!ss.getSheetByName('u_' + u)) return u; }
}

function changePassword_(req, s) {
  var acc = accountOf_(s);
  if (!acc) return { ok: false, code: 'signed_out' };
  if (!same_(hashPw_(String(req.old || ''), acc.salt, acc.rounds), acc.hash)) return failed_(acc.lid);
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  acc.salt = Utilities.getUuid(); acc.rounds = HASH_ROUNDS; acc.hash = hashPw_(req.password, acc.salt, HASH_ROUNDS); acc.at = now_();
  delete acc.mustChange;
  saveAccount_(acc);
  dropSessions_(function (x) { return x.uid === s.uid && x.key !== s.key; });   // this user's other devices must sign in again
  activity_(s, 'Changed password', '');
  return { ok: true };
}

function setName_(s, raw) {
  var acc = accountOf_(s), name = cleanName_(raw);
  if (!acc) return { ok: false, code: 'signed_out' };
  if (!name) return { ok: false, code: 'bad_name' };
  if (nameTaken_(name, s.uid)) return { ok: false, code: 'name_taken' };
  var old = acc.name || acc.id;
  acc.name = name; saveAccount_(acc);
  activity_(s, 'Changed name', old + ' → ' + name);
  return { ok: true, name: name };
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

// ---------------------------------------------------------------- device sessions ("S:<fingerprint of the pass>")
function newSession_(acc, label) {
  var token = Utilities.getUuid() + Utilities.getUuid();
  var key = sha_(token), sid = key.replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  var mine = sessions_().filter(function (x) { return x.uid === acc.uid; }).sort(function (a, b) { return a.seen - b.seen; });
  var cap = acc.uid === ADMIN_UID ? 30 : MAX_DEVICES;
  var gone = [];
  while (mine.length >= cap) { var old = mine.shift(); props_().deleteProperty('S:' + old.key); gone.push('s:' + old.key); }
  if (gone.length) CacheService.getScriptCache().removeAll(gone);
  setJson_('S:' + key, { uid: acc.uid, lid: acc.lid, sid: sid, label: String(label || 'Device').slice(0, 60), created: now_(), seen: now_() });
  return { ok: true, token: token, session: sid };
}

function session_(token) {
  if (typeof token !== 'string' || token.length < 40) return null;
  var key = sha_(token), cache = CacheService.getScriptCache(), hit = cache.get('s:' + key);
  if (hit) { try { var h = JSON.parse(hit); if (h && h.uid) { h.key = key; return h; } } catch (x) { /* an older entry: look it up */ } }
  var s = getJson_('S:' + key);
  if (!s) return null;
  if (now_() - s.seen > SESSION_IDLE_MS) { props_().deleteProperty('S:' + key); return null; }
  if (now_() - s.seen > SEEN_EVERY_MS) { s.seen = now_(); setJson_('S:' + key, s); }
  var v = { uid: s.uid, lid: s.lid, sid: s.sid, label: s.label };
  cache.put('s:' + key, JSON.stringify(v), SESSION_CACHE_S);
  v.key = key;
  return v;
}

function sessions_(all) {
  all = all || props_().getProperties();
  var list = [];
  for (var k in all) if (k.indexOf('S:') === 0) { try { var s = JSON.parse(all[k]); s.key = k.slice(2); list.push(s); } catch (x) { /* skip */ } }
  return list;
}

function listSessions_(s) {
  return sessions_().filter(function (x) { return x.uid === s.uid; })
    .map(function (x) { return { session: x.sid, label: x.label, created: x.created, seen: x.seen, current: x.key === s.key }; })
    .sort(function (a, b) { return b.seen - a.seen; });
}

/** Removes every device pass that matches (and its cached copy). */
function dropSessions_(match) {
  var gone = [];
  sessions_().forEach(function (x) { if (match(x)) { props_().deleteProperty('S:' + x.key); gone.push('s:' + x.key); } });
  if (gone.length) CacheService.getScriptCache().removeAll(gone);
  return gone.length;
}

function revoke_(s, sid) {
  var label = '';
  var n = dropSessions_(function (x) { if (x.uid === s.uid && x.sid === sid) { label = x.label; return true; } return false; });   // only your own devices
  if (n) activity_(s, 'Signed out a device', label);
  return { ok: true };
}

// ---------------------------------------------------------------- Master Control (owner only)
function playerByUid_(uid) {
  if (!uid || uid === ADMIN_UID) return null;
  var p = players_().filter(function (u) { return u.uid === uid; });
  return p.length ? p[0] : null;
}

function adminUsers_() {
  var all = props_().getProperties(), sess = sessions_(all), o = owner_(), out = [];
  var accts = (o ? [o] : []).concat(players_(all));
  accts.forEach(function (a) {
    var mine = sess.filter(function (x) { return x.uid === a.uid; });
    out.push({ uid: a.uid, id: a.id, name: a.name || a.id, role: a.uid === ADMIN_UID ? 'admin' : 'player', created: a.created || a.at || 0,
      disabled: !!a.disabled, devices: mine.length, lastSeen: mine.reduce(function (m, x) { return Math.max(m, x.seen || 0); }, 0), mustChange: !!a.mustChange });
  });
  return out;
}

function adminSignOut_(s, uid) {
  if (uid === ADMIN_UID) return { ok: false, code: 'not_owner_target' };
  var p = playerByUid_(uid);
  if (!p) return { ok: false, code: 'not_found' };
  var n = dropSessions_(function (x) { return x.uid === uid; });
  activity_(s, 'Master Control: signed out ' + p.name, n + ' device' + (n === 1 ? '' : 's'));
  activity_({ uid: uid, id: p.id, name: p.name }, 'Signed out by the organizer', n + ' device' + (n === 1 ? '' : 's'));
  return { ok: true, devices: n };
}

function adminDisable_(s, uid, disabled) {
  if (uid === ADMIN_UID) return { ok: false, code: 'not_owner_target' };
  var p = playerByUid_(uid);
  if (!p) return { ok: false, code: 'not_found' };
  if (disabled) p.disabled = true; else delete p.disabled;
  saveAccount_(p);
  var n = disabled ? dropSessions_(function (x) { return x.uid === uid; }) : 0;
  activity_(s, 'Master Control: ' + (disabled ? 'disabled ' : 'enabled ') + p.name, disabled ? n + ' device' + (n === 1 ? '' : 's') + ' signed out' : '');
  return { ok: true };
}

function adminResetPassword_(s, uid) {
  if (uid === ADMIN_UID) return { ok: false, code: 'not_owner_target' };
  var p = playerByUid_(uid);
  if (!p) return { ok: false, code: 'not_found' };
  var temp = '';
  for (var i = 0; i < 10; i++) temp += CODE_CHARS.charAt(parseInt(Utilities.getUuid().slice(0, 2), 16) % CODE_CHARS.length).toLowerCase();
  p.salt = Utilities.getUuid(); p.rounds = HASH_ROUNDS; p.hash = hashPw_(temp, p.salt, HASH_ROUNDS); p.at = now_(); p.mustChange = true;
  saveAccount_(p);
  dropSessions_(function (x) { return x.uid === uid; });
  clearFails_(p.lid);
  activity_(s, 'Master Control: reset the password of ' + p.name, 'all their devices signed out');
  return { ok: true, password: temp };
}

function adminRename_(s, uid, raw) {
  var p = playerByUid_(uid), name = cleanName_(raw);
  if (uid === ADMIN_UID) return { ok: false, code: 'not_owner_target' };
  if (!p) return { ok: false, code: 'not_found' };
  if (!name) return { ok: false, code: 'bad_name' };
  if (nameTaken_(name, uid)) return { ok: false, code: 'name_taken' };
  var old = p.name; p.name = name; saveAccount_(p);
  activity_(s, 'Master Control: renamed ' + old, old + ' → ' + name);
  return { ok: true };
}

function listInvites_() {
  var inv = invites_(), out = [];
  for (var c in inv) out.push({ code: showCode_(c), max: inv[c].max, used: inv[c].used || 0, until: inv[c].until || 0, note: inv[c].note || '', created: inv[c].created || 0, live: inviteLive_(inv[c]) });
  out.sort(function (a, b) { return b.created - a.created; });
  return out;
}

function createInvite_(s, req) {
  var inv = invites_(), max = Math.max(1, Math.min(50, Math.floor(Number(req.max) || 1))), days = Math.max(1, Math.min(30, Math.floor(Number(req.days) || 7)));
  for (var c in inv) if (!inviteLive_(inv[c]) && Object.keys(inv).length >= MAX_INVITES) delete inv[c];     // make room: drop used-up or expired codes
  if (Object.keys(inv).length >= MAX_INVITES) return { ok: false, code: 'too_many_invites' };
  var code = '';
  do { code = ''; for (var i = 0; i < 8; i++) code += CODE_CHARS.charAt(parseInt(Utilities.getUuid().slice(0, 2), 16) % CODE_CHARS.length); } while (inv[code]);
  var note = String(req.note || '').replace(/[\u0000-\u001f\u007f<>"`]/g, '').trim().slice(0, 40);
  inv[code] = { max: max, used: 0, until: now_() + days * 86400000, note: note, created: now_() };
  setJson_('invites', inv);
  activity_(s, 'Master Control: created an invite code', showCode_(code) + ' · ' + max + (max === 1 ? ' use' : ' uses') + ' · ' + days + ' days' + (note ? ' · ' + note : ''));
  return { ok: true, invite: { code: showCode_(code), max: max, used: 0, until: inv[code].until, note: note, created: inv[code].created, live: true } };
}

function revokeInvite_(s, raw) {
  var inv = invites_(), code = normCode_(raw);
  if (!inv[code]) return { ok: false, code: 'not_found' };
  delete inv[code]; setJson_('invites', inv);
  activity_(s, 'Master Control: removed an invite code', showCode_(code));
  return { ok: true };
}

// ---------------------------------------------------------------- Multiplayer market (app 0.21.0)
// One simulated NIFTY for every player, on the real Indian clock (Mon–Fri 09:15–15:30 IST, NSE holidays closed).
// Each trading day's tape (every 3-second step) is made here by the same engine as the terminal's own market, from a
// secret seed that never leaves this script. A player only ever receives the steps that have already happened.
var MP_TAB = '_market';
var MP_MAX_STEPS = 2500;          // steps in one answer (a device that was away catches up over a few answers)

function mpConf_() {
  var c = CacheService.getScriptCache(), hit = c.get('mp:conf');
  if (hit) { try { return JSON.parse(hit).conf; } catch (x) { /* read it again */ } }
  var conf = getJson_('mp');
  c.put('mp:conf', JSON.stringify({ conf: conf }), 21600);
  return conf;
}
function mpSetConf_(conf) { setJson_('mp', conf); CacheService.getScriptCache().put('mp:conf', JSON.stringify({ conf: conf }), 21600); }
/** What players may know about the competition: everything except the seed. */
function mpPublic_(conf) {
  if (!conf) return null;
  return { id: conf.id, name: conf.name || '', start: conf.start, price0: conf.price0, capital: conf.capital, lot: conf.lot, hseed: conf.hseed, on: !!conf.on, created: conf.created };
}
function mpClockNow_(conf) { return conf ? MAARG_MP.mpClock(now_(), conf.start) : null; }

function mpTab_() {
  var ss = ss_(), sh = ss.getSheetByName(MP_TAB);
  if (!sh) { sh = ss.insertSheet(MP_TAB, ss.getNumSheets()); writeRow_(sh, 1, ['path', 'date', 'json'], 3); }
  return sh;
}
/** Day k's tape, or null if it has not been made. */
function mpTape_(conf, k) {
  var key = 'mpt:' + conf.id + ':' + k, c = CacheService.getScriptCache(), hit = c.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (x) { /* read it again */ } }
  var sh = mpTab_(), paths = pathsOf_(sh), r = paths.indexOf('mp/' + conf.id + '/' + k);
  if (r < 1) return null;
  var json = jsonOfRow_(sh.getRange(r + 1, 1, 1, Math.max(3, sh.getLastColumn())).getValues()[0]);
  c.put(key, json, 21600);
  return JSON.parse(json);
}
function mpMade_(conf) { if (!conf) return 0; var n = 0; while (mpTape_(conf, n)) n++; return n; }
/** Makes every missing day up to k, in order (each day starts from the previous day's close). */
function mpEnsure_(conf, k) {
  if (k < 0) return;
  var c = CacheService.getScriptCache(), topKey = 'mp:top:' + conf.id, raw = c.get(topKey);
  if (raw != null && Number(raw) >= k) return;
  withLock_(function () {
    var sh = null;
    for (var d = 0; d <= k; d++) {
      if (mpTape_(conf, d)) continue;
      var prev = d === 0 ? conf.price0 : mpTape_(conf, d - 1).close;
      var t = MAARG_MP.makeDayTape(conf.seed, d, MAARG_MP.dateOfDay(conf.start, d), prev);
      var json = JSON.stringify(t), path = 'mp/' + conf.id + '/' + d;
      sh = sh || mpTab_();
      var paths = pathsOf_(sh), parts = pieces_(json), width = Math.max(3, 2 + parts.length, sh.getLastColumn());
      var vals = [path, t.date].concat(parts); while (vals.length < width) vals.push('');
      writeRow_(sh, paths.length + 1, vals, width);
      c.put('mpt:' + conf.id + ':' + d, json, 21600);
    }
    c.put(topKey, String(k), 21600);
  });
}
/** One-minute candles of a whole (finished) day, kept in the cache. */
function mpDayBars_(conf, k) {
  var key = 'mpb:' + conf.id + ':' + k, c = CacheService.getScriptCache(), hit = c.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (x) { /* make them again */ } }
  var t = mpTape_(conf, k), bars = MAARG_MP.barsOf(t.open, MAARG_MP.decodeSteps(t.open, t.steps));
  c.put(key, JSON.stringify(bars), 21600);
  return bars;
}
/** Everyone's equity (after charges) at the price now, best first; worked out at most every 20 s. Every account is
 *  played up to now first, so a stop that hit while its owner was away counts. */
function mpStandings_(conf, fresh) {
  var c = CacheService.getScriptCache(), key = 'mp:stand:' + conf.id, hit = fresh ? null : c.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (x) { /* again */ } }
  var clock = mpClockNow_(conf), G = mpG_(clock);
  if (G > 0) mpEnsure_(conf, MAARG_MP.kOf(G));
  var list = withLock_(function () {
    var o = owner_(), people = (o ? [o] : []).concat(players_()).filter(function (a) { return !a.disabled; });
    var mk = G > 0 ? mpMk_(conf) : null, out = [];
    if (mk) mk.atG(G);
    people.forEach(function (p) {
      var a = mpAcctLoad_(conf, p.uid), eq = conf.capital, n = 0;
      if (a && mk) { mpAdvance_(conf, a, { uid: p.uid, id: p.id, name: p.name || p.id }, mk, G); mk.atG(G); eq = MAARG_MP.equity(a, mk); n = a.n; }
      out.push({ uid: p.uid, name: p.name || p.id, equity: eq, trades: n });
    });
    out.sort(function (x, y) { return y.equity - x.equity || (x.name < y.name ? -1 : 1); });
    return out;
  });
  c.put(key, JSON.stringify(list), 20);
  return list;
}
function mpBoard_(conf, uid) {
  var list = mpStandings_(conf, false), me = null;
  for (var i = 0; i < list.length; i++) if (list[i].uid === uid) me = { rank: i + 1, equity: list[i].equity };
  return { players: list.length, top: list.slice(0, 3).map(function (x) { return { name: x.name, equity: x.equity }; }), me: me };
}

function mpInfo_(s) {
  var conf = mpConf_();
  if (!conf) return { ok: true, mp: null, version: MAARG_MP.MP_VERSION };
  return { ok: true, mp: mpPublic_(conf), clock: mpClockNow_(conf), board: mpBoard_(conf, s.uid), version: MAARG_MP.MP_VERSION };
}

/** Everything that has happened so far: finished days as candles, and today's finished minutes plus the steps of the
 *  minute in progress. Nothing after this moment. */
function mpBars_(s) {
  var conf = mpConf_();
  if (!conf || !conf.on) return { ok: true, mp: mpPublic_(conf), days: [], today: null };
  var clock = mpClockNow_(conf), open = clock.status === 'open';
  mpEnsure_(conf, clock.k);
  var days = [], lastDone = open ? clock.k - 1 : clock.k;
  for (var d = 0; d <= lastDone; d++) { var t = mpTape_(conf, d); days.push({ k: d, date: t.date, prev: t.prev, open: t.open, bars: mpDayBars_(conf, d) }); }
  var today = null;
  if (open) {
    var tt = mpTape_(conf, clock.k), st = MAARG_MP.decodeSteps(tt.open, tt.steps), whole = clock.step - clock.step % MAARG_MP.SPC;
    today = { k: clock.k, date: tt.date, prev: tt.prev, open: tt.open, bars: MAARG_MP.barsOf(tt.open, st, whole), from: whole,
      steps: MAARG_MP.encodeSteps(tt.open, st, whole, clock.step) };
  }
  return { ok: true, mp: mpPublic_(conf), clock: clock, days: days, today: today, board: mpBoard_(conf, s.uid), acct: mpMine_(conf, s, clock) };
}

/** The steps after (day k, step) up to now. A device behind by a day gets the rest of its day first. */
function mpTick_(s, k, step, ver) {
  var conf = mpConf_();
  if (!conf || !conf.on) return { ok: true, mp: mpPublic_(conf), steps: '' };
  var clock = mpClockNow_(conf);
  var res = { ok: true, clock: clock, board: mpBoard_(conf, s.uid), k: k, from: step, steps: '' };
  var mine = mpMine_(conf, s, clock);
  if (mine && mine.ver !== ver) res.acct = mine;
  if (!(k >= 0) || !(step >= 0) || step > MAARG_MP.DAY_STEPS || k !== Math.floor(k) || step !== Math.floor(step)) return res;
  if (step === MAARG_MP.DAY_STEPS) { k = k + 1; step = 0; res.k = k; res.from = 0; }
  if (k > clock.k) return res;                                    // that day has not started
  var upTo = k < clock.k ? MAARG_MP.DAY_STEPS : clock.step;       // never a step after now
  if (step >= upTo) return res;
  mpEnsure_(conf, k);
  var t = mpTape_(conf, k), st = MAARG_MP.decodeSteps(t.open, t.steps), to = Math.min(upTo, step + MP_MAX_STEPS);
  res.open = t.open; res.date = t.date; res.steps = MAARG_MP.encodeSteps(t.open, st, step, to);
  return res;
}

// ---------------------------------------------------------------- Multiplayer trading (app 0.21.1)
// Each player's paper account lives here: orders are filled by this script at the price of the step now, with the
// terminal's own account code; pending orders and expiry settlement are played step by step whenever the account is
// next looked at (by its owner's device or for the standings), so a stop counts even while its owner is away.
function mpG_(clock) { return Math.max(0, clock.k * MAARG_MP.DAY_STEPS + clock.step); }
function mpMk_(conf) { return new MAARG_MP.MpMarket(conf.tail, conf.start, function (k) { return mpTape_(conf, k); }); }
function mpAcctLoad_(conf, uid) {
  var c = CacheService.getScriptCache(), hit = c.get('mpa:' + conf.id + ':' + uid);
  if (hit) { try { return JSON.parse(hit); } catch (x) { /* read it again */ } }
  var sh = mpTab_(), paths = pathsOf_(sh), r = paths.indexOf('mpa/' + conf.id + '/' + uid);
  if (r < 1) return null;
  var a = JSON.parse(jsonOfRow_(sh.getRange(r + 1, 1, 1, Math.max(3, sh.getLastColumn())).getValues()[0]));
  c.put('mpa:' + conf.id + ':' + uid, JSON.stringify(a), 21600);
  return a;
}
/** The cache always; the sheet when something real changed (an order or a fill). */
function mpAcctSave_(conf, a, durable) {
  var json = JSON.stringify(a);
  CacheService.getScriptCache().put('mpa:' + conf.id + ':' + a.uid, json, 21600);
  if (!durable) return;
  var sh = mpTab_(), paths = pathsOf_(sh), path = 'mpa/' + conf.id + '/' + a.uid, r = paths.indexOf(path);
  if (r < 1) r = paths.length;
  var parts = pieces_(json);
  if (parts.length > MAX_COLS - 2) throw new Error('account too large');
  var width = Math.max(3, 2 + parts.length, sh.getLastColumn()), vals = [path, String(now_())].concat(parts);
  while (vals.length < width) vals.push('');
  writeRow_(sh, r + 1, vals, width);
}
/** Plays an account up to G; saves and notes any fills. Call inside the lock. */
function mpAdvance_(conf, a, who, mk, G) {
  var fills = MAARG_MP.advance(a, mk, G);
  mpAcctSave_(conf, a, fills.length > 0);
  fills.reverse().forEach(function (t) { activity_(who, 'MULTI ' + (t.side > 0 ? 'bought ' : 'sold ') + t.qty / a.lot + (t.qty / a.lot === 1 ? ' lot ' : ' lots ') + t.name + ' at ' + t.px, t.why); });
  return fills;
}
function mpAcctOut_(a) { return { state: a.state, ver: a.ver, lot: a.lot, cash0: a.cash0, dev: a.dev, n: a.n }; }
/** This player's account now (played up to now when it has orders or positions), or null before their first order. */
function mpMine_(conf, s, clock) {
  var a = mpAcctLoad_(conf, s.uid);
  if (!a) return null;
  var st = a.state || {}, busy = (st.orders && st.orders.length) || Object.keys(st.pos || {}).some(function (k) { return st.pos[k].q; });
  var G = mpG_(clock);
  if (busy && G > a.upTo) {
    mpEnsure_(conf, MAARG_MP.kOf(G));
    a = withLock_(function () { var b = mpAcctLoad_(conf, s.uid), mk = mpMk_(conf); mpAdvance_(conf, b, s, mk, G); return b; });
  }
  return mpAcctOut_(a);
}
/** An order, a cancel or an exit, filled by this script at the price of the step now. */
function mpTrade_(s, kind, req) {
  var conf = mpConf_();
  if (!conf || !conf.on) return { ok: false, code: 'mp_off' };
  var clock = mpClockNow_(conf);
  if (kind !== 'cancel' && (clock.status !== 'open' || clock.step < 1)) return { ok: false, code: 'mp_closed' };
  mpEnsure_(conf, Math.max(0, clock.k));
  return withLock_(function () {
    var cl = mpClockNow_(conf), G = mpG_(cl), mk = mpMk_(conf), me = accountOf_(s);
    var a = mpAcctLoad_(conf, s.uid) || MAARG_MP.newMpAccount(s.uid, me ? me.name || me.id : s.uid, conf.lot, conf.capital, G);
    mpAdvance_(conf, a, s, mk, G);
    if (G < 1) return { ok: false, code: 'mp_closed' };
    mk.atG(G);
    var A = MAARG_MP.accountOf(a), msg = null, what = '';
    if (kind === 'cancel') { MAARG_MP.cancelOrder(A, Number(req.id)); what = 'cancelled an order'; }
    else if (kind === 'exit') {
      var key = String(req.key || ''), p = A.pos[key];
      if (!p || !p.q) return { ok: false, code: 'order', message: 'That position is already closed.' };
      what = 'closed ' + mk.iname(p.inst) + ' at market';
      MAARG_MP.closePos(A, mk, key);
    } else {
      var o = req.o || {}, inst = o.inst || {}, type = String(o.type || ''), side = Number(o.side), lots = Math.floor(Number(o.lots));
      if (['FUT', 'CE', 'PE'].indexOf(inst.type) < 0 || [1, -1].indexOf(side) < 0 || ['MKT', 'LMT', 'SL'].indexOf(type) < 0) return { ok: false, code: 'bad_request' };
      var ins = inst.type === 'FUT' ? { type: 'FUT' } : { type: inst.type, K: Math.round(Number(inst.K)), exp: Math.floor(Number(inst.exp)) };
      if (ins.type !== 'FUT') {
        if (!(ins.K > 0) || ins.K % 50 !== 0) return { ok: false, code: 'order', message: 'Choose a strike from the chain.' };
        if (!mk.expiries().some(function (e) { return e.d === ins.exp; })) return { ok: false, code: 'order', message: 'Choose an expiry from the list.' };
      }
      var num = function (v) { var n = Number(v); return v == null || v === '' || !isFinite(n) ? null : n; };
      if (side > 0 && ins.type !== 'FUT' && lots >= 1) {               // option buys use the account's cash, as in the terminal
        var q = mk.quote(ins), px = type === 'LMT' ? (num(o.px) || 0) : type === 'SL' ? (num(o.trig) || q.ask) : q.ask, need = px * lots * a.lot, have = MAARG_MP.available(A);
        if (need > have) return { ok: false, code: 'order', message: 'Not enough balance: this order needs about ₹' + Math.round(need).toLocaleString('en-IN') + ', available ₹' + Math.round(have).toLocaleString('en-IN') + '.' };
      }
      msg = MAARG_MP.place(A, mk, { inst: ins, side: side, lots: lots, type: type, px: num(o.px), trig: num(o.trig), tgt: num(o.tgt), sl: num(o.sl), ulTP: num(o.ulTP), ulSL: num(o.ulSL), src: String(o.src || '').slice(0, 40) });
      if (msg) return { ok: false, code: 'order', message: msg };
      what = (side > 0 ? 'Buy ' : 'Sell ') + lots + (lots === 1 ? ' lot ' : ' lots ') + mk.iname(ins) + (type === 'MKT' ? ' at ' + (A.trades[0] ? A.trades[0].px : '') : ' (' + type + ')');
      a.n = (a.n || 0) + 1;
    }
    a.state = MAARG_MP.stateOf(A); a.ver++; a.dev = String(req.device || '').slice(0, 40);
    mpAcctSave_(conf, a, true);
    CacheService.getScriptCache().remove('mp:stand:' + conf.id);
    activity_(s, 'MULTI ' + what, '');
    return { ok: true, acct: mpAcctOut_(a), clock: cl };
  });
}

function mpStart_(s, req) {
  var old = mpConf_();
  if (old && old.on && !req.replace) return { ok: false, code: 'mp_running' };
  var start = String(req.start || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return { ok: false, code: 'bad_date' };
  start = MAARG_MP.tradingOnOrAfter(start);
  var t = MAARG_MP.istNow(now_());
  if (start < t.key || (start === t.key && t.sec >= 15.5 * 3600)) return { ok: false, code: 'bad_date' };   // its first session must not be over
  var price = Math.round(Number(req.price) || 24000);
  if (price < 1000 || price > 200000) return { ok: false, code: 'bad_price' };
  var name = String(req.name || '').replace(/[\u0000-\u001f\u007f<>"`]/g, '').trim().slice(0, 40);
  var rnd = function () { return parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) >>> 0; };
  var conf = { id: 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 6), seed: rnd() || 1, hseed: (rnd() % 2000000000) + 1, start: start, price0: price,
    capital: 500000, lot: 65, on: true, name: name, created: now_() };
  conf.tail = MAARG_MP.historyTail(conf.hseed, start, price);     // the history's last 120 minutes (option IV looks back 100)
  mpSetConf_(conf);
  activity_(s, 'Master Control: started the Multiplayer market', (name ? name + ' · ' : '') + 'from ' + start + ' at ' + price);
  return { ok: true, mp: mpPublic_(conf), clock: mpClockNow_(conf) };
}
function mpStop_(s) {
  var conf = mpConf_();
  if (!conf) return { ok: false, code: 'not_found' };
  conf.on = false; mpSetConf_(conf);
  activity_(s, 'Master Control: stopped the Multiplayer market', conf.name || conf.id);
  return { ok: true, mp: mpPublic_(conf) };
}

// ---------------------------------------------------------------- activity log (tab "_activity")
/** One row per event. Best effort: a problem here never stops the request itself. */
function activity_(who, event, detail) {
  try {
    var ss = ss_(), sh = ss.getSheetByName(ACT_TAB);
    if (!sh) { sh = ss.insertSheet(ACT_TAB, ss.getNumSheets()); sh.appendRow(['time', 'uid', 'user', 'name', 'event', 'detail', 'device']); }
    var name = who.name;
    if (name == null) { var a = accountOf_(who); name = a ? a.name || a.id : ''; who.id = who.id || (a && a.id) || ''; }
    sh.appendRow([now_(), txt_(who.uid), txt_(who.id || ''), txt_(name), txt_(event), txt_(String(detail || '').slice(0, 200)), txt_(who.sid || '')]);
    var last = sh.getLastRow();
    if (last > ACT_MAX + 500) sh.deleteRows(2, last - 1 - ACT_MAX);
  } catch (x) { /* the log is best effort */ }
}
/** Text that a spreadsheet keeps as text: never a formula, number or date. */
function txt_(v) { return "'" + String(v == null ? '' : v); }
function untxt_(v) { var s = v == null ? '' : String(v); return s.charAt(0) === "'" ? s.slice(1) : s; }

function readActivity_(uid, limit) {
  var sh = ss_().getSheetByName(ACT_TAB);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var want = Math.max(1, Math.min(500, limit)), from = Math.max(2, last - (uid ? 2000 : want) + 1);
  var rows = sh.getRange(from, 1, last - from + 1, 7).getValues(), out = [];
  for (var i = rows.length - 1; i >= 0 && out.length < want; i--) {
    var r = rows[i], u = untxt_(r[1]);
    if (uid && u !== uid) continue;
    out.push({ t: Number(r[0]) || 0, uid: u, id: untxt_(r[2]), name: untxt_(r[3]), event: untxt_(r[4]), detail: untxt_(r[5]), session: untxt_(r[6]) });
  }
  return out;
}

// ---------------------------------------------------------------- documents: one tab per user
// Same layout the terminal has always used: one row per document. A = path, B = saved at, C.. = the document's JSON in pieces.
// The owner's documents are in the first tab (as before); a player's are in the tab "u_<their id>".
function tab_(uid, create) {
  var ss = ss_();
  if (uid === ADMIN_UID) {
    var all = ss.getSheets();
    for (var i = 0; i < all.length; i++) { var n = all[i].getName(); if (n.indexOf('u_') !== 0 && n.charAt(0) !== '_') return all[i]; }
    return all[0];
  }
  var sh = ss.getSheetByName('u_' + uid);
  if (!sh && create) {
    sh = ss.insertSheet('u_' + uid, ss.getNumSheets());
    writeRow_(sh, 1, ['path', 'savedAt', 'json'], 3);
  }
  return sh;
}

function readRows_(sh) {
  var last = sh.getLastRow();
  if (last < 1) return [];
  return sh.getRange(1, 1, last, Math.max(3, sh.getLastColumn())).getValues();
}
/** Column A only: the path of every row (cheap; a save no longer reads every document). */
function pathsOf_(sh) {
  var last = sh.getLastRow();
  if (last < 1) return [];
  return sh.getRange(1, 1, last, 1).getValues().map(function (r) { return typeof r[0] === 'string' ? r[0] : String(r[0] == null ? '' : r[0]); });
}
function jsonOfRow_(row) { return row.slice(2).map(function (v) { return v == null ? '' : String(v); }).join(''); }

function loadDocs_(uid) {
  var sh = tab_(uid, false), docs = [], live = CacheService.getScriptCache().get('live:' + uid);
  if (sh) {
    var rows = readRows_(sh);
    for (var i = 1; i < rows.length; i++) {
      var p = rows[i][0];
      if (typeof p !== 'string' || !p || p.charAt(0) === '_' || (p === LIVE_PATH && live)) continue;
      var json = jsonOfRow_(rows[i]);
      if (json) docs.push({ path: p, json: json });
    }
  }
  if (live) docs.push({ path: LIVE_PATH, json: live });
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

/** Which device runs this user's market (the lock document), from the cache or the sheet. */
function lockOf_(uid, sh, paths) {
  var c = CacheService.getScriptCache(), hit = c.get('lock:' + uid);
  if (hit) { try { return JSON.parse(hit).lock; } catch (x) { /* read it again */ } }
  var lock = null, i = paths.indexOf(LOCK_PATH);
  if (i > 0) { try { lock = JSON.parse(jsonOfRow_(sh.getRange(i + 1, 1, 1, Math.max(3, sh.getLastColumn())).getValues()[0])).data; } catch (x) { lock = null; } }
  c.put('lock:' + uid, JSON.stringify({ lock: lock }), 21600);
  return lock;
}

function putDocs_(uid, docs, device) {
  var sh = tab_(uid, true), paths = pathsOf_(sh), lock = null, lockRead = false, cache = CacheService.getScriptCache();
  if (!paths.length) { writeRow_(sh, 1, ['path', 'savedAt', 'json'], 3); paths = ['path']; }
  for (var d = 0; d < docs.length; d++) {
    var doc = docs[d], path = String(doc && doc.path || '');
    if (!path || path.charAt(0) === '_' || typeof doc.json !== 'string') return { ok: false, code: 'bad_request' };
    // Only the device that runs the market may change the market.
    if (path.indexOf('sim/') === 0) {
      if (!lockRead) { lock = lockOf_(uid, sh, paths); lockRead = true; }
      if (lock && lock.deviceId !== device && now_() - Date.parse(lock.at) < LOCK_STALE_MS) return { ok: false, code: 'not_holder', lock: lock };
    }
    if (path === LIVE_PATH && doc.json.length < 90000) {          // every 2 s while playing: the cache, not the sheet
      cache.put('live:' + uid, doc.json, LOG_TTL);
      logChange_(uid, path, false);
      continue;
    }
    var parts = pieces_(doc.json);
    if (parts.length > MAX_COLS - 2) return { ok: false, code: 'too_large', path: path };
    var r = paths.indexOf(path);
    if (r < 1) { r = paths.indexOf('', 1); if (r < 1) r = paths.length; }       // a free row (left by a removed document) or a new one
    if (uid !== ADMIN_UID && r >= MAX_PLAYER_ROWS) return { ok: false, code: 'too_many_docs' };
    var width = Math.max(3, 2 + parts.length, sh.getLastColumn());
    var vals = [path, String(doc.savedAt || '')].concat(parts);
    while (vals.length < width) vals.push('');
    writeRow_(sh, r + 1, vals, width);
    paths[r] = path;
    if (path === LOCK_PATH) { try { lock = JSON.parse(doc.json).data; lockRead = true; cache.put('lock:' + uid, JSON.stringify({ lock: lock }), 21600); } catch (x) { cache.remove('lock:' + uid); } }
    logChange_(uid, path, false);
  }
  return { ok: true };
}

function removeDoc_(uid, path) {
  var sh = tab_(uid, false), cache = CacheService.getScriptCache();
  if (path === LIVE_PATH) cache.remove('live:' + uid);
  if (path === LOCK_PATH) cache.remove('lock:' + uid);
  if (sh) {
    var paths = pathsOf_(sh), width = Math.max(3, sh.getLastColumn());
    for (var i = 1; i < paths.length; i++) if (paths[i] === path) {
      var blank = []; while (blank.length < width) blank.push('');
      writeRow_(sh, i + 1, blank, width);
    }
  }
  logChange_(uid, path, true);
  return { ok: true };
}

// ---------------------------------------------------------------- live sync: one short change list per user
function logKey_(uid) { return uid === ADMIN_UID ? 'changes' : 'changes:' + uid; }
function readLog_(uid) {
  var raw = CacheService.getScriptCache().get(logKey_(uid));
  try { var log = raw ? JSON.parse(raw) : null; if (log && log.items) return log; } catch (x) { /* start again */ }
  return null;
}
function writeLog_(uid, log) { CacheService.getScriptCache().put(logKey_(uid), JSON.stringify(log), LOG_TTL); }
/** Called inside the write lock after every write or removal. */
function logChange_(uid, path, removed) {
  var log = readLog_(uid) || { start: now_(), items: [] };
  log.items.push({ p: path, t: now_(), r: removed ? 1 : 0 });
  while (log.items.length > LOG_MAX) log.start = log.items.shift().t;
  writeLog_(uid, log);
}
/** What changed after `since` (ms), with the new documents. since < 0: only the server time (a device starting to listen).
 *  reset: the list does not reach back that far (the cache was emptied): load everything again. */
function changes_(uid, since, seen) {
  var t = now_(), log = readLog_(uid);
  if (!log) { log = { start: t, items: [] }; writeLog_(uid, log); }      // a device starts listening: the list starts now
  if (!(since >= 0)) return { ok: true, now: t, items: [] };
  // 'since' is a little earlier than what the device has really seen ('seen', its last answer), as a safety margin.
  // Only when even 'seen' is older than the list (the list was emptied or never reached back that far) can the
  // device have missed something: then it reloads everything (Darbaan 2.1; before, the margin alone caused resets).
  var known = seen != null && seen >= 0 ? seen : since;
  if (known < log.start) return { ok: true, now: t, items: [], reset: true };
  var last = {}, order = [];
  for (var i = 0; i < log.items.length; i++) { var e = log.items[i]; if (e.t > since) { if (!(e.p in last)) order.push(e.p); last[e.p] = e; } }
  if (!order.length) return { ok: true, now: t, items: [] };
  var json = {}, need = order.filter(function (p) { return p !== LIVE_PATH && !last[p].r; });
  if (last[LIVE_PATH] && !last[LIVE_PATH].r) { var lv = CacheService.getScriptCache().get('live:' + uid); if (lv) json[LIVE_PATH] = lv; }
  if (need.length) {
    var sh = tab_(uid, false);
    if (sh) {
      var paths = pathsOf_(sh), width = Math.max(3, sh.getLastColumn());
      need.forEach(function (p) { var r = paths.indexOf(p); if (r > 0) json[p] = jsonOfRow_(sh.getRange(r + 1, 1, 1, width).getValues()[0]); });
    }
  }
  var items = order.filter(function (p) { return !(p === LIVE_PATH && !last[p].r && !json[p]); })      // a live copy the cache lost: the next one comes in 2 s
    .map(function (p) { return json[p] ? { path: p, t: last[p].t, json: json[p] } : { path: p, t: last[p].t, removed: true }; });
  return { ok: true, now: t, items: items };
}

function writeRow_(sh, row, vals, width) {
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), Math.max(50, row - sh.getMaxRows()));
  if (width > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  var range = sh.getRange(row, 1, 1, width);
  range.setNumberFormat('@');          // plain text: no dates, numbers or formulas are guessed
  range.setValues([vals]);
}

// ---------------------------------------------------------------- helpers
var SS_ = null;                   // the spreadsheet, opened once per request
function ss_() { return SS_ || (SS_ = SpreadsheetApp.openById(SHEET_ID)); }
function props_() { return PropertiesService.getScriptProperties(); }
function getJson_(k) { var v = props_().getProperty(k); return v ? JSON.parse(v) : null; }
function setJson_(k, v) { props_().setProperty(k, JSON.stringify(v)); }
function cacheJson_(k) { var v = CacheService.getScriptCache().get(k); try { return v ? JSON.parse(v) : null; } catch (x) { return null; } }
function now_() { return Date.now(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function withLock_(fn) {
  var l = LockService.getScriptLock();
  l.waitLock(20000);
  try { return fn(); } finally { l.releaseLock(); }
}

// ======================================================================================================
// Multiplayer market code (generated from src/core/mp by scripts/build-server.mjs; do not edit here).
// build 247d435e0e3fddc7 from: scripts/build-server.mjs, server/gatekeeper.gs, src/core/calc/charges.ts, src/core/mp/TapeEngine.ts, src/core/mp/fills.ts, src/core/mp/history.ts, src/core/mp/server.ts, src/core/mp/tape.ts, src/core/sim/engine.ts, src/core/sim/history.ts, src/core/sim/lab.ts, src/core/sim/market.ts, src/core/sim/nseHolidays.ts, src/core/sim/paper.ts, src/core/sim/pricing.ts
// ======================================================================================================
var MAARG_MP = (function (exports) {
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    // src/core/sim/engine.ts
    function makeSim(seed, opts) {
        opts = opts || {};
        let rs = seed >>> 0 || 1;
        const rnd = () => {
            rs |= 0;
            rs = rs + 0x6d2b79f5 | 0;
            let t = Math.imul(rs ^ rs >>> 15, 1 | rs);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
        const randn = () => {
            let u = 0, v = 0;
            while (!u)
                u = rnd();
            while (!v)
                v = rnd();
            return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        };
        const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
        const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
        const OWN = [
            "mm",
            "hf",
            "rt",
            "nz",
            "you"
        ];
        const zero = () => S.ctl.smart ? {
            mm: 0,
            hf: 0,
            rt: 0,
            nz: 0,
            you: 0,
            bp: 0
        } : {
            mm: 0,
            hf: 0,
            rt: 0,
            nz: 0,
            you: 0
        };
        const start = opts.start || 24e3;
        const S = {
            SPC: 20,
            dayLen: 375,
            step: 0,
            last: start,
            prevClose: start,
            fair: start,
            hiStep: start,
            loStep: start,
            bids: /* @__PURE__ */ new Map(),
            asks: /* @__PURE__ */ new Map(),
            bidPx: [],
            askPx: [],
            byId: /* @__PURE__ */ new Map(),
            stops: [],
            nid: 1,
            prints: [],
            candles: [],
            cur: null,
            log: [],
            P: {},
            volEW: .8,
            liq: 1,
            liqLow: false,
            iv: .12,
            hf: {
                st: "idle",
                until: 160
            },
            rtPos: [],
            dayN: 0,
            day0: {},
            ctl: {
                fomo: 1,
                mm: 1,
                hfAgg: 1,
                vol: 1,
                hfOn: true
            },
            ended: false,
            hfPnl0: 0,
            flow: 0,
            pending: null,
            you: {
                avg: 0,
                real: 0
            }
        };
        OWN.forEach((o) => S.P[o] = {
            q: 0,
            c: 0
        });
        const pnl = (o) => S.P[o].c + S.P[o].q * S.last;
        const clock = (t) => {
            const m = 555 + t % 375;
            return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
        };
        const log = (k, msg) => {
            const t = S.cur ? S.cur.t : 0;
            S.log.unshift({
                t,
                time: clock(t),
                k,
                msg
            });
            if (S.log.length > 160)
                S.log.pop();
            if (S.cur)
                S.cur.ev.push(k);
        };
        function insPx(arr, p, desc) {
            let lo = 0, hi = arr.length;
            while (lo < hi) {
                const m = lo + hi >> 1;
                if (desc ? arr[m] > p : arr[m] < p)
                    lo = m + 1;
                else
                    hi = m;
            }
            if (arr[lo] !== p)
                arr.splice(lo, 0, p);
        }
        function rmPx(arr, p) {
            const i = arr.indexOf(p);
            if (i >= 0)
                arr.splice(i, 1);
        }
        const bestBid = () => S.bidPx.length ? S.bidPx[0] : null;
        const bestAsk = () => S.askPx.length ? S.askPx[0] : null;
        function rest(o) {
            const book = o.s > 0 ? S.bids : S.asks;
            if (!book.has(o.p)) {
                book.set(o.p, []);
                insPx(o.s > 0 ? S.bidPx : S.askPx, o.p, o.s > 0);
            }
            book.get(o.p).push(o);
            S.byId.set(o.id, o);
        }
        function cancel(id) {
            const o = S.byId.get(id);
            if (!o)
                return;
            const book = o.s > 0 ? S.bids : S.asks, q = book.get(o.p);
            if (q) {
                const i = q.indexOf(o);
                if (i >= 0)
                    q.splice(i, 1);
                if (!q.length) {
                    book.delete(o.p);
                    rmPx(o.s > 0 ? S.bidPx : S.askPx, o.p);
                }
            }
            S.byId.delete(id);
        }
        function cancelWhere(fn) {
            const ids = [];
            S.byId.forEach((o) => {
                if (fn(o))
                    ids.push(o.id);
            });
            ids.forEach(cancel);
        }
        function trade(px, f, s, taker, maker, fromStop) {
            S.last = px;
            const c = S.cur;
            if (px > S.hiStep)
                S.hiStep = px;
            if (px < S.loStep)
                S.loStep = px;
            c.h = Math.max(c.h, px);
            c.l = Math.min(c.l, px);
            c.c = px;
            c.v += f;
            const b = c.fp[px] || (c.fp[px] = [0, 0]);
            b[s > 0 ? 0 : 1] += f;
            c.agg[taker] = (c.agg[taker] || 0) + f;
            c.pas[maker] = (c.pas[maker] || 0) + f;
            if (fromStop)
                c.stopV += f;
            if (s > 0)
                c.buyV += f;
            else
                c.sellV += f;
            if (taker !== "mm")
                S.flow += s * f * .1;
            const buyer = s > 0 ? taker : maker, seller = s > 0 ? maker : taker;
            if (buyer === "you" || seller === "you") {
                if (buyer !== seller)
                    youFill(buyer === "you" ? 1 : -1, f, px);
            }
            S.P[buyer].q += f;
            S.P[buyer].c -= f * px;
            S.P[seller].q -= f;
            S.P[seller].c += f * px;
            const pr = S.prints[S.prints.length - 1];
            if (pr && pr.px === px && pr.s === s && pr.o === taker && pr.t === S.step && pr.st === fromStop)
                pr.f += f;
            else {
                S.prints.push({
                    px,
                    f,
                    s,
                    o: taker,
                    m: maker,
                    st: fromStop,
                    t: S.step,
                    time: clock(c.t)
                });
                if (S.prints.length > 60)
                    S.prints.shift();
            }
        }
        function youFill(d, f, px) {
            const Y = S.you, q = S.P.you.q;
            if (q === 0 || Math.sign(q) === d)
                Y.avg = (Y.avg * Math.abs(q) + px * f) / (Math.abs(q) + f);
            else {
                const close = Math.min(f, Math.abs(q));
                Y.real += (px - Y.avg) * close * Math.sign(q);
                if (f > Math.abs(q))
                    Y.avg = px;
            }
        }
        function take(owner, s, q, lim, fromStop) {
            let rem = q;
            const book = s > 0 ? S.asks : S.bids, pxs = s > 0 ? S.askPx : S.bidPx;
            while (rem > 0 && pxs.length) {
                const px = pxs[0];
                if (lim != null && (s > 0 ? px > lim : px < lim))
                    break;
                const qu = book.get(px);
                while (rem > 0 && qu.length) {
                    const r = qu[0], f = Math.min(rem, r.q);
                    trade(px, f, s, owner, r.o, fromStop);
                    r.q -= f;
                    rem -= f;
                    if (r.q === 0) {
                        qu.shift();
                        S.byId.delete(r.id);
                    }
                }
                if (!qu.length) {
                    book.delete(px);
                    pxs.shift();
                }
            }
            return rem;
        }
        function runStops() {
            let guard = 0, cq = 0, first = null;
            while (guard++ < 300) {
                const L = S.last;
                const i = S.stops.findIndex((st) => st.s > 0 ? L >= st.trig : L <= st.trig);
                if (i < 0)
                    break;
                const st = S.stops.splice(i, 1)[0];
                if (first == null)
                    first = st.trig;
                const H = S.hf;
                if ((H.st === "push" || H.st === "absorb") && st.o !== "hf" && st.s === H.dir) {
                    const px = S.last + st.s, opp = st.s < 0 ? bestAsk() : bestBid();
                    if (opp == null || (st.s < 0 ? px < opp : px > opp))
                        rest({
                            id: S.nid++,
                            o: "hf",
                            s: -st.s,
                            p: px,
                            q: Math.max(1, st.q)
                        });
                }
                take(st.o, st.s, st.q, null, true);
                cq += st.q;
                if (st.cb)
                    st.cb(st);
            }
            if (cq >= 60)
                log("cascade", `${cq} lots of stop orders triggered near ${fmt(first)}, turned into market orders and ate through the book; price reached ${fmt(S.last)}`);
        }
        const fmt = (p) => Math.round(p).toLocaleString("en-IN");
        function market(owner, s, q) {
            if (q <= 0)
                return 0;
            const r = take(owner, s, q, null, false);
            runStops();
            return r;
        }
        function limit(owner, s, p, q, extra, postOnly) {
            p = Math.round(p);
            if (q <= 0)
                return null;
            if (postOnly) {
                const opp = s > 0 ? bestAsk() : bestBid();
                if (opp != null && (s > 0 ? p >= opp : p <= opp))
                    return null;
            }
            const rem = take(owner, s, q, p, false);
            let id = null;
            if (rem > 0) {
                id = S.nid++;
                rest(Object.assign({
                    id,
                    o: owner,
                    s,
                    p,
                    q: rem
                }, extra || {}));
            }
            if (rem < q)
                runStops();
            return id;
        }
        function addStop(owner, s, trig, q, extra) {
            const st = Object.assign({
                id: S.nid++,
                o: owner,
                s,
                trig: Math.round(trig),
                q
            }, extra || {});
            S.stops.push(st);
            return st.id;
        }
        function cancelStop(id) {
            const i = S.stops.findIndex((s) => s.id === id);
            if (i >= 0)
                S.stops.splice(i, 1);
        }
        function newCandle() {
            const t = S.candles.length;
            S.cur = {
                t,
                m: t % 375,
                day: S.dayN,
                time: clock(t),
                o: S.last,
                h: S.last,
                l: S.last,
                c: S.last,
                v: 0,
                buyV: 0,
                sellV: 0,
                fp: {},
                agg: zero(),
                pas: zero(),
                stopV: 0,
                ev: []
            };
            S.candles.push(S.cur);
        }
        const done = (k) => S.candles.slice(Math.max(0, S.candles.length - 1 - k), S.candles.length - 1);
        function swing(k) {
            const cs = S.candles.slice(-k);
            let h = -1e400, l = 1e400;
            cs.forEach((c) => {
                h = Math.max(h, c.h);
                l = Math.min(l, c.l);
            });
            return {
                h,
                l
            };
        }
        function momentum() {
            const cs = done(4);
            if (cs.length < 2)
                return 0;
            return clamp((cs[cs.length - 1].c - cs[0].o) / 22, -1, 1);
        }
        function mmStep() {
            cancelWhere((o) => o.o === "mm");
            const inv = S.P.mm.q;
            const liq = clamp((1.55 - S.volEW * .5) * S.ctl.mm, .15, 2.2);
            if (liq < .6 && !S.liqLow) {
                S.liqLow = true;
                if (S.candles.length - (S.liqT || -99) > 12) {
                    S.liqT = S.candles.length;
                    log("liq", `Volatility rose, so the market maker thinned its quotes and widened the spread. The book is thin: even small orders move the price now`);
                }
            }
            if (liq > .85)
                S.liqLow = false;
            S.liq = liq;
            const half = S.volEW / S.ctl.mm < 1.1 ? 0 : Math.round(S.volEW * .7 / S.ctl.mm);
            const center = S.last - inv * .025 + clamp(S.flow * .12, -3, 3) + clamp((S.fair - S.last) * .9, -6, 6);
            const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half;
            const bf = inv > 320 ? .15 : inv > 160 ? .5 : 1, af = inv < -320 ? .15 : inv < -160 ? .5 : 1;
            for (let i = 0; i < 14; i++) {
                const base = (5 + 2.6 * i) * liq;
                limit("mm", 1, b0 - i, Math.max(1, Math.round(base * bf * (.8 + rnd() * .4))), null, true);
                limit("mm", -1, a0 + i, Math.max(1, Math.round(base * af * (.8 + rnd() * .4))), null, true);
            }
        }
        function nzStep() {
            cancelWhere((o) => o.o === "nz" && o.exp <= S.step);
            for (let k = 0; k < 3; k++)
                if (rnd() < .27) {
                    const pb = .5 + clamp((S.fair - S.last) / 30, -1, 1) * .2;
                    market("nz", rnd() < pb ? 1 : -1, ri(1, 7));
                }
            if (rnd() < .5) {
                const s = rnd() < .5 ? 1 : -1;
                limit("nz", s, S.last - s * ri(1, 9), ri(2, 14), { exp: S.step + ri(5, 40) });
            }
        }
        function rtCandleStart() {
            S.stops = S.stops.filter((st) => st.kind !== "brk");
            if (S.candles.length < 6)
                return;
            const sw = swing(rnd() < .5 ? 12 : 30);
            if (rnd() < .75) {
                const n = ri(2, 4);
                for (let i = 0; i < n; i++)
                    addStop("rt", 1, sw.h + ri(1, 3), ri(4, 12), {
                        kind: "brk",
                        cb: rtBreakout
                    });
            }
            if (rnd() < .75) {
                const n = ri(2, 4);
                for (let i = 0; i < n; i++)
                    addStop("rt", -1, sw.l - ri(1, 3), ri(4, 12), {
                        kind: "brk",
                        cb: rtBreakout
                    });
            }
        }
        function rtOpen(s, q, slTrig) {
            const pos = {
                s,
                q,
                open: true,
                tp: S.last + s * ri(10, 28),
                exp: S.step + ri(60, 260)
            };
            pos.sl = addStop("rt", -s, slTrig, q, {
                kind: "sl",
                cb: () => {
                    pos.open = false;
                }
            });
            S.rtPos.push(pos);
        }
        function rtBreakout(st) {
            rtOpen(st.s, st.q, st.trig - st.s * ri(9, 14));
        }
        function rtStep() {
            const mom = momentum();
            if (rnd() < (.05 + .06 * Math.abs(mom)) * S.ctl.fomo) {
                const s = rnd() < .5 + clamp(.32 * mom * Math.min(1.6, S.ctl.fomo), -.45, .45) ? 1 : -1, q = ri(2, 8);
                market("rt", s, q);
                const sw = swing(ri(4, 14));
                let trig = s > 0 ? sw.l - ri(1, 3) : sw.h + ri(1, 3);
                if (rnd() < .5) {
                    const r = s > 0 ? Math.floor(S.last / 50) * 50 : Math.ceil(S.last / 50) * 50;
                    if (Math.abs(S.last - r) <= 30)
                        trig = r - s * ri(1, 2);
                }
                trig = s > 0 ? Math.min(trig, S.last - 3) : Math.max(trig, S.last + 3);
                rtOpen(s, q, trig);
            }
            for (const p of S.rtPos) {
                if (!p.open)
                    continue;
                if ((p.s > 0 ? S.last >= p.tp : S.last <= p.tp) || S.step >= p.exp) {
                    p.open = false;
                    cancelStop(p.sl);
                    market("rt", -p.s, p.q);
                }
            }
            if (S.rtPos.length > 300)
                S.rtPos = S.rtPos.filter((p) => p.open);
        }
        function clusters(range) {
            const L = S.last, bands = {};
            S.stops.forEach((st) => {
                if (st.o !== "rt" || Math.abs(st.trig - L) > range || Math.abs(st.trig - L) < 4)
                    return;
                const side = st.trig < L ? -1 : 1;
                if (side < 0 && st.s > 0 || side > 0 && st.s < 0)
                    return;
                const k = side * Math.floor(Math.abs(st.trig - L) / 6);
                const b = bands[k] || (bands[k] = {
                    side,
                    q: 0,
                    ext: st.trig
                });
                b.q += st.q;
                b.ext = side < 0 ? Math.min(b.ext, st.trig) : Math.max(b.ext, st.trig);
            });
            let best = null;
            Object.values(bands).forEach((b) => {
                if (!best || b.q > best.q)
                    best = b;
            });
            return best;
        }
        function hfLevels() {
            const L = S.last, out = [], sw = swing(12), sw2 = swing(30), recent = S.candles.slice(-30);
            const add = (p, side, why) => {
                p = Math.round(p);
                const d = Math.abs(p - L);
                if (d >= 4 && d <= 40 && (side < 0 ? p < L : p > L) && !out.some((o) => o.p === p))
                    out.push({
                        p,
                        side,
                        why
                    });
            };
            add(sw.l - 2, -1, "low of the last 12 minutes");
            add(sw.h + 2, 1, "high of the last 12 minutes");
            add(sw2.l - 2, -1, "low of the last 30 minutes");
            add(sw2.h + 2, 1, "high of the last 30 minutes");
            add(Math.floor(L / 50) * 50 - 2, -1, "round number");
            add(Math.ceil(L / 50) * 50 + 2, 1, "round number");
            out.forEach((o) => {
                const lvl = o.p + o.side * 2;
                o.score = recent.filter((c) => Math.abs((o.side < 0 ? c.l : c.h) - lvl) <= 3).length + (o.why === "round number" ? 2 : 0);
            });
            return out.sort((a, b) => b.score - a.score);
        }
        function startHunt(dir, target, why, forced) {
            S.hf = {
                st: "push",
                dir,
                target,
                spent: 0,
                budget: 260 * S.ctl.hfAgg
            };
            S.hfPnl0 = pnl("hf");
            log("push", `Hedge fund${forced ? " (on your command)" : ""}: expects retail stop-losses ${dir < 0 ? "below" : "above"} ${fmt(target)} (${why}). Stops are not visible, so the guess comes from obvious levels. Starts aggressive ${dir < 0 ? "selling" : "buying"} to push the price there`);
        }
        function newDay() {
            var _a, _b;
            S.dayN++;
            S.prevClose = S.last;
            let g = randn() * .0045 * S.last;
            if (rnd() < .1)
                g += (rnd() < .5 ? -1 : 1) * ri(60, 150);
            g = Math.round(g);
            S.fair += g;
            cancelWhere(() => true);
            S.stops = S.stops.filter((st) => st.kind === "sl");
            if (S.hf.st !== "idle")
                S.hf = {
                    st: "exit",
                    exitBy: S.step + 10
                };
            S.last = Math.round(S.fair);
            [
                "mm",
                "hf",
                "rt",
                "nz"
            ].forEach((o) => S.day0[o] = pnl(o));
            log("open", `New trading day. The pre-open auction opened the market ${g >= 0 ? "gap up" : "gap down"} by ${Math.abs(g)} pts (${fmt(S.prevClose)} → ${fmt(S.last)}). Stop-losses left overnight can trigger now`);
            if (S.ctl.smart && ((_a = S.ctl.bp) !== null && _a !== void 0 ? _a : 1) > 0 && (!S.bp || S.bp.st !== "work") && rnd() < .25 * Math.min(2, (_b = S.ctl.bp) !== null && _b !== void 0 ? _b : 1))
                startProgram(rnd() < .6 ? g >= 0 ? 1 : -1 : -(g >= 0 ? 1 : -1), true, false);
        }
        function cmd(name, a) {
            const H = S.hf;
            if (name === "hunt") {
                if (H.st !== "idle")
                    return "The hedge fund is busy with another move. Wait a little, or make it exit first.";
                const lv = hfLevels().filter((l) => l.side === a);
                if (lv.length)
                    startHunt(a, lv[0].p, lv[0].why, true);
                else
                    startHunt(a, Math.round(S.last + a * 12), "no obvious level, 12 pts away", true);
                return null;
            }
            if (name === "ice") {
                if (H.st !== "idle")
                    return "The hedge fund is busy with another move.";
                const px = Math.round(S.last - a * ri(1, 3));
                S.hf = {
                    st: "ice",
                    dir: -a,
                    px,
                    q0: 0,
                    until: S.step + ri(80, 120)
                };
                S.hfPnl0 = pnl("hf");
                log("ice", `Hedge fund (on your command): a hidden large ${a > 0 ? "BUY" : "SELL"} iceberg at ${fmt(px)}. Only 40 lots show in the book; it refills as soon as it fills`);
                return null;
            }
            if (name === "newsNow") {
                const j = a * ri(25, 45);
                S.fair += j;
                log("news", `Breaking news: fair value shifts ${j > 0 ? "up" : "down"} (~${Math.abs(j)} pts). The market maker moves its quotes at once and informed traders hit with market orders`);
                return null;
            }
            if (name === "leak") {
                if (S.pending)
                    return "A news item is already on its way.";
                S.pending = {
                    at: S.step + ri(80, 110),
                    j: a * ri(25, 45)
                };
                if (H.st === "idle")
                    H.until = 0;
                log("leak", `Only the hedge fund knows: ${a > 0 ? "good" : "bad"} news is coming in about 4–5 minutes. Watch how it builds a position before that`);
                return null;
            }
            if (name === "exit") {
                if (H.st === "idle")
                    return "The hedge fund is already flat.";
                cancelWhere((o) => o.o === "hf");
                S.hf = {
                    st: "exit",
                    exitBy: S.step + 5
                };
                log("exit", "Hedge fund (on your command): drops everything and exits");
                return null;
            }
            if (name === "bigNews") {
                bigNews(a, true);
                return null;
            }
            if (name === "flash") {
                flash(a, true);
                return null;
            }
            if (name === "bpProgram") {
                if (S.bp && S.bp.st === "work")
                    return "The Big Player is already working a program.";
                startProgram(a, false, true);
                return null;
            }
            return "unknown";
        }
        const tod = (m) => .75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp(-(375 - m) / 40);
        function hfStep() {
            const H = S.hf, q = S.P.hf.q;
            if (H.st === "idle") {
                if (S.step < H.until || !S.ctl.hfOn)
                    return;
                const edge = S.fair - S.last, pn = S.pending;
                if (pn && pn.at - S.step > 35) {
                    const dir = pn.j > 0 ? -1 : 1;
                    const px = Math.round(S.last + dir * ri(1, 3));
                    S.hf = {
                        st: "ice",
                        dir,
                        px,
                        q0: 0,
                        until: pn.at - 4,
                        newsAt: pn.at
                    };
                    S.hfPnl0 = pnl("hf");
                    log("ice", `The hedge fund knows something is coming. A hidden large ${dir < 0 ? "BUY" : "SELL"} order (iceberg) at ${fmt(px)}: only 40 lots show and it refills as it fills. The price ${dir < 0 ? "cannot fall" : "cannot rise"}: absorption`);
                    return;
                }
                const lv = hfLevels().find((l) => l.score >= 4 && Math.abs(l.p - S.last) <= 22 && Math.sign(edge) === -l.side && Math.abs(edge) >= 3);
                if (lv && rnd() < .3 * Math.min(2, S.ctl.hfAgg)) {
                    startHunt(lv.side, lv.p, lv.why, false);
                    return;
                }
                H.until = S.step + Math.round(ri(50, 110) / S.ctl.hfAgg);
                return;
            }
            if (H.st === "push") {
                const sz = Math.round((ri(5, 10) + Math.floor(H.spent / 80)) * S.ctl.hfAgg);
                market("hf", H.dir, sz);
                H.spent = H.spent + sz;
                if (!H.pre && Math.abs(S.last - H.target) <= 4) {
                    H.pre = true;
                    const per = Math.ceil((H.spent + 60) / 3);
                    for (let k = 1; k <= 3; k++)
                        limit("hf", -H.dir, H.target + H.dir * k, per);
                    log("trap", `The hedge fund quietly placed large ${H.dir < 0 ? "BUY" : "SELL"} limit orders just ${H.dir < 0 ? "below" : "above"} the stops (${fmt(H.target + H.dir)} to ${fmt(H.target + H.dir * 3)}). When the stops trigger, their orders fill straight into the hedge fund`);
                }
                if (H.dir < 0 ? S.last <= H.target - 1 : S.last >= H.target + 1) {
                    H.st = "absorb";
                    H.px = S.last;
                    H.q0 = q;
                    H.until = S.step + ri(20, 34);
                    log("absorb", `Stop-losses triggered. Retail panic ${H.dir < 0 ? "sell" : "buy"} orders are filling into the hedge fund's resting orders (absorption). This makes the long ${H.dir < 0 ? "lower" : "upper"} wick`);
                }
                else if (H.spent > H.budget) {
                    cancelWhere((o) => o.o === "hf");
                    H.st = "exit";
                    H.exitBy = S.step + 20;
                    log("exit", "Hedge fund: the push failed and did not reach the stops. Cutting the position");
                }
                return;
            }
            if (H.st === "absorb" || H.st === "ice") {
                const s = -H.dir;
                if (H.st === "ice") {
                    cancelWhere((o) => o.o === "hf");
                    limit("hf", s, H.px, 40);
                }
                else if (q * s < 30) {
                    cancelWhere((o) => o.o === "hf" && o.tag === "abs");
                    limit("hf", s, S.last + H.dir, 30, { tag: "abs" });
                }
                const net = (q - (H.q0 || 0)) * s;
                if (S.step >= H.until || net >= 360) {
                    cancelWhere((o) => o.o === "hf");
                    if (q * s < 15 && (H.newsAt || (S.fair - S.last) * s < 2)) {
                        H.st = "exit";
                        H.exitBy = S.step + 30;
                        log("exit", "Hedge fund: the absorption did not fill enough, closing the small position");
                        return;
                    }
                    H.st = "markup";
                    H.px = S.last;
                    H.until = H.newsAt ? H.newsAt + ri(12, 30) : S.step + ri(50, 100);
                    log("markup", `The hedge fund now holds ${Math.abs(q)} lots ${s > 0 ? "long" : "short"}, filled cheaply. Now it waits: the market maker will pull the price back toward fair value and retail will ${s > 0 ? "buy" : "sell"} the breakout`);
                }
                return;
            }
            if (H.st === "markup") {
                const s = -H.dir;
                if (q * s < 40)
                    market("hf", s, ri(6, 12));
                else if (rnd() < .2)
                    market("hf", s, ri(2, 5));
                if (H.newsAt ? S.step >= H.until : (S.last - S.fair) * s >= -1 || (S.last - H.px) * s >= 30 || S.step >= H.until) {
                    H.st = "exit";
                    H.exitBy = S.step + ri(60, 100);
                    log("exit", `Hedge fund: the price came back. It is quietly exiting by ${s > 0 ? "selling into the asks above" : "buying from the bids below"}, handing its position to retail FOMO orders`);
                }
                return;
            }
            if (H.st === "exit") {
                cancelWhere((o) => o.o === "hf");
                if (Math.abs(q) <= 6) {
                    if (q)
                        market("hf", -Math.sign(q), Math.abs(q));
                    const made = pnl("hf") - S.hfPnl0;
                    log("flat", `Hedge fund flat. P&L of this round ≈ ${made >= 0 ? "+" : ""}${fmt(made)} points×lots`);
                    S.hf = {
                        st: "idle",
                        until: S.step + Math.round(ri(60, 160) / S.ctl.hfAgg)
                    };
                    return;
                }
                const s = -Math.sign(q);
                if (S.step >= (H.exitBy || 0)) {
                    market("hf", s, Math.min(Math.abs(q), ri(6, 12)));
                    return;
                }
                limit("hf", s, s < 0 ? Math.max(bestAsk() || S.last + 1, Math.round(S.fair)) : Math.min(bestBid() || S.last - 1, Math.round(S.fair)), Math.min(Math.abs(q), 30));
            }
        }
        const DAY_STEPS = () => S.SPC * S.dayLen;
        const sgn = () => rnd() < .5 ? -1 : 1;
        /** Big Player: an institution working a large order over 30–120 minutes (VWAP-style), toward value with some
        *  trend following. Its buying or selling moves fair value a little (permanent impact), which makes trends. */
        function startProgram(dir, fast, forced) {
            var _a;
            const k = Math.max(.2, (_a = S.ctl.bp) !== null && _a !== void 0 ? _a : 1);
            const total = Math.round(ri(900, 2600) * k * (fast ? .6 : 1));
            const mins = fast ? ri(12, 30) : ri(40, 120), dur = mins * S.SPC;
            if (!S.P.bp)
                S.P.bp = {
                    q: 0,
                    c: 0
                };
            S.bp = {
                st: "work",
                until: 0,
                dir,
                total,
                start: S.step,
                end: S.step + dur,
                every: Math.max(1, Math.round(dur / (total / 7))),
                next: S.step,
                q0: S.P.bp.q,
                lastQ: S.P.bp.q,
                px0: S.last
            };
            log("bp", `Big Player${forced ? " (on your command)" : ""}: starts a ${dir > 0 ? "BUY" : "SELL"} program of about ${total} lots over ~${mins} minutes, in small slices (VWAP-style)${fast ? " right at the open" : ""}`);
        }
        function bpStep() {
            var _a, _b, _c, _d, _e;
            const k = (_a = S.ctl.bp) !== null && _a !== void 0 ? _a : 1;
            if (!S.P.bp)
                S.P.bp = {
                    q: 0,
                    c: 0
                };
            const B = S.bp || (S.bp = {
                st: "idle",
                until: S.step + ri(300, 1500)
            });
            if (B.st === "idle") {
                if (k <= 0 || S.step < B.until)
                    return;
                const cs = S.candles.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1].c - cs[0].o : 0;
                startProgram((S.fair - S.last) * .8 + trend * .1 + randn() * 12 >= 0 ? 1 : -1, false, false);
                return;
            }
            const dir = B.dir, q = S.P.bp.q;
            const filledNow = (q - B.lastQ) * dir;
            B.lastQ = q;
            if (filledNow > 0)
                S.fair += dir * filledNow * .035;
            const done = (q - B.q0) * dir, total = B.total;
            if (done >= total || S.step > B.end + 600 || k <= 0) {
                cancelWhere((o) => o.o === "bp");
                log("bpdone", `Big Player: ${dir > 0 ? "BUY" : "SELL"} program finished (${Math.max(0, done)} of ${total} lots)`);
                S.bp = {
                    st: "idle",
                    until: S.step + Math.round(ri(1500, 4500) / Math.max(.2, k))
                };
                return;
            }
            if (S.step < B.next)
                return;
            B.next = S.step + B.every + ri(-1, 2);
            const span = B.end - B.start, plan = total * Math.min(1, (S.step - B.start) / span);
            const child = Math.min(total - done, ri(4, 10)), ran = (S.last - B.px0) * dir;
            cancelWhere((o) => o.o === "bp");
            if (ran > 90 && done > plan * .6)
                limit("bp", dir, dir > 0 ? ((_b = bestBid()) !== null && _b !== void 0 ? _b : S.last - 1) - 1 : ((_c = bestAsk()) !== null && _c !== void 0 ? _c : S.last + 1) + 1, child);
            else if (done < plan * .85 || rnd() < .3)
                market("bp", dir, child);
            else
                limit("bp", dir, dir > 0 ? (_d = bestBid()) !== null && _d !== void 0 ? _d : S.last - 1 : (_e = bestAsk()) !== null && _e !== void 0 ? _e : S.last + 1, child);
        }
        /** A sudden move: a stop cascade toward the biggest stop cluster, or a large block sweeping the book. */
        function flash(dir, forced) {
            const cl = clusters(45);
            if (cl && S.hf.st === "idle" && S.ctl.hfOn && (!dir || cl.side === dir)) {
                startHunt(cl.side, cl.ext, "flash move toward the biggest stop cluster", forced);
                S.hf.budget = S.hf.budget * 2.5;
                log("flash", `Flash move: a large player drives the price ${cl.side > 0 ? "up" : "down"} into ${cl.q} lots of stops near ${fmt(cl.ext)}`);
                return;
            }
            const d = dir || sgn(), q = ri(60, 140);
            if (!S.P.bp)
                S.P.bp = {
                    q: 0,
                    c: 0
                };
            market("bp", d, q);
            log("flash", `Flash move${forced ? " (on your command)" : ""}: a ${q}-lot block ${d > 0 ? "buy" : "sell"} sweeps the book; price reaches ${fmt(S.last)}`);
        }
        /** Event frequencies (model estimates, not measured NIFTY data): minor news about 1.5 a day, big news about once
        *  every 12 trading days (40 % of it leaks to the hedge fund first), flash moves about once every 8 trading days. */
        function eventsStep() {
            var _a, _b;
            const nf = (_a = S.ctl.news) !== null && _a !== void 0 ? _a : 1, ef = (_b = S.ctl.events) !== null && _b !== void 0 ? _b : 1, D = DAY_STEPS();
            if (nf > 0 && rnd() < nf * 1.5 / D) {
                const j = sgn() * ri(8, 22);
                S.fair += j;
                log("news", `Minor news: fair value shifts ${j > 0 ? "up" : "down"} about ${Math.abs(j)} pts`);
            }
            if (nf > 0 && !S.pending && rnd() < nf / (12 * D))
                bigNews(sgn(), false);
            if (ef > 0 && rnd() < ef / (8 * D))
                flash(0, false);
        }
        function bigNews(dir, forced) {
            const j = dir * ri(90, 190);
            if (!forced && S.ctl.hfOn && rnd() < .4) {
                S.pending = {
                    at: S.step + ri(80, 130),
                    j
                };
                if (S.hf.st === "idle")
                    S.hf.until = 0;
                log("leak", `Only the hedge fund knows: big ${j > 0 ? "good" : "bad"} news is coming in about 4–6 minutes`);
                return;
            }
            S.fair += j;
            log("bignews", `Big news${forced ? " (on your command)" : ""}: fair value jumps ${j > 0 ? "up" : "down"} about ${Math.abs(j)} pts. Market makers pull quotes, everyone reprices`);
        }
        function candleClose() {
            const cs = S.candles.slice(-31);
            if (cs.length > 5) {
                const d = [];
                for (let i = 1; i < cs.length; i++)
                    d.push(Math.log(cs[i].c / cs[i - 1].c));
                const m = d.reduce((a, b) => a + b, 0) / d.length;
                const sd = Math.sqrt(d.reduce((a, b) => a + (b - m) * (b - m), 0) / d.length);
                S.iv = .88 * S.iv + .12 * Math.max(.08, sd * Math.sqrt(94500) * 1.1 + .01);
            }
        }
        function step() {
            if (S.ended)
                return;
            if (S.step % S.SPC === 0) {
                const t = S.candles.length;
                if (t > 0 && t % S.dayLen === 0)
                    newDay();
                newCandle();
                rtCandleStart();
            }
            const prev = S.last;
            S.hiStep = S.loStep = prev;
            S.fair += randn() * 2.4 * tod(S.cur.m) * S.ctl.vol + (S.ctl.drift || 0);
            if (S.ctl.smart)
                eventsStep();
            else if (!S.pending && rnd() < 9e-4)
                S.pending = {
                    at: S.step + ri(70, 130),
                    j: (rnd() < .5 ? -1 : 1) * ri(18, 40)
                };
            if (S.pending && S.step >= S.pending.at) {
                const j = S.pending.j;
                S.pending = null;
                S.fair += j;
                log("news", `News is out: fair value shifts ${j > 0 ? "up" : "down"} (~${Math.abs(j)} pts). The market maker moves its quotes that way and informed traders hit with market orders`);
            }
            mmStep();
            nzStep();
            rtStep();
            hfStep();
            if (S.ctl.smart)
                bpStep();
            S.volEW = .94 * S.volEW + .06 * Math.abs(S.last - prev);
            S.flow *= .9;
            S.step++;
            if (S.step % S.SPC === 0)
                candleClose();
        }
        function N(x) {
            const t = 1 / (1 + .2316419 * Math.abs(x));
            const p = .3989423 * Math.exp(-x * x / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
            return x > 0 ? 1 - p : p;
        }
        function bs(Sp, K, T, iv, type) {
            T = Math.max(T, 1e-7);
            const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
            const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
            const g = nd / (Sp * v);
            const perMin = -Sp * nd * iv / (2 * Math.sqrt(T)) / 94500;
            return type === "CE" ? {
                p: c,
                d: N(d1),
                g,
                th: perMin
            } : {
                p,
                d: N(d1) - 1,
                g,
                th: perMin
            };
        }
        S.fn = {
            step,
            market,
            limit,
            addStop,
            cancel,
            cancelStop,
            cancelWhere,
            bestBid,
            bestAsk,
            pnl,
            clock,
            bs,
            fmt,
            clusters,
            hfLevels,
            cmd
        };
        [
            "mm",
            "hf",
            "rt",
            "nz"
        ].forEach((o) => S.day0[o] = 0);
        return S;
    }
    const NSE_HOLIDAYS = new Set(Object.entries({
        2021: [
            "01-26",
            "03-11",
            "03-29",
            "04-02",
            "04-14",
            "04-21",
            "05-13",
            "07-21",
            "08-19",
            "09-10",
            "10-15",
            "11-04",
            "11-05",
            "11-19"
        ],
        2022: [
            "01-26",
            "03-01",
            "03-18",
            "04-14",
            "04-15",
            "05-03",
            "08-09",
            "08-15",
            "08-31",
            "10-05",
            "10-24",
            "10-26",
            "11-08"
        ],
        2023: [
            "01-26",
            "03-07",
            "03-30",
            "04-04",
            "04-07",
            "04-14",
            "05-01",
            "06-29",
            "08-15",
            "09-19",
            "10-02",
            "10-24",
            "11-14",
            "11-27",
            "12-25"
        ],
        2024: [
            "01-22",
            "01-26",
            "03-08",
            "03-25",
            "03-29",
            "04-11",
            "04-17",
            "05-01",
            "05-20",
            "06-17",
            "07-17",
            "08-15",
            "10-02",
            "11-01",
            "11-15",
            "11-20",
            "12-25"
        ],
        2025: [
            "02-26",
            "03-14",
            "03-31",
            "04-10",
            "04-14",
            "04-18",
            "05-01",
            "08-15",
            "08-27",
            "10-02",
            "10-21",
            "10-22",
            "11-05",
            "12-25"
        ],
        2026: [
            "01-15",
            "01-26",
            "03-03",
            "03-26",
            "03-31",
            "04-03",
            "04-14",
            "05-01",
            "05-28",
            "06-26",
            "09-14",
            "10-02",
            "10-20",
            "11-10",
            "11-24",
            "12-25"
        ],
        2027: [
            "01-26",
            "03-04",
            "03-26"
        ]
    }).flatMap(([y, days]) => days.map((d) => `${y}-${d}`)));
    // src/core/sim/lab.ts
    /** Smart bots and real-like event frequencies, everything at normal strength. */
    const SMART_DEFAULTS = {
        smart: true,
        bp: 1,
        news: 1,
        events: 1,
        fomo: 1,
        mm: 1,
        hfAgg: 1,
        vol: 1,
        hfOn: true
    };
    // src/core/mp/tape.ts
    const DAY = 375;
    const SPC = 20;
    const DAY_STEPS = 7500;
    /** Multiplayer history before the first day: the same 1 year of daily and 120 days of 1-minute candles for everyone. */
    const MP_HISTORY = {
        histDays: 250,
        intraDays: 120,
        history: "realistic"
    };
    const OPEN_SEC = 33300;
    const IST_MS = 198e5;
    const pad$1 = (n) => String(n).padStart(2, "0");
    const keyOfUTC = (d) => d.getUTCFullYear() + "-" + pad$1(d.getUTCMonth() + 1) + "-" + pad$1(d.getUTCDate());
    const utcOfKey = (key) => {
        const [y, m, d] = key.split("-").map(Number);
        return Date.UTC(y, m - 1, d);
    };
    const addDays = (key, n) => keyOfUTC(new Date(utcOfKey(key) + n * 864e5));
    const dowOf = (key) => new Date(utcOfKey(key)).getUTCDay();
    const isTradingDay = (key) => {
        const w = dowOf(key);
        return w > 0 && w < 6 && !NSE_HOLIDAYS.has(key);
    };
    /** The first trading day on or after a date. */
    function tradingOnOrAfter(key) {
        let k = key;
        for (let i = 0; i < 30 && !isTradingDay(k); i++)
            k = addDays(k, 1);
        return k;
    }
    const nextTradingDay = (key) => tradingOnOrAfter(addDays(key, 1));
    /** The last trading day before a date. */
    function tradingBefore(key) {
        let k = addDays(key, -1);
        for (let i = 0; i < 30 && !isTradingDay(k); i++)
            k = addDays(k, -1);
        return k;
    }
    /** Day number of a trading day in the competition (0 = the first day), or of the last trading day before a non-trading date. */
    function dayIndex(startKey, key) {
        let n = -1;
        for (let k = startKey; k <= key; k = addDays(k, 1))
            if (isTradingDay(k))
                n++;
        return n;
    }
    function dateOfDay(startKey, k) {
        let key = tradingOnOrAfter(startKey);
        for (let i = 0; i < k; i++)
            key = nextTradingDay(key);
        return key;
    }
    /** The time in India: date, weekday and seconds after midnight. */
    function istNow(ms) {
        const d = new Date(ms + IST_MS);
        return {
            key: keyOfUTC(d),
            dow: d.getUTCDay(),
            sec: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds() + d.getUTCMilliseconds() / 1e3
        };
    }
    function mpClock(nowMs, startKey) {
        const t = istNow(nowMs), first = tradingOnOrAfter(startKey);
        const toOpen = (key) => utcOfKey(key) + OPEN_SEC * 1e3 - IST_MS - nowMs;
        if (t.key < first || t.key === first && t.sec < 33300)
            return {
                status: "not_started",
                k: -1,
                step: 0,
                date: t.key,
                next: first,
                toOpenMs: toOpen(first)
            };
        if (!isTradingDay(t.key)) {
            const nx = nextTradingDay(t.key);
            return {
                status: "holiday",
                k: dayIndex(startKey, t.key),
                step: DAY_STEPS,
                date: t.key,
                next: nx,
                toOpenMs: toOpen(nx)
            };
        }
        const k = dayIndex(startKey, t.key), s = t.sec - OPEN_SEC;
        if (s < 0)
            return {
                status: "pre",
                k: k - 1,
                step: DAY_STEPS,
                date: t.key,
                next: t.key,
                toOpenMs: toOpen(t.key)
            };
        if (s >= 22500) {
            const nx = nextTradingDay(t.key);
            return {
                status: "closed",
                k,
                step: DAY_STEPS,
                date: t.key,
                next: nx,
                toOpenMs: toOpen(nx)
            };
        }
        return {
            status: "open",
            k,
            step: Math.min(DAY_STEPS, Math.floor(s / 3)),
            date: t.key,
            next: null,
            toOpenMs: null
        };
    }
    /** Each day's engine gets its own seed from the competition's secret seed. */
    const daySeed = (seed, k) => (seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0 || 1;
    /** Makes day k: a fresh engine with smart bots trades one unseen day first (so the order book and the bots are in a
    *  natural state), then the real session, which opens with the engine's own overnight gap. Prices are moved by a
    *  constant so that the session's previous close is the competition's previous close. */
    function makeDayTape(seed, k, date, prevClose) {
        const S = makeSim(daySeed(seed, k), { start: prevClose });
        S.ctl = Object.assign(Object.assign({}, S.ctl), SMART_DEFAULTS);
        for (let i = 0; i < DAY_STEPS; i++)
            S.fn.step();
        const st = {
            last: [],
            hi: [],
            lo: [],
            v: []
        };
        let open = 0;
        for (let i = 0; i < DAY_STEPS; i++) {
            const n0 = S.candles.length, v0 = S.cur ? S.cur.v : 0;
            S.fn.step();
            if (i === 0)
                open = S.cur.o;
            st.last.push(S.last);
            st.hi.push(S.hiStep);
            st.lo.push(S.loStep);
            st.v.push(S.candles.length > n0 ? S.cur.v : S.cur.v - v0);
        }
        const shift = Math.round(prevClose - S.prevClose);
        for (const a of [
            st.last,
            st.hi,
            st.lo
        ])
            for (let i = 0; i < a.length; i++)
                a[i] += shift;
        open += shift;
        return {
            k,
            date,
            prev: prevClose,
            open,
            close: st.last[7499],
            steps: encodeSteps(open, st)
        };
    }
    const ALPHA = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const tok = (v) => {
        if (!(v >= 0) || v !== Math.floor(v))
            throw new Error("bad tape value " + v);
        return v < 62 ? ALPHA[v] : "(" + v.toString(36) + ")";
    };
    function encodeSteps(open, s, from = 0, to = s.last.length) {
        let out = "", prev = from === 0 ? open : s.last[from - 1];
        for (let i = from; i < to; i++) {
            const a = s.last[i] - prev, za = a >= 0 ? 2 * a : -2 * a - 1;
            out += tok(za) + tok(s.hi[i] - Math.max(prev, s.last[i])) + tok(Math.min(prev, s.last[i]) - s.lo[i]) + tok(s.v[i]);
            prev = s.last[i];
        }
        return out;
    }
    /** prev: the price before the first step in the text (the day's open for a whole day). */
    function decodeSteps(prev, text) {
        const s = {
            last: [],
            hi: [],
            lo: [],
            v: []
        };
        let i = 0;
        const next = () => {
            const ch = text[i++];
            if (ch !== "(") {
                const v = ALPHA.indexOf(ch);
                if (v < 0)
                    throw new Error("bad tape");
                return v;
            }
            const end = text.indexOf(")", i);
            const v = parseInt(text.slice(i, end), 36);
            i = end + 1;
            return v;
        };
        while (i < text.length) {
            const za = next(), b = next(), c = next(), v = next();
            const last = prev + (za % 2 === 0 ? za / 2 : -(za + 1) / 2);
            s.last.push(last);
            s.hi.push(Math.max(prev, last) + b);
            s.lo.push(Math.min(prev, last) - c);
            s.v.push(v);
            prev = last;
        }
        return s;
    }
    /** One-minute candles [open, high, low, close, volume] from a day's steps (only the minutes that are complete
    *  within the first `n` steps, plus the minute in progress when `partial`). */
    function barsOf(open, s, n = s.last.length, partial = false) {
        const bars = [];
        let prev = open;
        for (let i = 0; i < n; i++) {
            if (i % 20 === 0)
                bars.push([
                    prev,
                    prev,
                    prev,
                    prev,
                    0
                ]);
            const b = bars[bars.length - 1];
            b[1] = Math.max(b[1], s.hi[i]);
            b[2] = Math.min(b[2], s.lo[i]);
            b[3] = s.last[i];
            b[4] += s.v[i];
            prev = s.last[i];
        }
        if (!partial && n % 20 !== 0)
            bars.pop();
        return bars;
    }
    function N(x) {
        const t = 1 / (1 + .2316419 * Math.abs(x));
        const p = .3989423 * Math.exp(-x * x / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
        return x > 0 ? 1 - p : p;
    }
    function bsFull(Sp, K, T, iv, type) {
        if (T <= 0)
            return {
                p: type === "CE" ? Math.max(0, Sp - K) : Math.max(0, K - Sp),
                d: type === "CE" ? Sp > K ? 1 : 0 : Sp < K ? -1 : 0,
                g: 0,
                th: 0,
                vega: 0
            };
        const v = iv * Math.sqrt(T), d1 = (Math.log(Sp / K) + iv * iv * T / 2) / v, d2 = d1 - v, nd = Math.exp(-d1 * d1 / 2) / 2.5066283;
        const c = Sp * N(d1) - K * N(d2), p = c - Sp + K;
        return {
            p: Math.max(0, type === "CE" ? c : p),
            d: type === "CE" ? N(d1) : N(d1) - 1,
            g: nd / (Sp * v),
            th: -Sp * nd * iv / (2 * Math.sqrt(T)) / 252,
            vega: Sp * nd * Math.sqrt(T) / 100
        };
    }
    /** Trading minutes left to the end of expiry day `expD`, now being minute m of day d. */
    const minsLeftAt = (expD, d, m) => (expD - d) * 375 + (374 - m);
    function timeToExpiry(expD, d, m) {
        const left = minsLeftAt(expD, d, m);
        return left <= 0 ? 0 : (left + Math.max(0, expD - d) * 67) / 94500;
    }
    /** Minute k's 40-minute realised volatility as an IV (c: closes, dd: day of each minute; minutes ≤ k). */
    function ivAtMinute(k, c, dd) {
        let sd = .0085 / Math.sqrt(375);
        if (k > 40) {
            const r = [];
            for (let j = k - 39; j <= k; j++)
                if (dd(j) === dd(j - 1))
                    r.push(Math.log(c(j) / c(j - 1)));
            if (r.length > 10) {
                const mu = r.reduce((a, b) => a + b, 0) / r.length;
                sd = Math.sqrt(r.reduce((a, b) => a + (b - mu) ** 2, 0) / r.length);
            }
        }
        return Math.min(.6, Math.max(.09, sd * Math.sqrt(94500) * .72 + .02));
    }
    /** ATM IV at minute i (0.15.1): a fixed average, 0.9 per minute over the last 60 minutes, of each minute's value. */
    function ivAtmAt(i, ivAt) {
        let num = 0, den = 0, w = 1;
        for (let k = i; k >= 0 && k > i - 60; k--, w *= .9) {
            num += w * ivAt(k);
            den += w;
        }
        return num / den;
    }
    /** IV for a strike: ATM IV with the sim's term structure and skew. */
    function skewIv(atm, K, Sp, expD, d, m) {
        const k = Math.log(K / Sp), td = Math.max(.3, minsLeftAt(expD, d, m) / 375);
        return Math.max(.05, atm * (1 + .1 * Math.exp(-td / 2)) - .6 * k + 4 * k * k);
    }
    const r05 = (x) => Math.round(x * 20) / 20;
    /** An option's quote: mid (rounded to 0.05), a 0.4% spread, the Greeks; theta per day = a session and the night after it. */
    function optionQuote(type, K, expD, Sp, d, m, atm) {
        const t = timeToExpiry(expD, d, m), vol = skewIv(atm, K, Sp, expD, d, m), g = bsFull(Sp, K, t, vol, type);
        const mid = Math.max(.05, r05(g.p)), sp = Math.max(.05, r05(mid * .004));
        const perDay = expD > d ? 442 / 375 : 1;
        return {
            mid,
            ltp: mid,
            bid: Math.max(.05, r05(mid - sp / 2)),
            ask: r05(mid + sp / 2),
            iv: vol,
            delta: g.d,
            gamma: g.g,
            theta: g.th * perDay,
            vega: g.vega,
            T: t,
            expired: t <= 0
        };
    }
    /** The expiries listed from day d, minute m: the next 4 weeklies (Tuesday, or Monday when Tuesday is a holiday) and
    *  the next 2 monthlies (the month's last one). date(i): the date of day i; isTD: a trading day. */
    function expiryDays(d, m, date, isTD) {
        const out = [];
        const tues = [];
        for (let i = d; i < d + 75; i++) {
            const x = date(i);
            if (x.getDay() === 2 || x.getDay() === 1 && !isTD(new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1))) {
                if (i > d || m < 374)
                    tues.push(i);
            }
        }
        const lastTue = (i) => {
            const x = date(i);
            return !tues.some((t) => t > i && date(t).getMonth() === x.getMonth());
        };
        tues.slice(0, 4).forEach((i) => out.push({
            d: i,
            monthly: lastTue(i)
        }));
        let months = 0;
        for (const i of tues) {
            if (lastTue(i) && !out.some((e) => e.d === i))
                out.push({
                    d: i,
                    monthly: true
                });
            if (lastTue(i) && ++months >= 2)
                break;
        }
        out.sort((a, b) => a.d - b.d);
        return out;
    }
    // src/core/calc/charges.ts
    const ZERODHA_OPTIONS = {
        brokeragePerOrder: 20,
        sttSell: .0015,
        exchangeTxn: 3553e-7,
        sebiPerRupee: 1e-6,
        gst: .18,
        stampBuy: 3e-5,
        asOf: "2026-12-20"
    };
    /** Ek round trip (buy phir sell) ke charges. buyPrem/sellPrem = premium per unit, qty = units. */
    function roundTripCharges(buyPrem, sellPrem, qty, orders = 2, r = ZERODHA_OPTIONS) {
        const bv = buyPrem * qty, sv = sellPrem * qty;
        const brokerage = r.brokeragePerOrder * orders;
        const stt = Math.round(sv * r.sttSell);
        const exchange = (bv + sv) * r.exchangeTxn;
        const sebi = (bv + sv) * r.sebiPerRupee;
        const gst = r.gst * (brokerage + exchange + sebi);
        const stamp = bv * r.stampBuy;
        return {
            brokerage,
            stt,
            exchange,
            sebi,
            gst,
            stamp,
            total: brokerage + stt + exchange + sebi + gst + stamp
        };
    }
    // src/core/sim/paper.ts
    const ikey = (i) => i.type === "FUT" ? "FUT" : `${i.exp}|${i.K}|${i.type}`;
    const newAccount = (lot = 65, cash0 = 5e5) => ({
        lot,
        cash0,
        real: 0,
        pos: {},
        orders: [],
        trades: [],
        closed: [],
        nid: 1,
        cid: 1,
        ver: 0,
        log: []
    });
    /** Zerodha option charges for one closed piece (buy + sell orders). Futures: not counted yet (null). */
    function closeCharges(inst, dir, entry, exit, qty) {
        if (inst.type === "FUT")
            return null;
        const c = dir > 0 ? roundTripCharges(entry, exit, qty) : roundTripCharges(exit, entry, qty);
        return Math.round(c.total * 100) / 100;
    }
    function fill(A, m, inst, side, qty, px, why) {
        var _a, _b, _c;
        const spot = () => m.spot(), stamp = () => m.stamp();
        const k = ikey(inst), p = A.pos[k] || (A.pos[k] = {
            inst,
            q: 0,
            avg: 0,
            real: 0
        }), q = p.q;
        if (q === 0 || Math.sign(q) === side) {
            if (q === 0) {
                p.t0 = stamp();
                p.why0 = why || "";
                p.s0 = spot();
                p.g0 = m.cursor();
                p.sAvg = spot();
            }
            else
                p.sAvg = (((_b = (_a = p.sAvg) !== null && _a !== void 0 ? _a : p.s0) !== null && _b !== void 0 ? _b : spot()) * Math.abs(q) + spot() * qty) / (Math.abs(q) + qty);
            p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty);
        }
        else {
            const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), r = (px - p.avg) * cl * dir;
            p.real += r;
            A.real += r;
            A.closed.unshift({
                id: A.cid++,
                name: m.iname(inst),
                inst,
                dir,
                qty: cl,
                lots: cl / A.lot,
                entry: Math.round(p.avg * 100) / 100,
                exit: px,
                pts: Math.round((px - p.avg) * dir * 100) / 100,
                gross: Math.round(r * 100) / 100,
                charges: closeCharges(inst, dir, p.avg, px, cl),
                openedAt: p.t0 || "",
                closedAt: stamp(),
                entryWhy: p.why0 || "",
                exitWhy: why || "",
                spotIn: (_c = p.s0) !== null && _c !== void 0 ? _c : null,
                spotOut: spot()
            });
            if (A.closed.length > 5e3)
                A.closed.pop();
            if (qty > Math.abs(q)) {
                p.avg = px;
                p.t0 = stamp();
                p.why0 = why || "";
                p.s0 = spot();
                p.g0 = m.cursor();
                p.sAvg = spot();
            }
        }
        p.q += side * qty;
        if (p.q === 0)
            p.avg = 0;
        A.ver++;
        A.trades.unshift({
            t: stamp(),
            name: m.iname(inst),
            side,
            qty,
            px,
            why: why || ""
        });
        if (A.trades.length > 200)
            A.trades.pop();
        if (p.q === 0)
            A.orders = A.orders.filter((o) => !(o.exit && ikey(o.inst) === k));
    }
    /** A new order: null when accepted (a market order fills at once), or why not. */
    function place(A, m, o) {
        const lots = Math.floor(+o.lots);
        if (!(lots >= 1 && lots <= 200))
            return "Enter 1 to 200 lots.";
        if (o.inst.type !== "FUT" && m.T(o.inst.exp) <= 0)
            return "This expiry is over. Choose another one.";
        const q = m.quote(o.inst), qty = lots * A.lot;
        if (o.type === "LMT" && !(o.px > 0))
            return "Enter a limit price.";
        if (o.type === "SL") {
            if (!(o.trig > 0))
                return "Enter a trigger price.";
            if (o.side > 0 ? o.trig <= q.ltp : o.trig >= q.ltp)
                return o.side > 0 ? "A buy stop order needs a trigger above the LTP." : "A sell stop order needs a trigger below the LTP.";
        }
        const ord = {
            id: A.nid++,
            inst: o.inst,
            side: o.side,
            qty,
            lots,
            type: o.type,
            px: o.px,
            trig: o.trig,
            tgt: o.tgt || null,
            sl: o.sl || null,
            ulTP: o.ulTP || null,
            ulSL: o.ulSL || null,
            t: m.stamp(),
            src: o.src || ""
        };
        if (o.type === "MKT") {
            exec(A, m, ord, o.side > 0 ? q.ask : q.bid);
            return null;
        }
        A.orders.push(ord);
        A.ver++;
        return null;
    }
    function exec(A, m, ord, px) {
        fill(A, m, ord.inst, ord.side, ord.qty, px, ord.exit ? ord.why : ord.src);
        if (ord.exit) {
            A.orders = A.orders.filter((o) => o.grp !== ord.grp);
            return;
        }
        const sp = m.spot(), grp = "g" + ord.id, base = {
            inst: ord.inst,
            side: -ord.side,
            qty: ord.qty,
            exit: true,
            grp,
            t: m.stamp()
        };
        if (ord.tgt)
            A.orders.push(Object.assign({
                id: A.nid++,
                type: "LMT",
                px: ord.tgt,
                why: "Target hit"
            }, base));
        if (ord.sl)
            A.orders.push(Object.assign({
                id: A.nid++,
                type: "SL",
                trig: ord.sl,
                why: "Stop-loss hit"
            }, base));
        if (ord.ulTP)
            A.orders.push(Object.assign({
                id: A.nid++,
                type: "ULX",
                lvl: ord.ulTP,
                dir: Math.sign(ord.ulTP - sp) || 1,
                why: "Nifty target level hit"
            }, base));
        if (ord.ulSL)
            A.orders.push(Object.assign({
                id: A.nid++,
                type: "ULX",
                lvl: ord.ulSL,
                dir: Math.sign(ord.ulSL - sp) || -1,
                why: "Nifty stop level hit"
            }, base));
    }
    /** Settles expired options at their intrinsic value and fills every order whose condition is met now. hi/lo: the
    *  highest and lowest NIFTY traded in the step just played (a NIFTY-level order triggers on any of them, 0.15.1). */
    function check(A, m, hi, lo) {
        const sp = m.spot();
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q && p.inst.type !== "FUT" && m.T(p.inst.exp) <= 0) {
                const intr = p.inst.type === "CE" ? Math.max(0, sp - p.inst.K) : Math.max(0, p.inst.K - sp);
                fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), intr, "Expiry settlement (intrinsic value)");
            }
        }
        for (const o of A.orders.slice()) {
            if (!A.orders.includes(o))
                continue;
            if (o.inst.type !== "FUT" && m.T(o.inst.exp) <= 0) {
                A.orders = A.orders.filter((x) => x !== o);
                A.ver++;
                continue;
            }
            if (o.type === "ULX") {
                if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl) {
                    const q = m.quote(o.inst);
                    A.orders = A.orders.filter((x) => x !== o);
                    exec(A, m, o, o.side > 0 ? q.ask : q.bid);
                }
                continue;
            }
            const q = m.quote(o.inst);
            if (o.type === "LMT") {
                if (o.side > 0 ? q.ask <= o.px : q.bid >= o.px) {
                    A.orders = A.orders.filter((x) => x !== o);
                    exec(A, m, o, o.side > 0 ? Math.min(q.ask, o.px) : Math.max(q.bid, o.px));
                }
            }
            else if (o.type === "SL") {
                if (o.side > 0 ? q.ltp >= o.trig : q.ltp <= o.trig) {
                    A.orders = A.orders.filter((x) => x !== o);
                    exec(A, m, o, o.side > 0 ? q.ask : q.bid);
                }
            }
        }
    }
    function cancelOrder(A, id) {
        const o = A.orders.find((x) => x.id === id);
        if (!o)
            return;
        A.orders = A.orders.filter((x) => x !== o && !(o.grp && x.grp === o.grp && o.exit));
        A.ver++;
    }
    function closePos(A, m, k) {
        const p = A.pos[k];
        if (!p || !p.q)
            return;
        const q = m.quote(p.inst);
        A.orders = A.orders.filter((o) => ikey(o.inst) !== k);
        fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), p.q > 0 ? q.bid : q.ask, "Manual exit");
    }
    function mtm(A, m) {
        let u = 0;
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q) {
                const q = m.quote(p.inst);
                u += (q.ltp - p.avg) * p.q;
            }
        }
        return {
            real: A.real,
            unreal: u,
            total: A.real + u
        };
    }
    /** The account as plain data, and putting it back. */
    function stateOf(A) {
        return JSON.parse(JSON.stringify({
            real: A.real,
            pos: A.pos,
            orders: A.orders,
            trades: A.trades,
            closed: A.closed,
            nid: A.nid,
            cid: A.cid
        }));
    }
    function setState(A, s) {
        if (!s)
            return;
        const c = JSON.parse(JSON.stringify(s));
        A.real = +c.real || 0;
        A.pos = c.pos || {};
        A.orders = c.orders || [];
        A.trades = c.trades || [];
        A.closed = c.closed || [];
        A.nid = c.nid || 1;
        A.cid = c.cid || 1;
        A.ver++;
    }
    /** Cash: starting capital + booked P&L − premium locked in open option buys (as the terminal shows it). */
    function available(A) {
        let locked = 0;
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q > 0 && p.inst.type !== "FUT")
                locked += p.avg * p.q;
        }
        return A.cash0 + A.real - locked;
    }
    // src/core/mp/fills.ts
    const MON = [
        "Jan",
        "Feb",
        "Mar",
        "Apr",
        "May",
        "Jun",
        "Jul",
        "Aug",
        "Sep",
        "Oct",
        "Nov",
        "Dec"
    ];
    const pad = (n) => String(n).padStart(2, "0");
    const hhmm = (m) => {
        const t = 555 + m;
        return pad(Math.floor(t / 60)) + ":" + pad(t % 60);
    };
    const localDate = (key) => {
        const [y, m, d] = key.split("-").map(Number);
        return new Date(y, m - 1, d);
    };
    const keyOf = (x) => x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate());
    /** Steps of the competition so far (G): after step s (1…7,500) of day k is G = k × 7,500 + s. */
    const kOf = (G) => Math.floor((G - 1) / DAY_STEPS);
    const sOf = (G) => G - kOf(G) * DAY_STEPS;
    var MpMarket = class {
        constructor(tail, start, tape) {
            this.steps = new Map();
            this.dates = new Map();
            this.ivCache = new Map();
            this.fullDays = 0;
            this.k = 0;
            this.s = 0;
            this.m = 0;
            this.i = 0;
            this.price = 0;
            this.hi = 0;
            this.lo = 0;
            this.start = start;
            this.tape = tape;
            this.closes = tail.c.slice();
            this.dayOf = tail.d.slice();
            this.base = tail.c.length;
        }
        stepsOf(k) {
            let st = this.steps.get(k);
            if (!st) {
                const t = this.tape(k);
                st = decodeSteps(t.open, t.steps);
                this.steps.set(k, st);
                st.open = t.open;
            }
            return st;
        }
        date(k) {
            let d = this.dates.get(k);
            if (!d) {
                d = dateOfDay(this.start, k);
                this.dates.set(k, d);
            }
            return d;
        }
        /** Puts the market just after step s (1 … 7,500) of day k. */
        at(k, s) {
            if (!(s >= 1 && s <= 7500))
                throw new Error("bad step");
            const dayStart = this.base + k * 375, m = Math.floor((s - 1) / 20), want = dayStart + m;
            if (this.closes.length > dayStart && this.fullDays > k)
                this.fullDays = k;
            if (this.closes.length > this.base + this.fullDays * 375) {
                this.closes.length = this.base + this.fullDays * 375;
                this.dayOf.length = this.closes.length;
            }
            while (this.fullDays < k) {
                const st = this.stepsOf(this.fullDays), bars = barsOf(st.open, st);
                for (const b of bars) {
                    this.closes.push(b[3]);
                    this.dayOf.push(this.fullDays);
                }
                this.fullDays++;
            }
            const st = this.stepsOf(k);
            for (let mm = 0; mm < m; mm++) {
                this.closes.push(st.last[mm * 20 + 20 - 1]);
                this.dayOf.push(k);
            }
            this.closes.push(st.last[s - 1]);
            this.dayOf.push(k);
            this.k = k;
            this.s = s;
            this.m = m;
            this.i = want;
            this.price = st.last[s - 1];
            this.hi = st.hi[s - 1];
            this.lo = st.lo[s - 1];
            return this;
        }
        atG(G) {
            return this.at(kOf(G), sOf(G));
        }
        ivAtm() {
            const i = this.i, c = (j) => this.closes[j], dd = (j) => this.dayOf[j];
            return ivAtmAt(i, (kk) => {
                const done = kk < i;
                let v = done ? this.ivCache.get(kk) : void 0;
                if (v === void 0) {
                    v = ivAtMinute(kk, c, dd);
                    if (done)
                        this.ivCache.set(kk, v);
                }
                return v;
            });
        }
        spot() {
            return this.price;
        }
        quote(inst) {
            const Sp = this.price;
            if (inst.type === "FUT")
                return {
                    mid: Sp,
                    bid: Sp - .5,
                    ask: Sp + .5,
                    ltp: Sp
                };
            return optionQuote(inst.type, inst.K, inst.exp, Sp, this.k, this.m, this.ivAtm());
        }
        T(exp) {
            return timeToExpiry(exp, this.k, this.m);
        }
        dlabel(k) {
            const [, mo, d] = this.date(k).split("-").map(Number);
            return pad(d) + " " + MON[mo - 1];
        }
        stamp() {
            return this.dlabel(this.k) + " " + hhmm(this.m);
        }
        cursor() {
            return this.k * 375 + this.m;
        }
        iname(inst) {
            return inst.type === "FUT" ? "NIFTY SIM FUT" : `NIFTY ${this.dlabel(inst.exp)} ${inst.K} ${inst.type}`;
        }
        /** The expiries that can be traded now (day numbers of the competition). */
        expiries() {
            return expiryDays(this.k, this.m, (i) => localDate(this.date(i)), (x) => isTradingDay(keyOf(x)));
        }
    };
    const newMpAccount = (uid, name, lot, cash0, upTo) => ({
        uid,
        name,
        state: stateOf(newAccount(lot, cash0)),
        lot,
        cash0,
        upTo,
        ver: 0,
        dev: "",
        n: 0
    });
    function accountOf(a) {
        const A = newAccount(a.lot, a.cash0);
        setState(A, a.state);
        A.ver = 0;
        return A;
    }
    /** Plays every step after the account's last one up to G: its orders (a NIFTY-level exit triggers on any price traded in
    *  a step) and the expiry settlement, with the terminal's own account code. Returns the trade lines it added. */
    function advance(a, mk, G) {
        if (G <= a.upTo)
            return [];
        const A = accountOf(a), t0 = A.trades.length;
        const anyPos = () => Object.keys(A.pos).some((k) => A.pos[k].q);
        for (let g = a.upTo + 1; g <= G && (A.orders.length || anyPos()); g++) {
            mk.atG(g);
            check(A, mk, Math.max(mk.price, mk.hi), Math.min(mk.price, mk.lo));
        }
        a.upTo = G;
        if (!A.ver)
            return [];
        a.state = stateOf(A);
        a.ver++;
        return A.trades.slice(0, Math.max(0, A.trades.length - t0));
    }
    /** Equity after charges: capital + closed P&L − charges + open P&L at the price now. */
    function equity(a, mk) {
        const A = accountOf(a);
        let charges = 0;
        for (const c of A.closed)
            charges += c.charges || 0;
        let open = 0;
        if (mk)
            for (const k in A.pos) {
                const p = A.pos[k];
                if (p.q) {
                    const q = mk.quote(p.inst);
                    open += (q.ltp - p.avg) * p.q;
                }
            }
        return Math.round((a.cash0 + A.real - charges + open) * 100) / 100;
    }
    // src/core/sim/history.ts
    const REG = {
        up: {
            mu: .22,
            vol: .9,
            days: [8, 30],
            vf: 1
        },
        down: {
            mu: -.25,
            vol: 1.05,
            days: [6, 22],
            vf: 1.1
        },
        range: {
            mu: 0,
            vol: .8,
            days: [5, 25],
            vf: .85
        },
        volatile: {
            mu: 0,
            vol: 1.55,
            days: [3, 10],
            vf: 1.35
        }
    };
    const NEXT = [
        ["up", .32],
        ["down", .24],
        ["range", .3],
        ["volatile", .14]
    ];
    const TYPES = {
        up: [
            ["trend", .45],
            ["normal", .3],
            ["range", .15],
            ["reversal", .1]
        ],
        down: [
            ["trend", .45],
            ["normal", .3],
            ["range", .15],
            ["reversal", .1]
        ],
        range: [
            ["range", .5],
            ["normal", .3],
            ["reversal", .12],
            ["trend", .08]
        ],
        volatile: [
            ["reversal", .28],
            ["trend", .28],
            ["normal", .24],
            ["news", .2]
        ]
    };
    /** NIFTY weekly expiry rule: Thursday up to 31 Aug 2025, Tuesday from 1 Sep 2025; a holiday moves it to the
    *  previous trading day. Monthly = the last expiry of the month. */
    function expiryOf(date, isTD) {
        const wdExp = date < new Date(2025, 8, 1) ? 4 : 2;
        const expiryInWeek = (ref) => {
            const off = wdExp - ref.getDay();
            const e = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() + off);
            for (let k = 0; k < 7; k++) {
                if (isTD(e))
                    return e;
                e.setDate(e.getDate() - 1);
            }
            return null;
        };
        if (!isTD(date))
            return null;
        const e = expiryInWeek(date);
        if (!e || e.getTime() !== new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime())
            return null;
        const nextWeek = expiryInWeek(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7));
        return nextWeek && nextWeek.getMonth() !== date.getMonth() ? "monthly" : "weekly";
    }
    function genRealisticIntraday(I) {
        const { rnd, randn, DAY, tod, todN } = I;
        const pick = (list) => {
            let u = rnd(), acc = 0;
            for (const [k, p] of list) {
                acc += p;
                if (u < acc)
                    return k;
            }
            return list[list.length - 1][0];
        };
        const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
        const sgn = () => rnd() < .5 ? -1 : 1;
        const rawMin = new Array(I.n * DAY);
        const info = [];
        let lp = I.lp, vr = I.vr, k = 0;
        let regime = pick(NEXT), left = ri(...REG[regime].days), anchor = lp;
        const lp0 = lp, growth = (.03 + .09 * rnd()) / 250;
        for (let day = 0; day < I.n; day++) {
            const d = I.d0 + day, date = I.days[d];
            if (left <= 0) {
                const dev = lp - (lp0 + growth * day);
                const w = NEXT.map(([k, p]) => [k, p * (k === "up" ? dev > .1 ? .3 : dev < -.1 ? 1.7 : 1 : k === "down" ? dev < -.1 ? .3 : dev > .1 ? 1.8 : 1 : 1) * (k === regime ? .5 : 1)]);
                const tot = w.reduce((a, x) => a + x[1], 0);
                regime = pick(w.map(([k, p]) => [k, p / tot]));
                left = ri(...REG[regime].days);
                anchor = lp;
            }
            left--;
            const R = REG[regime], sd = Math.sqrt(vr) * R.vol, sm = sd / Math.sqrt(DAY);
            const expiry = expiryOf(date, I.isTD);
            let type = pick(TYPES[regime]);
            const regDir = regime === "up" ? 1 : regime === "down" ? -1 : 0;
            const dir = type === "trend" && regDir !== 0 && rnd() < .85 ? regDir : sgn();
            const bigGapP = regime === "volatile" ? .12 : .05;
            let gap = randn() * sd * .35;
            if (rnd() < bigGapP)
                gap += (regDir !== 0 && rnd() < .6 ? regDir : sgn()) * (.6 + 1.2 * rnd()) * sd;
            const prevClose = lp, open = lp + gap;
            const fillGap = Math.abs(gap) > .35 * sd && rnd() < .45, fillUntil = ri(60, 150);
            const longPull = -.008 * (lp - (lp0 + growth * day));
            const base = (R.mu * sd + growth + longPull + (regime === "range" ? -.3 * (lp - anchor) : 0)) / DAY;
            let legA = 0, legB = 0, turn = DAY;
            if (type === "trend")
                legA = dir * (.5 + .7 * rnd()) * sd;
            if (type === "reversal") {
                turn = ri(90, 240);
                legA = dir * (.5 + .5 * rnd()) * sd;
                legB = -legA * (1.1 + .6 * rnd());
            }
            const rangeK = type === "range" ? .015 : 0;
            const volScale = type === "range" ? .75 : type === "trend" ? 1.05 : 1;
            const dayVF = R.vf * (.8 + .4 * rnd()) * (type === "trend" || type === "news" ? 1.2 : type === "range" ? .85 : 1) * (expiry ? expiry === "monthly" ? 1.35 : 1.2 : 1);
            const shockP = type === "news" ? 1 : regime === "volatile" ? .12 : .04;
            let shockAt = -1, shockLen = 0, shockSize = 0;
            if (rnd() < shockP) {
                shockAt = ri(15, DAY - 30);
                shockLen = ri(3, 8);
                shockSize = sgn() * (.5 + .9 * rnd()) * sd;
                if (type !== "news" && type !== "reversal")
                    type = "news";
            }
            let x = open;
            for (let m = 0; m < DAY; m++) {
                const f = tod(m) / todN;
                const late = expiry && m >= DAY - 90 ? expiry === "monthly" ? 1.6 : 1.45 : 1;
                let drift = base;
                if (legA)
                    drift += m < turn ? legA / Math.min(turn, DAY - 15) * (m < 15 ? .5 : 1) : 0;
                if (legB && m >= turn)
                    drift += legB / (DAY - turn);
                let pull = 0;
                if (rangeK)
                    pull -= rangeK * (x - open);
                if (fillGap && m < fillUntil)
                    pull -= .02 * (x - prevClose) * (m < 10 ? .3 : 1);
                let shock = 0, vm = 1;
                if (shockAt >= 0) {
                    if (m >= shockAt && m < shockAt + shockLen) {
                        shock = shockSize / shockLen;
                        vm = 3 + 3 * rnd();
                    }
                    else if (m >= shockAt + shockLen && m < shockAt + shockLen + 12)
                        vm = 1.5;
                }
                const z = randn() * (rnd() < .01 ? 2.5 : 1);
                const s = sm * f * volScale * late;
                const r = drift + pull + shock + s * z;
                const o = x, c = x + r;
                const h = Math.max(o, c) + Math.abs(randn()) * s * .55, l = Math.min(o, c) - Math.abs(randn()) * s * .55;
                const lateV = expiry && m >= DAY - 90 ? expiry === "monthly" ? 1.6 : 1.4 : 1;
                rawMin[k++] = {
                    d,
                    m,
                    o,
                    h,
                    l,
                    c,
                    v: Math.max(1, Math.round(90 * tod(m) * dayVF * (.7 + .6 * rnd()) * (1 + Math.abs(z) * .4) * vm * lateV))
                };
                x = c;
            }
            info.push({
                d,
                regime,
                type,
                gap,
                expiry
            });
            const surprise = (x - lp - legA - legB - shockSize - base * DAY) / R.vol;
            vr = Math.min(.016 ** 2, Math.max(.0045 ** 2, 28e-7 + .09 * surprise * surprise + .86 * vr));
            lp = x;
        }
        return {
            rawMin,
            info,
            lp,
            vr
        };
    }
    // src/core/sim/market.ts
    function makeMarket(seed, opt) {
        var _a;
        opt = opt || {};
        let rs = seed >>> 0 || 1;
        const rnd = () => {
            rs |= 0;
            rs = rs + 0x6d2b79f5 | 0;
            let t = Math.imul(rs ^ rs >>> 15, 1 | rs);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
        const randn = () => {
            let u = 0, v = 0;
            while (!u)
                u = rnd();
            while (!v)
                v = rnd();
            return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        };
        const DAY = 375, HD = opt.histDays || 1500, HI = opt.intraDays || 20, END_PRICE = opt.endPrice || 24e3;
        const MON = [
            "Jan",
            "Feb",
            "Mar",
            "Apr",
            "May",
            "Jun",
            "Jul",
            "Aug",
            "Sep",
            "Oct",
            "Nov",
            "Dec"
        ];
        const WD = [
            "Sun",
            "Mon",
            "Tue",
            "Wed",
            "Thu",
            "Fri",
            "Sat"
        ];
        const HOL = (opt === null || opt === void 0 ? void 0 : opt.history) === "realistic" ? NSE_HOLIDAYS : /* @__PURE__ */ new Set([
            "2026-12-25",
            "2027-01-26",
            "2027-03-04",
            "2027-03-26"
        ]);
        const dkey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        const isTD = (d) => d.getDay() > 0 && d.getDay() < 6 && !HOL.has(dkey(d));
        const days = [];
        {
            const back = [];
            const d = opt.histEnd ? new Date(opt.histEnd) : new Date(2026, 10, 27);
            while (back.length < HD + HI) {
                if (isTD(d))
                    back.push(new Date(d));
                d.setDate(d.getDate() - 1);
            }
            back.reverse();
            days.push(...back);
        }
        const INTRA0 = HD, LIVE0 = HD + HI;
        function ensureDay(i) {
            while (days.length <= i) {
                const n = new Date(days[days.length - 1]);
                do
                    n.setDate(n.getDate() + 1);
                while (!isTD(n));
                days.push(n);
            }
        }
        ensureDay(LIVE0 + 120);
        const tod = (m) => .75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp(-(375 - m) / 40);
        let todN = 0;
        for (let m = 0; m < DAY; m++)
            todN += tod(m) ** 2;
        todN = Math.sqrt(todN / DAY);
        const rawDaily = [];
        const rawMin = [];
        let lp = 0, vr = .0085 ** 2;
        for (let d = 0; d < HD; d++) {
            const sig = Math.sqrt(vr), z = randn() * (rnd() < .03 ? 2.4 : 1), r = 38e-5 + sig * z;
            const o = lp + randn() * sig * .3, c = lp + r;
            const h = Math.max(o, c) + Math.abs(randn()) * sig * .45, l = Math.min(o, c) - Math.abs(randn()) * sig * .45;
            rawDaily.push({
                d,
                o,
                h,
                l,
                c,
                v: Math.round(DAY * 95 * (.7 + .6 * rnd()) * (1 + Math.abs(z) * .3))
            });
            vr = 42e-7 + .09 * r * r + .86 * vr;
            lp = c;
        }
        let histInfo = [];
        if ((opt === null || opt === void 0 ? void 0 : opt.history) === "realistic") {
            const g = genRealisticIntraday({
                rnd,
                randn,
                days,
                d0: HD,
                n: HI,
                DAY,
                tod,
                todN,
                lp,
                vr,
                isTD
            });
            for (const b of g.rawMin)
                rawMin.push(b);
            histInfo = g.info;
            lp = g.lp;
            vr = g.vr;
        }
        else
            for (let k = 0; k < HI; k++) {
                const d = HD + k, sig = Math.sqrt(vr), sm = sig / Math.sqrt(DAY);
                let x = lp + randn() * sig * .3;
                for (let m = 0; m < DAY; m++) {
                    const f = tod(m) / todN, z = randn() * (rnd() < .01 ? 2.5 : 1), r = sm * f * z + 38e-5 / DAY;
                    const o = x, c = x + r, h = Math.max(o, c) + Math.abs(randn()) * sm * f * .55, l = Math.min(o, c) - Math.abs(randn()) * sm * f * .55;
                    rawMin.push({
                        d,
                        m,
                        o,
                        h,
                        l,
                        c,
                        v: Math.round(90 * tod(m) * (.7 + .6 * rnd()) * (1 + Math.abs(z) * .4))
                    });
                    x = c;
                }
                const r = x - lp;
                vr = 42e-7 + .09 * r * r + .86 * vr;
                lp = x;
            }
        const scale = (v) => Math.round(END_PRICE * Math.exp(v - lp));
        const hDaily = rawDaily.map((b) => ({
            g: b.d * DAY,
            d: b.d,
            m: 0,
            o: scale(b.o),
            h: scale(b.h),
            l: scale(b.l),
            c: scale(b.c),
            v: b.v,
            hist: true
        }));
        const M = rawMin.map((b) => {
            const o = scale(b.o), c = scale(b.c);
            return {
                g: b.d * DAY + b.m,
                d: b.d,
                m: b.m,
                o,
                c,
                h: Math.max(scale(b.h), o, c),
                l: Math.min(scale(b.l), o, c),
                v: b.v,
                hist: true
            };
        });
        const FIRST_INTRA_G = INTRA0 * DAY;
        const eng = (_a = opt.engine) !== null && _a !== void 0 ? _a : makeSim(seed * 7 + 3, { start: M[M.length - 1].c });
        let engN = 0;
        function sync() {
            while (engN < eng.candles.length) {
                const c = eng.candles[engN];
                c.d = LIVE0 + c.day;
                c.g = c.d * DAY + c.m;
                M.push(c);
                engN++;
            }
        }
        if (!opt.engine)
            for (let i = 0; i < 30 * eng.SPC; i++)
                eng.fn.step();
        sync();
        const S = {
            cursor: M[M.length - 1].g,
            gen: 0
        };
        const frontierG = () => M[M.length - 1].g;
        const isLive = () => S.cursor >= frontierG();
        function idxOfG(g) {
            let lo = 0, hi = M.length - 1, r = -1;
            while (lo <= hi) {
                const mid = lo + hi >> 1;
                if (M[mid].g <= g) {
                    r = mid;
                    lo = mid + 1;
                }
                else
                    hi = mid - 1;
            }
            return r;
        }
        const curIdx = () => S.cursor < FIRST_INTRA_G ? -1 : idxOfG(S.cursor);
        /** Runs the live market n steps. With paper orders waiting, they are checked after every step against every price
        *  traded in it (0.15.1): before, they saw only the last price of a whole batch, so at high speed a stop could be
        *  crossed and missed. */
        function liveSteps(n) {
            for (let i = 0; i < n; i++) {
                eng.fn.step();
                if (A.orders.length) {
                    sync();
                    S.cursor = frontierG();
                    check$1(true);
                }
            }
            sync();
            S.cursor = frontierG();
        }
        function fwdMinute() {
            if (S.cursor < FIRST_INTRA_G) {
                const d = Math.floor(S.cursor / DAY) + 1;
                S.cursor = d * DAY + DAY - 1;
                if (S.cursor >= FIRST_INTRA_G)
                    S.cursor = FIRST_INTRA_G;
                return;
            }
            if (S.cursor < frontierG()) {
                const i = idxOfG(S.cursor);
                S.cursor = M[i + 1].g;
                return;
            }
            const before = eng.candles.length;
            let guard = 0;
            while (eng.candles.length === before && guard++ < 200)
                eng.fn.step();
            sync();
            S.cursor = frontierG();
        }
        const MIN_G = 60 * DAY - 1;
        function backMinute() {
            if (S.cursor <= MIN_G)
                return false;
            if (S.cursor < FIRST_INTRA_G + .5 && S.cursor >= FIRST_INTRA_G) {
                S.cursor = FIRST_INTRA_G - 1;
                return true;
            }
            if (S.cursor < FIRST_INTRA_G) {
                S.cursor = (Math.floor(S.cursor / DAY) - 1) * DAY + DAY - 1;
                return true;
            }
            const i = idxOfG(S.cursor);
            if (i > 0)
                S.cursor = M[i - 1].g;
            else
                S.cursor = FIRST_INTRA_G - 1;
            return true;
        }
        function setCursor(g) {
            g = Math.max(MIN_G, Math.min(frontierG(), g));
            if (g < FIRST_INTRA_G)
                S.cursor = Math.floor(g / DAY) * DAY + DAY - 1;
            else
                S.cursor = M[idxOfG(g)].g;
        }
        function goLive() {
            S.cursor = frontierG();
        }
        const TF = {
            1: 1,
            5: 5,
            15: 15,
            60: 60,
            240: 240,
            D: DAY,
            W: DAY * 5,
            M: DAY * 21
        };
        const cache = {};
        function newBar(c, g, i) {
            return {
                g,
                d: c.d,
                m: c.m,
                o: c.o,
                h: c.h,
                l: c.l,
                c: c.c,
                v: c.v,
                buyV: c.buyV || 0,
                sellV: c.sellV || 0,
                stopV: c.stopV || 0,
                fp: c.fp ? Object.assign({}, ...Object.keys(c.fp).map((k) => ({ [k]: c.fp[k].slice() }))) : null,
                agg: c.agg ? Object.assign({}, c.agg) : null,
                pas: c.pas ? Object.assign({}, c.pas) : null,
                ev: c.ev ? c.ev.slice() : [],
                i0: i,
                i1: i,
                hist: !!c.hist
            };
        }
        function merge(b, c, i) {
            b.h = Math.max(b.h, c.h);
            b.l = Math.min(b.l, c.l);
            b.c = c.c;
            b.v += c.v;
            b.i1 = i;
            if (c.fp) {
                b.buyV += c.buyV;
                b.sellV += c.sellV;
                b.stopV += c.stopV;
                if (!b.fp)
                    b.fp = {};
                for (const k in c.fp) {
                    const t = b.fp[k] || (b.fp[k] = [0, 0]);
                    t[0] += c.fp[k][0];
                    t[1] += c.fp[k][1];
                }
                if (c.agg) {
                    if (!b.agg) {
                        b.agg = {};
                        b.pas = {};
                    }
                    for (const k in c.agg) {
                        b.agg[k] = (b.agg[k] || 0) + c.agg[k];
                        b.pas[k] = (b.pas[k] || 0) + c.pas[k];
                    }
                }
            }
            if (c.ev && c.ev.length)
                b.ev.push(...c.ev);
        }
        function aggIntra(key, bucket) {
            const ci = curIdx();
            let C = cache[key];
            if (!C || ci < C.ci || C.gen !== S.gen)
                C = cache[key] = {
                    bars: [],
                    ci: -1,
                    gen: S.gen
                };
            if (ci < 0) {
                C.bars = [];
                C.ci = ci;
                return C.bars;
            }
            let from = 0;
            if (C.bars.length)
                from = C.bars.pop().i0;
            for (let i = from; i <= ci; i++) {
                const c = M[i], g = bucket(c), last = C.bars[C.bars.length - 1];
                if (!last || last.g !== g)
                    C.bars.push(newBar(c, g, i));
                else
                    merge(last, c, i);
            }
            C.ci = ci;
            return C.bars;
        }
        function daily() {
            const lastFull = Math.floor((S.cursor + 1) / DAY) - 1;
            const hist = hDaily.slice(0, Math.max(0, Math.min(HD, lastFull + 1)));
            const intra = S.cursor >= FIRST_INTRA_G ? aggIntra("D", (c) => c.d * DAY) : [];
            return hist.concat(intra);
        }
        function groupBy(bars, keyFn) {
            const out = [];
            for (const b of bars) {
                const k = keyFn(b), last = out[out.length - 1];
                if (!last || last.k !== k)
                    out.push({
                        k,
                        g: b.g,
                        d: b.d,
                        m: 0,
                        o: b.o,
                        h: b.h,
                        l: b.l,
                        c: b.c,
                        v: b.v,
                        buyV: 0,
                        sellV: 0,
                        fp: null,
                        ev: [],
                        hist: true
                    });
                else {
                    last.h = Math.max(last.h, b.h);
                    last.l = Math.min(last.l, b.l);
                    last.c = b.c;
                    last.v += b.v;
                }
            }
            return out;
        }
        function weekKey(d) {
            const dt = days[d], mon = new Date(dt);
            mon.setDate(dt.getDate() - (dt.getDay() + 6) % 7);
            return dkey(mon);
        }
        function bars(tf) {
            if (tf === 1) {
                const ci = curIdx();
                return {
                    bars: M,
                    n: ci + 1
                };
            }
            let b;
            if (tf === "D")
                b = daily();
            else if (tf === "W")
                b = groupBy(daily(), (x) => weekKey(x.d));
            else if (tf === "M")
                b = groupBy(daily(), (x) => days[x.d].getFullYear() * 12 + days[x.d].getMonth());
            else {
                const n = tf;
                b = aggIntra("t" + tf, (c) => c.d * DAY + Math.floor(c.m / n) * n);
            }
            return {
                bars: b,
                n: b.length
            };
        }
        const vw = {
            pv: [],
            v: []
        };
        function vwapAt(i) {
            for (let k = Math.max(0, vw.pv.length - 1); k <= i; k++) {
                const c = M[k], tp = (c.h + c.l + c.c) / 3, newDay = k === 0 || M[k - 1].d !== c.d;
                vw.pv[k] = (newDay ? 0 : vw.pv[k - 1]) + tp * c.v;
                vw.v[k] = (newDay ? 0 : vw.v[k - 1]) + c.v;
            }
            return vw.v[i] ? vw.pv[i] / vw.v[i] : M[i].c;
        }
        function spot() {
            if (isLive())
                return eng.last;
            const i = curIdx();
            if (i >= 0)
                return M[i].c;
            const d = Math.floor(S.cursor / DAY);
            return hDaily[Math.min(d, HD - 1)].c;
        }
        function now() {
            const d = Math.floor(S.cursor / DAY);
            return {
                d,
                m: S.cursor % DAY,
                date: days[d]
            };
        }
        const hhmm = (m) => {
            const t = 555 + m;
            return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");
        };
        const dlabel = (d) => {
            const x = days[d];
            return String(x.getDate()).padStart(2, "0") + " " + MON[x.getMonth()];
        };
        function prevClose() {
            const d = now().d - 1;
            if (d < 0)
                return spot();
            if (d < HD)
                return hDaily[d].c;
            const i = idxOfG(d * DAY + DAY - 1);
            return i >= 0 ? M[i].c : spot();
        }
        function expiries() {
            const n = now();
            ensureDay(n.d + 80);
            const out = expiryDays(n.d, n.m, (i) => days[i], isTD);
            out.forEach((e) => e.label = dlabel(e.d) + (e.monthly ? " (M)" : " (W)"));
            return out;
        }
        function minsLeft(expD) {
            const n = now();
            return minsLeftAt(expD, n.d, n.m);
        }
        function T(expD) {
            const n = now();
            return timeToExpiry(expD, n.d, n.m);
        }
        const ivMin = /* @__PURE__ */ new Map();
        const ivAt = (k) => ivAtMinute(k, (j) => M[j].c, (j) => M[j].d);
        function ivAtm() {
            const i = curIdx();
            if (i < 0)
                return ivAt(-1);
            if (ivMin.size > 2e5)
                ivMin.clear();
            const live = isLive();
            return ivAtmAt(i, (k) => {
                const done = k < i || !live;
                let v = done ? ivMin.get(M[k].g) : void 0;
                if (v === void 0) {
                    v = ivAt(k);
                    if (done)
                        ivMin.set(M[k].g, v);
                }
                return v;
            });
        }
        function iv(K, Sp, expD) {
            const n = now();
            return skewIv(ivAtm(), K, Sp, expD, n.d, n.m);
        }
        function quote(inst, atSpot) {
            const Sp = atSpot == null ? spot() : atSpot;
            if (inst.type === "FUT") {
                const half = isLive() && atSpot == null ? .5 : .5;
                return {
                    mid: Sp,
                    bid: Sp - half,
                    ask: Sp + half,
                    ltp: Sp
                };
            }
            const n = now();
            return optionQuote(inst.type, inst.K, inst.exp, Sp, n.d, n.m, ivAtm());
        }
        function chain(expD, width) {
            const Sp = spot(), atm = Math.round(Sp / 50) * 50, rows = [];
            for (let k = -width; k <= width; k++) {
                const K = atm + k * 50;
                rows.push({
                    K,
                    ce: quote({
                        type: "CE",
                        K,
                        exp: expD
                    }),
                    pe: quote({
                        type: "PE",
                        K,
                        exp: expD
                    })
                });
            }
            return {
                atm,
                rows,
                spot: Sp
            };
        }
        const A = newAccount(opt.lot || 65, 5e5);
        const ikey$1 = ikey;
        const iname = (i) => i.type === "FUT" ? "NIFTY SIM FUT" : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`;
        const stamp = () => {
            const n = now();
            return dlabel(n.d) + " " + hhmm(n.m);
        };
        const view = {
            spot,
            quote: (i) => quote(i),
            T,
            stamp,
            cursor: () => S.cursor,
            iname
        };
        const place$1 = (o) => place(A, view, o);
        /** `inStep`: right after an engine step, so a NIFTY-level order also triggers on any price traded inside that step
        *  (like a real SL-M order, which triggers on any trade). Elsewhere only the price now counts. */
        function check$1(inStep = false) {
            if (opt.remoteFills)
                return;
            const sp = spot(), hi = inStep ? Math.max(sp, eng.hiStep) : sp, lo = inStep ? Math.min(sp, eng.loStep) : sp;
            check(A, view, hi, lo);
        }
        const cancelOrder$1 = (id) => cancelOrder(A, id);
        const closePos$1 = (k) => closePos(A, view, k);
        const mtm$1 = () => mtm(A, view);
        const busy = () => Object.values(A.pos).some((p) => p.q) || A.orders.length > 0;
        /** The paper account as plain data (saved with the market), and putting it back after a reload. */
        const paperState = () => stateOf(A);
        const setPaperState = (st) => setState(A, st);
        S.gen = 0;
        return {
            histInfo,
            S,
            M,
            days,
            DAY,
            TF,
            HD,
            LIVE0,
            INTRA0,
            FIRST_INTRA_G,
            eng,
            sync,
            isLive,
            frontierG,
            curIdx,
            idxOfG,
            liveSteps,
            fwdMinute,
            backMinute,
            setCursor,
            goLive,
            bars,
            vwapAt,
            spot,
            now,
            hhmm,
            dlabel,
            prevClose,
            MON,
            WD,
            bsFull,
            expiries,
            T,
            minsLeft,
            iv,
            ivAtm,
            quote,
            chain,
            A,
            ikey: ikey$1,
            iname,
            place: place$1,
            check: check$1,
            cancelOrder: cancelOrder$1,
            closePos: closePos$1,
            mtm: mtm$1,
            busy,
            paperState,
            setPaperState
        };
    }
    // src/core/mp/TapeEngine.ts
    const clockOf = (t) => {
        const m = 555 + t % 375;
        return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    };
    const emptyCandle = (t, day, o) => ({
        t,
        m: t % 375,
        day,
        time: clockOf(t),
        o,
        h: o,
        l: o,
        c: o,
        v: 0,
        buyV: 0,
        sellV: 0,
        fp: {},
        agg: {},
        pas: {},
        stopV: 0,
        ev: []
    });
    var TapeEngine = class {
        constructor(startPrice) {
            this.SPC = 20;
            this.dayLen = 375;
            /** Steps played since the first competition day (day k starts at k × 7,500). */
            this.step = 0;
            this.candles = [];
            this.cur = null;
            this.log = [];
            this.prints = [];
            this.stops = [];
            this.rtPos = [];
            this.bids = new Map();
            this.asks = new Map();
            this.bidPx = [];
            this.askPx = [];
            this.byId = new Map();
            this.nid = 1;
            this.P = {
                mm: {
                    q: 0,
                    c: 0
                },
                hf: {
                    q: 0,
                    c: 0
                },
                rt: {
                    q: 0,
                    c: 0
                },
                nz: {
                    q: 0,
                    c: 0
                },
                you: {
                    q: 0,
                    c: 0
                },
                bp: {
                    q: 0,
                    c: 0
                }
            };
            this.volEW = 0;
            this.liq = 1;
            this.liqLow = false;
            this.iv = .12;
            this.hf = {
                st: "idle",
                until: 0
            };
            this.dayN = 0;
            this.day0 = {};
            this.ctl = Object.assign({}, SMART_DEFAULTS);
            this.ended = false;
            this.hfPnl0 = 0;
            this.flow = 0;
            this.pending = null;
            this.you = {
                avg: 0,
                real: 0
            };
            this.queue = [];
            /** Each day's first price (after the overnight gap): the first candle opens there. */
            this.openOf = new Map();
            this.last = this.prevClose = this.fair = this.hiStep = this.loStep = this.tail = startPrice;
            const none = () => null;
            this.fn = {
                step: () => this.playOne(),
                market: () => 0,
                limit: none,
                addStop: () => 0,
                cancel: none,
                cancelStop: none,
                cancelWhere: none,
                bestBid: () => this.last,
                bestAsk: () => this.last,
                pnl: () => 0,
                clock: clockOf,
                bs: () => ({
                    p: 0,
                    d: 0,
                    g: 0,
                    th: 0
                }),
                fmt: (p) => p.toFixed(2),
                clusters: none,
                hfLevels: () => [],
                cmd: () => "The Multiplayer market is the same for everyone: it cannot be changed from here."
            };
        }
        /** Completed minutes of day k (from minute 0, or after the minutes already here). */
        addBars(day, bars) {
            this.flushQueue();
            for (const b of bars) {
                const t = this.candles.length;
                if (t < day * 375 || t >= (day + 1) * 375)
                    throw new Error("tape out of order");
                if (t % 375 === 0) {
                    this.prevClose = this.last;
                    this.dayN = day;
                }
                const c = emptyCandle(this.candles.length, day, b[0]);
                c.h = b[1];
                c.l = b[2];
                c.c = b[3];
                c.v = b[4];
                this.candles.push(c);
                this.cur = c;
                this.last = this.tail = this.hiStep = this.loStep = this.fair = b[3];
                this.step = this.candles.length * 20;
            }
        }
        /** Steps of day k from step `from` of that day (`open`: the day's first price, used when from = 0). */
        addSteps(day, from, open, text) {
            const have = this.step + this.queue.length, at = day * DAY_STEPS + from;
            if (at !== have)
                throw new Error(`tape gap: have ${have}, got ${at}`);
            if (from === 0)
                this.openOf.set(day, open);
            const s = decodeSteps(from === 0 ? open : this.tail, text);
            for (let i = 0; i < s.last.length; i++)
                this.queue.push({
                    day,
                    inDay: from + i,
                    last: s.last[i],
                    hi: s.hi[i],
                    lo: s.lo[i],
                    v: s.v[i]
                });
            if (s.last.length)
                this.tail = s.last[s.last.length - 1];
            return s.last.length;
        }
        /** Steps that have arrived and not been played yet. */
        get waiting() {
            return this.queue.length;
        }
        /** The day and step the next text must start at. */
        get next() {
            const at = this.step + this.queue.length;
            return {
                day: Math.floor(at / DAY_STEPS),
                step: at % DAY_STEPS
            };
        }
        playOne() {
            var _a;
            const q = this.queue.shift();
            if (!q)
                return;
            if (q.inDay % 20 === 0) {
                if (q.inDay === 0) {
                    this.prevClose = this.last;
                    this.dayN = q.day;
                }
                const o = q.inDay === 0 ? (_a = this.openOf.get(q.day)) !== null && _a !== void 0 ? _a : q.last : this.last;
                this.cur = emptyCandle(this.candles.length, q.day, o);
                this.candles.push(this.cur);
            }
            const c = this.cur;
            this.hiStep = q.hi;
            this.loStep = q.lo;
            this.last = this.fair = q.last;
            c.h = Math.max(c.h, q.hi);
            c.l = Math.min(c.l, q.lo);
            c.c = q.last;
            c.v += q.v;
            this.step++;
        }
        flushQueue() {
            while (this.queue.length)
                this.playOne();
        }
    };
    // src/core/mp/history.ts
    function historyTail(hseed, start, price0, n = 120) {
        const [y, m, d] = tradingBefore(start).split("-").map(Number);
        const mk = makeMarket(hseed, Object.assign(Object.assign({}, MP_HISTORY), { engine: new TapeEngine(price0), histEnd: new Date(y, m - 1, d), endPrice: price0, remoteFills: true }));
        const tail = mk.M.slice(mk.M.length - n);
        return {
            c: tail.map((b) => b.c),
            d: tail.map((b) => b.d - mk.LIVE0)
        };
    }
    // src/core/mp/server.ts
    const MP_VERSION = 2;
    exports.DAY = DAY;
    exports.DAY_STEPS = DAY_STEPS;
    exports.MP_VERSION = MP_VERSION;
    exports.MpMarket = MpMarket;
    exports.SPC = SPC;
    exports.accountOf = accountOf;
    exports.advance = advance;
    exports.available = available;
    exports.barsOf = barsOf;
    exports.cancelOrder = cancelOrder;
    exports.closePos = closePos;
    exports.dateOfDay = dateOfDay;
    exports.dayIndex = dayIndex;
    exports.decodeSteps = decodeSteps;
    exports.encodeSteps = encodeSteps;
    exports.equity = equity;
    exports.historyTail = historyTail;
    exports.ikey = ikey;
    exports.isTradingDay = isTradingDay;
    exports.istNow = istNow;
    exports.kOf = kOf;
    exports.makeDayTape = makeDayTape;
    exports.mpClock = mpClock;
    exports.newMpAccount = newMpAccount;
    exports.nextTradingDay = nextTradingDay;
    exports.place = place;
    exports.sOf = sOf;
    exports.stateOf = stateOf;
    exports.tradingBefore = tradingBefore;
    exports.tradingOnOrAfter = tradingOnOrAfter;
    return exports;
})({});
