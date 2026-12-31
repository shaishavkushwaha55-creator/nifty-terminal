/**
 * MAARG — Gatekeeper ("Darbaan"), version 19 (31 Dec 2026).
 *   v19: the time of a competition counts only for those who look at it. Until now whoever had the terminal open in another market kept its clock going,
 *        and nobody worked that time out: it could fall a hundred market days behind. A screen that comes back gets the days that it lacks instead of the
 *        whole market once more, and hears how far the market still has to go. Prices, trades and rules stay as they are.
 *   v18: in NIFTY competitions that begin now, what expires on a day is settled at the average of NIFTY from 15:00 to 15:30, as the exchange does it,
 *        and the prices of these options follow that average from 15:00 on. A competition that is running goes on exactly as it began.
 *   v17: in NIFTY competitions that begin now futures and options trade until 15:45, as in the real market since 7 December 2026. The index closes at
 *        15:30: what expires on that day is settled at the price of 15:30. A competition that is running goes on exactly as it began.
 *   v16: the Master can make a player an admin of a competition and hand him single controls: speed, open and close the market, his own role,
 *        requests, removing a player. Capital, charges, the code and the end stay with the Master. Everybody reads in the news who is an admin.
 *   v15: in competitions that begin now the last price of an option is where it traded last: at the bid or at the ask, another one with nearly every
 *        trade. A stop on the premium hears it. The gap between bid and ask is like the real one: a few paise at the money, more deep in the money, in
 *        the first minutes of a day and while NIFTY runs. A competition that is running goes on exactly as it began.
 *   v14: the sizes in the order books of competitions move all the time, at every price at its own moments, as in a real one. Prices, trades and
 *        volume stay as they are, and a competition that is running goes on with every position and order.
 *   v13: competitions can run on a live server (Cloudflare) that stays awake, so an order is filled at once. Google stays the door and the archive: it
 *        signs a ticket for whoever is signed in here, and keeps the results, trades and a safe copy in the tab "_live".
 *   v12: the time of a competition can be changed while it runs: Forward time (the market stays open, the next day follows at once) or Real time
 *        (it opens and closes with the real market); and it can go on while nobody is connected. Signing in no longer holds up orders.
 *   v11: up to three competitions at the same time, each with its own market, players, code and ranking. Orders wait less: a save of somebody's
 *        documents no longer holds up the competitions, and the safe copy of a market is written while the others go on.
 *   v10: competitions that begin now have option prices, nights and trending days like the real NIFTY, and larger limits for the large
 *        roles. One that is running goes on exactly as it began.
 *   v5 to v9: orders that fill until they are done, exits, the advanced panel, charges once per order, the volume of the real market, NAS100
 *        and real market hours in competitions.
 *   v4: registration with a user ID of 4 letters and 4 numbers, a password and an email address; competitions with a live
 *       market that every player and every bot trades in (roles, requests, codes, pause, any hour of the day). The market
 *       code is generated from src/core/arena and works at the end of this file. Emails are seen by you only.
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
var GATE_VERSION = 19;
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
var MAX_NEW_A_DAY = 30;           // registrations in 24 hours (the website is public)
var MAX_PLAYER_ROWS = 3000;       // documents per player (drawings count one each): one player cannot fill the spreadsheet
var TURN_MS = 390000;             // after this a turn that never came back is free again (Google stops a script after 6 minutes)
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
  T0_ = now_();
  var req;
  try { req = JSON.parse(e && e.postData && e.postData.contents || ''); }
  catch (x) { return out_({ ok: false, code: 'bad_request' }); }
  try { return out_(handle_(req || {})); }
  catch (x) { return out_({ ok: false, code: 'server_error', message: String(x && x.message || x) }); }
}

function handle_(req) {
  migrate_();
  switch (req.op) {
    case 'status': { var open = regOpen_(); return Object.assign({ ok: true, version: GATE_VERSION, ready: !!getJson_('auth'), signup: open || signupOpen_() || arCodes_().length > 0, open: open }, req.times ? { times: cacheJson_('times') || [] } : {}); }
    case 'setup': return withLock_(function () { return setupLogin_(req); });
    case 'login': return withLock_(function () { return login_(req); });
    case 'signup': return withLock_(function () { return signup_(req); });
    case 'liveKey': return withLock_(function () { return liveKey_(req); });       // the live server itself asks these two (version 13)
    case 'livePut': return livePut_(req);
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
    case 'put': return ownTurn_('doc:' + s.uid, function () { return putDocs_(s.uid, req.docs || [], String(req.device || '')); });
    case 'remove': return ownTurn_('doc:' + s.uid, function () { return removeDocs_(s.uid, Array.isArray(req.paths) ? req.paths : [req.path]); });      // paths: many at once (app 0.33.0)
    case 'devices': return { ok: true, devices: listSessions_(s) };
    case 'logout': return withLock_(function () { dropSessions_(function (x) { return x.key === s.key; }); activity_(s, 'Signed out', s.label); return { ok: true }; });
    case 'logoutAll': return withLock_(function () { dropSessions_(function (x) { return x.uid === s.uid; }); activity_(s, 'Signed out all devices', ''); return { ok: true }; });
    case 'revoke': return withLock_(function () { return revoke_(s, String(req.session || '')); });
    case 'password': return withLock_(function () { return changePassword_(req, s); });
    case 'profile': return withLock_(function () { return setName_(s, req.name); });
    case 'email': return withLock_(function () { return setEmail_(s, req.email); });
    case 'ar': return arena_(s, req);
    case 'live': return { ok: true, live: liveTicket_(s) };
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
      case 'adminLive': return withLock_(function () { return adminLive_(s, req); });
      case 'adminActivity': return { ok: true, items: readActivity_(req.uid ? String(req.uid) : '', Number(req.limit) || 200) };
      case 'adminSignOut': return withLock_(function () { return adminSignOut_(s, String(req.uid || '')); });
      case 'adminDisable': return withLock_(function () { return adminDisable_(s, String(req.uid || ''), !!req.disabled); });
      case 'adminResetPassword': return withLock_(function () { return adminResetPassword_(s, String(req.uid || '')); });
      case 'adminRename': return withLock_(function () { return adminRename_(s, String(req.uid || ''), req.name); });
      case 'adminDelete': return withLock_(function () { return adminDelete_(s, String(req.uid || ''), String(req.id || '')); });
      case 'adminReg': return withLock_(function () { props_().setProperty('reg', req.open ? 'open' : 'code'); CacheService.getScriptCache().put('reg', req.open ? 'open' : 'code', 300); activity_(s, 'Master Control: registration ' + (req.open ? 'open for everyone' : 'with a code only'), ''); return { ok: true, open: !!req.open }; });
      case 'adminInvites': return { ok: true, invites: listInvites_(), open: regOpen_() };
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
/** New user IDs (v4): exactly 4 letters and 4 numbers, like ABCD1234. Older IDs keep working. */
function newId_(id) { return typeof id === 'string' && /^[A-Za-z]{4}[0-9]{4}$/.test(id); }
/** An email address as text, in lower case; '' when it cannot be one. Whether it belongs to the player is not checked. */
function cleanEmail_(e) { e = typeof e === 'string' ? e.trim().toLowerCase() : ''; return e.length <= 100 && /^[^\s@<>"'`(),;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e) ? e : ''; }
function emailTaken_(email, exceptUid) { var o = owner_(); if (o && o.uid !== exceptUid && o.email === email) return true; return players_().some(function (u) { return u.uid !== exceptUid && u.email === email; }); }
function regOpen_() { var c = CacheService.getScriptCache(), v = c.get('reg'); if (v == null) { v = props_().getProperty('reg') || 'code'; c.put('reg', v, 300); } return v === 'open'; }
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
  return { ok: true, id: a.id, uid: s.uid, name: a.name || a.id, role: s.uid === ADMIN_UID ? 'admin' : 'player', session: s.sid, version: GATE_VERSION, mustChange: !!a.mustChange, email: a.email || '' };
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
  // with a code from the organizer (an invite code, or the code of the competition that runs now), or without one while registration is open
  var code = normCode_(req.invite), inv = invites_(), it = code && inviteLive_(inv[code]) ? inv[code] : null, cup = !!code && !it && arCodes_().indexOf(code) >= 0;
  if (code ? !(it || cup) : !regOpen_()) return code ? failed_('@signup', 'bad_invite') : { ok: false, code: 'invite_needed' };
  if (!newId_(req.id)) return { ok: false, code: 'bad_new_id' };
  var id = req.id.toUpperCase(), lid = id.toLowerCase();
  if (lid === auth.id.toLowerCase() || getJson_('U:' + lid)) return { ok: false, code: 'id_taken' };
  var name = cleanName_(req.name);
  if (!name) return { ok: false, code: 'bad_name' };
  if (nameTaken_(name, null)) return { ok: false, code: 'name_taken' };
  var email = cleanEmail_(req.email);
  if (!email) return { ok: false, code: 'bad_email' };
  if (emailTaken_(email, null)) return { ok: false, code: 'email_taken' };
  if (!validPw_(req.password)) return { ok: false, code: 'bad_password' };
  var all = players_(), since = now_() - 86400000;
  if (all.length >= MAX_PLAYERS) return { ok: false, code: 'full' };
  if (!it && all.filter(function (u) { return (u.created || 0) > since; }).length >= MAX_NEW_A_DAY) return { ok: false, code: 'too_many_today' };
  var uid = newUid_();
  tab_(uid, true);                                       // the player's own, empty tab
  var salt = Utilities.getUuid();
  var acc = { id: id, uid: uid, name: name, email: email, salt: salt, rounds: HASH_ROUNDS, hash: hashPw_(req.password, salt, HASH_ROUNDS), at: now_(), created: now_() };
  if (it) acc.invite = code;
  setJson_('U:' + lid, acc);
  if (it) { it.used = (it.used || 0) + 1; inv[code] = it; setJson_('invites', inv); }
  if (code) clearFails_('@signup');
  acc.lid = lid;
  var r = newSession_(acc, req.label);
  activity_({ uid: uid, id: acc.id, name: name, sid: r.session }, 'Signed up', email + ' · ' + (it ? 'invite ' + showCode_(code) + (it.note ? ' (' + it.note + ')' : '') + ' · ' : cup ? 'code of the competition · ' : '') + String(req.label || ''));
  if (cup) r.cup = true;                                 // the website joins the competition with the same code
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
  acc.name = name; saveAccount_(acc); CacheService.getScriptCache().remove('who:' + s.uid);
  activity_(s, 'Changed name', old + ' → ' + name);
  return { ok: true, name: name };
}

function setEmail_(s, raw) {
  var acc = accountOf_(s), email = cleanEmail_(raw);
  if (!acc) return { ok: false, code: 'signed_out' };
  if (!email) return { ok: false, code: 'bad_email' };
  if (emailTaken_(email, s.uid)) return { ok: false, code: 'email_taken' };
  var old = acc.email || 'none';
  acc.email = email; saveAccount_(acc);
  activity_(s, 'Changed email', old + ' → ' + email);
  return { ok: true, email: email };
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
      email: a.email || '', disabled: !!a.disabled, devices: mine.length, lastSeen: mine.reduce(function (m, x) { return Math.max(m, x.seen || 0); }, 0), mustChange: !!a.mustChange });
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
  var old = p.name; p.name = name; saveAccount_(p); CacheService.getScriptCache().remove('who:' + uid);
  activity_(s, 'Master Control: renamed ' + old, old + ' → ' + name);
  return { ok: true };
}

/** Removes a player's account, devices and tab for good. The user ID must be sent again, so a wrong click cannot do it. */
function adminDelete_(s, uid, id) {
  if (uid === ADMIN_UID) return { ok: false, code: 'not_owner_target' };
  var p = playerByUid_(uid);
  if (!p || p.id.toLowerCase() !== id.trim().toLowerCase()) return { ok: false, code: 'not_found' };
  dropSessions_(function (x) { return x.uid === uid; });
  props_().deleteProperty('U:' + p.lid);
  CacheService.getScriptCache().removeAll(['who:' + uid, 'live:' + uid, 'lock:' + uid]);
  var ss = ss_(), sh = ss.getSheetByName('u_' + uid);
  if (sh) ss.deleteSheet(sh);
  activity_(s, 'Master Control: deleted the account of ' + p.name, p.id + (p.email ? ' · ' + p.email : ''));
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

// ---------------------------------------------------------------- competitions (v4)
// The market, the accounts and the rules are in MAARG_MP.Keeper (generated from src/core/arena, at the end of this file).
// Here are only the places where it keeps things: a quick copy in the cache, a safe copy in the tab "_arena" about once a
// minute, and the requests since then in the Script Property "arlog" (of the second and third competition: "arlog2", "arlog3"). The secret seed is in the safe copy, never in an answer.
var AR_TAB = '_arena';
function arena_(s, req) {
  if (req.m && JSON.stringify(req.m).length > 3000) return { ok: false, code: 'bad_request' };
  var who = who_(s);
  if (!who) return { ok: false, code: 'signed_out' };
  MAARG_MP.zoneSource(zoneOffset_);
  var W = TIMES_ = { start: now_() - T0_, wait: 0, held: 0, busy: 0, read: 0, write: 0, props: 0, sheet: 0 };
  var r = new MAARG_MP.Keeper(arDisk_()).serve({ uid: s.uid, name: who.name, lid: who.id, admin: s.uid === ADMIN_UID }, { m: req.m || null, cur: req.cur === undefined ? undefined : req.cur, past: !!req.past, open: req.open ? String(req.open) : undefined, c: req.c ? String(req.c) : undefined });
  if (req.m && r.r && r.r.ok && AR_LOG[req.m.a]) activity_(s, 'Competition: ' + AR_LOG[req.m.a], String(req.m.a === 'create' ? req.m.name : (r.hello ? r.hello.name + ': ' : '') + (r.r.msg || '')).slice(0, 120));      // the answer names the player, the role and the capital
  if (req.lt) { var t = liveTicket_(s); if (t) r.live = t; }      // the same answer opens the door of the live server
  W.all = now_() - T0_;
  if (Math.random() < 0.05) note_(req.m ? 'request' : req.cur === undefined ? 'list' : 'look', W);
  return r;
}
var T0_ = 0, TIMES_ = {};
/** Where the time goes, in ms, for about every 20th request: numbers only, the last 60. {"op":"status","times":1} gives them back (version 12; Google does not show the log of a website's requests). */
function note_(kind, W) { try { var l = cacheJson_('times') || []; l.push([now_(), kind, W.start, W.wait, W.held, W.busy, W.read, W.write, W.props, W.sheet, W.all]); CacheService.getScriptCache().put('times', JSON.stringify(l.slice(-60)), 21600); } catch (x) { /* only for measuring */ } }
/** Runs f and adds its milliseconds to one of these numbers. */
function timed_(k, f) { var a = now_(); try { return f(); } finally { TIMES_[k] += now_() - a; } }
/** Minutes east of UTC in a time zone at a moment, from Google's time zone database: no date of a clock change is written down anywhere (version 9). */
function zoneOffset_(zone, ms) { var z = Utilities.formatDate(new Date(ms), zone, 'Z'); return (z.charAt(0) === '-' ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5))); }
var AR_LOG = { create: 'created', start: 'started', pause: 'paused', resume: 'resumed', end: 'ended', speed: 'speed changed', join: 'joined or asked to join', leave: 'left', approve: 'request approved', reject: 'request turned down', assign: 'role given', remove: 'player removed', askRole: 'asked for a role', admin: 'admin controls' };
/** Name and ID of a signed-in person without reading the properties at every request (Google allows 50,000 reads a day). */
function who_(s) {
  var c = CacheService.getScriptCache(), v = cacheJson_('who:' + s.uid);
  if (!v) { var a = accountOf_(s); if (!a) return null; v = { name: a.name || a.id, id: a.id }; c.put('who:' + s.uid, JSON.stringify(v), 21600); }
  return v;
}
/** The codes of the competitions that run now (none: no competition, or its code is switched off): each also opens the registration, so a friend needs one code only. */
function arCodes_() { try { return new MAARG_MP.Keeper(arDisk_()).codes().map(normCode_); } catch (x) { return []; } }
function arTab_(name) {
  var ss = ss_(), n = name || AR_TAB, sh = ss.getSheetByName(n);
  if (!sh) { sh = ss.insertSheet(n, ss.getNumSheets()); writeRow_(sh, 1, ['path', 'savedAt', 'json'], 3); }
  return sh;
}
function arRow_(sh, path) { var r = pathsOf_(sh).indexOf(path); return r < 1 ? null : jsonOfRow_(sh.getRange(r + 1, 1, 1, Math.max(3, sh.getLastColumn())).getValues()[0]); }
function arRowPut_(sh, path, json) {
  var paths = pathsOf_(sh), r = paths.indexOf(path), parts = pieces_(json), width = Math.max(3, 2 + parts.length, sh.getLastColumn());
  var vals = [path, String(now_())].concat(parts); while (vals.length < width) vals.push('');
  writeRow_(sh, r < 1 ? paths.length + 1 : r + 1, vals, width);
}
function arDisk_() {
  var c = CacheService.getScriptCache();
  return {
    now: now_,
    random: function () { return parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) >>> 0; },
    id: function () { return Utilities.getUuid().replace(/-/g, '').slice(0, 7); },
    cacheGet: function (k) { return c.get(k); },
    cachePut: function (k, v) { c.put(k, v, 21600); },
    cacheAll: function (keys) { return timed_('read', function () { return c.getAll(keys); }); },
    cachePutAll: function (o) { timed_('write', function () { c.putAll(o, 21600); }); },
    rowGet: function (path) { return timed_('sheet', function () { return arRow_(arTab_(), path); }); },
    rowPut: function (path, json) { timed_('sheet', function () { arRowPut_(arTab_(), path, json); }); },
    /** The same row as the live server wrote it (a tab of its own, so the two never write in the same place). */
    other: function (path) { return timed_('sheet', function () { var sh = ss_().getSheetByName(LIVE_TAB); return sh ? arRow_(sh, path) : null; }); },
    others: function () { var v = props_().getProperty('liveplates') || '[]'; c.put('arlive', v, 21600); return JSON.parse(v); },
    logGet: function (at) { return timed_('props', function () { return props_().getProperty('arlog' + at); }); },
    logPut: function (at, v) { timed_('props', function () { if (v == null) props_().deleteProperty('arlog' + at); else props_().setProperty('arlog' + at, v); }); },
    turn: function (wait, f) {
      var l = LockService.getScriptLock(), got = timed_('wait', function () { return l.tryLock(wait); });
      if (!got) { TIMES_.busy++; return null; }
      return timed_('held', function () { try { return f(); } finally { l.releaseLock(); } });
    }
  };
}

// ---------------------------------------------------------------- the live server (version 13)
// A competition can run on a server that stays awake (src/live, on Cloudflare). Google does not run its market, but stays the door and the archive:
//  - who is signed in here gets a ticket: name, ID and role, signed, for one entry within two minutes. No password goes there, and no email.
//  - the key for the signature is made when the Master pairs the two. It goes to the live server once, and never to a browser.
//  - the live server sends the results, trades and a safe copy here (tab "_live"), and what stands on its doors: for the list, and for the codes
//    that open the registration.
var LIVE_TAB = '_live';
function liveTicket_(s) {
  var L = getJson_('live'), who = L && L.key ? who_(s) : null;
  if (!who) return null;
  var text = Utilities.base64EncodeWebSafe(JSON.stringify({ u: s.uid, n: who.name, i: who.id, a: s.uid === ADMIN_UID ? 1 : 0, x: now_() + 120000, r: Utilities.getUuid() }), Utilities.Charset.UTF_8).replace(/=+$/, '');
  return { url: L.url, on: !!L.on, ticket: text + '.' + hmac_(L.key, text) };
}
function hmac_(key, text) { return Utilities.computeHmacSha256Signature(text, key).map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join(''); }
/** The Master: {} what is set; { url } a code to pair with, for two minutes; { on } where new competitions run; { off } parts the two. */
function adminLive_(s, req) {
  var L = getJson_('live');
  if (req.url != null) {
    var url = String(req.url).trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url)) return { ok: false, code: 'bad_url' };
    var code = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    CacheService.getScriptCache().put('livepair', JSON.stringify({ code: code, url: url }), 120);
    return { ok: true, code: code, url: url };
  }
  if (req.off) { props_().deleteProperty('live'); props_().deleteProperty('liveplates'); CacheService.getScriptCache().removeAll(['arlive', 'livepair']); activity_(s, 'Live server: disconnected', L ? L.url : ''); return { ok: true, live: null }; }
  if (L && req.on != null) { L.on = !!req.on; setJson_('live', L); activity_(s, 'Live server: new competitions run ' + (L.on ? 'there' : 'on Google'), ''); }
  return { ok: true, live: L ? { url: L.url, on: !!L.on, at: L.at } : null };
}
/** The live server asks for the key, with the code that the Master's screen has just given it. */
function liveKey_(req) {
  var p = cacheJson_('livepair');
  if (!p || !same_(String(req.code || ''), p.code)) return { ok: false, code: 'bad_code' };
  CacheService.getScriptCache().remove('livepair');
  var key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), was = getJson_('live');
  setJson_('live', { url: p.url, key: key, on: !!(was && was.on && was.url === p.url), at: now_() });
  activity_({ uid: ADMIN_UID }, 'Live server: connected', p.url);
  return { ok: true, key: key };
}
/** Rows, door plates and log lines from the live server. */
function livePut_(req) {
  var L = getJson_('live');
  if (!L || !same_(String(req.key || ''), L.key)) return { ok: false, code: 'forbidden' };
  var rows = Array.isArray(req.rows) ? req.rows.slice(0, 200) : [], sh = rows.length ? arTab_(LIVE_TAB) : null;
  rows.forEach(function (r) { var p = String(r && r.p), j = String(r && r.j); if (/^arena\/(live(\/[23])?|index|a[a-z0-9]{4,16}\/(end|trades\/[A-Za-z0-9]{1,20}))$/.test(p) && (j.charAt(0) === '{' || j.charAt(0) === '[')) arRowPut_(sh, p, j); });
  if (Array.isArray(req.plates)) { var v = JSON.stringify(req.plates.slice(0, 3)); if (v.length < 9000) { props_().setProperty('liveplates', v); CacheService.getScriptCache().put('arlive', v, 21600); } }
  (Array.isArray(req.log) ? req.log.slice(0, 100) : []).forEach(function (x) { if (Array.isArray(x)) activity_({ uid: String(x[0]), id: String(x[1]), name: String(x[2]) }, String(x[3]).slice(0, 60), String(x[4]).slice(0, 200)); });
  return { ok: true, rows: rows.length };
}

// ---------------------------------------------------------------- activity log (tab "_activity")
/** One row per event. Best effort: a problem here never stops the request itself. While this request holds the lock the row waits until the lock is free again: the
 *  spreadsheet takes a second or more, and everybody else would wait for it (version 12). */
var HELD_ = 0, LATER_ = [];
function activity_(who, event, detail) { if (HELD_) LATER_.push([now_(), who, event, detail]); else activityRow_(now_(), who, event, detail); }
function activityRow_(at, who, event, detail) {
  try {
    var ss = ss_(), sh = ss.getSheetByName(ACT_TAB);
    if (!sh) { sh = ss.insertSheet(ACT_TAB, ss.getNumSheets()); sh.appendRow(['time', 'uid', 'user', 'name', 'event', 'detail', 'device']); }
    var name = who.name;
    if (name == null) { var a = accountOf_(who); name = a ? a.name || a.id : ''; who.id = who.id || (a && a.id) || ''; }
    sh.appendRow([at, txt_(who.uid), txt_(who.id || ''), txt_(name), txt_(event), txt_(String(detail || '').slice(0, 200)), txt_(who.sid || '')]);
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

/** Which device runs this user's market (the lock document), from the cache or the sheet. open: gives the sheet and its paths. */
function lockOf_(uid, open) {
  var c = CacheService.getScriptCache(), hit = c.get('lock:' + uid);
  if (hit) { try { return JSON.parse(hit).lock; } catch (x) { /* read it again */ } }
  var o = open(), sh = o.sh, paths = o.paths, lock = null, i = paths.indexOf(LOCK_PATH);
  if (i > 0) { try { lock = JSON.parse(jsonOfRow_(sh.getRange(i + 1, 1, 1, Math.max(3, sh.getLastColumn())).getValues()[0])).data; } catch (x) { lock = null; } }
  c.put('lock:' + uid, JSON.stringify({ lock: lock }), 21600);
  return lock;
}

function putDocs_(uid, docs, device) {
  var noted = [];
  try { return writeDocs_(uid, docs, device, noted); } finally { logChanges_(uid, noted, false); }          // also when a later document of the same request is refused
}
function writeDocs_(uid, docs, device, noted) {
  var sh = null, paths = null, lock = null, lockRead = false, cache = CacheService.getScriptCache();
  /** The sheet is opened by the first document that needs it: where the market is (every 2 s while SIM plays) does not. */
  function open() {
    if (!sh) { sh = tab_(uid, true); paths = pathsOf_(sh); if (!paths.length) { writeRow_(sh, 1, ['path', 'savedAt', 'json'], 3); paths = ['path']; } }
    return { sh: sh, paths: paths };
  }
  for (var d = 0; d < docs.length; d++) {
    var doc = docs[d], path = String(doc && doc.path || '');
    if (!path || path.charAt(0) === '_' || typeof doc.json !== 'string') return { ok: false, code: 'bad_request' };
    // Only the device that runs the market may change the market.
    if (path.indexOf('sim/') === 0) {
      if (!lockRead) { lock = lockOf_(uid, open); lockRead = true; }
      if (lock && lock.deviceId !== device && now_() - Date.parse(lock.at) < LOCK_STALE_MS) return { ok: false, code: 'not_holder', lock: lock };
    }
    if (path === LIVE_PATH && doc.json.length < 90000) {          // every 2 s while playing: the cache, not the sheet
      cache.put('live:' + uid, doc.json, LOG_TTL);
      noted.push(path);
      continue;
    }
    var parts = pieces_(doc.json);
    if (parts.length > MAX_COLS - 2) return { ok: false, code: 'too_large', path: path };
    open();
    var r = paths.indexOf(path);
    if (r < 1) { r = paths.indexOf('', 1); if (r < 1) r = paths.length; }       // a free row (left by a removed document) or a new one
    if (uid !== ADMIN_UID && r >= MAX_PLAYER_ROWS) return { ok: false, code: 'too_many_docs' };
    var width = Math.max(3, 2 + parts.length, sh.getLastColumn());
    var vals = [path, String(doc.savedAt || '')].concat(parts);
    while (vals.length < width) vals.push('');
    writeRow_(sh, r + 1, vals, width);
    paths[r] = path;
    if (path === LOCK_PATH) { try { lock = JSON.parse(doc.json).data; lockRead = true; cache.put('lock:' + uid, JSON.stringify({ lock: lock }), 21600); } catch (x) { cache.remove('lock:' + uid); } }
    noted.push(path);
  }
  return { ok: true };
}

/** One document, or many at once ("Remove all drawings"): one look at the sheet for all of them. */
function removeDocs_(uid, list) {
  var sh = tab_(uid, false), cache = CacheService.getScriptCache(), want = {}, gone = [];
  for (var k = 0; k < list.length && k < 3000; k++) { var p = String(list[k] || ''); if (p && !want['p:' + p]) { want['p:' + p] = 1; gone.push(p); } }
  if (want['p:' + LIVE_PATH]) cache.remove('live:' + uid);
  if (want['p:' + LOCK_PATH]) cache.remove('lock:' + uid);
  if (sh && gone.length) {
    var paths = pathsOf_(sh), width = Math.max(3, sh.getLastColumn()), blank = [];
    while (blank.length < width) blank.push('');
    for (var i = 1; i < paths.length; i++) if (want['p:' + paths[i]]) writeRow_(sh, i + 1, blank, width);
  }
  logChanges_(uid, gone, true);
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
/** Called inside the write lock after every write or removal: one note for all documents of a request. */
function logChanges_(uid, list, removed) {
  if (!list.length) return;
  var log = readLog_(uid) || { start: now_(), items: [] };
  for (var i = 0; i < list.length; i++) log.items.push({ p: list[i], t: now_(), r: removed ? 1 : 0 });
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
  HELD_++;
  try { return fn(); } finally { HELD_--; l.releaseLock(); while (!HELD_ && LATER_.length) activityRow_.apply(null, LATER_.shift()); }
}
/** One after another for one thing, the documents of one person, while everybody else goes on (version 11). Google has a single lock for the whole script:
 *  it is held only for the moment in which the turn is taken. Before, each save of a document also held up every order of a competition. */
function ownTurn_(name, fn) {
  var c = CacheService.getScriptCache(), l = LockService.getScriptLock(), key = 'turn:' + name, mine = Utilities.getUuid(), end = now_() + 20000, got = false;
  while (!got) {
    l.waitLock(Math.max(1, end - now_()));
    try { var v = c.get(key); got = !v || now_() - Number(v.split('|')[1]) > TURN_MS; if (got) c.put(key, mine + '|' + now_(), 21600); } finally { l.releaseLock(); }
    if (!got) { if (now_() >= end) throw new Error('Another save is still running'); Utilities.sleep(80); }
  }
  try { return fn(); } finally { var w = c.get(key); if (w && w.indexOf(mine) === 0) c.remove(key); }
}

// ======================================================================================================
// Multiplayer market code (generated from src/core/mp by scripts/build-server.mjs; do not edit here).
// build ee33661610f14d14 from: scripts/build-server.mjs, server/gatekeeper.gs, src/core/arena/advanced.ts, src/core/arena/breath.ts, src/core/arena/engine.ts, src/core/arena/flow.ts, src/core/arena/history.ts, src/core/arena/host.ts, src/core/arena/keeper.ts, src/core/arena/optionMarket.ts, src/core/arena/prices.ts, src/core/arena/prints.ts, src/core/arena/rules.ts, src/core/arena/world.ts, src/core/calc/charges.ts, src/core/exits.ts, src/core/markets.ts, src/core/mp/TapeEngine.ts, src/core/mp/fills.ts, src/core/mp/history.ts, src/core/mp/server.ts, src/core/mp/tape.ts, src/core/sim/engine.ts, src/core/sim/history.ts, src/core/sim/lab.ts, src/core/sim/market.ts, src/core/sim/nseHolidays.ts, src/core/sim/paper.ts, src/core/sim/pricing.ts, src/core/time.ts
// ======================================================================================================
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var MAARG_MP = (function (exports) {
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const b36 = (n) => Math.round(n).toString(36);
    const n36 = (s) => parseInt(s, 36);
    function packFoot(f) {
        const p = Object.keys(f).map(Number);
        if (!p.length)
            return "";
        const out = [], hi = Math.max(...p), lo = Math.min(...p);
        for (let x = lo; x <= hi; x++) {
            const r = f[x];
            out.push(!r ? "" : r[1] ? `${r[0] ? b36(r[0]) : ""}.${b36(r[1])}` : b36(r[0]));
        }
        return `${b36(lo)}|${out.join(",")}`;
    }
    function openFoot(t) {
        const f = {}, i = t.indexOf("|");
        if (i < 0)
            return f;
        let p = n36(t.slice(0, i));
        for (const x of t.slice(i + 1).split(",")) {
            if (x) {
                const [b, s] = x.split(".");
                f[p] = [b ? n36(b) : 0, s ? n36(s) : 0];
            }
            p++;
        }
        return f;
    }
    function packHeat(h, unit = 1) {
        return `${b36(h.lo)}|${Array.from(h.q, (x) => b36(Math.max(0, Math.min(1295, x / unit))).padStart(2, "0")).join("")}${unit > 1 ? "|" + b36(unit) : ""}`;
    }
    function openHeat(t) {
        const [lo, x, u] = t.split("|");
        if (x == null)
            return null;
        const q = [], unit = u ? n36(u) : 1;
        for (let k = 0; k + 1 < x.length; k += 2)
            q.push(n36(x.slice(k, k + 2)) * unit);
        return {
            lo: n36(lo),
            q
        };
    }
    function N$1(x) {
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
        const c = Sp * N$1(d1) - K * N$1(d2), p = c - Sp + K;
        return {
            p: Math.max(0, type === "CE" ? c : p),
            d: type === "CE" ? N$1(d1) : N$1(d1) - 1,
            g: nd / (Sp * v),
            th: -Sp * nd * iv / (2 * Math.sqrt(T)) / 252,
            vega: Sp * nd * Math.sqrt(T) / 100
        };
    }
    const minsLeftAt = (expD, d, m) => (expD - d) * 375 + (374 - m);
    function timeToExpiry(expD, d, m) {
        const left = minsLeftAt(expD, d, m);
        return left <= 0 ? 0 : (left + Math.max(0, expD - d) * 67) / 94500;
    }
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
    function ivAtmAt(i, ivAt) {
        let num = 0, den = 0, w = 1;
        for (let k = i; k >= 0 && k > i - 60; k--, w *= .9) {
            num += w * ivAt(k);
            den += w;
        }
        return num / den;
    }
    const EVEN = {
        time: timeToExpiry,
        near: .1,
        night: 67
    };
    function skewIv(atm, K, Sp, expD, d, m, M = EVEN) {
        const k = Math.log(K / Sp), td = Math.max(.3, minsLeftAt(expD, d, m) / 375);
        return Math.max(.05, atm * (1 + M.near * Math.exp(-td / 2)) - .6 * k + 4 * k * k);
    }
    const COUNTS = (() => {
        const x = Array.from({ length: 375 }, (_, m) => (.75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp((m - 375) / 40)) ** 2), a = x.reduce((p, q) => p + q, 0) / 375;
        return x.map((v) => v / a);
    })();
    const inDay = (m) => Math.max(0, Math.min(374, m));
    const TAIL = .3;
    const countOf = (m) => m >= 375 ? TAIL * TAIL / .8087 : COUNTS[inDay(m)];
    const SIM_VOL = {
        one: .00797 ** 2 / 375,
        k: 1.12,
        late: .25
    };
    const CUP_VOL = {
        one: .00528 ** 2 / 375,
        k: 1.38,
        late: .5
    };
    const VOL = {
        fast: 1 - 2 ** (-1 / 60),
        slow: 1 - 2 ** (-1 / 1500),
        part: .25,
        fall: 4,
        low: .05,
        high: .9
    };
    const newVol = (price, B) => ({
        f: B.one,
        s: B.one,
        e: Math.log(price)
    });
    function volStep(v, c, p, m, lv = 1) {
        const x = p == null ? null : (Math.log(c / p) / lv) ** 2 / countOf(m);
        return {
            f: x == null ? v.f : v.f + VOL.fast * (x - v.f),
            s: x == null ? v.s : v.s + VOL.slow * (x - v.s),
            e: v.e + VOL.slow * (Math.log(c) - v.e)
        };
    }
    function volNow(v, B, last, p, m, lv = 1) {
        let f = v.f, s = v.s;
        if (p != null && last !== p) {
            const x = (Math.log(last / p) / lv) ** 2 / countOf(m);
            if (x > f)
                f += VOL.fast * (x - f);
            if (x > s)
                s += VOL.slow * (x - s);
        }
        return Math.min(VOL.high, Math.max(VOL.low, lv * B.k * Math.sqrt((VOL.part * f + (1 - VOL.part) * s) * 375 * 252) * Math.exp(-VOL.fall * (Math.log(last) - v.e))));
    }
    const volAt = (atm, last, S) => S === last ? atm : Math.min(VOL.high, Math.max(VOL.low, atm * Math.pow(last / S, VOL.fall)));
    const models = new Map();
    function modelOf(B, lv = 1) {
        let of = models.get(B);
        if (!of)
            models.set(B, of = new Map());
        const had = of.get(lv);
        if (had)
            return had;
        const left = new Array(375), mean = new Array(375), night = 67 / Math.max(.2, lv) ** 2;
        let sum = 0, part = 0;
        for (let m = 374; m >= 0; m--) {
            const f = 1 - B.late * (1 - sum / 375) ** 2;
            left[m] = sum * f;
            mean[m] = part * f;
            sum += COUNTS[m];
            part += COUNTS[m] * countsAt(m) ** 2;
        }
        const lost = 375 - part;
        const at = (m) => inDay(Math.floor(m)), over = (expD, d, m) => minsLeftAt(expD, d, m) <= 0, year = 94500;
        const M = {
            near: .03,
            night,
            time: (expD, d, m) => over(expD, d, m) ? 0 : ((expD - d) * (375 + night) + left[at(m)]) / year,
            mean: (expD, d, m) => over(expD, d, m) ? 0 : (expD > d ? (expD - d) * (375 + night) + left[at(m)] - lost : mean[at(m)]) / year
        };
        if (of.size > 60)
            of.clear();
        of.set(lv, M);
        return M;
    }
    const countsAt = (m) => Math.max(0, Math.min(1, (375 - m) / 30));
    function averaged(M, on, sum) {
        const END = 375;
        return Object.assign(Object.assign({}, M), { time: (e, d, m) => (M.mean && on(e) ? M.mean : M.time)(e, d, m), end: (S, e, d, m, last = S, ahead = 0) => {
                const at = d > e ? END : d === e ? Math.min(END, Math.floor(m)) : -1;
                if (at < 345 || !on(e))
                    return null;
                const known = ahead > 0 ? Math.max(345, Math.min(at, at - ahead)) : at, left = END - at;
                let s = sum(e, known) + left * S;
                for (let j = known; j < at; j++)
                    s += last + (S - last) * (ahead - at + j + 1) / (ahead + 1);
                return {
                    F: s / 30,
                    w: left / 30
                };
            } });
    }
    const settledAt = (sum) => r05(sum / 30);
    const settledValue = (i, avg, last) => {
        const S = avg !== null && avg !== void 0 ? avg : last, v = Math.max(0, i.type === "CE" ? S - i.K : i.K - S);
        return avg == null ? v : r05(v);
    };
    const meanText = (avg) => avg.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    const settledWhy = (avg) => avg == null ? "Expiry settlement (intrinsic value)" : `Expiry settlement (average ${meanText(avg)})`;
    const r05 = (x) => Math.round(x * 20) / 20;
    function stirOf(B, atm, m, move) {
        const level = Math.min(5, Math.max(.5, atm / (B.k * Math.sqrt(B.one * 375 * 252)))), usual = .8 * Math.sqrt(B.one * countOf(m)) * level;
        return (1 + 2 * Math.exp(-inDay(m) / 6)) * Math.pow(level, .7) * (1 + .6 * Math.min(3, Math.max(0, Math.abs(move) / usual - 1)));
    }
    const lately = (now, before, part) => Math.max(Math.abs(now), Math.abs(before) * (1 - part));
    function gapOf(type, K, S, delta, T, stir) {
        if (T <= 0)
            return .05;
        const far = Math.max(1, T * 84), inside = (type === "CE" ? S - K : K - S) / S * 100, w = inside > 0 ? Math.min(20, Math.exp(1.29 * inside / Math.sqrt(far))) : Math.min(1, Math.abs(delta) * 2);
        return Math.max(.05, r05((.04 + .11 * w * Math.pow(far, .6)) * stir));
    }
    function optionQuote(type, K, expD, Sp, d, m, atm, M = EVEN, stir) {
        var _a;
        const e = (_a = M.end) === null || _a === void 0 ? void 0 : _a.call(M, Sp, expD, d, m), F = e ? e.F : Sp, w = e ? e.w : 1, t = M.time(expD, d, m), vol = skewIv(atm, K, F, expD, d, m, M), g = bsFull(F, K, t, vol, type);
        const mid = Math.max(.05, r05(g.p)), sp = stir == null ? Math.max(.05, r05(mid * .004)) : gapOf(type, K, F, g.d, t, stir), low = Math.max(.05, r05((stir == null ? mid : g.p) - sp / 2));
        const perDay = expD > d ? (375 + M.night) / 375 : 1;
        return {
            mid,
            ltp: mid,
            bid: low,
            ask: stir == null ? r05(mid + sp / 2) : r05(low + sp),
            iv: vol,
            delta: g.d * w,
            gamma: g.g * w * w,
            theta: g.th * perDay * w * w,
            vega: g.vega,
            T: t,
            expired: t <= 0
        };
    }
    function planned$1(P, c, Sp, now, g, day) {
        var _a;
        const d = Math.floor(g / day), e = (_a = P.end) === null || _a === void 0 ? void 0 : _a.call(P, Sp, c.exp, d, g - d * day, now.last, g - now.g), F = e ? e.F : Sp, w = e ? e.w : 1, v = skewIv(now.vol, c.K, F, c.exp, now.d, now.m, P), x = bsFull(F, c.K, now.t, v, c.type);
        return {
            p: x.p,
            d: x.d * w,
            g: x.g * w * w,
            th: x.th * w * w,
            vega: x.vega,
            iv: v
        };
    }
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
    const DEEP_LOTS = 67500;
    const USUAL = .617;
    const DEEP$1 = [
        32,
        41,
        49,
        53,
        57,
        58,
        58,
        58,
        57,
        55,
        53,
        50,
        47,
        44,
        41,
        37,
        34,
        31,
        29,
        28,
        26,
        24,
        23,
        21
    ];
    const LOTS_A_DAY = 44400;
    const NIFTY_DAY = {
        DAY: 375,
        open: 555,
        len: () => 375,
        busy: null,
        unit: 1,
        word: "lots"
    };
    function makeSim(seed, opts) {
        var _a, _b, _c, _d;
        opts = opts || {};
        const X = (_a = opts.market) !== null && _a !== void 0 ? _a : NIFTY_DAY, VOL = (_b = X.vol) !== null && _b !== void 0 ? _b : 1, NEWS = (_c = X.news) !== null && _c !== void 0 ? _c : 1;
        let U = X.unit, sold = 0, due = 0, shove = 0, B = 1, minute = 0, today = 1, hot = 0, size = 0, sized = -1;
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
            dayLen: X.DAY,
            step: 0,
            last: start,
            prevClose: start,
            fair: start,
            hiStep: start,
            loStep: start,
            bids: new Map(),
            asks: new Map(),
            bidPx: [],
            askPx: [],
            byId: new Map(),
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
        const hm = (m) => {
            m += X.open;
            return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
        }, clock = (t) => { var _a, _b; return hm((_b = (_a = S.candles[t]) === null || _a === void 0 ? void 0 : _a.m) !== null && _b !== void 0 ? _b : t % X.DAY); };
        const Z = (q) => B === 1 ? q : Math.max(1, Math.round(q * B)), amount = (q) => U === 1 ? `${q} lots` : `${Math.round(q * U).toLocaleString("en-IN")} ${X.word}`;
        const log = (k, msg) => {
            const t = S.cur ? S.cur.t : 0;
            S.log.unshift({
                t,
                g: S.cur ? S.cur.day * X.DAY + S.cur.m : 0,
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
            const n = U === 1 ? f : Math.max(1, Math.round(f * U));
            sold += f;
            c.h = Math.max(c.h, px);
            c.l = Math.min(c.l, px);
            c.c = px;
            c.v += n;
            const b = c.fp[px] || (c.fp[px] = [0, 0]);
            b[s > 0 ? 0 : 1] += n;
            c.agg[taker] = (c.agg[taker] || 0) + n;
            c.pas[maker] = (c.pas[maker] || 0) + n;
            if (fromStop)
                c.stopV += n;
            if (s > 0)
                c.buyV += n;
            else
                c.sellV += n;
            if (taker !== "mm")
                S.flow += s * f * .1 / B;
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
                pr.f += n;
            else {
                S.prints.push({
                    px,
                    f: n,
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
                    if (size && r.o === owner)
                        return rem;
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
        const push = (x) => {
            shove = clamp(shove + x, -30, 30);
        };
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
                if (size)
                    push(st.s * st.q / B * .03);
                if (st.cb)
                    st.cb(st);
            }
            if (cq >= (size ? 100 : 60) * B)
                log("cascade", `${amount(cq)} of stop orders triggered near ${fmt(first)}, turned into market orders and ate through the book; price reached ${fmt(S.last)}`);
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
            const t = S.candles.length, m = minute++;
            if (X.busy) {
                if (m === 0) {
                    today = Math.exp(randn() * .16 - .0128) * (due ? clamp(1 - (sold / due - 1) * .8, .75, 1.3) : 1);
                    due += LOTS_A_DAY * X.len(S.dayN) / X.DAY;
                }
                hot *= .8;
                size = S.deep = USUAL;
                if (!S.P.hg)
                    S.P.hg = {
                        q: 0,
                        c: 0
                    };
                if (S.ctl.per)
                    U = S.ctl.per / LOTS_A_DAY;
                S.unit = U;
                B = size * X.busy(m, X.len(S.dayN)) * today * (1 + Math.min(2.2, hot));
            }
            else if (S.ctl.fut) {
                if (m === 0 || sized !== S.ctl.fut) {
                    size = clamp(S.ctl.fut * 1e7 / (S.last * 65) / DEEP_LOTS, .1, 6);
                    if (m === 0 || sized < 0)
                        today = Math.exp(randn() * .1 - .005);
                    sized = S.ctl.fut;
                    S.deep = size;
                    if (!S.P.hg)
                        S.P.hg = {
                            q: 0,
                            c: 0
                        };
                }
                B = size * today * tod(m) / .877;
            }
            S.cur = {
                t,
                m,
                day: S.dayN,
                time: hm(m),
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
            if (S.ctl.iv && S.ctl.vol !== 1)
                S.cur.lv = S.ctl.vol;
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
            const liq = clamp((1.55 - S.volEW * (size ? .65 : 1) * .5) * S.ctl.mm, .15, 2.2);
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
            if (size)
                return deepQuotes(inv / size, liq);
            const half = S.volEW / S.ctl.mm < 1.1 ? 0 : Math.round(S.volEW * .7 / S.ctl.mm);
            const center = S.last - inv / B * .025 + clamp(S.flow * .12, -3, 3) + clamp((S.fair - S.last) * .9, -6, 6);
            const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half;
            const at = inv / B, bf = at > 320 ? .15 : at > 160 ? .5 : 1, af = at < -320 ? .15 : at < -160 ? .5 : 1;
            for (let i = 0; i < 14; i++) {
                const base = (5 + 2.6 * i) * liq * B;
                limit("mm", 1, b0 - i, Math.max(1, Math.round(base * bf * (.8 + rnd() * .4))), null, true);
                limit("mm", -1, a0 + i, Math.max(1, Math.round(base * af * (.8 + rnd() * .4))), null, true);
            }
        }
        function deepQuotes(inv, liq) {
            const vw = S.volEW * .65, half = vw / S.ctl.mm < 1.1 ? 0 : Math.round(vw * .7 / S.ctl.mm), to = S.fair + shove - clamp(inv * .0075, -8, 8) + clamp(S.flow * .037, -3, 3), center = S.last + clamp((to - S.last) * .9, -6, 6);
            const b0 = Math.floor(center) - half, a0 = Math.floor(center) + 1 + half, bf = inv > 1600 ? .3 : inv > 800 ? .6 : 1, af = inv < -1600 ? .3 : inv < -800 ? .6 : 1, D = liq * (.75 * size + .25 * B);
            stale(1, b0);
            stale(-1, a0);
            for (let i = 0; i < DEEP$1.length; i++) {
                limit("mm", 1, b0 - i, Math.max(1, Math.round(DEEP$1[i] * D * bf * (.8 + rnd() * .4))), null, true);
                limit("mm", -1, a0 + i, Math.max(1, Math.round(DEEP$1[i] * D * af * (.8 + rnd() * .4))), null, true);
            }
        }
        function stale(s, lim) {
            const book = s > 0 ? S.asks : S.bids, pxs = s > 0 ? S.askPx : S.bidPx;
            while (pxs.length && (s > 0 ? pxs[0] <= lim : pxs[0] >= lim)) {
                const px = pxs[0], qu = book.get(px);
                if (qu.some((r) => r.o !== "hg" && r.o !== "nz"))
                    return;
                for (const r of qu) {
                    trade(px, r.q, s, "mm", r.o, false);
                    S.byId.delete(r.id);
                }
                book.delete(px);
                pxs.shift();
            }
        }
        function nzStep() {
            const wait = size ? "hg" : "nz";
            cancelWhere((o) => (o.o === "nz" || o.o === "hg") && o.exp <= S.step);
            for (let k = 0; k < 3; k++)
                if (rnd() < .27) {
                    const pb = size ? .5 + clamp((S.fair - S.last) / 12, -1, 1) * .25 : .5 + clamp((S.fair - S.last) / 30, -1, 1) * .2;
                    market("nz", rnd() < pb ? 1 : -1, Z(ri(1, 7)));
                }
            if (rnd() < .5) {
                const s = rnd() < .5 ? 1 : -1;
                limit(wait, s, S.last - s * ri(1, 9), Z(ri(2, 14)), { exp: S.step + ri(5, 40) }, !!size);
            }
            if (size && rnd() < .1) {
                const s = rnd() < .5 ? 1 : -1;
                limit("hg", s, S.last - s * ri(8, 60), Z(ri(6, 24)), { exp: S.step + ri(200, 1600) }, true);
            }
            if (size) {
                const q = S.P.hg.q;
                if (rnd() < Math.abs(q) / (15e3 * size))
                    market("hg", -Math.sign(q), Math.min(Math.abs(q), Z(ri(6, 24))));
            }
        }
        function rtCandleStart() {
            S.stops = S.stops.filter((st) => st.kind !== "brk");
            if (S.candles.length < 6)
                return;
            const sw = swing(rnd() < .5 ? 12 : 30), crowd = size ? 2 : 1;
            if (rnd() < .75) {
                const n = ri(2, 4);
                for (let i = 0; i < n; i++)
                    addStop("rt", 1, sw.h + ri(1, 3), Z(ri(4, 12) * crowd), {
                        kind: "brk",
                        cb: rtBreakout
                    });
            }
            if (rnd() < .75) {
                const n = ri(2, 4);
                for (let i = 0; i < n; i++)
                    addStop("rt", -1, sw.l - ri(1, 3), Z(ri(4, 12) * crowd), {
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
                const s = rnd() < .5 + clamp(.32 * mom * Math.min(1.6, S.ctl.fomo), -.45, .45) ? 1 : -1, q = Z(ri(2, 8) * (size ? 2 : 1));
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
                budget: (size ? 3 : 1) * 260 * S.ctl.hfAgg * B
            };
            S.hfPnl0 = pnl("hf");
            log("push", `Hedge fund${forced ? " (on your command)" : ""}: expects retail stop-losses ${dir < 0 ? "below" : "above"} ${fmt(target)} (${why}). Stops are not visible, so the guess comes from obvious levels. Starts aggressive ${dir < 0 ? "selling" : "buying"} to push the price there`);
        }
        function newDay() {
            var _a, _b, _c;
            S.dayN++;
            S.prevClose = S.last;
            let g = randn() * ((_a = X.night) !== null && _a !== void 0 ? _a : (size ? .0032 : .0045)) * S.last;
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
            if (S.ctl.smart && ((_b = S.ctl.bp) !== null && _b !== void 0 ? _b : 1) > 0 && (!S.bp || S.bp.st !== "work") && rnd() < .25 * Math.min(2, (_c = S.ctl.bp) !== null && _c !== void 0 ? _c : 1))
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
                log("ice", `Hedge fund (on your command): a hidden large ${a > 0 ? "BUY" : "SELL"} iceberg at ${fmt(px)}. Only ${amount(Z(40))} show in the book; it refills as soon as it fills`);
                return null;
            }
            if (name === "newsNow") {
                const j = a * ri(25, 45);
                S.fair += j;
                hot += 1.2;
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
        const END = (_d = X.index) !== null && _d !== void 0 ? _d : X.DAY, tod = (m) => m >= END && END < X.DAY ? TAIL : .75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp(-(END - m) / 40);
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
                    log("ice", `The hedge fund knows something is coming. A hidden large ${dir < 0 ? "BUY" : "SELL"} order (iceberg) at ${fmt(px)}: only ${amount(Z(40))} show and it refills as it fills. The price ${dir < 0 ? "cannot fall" : "cannot rise"}: absorption`);
                    return;
                }
                const lv = hfLevels().find((l) => l.score >= 4 && Math.abs(l.p - S.last) <= 22 && Math.sign(edge) === -l.side && Math.abs(edge) >= (size ? 2 : 3));
                if (lv && rnd() < (size ? .4 : .3) * Math.min(2, S.ctl.hfAgg)) {
                    startHunt(lv.side, lv.p, lv.why, false);
                    return;
                }
                H.until = S.step + Math.round(ri(50, 110) / S.ctl.hfAgg);
                return;
            }
            if (H.st === "push") {
                const sz = Z(Math.round((ri(5, 10) + Math.floor(H.spent / 80 / B)) * (size ? 1.6 : 1) * S.ctl.hfAgg));
                market("hf", H.dir, sz);
                H.spent = H.spent + sz;
                if (size)
                    push(H.dir * sz / B * .07);
                if (!H.pre && Math.abs(S.last - H.target) <= 4) {
                    H.pre = true;
                    const per = Math.ceil((H.spent + 60 * B) / 3);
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
                    limit("hf", s, H.px, Z(40));
                }
                else if (q * s < 30 * B) {
                    cancelWhere((o) => o.o === "hf" && o.tag === "abs");
                    limit("hf", s, S.last + H.dir, Z(30), { tag: "abs" });
                }
                const net = (q - (H.q0 || 0)) * s;
                if (S.step >= H.until || net >= 360 * B) {
                    cancelWhere((o) => o.o === "hf");
                    if (q * s < 15 * B && (H.newsAt || (S.fair - S.last) * s < 2)) {
                        H.st = "exit";
                        H.exitBy = S.step + 30;
                        log("exit", "Hedge fund: the absorption did not fill enough, closing the small position");
                        return;
                    }
                    H.st = "markup";
                    H.px = S.last;
                    H.until = H.newsAt ? H.newsAt + ri(12, 30) : S.step + ri(50, 100);
                    log("markup", `The hedge fund now holds ${amount(Math.abs(q))} ${s > 0 ? "long" : "short"}, filled cheaply. Now it waits: the market maker will pull the price back toward fair value and retail will ${s > 0 ? "buy" : "sell"} the breakout`);
                }
                return;
            }
            if (H.st === "markup") {
                const s = -H.dir;
                if (q * s < 40 * B)
                    market("hf", s, Z(ri(6, 12)));
                else if (rnd() < .2)
                    market("hf", s, Z(ri(2, 5)));
                if (H.newsAt ? S.step >= H.until : (S.last - S.fair) * s >= -1 || (S.last - H.px) * s >= 30 || S.step >= H.until) {
                    H.st = "exit";
                    H.exitBy = S.step + ri(60, 100);
                    log("exit", `Hedge fund: the price came back. It is quietly exiting by ${s > 0 ? "selling into the asks above" : "buying from the bids below"}, handing its position to retail FOMO orders`);
                }
                return;
            }
            if (H.st === "exit") {
                cancelWhere((o) => o.o === "hf");
                if (Math.abs(q) <= 6 * Math.max(1, B)) {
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
                    market("hf", s, Math.min(Math.abs(q), Z(ri(6, 12))));
                    return;
                }
                limit("hf", s, s < 0 ? Math.max(bestAsk() || S.last + 1, Math.round(S.fair)) : Math.min(bestBid() || S.last - 1, Math.round(S.fair)), Math.min(Math.abs(q), Z(30)));
            }
        }
        const DAY_STEPS = () => S.SPC * S.dayLen;
        const sgn = () => rnd() < .5 ? -1 : 1;
        function startProgram(dir, fast, forced) {
            var _a;
            const k = Math.max(.2, (_a = S.ctl.bp) !== null && _a !== void 0 ? _a : 1);
            const total = Math.round(ri(900, 2600) * k * (fast ? .6 : 1) * (size ? size / USUAL : 1));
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
            log("bp", `Big Player${forced ? " (on your command)" : ""}: starts a ${dir > 0 ? "BUY" : "SELL"} program of about ${amount(total)} over ~${mins} minutes, in small slices (VWAP-style)${fast ? " right at the open" : ""}`);
        }
        function bpStep() {
            var _a, _b, _c, _d, _e;
            const k = (_a = S.ctl.bp) !== null && _a !== void 0 ? _a : 1;
            if (!S.P.bp)
                S.P.bp = {
                    q: 0,
                    c: 0
                };
            const J = S.bp || (S.bp = {
                st: "idle",
                until: S.step + ri(300, 1500)
            });
            if (J.st === "idle") {
                if (k <= 0 || S.step < J.until)
                    return;
                const cs = S.candles.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1].c - cs[0].o : 0;
                startProgram((S.fair - S.last) * .8 + trend * .1 + randn() * 12 >= 0 ? 1 : -1, false, false);
                return;
            }
            const dir = J.dir, q = S.P.bp.q;
            const filledNow = (q - J.lastQ) * dir;
            J.lastQ = q;
            if (filledNow > 0)
                S.fair += dir * filledNow / B * (size ? .0216 : .035);
            const done = (q - J.q0) * dir, total = J.total;
            if (done >= total || S.step > J.end + 600 || k <= 0) {
                cancelWhere((o) => o.o === "bp");
                log("bpdone", `Big Player: ${dir > 0 ? "BUY" : "SELL"} program finished (${Math.max(0, Math.round(done * U)).toLocaleString("en-IN")} of ${amount(total)})`);
                S.bp = {
                    st: "idle",
                    until: S.step + Math.round(ri(1500, 4500) / Math.max(.2, k))
                };
                return;
            }
            if (S.step < J.next)
                return;
            J.next = S.step + J.every + ri(-1, 2);
            const span = J.end - J.start, plan = total * Math.min(1, (S.step - J.start) / span);
            const child = Math.min(total - done, Z(ri(4, 10))), ran = (S.last - J.px0) * dir;
            cancelWhere((o) => o.o === "bp");
            if (ran > 90 && done > plan * .6)
                limit("bp", dir, dir > 0 ? ((_b = bestBid()) !== null && _b !== void 0 ? _b : S.last - 1) - 1 : ((_c = bestAsk()) !== null && _c !== void 0 ? _c : S.last + 1) + 1, child);
            else if (done < plan * .85 || rnd() < .3)
                market("bp", dir, child);
            else
                limit("bp", dir, dir > 0 ? (_d = bestBid()) !== null && _d !== void 0 ? _d : S.last - 1 : (_e = bestAsk()) !== null && _e !== void 0 ? _e : S.last + 1, child);
        }
        function flash(dir, forced) {
            const cl = clusters(45);
            if (cl && S.hf.st === "idle" && S.ctl.hfOn && (!dir || cl.side === dir)) {
                startHunt(cl.side, cl.ext, "flash move toward the biggest stop cluster", forced);
                S.hf.budget = S.hf.budget * 2.5;
                log("flash", `Flash move: a large player drives the price ${cl.side > 0 ? "up" : "down"} into ${amount(cl.q)} of stops near ${fmt(cl.ext)}`);
                return;
            }
            const d = dir || sgn(), q = Z(ri(60, 140));
            if (!S.P.bp)
                S.P.bp = {
                    q: 0,
                    c: 0
                };
            market("bp", d, q);
            hot += 1.2;
            log("flash", `Flash move${forced ? " (on your command)" : ""}: a block of ${amount(q)} ${d > 0 ? "buy" : "sell"} sweeps the book; price reaches ${fmt(S.last)}`);
        }
        function eventsStep() {
            var _a, _b;
            const nf = (_a = S.ctl.news) !== null && _a !== void 0 ? _a : 1, ef = (_b = S.ctl.events) !== null && _b !== void 0 ? _b : 1, D = DAY_STEPS();
            if (nf > 0 && rnd() < nf * 1.5 / D) {
                const j = Math.round(sgn() * ri(8, 22) * NEWS);
                S.fair += j;
                hot += .9;
                log("news", `Minor news: fair value shifts ${j > 0 ? "up" : "down"} about ${Math.abs(j)} pts`);
            }
            if (nf > 0 && !S.pending && rnd() < nf / (12 * D))
                bigNews(sgn(), false);
            if (ef > 0 && rnd() < ef / (8 * D))
                flash(0, false);
        }
        function bigNews(dir, forced) {
            const j = Math.round(dir * ri(90, 190) * NEWS);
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
            hot += 2.2;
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
                S.iv = .88 * S.iv + .12 * Math.max(.08, sd * Math.sqrt(X.DAY * 252) * 1.1 + .01);
            }
        }
        function step() {
            if (S.ended)
                return;
            if (S.step % S.SPC === 0) {
                if (S.candles.length > 0 && minute >= X.len(S.dayN)) {
                    newDay();
                    minute = 0;
                }
                newCandle();
                rtCandleStart();
            }
            const prev = S.last;
            S.hiStep = S.loStep = prev;
            S.fair += randn() * 2.4 * VOL * tod(S.cur.m) * S.ctl.vol + (S.ctl.drift || 0);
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
                hot += Math.abs(j) > 60 ? 2.2 : 1;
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
            shove *= .97;
            S.step++;
            S.over = S.step % S.SPC === 0 && minute >= X.len(S.dayN);
            if (S.step % 5 === 0)
                lookAtBook();
            if (S.step % S.SPC === 0)
                candleClose();
        }
        function lookAtBook() {
            var _a;
            const c = S.cur, n = 81, h = (_a = c.ht) !== null && _a !== void 0 ? _a : (c.ht = {
                lo: S.last - 40,
                q: new Uint16Array(n),
                n: 0
            });
            h.n++;
            for (const [m, px] of [[S.bids, S.bidPx], [S.asks, S.askPx]])
                for (const p of px) {
                    const i = p - h.lo;
                    if (i < 0 || i >= n) {
                        if (Math.abs(p - S.last) > 162)
                            break;
                        continue;
                    }
                    let q = 0;
                    for (const r of m.get(p))
                        q += r.q;
                    h.q[i] = Math.min(65535, h.q[i] + q);
                }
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
            const perMin = -Sp * nd * iv / (2 * Math.sqrt(T)) / (252 * X.DAY);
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
        const toClose = () => {
            const r = S.step % S.SPC;
            return S.over || !S.step ? X.len(S.step ? S.dayN + 1 : 0) * S.SPC : (X.len(S.dayN) - minute) * S.SPC + (r ? S.SPC - r : 0);
        };
        S.fn = {
            step,
            toClose,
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
    const HOME_ZONE = "Asia/Kolkata";
    const makers = new Map();
    const known = new Map();
    function offsetAt(zone, ms) {
        const key = zone + "|" + Math.floor(ms / 9e5), have = known.get(key);
        if (have !== void 0)
            return have;
        let f = makers.get(zone);
        if (!f) {
            f = new Intl.DateTimeFormat("en-US", {
                timeZone: zone,
                hourCycle: "h23",
                year: "numeric",
                month: "numeric",
                day: "numeric",
                hour: "numeric",
                minute: "numeric",
                second: "numeric"
            });
            makers.set(zone, f);
        }
        const p = {};
        for (const x of f.formatToParts(ms))
            if (x.type !== "literal")
                p[x.type] = Number(x.value);
        const v = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1e3) * 1e3) / 6e4);
        if (known.size > 5e4)
            known.clear();
        known.set(key, v);
        return v;
    }
    function utcOf(zone, y, mo, d, minute) {
        const wall = Date.UTC(y, mo - 1, d, 0, minute);
        return wall - offsetAt(zone, wall - offsetAt(zone, wall) * 6e4) * 6e4;
    }
    function wallOf(zone, ms) {
        const x = new Date(ms + offsetAt(zone, ms) * 6e4);
        return {
            y: x.getUTCFullYear(),
            mo: x.getUTCMonth() + 1,
            d: x.getUTCDate(),
            wd: x.getUTCDay(),
            h: x.getUTCHours(),
            mi: x.getUTCMinutes(),
            s: x.getUTCSeconds()
        };
    }
    let shown = HOME_ZONE;
    const shownZone = () => shown;
    const MON$2 = [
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
    const two$2 = (n) => String(n).padStart(2, "0");
    const clockText = (ms, seconds = false) => {
        const w = wallOf(shown, ms);
        return `${two$2(w.h)}:${two$2(w.mi)}${seconds ? ":" + two$2(w.s) : ""}`;
    };
    const dateText = (ms, year = false) => {
        const w = wallOf(shown, ms);
        return `${two$2(w.d)} ${MON$2[w.mo - 1]}${year ? ` '${two$2(w.y % 100)}` : ""}`;
    };
    const two$1 = (n) => String(n).padStart(2, "0");
    const iso = (y, m, d) => `${y}-${two$1(m)}-${two$1(d)}`;
    const wd = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const nth = (y, m, day, n) => {
        if (n)
            return 1 + (day - wd(y, m, 1) + 7) % 7 + 7 * (n - 1);
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return last - (wd(y, m, last) - day + 7) % 7;
    };
    function goodFriday(y) {
        const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114, d = new Date(Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1) - 1728e5);
        return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    const US_EXTRA = new Set(["2018-12-05", "2025-01-09"]);
    const usYears = new Map();
    function us(y) {
        let r = usYears.get(y);
        if (r)
            return r;
        const off = new Set(), early = new Set(), keep = (m, d, saturday = true) => {
            const w = wd(y, m, d);
            if (w === 6 && !saturday)
                return;
            const x = new Date(Date.UTC(y, m - 1, d + (w === 6 ? -1 : w === 0 ? 1 : 0)));
            off.add(iso(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()));
        };
        keep(1, 1, false);
        off.add(iso(y, 1, nth(y, 1, 1, 3)));
        off.add(iso(y, 2, nth(y, 2, 1, 3)));
        off.add(goodFriday(y));
        off.add(iso(y, 5, nth(y, 5, 1, 0)));
        if (y >= 2022)
            keep(6, 19);
        keep(7, 4);
        off.add(iso(y, 9, nth(y, 9, 1, 1)));
        const t = nth(y, 11, 4, 4);
        off.add(iso(y, 11, t));
        keep(12, 25);
        early.add(iso(y, 11, t + 1));
        for (const [m, d] of [[7, 3], [12, 24]]) {
            const w = wd(y, m, d);
            if (w >= 1 && w <= 4 && !off.has(iso(y, m, d)))
                early.add(iso(y, m, d));
        }
        r = {
            off,
            early
        };
        usYears.set(y, r);
        return r;
    }
    const usHoliday = (day) => US_EXTRA.has(day) || us(Number(day.slice(0, 4))).off.has(day);
    const usEarly = (day) => us(Number(day.slice(0, 4))).early.has(day);
    const addDay = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    const isOpenDay = (d, day) => {
        const w = (new Date(day + "T00:00:00Z")).getUTCDay();
        return w > 0 && w < 6 && !d.holiday(day);
    };
    function openDayFrom(d, day) {
        for (let i = 0; i < 30 && !isOpenDay(d, day); i++)
            day = addDay(day, 1);
        return day;
    }
    function openDayBefore(d, day) {
        day = addDay(day, -1);
        for (let i = 0; i < 30 && !isOpenDay(d, day); i++)
            day = addDay(day, -1);
        return day;
    }
    const sessionOf = (d, day) => { var _a; return (_a = d.short(day)) !== null && _a !== void 0 ? _a : d.minutes; };
    const RULES = {
        "Asia/Kolkata": () => 330,
        "America/New_York": (day) => {
            const y = Number(day.slice(0, 4));
            return day >= iso(y, 3, nth(y, 3, 0, 2)) && day < iso(y, 11, nth(y, 11, 0, 1)) ? -240 : -300;
        }
    };
    const ruleOffset = (d, day) => RULES[d.zone](day);
    let ask = typeof Intl === "undefined" ? null : offsetAt;
    const found = new Map();
    function zoneSource(f) {
        ask = f;
        found.clear();
    }
    function offsetOf(d, day) {
        const key = d.zone + day;
        let v = found.get(key);
        if (v !== void 0)
            return v;
        try {
            v = ask ? ask(d.zone, Date.parse(day + "T12:00:00Z")) : NaN;
        }
        catch (_a) {
            v = NaN;
        }
        if (!(Math.abs(v) <= 900))
            v = ruleOffset(d, day);
        found.set(key, v);
        return v;
    }
    const openMs = (d, day) => Date.parse(day + "T00:00:00Z") + (d.open - offsetOf(d, day)) * 6e4;
    function dayAt(d, ms) {
        const day = new Date(ms + offsetOf(d, new Date(ms).toISOString().slice(0, 10)) * 6e4).toISOString().slice(0, 10);
        return new Date(ms + offsetOf(d, day) * 6e4).toISOString().slice(0, 10);
    }
    function sessionAt(d, ms) {
        let day = openDayFrom(d, dayAt(d, ms));
        for (;;) {
            const open = openMs(d, day), close = open + sessionOf(d, day) * 6e4;
            if (ms < close)
                return {
                    day,
                    open,
                    close
                };
            day = openDayFrom(d, addDay(day, 1));
        }
    }
    const usShape = (x) => .6 + 1.75 * Math.exp(-x * 390 / 32) + 1.15 * Math.exp(-(1 - x) * 390 / 24);
    const usMean = (() => {
        let s = 0;
        for (let m = 0; m < 390; m++)
            s += usShape((m + .5) / 390);
        return s / 390;
    })();
    const MARKETS = {
        nifty: {
            id: "nifty",
            name: "NIFTY",
            full: "NIFTY 50",
            zone: "Asia/Kolkata",
            open: 555,
            minutes: 375,
            holiday: (d) => NSE_HOLIDAYS.has(d),
            short: () => null,
            money: "₹",
            pointValue: 65,
            minLot: 1,
            lotStep: 1,
            unit: "lots",
            step: 1,
            options: true,
            margin: null,
            closeOut: .5,
            fee: null,
            volume: null,
            busy: null,
            history: {
                from: null,
                to: 24e3,
                last: "2026-11-27",
                vol: 1
            },
            stop: 30
        },
        nas100: {
            id: "nas100",
            name: "NAS100",
            full: "Nasdaq-100 (Micro E-mini)",
            zone: "America/New_York",
            open: 570,
            minutes: 390,
            holiday: usHoliday,
            short: (d) => usEarly(d) ? 210 : null,
            money: "$",
            pointValue: 1,
            minLot: .1,
            lotStep: .1,
            unit: "contracts",
            step: 1,
            options: false,
            margin: .05,
            closeOut: .5,
            fee: 0,
            volume: 3e6,
            busy: (m, n) => usShape((m + .5) / n) / usMean,
            history: {
                from: 16e3,
                to: 27900,
                last: "2026-12-21",
                vol: 1.25,
                days: 1256
            },
            stop: 40,
            live: {
                vol: 1.1,
                news: 1.25,
                night: .0055,
                cup: {
                    move: 1.35,
                    legs: .55,
                    walk: 2
                }
            }
        }
    };
    const foMinutes = (day) => day < "2026-08-03" ? 375 : day < "2026-12-07" ? 385 : 390;
    const NIFTY_LATE = Object.assign(Object.assign({}, MARKETS.nifty), { minutes: 390, index: 375, history: Object.assign(Object.assign({}, MARKETS.nifty.history), { last: "2026-12-04" }), short: (d) => {
            const n = foMinutes(d);
            return n < 390 ? n : null;
        } });
    const NIFTY_MEAN = Object.assign(Object.assign({}, NIFTY_LATE), { mean: (d) => d < "2026-08-03" || d >= "2026-12-07" });
    const defOf = (m, late, mean) => (m !== null && m !== void 0 ? m : "nifty") !== "nifty" ? MARKETS[m] : mean ? NIFTY_MEAN : late ? NIFTY_LATE : MARKETS.nifty;
    const defOfCup = (c) => { var _a, _b; return defOf(c.market, ((_a = c.gen) !== null && _a !== void 0 ? _a : 0) >= 5, ((_b = c.gen) !== null && _b !== void 0 ? _b : 0) >= 6); };
    const USD_INR = 92.35;
    const FX_KEYS = [
        "rate",
        "lot",
        "margin",
        "fee",
        "volume"
    ];
    const fxDefaults = (d) => {
        var _a, _b, _c;
        return ({
            rate: USD_INR,
            lot: 1,
            margin: ((_a = d.margin) !== null && _a !== void 0 ? _a : .05) * 100,
            fee: (_b = d.fee) !== null && _b !== void 0 ? _b : 0,
            volume: (_c = d.volume) !== null && _c !== void 0 ? _c : 1e6
        });
    };
    const fxLimits = (d) => {
        var _a;
        const v = (_a = d.volume) !== null && _a !== void 0 ? _a : 1e6;
        return {
            rate: [20, 300],
            lot: [.1, 100],
            margin: [1, 50],
            fee: [0, 100],
            volume: [Math.round(v / 15), Math.round(v * 20 / 3)]
        };
    };
    function fxPrefsOf(saved, d) {
        const s = saved && typeof saved === "object" ? saved : {}, out = fxDefaults(d), lim = fxLimits(d);
        for (const k of FX_KEYS) {
            const v = Number(s[k]), [a, b] = lim[k];
            if (s[k] != null && v >= a && v <= b)
                out[k] = v;
        }
        return out;
    }
    const L = 1e5;
    const CR = 1e7;
    const ROLES = {
        retail: {
            name: "Retail trader",
            capital: 5 * L,
            group: "retail",
            tools: [],
            maxLots: null,
            burst: null,
            pace: 0,
            charges: true,
            what: "Buy and sell options, or futures as far as the margin allows."
        },
        big: {
            name: "Big Player",
            capital: 15 * CR,
            group: "inst",
            tools: ["adv"],
            maxLots: 750,
            burst: 225,
            pace: 8,
            charges: true,
            what: "Builds large positions: icebergs, ladders, and orders spread over time."
        },
        hedge: {
            name: "Hedge Fund",
            capital: 37.5 * CR,
            group: "inst",
            tools: ["adv"],
            maxLots: 1200,
            burst: 225,
            pace: 8,
            charges: true,
            what: "The largest orders, of which only a part shows; long, short and hedged."
        },
        maker: {
            name: "Market Maker",
            capital: 15 * CR,
            group: "inst",
            tools: ["adv", "quotes"],
            maxLots: 450,
            burst: 150,
            pace: 6,
            charges: false,
            what: "Quotes both sides all the time. Earns the spread and carries the risk of its inventory. Its quotes pay no charges."
        },
        vol: {
            name: "Volatility Manager",
            capital: 3 * CR,
            group: "control",
            tools: ["adv", "vol"],
            maxLots: 150,
            burst: 100,
            pace: 3,
            charges: true,
            what: "Sets how much the background moves: calm, normal or active."
        },
        event: {
            name: "Event Manager",
            capital: 3 * CR,
            group: "control",
            tools: ["adv", "event"],
            maxLots: 150,
            burst: 100,
            pace: 3,
            charges: true,
            what: "Decides when news and sudden moves come. The market decides their direction."
        },
        lab: {
            name: "Market Lab Controller",
            capital: 3 * CR,
            group: "control",
            tools: ["adv", "lab"],
            maxLots: 150,
            burst: 100,
            pace: 3,
            charges: true,
            what: "Has every control of the Market Lab. Each change is announced to all players."
        }
    };
    const ROLE_LIST = Object.keys(ROLES);
    const BEFORE = {
        big: [
            10 * CR,
            500,
            150,
            5
        ],
        hedge: [
            25 * CR,
            800,
            150,
            5
        ],
        maker: [
            10 * CR,
            300,
            100,
            4
        ],
        vol: [
            2 * CR,
            100,
            50,
            2
        ],
        event: [
            2 * CR,
            100,
            50,
            2
        ],
        lab: [
            2 * CR,
            100,
            50,
            2
        ]
    };
    const ROLES_1 = Object.fromEntries(ROLE_LIST.map((r) => {
        const b = BEFORE[r];
        return [r, b ? Object.assign(Object.assign({}, ROLES[r]), { capital: b[0], maxLots: b[1], burst: b[2], pace: b[3] }) : ROLES[r]];
    }));
    const weighs = (d) => { var _a; return ((_a = d.volume) !== null && _a !== void 0 ? _a : 41700) / 41700; };
    const two = (x) => {
        const e = 10 ** (Math.floor(Math.log10(x)) - 1);
        return Math.round(x / e) * e;
    };
    const STEPS = [
        1,
        1.25,
        1.5,
        2,
        2.5,
        3,
        4,
        5,
        6,
        7.5,
        8,
        10
    ];
    const nice = (x) => {
        const e = 10 ** Math.floor(Math.log10(x)), r = x / e;
        return STEPS.reduce((a, b) => Math.abs(b - r) < Math.abs(a - r) ? b : a) * e;
    };
    const scaled = (n, market = "nifty", lot = 1) => MARKETS[market].money === "₹" ? n : two(n * weighs(MARKETS[market])) / lot;
    const made = new Map();
    function rolesOf(market = "nifty", lot = 1, gen) {
        var _a;
        const d = MARKETS[market];
        if (d.money === "₹")
            return gen ? ROLES : ROLES_1;
        const key = market + "|" + lot, had = made.get(key);
        if (had)
            return had;
        const px = d.history.to * d.pointValue * USD_INR * ((_a = d.margin) !== null && _a !== void 0 ? _a : .05), out = {};
        for (const r of ROLE_LIST) {
            const R = ROLES_1[r];
            if (R.maxLots == null) {
                out[r] = Object.assign(Object.assign({}, R), { what: `Buy and sell from ${d.minLot} lots, as far as the margin allows.` });
                continue;
            }
            const most = scaled(R.maxLots, market), used = R.maxLots * 65 * 24e3 * (.1 + EXPOSURE) / R.capital;
            out[r] = Object.assign(Object.assign({}, R), { capital: nice(most * px / used), maxLots: most / lot, burst: scaled(R.burst, market, lot), pace: scaled(R.pace, market, lot) });
        }
        made.set(key, out);
        return out;
    }
    const GROUPS = {
        retail: "Retail",
        inst: "Institutions",
        control: "Market controls"
    };
    const BOT_CAPITAL = {
        mm: 50 * CR,
        hf: 50 * CR,
        bp: 100 * CR,
        hg: 75 * CR,
        rt: 50 * CR,
        nz: 50 * CR,
        om: 50 * CR
    };
    const DESK_CAPITAL = {
        om: 8e3 * CR,
        bp: 25e3 * CR,
        hg: 7e3 * CR,
        nz: 3e3 * CR,
        rt: 7e3 * CR
    };
    const BOT_NAMES = {
        mm: "Market makers",
        hf: "Hedge fund",
        bp: "Big institution",
        hg: "Hedgers and investors",
        rt: "Retail crowd",
        nz: "Intraday traders",
        om: "Option market makers"
    };
    const SCAN = [
        -.1,
        -.066,
        -.033,
        0,
        .033,
        .066,
        .1
    ];
    const EXPOSURE = .02;
    const TURNOVER = {
        fut: 6500,
        opt: 45e3
    };
    const TURNOVER_1 = {
        fut: 6500,
        opt: 33500
    };
    const TURNOVER_MOST = {
        fut: 2e4,
        opt: 15e4
    };
    const MAX_ORDER_LOTS = 1e3;
    const largestOrder = (market = "nifty", lot = 1) => {
        const d = MARKETS[market];
        return d.money === "₹" ? MAX_ORDER_LOTS : Math.max(1, Math.round(MAX_ORDER_LOTS * weighs(d) / lot / 1e3)) * 1e3;
    };
    const mostCapital = (market = "nifty") => MARKETS[market].money === "₹" ? 1e10 : 1e11;
    const BREAK_MS = 6e4;
    const VOL_LEVELS = {
        calm: .6,
        normal: 1,
        active: 1.6
    };
    const SPEEDS = [
        1,
        2,
        5,
        10
    ];
    const IDLE_MS = 9e5;
    const EVENT_NAMES = {
        news: "Minor news",
        bigNews: "Big news",
        flash: "Sudden move"
    };
    const CONTROLS = {
        speed: {
            name: "Speed",
            what: "How fast the market runs, for all players"
        },
        open: {
            name: "Open and close the market",
            what: "For all players, in the same moment"
        },
        role: {
            name: "Own role",
            what: "Any role at any time, with its usual capital; the result starts again from zero"
        },
        let: {
            name: "Requests",
            what: "Lets players in and answers requests for a role, with the usual capital"
        },
        remove: {
            name: "Remove players",
            what: "Takes a player out; an admin can only be removed by the Master"
        }
    };
    const CONTROL_LIST = Object.keys(CONTROLS);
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
    TURNOVER.fut, TURNOVER.opt;
    const DAY = 375;
    const SPC = 20;
    const DAY_STEPS = 7500;
    const MP_HISTORY = {
        histDays: 250,
        intraDays: 120,
        history: "realistic"
    };
    const OPEN_SEC = 33300;
    const IST_MS = 198e5;
    const pad$2 = (n) => String(n).padStart(2, "0");
    const keyOfUTC = (d) => d.getUTCFullYear() + "-" + pad$2(d.getUTCMonth() + 1) + "-" + pad$2(d.getUTCDate());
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
    function tradingOnOrAfter(key) {
        let k = key;
        for (let i = 0; i < 30 && !isTradingDay(k); i++)
            k = addDays(k, 1);
        return k;
    }
    const nextTradingDay = (key) => tradingOnOrAfter(addDays(key, 1));
    function tradingBefore(key) {
        let k = addDays(key, -1);
        for (let i = 0; i < 30 && !isTradingDay(k); i++)
            k = addDays(k, -1);
        return k;
    }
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
    const daySeed = (seed, k) => (seed ^ Math.imul(k + 1, 0x9e3779b1)) >>> 0 || 1;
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
    const NSE_RATES = {
        fut: {
            flat: 20,
            pct: 3e-4,
            stt: 5e-4,
            ex: 183e-7,
            sebi: 1e-6,
            stamp: 2e-5,
            gst: .18
        },
        opt: {
            flat: 20,
            pct: 0,
            stt: .0015,
            ex: 3553e-7,
            sebi: 1e-6,
            stamp: 3e-5,
            gst: .18
        }
    };
    const noFees = () => [
        0,
        0,
        0,
        0,
        0,
        0
    ];
    const sumFees = (f) => f.reduce((a, b) => a + b, 0);
    const addFees = (a, b, k = 1) => a.map((x, i) => x + b[i] * k);
    const roundFees = (f) => f.map((x) => Math.round(x * 100) / 100);
    const brokerage = (value, r) => !(value > 0) ? 0 : r.pct > 0 ? Math.min(r.flat, value * r.pct) : r.flat;
    function fillFees(kind, side, value, before = 0, R = NSE_RATES) {
        if (R.off || !(value > 0))
            return noFees();
        const r = kind === "FUT" ? R.fut : R.opt, b = brokerage(before + value, r) - brokerage(before, r), ex = value * r.ex, se = value * r.sebi;
        return [
            b,
            side < 0 ? Math.round((before + value) * r.stt) - Math.round(before * r.stt) : 0,
            ex,
            se,
            side > 0 ? value * r.stamp : 0,
            (b + ex + se) * r.gst
        ];
    }
    const RATE_FIELDS = [
        [
            "flat",
            "Brokerage per order, at most",
            "₹"
        ],
        [
            "pct",
            "Brokerage of the order’s value, if less",
            "%"
        ],
        [
            "stt",
            "STT, sell side",
            "%"
        ],
        [
            "ex",
            "Exchange charge, both sides",
            "%"
        ],
        [
            "sebi",
            "SEBI fee, both sides",
            "%"
        ],
        [
            "stamp",
            "Stamp duty, buy side",
            "%"
        ],
        [
            "gst",
            "GST on brokerage + exchange + SEBI",
            "%"
        ]
    ];
    const MOST$1 = {
        flat: 1e3,
        pct: .02,
        stt: .02,
        ex: .02,
        sebi: .02,
        stamp: .02,
        gst: .5
    };
    function readRates(x) {
        const o = x;
        if (!o || typeof o !== "object")
            return null;
        const one = (r) => {
            if (!r)
                return null;
            const out = {};
            for (const [k] of RATE_FIELDS) {
                const v = r[k];
                if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MOST$1[k])
                    return null;
                out[k] = Math.round(v * 1e10) / 1e10;
            }
            return out;
        };
        const fut = one(o.fut), opt = one(o.opt);
        return fut && opt ? Object.assign({ fut,
            opt }, o.off ? { off: true } : {}) : null;
    }
    const sameRates = (a, b) => !!a.off === !!b.off && RATE_FIELDS.every(([k]) => a.fut[k] === b.fut[k] && a.opt[k] === b.opt[k]);
    const isTarget = (o) => { var _a; return o.type === "LMT" || o.type === "ULX" && /target/i.test((_a = o.why) !== null && _a !== void 0 ? _a : ""); };
    const gainsUp = (type, q) => type === "PE" === q < 0;
    const word = (k) => k === "tp" ? "target" : "stop";
    function crossed(kind, level, now, up, f) {
        if (!(level > 0))
            return `Enter a price for the ${word(kind)}.`;
        const above = kind === "tp" === up;
        return (above ? level > now : level < now) ? null : `Price has already crossed ${f(level)}. The ${word(kind)} must be ${above ? "above" : "below"} ${f(now)} now.`;
    }
    function crossedPrem(kind, prem, ltp, bought) {
        if (!(prem > 0))
            return `Enter a premium for the ${word(kind)}.`;
        const above = kind === "tp" === bought;
        return (above ? prem > ltp : prem < ltp) ? null : `The premium has already crossed ₹${prem.toFixed(2)}. The ${word(kind)} must be ${above ? "above" : "below"} ₹${ltp.toFixed(2)} now.`;
    }
    function wrongSide(kind, level, price, up, f) {
        const above = kind === "tp" === up;
        return (above ? level > price : level < price) ? null : `The ${word(kind)} must be ${above ? "above" : "below"} the order's price (${f(price)}).`;
    }
    const levelText = (x) => x.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
    const taken = (m, inst, side, qty, q) => {
        const best = side > 0 ? q.ask : q.bid;
        return m.deal ? m.deal(inst, side, qty, best) : best;
    };
    const ikey = (i) => i.type === "FUT" ? "FUT" : `${i.exp}|${i.K}|${i.type}`;
    const newAccount = (lot = 65, cash0 = 5e5, fx) => (Object.assign({ lot,
        cash0, real: 0, ch: 0, pos: {}, orders: [], trades: [], closed: [], nid: 1, cid: 1, ver: 0, log: [] }, fx ? { fx } : {}));
    const q4 = (x) => Math.round(x * 1e4) / 1e4;
    const worth = (A) => { var _a, _b; return (_b = (_a = A.fx) === null || _a === void 0 ? void 0 : _a.value) !== null && _b !== void 0 ? _b : 1; };
    function marginState(A, m) {
        let used = 0, open = 0;
        for (const k in A.pos) {
            const p = A.pos[k];
            if (!p.q)
                continue;
            const px = m.quote(p.inst).ltp;
            used += Math.abs(p.q) * px * A.fx.value * A.fx.margin;
            open += (px - p.avg) * p.q * A.fx.value;
        }
        const balance = A.cash0 + A.real - (A.ch || 0), equity = balance + open;
        return {
            balance,
            equity,
            used,
            free: equity - used
        };
    }
    function closeFees(p, cl, exit) {
        var _a, _b;
        const k = cl / Math.abs(p.q), a = ((_a = p.fee) !== null && _a !== void 0 ? _a : noFees()).map((x) => x * k), d = ((_b = p.due) !== null && _b !== void 0 ? _b : noFees()).map((x) => x * k);
        if (p.fee)
            p.fee = addFees(p.fee, a, -1);
        if (p.due)
            p.due = addFees(p.due, d, -1);
        return {
            all: addFees(addFees(a, d), exit),
            now: addFees(d, exit)
        };
    }
    function owed(p, R) {
        if (p.q && !p.fee && !p.due)
            p.due = fillFees(p.inst.type, Math.sign(p.q), p.avg * Math.abs(p.q), 0, R);
    }
    function trim(A, k) {
        const p = A.pos[k], side = p && p.q ? -Math.sign(p.q) : 0, over = (o) => o.type === "LMT" ? 0 : o.type === "SL" ? 1 : /target/i.test(o.why || "") ? 2 : 3;
        for (let f = 0; f < 4; f++) {
            let left = p ? Math.abs(p.q) : 0;
            for (const o of A.orders.filter((x) => x.exit && ikey(x.inst) === k && over(x) === f).reverse()) {
                const n = o.side === side ? Math.min(o.qty, left) : 0;
                if (n !== o.qty) {
                    o.qty = n;
                    o.lots = q4(n / A.lot);
                }
                left = q4(left - n);
            }
        }
        A.orders = A.orders.filter((o) => !(o.exit && ikey(o.inst) === k && o.qty <= 0));
    }
    const cost = (A, inst, side, value, qty, R) => A.fx ? [
        A.fx.fee * qty * A.fx.rate,
        0,
        0,
        0,
        0,
        0
    ] : fillFees(inst.type, side, value, 0, R);
    function fill(A, m, inst, side, qty, px, why) {
        var _a, _b, _c, _d, _e, _f;
        const spot = () => m.spot(), stamp = () => m.stamp(), at = (_a = m.utc) === null || _a === void 0 ? void 0 : _a.call(m);
        const k = ikey(inst), p = A.pos[k] || (A.pos[k] = {
            inst,
            q: 0,
            avg: 0,
            real: 0
        }), q = p.q, R = (_b = m.rates) !== null && _b !== void 0 ? _b : NSE_RATES, fees = cost(A, inst, side, px * qty, qty, R), part = (n) => fees.map((x) => x * n / qty), pay = (f) => {
            A.ch = Math.round(((A.ch || 0) + sumFees(f)) * 1e4) / 1e4;
        };
        const open = () => {
            A.pn = (A.pn || 0) + 1;
            p.n = A.pn;
        };
        if (!A.fx)
            owed(p, R);
        if (q === 0 || Math.sign(q) === side) {
            p.fee = addFees((_c = p.fee) !== null && _c !== void 0 ? _c : noFees(), fees);
            pay(fees);
            if (q === 0) {
                open();
                p.t0 = stamp();
                p.at0 = at;
                p.why0 = why || "";
                p.s0 = spot();
                p.g0 = m.cursor();
                p.sAvg = spot();
            }
            else
                p.sAvg = (((_e = (_d = p.sAvg) !== null && _d !== void 0 ? _d : p.s0) !== null && _e !== void 0 ? _e : spot()) * Math.abs(q) + spot() * qty) / (Math.abs(q) + qty);
            p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty);
        }
        else {
            const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), r = (px - p.avg) * cl * dir * worth(A), ch = closeFees(p, cl, part(cl));
            p.real += r;
            A.real += r;
            pay(ch.now);
            A.closed.unshift(Object.assign(Object.assign(Object.assign(Object.assign({ id: A.cid++, name: m.iname(inst), inst,
                dir, qty: cl, lots: q4(cl / A.lot), entry: Math.round(p.avg * 100) / 100, exit: px, pts: Math.round((px - p.avg) * dir * 100) / 100, gross: Math.round(r * 100) / 100, charges: Math.round(sumFees(ch.all) * 100) / 100, fees: roundFees(ch.all) }, A.fx ? {
                usd: Math.round((px - p.avg) * cl * dir * 100) / 100,
                rate: A.fx.rate
            } : {}), { openedAt: p.t0 || "", closedAt: stamp(), entryWhy: p.why0 || "", exitWhy: why || "", spotIn: (_f = p.s0) !== null && _f !== void 0 ? _f : null, spotOut: spot() }), p.n ? { pn: p.n } : {}), at != null ? {
                at0: p.at0,
                at1: at
            } : {}));
            if (A.closed.length > 5e3)
                A.closed.pop();
            if (qty > Math.abs(q)) {
                p.fee = part(qty - cl);
                delete p.due;
                pay(p.fee);
                open();
                p.avg = px;
                p.t0 = stamp();
                p.at0 = at;
                p.why0 = why || "";
                p.s0 = spot();
                p.g0 = m.cursor();
                p.sAvg = spot();
            }
        }
        p.q = q4(p.q + side * qty);
        if (p.q === 0) {
            p.avg = 0;
            delete p.fee;
            delete p.due;
        }
        A.ver++;
        A.trades.unshift(Object.assign({ t: stamp(), name: m.iname(inst), side,
            qty,
            px, why: why || "", ch: Math.round(sumFees(fees) * 100) / 100 }, at != null ? { at } : {}));
        if (A.trades.length > 200)
            A.trades.pop();
        if (A.orders.some((o) => o.exit && ikey(o.inst) === k))
            trim(A, k);
    }
    function place(A, m, o) {
        const fx = A.fx, lots = fx ? q4(Math.round(+o.lots / fx.step) * fx.step) : Math.floor(+o.lots);
        if (fx ? !(lots >= fx.min && lots <= fx.max) : !(lots >= 1 && lots <= 200))
            return fx ? `Enter ${fx.min} to ${fx.max.toLocaleString("en-IN")} lots, in steps of ${fx.step}.` : "Enter 1 to 200 lots.";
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
        if (fx) {
            const bad = short(A, m, ord, o.type === "MKT" ? o.side > 0 ? q.ask : q.bid : o.type === "SL" ? o.trig : o.px);
            if (bad)
                return bad;
        }
        if (o.type === "MKT") {
            exec(A, m, ord, taken(m, o.inst, o.side, qty, q));
            return null;
        }
        A.orders.push(ord);
        A.ver++;
        return null;
    }
    function short(A, m, ord, px) {
        var _a;
        const had = ((_a = A.pos[ikey(ord.inst)]) === null || _a === void 0 ? void 0 : _a.q) || 0, more = Math.abs(had + ord.side * ord.qty) - Math.abs(had), need = more * px * A.fx.value * A.fx.margin, free = marginState(A, m).free;
        if (!(more > 0) || need <= free + .5)
            return null;
        return `Not enough margin: this order needs about ₹${Math.round(need).toLocaleString("en-IN")}, free ₹${Math.max(0, Math.round(free)).toLocaleString("en-IN")}.`;
    }
    function exec(A, m, ord, px) {
        var _a, _b, _c, _d;
        const k = ikey(ord.inst), had = ((_a = A.pos[k]) === null || _a === void 0 ? void 0 : _a.q) || 0;
        if (ord.exit) {
            A.orders = A.orders.filter((o) => o.grp !== ord.grp);
            const n = Math.sign(had) === -ord.side ? Math.min(ord.qty, Math.abs(had)) : 0;
            if (n > 0)
                fill(A, m, ord.inst, ord.side, n, px, ord.why);
            return;
        }
        if (A.fx && ord.type !== "MKT") {
            const bad = short(A, m, ord, px);
            if (bad) {
                A.ver++;
                A.note = {
                    n: (((_b = A.note) === null || _b === void 0 ? void 0 : _b.n) || 0) + 1,
                    text: `Your waiting order was cancelled when its price came. ${bad}`
                };
                return;
            }
        }
        else if (m.strict && ord.type !== "MKT") {
            const opens = ord.inst.type === "FUT" || ord.side < 0 ? 0 : had < 0 ? Math.max(0, ord.qty + had) : ord.qty, free = freeCash(A);
            if (opens * px > free + .5) {
                A.ver++;
                A.note = {
                    n: (((_c = A.note) === null || _c === void 0 ? void 0 : _c.n) || 0) + 1,
                    text: `Your waiting order (buy ${m.iname(ord.inst)}) was cancelled when its price came: it needed ₹${Math.round(opens * px).toLocaleString("en-IN")}, available ₹${Math.max(0, Math.round(free)).toLocaleString("en-IN")}.`
                };
                return;
            }
        }
        fill(A, m, ord.inst, ord.side, ord.qty, px, ord.src);
        const now = ((_d = A.pos[k]) === null || _d === void 0 ? void 0 : _d.q) || 0;
        if (!((Math.sign(now) === ord.side ? Math.min(ord.qty, Math.abs(now)) : 0) > 0))
            return;
        grow(A, k);
        const b = bracketOf(ord);
        if (b)
            put(A, m, k, b);
    }
    function bracketOf(o) {
        const fut = o.inst.type === "FUT", one = (prem, lvl) => prem ? Object.assign({ v: +prem }, fut ? {} : { prem: true }) : lvl ? { v: +lvl } : void 0, tp = one(o.tgt, o.ulTP), sl = one(o.sl, o.ulSL);
        return tp || sl ? Object.assign(Object.assign({}, tp ? { tp } : {}), sl ? { sl } : {}) : null;
    }
    function grow(A, k) {
        const p = A.pos[k], want = p ? Math.abs(p.q) : 0;
        for (const tp of [true, false]) {
            const L = A.orders.filter((o) => o.exit && ikey(o.inst) === k && isTarget(o) === tp), sum = L.reduce((n, o) => n + o.qty, 0);
            if (!L.length || sum >= want)
                continue;
            const o = L[L.length - 1];
            o.qty = q4(o.qty + want - sum);
            o.lots = q4(o.qty / A.lot);
        }
    }
    function put(A, m, k, e) {
        const p = A.pos[k], up = gainsUp(p.inst.type, p.q), fut = p.inst.type === "FUT", q = Math.abs(p.q);
        A.orders = A.orders.filter((o) => !(o.exit && ikey(o.inst) === k && (isTarget(o) ? e.tp : e.sl) !== void 0));
        const base = {
            inst: p.inst,
            side: -Math.sign(p.q),
            qty: q,
            lots: q4(q / A.lot),
            exit: true,
            grp: "p" + (p.n || 0),
            t: m.stamp()
        };
        if (e.tp)
            A.orders.push(Object.assign(Object.assign({ id: A.nid++ }, e.tp.prem || fut ? {
                type: "LMT",
                px: e.tp.v,
                why: "Target hit"
            } : {
                type: "ULX",
                lvl: e.tp.v,
                dir: up ? 1 : -1,
                why: "Nifty target level hit"
            }), base));
        if (e.sl)
            A.orders.push(Object.assign(Object.assign({ id: A.nid++ }, e.sl.prem || fut ? {
                type: "SL",
                trig: e.sl.v,
                why: "Stop-loss hit"
            } : {
                type: "ULX",
                lvl: e.sl.v,
                dir: up ? -1 : 1,
                why: "Nifty stop level hit"
            }), base));
        A.ver++;
    }
    function setExits(A, m, k, e) {
        const p = A.pos[k];
        if (!p || !p.q)
            return "That position is already closed.";
        const fut = p.inst.type === "FUT", q = m.quote(p.inst), now = fut ? q.ltp : m.spot();
        for (const kind of ["tp", "sl"]) {
            const x = e[kind];
            if (!x)
                continue;
            const bad = x.prem && !fut ? crossedPrem(kind, x.v, q.ltp, p.q > 0) : crossed(kind, x.v, now, gainsUp(p.inst.type, p.q), levelText);
            if (bad)
                return bad;
        }
        put(A, m, k, e);
        return null;
    }
    function moveOrder(A, m, id, e) {
        var _a;
        const o = A.orders.find((x) => x.id === id && !x.exit);
        if (!o)
            return "That order no longer exists.";
        const q = m.quote(o.inst), sl = o.type === "SL", price = (_a = e.price) !== null && _a !== void 0 ? _a : (sl ? o.trig : o.px), fut = o.inst.type === "FUT", up = gainsUp(o.inst.type, o.side);
        if (!(price > 0))
            return "Enter a price.";
        if (e.price != null && (sl === o.side > 0 ? price <= (sl ? q.ltp : q.bid) : price >= (sl ? q.ltp : q.ask)))
            return sl ? `A ${o.side > 0 ? "buy" : "sell"} stop order must stay ${o.side > 0 ? "above" : "below"} the price (${levelText(q.ltp)}).` : `That would fill at once. A ${o.side > 0 ? "buy" : "sell"} limit stays ${o.side > 0 ? "below" : "above"} the price (${levelText(q.ltp)}).`;
        const b = Object.assign(Object.assign(Object.assign({}, bracketOf(o)), e.tp !== void 0 ? { tp: e.tp } : {}), e.sl !== void 0 ? { sl: e.sl } : {});
        if (fut)
            for (const kind of ["tp", "sl"]) {
                const x = b[kind];
                if (x) {
                    const bad = wrongSide(kind, x.v, price, up, levelText);
                    if (bad)
                        return bad;
                }
            }
        if (sl)
            o.trig = price;
        else
            o.px = price;
        if (e.tp !== void 0) {
            o.tgt = e.tp && (e.tp.prem || fut) ? e.tp.v : null;
            o.ulTP = e.tp && !(e.tp.prem || fut) ? e.tp.v : null;
        }
        if (e.sl !== void 0) {
            o.sl = e.sl && (e.sl.prem || fut) ? e.sl.v : null;
            o.ulSL = e.sl && !(e.sl.prem || fut) ? e.sl.v : null;
        }
        A.ver++;
        return null;
    }
    const held = (A, o) => { var _a; return o.exit ? Math.min(o.qty, Math.abs(((_a = A.pos[ikey(o.inst)]) === null || _a === void 0 ? void 0 : _a.q) || 0)) : o.qty; };
    function check(A, m, hi, lo) {
        var _a, _b, _c, _d, _e;
        const sp = m.spot(), over = (exp) => m.T(exp) <= 0 && (m.over ? m.over(exp) : true);
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q && p.inst.type !== "FUT" && over(p.inst.exp)) {
                const avg = (_b = (_a = m.settles) === null || _a === void 0 ? void 0 : _a.call(m, p.inst.exp)) !== null && _b !== void 0 ? _b : null;
                fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), settledValue(p.inst, avg, sp), settledWhy(avg));
            }
        }
        const stopFirst = (o) => o.exit && !isTarget(o) ? 0 : 1;
        for (const o of A.orders.slice().sort((a, b) => stopFirst(a) - stopFirst(b))) {
            if (!A.orders.includes(o))
                continue;
            if (o.inst.type !== "FUT" && over(o.inst.exp)) {
                A.orders = A.orders.filter((x) => x !== o);
                A.ver++;
                continue;
            }
            if (o.type === "ULX") {
                if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl) {
                    const q = m.quote(o.inst);
                    A.orders = A.orders.filter((x) => x !== o);
                    exec(A, m, o, taken(m, o.inst, o.side, held(A, o), q));
                }
                continue;
            }
            const q = m.quote(o.inst), fut = o.inst.type === "FUT";
            if (o.type === "LMT") {
                const now = o.side > 0 ? q.ask <= o.px : q.bid >= o.px;
                if (now || fut && (o.side > 0 ? lo <= o.px : hi >= o.px)) {
                    A.orders = A.orders.filter((x) => x !== o);
                    exec(A, m, o, !now ? o.px : o.side > 0 ? Math.min(q.ask, o.px) : Math.max(q.bid, o.px));
                }
            }
            else if (o.type === "SL") {
                const [low, high] = fut ? [lo, hi] : (_d = (_c = m.range) === null || _c === void 0 ? void 0 : _c.call(m, o.inst)) !== null && _d !== void 0 ? _d : [q.ltp, q.ltp];
                if (o.side > 0 ? high >= o.trig : low <= o.trig) {
                    A.orders = A.orders.filter((x) => x !== o);
                    const px = taken(m, o.inst, o.side, held(A, o), q);
                    exec(A, m, o, !fut ? px : o.side > 0 ? Math.max(px, o.trig) : Math.min(px, o.trig));
                }
            }
        }
        if (A.fx) {
            const s = marginState(A, m);
            if (s.used > 0 && s.equity < s.used * A.fx.closeOut) {
                A.orders = [];
                for (const k of Object.keys(A.pos)) {
                    const p = A.pos[k];
                    if (p.q) {
                        const q = m.quote(p.inst);
                        fill(A, m, p.inst, -Math.sign(p.q), Math.abs(p.q), p.q > 0 ? q.bid : q.ask, "Margin call");
                    }
                }
                A.note = {
                    n: (((_e = A.note) === null || _e === void 0 ? void 0 : _e.n) || 0) + 1,
                    text: `Margin call: your equity (₹${Math.round(s.equity).toLocaleString("en-IN")}) fell below half of the margin in use (₹${Math.round(s.used).toLocaleString("en-IN")}). Every position was closed.`
                };
                A.ver++;
            }
        }
    }
    function cancelOrder(A, id) {
        const o = A.orders.find((x) => x.id === id);
        if (!o)
            return;
        A.orders = A.orders.filter((x) => x !== o);
        A.ver++;
    }
    function closePos(A, m, k, qty = 1e400) {
        const p = A.pos[k];
        if (!p || !p.q)
            return;
        const q = m.quote(p.inst), n = Math.min(qty, Math.abs(p.q));
        if (n >= Math.abs(p.q))
            A.orders = A.orders.filter((o) => !(o.exit && ikey(o.inst) === k));
        fill(A, m, p.inst, -Math.sign(p.q), n, taken(m, p.inst, -Math.sign(p.q), n, q), "Manual exit");
    }
    function mtm(A, m) {
        let u = 0;
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q) {
                const q = m.quote(p.inst);
                u += (q.ltp - p.avg) * p.q * worth(A);
            }
        }
        return {
            real: A.real,
            unreal: u,
            total: A.real + u
        };
    }
    function stateOf(A) {
        return JSON.parse(JSON.stringify({
            real: A.real,
            ch: A.ch || 0,
            pn: A.pn || 0,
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
        A.pn = c.pn || [...Object.values(A.pos).map((p) => p.n || 0), ...A.closed.map((x) => x.pn || 0)].reduce((m, n) => Math.max(m, n), 0);
        A.ch = c.ch != null ? +c.ch : Math.round((A.closed.reduce((n, x) => n + (x.charges || 0), 0) + Object.values(A.pos).reduce((n, p) => { var _a; return n + sumFees((_a = p.fee) !== null && _a !== void 0 ? _a : []); }, 0)) * 100) / 100;
    }
    function tidy(A, R = NSE_RATES) {
        if (!A.fx)
            for (const p of Object.values(A.pos))
                owed(p, R);
        for (const k of new Set(A.orders.filter((o) => o.exit).map((o) => ikey(o.inst))))
            trim(A, k);
    }
    function available(A) {
        let locked = 0;
        for (const k in A.pos) {
            const p = A.pos[k];
            if (p.q > 0 && p.inst.type !== "FUT")
                locked += p.avg * p.q;
        }
        return A.cash0 + A.real - locked;
    }
    function freeCash(A) {
        var _a;
        let wait = 0;
        for (const o of A.orders)
            if (!o.exit && o.side > 0 && o.inst.type !== "FUT") {
                const had = ((_a = A.pos[ikey(o.inst)]) === null || _a === void 0 ? void 0 : _a.q) || 0;
                wait += (o.type === "SL" ? o.trig : o.px) * Math.max(0, had < 0 ? o.qty + had : o.qty);
            }
        return available(A) - (A.ch || 0) - wait;
    }
    const MON$1 = [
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
    const pad$1 = (n) => String(n).padStart(2, "0");
    const hhmm$2 = (m) => {
        const t = 555 + m;
        return pad$1(Math.floor(t / 60)) + ":" + pad$1(t % 60);
    };
    const localDate$1 = (key) => {
        const [y, m, d] = key.split("-").map(Number);
        return new Date(y, m - 1, d);
    };
    const keyOf$2 = (x) => x.getFullYear() + "-" + pad$1(x.getMonth() + 1) + "-" + pad$1(x.getDate());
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
            return pad$1(d) + " " + MON$1[mo - 1];
        }
        stamp() {
            return this.dlabel(this.k) + " " + hhmm$2(this.m);
        }
        cursor() {
            return this.k * 375 + this.m;
        }
        iname(inst) {
            return inst.type === "FUT" ? "NIFTY SIM FUT" : `NIFTY ${this.dlabel(inst.exp)} ${inst.K} ${inst.type}`;
        }
        expiries() {
            return expiryDays(this.k, this.m, (i) => localDate$1(this.date(i)), (x) => isTradingDay(keyOf$2(x)));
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
    const HISTORY_LOTS = 44e3;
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
        var _a, _b;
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
            const R = REG[regime], N = I.len ? I.len(d) : DAY, sd = Math.sqrt(vr) * R.vol * ((_a = I.vol) !== null && _a !== void 0 ? _a : 1), sm = sd / Math.sqrt(DAY);
            const expiry = I.expiries === false ? null : expiryOf(date, I.isTD);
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
                shockAt = ri(15, N - 30);
                shockLen = ri(3, 8);
                shockSize = sgn() * (.5 + .9 * rnd()) * sd;
                if (type !== "news" && type !== "reversal")
                    type = "news";
            }
            let x = open;
            for (let m = 0; m < N; m++) {
                const f = tod(m) / todN, on = m < DAY;
                const late = expiry && on && m >= DAY - 90 ? expiry === "monthly" ? 1.6 : 1.45 : 1;
                let drift = base;
                if (legA && on)
                    drift += m < turn ? legA / Math.min(turn, DAY - 15) * (m < 15 ? .5 : 1) : 0;
                if (legB && on && m >= turn)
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
                const lateV = expiry && on && m >= DAY - 90 ? expiry === "monthly" ? 1.6 : 1.4 : 1;
                rawMin[k++] = {
                    d,
                    m,
                    o,
                    h,
                    l,
                    c,
                    v: Math.max(1, Math.round((I.busy ? 1e3 * I.busy(m, N) : 90 * tod(m)) * dayVF * (.7 + .6 * rnd()) * (1 + Math.abs(z) * .4) * vm * lateV))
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
            const surprise = (x - lp - legA - legB - shockSize - base * DAY) / R.vol / ((_b = I.vol) !== null && _b !== void 0 ? _b : 1);
            vr = Math.min(.016 ** 2, Math.max(.0045 ** 2, 28e-7 + .09 * surprise * surprise + .86 * vr));
            lp = x;
        }
        rawMin.length = k;
        return {
            rawMin,
            info,
            lp,
            vr
        };
    }
    const mix = (x) => {
        x = Math.imul(x ^ x >>> 15, 739982445);
        x = Math.imul(x ^ x >>> 12, 695872825);
        return (x ^ x >>> 15) >>> 0;
    };
    const PLACES$1 = 24;
    const N = 48;
    const EVERY = new Int32Array(N);
    const FIRST$1 = new Int32Array(N);
    const WIDE = new Float64Array(N);
    for (let i = 0; i < N; i++) {
        const l = i >> 1, h = mix(i + 1), n = l < 5 ? 2 + h % 7 : 6 + h % 25;
        EVERY[i] = n;
        FIRST$1[i] = (h >>> 8) % n;
        WIDE[i] = l === 0 ? .42 : l < 3 ? .3 : l < 6 ? .22 : .16;
    }
    function breath(key, l, s, beat) {
        const i = (l < PLACES$1 ? l : 23) * 2 + (s > 0 ? 1 : 0);
        return 1 + WIDE[i] * (mix(key ^ Math.imul(Math.floor((beat + FIRST$1[i]) / EVERY[i]) + 7, 0x9e3779b1)) / 0x80000000 - 1);
    }
    const now = [];
    function turning(beat) {
        now.length = 0;
        for (let i = 0; i < N; i++)
            if ((beat + FIRST$1[i]) % EVERY[i] === 0)
                now.push(i);
        return now;
    }
    const part = (key, n, salt) => mix(key ^ Math.imul(n + 11, salt)) / 4294967296;
    function busyOf(type, K, S, T) {
        const z = Math.log(K / S) / Math.max(.0035, .12 * Math.sqrt(T)) * (type === "CE" ? 1 : -1), share = z >= 0 ? Math.exp(-Math.pow(z / 1.35, 1.5)) : Math.exp(z / .4);
        return Math.max(.05, 1 - Math.exp(-2.5 * share * Math.min(1, Math.pow(5 / Math.max(.01, T * 252), 1.2))));
    }
    const wayOf = (last, first) => {
        const m = last - first;
        return m / (Math.abs(m) + 6);
    };
    const RUN = 12;
    const BACK = 60;
    function atAsk(type, K, day, S, T, way, beat) {
        const call = type === "CE", key = mix(Math.imul(K * 2 + (call ? 1 : 0), 0x9e3779b1) ^ Math.imul(day + 3, 0x5bd1e995)), busy = busyOf(type, K, S, T);
        let t = beat;
        for (let n = 0; n < BACK && part(key, t, 668265263) >= busy; n++)
            t--;
        const buyers = part(key, Math.floor((t + key % RUN) / RUN), 374761393) < .5 + .35 * way * (call ? 1 : -1);
        return part(key, t, 0x3c6ef372) < (buyers ? .83 : .17);
    }
    const DESKS = [
        "om",
        "bp",
        "hg",
        "nz",
        "rt"
    ];
    const DAY_BEATS = 112500;
    const keyOf$1 = (i) => `${i.exp}|${i.K}|${i.type}`;
    const open = (k) => {
        const [e, K, type] = k.split("|");
        return {
            exp: +e,
            K: +K,
            type
        };
    };
    const clamp$1 = (x, a, b) => Math.max(a, Math.min(b, x));
    const tick = (px) => Math.round(px * 20);
    const SHAPE = [
        .5,
        .75,
        .95,
        1.1,
        1.2,
        1.25,
        1.25,
        1.2,
        1.15,
        1.1,
        1.05,
        1,
        .95,
        .9,
        .85,
        .8,
        .75,
        .7,
        .65,
        .6,
        .55,
        .5,
        .45,
        .4
    ];
    const WAITS = [
        [0, 0],
        [.22, .12],
        [.07, .1],
        [.08, .1],
        [.12, .14]
    ];
    const TAKES = [
        [4, .35],
        [3, .7],
        [1, .83],
        [2, .89],
        [0, 1]
    ];
    const NEAREST = .8;
    const MONTHS = [.07, .02];
    const WEEKS = [
        .09,
        .02,
        .01
    ];
    const LATE = 103500;
    const upTo = (m) => .75 * m + 27.5 * (1 - Math.exp(-m / 25)) + 20 * (Math.exp((m - 375) / 40) - Math.exp(-9.375));
    const ALL = upTo(375);
    const doneBy = (beat) => (upTo(clamp$1(beat, 0, DAY_BEATS) / 300) + TAIL * Math.max(0, beat - DAY_BEATS) / 300) / ALL;
    const uneven$1 = (p, t) => {
        let x = Math.imul(p ^ t << 9, 73244475);
        x = Math.imul(x ^ x >>> 16, 73244475);
        return .7 + ((x ^ x >>> 16) >>> 0) % 1e3 / 1650;
    };
    var OptionMarket = class {
        constructor(src, w, lot = 65) {
            this.ahead = 0;
            this.tap = null;
            this.list = [];
            this.sum = [];
            this.lines = new Map();
            this.part = new Map();
            this.exps = {
                at: -1,
                e: []
            };
            this.W = [
                1,
                0,
                0,
                0,
                0
            ];
            this.to = 0;
            this.far = 1;
            this.w = w;
            this.lot = lot;
            if ("v" in src) {
                this.d = src;
                return;
            }
            this.d = {
                v: 1,
                rs: src.seed >>> 0 || 1,
                day: -1,
                bt: 0,
                from: 0,
                busy: 1,
                want: src.want,
                base: 0,
                lots: 0,
                val: 0,
                c: {},
                cash: {
                    om: 0,
                    bp: 0,
                    hg: 0,
                    nz: 0,
                    rt: 0
                },
                eat: {},
                mem: [],
                tb: null
            };
        }
        rnd() {
            let r = this.d.rs | 0;
            r = r + 0x6d2b79f5 | 0;
            this.d.rs = r;
            let t = Math.imul(r ^ r >>> 15, 1 | r);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        }
        randn() {
            let u = 0, v = 0;
            while (!u)
                u = this.rnd();
            while (!v)
                v = this.rnd();
            return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        }
        share(i, S, wide) {
            const z = Math.log(i.K / S) / wide * (i.type === "CE" ? 1 : -1);
            return (z >= 0 ? Math.exp(-Math.pow(z / 1.35, 1.5)) : Math.exp(z / .4)) * (i.K % 500 === 0 ? 1.4 : i.K % 100 === 0 ? 1.15 : .75);
        }
        T(exp) {
            return this.w.model().time(exp, this.d.day, this.d.tb[0]);
        }
        wide(exp) {
            return Math.max(.0035, .12 * Math.sqrt(this.T(exp)));
        }
        heart(exp) {
            var _a, _b, _c, _d;
            const d = this.d, [m, S] = d.tb;
            return (_d = (_c = (_b = (_a = this.w.model()).end) === null || _b === void 0 ? void 0 : _b.call(_a, S, exp, d.day, m)) === null || _c === void 0 ? void 0 : _c.F) !== null && _d !== void 0 ? _d : S;
        }
        table(look = false) {
            var _a;
            const d = this.d, m = Math.min(374, Math.floor(d.bt / 300)), now = this.w.spot(), b = d.tb, old = !b || !look && (m >= b[0] + 3 || Math.abs(now - b[1]) > 12 || m === 374 && b[0] !== 374);
            if (!old && this.list.length)
                return;
            if (old)
                d.tb = [
                    m,
                    now,
                    this.w.iv()
                ];
            const [m0, , iv] = d.tb, at = d.day * 2 + (m0 === 374 ? 1 : 0), step = d.want * 1e7 / this.lot / 7500;
            if (this.exps.at !== at)
                this.exps = {
                    at,
                    e: this.w.expiries(m0)
                };
            this.list = [];
            this.sum = [];
            this.lines.clear();
            this.part.clear();
            let weeks = 0, months = 0, all = 0, n = 0;
            for (const e of this.exps.e) {
                const T = this.T(e.d);
                if (T <= 0)
                    continue;
                const S = this.heart(e.d), part = n++ === 0 ? NEAREST : (_a = (e.monthly ? MONTHS[months++] : WEEKS[weeks++])) !== null && _a !== void 0 ? _a : .005, wide = this.wide(e.d), by = part > .1 ? 50 : part > .05 ? 100 : 500, far = Math.ceil(S * wide * (n > 1 ? 2 : 2.7) / by) * by, mid = Math.round(S / by) * by, L = [];
                let sum = 0;
                for (let K = mid - far; K <= mid + far; K += by) {
                    const vol = skewIv(iv, K, S, e.d, d.day, m0, this.w.model());
                    for (const type of ["CE", "PE"]) {
                        const i = {
                            type,
                            K,
                            exp: e.d
                        }, s = this.share(i, S, wide);
                        if (s < .02)
                            continue;
                        const p = Math.max(.05, bsFull(S, K, T, vol, type).p) * s;
                        sum += p;
                        L.push([
                            i,
                            s,
                            p
                        ]);
                    }
                }
                const per = step * part / Math.max(1e-6, sum);
                this.part.set(e.d, per);
                for (const [i, s, p] of L)
                    if (p / sum * part > 6e-4) {
                        const x = this.make(i, s * per);
                        all += p / sum * part;
                        this.list.push(x);
                        this.sum.push(all);
                    }
            }
        }
        make(i, L) {
            const k = keyOf$1(i), x = {
                i,
                k,
                L,
                unit: Math.max(1, L * 1.6)
            };
            this.lines.set(k, x);
            return x;
        }
        line(i, look = false) {
            var _a, _b;
            this.table(look);
            return (_a = this.lines.get(keyOf$1(i))) !== null && _a !== void 0 ? _a : this.make(i, ((_b = this.part.get(i.exp)) !== null && _b !== void 0 ? _b : 0) * this.share(i, this.heart(i.exp), this.wide(i.exp)));
        }
        waits(x, n) {
            const h = this.d.c[x.k], W = this.W, L = Math.max(.5, x.L);
            W[0] = 1;
            for (let g = 1; g < 5; g++) {
                this.aim(g, x.i);
                const over = ((h ? h[1 + g] : 0) / L - this.to) / this.far, w = WAITS[g][n] * clamp$1(1 + (n ? -over : over), .1, 1.8);
                W[g] = w;
                W[0] -= w;
            }
            return W;
        }
        get mood() {
            const m = this.d.mem;
            return m.length ? clamp$1((this.w.spot() - m[0]) / 25, -1, 1) : 0;
        }
        aim(g, i) {
            const up = i.type === "CE" ? 1 : -1;
            if (g === 3) {
                const late = this.d.bt > LATE;
                this.to = late ? 0 : 2 * this.mood * up;
                this.far = late ? 2 : 6;
            }
            else if (g === 4) {
                this.to = 3 + 2 * this.mood * up;
                this.far = 9;
            }
            else if (g === 1) {
                this.to = -5;
                this.far = 9;
            }
            else if (g === 2) {
                this.to = up < 0 ? 3 : -2;
                this.far = 8;
            }
            else {
                this.to = 0;
                this.far = 6;
            }
        }
        get beat() {
            return this.d.bt + this.ahead;
        }
        at(x, s, p, l, b) {
            const c = x.i.K * 7 + (x.i.type === "CE" ? 3 : 0), n = p * 2 + (s > 0 ? 1 : 0) + c;
            return Math.max(1, Math.round(x.unit * SHAPE[l] * uneven$1(n, Math.floor(b / 300)) * breath(n, l, s, b + c)));
        }
        gone(k, s) {
            const e = this.d.eat[k];
            return e ? Math.floor(e[s > 0 ? 0 : 1] * Math.pow(.5, this.beat - e[2])) : 0;
        }
        depth(i, n = 20) {
            const q = this.w.quote(i);
            if (q.expired || !this.d.tb)
                return {
                    b: [],
                    a: []
                };
            const x = this.line(i, true), t = this.beat;
            const f = (s) => {
                let left = this.gone(x.k, s);
                const best = tick(s > 0 ? q.ask : q.bid), out = [];
                for (let l = 0; l < 24 && out.length < n; l++) {
                    const p = best + s * l;
                    if (p < 1)
                        break;
                    const there = this.at(x, s, p, l, t), e = Math.min(left, there);
                    left -= e;
                    if (there > e)
                        out.push([p / 20, there - e]);
                }
                return out;
            };
            return {
                b: f(-1),
                a: f(1)
            };
        }
        lotsTo(i, s, n, lim) {
            let sum = 0;
            for (const [p, x] of this.depth(i, n)[s > 0 ? "a" : "b"]) {
                if (lim != null && (s > 0 ? p > lim + 1e-9 : p < lim - 1e-9))
                    break;
                sum += x;
            }
            return sum;
        }
        estimate(i, s, lots) {
            let left = lots, val = 0;
            for (const [p, x] of this.depth(i, 24)[s > 0 ? "a" : "b"]) {
                const f = Math.min(left, x);
                val += f * p;
                left -= f;
                if (left <= 0)
                    return val / lots;
            }
            return null;
        }
        take(who, i, s, lots, n = 24, lim) {
            const q = this.w.quote(i);
            if (q.expired || !(lots > 0))
                return {
                    f: 0,
                    val: 0
                };
            return this.walk(who, DESKS.indexOf(who), this.line(i), q, s, lots, n, lim);
        }
        walk(who, me, x, q, s, lots, n, lim) {
            var _a;
            const d = this.d, W = this.waits(x, s > 0 ? 0 : 1), free = me < 0 ? 1 : 1 - W[me], best = tick(s > 0 ? q.ask : q.bid), end = lim == null ? 0 : tick(lim), t = this.beat, was = this.gone(x.k, s);
            let left = lots, val = 0, off = was, seen = 0;
            for (let l = 0; l < 24 && left > 0 && seen < n; l++) {
                const p = best + s * l;
                if (p < 1 || lim != null && (s > 0 ? p > end : p < end))
                    break;
                let there = this.at(x, s, p, l, t);
                if (off > 0) {
                    const e = Math.min(off, there);
                    off -= e;
                    there -= e;
                    if (!there)
                        continue;
                }
                seen++;
                const f = Math.min(left, Math.floor(there * free));
                left -= f;
                val += f * p;
            }
            const f = lots - left;
            if (!f)
                return {
                    f: 0,
                    val: 0
                };
            const R = (_a = d.c[x.k]) !== null && _a !== void 0 ? _a : (d.c[x.k] = [
                0,
                0,
                0,
                0,
                0,
                0
            ]), main = me === 0 ? 1 : 0;
            let rest = f, money = val;
            R[0] += f;
            d.lots += f;
            d.val += val;
            for (let g = 1; g < 5; g++)
                if (g !== me && g !== main) {
                    const y = Math.floor(f * W[g] / free);
                    if (y > 0) {
                        const v = Math.round(val * y / f);
                        rest -= y;
                        money -= v;
                        this.deal(g, x.k, R, who, s, y, v);
                    }
                }
            if (rest > 0)
                this.deal(main, x.k, R, who, s, rest, money);
            if (me >= 0) {
                R[1 + me] += s * f;
                d.cash[DESKS[me]] -= s * val;
            }
            const o = this.gone(x.k, -s);
            d.eat[x.k] = s > 0 ? [
                was + f,
                o,
                t
            ] : [
                o,
                was + f,
                t
            ];
            return {
                f,
                val: val / 20
            };
        }
        deal(g, k, R, who, s, y, v) {
            R[1 + g] -= s * y;
            this.d.cash[DESKS[g]] += s * v;
            if (this.tap)
                this.tap(s > 0 ? who : DESKS[g], s > 0 ? DESKS[g] : who, k, y, v);
        }
        hand(g, i, s, lots, px) {
            var _a;
            const k = keyOf$1(i), R = (_a = this.d.c[k]) !== null && _a !== void 0 ? _a : (this.d.c[k] = [
                0,
                0,
                0,
                0,
                0,
                0
            ]);
            R[1 + DESKS.indexOf(g)] += s * lots;
            this.d.cash[g] -= s * lots * px * 20;
        }
        order(v, most) {
            var _a, _b;
            const d = this.d, u = this.rnd(), g = TAKES.find((x) => u < x[1])[0], at = this.rnd() * this.sum[this.sum.length - 1];
            if (g === 3 && d.bt > LATE)
                return this.close(at);
            let lo = 0, hi = this.sum.length - 1;
            while (lo < hi) {
                const m = lo + hi >> 1;
                if (this.sum[m] < at)
                    lo = m + 1;
                else
                    hi = m;
            }
            const x = this.list[lo], h = ((_b = (_a = d.c[x.k]) === null || _a === void 0 ? void 0 : _a[1 + g]) !== null && _b !== void 0 ? _b : 0) / x.L;
            this.aim(g, x.i);
            const s = this.rnd() < clamp$1(.5 + .5 * (this.to - h) / this.far, .06, .94) ? 1 : -1, q = this.w.quote(x.i);
            if (q.expired)
                return;
            this.walk(DESKS[g], g, x, q, s, Math.min(Math.max(1, Math.round(v / tick(q.mid))), Math.ceil(x.L * most) + 2), Math.ceil(most * 1.3));
        }
        close(at) {
            let n = 0;
            for (const k in this.d.c)
                if (this.d.c[k][4])
                    n++;
            if (!n)
                return;
            let j = Math.floor(at / this.sum[this.sum.length - 1] * n) % n, key = "";
            for (const k in this.d.c)
                if (this.d.c[k][4] && j-- === 0) {
                    key = k;
                    break;
                }
            const h = this.d.c[key][4], i = open(key), q = this.w.quote(i);
            if (q.expired)
                return;
            const x = this.line(i);
            this.walk("nz", 3, x, q, -Math.sign(h), Math.min(Math.abs(h), Math.ceil(x.L * 8) + 5), 8);
        }
        begin(day, from = 0) {
            var _a;
            const d = this.d;
            d.day = day;
            d.bt = d.from = from;
            d.lots = d.val = d.base = 0;
            d.eat = {};
            d.mem = [];
            d.tb = null;
            for (const k of Object.keys(d.c)) {
                const r = d.c[k];
                r[0] = 0;
                if (!(r[1] || r[2] || r[3] || r[4] || r[5]))
                    delete d.c[k];
            }
            d.busy = clamp$1(Math.exp(this.randn() * .1) * (((_a = this.w.expiries(0)[0]) === null || _a === void 0 ? void 0 : _a.d) === day ? 1.08 : 1), .82, 1.22);
            this.table();
        }
        resize(want) {
            const d = this.d;
            if (want === d.want)
                return;
            d.want = want;
            d.from = d.bt;
            d.base = d.val;
            if (d.tb) {
                d.tb = null;
                this.table();
            }
        }
        run(beats, n) {
            const d = this.d, all = d.want * 1e7 / this.lot * 20 * d.busy, most = 6 * Math.max(1, beats / n);
            for (let j = 1; j <= n; j++) {
                const was = d.bt;
                d.bt += Math.round(beats * j / n) - Math.round(beats * (j - 1) / n);
                if (!was || Math.floor(d.bt / 300) !== Math.floor(was / 300)) {
                    if (d.mem.length > 6)
                        d.mem.shift();
                    d.mem.push(this.w.spot());
                }
                this.table();
                const due = all * (doneBy(d.bt) - doneBy(d.from)) - (d.val - d.base);
                if (due > 0)
                    this.order(due * Math.exp(this.randn() * .7 - .1), most);
            }
            if (d.bt % 40 < beats) {
                for (const k in d.eat)
                    if (d.bt - d.eat[k][2] > 40)
                        delete d.eat[k];
            }
        }
        full() {
            this.d.eat = {};
        }
        expire(exp, S) {
            for (const k of Object.keys(this.d.c)) {
                const i = open(k);
                if (i.exp !== exp)
                    continue;
                const v = Math.round(Math.max(0, i.type === "CE" ? S - i.K : i.K - S) * 20), r = this.d.c[k];
                DESKS.forEach((g, n) => {
                    this.d.cash[g] += r[1 + n] * v;
                });
                delete this.d.c[k];
            }
        }
        get today() {
            return {
                lots: this.d.lots,
                crore: this.d.val / 20 * this.lot / 1e7
            };
        }
        lotsOf(i) {
            var _a, _b;
            return (_b = (_a = this.d.c[keyOf$1(i)]) === null || _a === void 0 ? void 0 : _a[0]) !== null && _b !== void 0 ? _b : 0;
        }
        worth() {
            const v = [
                0,
                0,
                0,
                0,
                0
            ], out = {};
            for (const k in this.d.c) {
                const r = this.d.c[k];
                if (r[1] || r[2] || r[3] || r[4] || r[5]) {
                    const i = open(k), p = this.w.last ? this.w.last(i) : this.w.quote(i).ltp;
                    for (let g = 0; g < 5; g++)
                        v[g] += r[1 + g] * p;
                }
            }
            DESKS.forEach((g, n) => {
                out[g] = (v[n] + this.d.cash[g] / 20) * this.lot;
            });
            return out;
        }
        held() {
            const e = new Set();
            for (const k in this.d.c)
                e.add(open(k).exp);
            return [...e];
        }
        chain(exp) {
            const out = {}, at = exp + "|";
            for (const k in this.d.c)
                if (k.startsWith(at) && this.d.c[k][0])
                    out[k.slice(at.length)] = this.d.c[k][0];
            return out;
        }
        positions(g) {
            const n = 1 + DESKS.indexOf(g), out = [];
            for (const k in this.d.c)
                if (this.d.c[k][n])
                    out.push({
                        i: open(k),
                        lots: this.d.c[k][n]
                    });
            return out;
        }
    };
    function makeMarket(seed, opt) {
        var _a, _b, _c, _d;
        opt = opt || {};
        const def = (_a = opt.market) !== null && _a !== void 0 ? _a : MARKETS.nifty, NIFTY = def.id === "nifty", money = fxPrefsOf(opt.fx, def), perDay = def.volume == null ? null : money.volume;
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
        const DAY = def.minutes, INDEX = (_b = def.index) !== null && _b !== void 0 ? _b : DAY, LATE = INDEX < DAY, OPEN = def.open, ZONE = def.zone, HD = opt.histDays || 1500, HI = opt.intraDays || 20, END_PRICE = opt.endPrice || def.history.to;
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
        const OLD = (opt === null || opt === void 0 ? void 0 : opt.history) === "realistic" ? null : new Set([
            "2026-12-25",
            "2027-01-26",
            "2027-03-04",
            "2027-03-26"
        ]);
        const dkey = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        const isTD = (d) => d.getDay() > 0 && d.getDay() < 6 && !(OLD ? OLD.has(dkey(d)) : def.holiday(dkey(d)));
        const days = [];
        {
            const back = [];
            const d = opt.histEnd ? new Date(opt.histEnd) : new Date(def.history.last + "T00:00");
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
        const lens = [], lenOf = (d) => {
            var _a;
            if (d < 0)
                return DAY;
            const v = lens[d];
            if (v !== void 0)
                return v;
            ensureDay(d);
            return lens[d] = (_a = def.short(dkey(days[d]))) !== null && _a !== void 0 ? _a : DAY;
        };
        const opens = [];
        function utc(g) {
            const d = Math.max(0, Math.floor(g / DAY));
            ensureDay(d);
            let u = opens[d];
            if (u === void 0) {
                const x = days[d];
                u = opens[d] = utcOf(ZONE, x.getFullYear(), x.getMonth() + 1, x.getDate(), OPEN);
            }
            return u + (g - d * DAY) * 6e4;
        }
        function gAt(ms) {
            let lo = 0, hi = days.length - 1;
            while (lo < hi) {
                const k = lo + hi + 1 >> 1;
                if (utc(k * DAY) <= ms)
                    lo = k;
                else
                    hi = k - 1;
            }
            const m = Math.ceil((ms - utc(lo * DAY)) / 6e4);
            return m >= lenOf(lo) ? (lo + 1) * DAY : lo * DAY + Math.max(0, m);
        }
        const before = (g) => {
            const d = Math.floor(g / DAY);
            return g % DAY || d < 1 ? g - 1 : (d - 1) * DAY + lenOf(d - 1) - 1;
        };
        const dayOf = (g) => {
            const w = wallOf(shownZone(), utc(g));
            return `${w.y}-${two$2(w.mo)}-${two$2(w.d)}`;
        };
        function minuteFrom(iso, time) {
            const at = (day) => {
                const [y, mo, d] = day.split("-").map(Number), [h, m] = time.split(":").map(Number);
                return gAt(utcOf(shownZone(), y, mo, d, (h || 0) * 60 + (m || 0)));
            };
            const g = at(iso);
            return dayOf(g) === iso || g > 0 && dayOf(before(g)) === iso ? g : at(dayOf(g));
        }
        function minuteAt(iso, time) {
            const g = minuteFrom(iso, time);
            return g % DAY === 0 && g > 0 && dayOf(before(g)) === iso && dayOf(g) !== iso ? before(g) : g;
        }
        const clock = (g, after = 0, seconds = false) => clockText(utc(g) + after * 1e3, seconds), date = (g, year = false) => dateText(utc(g), year);
        const tod = (m) => m >= INDEX ? TAIL : .75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp(-(INDEX - m) / 40);
        let todN = 0;
        for (let m = 0; m < INDEX; m++)
            todN += tod(m) ** 2;
        todN = Math.sqrt(todN / INDEX);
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
                v: Math.round((perDay == null ? INDEX * 95 : perDay * .8) * (.7 + .6 * rnd()) * (1 + Math.abs(z) * .3))
            });
            vr = 42e-7 + .09 * r * r + .86 * vr;
            lp = c;
        }
        let histInfo = [];
        if ((opt === null || opt === void 0 ? void 0 : opt.history) === "realistic") {
            const g = genRealisticIntraday(Object.assign({ rnd,
                randn,
                days, d0: HD, n: HI, DAY: INDEX, tod,
                todN,
                lp,
                vr,
                isTD }, NIFTY ? LATE ? { len: lenOf } : {} : {
                len: lenOf,
                vol: def.history.vol,
                expiries: false,
                busy: (_c = def.busy) !== null && _c !== void 0 ? _c : void 0
            }));
            if (def.history.from != null) {
                const N = g.rawMin.length, miss = Math.log(def.history.to / def.history.from) - (g.lp - g.rawMin[0].o);
                g.rawMin.forEach((b, i) => {
                    const a = miss * i / N, z = miss * (i + 1) / N;
                    b.o += a;
                    b.c += z;
                    b.h += Math.max(a, z);
                    b.l += Math.min(a, z);
                });
                g.lp += miss;
            }
            if (perDay != null) {
                let sum = 0;
                for (const b of g.rawMin)
                    sum += b.v;
                const k = perDay * HI / sum;
                for (const b of g.rawMin)
                    b.v = Math.max(1, Math.round(b.v * k));
            }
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
        const eng = (_d = opt.engine) !== null && _d !== void 0 ? _d : makeSim(seed * 7 + 3, Object.assign({ start: M[M.length - 1].c }, NIFTY ? LATE ? { market: {
                DAY,
                index: INDEX,
                open: OPEN,
                len: (k) => lenOf(LIVE0 + k),
                busy: null,
                unit: 1,
                word: "lots"
            } } : {} : { market: Object.assign({ DAY, open: OPEN, len: (k) => lenOf(LIVE0 + k), busy: def.busy, unit: perDay == null ? 1 : perDay / 44400, word: def.unit }, def.live) }));
        const starts = [0];
        const dayStart = (k) => {
            while (starts.length <= k)
                starts.push(starts[starts.length - 1] + lenOf(LIVE0 + starts.length - 1) * eng.SPC);
            return starts[k];
        };
        let nowK = 0;
        const stepIn = (step) => {
            if (opt.engine || !LATE)
                return step % (eng.SPC * DAY);
            while (dayStart(nowK + 1) <= step)
                nowK++;
            while (nowK && dayStart(nowK) > step)
                nowK--;
            return step - dayStart(nowK);
        };
        const closed = () => LATE && stepIn(eng.step) >= INDEX * eng.SPC;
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
        function liveSteps(n) {
            for (let i = 0; i < n; i++) {
                if (stops())
                    hear(14);
                eng.fn.step();
                optStep();
                from = to = eng.step * 15;
                heard = to;
                if (A.orders.length || A.fx && busy() || LATE && stepIn(eng.step) === INDEX * eng.SPC && busy()) {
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
            while (eng.candles.length === before && guard++ < 200) {
                eng.fn.step();
                optStep();
            }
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
        function touched(i) {
            for (const k in cache) {
                const b = cache[k].bars;
                let n = b.length;
                while (n && b[n - 1].i1 >= i)
                    n--;
                if (n === b.length)
                    continue;
                cache[k].bars = b.slice(0, n);
                if (!n)
                    cache[k].gen = -1;
                else
                    cache[k].ci = b[n - 1].i1;
            }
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
            const t = OPEN + m;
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
        const meant = [], means = (d) => {
            var _a;
            if (!def.mean || d < INTRA0)
                return false;
            ensureDay(d);
            return (_a = meant[d]) !== null && _a !== void 0 ? _a : (meant[d] = def.mean(dkey(days[d])));
        };
        let half = {
            d: -1,
            i: 0
        };
        const meanSum = (d, m) => {
            const n = Math.min(m - 345, 30);
            if (n <= 0)
                return 0;
            if (half.d !== d)
                half = {
                    d,
                    i: idxOfG(d * DAY + 345)
                };
            let s = 0;
            for (let j = 0; j < n; j++)
                s += M[half.i + j].c;
            return s;
        };
        let kept = null;
        const settled = (P) => {
            if (!def.mean)
                return P;
            if ((kept === null || kept === void 0 ? void 0 : kept[0]) !== P)
                kept = [P, averaged(P, means, meanSum)];
            return kept[1];
        };
        const settles = (expD) => means(expD) ? settledAt(meanSum(expD, 375)) : null;
        const base = () => { var _a; return !NIFTY || opt.history !== "realistic" ? null : opt.engine ? (_a = opt.prices) !== null && _a !== void 0 ? _a : null : eng.ctl.iv ? SIM_VOL : null; }, level = () => { var _a, _b; return opt.engine ? (_b = (_a = eng.vs) === null || _a === void 0 ? void 0 : _a[3]) !== null && _b !== void 0 ? _b : 1 : eng.ctl.vol; }, model = () => {
            const B = base();
            return settled(B ? modelOf(B, level()) : EVEN);
        };
        function T(expD) {
            const n = now();
            return model().time(expD, n.d, n.m);
        }
        const timeAt = (expD, g) => {
            const d = Math.floor(g / DAY);
            return model().time(expD, d, g - d * DAY);
        };
        const ivMin = new Map();
        const ivAt = (k) => ivAtMinute(k, (j) => M[j].c, (j) => M[j].d);
        const known = [];
        let knew = {
            i: -1,
            v: null
        };
        function volAfter(i) {
            var _a;
            if (knew.v && knew.i === i)
                return knew.v;
            let j = knew.v && knew.i < i ? knew.i : -1, v = j >= 0 ? knew.v : null;
            const k = Math.min(known.length - 1, Math.floor(i / DAY));
            if (k >= 0 && k * DAY > j) {
                j = k * DAY;
                v = known[k];
            }
            while (j < i) {
                const c = M[++j], p = j && M[j - 1].d === c.d ? M[j - 1].c : null;
                if (!v || c.d === LIVE0 && p == null)
                    v = newVol(c.o, c.d < LIVE0 ? SIM_VOL : (_a = base()) !== null && _a !== void 0 ? _a : SIM_VOL);
                v = volStep(v, c.c, p, c.m, c.lv);
                if (j % DAY === 0)
                    known[j / DAY] = v;
            }
            knew = {
                i,
                v
            };
            return v;
        }
        const baseOf = (d) => { var _a; return d < LIVE0 ? SIM_VOL : (_a = base()) !== null && _a !== void 0 ? _a : SIM_VOL; };
        function volIn(i, last, lv) {
            const c = M[i], B = baseOf(c.d);
            if (last === void 0)
                return volNow(volAfter(i), B, c.c, c.c, c.m, c.lv);
            const p = i && M[i - 1].d === c.d ? M[i - 1].c : null;
            return volNow(i ? volAfter(i - 1) : newVol(c.o, B), B, last, p, c.m, lv !== null && lv !== void 0 ? lv : c.lv);
        }
        function volLive() {
            const i = M.length - 1, B = base(), s = opt.engine ? eng.vs : null;
            if (!s)
                return volIn(i, eng.last, eng.ctl.vol);
            const c = M[i], p = i && M[i - 1].d === c.d ? M[i - 1].c : null;
            return volNow({
                f: s[0],
                s: s[1],
                e: s[2]
            }, B, eng.last, p, c.m, s[3]);
        }
        function ivAtm() {
            var _a, _b;
            const i = curIdx();
            if (base())
                return i < 0 ? volNow(newVol(spot(), SIM_VOL), SIM_VOL, spot(), null, 0) : isLive() ? volLive() + ((_a = eng.ivx) !== null && _a !== void 0 ? _a : 0) : volIn(i);
            if (i < 0)
                return ivAt(-1);
            if (ivMin.size > 2e5)
                ivMin.clear();
            const live = isLive();
            return (live ? (_b = eng.ivx) !== null && _b !== void 0 ? _b : 0 : 0) + ivAtmAt(i, (k) => {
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
        const ivIf = (Sp, a = ivAtm()) => base() ? volAt(a, spot(), Sp) : a;
        function iv(K, Sp, expD) {
            const n = now();
            return skewIv(ivIf(Sp), K, Sp, expD, n.d, n.m, model());
        }
        const planAt = (c, Sp, g) => {
            const n = now();
            return planned$1(model(), c, Sp, {
                d: n.d,
                m: n.m,
                g: S.cursor,
                last: spot(),
                vol: ivIf(Sp),
                t: timeAt(c.exp, g)
            }, g, DAY);
        };
        function quote(inst, atSpot) {
            var _a, _b;
            const Sp = atSpot == null ? spot() : atSpot;
            if (inst.type === "FUT") {
                const t = !isLive() || atSpot != null ? null : opt.engine || NIFTY && !eng.deep ? eng.touch : [(_a = eng.fn.bestBid()) !== null && _a !== void 0 ? _a : Sp - 1, (_b = eng.fn.bestAsk()) !== null && _b !== void 0 ? _b : Sp + 1];
                return {
                    mid: Sp,
                    bid: t ? t[0] : Sp - .5,
                    ask: t ? t[1] : Sp + .5,
                    ltp: Sp
                };
            }
            const n = now(), a = ivAtm(), q = optionQuote(inst.type, inst.K, inst.exp, Sp, n.d, n.m, ivIf(Sp, a), model(), !spread() ? void 0 : isLive() ? stir(a) : stirOf(baseOf(n.d), a, n.m, 0));
            if (atSpot == null && !q.expired && moves() && isLive())
                q.ltp = asked(inst, q.T, beatNow()) ? q.ask : q.bid;
            return q;
        }
        function chain(expD, width) {
            const Sp = spot(), atm = Math.round(Sp / 50) * 50, rows = [];
            for (let k = -width; k <= width; k++) {
                const K = atm + k * 50;
                const c = quote({
                    type: "CE",
                    K,
                    exp: expD
                }), p = quote({
                    type: "PE",
                    K,
                    exp: expD
                });
                if (O && isLive()) {
                    c.v = O.lotsOf({
                        type: "CE",
                        K,
                        exp: expD
                    });
                    p.v = O.lotsOf({
                        type: "PE",
                        K,
                        exp: expD
                    });
                }
                rows.push({
                    K,
                    ce: c,
                    pe: p
                });
            }
            return {
                atm,
                rows,
                spot: Sp
            };
        }
        let since = () => 0;
        const within = (f) => {
            since = f;
        }, look = () => {
            if (O)
                O.ahead = since();
            return O;
        };
        let shown = null;
        const prints = (beat) => {
            shown = beat;
        };
        const moves = () => opt.engine ? !!shown : NIFTY && !!eng.ctl.opt, beatNow = () => shown ? shown() : eng.step * 15 + since();
        const first = () => !eng.cur || eng.step % eng.SPC === 0 && !eng.early ? eng.last : eng.cur.o;
        const spread = () => opt.engine ? !!opt.spread : NIFTY && !!eng.ctl.spread;
        function stir(iv) {
            var _a, _b, _c;
            const at = eng.step % eng.SPC, begun = at !== 0 || !!eng.early, L = eng.candles, b = Math.floor(stepIn(eng.step) / eng.SPC) ? L[L.length - (begun ? 2 : 1)] : null;
            return stirOf((_a = base()) !== null && _a !== void 0 ? _a : SIM_VOL, iv, (_c = (_b = eng.cur) === null || _b === void 0 ? void 0 : _b.m) !== null && _c !== void 0 ? _c : 0, lately(eng.last - first(), b ? b.c - b.o : 0, at / eng.SPC) / eng.last);
        }
        const asked = (i, T, beat) => atAsk(i.type, i.K, i.exp - LIVE0, eng.last, T, wayOf(eng.last, first()), beat);
        let from = 0, to = 0, heard = 0;
        const over = () => { var _a; return (_a = eng.over) !== null && _a !== void 0 ? _a : stepIn(eng.step) === 0; }, stops = () => moves() && A.orders.some((o) => o.type === "SL" && o.inst.type !== "FUT");
        function hear(b) {
            const at = eng.step * 15 + b;
            if (at <= heard)
                return;
            from = heard + 1;
            to = at;
            heard = at;
            if (stops() && isLive() && !over())
                check$1();
        }
        function range(i) {
            const q = quote(i);
            if (i.type === "FUT" || !moves() || q.expired)
                return [q.ltp, q.ltp];
            let a = false, b = false;
            for (let n = from; n <= to && !(a && b); n++)
                if (asked(i, q.T, n))
                    a = true;
                else
                    b = true;
            return [b ? q.bid : q.ask, a ? q.ask : q.bid];
        }
        let O = null, optFrom = 0, ivNow = {
            step: -1,
            last: NaN,
            v: 0
        };
        const ivLive = () => {
            if (ivNow.step === eng.step && ivNow.last === eng.last)
                return ivNow.v;
            sync();
            if (base()) {
                ivNow = {
                    step: eng.step,
                    last: eng.last,
                    v: volLive()
                };
                return ivNow.v;
            }
            const i = M.length - 1, v = ivAtmAt(i, (k) => {
                let x = k < i ? ivMin.get(M[k].g) : void 0;
                if (x === void 0) {
                    x = ivAt(k);
                    if (k < i)
                        ivMin.set(M[k].g, x);
                }
                return x;
            });
            ivNow = {
                step: eng.step,
                last: eng.last,
                v
            };
            return v;
        };
        let then = null;
        const world = {
            spot: () => { var _a; return (_a = then === null || then === void 0 ? void 0 : then.last) !== null && _a !== void 0 ? _a : eng.last; },
            iv: () => { var _a; return (_a = then === null || then === void 0 ? void 0 : then.iv) !== null && _a !== void 0 ? _a : ivLive(); },
            model,
            quote: (i) => { var _a, _b, _c, _d; return optionQuote(i.type, i.K, i.exp, (_a = then === null || then === void 0 ? void 0 : then.last) !== null && _a !== void 0 ? _a : eng.last, LIVE0 + eng.cur.day, (_b = then === null || then === void 0 ? void 0 : then.m) !== null && _b !== void 0 ? _b : eng.cur.m, (_c = then === null || then === void 0 ? void 0 : then.iv) !== null && _c !== void 0 ? _c : ivLive(), model(), !spread() ? void 0 : then ? stirOf((_d = base()) !== null && _d !== void 0 ? _d : SIM_VOL, then.iv, then.m, 0) : stir(ivLive())); },
            expiries: (m) => {
                const d = LIVE0 + eng.cur.day;
                ensureDay(d + 80);
                return expiryDays(d, m, (i) => days[i], isTD);
            }
        };
        function optStep() {
            const now = optNow(15);
            if (now) {
                now.resize(eng.ctl.opt);
                now.run(15, 6);
                now.full();
            }
        }
        const optSet = () => {
            ivNow.step = -1;
            if (!eng.step)
                return;
            const now = optNow(0);
            if (now) {
                now.resize(eng.ctl.opt);
                now.full();
            }
        };
        function optNow(ahead) {
            if (!NIFTY || opt.engine || !eng.ctl.opt || eng.step <= optFrom)
                return null;
            const d = LIVE0 + eng.cur.day;
            if (O)
                O.ahead = 0;
            if (O && O.d.day === d)
                return O;
            const at = (stepIn(eng.step - 1) + 1) * 15 - ahead;
            sync();
            const first = M.length - 1 - eng.cur.m, minute = (i) => ({
                i,
                last: M[i].c,
                m: M[i].m,
                iv: base() ? volIn(i) : ivAtmAt(i, (k) => {
                    let x = ivMin.get(M[k].g);
                    if (x === void 0)
                        ivMin.set(M[k].g, x = ivAt(k));
                    return x;
                })
            });
            if (first < M.length - 1)
                then = minute(first);
            O = new OptionMarket({
                seed: Math.imul(seed * 31 + d, 0x9e3779b1) >>> 0,
                want: eng.ctl.opt
            }, world, A.lot);
            O.begin(d);
            for (let i = first; i < M.length - 1; i++) {
                then = minute(i);
                O.run(300, 120);
            }
            then = null;
            if (at > O.d.bt)
                O.run(at - O.d.bt, Math.max(1, Math.round((at - O.d.bt) / 2.5)));
            return O;
        }
        const optionsFrom = (step) => {
            optFrom = step;
        };
        const ft = {
            day: -1,
            i: 0,
            lots: 0,
            val: 0
        }, addFut = (c) => {
            let v = 0;
            for (const p in c.fp)
                v += (c.fp[p][0] + c.fp[p][1]) * +p;
            return [c.v, v];
        };
        function turnover() {
            var _a;
            if (!NIFTY || opt.engine || !eng.ctl.fut || !eng.cur)
                return null;
            const n = eng.candles.length - 1, d = eng.cur.day;
            if (ft.day !== d) {
                ft.day = d;
                ft.lots = ft.val = 0;
                ft.i = n;
                while (ft.i > 0 && eng.candles[ft.i - 1].day === d)
                    ft.i--;
            }
            for (; ft.i < n; ft.i++) {
                const [a, b] = addFut(eng.candles[ft.i]);
                ft.lots += a;
                ft.val += b;
            }
            const [a, b] = addFut(eng.cur), o = O && O.d.day === LIVE0 + d ? O.today : {
                lots: 0,
                crore: 0
            };
            return [
                ft.lots + a,
                (ft.val + b) * A.lot / 1e7,
                o.lots,
                o.crore,
                eng.ctl.fut,
                (_a = eng.ctl.opt) !== null && _a !== void 0 ? _a : 0
            ];
        }
        const unit = () => { var _a; return NIFTY ? 1 : ((_a = eng.unit) !== null && _a !== void 0 ? _a : 1) / money.lot; };
        const stands = (s, p, l) => Math.max(1, Math.round((s > 0 ? eng.bids : eng.asks).get(p).reduce((x, r) => x + r.q, 0) * breath(p, l, s, eng.step * 15 + since())));
        function depth(i, n = 20) {
            var _a, _b;
            if (!isLive() || opt.engine)
                return null;
            if (i.type !== "FUT")
                return (_b = (_a = look()) === null || _a === void 0 ? void 0 : _a.depth(i, n)) !== null && _b !== void 0 ? _b : null;
            if (!eng.deep)
                return null;
            const f = (s) => (s > 0 ? eng.bidPx : eng.askPx).slice(0, n).map((p, l) => {
                const q = stands(s, p, l);
                return [p, NIFTY ? q : Math.max(1, Math.round(q * unit()))];
            });
            return {
                b: f(1),
                a: f(-1)
            };
        }
        function dealAt(i, side, qty, best, take) {
            if (!isLive() || opt.engine || (i.type === "FUT" ? !eng.deep : !O))
                return best;
            const lots = qty / A.lot / unit(), s = side > 0 ? 1 : -1;
            let left = lots, val = 0, last = best;
            if (i.type === "FUT") {
                let l = 0;
                for (const p of s > 0 ? eng.askPx : eng.bidPx) {
                    const f = Math.min(left, stands(s > 0 ? -1 : 1, p, l++));
                    val += f * p;
                    left -= f;
                    last = p;
                    if (left <= 0)
                        break;
                }
            }
            else if (look() && O) {
                for (const [p, x] of O.depth(i, 24)[s > 0 ? "a" : "b"]) {
                    const f = Math.min(left, x);
                    val += f * p;
                    left -= f;
                    last = p;
                    if (left <= 0)
                        break;
                }
                if (take)
                    O.take("you", i, s, lots);
            }
            else
                return best;
            return lots > 0 ? Math.round((val + left * last) / lots * 1e4) / 1e4 : best;
        }
        function contracts() {
            var _a, _b, _c;
            if (perDay == null || !eng.cur)
                return null;
            let n = 0;
            for (let i = eng.candles.length - 1; i >= 0 && eng.candles[i].day === eng.cur.day; i--)
                n += eng.candles[i].v;
            const L = lenOf(LIVE0 + eng.cur.day), at = eng.cur.m + ((eng.step - 1) % eng.SPC + 1) / eng.SPC;
            let a = 0, all = 0;
            for (let m = 0; m < L; m++) {
                const w = (_b = (_a = def.busy) === null || _a === void 0 ? void 0 : _a.call(def, m, L)) !== null && _b !== void 0 ? _b : 1;
                all += w;
                a += w * Math.max(0, Math.min(1, at - m));
            }
            return {
                n,
                want: Math.round(((_c = eng.ctl.per) !== null && _c !== void 0 ? _c : perDay) * L / DAY),
                part: a / all
            };
        }
        let histV = null, histD = null, histK = 1;
        function historyFor(fut) {
            if (NIFTY)
                scaleHistory(fut * 1e7 / (M[rawMin.length - 1].c * A.lot) / HISTORY_LOTS);
        }
        function historyPer(per) {
            if (perDay != null)
                scaleHistory(per / perDay);
        }
        function scaleHistory(x) {
            const n = rawMin.length, k = Math.round(x * 1e3) / 1e3;
            if (!(k > 0) || k === histK)
                return;
            histK = k;
            histV !== null && histV !== void 0 ? histV : (histV = Uint32Array.from({ length: n }, (_, i) => M[i].v));
            histD !== null && histD !== void 0 ? histD : (histD = Uint32Array.from(hDaily, (b) => b.v));
            for (let i = 0; i < n; i++)
                M[i].v = Math.max(1, Math.round(histV[i] * k));
            hDaily.forEach((b, i) => {
                b.v = Math.round(histD[i] * k);
            });
            vw.pv.length = vw.v.length = 0;
            S.gen++;
        }
        const rules = () => ({
            rate: money.rate,
            value: money.rate * def.pointValue * money.lot,
            min: def.minLot,
            step: def.lotStep,
            max: 1e4,
            margin: money.margin / 100,
            closeOut: def.closeOut,
            fee: money.fee
        });
        const A = NIFTY ? newAccount(opt.lot || 65, 5e5) : newAccount(1, 5e5, rules());
        function setMoney(p, force = false) {
            if (!A.fx)
                return "This market is in ₹.";
            if (!force && busy())
                return "Close your position and cancel your orders first: a trade keeps the rate and the rules it began with.";
            Object.assign(money, fxPrefsOf(Object.assign(Object.assign(Object.assign({}, money), p), { volume: money.volume }), def));
            A.fx = rules();
            A.ver++;
            return null;
        }
        const ikey$1 = ikey;
        const iname = (i) => i.type === "FUT" ? NIFTY ? "NIFTY SIM FUT" : def.name : `NIFTY ${dlabel(i.exp)} ${i.K} ${i.type}`;
        const stamp = () => {
            const n = now();
            return dlabel(n.d) + " " + hhmm(n.m);
        };
        const view = {
            spot,
            quote: (i) => quote(i),
            range,
            T,
            stamp,
            utc: () => utc(S.cursor),
            cursor: () => S.cursor,
            iname,
            strict: true,
            deal: (i, side, qty, best) => dealAt(i, side, qty, best, true),
            over: (exp) => now().d > exp || over() || closed(),
            settles
        };
        const place$1 = (o) => place(A, view, o);
        function check$1(inStep = false) {
            if (opt.remoteFills)
                return;
            const sp = spot(), hi = inStep ? Math.max(sp, eng.hiStep) : sp, lo = inStep ? Math.min(sp, eng.loStep) : sp;
            check(A, view, hi, lo);
        }
        const cancelOrder$1 = (id) => cancelOrder(A, id);
        const closePos$1 = (k, qty) => closePos(A, view, k, qty);
        const setExits$1 = (k, e) => setExits(A, view, k, e), moveOrder$1 = (id, e) => moveOrder(A, view, id, e);
        const mtm$1 = () => mtm(A, view);
        const busy = () => Object.values(A.pos).some((p) => p.q) || A.orders.length > 0;
        const paperState = () => stateOf(A);
        const setPaperState = (st) => setState(A, st);
        const tidyPaper = () => tidy(A);
        S.gen = 0;
        return {
            def,
            fx: money,
            lenOf,
            INDEX,
            stepIn,
            dayStart,
            before,
            histInfo,
            S,
            M,
            days,
            DAY,
            OPEN,
            ZONE,
            utc,
            gAt,
            dayOf,
            minuteFrom,
            minuteAt,
            clock,
            date,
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
            touched,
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
            timeAt,
            means,
            meanSum,
            settles,
            planAt,
            volIn,
            baseOf,
            base,
            minsLeft,
            iv,
            ivAtm,
            quote,
            chain,
            turnover,
            contracts,
            depth,
            dealAt,
            within,
            prints,
            moves,
            spread,
            hear,
            optionsFrom,
            optSet,
            historyFor,
            historyPer,
            setMoney,
            get options() {
                return O;
            },
            A,
            ikey: ikey$1,
            iname,
            place: place$1,
            check: check$1,
            cancelOrder: cancelOrder$1,
            closePos: closePos$1,
            setExits: setExits$1,
            moveOrder: moveOrder$1,
            mtm: mtm$1,
            busy,
            paperState,
            setPaperState,
            tidyPaper
        };
    }
    const NIFTY$1 = {
        DAY: 375,
        open: 555,
        len: () => 375,
        size: 1
    };
    const hhmm$1 = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
    const emptyCandle = (t, m, day, o, time) => ({
        t,
        m,
        day,
        time,
        o,
        h: o,
        l: o,
        c: o,
        v: 0,
        buyV: 0,
        sellV: 0,
        fp: null,
        agg: {},
        pas: {},
        stopV: 0,
        ev: []
    });
    var TapeEngine = class {
        constructor(startPrice, X = NIFTY$1) {
            this.SPC = 20;
            this.step = 0;
            this.end = 0;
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
            this.ivx = 0;
            this.touch = null;
            this.vs = null;
            this.queue = [];
            this.starts = [0];
            this.half = 0;
            this.flowNow = null;
            this.book = null;
            this.flows = new Map();
            this.early = false;
            this.openOf = new Map();
            this.X = X;
            this.dayLen = X.DAY;
            const clockOf = (t) => {
                const c = this.candles[t];
                return hhmm$1(X.open + (c ? c.m : t % X.DAY));
            };
            this.last = this.prevClose = this.fair = this.hiStep = this.loStep = this.tail = startPrice;
            const none = () => null;
            this.fn = {
                toClose: () => {
                    const D = X.DAY * 20, k = Math.floor(this.step / D);
                    return X.len(k) * 20 - this.step % D;
                },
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
        first(day) {
            while (this.starts.length <= day) {
                const k = this.starts.length - 1;
                this.starts.push(this.starts[k] + this.X.len(k));
            }
            return this.starts[day];
        }
        after(step) {
            const D = this.X.DAY * 20, n = step + 1, day = Math.floor(step / D);
            return n - day * D >= this.X.len(day) * 20 ? (day + 1) * D : n;
        }
        vol(x) {
            return this.X.size === 1 ? x : Math.round(x * this.X.size * 1e4) / 1e4;
        }
        more(v, x) {
            return this.X.size === 1 ? v + x : Math.round((v + this.vol(x)) * 1e4) / 1e4;
        }
        minute(day, m, o) {
            const c = emptyCandle(this.candles.length, m, day, o, hhmm$1(this.X.open + m));
            this.candles.push(c);
            this.cur = c;
            return c;
        }
        addBars(day, bars) {
            this.flushQueue();
            const a = this.first(day), n = this.X.len(day), D = this.X.DAY * 20;
            for (const b of bars) {
                const m = this.candles.length - a;
                if (m < 0 || m >= n)
                    throw new Error("tape out of order");
                if (m === 0) {
                    this.prevClose = this.last;
                    this.dayN = day;
                }
                const c = this.minute(day, m, b[0]);
                c.h = b[1];
                c.l = b[2];
                c.c = b[3];
                c.v = this.vol(b[4]);
                this.last = this.tail = this.hiStep = this.loStep = this.fair = b[3];
                this.step = this.end = m + 1 >= n ? (day + 1) * D : day * D + (m + 1) * 20;
            }
        }
        addSteps(day, from, open, text) {
            const have = this.end, at = day * this.X.DAY * 20 + from;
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
                }), this.end = this.after(this.end);
            if (s.last.length)
                this.tail = s.last[s.last.length - 1];
            return s.last.length;
        }
        get waiting() {
            return this.queue.length;
        }
        get next() {
            const D = this.X.DAY * 20;
            return {
                day: Math.floor(this.end / D),
                step: this.end % D
            };
        }
        setPart(p) {
            const D = this.X.DAY * 20;
            if (!this.cur || !p || this.queue.length || this.step % D === 0)
                return;
            if (this.step % 20 === 0 && !this.early) {
                this.minute(Math.floor(this.step / D), this.step % D / 20, this.last);
                this.early = true;
            }
            const c = this.cur;
            c.v = this.more(c.v, p[3] - this.half);
            this.half = p[3];
            this.last = this.fair = c.c = p[0];
            this.hiStep = p[1];
            this.loStep = p[2];
            c.h = Math.max(c.h, p[1]);
            c.l = Math.min(c.l, p[2]);
        }
        setFlow(at, foot, heat) {
            this.flows.set(at, [foot, heat]);
        }
        applyFlow() {
            let first = null;
            const place = (at) => this.first(Math.floor(at / this.X.DAY)) + at % this.X.DAY;
            for (const [at, [f, h]] of this.flows) {
                const i = place(at), c = this.candles[i];
                if (!c || i === this.candles.length - 1 && !this.flowNow)
                    continue;
                this.put(c, f);
                c.ht = h ? this.heat(openHeat(h)) : null;
                this.flows.delete(at);
                first = Math.min(first !== null && first !== void 0 ? first : at, at);
            }
            const n = this.flowNow;
            if (n && place(n.at) === this.candles.length - 1 && this.cur) {
                this.put(this.cur, n.foot);
                this.cur.ht = this.book;
                first = Math.min(first !== null && first !== void 0 ? first : n.at, n.at);
            }
            return first;
        }
        put(c, foot) {
            if (!foot)
                return;
            const f = openFoot(foot), whole = (x) => this.X.size === 1 ? x : Math.round(x * this.X.size);
            let b = 0, s = 0;
            for (const k in f) {
                b += f[k][0];
                s += f[k][1];
                if (this.X.size !== 1)
                    f[k] = [whole(f[k][0]), whole(f[k][1])];
            }
            c.fp = f;
            c.buyV = whole(b);
            c.sellV = whole(s);
        }
        heat(h) {
            if (h && this.X.size !== 1)
                h.q = Array.from(h.q, (x) => Math.round(x * this.X.size));
            return h;
        }
        playOne() {
            var _a;
            const q = this.queue.shift();
            if (!q)
                return;
            if (this.half && this.cur) {
                this.cur.v = this.more(this.cur.v, -this.half);
                this.half = 0;
            }
            if (q.inDay % 20 === 0) {
                if (q.inDay === 0) {
                    this.prevClose = this.last;
                    this.dayN = q.day;
                }
                const o = q.inDay === 0 ? (_a = this.openOf.get(q.day)) !== null && _a !== void 0 ? _a : q.last : this.last;
                if (!this.early)
                    this.minute(q.day, q.inDay / 20, o);
            }
            this.early = false;
            const c = this.cur;
            this.hiStep = q.hi;
            this.loStep = q.lo;
            this.last = this.fair = q.last;
            c.h = Math.max(c.h, q.hi);
            c.l = Math.min(c.l, q.lo);
            c.c = q.last;
            c.v = this.more(c.v, q.v);
            this.step = this.after(this.step);
        }
        flushQueue() {
            while (this.queue.length)
                this.playOne();
        }
    };
    function historyTail(hseed, start, price0, n = 120) {
        const [y, m, d] = tradingBefore(start).split("-").map(Number);
        const mk = makeMarket(hseed, Object.assign(Object.assign({}, MP_HISTORY), { engine: new TapeEngine(price0), histEnd: new Date(y, m - 1, d), endPrice: price0, remoteFills: true }));
        const tail = mk.M.slice(mk.M.length - n);
        return {
            c: tail.map((b) => b.c),
            d: tail.map((b) => b.d - mk.LIVE0)
        };
    }
    const DAY_STEPS$1 = 7500;
    const BOTS = [
        "mm",
        "hf",
        "bp",
        "hg",
        "rt",
        "nz",
        "om"
    ];
    const HUNT = 1.6;
    const IMPACT = .028;
    const NORMAL = {
        mm: 1,
        hfAgg: 1,
        hfOn: true,
        bp: 1,
        fomo: 1,
        vol: 1,
        news: 1,
        events: 1
    };
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const fmt = (p) => Math.round(p).toLocaleString("en-IN");
    const tod = (m) => .75 + 1.1 * Math.exp(-m / 25) + .5 * Math.exp(-(375 - m) / 40);
    const TOD_AVG = .877;
    const BASE_LOTS = 41700;
    const LOTS_A_STEP = BASE_LOTS / DAY_STEPS$1 * .92;
    const LADDER = [
        20,
        25,
        30,
        33,
        35,
        36,
        36,
        36,
        35,
        34,
        33,
        31,
        29,
        27,
        25,
        23,
        21,
        19,
        18,
        17,
        16,
        15,
        14,
        13
    ];
    const DEEP = LADDER.length;
    const NEAR = 800;
    const uneven = (p, t) => {
        let x = Math.imul(p ^ t << 9, 73244475);
        x = Math.imul(x ^ x >>> 16, 73244475);
        return .8 + ((x ^ x >>> 16) >>> 0) % 1e3 / 2500;
    };
    const NIFTY_WORLD = {
        name: "NIFTY",
        DAY: 375,
        steps: DAY_STEPS$1,
        len: () => 375,
        tod: (m) => tod(m),
        rush: () => 1,
        vol: 1,
        news: 1,
        gap: .0024,
        trends: .34,
        legs: 1,
        walk: 1,
        steady: 0,
        words: (q) => `${q} lots`
    };
    const FIRST = {
        mode: "calm",
        dir: 1,
        n: 0,
        go: 0,
        left: 0,
        push: 0,
        size: 0,
        hi: 0,
        lo: 0,
        bias: 0
    };
    const IDLE = {
        st: "idle",
        until: 160,
        dir: 1,
        target: 0,
        spent: 0,
        budget: 0,
        pre: false,
        px: 0,
        q0: 0,
        exitBy: 0,
        newsAt: 0,
        pnl0: 0
    };
    var ArenaEngine = class {
        constructor(src, X = NIFTY_WORLD) {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            var _j, _k;
            this.fills = [];
            this.events = [];
            this.bids = new Map();
            this.asks = new Map();
            this.bidPx = [];
            this.askPx = [];
            this.byId = new Map();
            this.mmB = new Map();
            this.mmA = new Map();
            this.inRun = false;
            this.X = X;
            if ("v" in src) {
                const d = this.d = JSON.parse(JSON.stringify(src));
                (_a = d.z) !== null && _a !== void 0 ? _a : (d.z = 1);
                (_b = d.val) !== null && _b !== void 0 ? _b : (d.val = 0);
                for (const b of BOTS) {
                    (_c = (_j = d.P)[b]) !== null && _c !== void 0 ? _c : (_j[b] = [0, 0]);
                    (_d = (_k = d.cap)[b]) !== null && _d !== void 0 ? _d : (_k[b] = d.cap.nz);
                }
                if (d.mk == null) {
                    d.mk = {
                        mid: d.last,
                        at: 0,
                        half: 0,
                        stir: 1
                    };
                    d.bt = 0;
                    d.bh = d.bl = d.was = d.last;
                    d.leg = Object.assign({}, FIRST);
                    d.wob = 0;
                    d.fp = {};
                    d.fpo = "";
                }
                const stir = d.mk.stir;
                for (const a of this.d.book) {
                    const [id, o, s, p, q, exp, tag, ref] = a;
                    this.rest(Object.assign(Object.assign(Object.assign({ id,
                        o,
                        s,
                        p,
                        q }, exp != null ? { exp } : {}), tag ? { tag } : {}), ref != null ? { ref } : {}));
                }
                d.book = [];
                for (const r of this.byId.values())
                    if (r.o === "mm") {
                        const m = r.s > 0 ? this.mmB : this.mmA;
                        if (m.has(r.p))
                            this.drop(r);
                        else
                            m.set(r.p, r);
                    }
                d.mk.stir = stir;
                return;
            }
            const P = {}, cap = {};
            for (const b of BOTS) {
                P[b] = [0, 0];
                cap[b] = src.caps[b] / src.lot;
            }
            const x = src.price;
            this.d = {
                v: 1,
                rs: src.seed >>> 0 || 1,
                nid: 1,
                step: 0,
                last: x,
                prevClose: x,
                open: x,
                fair: x,
                hi: x,
                lo: x,
                vol: 0,
                val: 0,
                z: (_e = src.z) !== null && _e !== void 0 ? _e : 1,
                bt: 0,
                bh: x,
                bl: x,
                was: x,
                leg: Object.assign({}, FIRST),
                wob: 0,
                fp: {},
                fpo: "",
                mk: {
                    mid: x,
                    at: 0,
                    half: 0,
                    stir: 1
                },
                cur: [
                    x,
                    x,
                    x,
                    x,
                    0
                ],
                cs: ((_f = src.before) !== null && _f !== void 0 ? _f : []).slice(-130).map((c) => c.slice(0, 5)),
                book: [],
                stops: [],
                held: [],
                P,
                cap,
                ew: .8,
                flow: 0,
                imb: 0,
                act: 1,
                vEw: LOTS_A_STEP * ((_g = src.z) !== null && _g !== void 0 ? _g : 1),
                tEw: LOTS_A_STEP * ((_h = src.z) !== null && _h !== void 0 ? _h : 1),
                thin: -999,
                hf: Object.assign({}, IDLE),
                bp: {
                    st: "idle",
                    until: 300,
                    dir: 1,
                    total: 0,
                    start: 0,
                    end: 0,
                    every: 1,
                    next: 0,
                    q0: 0,
                    px0: 0
                },
                pend: null,
                sched: [],
                ctl: Object.assign({}, NORMAL),
                mood: {
                    hf: 1,
                    rt: 1
                },
                rtBase: 0
            };
        }
        dump() {
            const book = [], add = (m, px) => {
                var _a, _b, _c;
                for (const p of px)
                    for (const r of m.get(p))
                        book.push([
                            r.id,
                            r.o,
                            r.s,
                            r.p,
                            r.q,
                            (_a = r.exp) !== null && _a !== void 0 ? _a : null,
                            (_b = r.tag) !== null && _b !== void 0 ? _b : null,
                            (_c = r.ref) !== null && _c !== void 0 ? _c : null
                        ]);
            };
            add(this.bids, this.bidPx);
            add(this.asks, this.askPx);
            return JSON.parse(JSON.stringify(Object.assign(Object.assign({}, this.d), { book })));
        }
        rnd() {
            let r = this.d.rs | 0;
            r = r + 0x6d2b79f5 | 0;
            this.d.rs = r;
            let t = Math.imul(r ^ r >>> 15, 1 | r);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        }
        randn() {
            let u = 0, v = 0;
            while (!u)
                u = this.rnd();
            while (!v)
                v = this.rnd();
            return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        }
        ri(a, b) {
            return a + Math.floor(this.rnd() * (b - a + 1));
        }
        sgn() {
            return this.rnd() < .5 ? -1 : 1;
        }
        Z(q) {
            const z = this.d.z;
            return z === 1 ? q : Math.max(1, Math.round(q * z));
        }
        bestBid() {
            return this.bidPx.length ? this.bidPx[0] : null;
        }
        bestAsk() {
            return this.askPx.length ? this.askPx[0] : null;
        }
        depth(n = 5) {
            const f = (m, px) => px.slice(0, n).map((p) => [p, m.get(p).reduce((a, r) => a + r.q, 0)]);
            return {
                b: f(this.bids, this.bidPx),
                a: f(this.asks, this.askPx)
            };
        }
        bookAt(lo, n) {
            const q = new Array(n).fill(0);
            for (const [m, px] of [[this.bids, this.bidPx], [this.asks, this.askPx]])
                for (const p of px) {
                    const i = p - lo;
                    if (i >= 0 && i < n)
                        for (const r of m.get(p))
                            q[i] += r.q;
                }
            return q;
        }
        lotsTo(s, p) {
            let n = 0;
            const m = s > 0 ? this.asks : this.bids;
            for (const x of s > 0 ? this.askPx : this.bidPx) {
                if (s > 0 ? x > p : x < p)
                    break;
                for (const r of m.get(x))
                    n += r.q;
            }
            return n;
        }
        estimate(s, q) {
            let left = q, val = 0;
            const m = s > 0 ? this.asks : this.bids;
            for (const x of s > 0 ? this.askPx : this.bidPx)
                for (const r of m.get(x)) {
                    const f = Math.min(left, r.q);
                    val += f * x;
                    left -= f;
                    if (!left)
                        return val / q;
                }
            return null;
        }
        midFor(o) {
            const best = (m, px) => {
                for (const p of px)
                    if (m.get(p).some((r) => r.o !== o))
                        return p;
                return null;
            }, b = best(this.bids, this.bidPx), a = best(this.asks, this.askPx);
            return b != null && a != null ? (b + a) / 2 : this.d.last;
        }
        ordersOf(o) {
            return [...this.byId.values()].filter((r) => r.o === o);
        }
        lots(o) {
            var _a, _b;
            return (_b = (_a = this.d.P[o]) === null || _a === void 0 ? void 0 : _a[0]) !== null && _b !== void 0 ? _b : 0;
        }
        pnl(o) {
            const p = this.d.P[o];
            return p ? p[1] + p[0] * this.d.last : 0;
        }
        rest(r) {
            const m = r.s > 0 ? this.bids : this.asks, px = r.s > 0 ? this.bidPx : this.askPx;
            let q = m.get(r.p);
            if (!q) {
                m.set(r.p, q = []);
                let lo = 0, hi = px.length;
                while (lo < hi) {
                    const k = lo + hi >> 1;
                    if (r.s > 0 ? px[k] > r.p : px[k] < r.p)
                        lo = k + 1;
                    else
                        hi = k;
                }
                px.splice(lo, 0, r.p);
            }
            q.push(r);
            this.byId.set(r.id, r);
            if (r.o !== "mm")
                this.d.mk.stir = 1;
        }
        drop(r) {
            const m = r.s > 0 ? this.bids : this.asks, q = m.get(r.p);
            if (q) {
                const i = q.indexOf(r);
                if (i >= 0)
                    q.splice(i, 1);
                if (!q.length) {
                    m.delete(r.p);
                    const px = r.s > 0 ? this.bidPx : this.askPx, k = px.indexOf(r.p);
                    if (k >= 0)
                        px.splice(k, 1);
                }
            }
            this.byId.delete(r.id);
            if (r.o === "mm") {
                const own = r.s > 0 ? this.mmB : this.mmA;
                if (own.get(r.p) === r)
                    own.delete(r.p);
            }
            this.d.mk.stir = 1;
        }
        cancel(id) {
            const r = this.byId.get(id);
            if (r)
                this.drop(r);
            return !!r;
        }
        cancelWhere(f) {
            const out = [];
            for (const r of this.byId.values())
                if (f(r))
                    out.push(r);
            for (const r of out)
                this.drop(r);
            return out;
        }
        trade(px, f, s, taker, m, ref, tag) {
            var _a, _b, _c, _d, _e;
            const d = this.d;
            d.last = px;
            if (px > d.hi)
                d.hi = px;
            if (px < d.lo)
                d.lo = px;
            if (px > d.bh)
                d.bh = px;
            if (px < d.bl)
                d.bl = px;
            d.vol += f;
            d.val += f * px;
            d.mk.stir = 1;
            const b = (_a = d.fp[px]) !== null && _a !== void 0 ? _a : (d.fp[px] = [0, 0]);
            b[s > 0 ? 0 : 1] += f;
            const c = d.cur;
            if (px > c[1])
                c[1] = px;
            if (px < c[2])
                c[2] = px;
            c[3] = px;
            c[4] += f;
            if (taker !== "mm") {
                d.flow += s * f * .1;
                d.imb += s * f;
            }
            const T = (_b = d.P[taker]) !== null && _b !== void 0 ? _b : (d.P[taker] = [0, 0]), M = (_c = d.P[m.o]) !== null && _c !== void 0 ? _c : (d.P[m.o] = [0, 0]);
            T[0] += s * f;
            T[1] -= s * f * px;
            M[0] -= s * f;
            M[1] += s * f * px;
            if (moves(taker))
                d.fair += s * f * IMPACT / d.z;
            if (moves(m.o))
                d.fair -= s * f * IMPACT / d.z;
            if (taker[0] === "@")
                this.fills.push({
                    o: taker,
                    s,
                    f,
                    px,
                    ref,
                    tag,
                    id: 0,
                    taker: true
                });
            if (m.o[0] === "@")
                this.fills.push({
                    o: m.o,
                    s: -s,
                    f,
                    px,
                    ref: (_d = m.ref) !== null && _d !== void 0 ? _d : 0,
                    tag: (_e = m.tag) !== null && _e !== void 0 ? _e : "",
                    id: m.id,
                    taker: false
                });
        }
        take(o, s, q, lim, ref = 0, tag = "") {
            var _a, _b;
            const m = s > 0 ? this.asks : this.bids, pxs = s > 0 ? this.askPx : this.bidPx;
            let left = q, val = 0;
            while (left > 0 && pxs.length) {
                const px = pxs[0];
                if (lim != null && (s > 0 ? px > lim : px < lim))
                    break;
                const r = m.get(px)[0];
                if (r.o === o) {
                    if (o[0] !== "@")
                        break;
                    this.drop(r);
                    this.fills.push({
                        o,
                        s: r.s,
                        f: 0,
                        px,
                        ref: (_a = r.ref) !== null && _a !== void 0 ? _a : 0,
                        tag: (_b = r.tag) !== null && _b !== void 0 ? _b : "",
                        id: r.id,
                        taker: false
                    });
                    continue;
                }
                const f = Math.min(left, r.q);
                r.q -= f;
                left -= f;
                val += f * px;
                this.trade(px, f, s, o, r, ref, tag);
                if (r.q <= 0)
                    this.drop(r);
            }
            return {
                f: q - left,
                val
            };
        }
        market(o, s, q, ref = 0, tag = "", band = .01) {
            q = Math.floor(q);
            if (!(q > 0))
                return {
                    f: 0,
                    val: 0
                };
            const lim = moves(o) ? Math.round(this.d.last * (1 + s * band)) : null;
            const r = this.take(o, s, q, lim, ref, tag);
            this.runStops();
            return r;
        }
        sweep(o, s, q, lim, ref = 0, tag = "") {
            q = Math.floor(q);
            if (!(q > 0))
                return {
                    f: 0,
                    val: 0
                };
            const r = this.take(o, s, q, lim, ref, tag);
            this.runStops();
            return r;
        }
        middle() {
            const b = this.bestBid(), a = this.bestAsk();
            return b != null && a != null ? (b + a) / 2 : this.d.last;
        }
        limit(o, s, p, q, x = {}) {
            var _a, _b;
            p = Math.round(p);
            q = Math.floor(q);
            if (!(q > 0) || !(p > 0))
                return null;
            if (x.post) {
                const opp = s > 0 ? this.bestAsk() : this.bestBid();
                if (opp != null && (s > 0 ? p >= opp : p <= opp))
                    return null;
            }
            const r = this.take(o, s, q, p, (_a = x.ref) !== null && _a !== void 0 ? _a : 0, (_b = x.tag) !== null && _b !== void 0 ? _b : "");
            let id = null;
            if (r.f < q) {
                id = this.d.nid++;
                this.rest(Object.assign(Object.assign(Object.assign({ id,
                    o,
                    s,
                    p, q: q - r.f }, x.exp != null ? { exp: x.exp } : {}), x.tag ? { tag: x.tag } : {}), x.ref != null ? { ref: x.ref } : {}));
            }
            if (r.f > 0)
                this.runStops();
            return id;
        }
        addStop(s, trig, q, pid) {
            const id = this.d.nid++;
            this.d.stops.push({
                id,
                s,
                trig: Math.round(trig),
                q,
                pid
            });
            return id;
        }
        runStops() {
            if (this.inRun)
                return;
            this.inRun = true;
            const d = this.d;
            let n = 0, lots = 0, first = null;
            while (n++ < 300) {
                const L = d.last, i = d.stops.findIndex((x) => x.s > 0 ? L >= x.trig : L <= x.trig);
                if (i < 0)
                    break;
                const st = d.stops.splice(i, 1)[0];
                first !== null && first !== void 0 ? first : (first = st.trig);
                const H = d.hf;
                if ((H.st === "push" || H.st === "absorb") && st.s === H.dir) {
                    const px = d.last + st.s, opp = st.s < 0 ? this.bestAsk() : this.bestBid();
                    if (opp == null || (st.s < 0 ? px < opp : px > opp))
                        this.rest({
                            id: d.nid++,
                            o: "hf",
                            s: -st.s,
                            p: px,
                            q: Math.max(1, st.q)
                        });
                }
                this.take("rt", st.s, st.q, null);
                lots += st.q;
                if (st.pid)
                    d.held = d.held.filter((h) => h.id !== st.pid);
                else
                    this.hold(st.s, st.q, st.trig - st.s * this.ri(9, 14));
            }
            this.inRun = false;
            if (lots >= 60 * d.z)
                this.say("cascade", `${this.X.words(lots)} of stop orders triggered near ${fmt(first)} and ran through the book; ${this.X.name} reached ${fmt(d.last)}`);
        }
        hold(s, q, stop) {
            const d = this.d, id = d.nid++;
            d.held.push({
                id,
                s,
                q,
                tp: d.last + s * this.ri(10, 28),
                exp: d.step + this.ri(60, 260),
                sl: this.addStop(-s, stop, q, id)
            });
        }
        say(k, msg) {
            this.events.push({
                step: this.d.step,
                k,
                msg
            });
        }
        swing(k) {
            const cs = this.d.cs.slice(-(k - 1));
            let h = this.d.cur[1], l = this.d.cur[2];
            for (const c of cs) {
                h = Math.max(h, c[1]);
                l = Math.min(l, c[2]);
            }
            return {
                h,
                l
            };
        }
        momentum() {
            const cs = this.d.cs.slice(-4);
            return cs.length < 2 ? 0 : clamp((cs[cs.length - 1][3] - cs[0][0]) / 22, -1, 1);
        }
        size(o) {
            return clamp(1 + this.pnl(o) / (this.d.cap[o] * this.d.z), .1, 1.5);
        }
        worth(m, n) {
            const d = this.d, L = d.leg;
            if (L.left <= 0)
                this.nextLeg(m, n);
            const g = L.go / L.left, z = this.randn() * Math.sqrt(this.X.tod(m, n)) * d.ctl.vol * this.X.vol, x = d.wob * .995 + z * .24;
            L.go -= g;
            L.left--;
            d.fair += g + x - d.wob + z * .2 * this.X.walk;
            d.wob = x;
        }
        nextLeg(m, n) {
            const d = this.d, L = d.leg, a = (.8 + .8 * Math.exp(-m / 25) + .3 * Math.exp(-(n - m) / 40)) * d.ctl.vol * this.X.vol * this.X.legs, u = (x, y) => x + this.rnd() * (y - x);
            const go = (points, minutes, push) => {
                L.go = points;
                L.left = Math.round(Math.max(1, minutes) * 20 * 15);
                L.push = push;
            };
            const trend = (dir, n, size, minutes, push) => {
                L.mode = "trend";
                L.dir = dir;
                L.n = n;
                L.size = size;
                go(dir * size, minutes, push);
            };
            if (L.mode === "trend") {
                if (L.push) {
                    go(-L.dir * L.size * u(.34, .6), u(3, 8), 0);
                    return;
                }
                if (--L.n > 0) {
                    L.size = u(24, 50) * a;
                    go(L.dir * L.size, u(4, 11), 1);
                    return;
                }
            }
            else if (L.hi > L.lo) {
                const W = L.hi - L.lo, out = d.fair > L.hi + .6 * W ? 1 : d.fair < L.lo - .6 * W ? -1 : 0, high = d.fair > (L.hi + L.lo) / 2;
                if (out) {
                    trend(out, this.ri(1, 3), W * u(.4, .8), u(3, 7), 2);
                    return;
                }
                if (--L.n > 0) {
                    const gap = (high ? L.lo + u(-3, .18 * W) : L.hi - u(-3, .18 * W)) - d.fair;
                    go(gap, Math.abs(gap) / (u(2, 4.4) * a), 0);
                    return;
                }
                const dir = high ? 1 : -1, edge = high ? L.hi : L.lo;
                if (L.mode === "range" && this.rnd() < .28) {
                    L.n = 2;
                    go(edge + dir * W * u(.15, .32) - d.fair, u(2, 4), 1);
                    return;
                }
                if (L.mode === "range" || this.rnd() < .5) {
                    trend(dir, this.ri(1, 3), Math.abs(edge - d.fair) + W * u(.7, 1.2), u(3, 7), 2);
                    return;
                }
            }
            const noon = m > n / 3 && m < n * 235 / 375, far = d.fair - d.open, turn = far > 0 ? -1 : 1, r = this.rnd();
            if (noon ? r < .3 : r < (L.bias ? .7 : .45)) {
                trend(L.bias ? this.rnd() < .82 ? L.bias : -L.bias : this.rnd() < .5 + clamp(Math.abs(far) / 900, 0, .25) ? turn : -turn, L.bias ? this.ri(3, 5) : this.ri(2, 4), u(24, 50) * a, u(4, 11), 1);
                return;
            }
            const calm = noon && r < .8, W = (calm ? u(14, 28) : u(28, 58)) * a, at = u(.2, .8);
            L.mode = calm ? "calm" : "range";
            L.lo = d.fair - W * at;
            L.hi = L.lo + W;
            L.n = this.ri(3, 6);
            const to = at > .5 ? L.lo : L.hi;
            go(to - d.fair, Math.abs(to - d.fair) / (u(2, 4.4) * a), 0);
        }
        makers() {
            var _a, _b, _c, _d;
            const d = this.d, k = d.mk, z = d.z, inv = this.lots("mm") / z, m = d.ctl.mm;
            const v = this.X.vol, gap = d.fair + clamp(d.flow / z * .04, -7, 7) - clamp(inv * .006, -8, 8) - k.mid;
            k.mid += clamp(gap * .2, -.5 * v, .5 * v);
            const at = Math.floor(k.mid), half = (Math.abs(gap) > 40 * v ? 2 : Math.abs(gap) > 14 * v ? 1 : 0) + (m < 1 ? Math.round((1 / Math.max(.2, m) - 1) * 1.2) : 0);
            if (!k.stir && at === k.at && half === k.half) {
                this.breathe();
                return;
            }
            k.at = at;
            k.half = half;
            k.stir = 0;
            const liq = clamp((1.2 - d.ew / v * .06) * m * this.size("mm"), .35 * Math.min(1, m), 2.2), low = at - half, high = at + 1 + half;
            if (liq < .62 && d.step - d.thin > 240) {
                d.thin = d.step;
                this.say("liq", "Volatility rose: market makers quote less and wider. Small orders move the price more now");
            }
            for (const r of [...this.mmB.values()])
                if (r.p > low || r.p <= low - DEEP)
                    this.drop(r);
            for (const r of [...this.mmA.values()])
                if (r.p < high || r.p >= high + DEEP)
                    this.drop(r);
            const edge = 3 + half, bb = this.bestBid(), ba = this.bestAsk(), bite = this.Z(Math.round(24 * liq));
            if (bb != null && bb >= k.mid + edge)
                this.take("mm", -1, bite, Math.ceil(k.mid + edge));
            else if (ba != null && ba <= k.mid - edge)
                this.take("mm", 1, bite, Math.floor(k.mid - edge));
            let own = 0;
            for (let i = 0; i < 5; i++)
                own += ((_b = (_a = this.mmB.get(low - i)) === null || _a === void 0 ? void 0 : _a.q) !== null && _b !== void 0 ? _b : 0) + ((_d = (_c = this.mmA.get(high + i)) === null || _c === void 0 ? void 0 : _c.q) !== null && _d !== void 0 ? _d : 0);
            const others = (this.lotsTo(-1, low - 4) + this.lotsTo(1, high + 4) - own) / 2, share = clamp(1.15 - others / (NEAR * liq * z), .6, 1);
            const bf = inv > 1e3 ? .5 : inv > 500 ? .75 : 1, af = inv < -1e3 ? .5 : inv < -500 ? .75 : 1, t = Math.floor(d.step / 20), W = k.w = [
                liq * share * z * bf,
                liq * share * z * af,
                t
            ], beat = d.step * 15 + d.bt;
            for (let i = 0; i < DEEP; i++) {
                this.quote(1, low - i, this.usual(W, i, 1, low - i, beat));
                this.quote(-1, high + i, this.usual(W, i, -1, high + i, beat));
            }
            k.stir = 0;
        }
        usual(w, i, s, p, beat) {
            return LADDER[i] * (s > 0 ? w[0] : w[1]) * uneven(p, w[2]) * breath(p, i, s, beat);
        }
        breathe() {
            const k = this.d.mk, w = k.w;
            if (!w)
                return;
            const beat = this.d.step * 15 + this.d.bt, low = k.at - k.half, high = k.at + 1 + k.half;
            for (const x of turning(beat)) {
                const i = x >> 1, s = x & 1 ? 1 : -1, p = s > 0 ? low - i : high + i, r = i < DEEP ? (s > 0 ? this.mmB : this.mmA).get(p) : void 0;
                if (r)
                    r.q = Math.max(1, Math.round(this.usual(w, i, s, p, beat)));
            }
        }
        quote(s, p, size) {
            const own = s > 0 ? this.mmB : this.mmA, r = own.get(p), opp = s > 0 ? this.bestAsk() : this.bestBid(), q = Math.max(1, Math.round(size));
            if (opp != null && (s > 0 ? p >= opp : p <= opp)) {
                if (r)
                    this.drop(r);
                return;
            }
            if (!r) {
                const n = {
                    id: this.d.nid++,
                    o: "mm",
                    s,
                    p,
                    q
                };
                own.set(p, n);
                this.rest(n);
                return;
            }
            const line = (s > 0 ? this.bids : this.asks).get(p);
            if (line[line.length - 1] !== r) {
                line.splice(line.indexOf(r), 1);
                line.push(r);
            }
            r.q = q;
        }
        noise(rush) {
            const d = this.d, L = d.leg, p = Math.min(.9, .27 * d.act * rush * (L.push === 2 ? 1.9 : L.push ? 1.3 : L.mode === "trend" ? .8 : L.mode === "calm" ? .7 : .95) * clamp(this.size("nz"), .5, 1)) * 3 / 15, u = this.rnd();
            if (u < p) {
                const back = clamp(this.lots("nz") / (3e3 * d.z), -1, 1) * .12, pb = .5 + clamp((d.fair - d.last) / 14, -1, 1) * .2 + (L.go > 0 ? 1 : -1) * (L.push ? .05 : .02) - back;
                this.market("nz", this.rnd() < pb ? 1 : -1, this.Z(this.ri(1, 8)));
            }
            else if (u < p + .5 / 15) {
                const s = this.sgn();
                this.limit("hg", s, d.last - s * this.ri(1, 9), this.Z(this.ri(2, 14)), {
                    exp: d.step + this.ri(5, 40),
                    post: true
                });
            }
            else if (u < p + .55 / 15) {
                const s = this.sgn(), at = d.last - s * this.ri(8, 70);
                this.limit("hg", s, at, this.Z(this.ri(4, 22)), {
                    exp: d.step + this.ri(200, 1600),
                    post: true
                });
            }
            else if (u < p + .564 / 15) {
                const s = this.sgn(), at = (s > 0 ? Math.floor((d.last - 6) / 50) : Math.ceil((d.last + 6) / 50)) * 50 + s * this.ri(0, 2);
                if (Math.abs(at - d.last) >= 5)
                    this.limit("hg", s, at, this.Z(this.ri(12, 45)), {
                        exp: d.step + this.ri(600, 2600),
                        post: true
                    });
            }
            else if (u < p + .04) {
                const q = this.lots("hg"), much = Math.abs(q) / (900 * d.z);
                if (this.rnd() < much)
                    this.market("hg", -Math.sign(q), Math.min(Math.abs(q), this.Z(this.ri(6, 24))));
            }
        }
        patient(s, from, to) {
            this.limit("hg", s, this.d.last - s * this.ri(from, to), this.Z(this.ri(6, 24)), {
                exp: this.d.step + this.ri(200, 1600),
                post: true
            });
        }
        depthStep() {
            const d = this.d, k = clamp(d.ctl.mm, .5, 1) * d.z;
            for (const s of [1, -1]) {
                if (this.lotsTo(-s, d.last - s * 20) < 260 * k) {
                    this.patient(s, 5, 20);
                    this.patient(s, 5, 20);
                }
                if (this.lotsTo(-s, d.last - s * 45) < 640 * k) {
                    this.patient(s, 15, 45);
                    this.patient(s, 15, 45);
                }
            }
        }
        rtMinute() {
            const d = this.d;
            d.stops = d.stops.filter((x) => x.pid);
            if (d.cs.length < 6)
                return;
            const sw = this.swing(this.rnd() < .5 ? 12 : 30);
            for (const s of [1, -1])
                if (this.rnd() < .75) {
                    const n = this.ri(2, 4);
                    for (let i = 0; i < n; i++)
                        this.addStop(s, (s > 0 ? sw.h : sw.l) + s * this.ri(1, 3), this.Z(this.ri(4, 12)), 0);
                }
        }
        rtStep() {
            const d = this.d, mom = this.momentum(), fomo = d.ctl.fomo * d.mood.rt * Math.min(1, this.size("rt")), u = this.rnd();
            if (u < (.05 + .06 * Math.abs(mom)) * fomo)
                this.chase(mom);
            else if (u < .2 * fomo && d.cs.length > 45) {
                const S = this.setup();
                if (S && this.rnd() < .5)
                    this.enter(S.s, this.Z(this.ri(2, 7)), S.sl, S.tp, S.min);
            }
            for (const h of d.held.slice())
                if ((h.s > 0 ? d.last >= h.tp : d.last <= h.tp) || d.step >= h.exp) {
                    if (!d.held.includes(h))
                        continue;
                    d.held = d.held.filter((x) => x !== h);
                    d.stops = d.stops.filter((x) => x.id !== h.sl);
                    this.market("rt", -h.s, h.q);
                }
        }
        chase(mom) {
            const d = this.d, s = this.rnd() < .5 + clamp(.32 * mom * Math.min(1.6, d.ctl.fomo), -.45, .45) ? 1 : -1, q = this.Z(this.ri(2, 8)), sw = this.swing(this.ri(4, 14));
            this.market("rt", s, q);
            let trig = s > 0 ? sw.l - this.ri(1, 3) : sw.h + this.ri(1, 3);
            if (this.rnd() < .5) {
                const r = s > 0 ? Math.floor(d.last / 50) * 50 : Math.ceil(d.last / 50) * 50;
                if (Math.abs(d.last - r) <= 30)
                    trig = r - s * this.ri(1, 2);
            }
            this.hold(s, q, s > 0 ? Math.min(trig, d.last - 3) : Math.max(trig, d.last + 3));
        }
        enter(s, q, sl, tp, min) {
            const d = this.d;
            this.market("rt", s, q);
            if ((d.last - sl) * s < 3 || (tp - d.last) * s < 4) {
                sl = d.last - s * 8;
                tp = d.last + s * 12;
            }
            const id = d.nid++;
            d.held.push({
                id,
                s,
                q,
                tp: Math.round(tp),
                exp: d.step + min * 20,
                sl: this.addStop(-s, sl, q, id)
            });
        }
        setup() {
            const d = this.d, c = d.cs.slice(-45), L = d.last;
            let f = c[0][3], g = f;
            for (const x of c) {
                f += (x[3] - f) * 2 / 13;
                g += (x[3] - g) * 2 / 35;
            }
            const h = Math.max(...c.map((x) => x[1])), l = Math.min(...c.map((x) => x[2])), w = h - l, s = f > g ? 1 : -1, near = this.swing(8);
            if (Math.abs(f - g) > 5 && Math.abs(L - f) <= 4)
                return {
                    s,
                    sl: (s > 0 ? near.l : near.h) - s * this.ri(2, 4),
                    tp: (s > 0 ? h : l) + s * this.ri(0, 8),
                    min: this.ri(8, 30)
                };
            if (Math.abs(f - g) < 4 && w >= 18 && w <= 60 && (h - L <= 4 || L - l <= 4)) {
                const e = h - L <= 4 ? -1 : 1;
                return {
                    s: e,
                    sl: (e > 0 ? l : h) - e * this.ri(4, 8),
                    tp: (e > 0 ? l : h) + e * w * (.5 + this.rnd() * .4),
                    min: this.ri(10, 35)
                };
            }
            return null;
        }
        clusters(range) {
            const L = this.d.last, bands = {};
            for (const st of this.d.stops) {
                const a = Math.abs(st.trig - L);
                if (a > range || a < 4)
                    continue;
                const side = st.trig < L ? -1 : 1;
                if (side !== st.s)
                    continue;
                const k = side * Math.floor(a / 6), b = bands[k] || (bands[k] = {
                    side,
                    q: 0,
                    ext: st.trig
                });
                b.q += st.q;
                b.ext = side < 0 ? Math.min(b.ext, st.trig) : Math.max(b.ext, st.trig);
            }
            let best = null;
            for (const b of Object.values(bands))
                if (!best || b.q > best.q)
                    best = b;
            return best;
        }
        levels() {
            const L = this.d.last, out = [], a = this.swing(12), b = this.swing(30), recent = [...this.d.cs.slice(-29), this.d.cur];
            const add = (p, side, why) => {
                p = Math.round(p);
                const g = Math.abs(p - L);
                if (g >= 4 && g <= 40 && (side < 0 ? p < L : p > L) && !out.some((o) => o.p === p))
                    out.push({
                        p,
                        side,
                        why,
                        score: 0
                    });
            };
            add(a.l - 2, -1, "low of the last 12 minutes");
            add(a.h + 2, 1, "high of the last 12 minutes");
            add(b.l - 2, -1, "low of the last 30 minutes");
            add(b.h + 2, 1, "high of the last 30 minutes");
            add(Math.floor(L / 50) * 50 - 2, -1, "round number");
            add(Math.ceil(L / 50) * 50 + 2, 1, "round number");
            for (const o of out) {
                const lvl = o.p + o.side * 2;
                o.score = recent.filter((c) => Math.abs((o.side < 0 ? c[2] : c[1]) - lvl) <= 3).length + (o.why === "round number" ? 2 : 0);
            }
            return out.sort((x, y) => y.score - x.score);
        }
        hunt(dir, target, why) {
            const d = this.d;
            d.hf = Object.assign(Object.assign({}, IDLE), { st: "push", dir,
                target, budget: HUNT * 420 * d.z * d.ctl.hfAgg * Math.min(1.2, this.size("hf")), pnl0: this.pnl("hf") });
            this.say("push", `Hedge fund: expects stop-losses ${dir < 0 ? "below" : "above"} ${fmt(target)} (${why}) and pushes the price there`);
        }
        hfStep() {
            var _a, _b, _c, _d;
            const d = this.d, H = d.hf, z = d.z, q = this.lots("hf"), agg = d.ctl.hfAgg * d.mood.hf;
            const away = (s) => this.cancelWhere((r) => r.o === "hf" && r.s === s);
            if (H.st === "idle") {
                if (d.step < H.until || !d.ctl.hfOn)
                    return;
                const edge = d.fair - d.last, pn = d.pend;
                if (pn && pn.at - d.step > 35) {
                    const dir = pn.j > 0 ? -1 : 1, px = Math.round(d.last + dir * this.ri(1, 3));
                    d.hf = Object.assign(Object.assign({}, IDLE), { st: "ice", dir,
                        px, until: pn.at - 4, newsAt: pn.at, pnl0: this.pnl("hf") });
                    this.say("ice", `Hedge fund: a large hidden ${dir < 0 ? "BUY" : "SELL"} order at ${fmt(px)}; only ${this.X.words(this.Z(40))} show and it refills`);
                    return;
                }
                if (Math.abs(edge) >= 14 && this.rnd() < .3) {
                    this.join(edge > 0 ? 1 : -1, "the price is far from its value");
                    return;
                }
                const mom = this.momentum(), wide = this.swing(30), pace = d.cs.slice(-20).reduce((a, c) => a + c[4], 0) / 20, now = (_b = (_a = d.cs[d.cs.length - 1]) === null || _a === void 0 ? void 0 : _a[4]) !== null && _b !== void 0 ? _b : 0;
                if (Math.abs(d.imb) >= 70 * z && Math.sign(d.imb) === Math.sign(mom) && this.rnd() < .25) {
                    this.join(d.imb > 0 ? 1 : -1, "one side has been trading heavily");
                    return;
                }
                if (now > pace * 1.35 && Math.abs(mom) > .4 && (mom > 0 ? wide.h - d.last <= 3 : d.last - wide.l <= 3) && this.rnd() < .2) {
                    this.join(mom > 0 ? 1 : -1, "the price leaves its last 30 minutes with heavy volume");
                    return;
                }
                const lv = this.levels().find((l) => l.score >= 4 && Math.abs(l.p - d.last) <= 14 && Math.abs(mom) < .6);
                if (lv && this.rnd() < .3 * Math.min(2, agg)) {
                    this.hunt(lv.side, lv.p, lv.why);
                    return;
                }
                H.until = d.step + Math.round(this.ri(50, 110) / Math.max(.1, agg));
                return;
            }
            if (H.st === "join") {
                if (Math.abs(q) < H.budget && d.step < H.until - 60)
                    this.market("hf", H.dir, this.Z(this.ri(4, 9)));
                const gain = (d.last - H.px) * H.dir;
                if (d.step >= H.until || gain <= -14 || gain >= 26 || (H.newsAt === -1 ? Math.abs(d.fair - d.last) < 3 : Math.abs(d.imb) < 25 * z && d.step > H.exitBy)) {
                    H.st = "exit";
                    H.exitBy = d.step + 40;
                }
                return;
            }
            if (H.st === "push") {
                const n = this.Z(Math.round((this.ri(10, 18) + Math.floor(H.spent / (40 * HUNT * z))) * HUNT * agg));
                this.market("hf", H.dir, n);
                H.spent += n;
                if (!H.pre && Math.abs(d.last - H.target) <= 4) {
                    H.pre = true;
                    const per = Math.ceil((H.spent + 60 * z) / 3);
                    for (let k = 1; k <= 3; k++)
                        this.limit("hf", -H.dir, H.target + H.dir * k, per);
                    this.say("trap", `Hedge fund: large ${H.dir < 0 ? "BUY" : "SELL"} orders wait just ${H.dir < 0 ? "below" : "above"} the stops (${fmt(H.target + H.dir)} to ${fmt(H.target + H.dir * 3)})`);
                }
                if (H.dir < 0 ? d.last <= H.target - 1 : d.last >= H.target + 1) {
                    H.st = "absorb";
                    H.px = d.last;
                    H.q0 = q;
                    H.until = d.step + this.ri(20, 34);
                    this.say("absorb", `Stops triggered: the hedge fund's waiting orders take the panic ${H.dir < 0 ? "selling" : "buying"}`);
                }
                else if (H.spent > H.budget) {
                    away(1);
                    away(-1);
                    H.st = "exit";
                    H.exitBy = d.step + 20;
                    this.say("exit", "Hedge fund: the push did not reach the stops, it cuts the position");
                }
                return;
            }
            if (H.st === "absorb" || H.st === "ice") {
                const s = -H.dir;
                if (H.st === "ice") {
                    away(1);
                    away(-1);
                    this.limit("hf", s, H.px, this.Z(40));
                }
                else if (q * s < 30 * z) {
                    this.cancelWhere((r) => r.o === "hf" && r.tag === "abs");
                    this.limit("hf", s, d.last + H.dir, this.Z(30), { tag: "abs" });
                }
                const net = (q - H.q0) * s;
                if (d.step >= H.until || net >= 360 * z) {
                    away(1);
                    away(-1);
                    if (q * s < 15 * z && (H.newsAt || (d.fair - d.last) * s < 2)) {
                        H.st = "exit";
                        H.exitBy = d.step + 30;
                        this.say("exit", "Hedge fund: too little was filled, it closes the small position");
                        return;
                    }
                    H.st = "markup";
                    H.px = d.last;
                    H.until = H.newsAt ? H.newsAt + this.ri(12, 30) : d.step + this.ri(50, 100);
                    this.say("markup", `Hedge fund: now holds ${this.X.words(Math.abs(q))} ${s > 0 ? "long" : "short"} and waits for the price to come back`);
                }
                return;
            }
            if (H.st === "markup") {
                const s = -H.dir;
                if (q * s < 40 * z)
                    this.market("hf", s, this.Z(this.ri(6, 12)));
                else if (this.rnd() < .2)
                    this.market("hf", s, this.Z(this.ri(2, 5)));
                if (H.newsAt ? d.step >= H.until : (d.last - d.fair) * s >= -1 || (d.last - H.px) * s >= 30 || d.step >= H.until) {
                    H.st = "exit";
                    H.exitBy = d.step + this.ri(60, 100);
                    this.say("exit", `Hedge fund: the price came back; it leaves quietly by ${s > 0 ? "selling into the asks" : "buying from the bids"}`);
                }
                return;
            }
            away(1);
            away(-1);
            if (Math.abs(q) <= 6 * z) {
                if (q)
                    this.market("hf", -Math.sign(q), Math.abs(q));
                const made = this.pnl("hf") - H.pnl0;
                d.mood.hf = clamp(d.mood.hf * (made >= 0 ? 1.08 : .86), .5, 1.4);
                this.say("flat", `Hedge fund: flat, ${made >= 0 ? "+" : ""}${fmt(made)} points × lots in this round`);
                d.hf = Object.assign(Object.assign({}, IDLE), { until: d.step + Math.round(this.ri(60, 160) / Math.max(.1, agg)) });
                return;
            }
            const s = -Math.sign(q);
            if (d.step >= H.exitBy) {
                this.market("hf", s, Math.min(Math.abs(q), this.Z(this.ri(6, 12))));
                return;
            }
            this.limit("hf", s, s < 0 ? Math.max((_c = this.bestAsk()) !== null && _c !== void 0 ? _c : d.last + 1, Math.round(d.fair)) : Math.min((_d = this.bestBid()) !== null && _d !== void 0 ? _d : d.last - 1, Math.round(d.fair)), Math.min(Math.abs(q), this.Z(30)));
        }
        join(dir, why) {
            const d = this.d, fade = why.startsWith("the price");
            d.hf = Object.assign(Object.assign({}, IDLE), { st: "join", dir, px: d.last, budget: this.Z(Math.round(this.ri(40, 90) * d.ctl.hfAgg * d.mood.hf)), until: d.step + this.ri(140, 260), exitBy: d.step + 40, newsAt: fade ? -1 : 0, pnl0: this.pnl("hf") });
            this.say("join", `Hedge fund: ${dir > 0 ? "buys" : "sells"} because ${why}`);
        }
        program(dir, fast) {
            const d = this.d, k = Math.max(.2, d.ctl.bp) * Math.min(1.2, this.size("bp")), total = this.Z(Math.round(this.ri(600, 1700) * k * (fast ? .5 : 1))), mins = fast ? this.ri(15, 35) : this.ri(45, 130), dur = mins * 20;
            d.bp = {
                st: "work",
                until: 0,
                dir,
                total,
                start: d.step,
                end: d.step + dur,
                every: Math.max(1, Math.round(dur / (total / (7 * d.z)))),
                next: d.step,
                q0: this.lots("bp"),
                px0: d.last
            };
            this.say("bp", `Big institution: starts to ${dir > 0 ? "BUY" : "SELL"} about ${this.X.words(total)} over ${mins} minutes, in small pieces`);
        }
        bpStep() {
            var _a, _b;
            const d = this.d, B = d.bp, k = d.ctl.bp;
            if (B.st === "idle") {
                if (k <= 0 || d.step < B.until)
                    return;
                const cs = d.cs.slice(-120), trend = cs.length > 10 ? cs[cs.length - 1][3] - cs[0][0] : 0;
                const carry = this.lots("bp");
                this.program(Math.abs(carry) > 3e3 * d.z ? carry > 0 ? -1 : 1 : (d.fair - d.last) * .8 + trend * .1 + this.randn() * 12 - carry / d.z * .012 >= 0 ? 1 : -1, false);
                return;
            }
            const done = (this.lots("bp") - B.q0) * B.dir;
            if (done >= B.total || d.step > B.end + 600 || k <= 0) {
                this.cancelWhere((r) => r.o === "bp");
                this.say("bpdone", `Big institution: finished ${B.dir > 0 ? "buying" : "selling"} (${this.done(Math.max(0, done), B.total)})`);
                d.bp = Object.assign(Object.assign({}, B), { st: "idle", until: d.step + Math.round(this.ri(1500, 4500) / Math.max(.2, k)) });
                return;
            }
            if (d.step < B.next)
                return;
            B.next = d.step + B.every + this.ri(-1, 2);
            const plan = B.total * Math.min(1, (d.step - B.start) / (B.end - B.start)), child = Math.min(B.total - done, this.Z(this.ri(4, 10))), ran = (d.last - B.px0) * B.dir;
            this.cancelWhere((r) => r.o === "bp");
            const near = B.dir > 0 ? (_a = this.bestBid()) !== null && _a !== void 0 ? _a : d.last - 1 : (_b = this.bestAsk()) !== null && _b !== void 0 ? _b : d.last + 1;
            if (ran > 90 && done > plan * .6)
                this.limit("bp", B.dir, near - B.dir, child);
            else if (done < plan * .85 || this.rnd() < .3)
                this.market("bp", B.dir, child);
            else
                this.limit("bp", B.dir, near, child);
        }
        done(n, all) {
            const w = this.X.words(all);
            return `${this.X.words(n).replace(/ \w+$/, "")} of ${w}`;
        }
        eventsStep() {
            const d = this.d, c = d.ctl;
            if (c.news > 0 && this.rnd() < c.news * 1.5 / this.X.steps)
                this.fire("news", 0);
            if (c.news > 0 && !d.pend && this.rnd() < c.news / (12 * this.X.steps)) {
                const dir = this.sgn();
                if (c.hfOn && this.rnd() < .4) {
                    d.pend = {
                        at: d.step + this.ri(80, 130),
                        j: dir * this.far(90, 190)
                    };
                    if (d.hf.st === "idle")
                        d.hf.until = 0;
                    this.say("leak", `Only the hedge fund knows: big ${dir > 0 ? "good" : "bad"} news is on its way`);
                }
                else
                    this.fire("bigNews", dir);
            }
            if (c.events > 0 && this.rnd() < c.events / (8 * this.X.steps))
                this.fire("flash", 0);
            if (d.pend && d.step >= d.pend.at) {
                const j = d.pend.j;
                d.pend = null;
                d.fair += j;
                this.say("bignews", `Big news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? "more" : "less"} now`);
            }
            for (const x of d.sched.slice())
                if (d.step >= x.at) {
                    d.sched = d.sched.filter((y) => y !== x);
                    this.fire(x.kind, 0);
                }
        }
        far(a, b) {
            return Math.round(this.ri(a, b) * this.X.news);
        }
        fire(kind, dir) {
            const d = this.d, s = dir || this.sgn();
            const L = d.leg, then = (n, size) => {
                Object.assign(L, {
                    mode: "trend",
                    dir: s,
                    n,
                    size,
                    push: 1,
                    go: 0,
                    left: 1
                });
            };
            if (kind === "news") {
                const j = s * this.far(8, 22);
                d.fair += j;
                if (this.rnd() < .5)
                    then(this.ri(2, 3), Math.abs(j) + 10);
                this.say("news", `Minor news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? "more" : "less"} now`);
                return;
            }
            if (kind === "bigNews") {
                const j = s * this.far(90, 190);
                d.fair += j;
                then(this.ri(2, 4), Math.abs(j) * .6);
                this.say("bignews", `Big news: ${this.X.name} is worth about ${Math.abs(j)} points ${j > 0 ? "more" : "less"} now. Market makers pull back, everybody reprices`);
                return;
            }
            const cl = this.clusters(45);
            if (cl && d.hf.st === "idle" && d.ctl.hfOn && (!dir || cl.side === dir)) {
                this.hunt(cl.side, cl.ext, "a sudden move toward the largest group of stops");
                d.hf.budget *= 2.5;
                this.say("flash", `Sudden move ${cl.side > 0 ? "up" : "down"}: someone large drives the price toward ${fmt(cl.ext)}`);
                return;
            }
            const q = this.Z(this.ri(100, 230));
            this.market("bp", s, q);
            this.say("flash", `Sudden move: one ${s > 0 ? "buy" : "sell"} order of ${this.X.words(q)} sweeps the book; ${this.X.name} ${fmt(d.last)}`);
        }
        command(name, dir) {
            const d = this.d;
            if (name === "program") {
                if (d.bp.st === "work")
                    return "The big institution is already working on an order.";
                this.program(dir, false);
                return null;
            }
            if (d.hf.st !== "idle")
                return "The hedge fund is busy with another move. Try again in a few minutes.";
            const lv = this.levels().find((l) => l.side === dir);
            this.hunt(dir, lv ? lv.p : Math.round(d.last + dir * 12), lv ? lv.why : "the nearest side");
            return null;
        }
        newDay(n) {
            var _a, _b;
            const d = this.d, X = this.X;
            d.prevClose = d.last;
            if (X.steady) {
                d.aim = X.steady * (d.due ? clamp(1 - (d.sold / d.due - 1) * .8, .75, 1.3) : 1);
                d.due = ((_a = d.due) !== null && _a !== void 0 ? _a : 0) + BASE_LOTS * d.z * n / X.DAY;
                (_b = d.sold) !== null && _b !== void 0 ? _b : (d.sold = 0);
            }
            let g = this.randn() * X.gap * d.last;
            if (this.rnd() < .1)
                g += this.sgn() * this.far(50, 130);
            g = Math.round(g);
            d.fair = Math.round(d.fair + g);
            d.wob = 0;
            d.leg = Object.assign(Object.assign({}, FIRST), { bias: this.rnd() < X.trends ? this.sgn() : 0 });
            this.cancelWhere(() => true);
            d.stops = d.stops.filter((x) => x.pid);
            if (d.hf.st !== "idle")
                d.hf = Object.assign(Object.assign({}, d.hf), { st: "exit", exitBy: d.step + 10 });
            d.last = d.open = d.hi = d.lo = d.bh = d.bl = Math.max(100, d.fair);
            d.mk.mid = d.last + .5;
            d.vol = d.val = 0;
            d.cur = [
                d.last,
                d.last,
                d.last,
                d.last,
                0
            ];
            d.fp = {};
            d.flow = d.imb = 0;
            this.say("open", `Market open: ${d.last >= d.prevClose ? "up" : "down"} ${Math.abs(d.last - d.prevClose)} points on yesterday's close (${fmt(d.prevClose)} → ${fmt(d.last)})`);
            if (d.ctl.bp > 0 && d.bp.st !== "work" && this.rnd() < .25 * Math.min(2, d.ctl.bp))
                this.program((this.rnd() < .6 ? 1 : -1) * (g >= 0 ? 1 : -1), true);
        }
        beat(players) {
            var _a, _b;
            const d = this.d, X = this.X, b = d.bt, m = Math.floor(d.step % X.steps / 20), n = X.len(Math.floor(d.step / X.steps));
            if (b === 0) {
                if (d.step % X.steps === 0) {
                    this.newDay(n);
                    for (const s of [1, -1])
                        for (let i = 0; i < 26; i++)
                            this.patient(s, 6, 90);
                }
                if (d.step % 20 === 0)
                    this.rtMinute();
                d.was = d.last;
                d.mk.stir = 1;
                this.cancelWhere((r) => r.exp != null && r.exp <= d.step);
                this.eventsStep();
            }
            this.worth(m, n);
            players === null || players === void 0 ? void 0 : players.start();
            this.makers();
            players === null || players === void 0 ? void 0 : players.quote();
            this.noise(X.rush(m, n) * ((_a = d.aim) !== null && _a !== void 0 ? _a : 1));
            if (b === 2)
                this.depthStep();
            else if (b === 5)
                this.rtStep();
            else if (b === 8)
                this.hfStep();
            else if (b === 12)
                this.bpStep();
            for (const s of [1, -1])
                if (!(s > 0 ? this.bidPx : this.askPx).length)
                    for (let i = 1; i <= 5; i++)
                        this.quote(s, d.last - s * (2 * i + 1), 6 * d.z);
            if (++d.bt < 15)
                return null;
            d.bt = 0;
            d.ew = .94 * d.ew + .06 * Math.abs(d.last - d.was);
            d.flow *= .9;
            d.imb *= .97;
            d.vEw += (d.vol - d.vEw) / 200;
            d.tEw += (LOTS_A_STEP * d.z * X.tod(m, n) / TOD_AVG * ((_b = d.aim) !== null && _b !== void 0 ? _b : 1) - d.tEw) / 200;
            d.act = clamp(d.act * Math.exp(.012 * clamp(Math.log(d.tEw / Math.max(.3 * d.z, d.vEw)), -1, 1)), .45, 2.6);
            const rec = {
                last: d.last,
                hi: d.hi,
                lo: d.lo,
                v: d.vol,
                val: d.val
            };
            if (d.sold != null)
                d.sold += d.vol;
            d.step++;
            d.hi = d.lo = d.last;
            d.vol = d.val = 0;
            if (d.step % X.steps === n * 20)
                d.step += X.steps - n * 20;
            if (d.step % 20 === 0) {
                d.cs.push(d.cur.slice());
                if (d.cs.length > 130)
                    d.cs.shift();
                d.cur = [
                    d.last,
                    d.last,
                    d.last,
                    d.last,
                    0
                ];
                d.fpo = packFoot(d.fp);
                d.fp = {};
                if (d.step % 1200 === 0) {
                    const p = this.pnl("rt");
                    d.mood.rt = clamp(d.mood.rt * (p >= d.rtBase ? 1.1 : .94), .65, 1.35);
                    d.rtBase = p;
                }
            }
            return rec;
        }
        step(players) {
            for (;;) {
                this.d.bh = this.d.bl = this.d.last;
                const r = this.beat(players);
                if (r)
                    return r;
            }
        }
    };
    const moves = (o) => o[0] === "@" || o === "bp" || o === "om";
    const sizeOf = (contracts, W) => Math.round(contracts / W.size / BASE_LOTS * 1e3) / 1e3;
    const NIFTY_REAL = {
        gap: .0029,
        trends: .2,
        prices: CUP_VOL
    };
    function worldOf(c) {
        var _a, _b, _c, _d;
        const def = defOfCup(c), index = (_a = def.index) !== null && _a !== void 0 ? _a : def.minutes, inr = def.money === "₹", dates = [], lens = [];
        const date = (k) => {
            while (dates.length <= k) {
                let d = dates.length ? addDay(dates[dates.length - 1], 1) : c.start;
                while (dates.length && !isOpenDay(def, d))
                    d = addDay(d, 1);
                dates.push(d);
            }
            return dates[Math.max(0, k)];
        };
        const len = (k) => { var _a; return (_a = lens[k]) !== null && _a !== void 0 ? _a : (lens[k] = sessionOf(def, date(k))); }, word = (n, t) => `${t} lot${n === 1 ? "" : "s"}`;
        if (inr)
            return Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({}, NIFTY_WORLD), { prices: null, prints: ((_b = c.gen) !== null && _b !== void 0 ? _b : 0) >= 3, spread: ((_c = c.gen) !== null && _c !== void 0 ? _c : 0) >= 4 }), c.gen ? NIFTY_REAL : {}), { name: def.name, DAY: def.minutes, steps: def.minutes * 20 }), index < def.minutes ? { tod: (m) => m >= index ? TAIL : NIFTY_WORLD.tod(m, index) } : {}), { len,
                def,
                index,
                inr, parts: 1, lot: c.lot, pv: 1, size: 1, margin: null, fee: null, date, n: (q) => q.toLocaleString("en-IN"), lots: (q) => word(q, q.toLocaleString("en-IN")) });
        const fx = fxPrefsOf(c.fx, def), parts = Math.round(1 / def.lotStep), size = fx.lot / parts, L = (_d = def.live) !== null && _d !== void 0 ? _d : {
            cup: {
                move: 1,
                legs: 1,
                walk: 1
            },
            news: 1,
            night: .0024
        }, say = (q) => (Math.round(q / parts * 1e4) / 1e4).toLocaleString("en-IN");
        const busy = (m, n) => { var _a, _b; return (_b = (_a = def.busy) === null || _a === void 0 ? void 0 : _a.call(def, m, n)) !== null && _b !== void 0 ? _b : 1; };
        return {
            def,
            index,
            inr,
            prices: null,
            prints: false,
            spread: false,
            name: def.name,
            DAY: def.minutes,
            steps: def.minutes * 20,
            len,
            tod: (m, n) => busy(m, n) * TOD_AVG,
            rush: busy,
            vol: L.cup.move,
            legs: L.cup.legs,
            walk: L.cup.walk,
            news: L.news,
            gap: L.night,
            trends: NIFTY_WORLD.trends,
            steady: def.volume != null ? .86 : 0,
            words: (q) => `${Math.round(q * size).toLocaleString("en-IN")} ${def.unit}`,
            parts,
            lot: 1,
            pv: fx.rate * def.pointValue * size,
            size,
            margin: fx.margin / 100,
            fee: fx.fee * fx.rate / parts,
            date,
            n: say,
            lots: (q) => word(q / parts, say(q))
        };
    }
    const ADV_NAMES = {
        ice: "Iceberg",
        lad: "Ladder",
        twap: "TWAP",
        vwap: "VWAP"
    };
    const live = (x) => x.st === "on" || x.st === "paused";
    const MOST = {
        adv: 12,
        rungs: 20,
        show: 100,
        orders: 80
    };
    function nextPart(x) {
        var _a;
        const left = x.lots - x.done;
        let n = x.show;
        if (x.vary) {
            let h = Math.imul(x.id * 7919 + ((_a = x.parts) !== null && _a !== void 0 ? _a : 0) * 104729 + 17, 0x9e3779b1) >>> 0;
            h = Math.imul(h ^ h >>> 15, 0x85ebca6b) >>> 0;
            n = Math.round(n * (.7 + .6 * ((h >>> 8) / 16777216)));
        }
        return Math.max(1, Math.min(left, n));
    }
    function rungs(a, b, n, lots) {
        if (n < 1 || lots < n || Math.abs(b - a) < n - 1)
            return null;
        const base = Math.floor(lots / n), more = lots % n;
        return Array.from({ length: n }, (_, i) => [Math.round(n === 1 ? a : a + (b - a) * i / (n - 1)), base + (i < more ? 1 : 0)]);
    }
    const NIFTY = Object.assign(Object.assign({}, NIFTY_WORLD), { z: 1 });
    const usual = (from, to, W) => {
        let v = 0;
        for (let s = from; s < to;) {
            const m = Math.floor(s % W.steps / 20), end = Math.min(to, s + 20 - s % 20);
            v += (end - s) * LOTS_A_STEP * W.z * W.tod(m, W.len(Math.floor(s / W.steps))) / TOD_AVG;
            s = end;
        }
        return v;
    };
    function planned(x, step, traded, W = NIFTY) {
        const all = Math.max(1, x.to - x.from), gone = Math.min(all, Math.max(0, step + 1 - x.from));
        if (gone >= all)
            return 1;
        if (x.k === "twap")
            return gone / all;
        const cut = x.from + gone, some = usual(x.from, Math.min(x.to, x.from + 100), W), was = usual(x.from, cut, W), rest = usual(cut, x.to, W) * (traded + some) / Math.max(1, was + some), v = Math.max(0, traded);
        return v + rest > 0 ? v / (v + rest) : gone / all;
    }
    const advName = (x) => x.k === "lad" ? `Ladder of ${x.n}` : ADV_NAMES[x.k];
    const keyOf = (i) => i.type === "FUT" ? "FUT" : `${i.exp}|${i.K}|${i.type}`;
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
    const KEEP = 130;
    const pad = (n) => String(n).padStart(2, "0");
    const localDate = (key) => {
        const [y, m, d] = key.split("-").map(Number);
        return new Date(y, m - 1, d);
    };
    const keyOfDate = (x) => x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate());
    const hhmm = (m, open = 555) => {
        const t = open + m;
        return pad(Math.floor(t / 60)) + ":" + pad(t % 60);
    };
    var Prices = class {
        constructor(W, mins) {
            this.k = 0;
            this.m = 0;
            this.last = 0;
            this.ivx = 0;
            this.tape = null;
            this.memo = {
                at: -1,
                last: NaN,
                ivx: NaN,
                n: -1,
                lv: 1,
                v: 0
            };
            this.kept = null;
            this.meant = [];
            this.W = W;
            this.mins = mins;
        }
        get M() {
            var _a;
            const B = this.W.prices, P = B ? modelOf(B, this.mins.lv) : EVEN;
            if (!this.W.def.mean)
                return P;
            if (((_a = this.kept) === null || _a === void 0 ? void 0 : _a[0]) !== P)
                this.kept = [P, averaged(P, (d) => this.means(d), (d, m) => this.sum(d, m))];
            return this.kept[1];
        }
        means(d) {
            var _a;
            var _b;
            return (_a = (_b = this.meant)[d]) !== null && _a !== void 0 ? _a : (_b[d] = this.W.def.mean(this.date(d)));
        }
        sum(d, m) {
            var _a, _b;
            const n = Math.min(m - 345, 30), t = this.tape;
            if (n <= 0)
                return 0;
            if (d !== this.k || !t)
                return n * this.last;
            const i = t.cs.length - Math.floor((t.step - d * this.W.steps) / 20) + 345;
            let s = 0;
            for (let j = 0; j < n; j++)
                s += (_b = (_a = t.cs[i + j]) === null || _a === void 0 ? void 0 : _a[3]) !== null && _b !== void 0 ? _b : this.last;
            return s;
        }
        ends(exp) {
            var _a, _b;
            const e = exp === this.k ? (_b = (_a = this.M).end) === null || _b === void 0 ? void 0 : _b.call(_a, this.last, exp, this.k, this.m) : null;
            return e ? r05(e.F) : null;
        }
        at(steps, last) {
            const s = Math.max(1, steps), D = this.W.steps;
            this.k = Math.floor((s - 1) / D);
            this.m = Math.min(this.W.len(this.k) - 1, Math.floor((s - 1 - this.k * D) / 20));
            this.last = last;
        }
        push(close, day, lv = 1) {
            var _a, _b;
            const M = this.mins, B = this.W.prices;
            if (B) {
                const n = M.c.length, p = n && M.d[n - 1] === day ? M.c[n - 1] : null, m = p == null ? 0 : ((_a = M.n) !== null && _a !== void 0 ? _a : 0) + 1 - day * this.W.DAY;
                M.x = volStep((_b = M.x) !== null && _b !== void 0 ? _b : newVol(close, B), close, p, m, lv);
                M.n = day * this.W.DAY + m;
                M.c = [close];
                M.d = [day];
                M.v = [];
                return;
            }
            M.c.push(close);
            M.d.push(day);
            M.v.push(null);
            if (M.c.length > KEEP) {
                M.c.shift();
                M.d.shift();
                M.v.shift();
            }
        }
        date(k) {
            return this.W.date(k);
        }
        label(k) {
            const [, mo, d] = this.date(k).split("-").map(Number);
            return pad(d) + " " + MON[mo - 1];
        }
        clock(m) {
            return hhmm(m, this.W.def.open);
        }
        stamp() {
            return this.label(this.k) + " " + this.clock(this.m);
        }
        utc() {
            return openMs(this.W.def, this.date(this.k)) + this.m * 6e4;
        }
        cursor() {
            return this.k * this.W.DAY + this.m;
        }
        name(i) {
            return i.type === "FUT" ? this.W.inr ? "NIFTY FUT" : this.W.name : `NIFTY ${this.label(i.exp)} ${i.K} ${i.type}`;
        }
        T(exp) {
            return this.M.time(exp, this.k, this.m);
        }
        expiries(m = this.m) {
            return expiryDays(this.k, m, (i) => localDate(this.date(i)), (x) => isTradingDay(keyOfDate(x)));
        }
        atm() {
            var _a;
            const { c, d, v, x, lv = 1 } = this.mins, B = this.W.prices, n = B ? (_a = this.mins.n) !== null && _a !== void 0 ? _a : -1 : c.length, q = this.memo;
            if (q.at === this.cursor() && q.last === this.last && q.ivx === this.ivx && q.n === n && q.lv === lv)
                return q.v;
            if (B) {
                const j = c.length - 1, iv = volNow(x !== null && x !== void 0 ? x : newVol(this.last, B), B, this.last, j >= 0 && d[j] === this.k ? c[j] : null, this.m, lv) + this.ivx;
                this.memo = {
                    at: this.cursor(),
                    last: this.last,
                    ivx: this.ivx,
                    n,
                    lv,
                    v: iv
                };
                return iv;
            }
            const close = (j) => j < n ? c[j] : this.last, day = (j) => j < n ? d[j] : this.k;
            const iv = ivAtmAt(n, (j) => {
                var _a;
                if (j < n)
                    return (_a = v[j]) !== null && _a !== void 0 ? _a : (v[j] = ivAtMinute(j, close, day));
                return ivAtMinute(j, close, day);
            }) + this.ivx;
            this.memo = {
                at: this.cursor(),
                last: this.last,
                ivx: this.ivx,
                n,
                lv,
                v: iv
            };
            return iv;
        }
        ivIf(spot) {
            return this.W.prices ? volAt(this.atm(), this.last, spot) : this.atm();
        }
        option(i, spot = this.last) {
            return optionQuote(i.type, i.K, i.exp, spot, this.k, this.m, this.ivIf(spot), this.M, this.W.spread ? this.stir : void 0);
        }
        get stir() {
            const t = this.tape, S = this.last;
            let move = 0;
            if (t) {
                const b = Math.floor(t.step % this.W.steps / 20) && t.cs.length ? t.cs[t.cs.length - 1] : null;
                move = lately(S - t.cur[0], b ? b[3] - b[0] : 0, t.step % 20 / 20) / S;
            }
            return stirOf(this.W.prices, this.atm(), this.m, move);
        }
        traded(i) {
            const q = this.option(i), t = this.tape;
            if (t && this.W.prints && !q.expired)
                q.ltp = atAsk(i.type, i.K, i.exp, this.last, q.T, wayOf(this.last, t.cur[0]), t.step * 15 + t.bt) ? q.ask : q.bid;
            return q;
        }
        value(i, spot) {
            return bsFull(spot, i.K, this.T(i.exp), skewIv(this.atm(), i.K, spot, i.exp, this.k, this.m, this.M), i.type).p;
        }
        news() {
            const { x, lv = 1, n = -1 } = this.mins;
            return this.W.prices && x ? [
                x.f,
                x.s,
                x.e,
                lv,
                n
            ] : null;
        }
    };
    const STEP_MS = 3e3;
    const BEAT_MS = STEP_MS / 15;
    const no = (msg) => ({
        ok: false,
        msg
    });
    const inr = (v) => (v < 0 ? "−" : "") + "₹" + Math.abs(Math.round(v)).toLocaleString("en-IN");
    const r2 = (x) => Math.round(x * 100) / 100;
    const r4 = (x) => Math.round(x * 1e4) / 1e4;
    const lotsWord = (n) => `${n.toLocaleString("en-IN")} lot${n === 1 ? "" : "s"}`;
    const own = (uid) => "@" + uid;
    const int = (v, a, b) => {
        const x = Math.floor(Number(v));
        return Number.isFinite(x) && x >= a && x <= b ? x : null;
    };
    const num = (v) => {
        const x = Number(v);
        return v !== null && v !== "" && Number.isFinite(x) ? x : null;
    };
    const isRole = (r) => typeof r === "string" && Object.prototype.hasOwnProperty.call(ROLES, r);
    const taking = (o) => o.type === "MKT" || !!o.hot;
    const p2 = (v) => v.toFixed(2);
    var ArenaHost = class ArenaHost {
        constructor(saved) {
            var _a;
            this.seen = {};
            this.seq = 0;
            this.spill = null;
            this.deal = null;
            this.hooks = {
                start: () => {
                    if (this.E.d.bt === 0 && this.inDay === 0)
                        this.openDay();
                    this.tools();
                    this.work();
                    this.settle();
                },
                quote: () => {
                    this.quotes();
                    this.settle();
                }
            };
            this.mark = 1e400;
            this.ridsKept = 60;
            this.s = JSON.parse(JSON.stringify(saved));
            this.W = worldOf(this.s.conf);
            this.roles = this.rules();
            this.E = new ArenaEngine(this.s.E, this.W);
            this.P = new Prices(this.W, this.s.mins);
            this.P.ivx = this.s.ivx;
            this.P.at(this.E.d.step + (this.E.d.bt ? 1 : 0), this.E.d.last);
            this.P.tape = this.E.d;
            const P = this.P, w = {
                spot: () => P.last,
                iv: () => P.atm(),
                model: () => P.M,
                quote: (i) => P.option(i),
                last: (i) => P.traded(i).ltp,
                expiries: (m) => P.expiries(m)
            }, c = this.s.conf, first = !this.s.opt;
            this.O = new OptionMarket((_a = this.s.opt) !== null && _a !== void 0 ? _a : {
                seed: (c.seed ^ 0x9e3779b9) >>> 0,
                want: this.vol.opt
            }, w, c.lot);
            this.s.opt = this.O.d;
            if (first)
                this.newMarket();
            for (const A of Object.values(this.s.accts)) {
                this.modern(A);
                if (this.W.inr)
                    for (const p of Object.values(A.pos))
                        owed(p, this.rates);
            }
        }
        rules() {
            var _a;
            const { inr, parts } = this.W, c = this.s.conf, R = rolesOf(c.market, (_a = c.fx) === null || _a === void 0 ? void 0 : _a.lot, c.gen);
            if (inr)
                return R;
            const u = (x) => x == null ? null : Math.round(x * parts);
            return Object.fromEntries(Object.entries(R).map(([k, r]) => [k, Object.assign(Object.assign({}, r), { maxLots: u(r.maxLots), burst: u(r.burst), pace: r.pace * parts })]));
        }
        get vol() {
            var _a;
            return (_a = this.s.conf.vol) !== null && _a !== void 0 ? _a : this.usual;
        }
        get usual() {
            return this.s.conf.gen ? TURNOVER : TURNOVER_1;
        }
        resize() {
            if (!this.W.inr) {
                this.E.d.z = sizeOf(this.s.conf.fx.volume, this.W);
                return;
            }
            this.E.d.z = Math.max(.1, Math.min(6, Math.round(this.vol.fut * 1e7 / (this.E.d.last * this.s.conf.lot) / BASE_LOTS * 1e3) / 1e3));
            this.O.resize(this.vol.opt);
        }
        newMarket() {
            const om = this.s.om, lot = this.s.conf.lot;
            this.resize();
            if (!this.W.def.options)
                return;
            if (this.step % this.W.steps || this.E.d.bt)
                this.O.begin(this.P.k, this.step % this.W.steps * 15 + this.E.d.bt);
            for (const p of Object.values(om.pos))
                if (p.inst.type !== "FUT")
                    this.O.hand("om", p.inst, Math.sign(p.q), Math.abs(p.q) / lot, 0);
            this.O.d.cash.om += om.cash / lot * 20;
            this.s.om = {
                cash: 0,
                pos: {}
            };
        }
        modern(A) {
            var _a, _b;
            const t = (_a = A.tool) !== null && _a !== void 0 ? _a : {};
            if (!t.prog && !t.ice)
                return;
            for (const r of this.E.ordersOf(own(A.uid)))
                if (r.tag === "prog" || r.tag === "ice")
                    this.E.cancel(r.id);
            for (const [x, k] of [[t.prog, "twap"], [t.ice, "ice"]])
                if (x === null || x === void 0 ? void 0 : x.on)
                    ((_b = A.adv) !== null && _b !== void 0 ? _b : (A.adv = [])).push(Object.assign({ id: A.nid++, k, side: x.side, lots: x.lots, done: x.done, val: x.val, st: "on", why: "", t: this.P.stamp() }, k === "ice" ? {
                        px: x.px,
                        show: x.show
                    } : {
                        from: x.from,
                        to: x.to,
                        v0: this.dayVol()
                    }));
            delete t.prog;
            delete t.ice;
        }
        static create(x) {
            const last = x.before.slice(-130), W = worldOf(x.conf), E = new ArenaEngine(Object.assign({ seed: x.conf.seed, price: x.conf.price0, caps: BOT_CAPITAL, lot: W.inr ? x.conf.lot : 65, before: last }, W.inr ? {} : { z: sizeOf(x.conf.fx.volume, W) }), W).dump();
            const h = new ArenaHost({
                v: 1,
                conf: x.conf,
                st: "lobby",
                clock: {
                    at: x.now,
                    speed: 1,
                    until: null
                },
                E,
                mins: W.prices ? {
                    c: [],
                    d: [],
                    v: [],
                    x: newVol(x.conf.price0, W.prices)
                } : {
                    c: last.map((b) => b[3]),
                    d: last.map((b) => b[5]),
                    v: last.map(() => null)
                },
                ivx: 0,
                om: {
                    cash: 0,
                    pos: {}
                },
                fees: 0,
                cover: 0,
                issued: 0,
                accts: {},
                asks: {},
                days: [],
                today: null,
                cur: [],
                feed: [],
                fn: 0,
                plan: [],
                results: null,
                endedAt: null,
                bv: 1,
                rids: []
            });
            h.say("comp", `${x.conf.name} was created.`);
            return h;
        }
        dump() {
            return JSON.parse(JSON.stringify(Object.assign(Object.assign({}, this.s), { E: this.E.dump(), ivx: this.P.ivx })));
        }
        get step() {
            return this.E.d.step;
        }
        get dayNo() {
            return Math.floor(this.step / this.W.steps);
        }
        get daySteps() {
            return this.W.len(this.dayNo) * 20;
        }
        get inDay() {
            return this.step % this.W.steps;
        }
        get time() {
            return this.real ? "real" : this.s.clock.own ? "then" : "own";
        }
        get real() {
            return this.s.conf.hours === "real" && !this.s.clock.own;
        }
        waitReal(t) {
            const c = this.s.clock, d = this.W.def;
            let x = sessionAt(d, t);
            if (x.open <= t)
                x = sessionAt(d, x.close);
            c.until = x.open;
            c.speed = 1;
            delete c.own;
            return x;
        }
        get alone() {
            const s = this.s;
            return s.conf.alone ? 5 * (this.W.DAY * 6e4 / s.clock.speed + s.conf.breakMs) : 0;
        }
        get open() {
            return this.s.st === "live" && this.s.clock.until == null && (this.inDay !== 0 || this.E.d.bt > 0);
        }
        tick(now, max = 2e4) {
            return this.run(now, max * 15);
        }
        run(now, most) {
            const s = this.s, c = s.clock, from = this.step;
            let n = 0;
            while (s.st === "live" && n < most) {
                if (c.until != null) {
                    if (now < c.until)
                        break;
                    c.at = c.until;
                    c.until = null;
                }
                const per = BEAT_MS / c.speed, due = Math.floor((now - c.at) / per + 1e-6);
                if (due <= 0)
                    break;
                const left = (this.daySteps - this.inDay) * 15 - this.E.d.bt, go = Math.min(due, left, most - n);
                for (let i = 0; i < go; i++)
                    this.one();
                n += go;
                c.at += go * per;
                if (go === left) {
                    this.closeDay(c.at);
                    if (s.st !== "live")
                        break;
                    if (s.conf.hours === "real")
                        this.waitReal(c.at);
                    else
                        c.until = c.at + s.conf.breakMs;
                }
                else if (go === due)
                    break;
            }
            return this.step - from;
        }
        late(now) {
            var _a;
            const c = this.s.clock, from = (_a = c.until) !== null && _a !== void 0 ? _a : c.at;
            return this.s.st === "live" && now > from ? Math.floor((now - from) * c.speed / STEP_MS) : 0;
        }
        get beat() {
            return this.step * 15 + this.E.d.bt;
        }
        redo(w, m, now, beat) {
            for (let b = -1; this.beat < beat && this.beat !== b;) {
                b = this.beat;
                this.run(now, beat - b);
            }
            return this.req(w, m, now, true);
        }
        waited(from, to) {
            const c = this.s.clock;
            if (this.s.st !== "live" || to <= from || this.real)
                return;
            this.tick(from);
            if (c.until != null)
                c.until += to - from;
            else
                c.at += to - from;
            const min = Math.round((to - from) / 6e4);
            this.say("comp", `The market waited ${min >= 120 ? Math.round(min / 60) + " hours" : min + " minutes"}: nobody was connected.`);
        }
        one() {
            var _a;
            const s = this.s, E = this.E, P = this.P, at = this.step;
            if (E.d.bt === 0) {
                if (at > 0 && at % 20 === 0)
                    P.push(E.d.cs[E.d.cs.length - 1][3], Math.floor((at - 1) / this.W.steps), E.d.ctl.vol);
                P.at(at + 1, E.d.last);
                if (s.plan.length)
                    for (const p of s.plan.filter((x) => at >= x.at)) {
                        s.plan = s.plan.filter((x) => x !== p);
                        this.happen(p);
                    }
            }
            const rec = E.beat(this.hooks), end = !!rec && this.inDay === 0;
            this.settle();
            P.last = E.d.last;
            if (this.W.def.options)
                this.O.run(1, 1);
            if (rec) {
                const F = (_a = s.today.fut) !== null && _a !== void 0 ? _a : (s.today.fut = [0, 0]);
                F[0] += rec.v;
                F[1] += rec.val;
                s.cur.push([
                    rec.last,
                    rec.hi,
                    rec.lo,
                    rec.v
                ]);
                if (this.step % 5 === 0)
                    this.lookAtBook();
                if (this.step % 20 === 0)
                    this.minuteDone();
            }
            if (E.events.length)
                this.events();
            this.after(!!rec, end);
            P.last = E.d.last;
        }
        openDay() {
            const s = this.s, d = this.E.d;
            this.P.last = d.last;
            s.today = {
                k: this.P.k,
                date: this.P.date(this.P.k),
                prev: d.prevClose,
                open: d.open,
                bars: [],
                steps: [],
                fut: [0, 0]
            };
            s.cur = [];
            this.resize();
            if (this.W.def.options)
                this.O.begin(this.P.k);
            for (const A of Object.values(s.accts))
                for (const o of A.orders.slice())
                    if (o.inst.type === "FUT" && o.type === "LMT" && !o.off)
                        this.rest(A, o);
        }
        lookAtBook() {
            var _a;
            const s = this.s, n = 81, h = (_a = s.ht) !== null && _a !== void 0 ? _a : (s.ht = {
                lo: this.E.d.last - 40,
                q: new Array(n).fill(0),
                n: 0
            }), q = this.E.bookAt(h.lo, n);
            for (let i = 0; i < n; i++)
                h.q[i] += q[i];
            h.n++;
        }
        get heatStep() {
            return this.W.inr ? 1 : Math.max(1, Math.ceil(this.E.d.z / 6));
        }
        flowDone(T) {
            var _a, _b;
            const s = this.s, h = s.ht, F = (_a = T.flow) !== null && _a !== void 0 ? _a : (T.flow = []), H = (_b = T.heat) !== null && _b !== void 0 ? _b : (T.heat = []), at = T.bars.length - 1;
            while (F.length < at) {
                F.push("");
                H.push("");
            }
            F[at] = this.E.d.fpo;
            H[at] = h && h.n ? packHeat({
                lo: h.lo,
                q: h.q.map((x) => x / h.n)
            }, this.heatStep) : "";
            delete s.ht;
            if (at >= 240)
                F[at - 240] = H[at - 240] = "";
        }
        minuteDone() {
            const s = this.s, T = s.today, o = T.bars.length ? T.bars[T.bars.length - 1][3] : T.open, c = s.cur;
            T.steps.push(encodeSteps(o, {
                last: c.map((x) => x[0]),
                hi: c.map((x) => x[1]),
                lo: c.map((x) => x[2]),
                v: c.map((x) => x[3])
            }));
            if (T.steps.length > 150)
                T.steps[T.steps.length - 151] = "";
            T.bars.push([
                o,
                Math.max(o, ...c.map((x) => x[1])),
                Math.min(o, ...c.map((x) => x[2])),
                c[c.length - 1][0],
                c.reduce((a, x) => a + x[3], 0)
            ]);
            s.cur = [];
            this.flowDone(T);
        }
        closeDay(now) {
            var _a;
            const s = this.s, T = s.today;
            const b = T.bars;
            s.days.push({
                k: T.k,
                date: T.date,
                prev: T.prev,
                open: T.open,
                close: b[b.length - 1][3],
                bars: encodeSteps(T.open, {
                    last: b.map((x) => x[3]),
                    hi: b.map((x) => x[1]),
                    lo: b.map((x) => x[2]),
                    v: b.map((x) => x[4])
                })
            });
            s.cur = [];
            for (const A of this.live()) {
                for (const o of A.orders.slice())
                    if (taking(o))
                        this.end(A, o, "The market closed.");
                for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                    if (live(x) && (x.k === "twap" || x.k === "vwap"))
                        this.halt(A, x, "The market closed.");
            }
            this.say("close", `Market closed: day ${T.k + 1} ended at ${fmt(b[b.length - 1][3])}.`);
            const gone = (this.W.DAY - this.W.len(T.k)) * 20;
            if (gone > 0)
                for (const A of Object.values(s.accts)) {
                    A.last += gone;
                    A.since += gone;
                }
            if (s.conf.days > 0 && T.k + 1 >= s.conf.days)
                this.finish(now, `${s.conf.name} is over after ${s.conf.days} market day${s.conf.days === 1 ? "" : "s"}.`);
        }
        say(k, text, full) {
            const s = this.s;
            s.feed.push(Object.assign({ n: ++s.fn, step: this.E ? this.step : 0, k,
                text }, full ? { full } : {}));
            if (s.feed.length > 120)
                s.feed.splice(0, s.feed.length - 120);
        }
        events() {
            for (const e of this.E.events)
                if (PUBLIC.has(e.k))
                    this.say(e.k, e.msg + (/[.!]$/.test(e.msg) ? "" : "."));
            this.E.events = [];
        }
        get rates() {
            var _a;
            return (_a = this.s.conf.rates) !== null && _a !== void 0 ? _a : NSE_RATES;
        }
        live() {
            return Object.values(this.s.accts).filter((A) => !A.out);
        }
        quoteOf(i) {
            var _a, _b, _c;
            if (i.type === "FUT") {
                const L = this.E.d.last;
                return {
                    mid: L,
                    ltp: L,
                    bid: (_a = this.E.bestBid()) !== null && _a !== void 0 ? _a : L - 1,
                    ask: (_b = this.E.bestAsk()) !== null && _b !== void 0 ? _b : L + 1,
                    delta: 1
                };
            }
            const q = this.P.traded(i);
            return {
                mid: q.mid,
                ltp: q.ltp,
                bid: q.bid,
                ask: q.ask,
                delta: (_c = q.delta) !== null && _c !== void 0 ? _c : 0
            };
        }
        money(A, add) {
            var _a, _b;
            const { margin, pv } = this.W;
            if (margin != null) {
                const p = A.pos.FUT, L = this.E.d.last, q = ((_a = p === null || p === void 0 ? void 0 : p.q) !== null && _a !== void 0 ? _a : 0) + ((_b = add === null || add === void 0 ? void 0 : add.q) !== null && _b !== void 0 ? _b : 0), cash = A.cap + A.real - A.ch - A.base, equity = cash + ((p ? (L - p.avg) * p.q : 0) + (add ? (L - add.px) * add.q : 0)) * pv, need = Math.abs(q) * L * pv * margin;
                return {
                    cash,
                    equity,
                    free: equity - need,
                    need
                };
            }
            const S = this.E.d.last, items = Object.values(A.pos).filter((p) => p.q).map((p) => ({
                inst: p.inst,
                q: p.q,
                cost: p.avg * p.q
            }));
            if (add) {
                const m = items.find((x) => keyOf(x.inst) === keyOf(add.inst));
                if (m) {
                    m.q += add.q;
                    m.cost += add.px * add.q;
                }
                else
                    items.push({
                        inst: add.inst,
                        q: add.q,
                        cost: add.px * add.q
                    });
            }
            let cash = A.cap + A.real - A.ch - A.base, open = 0, risky = false, notional = 0;
            for (const x of items)
                if (x.inst.type === "FUT") {
                    open += S * x.q - x.cost;
                    if (x.q)
                        risky = true;
                    notional += Math.abs(x.q);
                }
                else {
                    cash -= x.cost;
                    open += this.quoteOf(x.inst).ltp * x.q;
                    if (x.q < 0) {
                        risky = true;
                        notional += -x.q;
                    }
                }
            const equity = cash + open;
            let free = cash, need = 0;
            if (risky) {
                let worst = 1e400;
                for (const mv of SCAN) {
                    const at = S * (1 + mv);
                    let v = cash;
                    for (const x of items)
                        v += x.inst.type === "FUT" ? at * x.q - x.cost : x.q ? this.P.value(x.inst, at) * x.q : 0;
                    worst = Math.min(worst, v);
                }
                worst -= EXPOSURE * S * notional;
                need = equity - worst;
                free = Math.min(cash, worst);
            }
            return {
                cash,
                equity,
                free,
                need
            };
        }
        poor(A, inst, side, qty, px) {
            var _a, _b;
            const had = (_b = (_a = A.pos[keyOf(inst)]) === null || _a === void 0 ? void 0 : _a.q) !== null && _b !== void 0 ? _b : 0;
            if (had && Math.sign(had) === -side && qty <= Math.abs(had))
                return null;
            const m = this.money(A, {
                inst,
                q: side * qty,
                px
            }), now = this.money(A);
            if (m.free >= 0)
                return null;
            if (this.W.margin != null)
                return `Not enough margin: this order needs about ${inr(now.free - m.free)}, free ${inr(Math.max(0, now.free))}.`;
            const need = Math.max(0, now.free - m.free);
            return `Not enough ${side > 0 && inst.type !== "FUT" ? "balance" : "margin"}: this order needs about ${inr(need)}, available ${inr(Math.max(0, now.free))}.`;
        }
        lotsHeld(A) {
            let fut = 0, opt = 0;
            for (const p of Object.values(A.pos))
                if (p.q) {
                    if (p.inst.type === "FUT")
                        fut = p.q / this.s.conf.lot;
                    else
                        opt += Math.abs(p.q) / this.s.conf.lot;
                }
            return {
                fut,
                opt
            };
        }
        tooMany(A, inst, side, lots) {
            var _a, _b;
            const R = this.roles[A.role], h = this.lotsHeld(A), had = ((_b = (_a = A.pos[keyOf(inst)]) === null || _a === void 0 ? void 0 : _a.q) !== null && _b !== void 0 ? _b : 0) / this.s.conf.lot;
            if (inst.type === "FUT") {
                const to = Math.abs(h.fut + side * lots);
                return R.maxLots != null && to > R.maxLots && to > Math.abs(h.fut) ? `A ${R.name} can hold at most ${this.W.lots(R.maxLots)}${this.W.inr ? " of futures" : ""} (you hold ${this.W.inr ? h.fut : this.W.n(h.fut)}).` : null;
            }
            const max = R.maxLots == null ? 500 : R.maxLots * 2, to = h.opt - Math.abs(had) + Math.abs(had + side * lots);
            return to > max && to > h.opt ? `A ${R.name} can hold at most ${lotsWord(max)} of options (you hold ${h.opt}).` : null;
        }
        waiting(A, side) {
            var _a;
            let n = 0;
            for (const o of A.orders)
                if (!o.exit && !o.off && o.inst.type === "FUT" && o.side === side)
                    n += o.lots;
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (x.st === "on" && !x.exit && x.k !== "lad" && x.side === side)
                    n += x.lots - x.done;
            return n;
        }
        room(A, side) {
            var _a;
            const n = this.waiting(A, side), F = { type: "FUT" };
            return n ? (_a = this.poor(A, F, side, n * this.s.conf.lot, this.E.d.last)) !== null && _a !== void 0 ? _a : this.tooMany(A, F, side, n) : null;
        }
        takeLeft(A) {
            const R = this.roles[A.role];
            if (R.burst == null)
                return null;
            return Math.max(0, Math.floor(this.speed(A, R.burst, R.pace)[0]));
        }
        speed(A, burst, pace) {
            var _a;
            const now = this.step * 15 + this.E.d.bt, f = (_a = A.fast) !== null && _a !== void 0 ? _a : [burst, now];
            return [Math.min(burst, f[0] + (now - f[1]) * pace * BEAT_MS / 1e3), now];
        }
        took(A, lots) {
            if (!(lots > 0))
                return;
            const R = this.roles[A.role];
            if (R.burst != null) {
                A.fast = this.speed(A, R.burst, R.pace);
                A.fast[0] -= lots;
            }
        }
        clock() {
            const s = this.inDay * 3 + Math.floor(this.E.d.bt / 5);
            return this.P.clock(Math.floor(s / 60)) + ":" + String(s % 60).padStart(2, "0");
        }
        tell(A, text, bad = true) {
            var _a, _b;
            A.note = {
                n: ((_b = (_a = A.note) === null || _a === void 0 ? void 0 : _a.n) !== null && _b !== void 0 ? _b : 0) + 1,
                step: this.step,
                text,
                bad
            };
            A.ver++;
        }
        book(A, inst, side, qty, px, why, tool = false, oid) {
            var _a, _b, _c, _d;
            const k = keyOf(inst), P = this.P, S = this.E.d.last, lot = this.s.conf.lot, p = A.pos[k] || (A.pos[k] = {
                inst,
                q: 0,
                avg: 0,
                real: 0,
                n: 0,
                t0: "",
                why0: "",
                s0: S,
                g0: 0,
                sAvg: S
            }), q = p.q, stamp = P.stamp(), now = this.W.inr ? void 0 : P.utc();
            const start = () => {
                p.n = ++A.pn;
                if (now != null)
                    p.at0 = now;
                p.t0 = stamp;
                p.why0 = why;
                p.s0 = S;
                p.g0 = P.cursor();
                p.sAvg = S;
            };
            const val = px * qty, seen = oid == null ? void 0 : ((_a = A.brk) !== null && _a !== void 0 ? _a : (A.brk = [])).find((x) => x[0] === oid), was = (_b = seen === null || seen === void 0 ? void 0 : seen[1]) !== null && _b !== void 0 ? _b : 0;
            if (seen)
                seen[1] += val;
            else if (oid != null) {
                A.brk.push([oid, val]);
                if (A.brk.length > 60)
                    A.brk.shift();
            }
            const { pv, fee } = this.W, fees = !this.roles[A.role].charges && why === "Quotes" ? noFees() : fee != null ? [
                fee * qty,
                0,
                0,
                0,
                0,
                0
            ] : fillFees(inst.type, side, val, was, this.rates), part = (n) => fees.map((x) => x * n / qty), pay = (f) => {
                const c = r4(sumFees(f));
                A.ch += c;
                this.s.fees += c;
            };
            if (q === 0 || Math.sign(q) === side) {
                p.fee = addFees((_c = p.fee) !== null && _c !== void 0 ? _c : noFees(), fees);
                pay(fees);
                if (q === 0)
                    start();
                else
                    p.sAvg = (p.sAvg * Math.abs(q) + S * qty) / (Math.abs(q) + qty);
                p.avg = (p.avg * Math.abs(q) + px * qty) / (Math.abs(q) + qty);
            }
            else {
                const cl = Math.min(qty, Math.abs(q)), dir = Math.sign(q), gross = (px - p.avg) * cl * dir * pv, c = closeFees(p, cl, part(cl)), all = c.all.map(r4), ch = r2(sumFees(all));
                p.real += gross;
                A.real += gross;
                pay(c.now);
                const same = oid != null ? A.closed.slice(0, 12).find((c) => c.oid === oid && c.pn === p.n) : void 0, c0 = same !== null && same !== void 0 ? same : A.closed[0];
                if (same || tool && oid == null && c0 && c0.exitWhy === why && c0.dir === dir && keyOf(c0.inst) === k && c0.closedAt.slice(0, 6) === stamp.slice(0, 6)) {
                    const n = c0.qty + cl;
                    c0.entry = r2((c0.entry * c0.qty + p.avg * cl) / n);
                    c0.exit = r2((c0.exit * c0.qty + px * cl) / n);
                    c0.qty = n;
                    c0.lots = n / lot;
                    c0.gross = r2(c0.gross + gross);
                    if (c0.fees) {
                        c0.fees = addFees(c0.fees, all).map(r4);
                        c0.charges = r2(sumFees(c0.fees));
                    }
                    else
                        c0.charges = r2(c0.charges + ch);
                    c0.pts = r2(c0.gross / n / pv);
                    c0.closedAt = stamp;
                    if (now != null)
                        c0.at1 = now;
                    c0.spotOut = S;
                    c0.u = A.ver + 1;
                }
                else {
                    A.closed.unshift(Object.assign(Object.assign(Object.assign({}, oid != null ? { oid } : {}), { u: A.ver + 1, id: A.cid++, name: P.name(inst), inst,
                        dir, qty: cl, lots: cl / lot, entry: r2(p.avg), exit: r2(px), pts: r2((px - p.avg) * dir), gross: r2(gross), charges: ch, fees: all, openedAt: p.t0, closedAt: stamp, entryWhy: p.why0, exitWhy: why, spotIn: p.s0, spotOut: S, pn: p.n }), now != null ? {
                        at0: p.at0,
                        at1: now
                    } : {}));
                    if (this.spill && A.closed.length > 60)
                        this.spill(A.uid, A.closed.splice(40));
                    else if (A.closed.length > 1e3)
                        A.closed.pop();
                }
                if (qty > Math.abs(q)) {
                    p.fee = part(qty - cl);
                    delete p.due;
                    pay(p.fee);
                    p.avg = px;
                    start();
                }
            }
            p.q += side * qty;
            A.ver++;
            A.n++;
            A.last = this.step;
            if (!tool)
                this.s.bv++;
            const mine = oid != null ? A.trades.slice(0, 20).find((x) => x.oid === oid) : void 0, t0 = mine !== null && mine !== void 0 ? mine : A.trades[0];
            if (mine || tool && oid == null && t0 && t0.why === why && t0.side === side && t0.t === stamp) {
                t0.px = r2((t0.px * t0.qty + px * qty) / (t0.qty + qty));
                t0.qty += qty;
                if (t0.ch != null)
                    t0.ch = r4(t0.ch + sumFees(fees));
                const f = mine === null || mine === void 0 ? void 0 : mine.fills, l = f === null || f === void 0 ? void 0 : f[f.length - 1];
                if (f && l) {
                    if (l[0] === this.clock() || f.length > 39) {
                        l[2] = r2((l[2] * l[1] + px * qty) / (l[1] + qty));
                        l[1] += qty;
                    }
                    else
                        f.push([
                            this.clock(),
                            qty,
                            r2(px)
                        ]);
                }
            }
            else {
                A.trades.unshift(Object.assign(Object.assign(Object.assign({}, now != null ? { at: now } : {}), { t: stamp, name: P.name(inst), side,
                    qty, px: r2(px), why, ch: r4(sumFees(fees)) }), oid != null ? {
                    oid,
                    fills: [[
                            this.clock(),
                            qty,
                            r2(px)
                        ]]
                } : {}));
                if (A.trades.length > 100)
                    A.trades.pop();
            }
            if (p.q === 0)
                delete A.pos[k];
            if (A.orders.some((o) => o.exit) || ((_d = A.adv) === null || _d === void 0 ? void 0 : _d.some((x) => x.exit && live(x))))
                this.trim(A, k);
            this.tidy(A);
        }
        optionFill(A, inst, side, lots, why, limit, oid, levels = 5) {
            const r = this.O.take(own(A.uid), inst, side, lots, levels, limit);
            if (r.f)
                this.book(A, inst, side, r.f * this.s.conf.lot, r.val / r.f, why, false, oid);
            return {
                f: r.f,
                px: r.f ? r.val / r.f : 0
            };
        }
        futuresFill(A, side, lots, why, x) {
            var _a, _b;
            const id = (_a = x.oid) !== null && _a !== void 0 ? _a : A.nid++;
            this.deal = {
                uid: A.uid,
                id,
                f: 0,
                val: 0
            };
            if (x.lim != null)
                this.E.sweep(own(A.uid), side, lots, x.lim, id);
            else
                this.E.market(own(A.uid), side, lots, id, "", x.band);
            this.settle();
            const d = this.deal;
            this.deal = null;
            if (d.f) {
                this.took(A, Math.max(0, d.f - ((_b = x.out) !== null && _b !== void 0 ? _b : 0)));
                this.book(A, { type: "FUT" }, side, d.f * this.s.conf.lot, d.val / d.f, why, false, id);
                this.settle();
            }
            return {
                f: d.f,
                px: d.f ? d.val / d.f : 0
            };
        }
        work() {
            let W = null;
            for (const A of Object.values(this.s.accts))
                if (!A.out && A.orders.length) {
                    for (const o of A.orders)
                        if (taking(o) && !o.off)
                            (W !== null && W !== void 0 ? W : (W = [])).push([A, o]);
                }
            if (!W)
                return;
            W.sort((a, b) => a[1].at - b[1].at);
            for (const [A, o] of W)
                if (A.orders.includes(o))
                    this.fillUp(A, o);
        }
        go(A, o) {
            var _a;
            this.s.on = ((_a = this.s.on) !== null && _a !== void 0 ? _a : 0) + 1;
            Object.assign(o, {
                at: this.s.on,
                all: o.lots,
                done: 0,
                val: 0
            });
            if (!A.orders.includes(o))
                A.orders.push(o);
            A.ver++;
            this.fillUp(A, o);
        }
        fillUp(A, o) {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            const E = this.E, lot = this.s.conf.lot, k = keyOf(o.inst), fut = o.inst.type === "FUT", why = o.exit ? o.why : o.src || (o.type === "LMT" ? "Limit" : "Market");
            if (o.exit) {
                const h = (_b = (_a = A.pos[k]) === null || _a === void 0 ? void 0 : _a.q) !== null && _b !== void 0 ? _b : 0, most = Math.sign(h) === -o.side ? Math.abs(h) / lot : 0;
                if (o.lots > most) {
                    o.lots = most;
                    o.qty = most * lot;
                }
                if (o.lots <= 0) {
                    this.end(A, o);
                    return;
                }
            }
            const q = this.quoteOf(o.inst), d = fut ? 1 : Math.max(.02, Math.abs(q.delta)), way = fut ? o.side : Math.sign(q.delta || 1) * o.side, R = (_c = this.s.conf.range) !== null && _c !== void 0 ? _c : 5, best = way > 0 ? E.bestAsk() : E.bestBid(), far = fut && o.type === "LMT" ? Math.round(o.px) : (best !== null && best !== void 0 ? best : E.d.last) + way * (R - 1), lim = fut && o.worst != null ? way > 0 ? Math.min(far, o.worst) : Math.max(far, o.worst) : far, own1 = o.type === "LMT" ? o.px : o.worst;
            if (!fut && own1 != null && (o.side > 0 ? q.ask > own1 : q.bid < own1))
                return;
            const h = (_e = (_d = A.pos[k]) === null || _d === void 0 ? void 0 : _d.q) !== null && _e !== void 0 ? _e : 0, out = Math.sign(h) === -o.side ? Math.abs(h) / lot : 0, fast = this.takeLeft(A);
            let n = Math.min(o.lots, o.inst.type === "FUT" ? E.lotsTo(way, lim) : this.O.lotsTo(o.inst, o.side, 5, own1));
            if (fast != null)
                n = Math.min(n, out + Math.floor(fast / d));
            if (n >= 1 && !o.exit) {
                const at = fut ? (_f = E.estimate(o.side, n)) !== null && _f !== void 0 ? _f : q.ltp : o.side > 0 ? q.ask : q.bid, bad = (_g = this.poor(A, o.inst, o.side, n * lot, at)) !== null && _g !== void 0 ? _g : this.tooMany(A, o.inst, o.side, n);
                if (bad) {
                    this.end(A, o, bad);
                    return;
                }
            }
            if (n >= 1) {
                const had = o.lots;
                let f = n, px;
                if (fut) {
                    const r = this.futuresFill(A, o.side, n, why, {
                        lim,
                        oid: o.id,
                        out
                    });
                    f = r.f;
                    px = r.px;
                }
                else {
                    const r = this.optionFill(A, o.inst, o.side, n, why, own1, o.id);
                    f = r.f;
                    px = r.px;
                    this.took(A, Math.max(0, f - out) * d);
                }
                if (f) {
                    o.lots = Math.min(had - f, o.exit ? Math.abs((_j = (_h = A.pos[k]) === null || _h === void 0 ? void 0 : _h.q) !== null && _j !== void 0 ? _j : 0) / lot : had);
                    o.qty = o.lots * lot;
                    o.done = ((_k = o.done) !== null && _k !== void 0 ? _k : 0) + f;
                    o.val = ((_l = o.val) !== null && _l !== void 0 ? _l : 0) + f * px;
                    if (o.adv)
                        this.rung(A, o.adv, f, px);
                    A.ver++;
                    if (!o.exit)
                        this.exits(A, o, f);
                }
            }
            if (o.lots <= 0)
                this.end(A, o, void 0, true);
            else if (fut && o.hot && !E.lotsTo(o.side, lim)) {
                delete o.hot;
                this.rest(A, o);
                this.settle();
            }
            if (o.adv)
                this.recount(A);
        }
        end(A, o, why, full = false) {
            var _a, _b;
            const some = full || A.orders.includes(o), all = (_a = o.all) !== null && _a !== void 0 ? _a : o.lots, done = (_b = o.done) !== null && _b !== void 0 ? _b : 0;
            A.orders = A.orders.filter((x) => x !== o);
            A.ver++;
            if (!some)
                return;
            const what = `${sideWord(o.side)} ${this.P.name(o.inst)}`, avg = done ? ` at ${p2(o.val / done)} on average` : "";
            if (why)
                this.tell(A, `${what}: ${done ? `${this.W.n(done)} of ${this.W.lots(all)} filled${avg}. The rest was cancelled` : "the order was cancelled"}. ${why}`);
            else if (o.at <= this.mark && o.lots <= 0 && done)
                this.tell(A, `${what}: all ${this.W.lots(done)} filled${avg}.`, false);
            if (o.adv)
                this.recount(A);
        }
        settle() {
            var _a, _b, _c;
            const E = this.E, lot = this.s.conf.lot;
            while (E.fills.length) {
                const f = E.fills.shift(), A = this.s.accts[f.o.slice(1)];
                if (!A)
                    continue;
                if (f.tag) {
                    if (f.f)
                        this.toolFill(A, f);
                    continue;
                }
                if (this.deal && f.taker && this.deal.uid === A.uid && this.deal.id === f.ref) {
                    this.deal.f += f.f;
                    this.deal.val += f.f * f.px;
                    continue;
                }
                if (f.taker && f.f)
                    this.took(A, f.f);
                const o = A.orders.find((x) => x.id === f.ref);
                if (!o) {
                    if (f.f)
                        this.book(A, { type: "FUT" }, f.s, f.f * lot, f.px, "Limit", false, f.ref);
                    continue;
                }
                if (!f.f) {
                    A.orders = A.orders.filter((x) => x !== o);
                    if (o.adv)
                        this.recount(A);
                    this.tell(A, `${sideWord(o.side)} order at ${fmt(o.px)} was cancelled: it would have traded with your own order.`);
                    continue;
                }
                (_a = o.all) !== null && _a !== void 0 ? _a : (o.all = o.lots);
                o.lots -= f.f;
                o.qty -= f.f * lot;
                o.done = ((_b = o.done) !== null && _b !== void 0 ? _b : 0) + f.f;
                o.val = ((_c = o.val) !== null && _c !== void 0 ? _c : 0) + f.f * f.px;
                if (o.lots <= 0)
                    A.orders = A.orders.filter((x) => x !== o);
                if (o.adv)
                    this.rung(A, o.adv, f.f, f.px);
                if (o.exit)
                    this.less(A, o, f.f);
                this.book(A, o.inst, f.s, f.f * lot, f.px, o.exit ? o.why : o.src || "Limit", false, o.id);
                if (!o.exit)
                    this.exits(A, o, f.f);
            }
        }
        rest(A, o) {
            this.E.limit(own(A.uid), o.side, o.px, o.lots, { ref: o.id });
        }
        tidy(A) {
            var _a, _b, _c, _d;
            const have = new Map(A.orders.filter((o) => o.inst.type === "FUT" && o.type === "LMT" && !o.hot && !o.off).map((o) => [o.id, o.lots]));
            for (const r of this.E.ordersOf(own(A.uid)))
                if (((_a = r.tag) === null || _a === void 0 ? void 0 : _a[0]) === "a") {
                    const x = (_b = A.adv) === null || _b === void 0 ? void 0 : _b.find((y) => "a" + y.id === r.tag), left = (x === null || x === void 0 ? void 0 : x.st) === "on" ? x.lots - x.done : 0;
                    if (left <= 0)
                        this.E.cancel(r.id);
                    else if (r.q > left)
                        r.q = left;
                }
                else if (!r.tag) {
                    const n = (_d = have.get((_c = r.ref) !== null && _c !== void 0 ? _c : -1)) !== null && _d !== void 0 ? _d : 0;
                    if (n <= 0)
                        this.E.cancel(r.id);
                    else {
                        if (n < r.q)
                            r.q = n;
                        have.set(r.ref, n - r.q);
                    }
                }
        }
        trim(A, k) {
            var _a, _b;
            const lot = this.s.conf.lot, p = A.pos[k], max = p ? Math.abs(p.q) / lot : 0, side = p ? -Math.sign(p.q) : 0;
            let free = max;
            if (k === "FUT") {
                for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                    if (x.exit && live(x) && x.k !== "lad") {
                        const left = x.lots - x.done, n = x.side === side ? Math.min(left, free) : 0;
                        free -= n;
                        if (n < left) {
                            x.lots = x.done + n;
                            A.ver++;
                            if (!n) {
                                x.st = x.done ? "done" : "off";
                                x.why = "The position is closed.";
                            }
                        }
                    }
            }
            for (const f of [
                (o) => o.type === "MKT",
                (o) => o.type === "LMT",
                (o) => o.type === "SL",
                (o) => { var _a; return o.type === "ULX" && /target/i.test((_a = o.why) !== null && _a !== void 0 ? _a : ""); },
                (o) => { var _a; return o.type === "ULX" && !/target/i.test((_a = o.why) !== null && _a !== void 0 ? _a : ""); }
            ]) {
                const L = A.orders.filter((x) => x.exit && keyOf(x.inst) === k && f(x)).reverse();
                let left = ((_b = L[0]) === null || _b === void 0 ? void 0 : _b.type) === "LMT" ? free : max;
                for (const o of [...L.filter((x) => x.adv), ...L.filter((x) => !x.adv)]) {
                    const n = o.side === side ? Math.min(o.lots, left) : 0;
                    if (n !== o.lots) {
                        o.lots = n;
                        o.qty = n * lot;
                    }
                    left -= n;
                }
            }
            if (A.orders.some((o) => o.exit && o.lots <= 0))
                A.orders = A.orders.filter((o) => !(o.exit && o.lots <= 0));
            this.recount(A);
        }
        exits(A, o, lots) {
            const k = keyOf(o.inst), held = A.pos[k];
            if (!held || !(lots > 0) || Math.sign(held.q) !== o.side)
                return;
            const b = o.set ? null : bracketOf(o);
            if (b && o.from != null && o.done) {
                const by = Math.round(o.val / o.done - o.from);
                if (b.tp)
                    b.tp.v += by;
                if (b.sl)
                    b.sl.v += by;
            }
            if (b) {
                o.set = 1;
                this.put(A, k, b);
            }
            else
                this.grow(A, k);
        }
        put(A, k, e) {
            const p = A.pos[k], lot = this.s.conf.lot, fut = p.inst.type === "FUT", side = -Math.sign(p.q), lots = Math.abs(p.q) / lot, up = gainsUp(p.inst.type, p.q), grp = "p" + p.n;
            A.orders = A.orders.filter((o) => !(o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k && (isTarget(o) ? e.tp : e.sl) !== void 0));
            this.tidy(A);
            const add = (x) => {
                const n = Object.assign({ id: A.nid++, inst: p.inst, side, qty: lots * lot, lots, exit: true, grp, t: this.P.stamp() }, x);
                A.orders.push(n);
                if (fut && n.type === "LMT")
                    this.rest(A, n);
            };
            if (e.sl)
                add(e.sl.prem || fut ? {
                    type: "SL",
                    trig: fut ? Math.round(e.sl.v) : r2(e.sl.v),
                    why: "Stop-loss hit"
                } : {
                    type: "ULX",
                    lvl: r2(e.sl.v),
                    dir: up ? -1 : 1,
                    why: "Nifty stop level hit"
                });
            if (e.tp)
                add(e.tp.prem || fut ? {
                    type: "LMT",
                    px: fut ? Math.round(e.tp.v) : r2(e.tp.v),
                    why: "Target hit"
                } : {
                    type: "ULX",
                    lvl: r2(e.tp.v),
                    dir: up ? 1 : -1,
                    why: "Nifty target level hit"
                });
            const mine = A.orders.filter((o) => o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k);
            if (mine.length === 2 && isTarget(mine[0]) !== isTarget(mine[1]))
                for (const o of mine)
                    o.grp = grp;
            this.s.look = 1;
            this.trim(A, k);
            this.tidy(A);
            A.ver++;
            this.settle();
        }
        grow(A, k) {
            const lot = this.s.conf.lot, want = Math.abs(A.pos[k].q) / lot;
            for (const tp of [true, false]) {
                const L = A.orders.filter((o) => o.exit && !o.adv && !taking(o) && keyOf(o.inst) === k && isTarget(o) === tp), more = want - (tp ? this.advOut(A, k) : 0) - L.reduce((n, o) => n + o.lots, 0);
                if (!L.length || more <= 0)
                    continue;
                const o = L[L.length - 1];
                o.lots += more;
                o.qty = o.lots * lot;
                A.ver++;
                if (o.inst.type === "FUT" && o.type === "LMT")
                    this.E.limit(own(A.uid), o.side, o.px, more, { ref: o.id });
            }
            this.settle();
        }
        exitAt(x) {
            var _a;
            if (x == null)
                return x;
            return Object.assign({ v: (_a = num(typeof x === "object" ? x.v : x)) !== null && _a !== void 0 ? _a : 0 }, typeof x === "object" && x.prem ? { prem: true } : {});
        }
        setExits(A, k, m) {
            const p = A.pos[k];
            if (!p)
                return no("That position is already closed.");
            if (A.shut)
                return no("Your positions are being closed. Try again in a moment.");
            const fut = p.inst.type === "FUT", q = this.quoteOf(p.inst), up = gainsUp(p.inst.type, p.q), e = {
                tp: this.exitAt(m.tp),
                sl: this.exitAt(m.sl)
            }, f = (x) => fut ? fmt(x) : levelText(x);
            if (e.tp === void 0 && e.sl === void 0)
                return no("Nothing to change.");
            for (const kind of ["tp", "sl"]) {
                const x = e[kind];
                if (!x)
                    continue;
                if (fut)
                    x.v = Math.round(x.v);
                const bad = x.prem && !fut ? crossedPrem(kind, x.v, q.ltp, p.q > 0) : crossed(kind, x.v, fut && kind === "tp" ? up ? Math.max(q.ltp, q.bid) : Math.min(q.ltp, q.ask) : this.E.d.last, up, f);
                if (bad)
                    return no(bad);
            }
            if (e.tp && k === "FUT" && this.advOut(A, k) >= Math.abs(p.q) / this.s.conf.lot)
                return no("Your ladder or advanced exit already covers all lots. Cancel it to set one target.");
            const old = A.orders.find((o) => o.exit && o.trail && keyOf(o.inst) === k);
            this.put(A, k, e);
            if (old && e.sl && !e.sl.prem) {
                const o = this.stopOf(A, k);
                if (o)
                    o.trail = {
                        d: Math.max(1, Math.round(Math.abs(this.E.d.last - e.sl.v))),
                        top: this.E.d.last
                    };
            }
            return {
                ok: true,
                msg: "Saved."
            };
        }
        move(A, id, m) {
            var _a;
            const o = A.orders.find((x) => x.id === id && (!x.exit || x.adv));
            if (!o)
                return no("That order no longer exists. It may have been filled.");
            const fut = o.inst.type === "FUT", q = this.quoteOf(o.inst), sl = o.type === "SL", up = gainsUp(o.inst.type, o.side), f = (x) => fut ? fmt(x) : levelText(x), at = sl ? q.ltp : o.side > 0 ? q.ask : q.bid;
            let price = m.price == null ? sl ? o.trig : o.px : (_a = num(m.price)) !== null && _a !== void 0 ? _a : 0;
            if (fut)
                price = Math.round(price);
            if (!(price > 0))
                return no("Enter a price.");
            if (m.price != null) {
                if (sl === o.side > 0 ? price <= at : price >= at)
                    return no(sl ? `A ${o.side > 0 ? "buy" : "sell"} stop order must stay ${o.side > 0 ? "above" : "below"} the price (${f(q.ltp)}).` : `That would fill at once. A ${o.side > 0 ? "buy" : "sell"} limit stays ${o.side > 0 ? "below" : "above"} the price (${f(at)}).`);
                if (fut && Math.abs(price / q.ltp - 1) > .1)
                    return no("The price is more than 10% away from the market.");
                const all = A.orders;
                A.orders = all.filter((x) => x !== o);
                const bad = o.exit ? null : this.poor(A, o.inst, o.side, o.qty, price);
                A.orders = all;
                if (bad)
                    return no(bad);
            }
            const tp = this.exitAt(m.tp), st = this.exitAt(m.sl), b = Object.assign(Object.assign(Object.assign({}, bracketOf(o)), tp !== void 0 ? { tp } : {}), st !== void 0 ? { sl: st } : {});
            if (fut)
                for (const kind of ["tp", "sl"]) {
                    const x = b[kind];
                    if (x) {
                        const bad = wrongSide(kind, x.v, price, up, f);
                        if (bad)
                            return no(bad);
                    }
                }
            if (tp !== void 0) {
                o.tgt = tp && (tp.prem || fut) ? tp.v : null;
                o.ulTP = tp && !(tp.prem || fut) ? tp.v : null;
            }
            if (st !== void 0) {
                o.sl = st && (st.prem || fut) ? st.v : null;
                o.ulSL = st && !(st.prem || fut) ? st.v : null;
            }
            if (m.price != null) {
                if (sl)
                    o.trig = fut ? price : r2(price);
                else
                    o.px = fut ? price : r2(price);
                if (fut && !sl && !o.off) {
                    for (const r of this.E.ordersOf(own(A.uid)))
                        if (!r.tag && r.ref === o.id)
                            this.E.cancel(r.id);
                    this.rest(A, o);
                    this.settle();
                }
            }
            A.ver++;
            return {
                ok: true,
                msg: "Order moved."
            };
        }
        less(A, o, lots) {
            if (o.grp == null)
                return;
            const lot = this.s.conf.lot;
            for (const x of A.orders.slice())
                if (x !== o && x.grp === o.grp && x.exit) {
                    x.lots -= lots;
                    x.qty -= lots * lot;
                    if (x.lots <= 0)
                        A.orders = A.orders.filter((y) => y !== x);
                }
            this.tidy(A);
        }
        fire(A, o) {
            var _a, _b, _c, _d;
            if (!A.orders.includes(o))
                return;
            const lot = this.s.conf.lot, k = keyOf(o.inst), why = o.exit ? o.why : o.src || (o.type === "SL" ? "Stop" : "Limit"), had = (_b = (_a = A.pos[k]) === null || _a === void 0 ? void 0 : _a.q) !== null && _b !== void 0 ? _b : 0;
            const lots = o.exit ? Math.min(o.lots, Math.sign(had) === -o.side ? Math.abs(had) / lot : 0) : o.lots;
            if (!o.exit) {
                const q = this.quoteOf(o.inst), bad = (_c = this.poor(A, o.inst, o.side, o.qty, o.side > 0 ? q.ask : q.bid)) !== null && _c !== void 0 ? _c : this.tooMany(A, o.inst, o.side, o.lots);
                if (bad) {
                    A.orders = A.orders.filter((x) => x !== o);
                    this.tell(A, `Your waiting ${this.P.name(o.inst)} order was cancelled when its price came. ${bad}`);
                    return;
                }
            }
            A.orders = A.orders.filter((x) => x !== o);
            A.ver++;
            if (o.exit)
                this.less(A, o, o.lots);
            if (!(lots > 0))
                return;
            if (o.exit) {
                const out = A.orders.find((x) => x.exit && x.type === "MKT" && keyOf(x.inst) === k);
                if (out) {
                    const more = lots - out.lots;
                    if (more > 0) {
                        out.lots += more;
                        out.qty = out.lots * lot;
                        out.all = ((_d = out.all) !== null && _d !== void 0 ? _d : 0) + more;
                    }
                    return;
                }
            }
            if (o.type === "LMT")
                o.hot = 1;
            else
                o.type = "MKT";
            o.src = o.exit ? o.src : why;
            o.lots = lots;
            o.qty = lots * lot;
            this.go(A, o);
        }
        over(exp, atClose) {
            return this.P.T(exp) <= 0 && (atClose || this.P.k > exp || this.P.k === exp && this.shut);
        }
        get shut() {
            return this.W.index < this.W.DAY && this.inDay >= this.W.index * 20;
        }
        get hears() {
            if (this.W.prints)
                for (const k in this.s.accts) {
                    const A = this.s.accts[k];
                    if (!A.out) {
                        for (const o of A.orders)
                            if (o.type === "SL" && o.inst.type !== "FUT" && !o.off)
                                return true;
                    }
                }
            return false;
        }
        after(step, atClose) {
            var _a, _b;
            const s = this.s, E = this.E, hi = E.d.bh, lo = E.d.bl, moved = hi !== lo || s.look;
            E.d.bh = E.d.bl = E.d.last;
            if (!step && !moved && !this.hears)
                return;
            s.look = 0;
            for (const A of Object.values(s.accts)) {
                const keys = Object.keys(A.pos);
                if (A.wind && !keys.length) {
                    this.unwound(A);
                    continue;
                }
                if (!keys.length && !A.orders.length && !A.shut)
                    continue;
                for (const k of keys) {
                    const p = A.pos[k];
                    if (p && p.inst.type !== "FUT" && this.over(p.inst.exp, atClose)) {
                        const i = p.inst, avg = this.P.ends(i.exp), q = p.q;
                        this.book(A, i, -Math.sign(q), Math.abs(q), settledValue(i, avg, E.d.last), settledWhy(avg));
                    }
                }
                if (A.orders.some((o) => o.inst.type !== "FUT" && this.over(o.inst.exp, atClose))) {
                    if (!atClose) {
                        for (const o of A.orders.slice())
                            if (taking(o) && o.inst.type !== "FUT" && this.over(o.inst.exp, false))
                                this.end(A, o, "This expiry is over.");
                    }
                    A.orders = A.orders.filter((o) => !(o.inst.type !== "FUT" && this.over(o.inst.exp, atClose)));
                    A.ver++;
                }
                if (atClose)
                    continue;
                const hit = [];
                for (const o of A.orders) {
                    if (taking(o) || o.off)
                        continue;
                    if (o.trail)
                        this.follow(A, o, hi, lo);
                    if (o.type === "ULX") {
                        if (o.dir > 0 ? hi >= o.lvl : lo <= o.lvl)
                            hit.push(o);
                        continue;
                    }
                    if (o.inst.type === "FUT") {
                        if (o.type === "SL" && (o.side > 0 ? hi >= o.trig : lo <= o.trig))
                            hit.push(o);
                        continue;
                    }
                    const q = this.quoteOf(o.inst);
                    if (o.type === "LMT" ? o.side > 0 ? q.ask <= o.px : q.bid >= o.px : o.side > 0 ? q.ltp >= o.trig : q.ltp <= o.trig)
                        hit.push(o);
                }
                hit.sort((a, b) => { var _a, _b; return Number(/stop/i.test((_a = b.why) !== null && _a !== void 0 ? _a : "")) - Number(/stop/i.test((_b = a.why) !== null && _b !== void 0 ? _b : "")); });
                for (const o of hit)
                    this.fire(A, o);
                if (step && (this.step % 5 === 0 || this.W.margin != null) || A.shut)
                    this.risk(A);
            }
            const bell = step && this.shut && this.inDay === this.W.index * 20;
            if (bell) {
                const avg = this.P.ends(this.P.k);
                this.say("close", `The index closed at ${fmt(E.d.last)}.${((_a = this.P.expiries(0)[0]) === null || _a === void 0 ? void 0 : _a.d) !== this.P.k ? "" : avg == null ? " What expires today is settled at this price." : ` What expires today is settled at ${meanText(avg)}, the average of NIFTY from ${this.P.clock(345)} to ${this.P.clock(375)}.`} Futures and options trade on until ${this.P.clock(this.daySteps / 20)}.`);
            }
            if ((atClose || bell) && this.W.def.options) {
                for (const e of this.O.held())
                    if (this.over(e, atClose))
                        this.O.expire(e, (_b = this.P.ends(e)) !== null && _b !== void 0 ? _b : E.d.last);
            }
            if (atClose || !step)
                return;
            const om = E.lots("om");
            if (om) {
                E.market("om", -Math.sign(om), Math.min(5, Math.abs(om)));
                this.settle();
            }
            if (this.P.ivx)
                this.P.ivx = Math.abs(this.P.ivx) < 2e-4 ? 0 : Math.round(this.P.ivx * .98 * 1e5) / 1e5;
        }
        unwound(A) {
            const cap = A.wind.cap;
            A.orders = [];
            this.tidy(A);
            this.enter(A, "retail", cap);
            this.tell(A, `All positions of your former role are closed. You are a Retail trader with ${inr(cap)} now.`, false);
        }
        follow(A, o, hi, lo) {
            var _a;
            const q = (_a = A.pos[keyOf(o.inst)]) === null || _a === void 0 ? void 0 : _a.q, t = o.trail;
            if (!q)
                return;
            const up = gainsUp(o.inst.type, q), top = up ? Math.max(t.top, hi) : Math.min(t.top, lo);
            if (top === t.top)
                return;
            t.top = top;
            const v = top - (up ? t.d : -t.d), was = o.type === "ULX" ? o.lvl : o.trig;
            if (up ? v <= was : v >= was)
                return;
            if (o.type === "ULX")
                o.lvl = v;
            else
                o.trig = v;
            A.ver++;
        }
        stopOf(A, k) {
            return A.orders.find((o) => o.exit && !o.adv && !taking(o) && !isTarget(o) && keyOf(o.inst) === k);
        }
        risk(A) {
            if (!Object.keys(A.pos).length) {
                if (A.shut) {
                    A.shut = false;
                    A.ver++;
                }
                if (!A.out)
                    this.even(A);
                return;
            }
            if (!A.shut) {
                const m = this.money(A);
                const need = m.need || Math.max(0, -m.cash);
                if (need > 0 && m.equity < need * .5) {
                    A.shut = true;
                    this.tell(A, `Margin call: your equity (${inr(m.equity)}) fell below half of what it must cover (${inr(need)}). The exchange closes your positions.`);
                    this.say("margin", `Margin call for ${A.name}: the exchange closes the positions.`);
                }
            }
            if (A.shut)
                this.closeAll(A, "Margin call");
        }
        even(A) {
            const eq = A.cap + A.real - A.ch - A.base;
            if (eq < -.005) {
                this.s.cover += -eq;
                A.base += eq;
                A.ver++;
                this.tell(A, `Your account ended below zero. The exchange covered ${inr(-eq)}.`);
            }
        }
        stopTools(A, why) {
            var _a;
            const m = A.tool.mm;
            if (m === null || m === void 0 ? void 0 : m.on) {
                m.on = false;
                m.why = why;
            }
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (live(x)) {
                    x.st = "off";
                    x.why = why;
                }
            A.orders = A.orders.filter((o) => !o.adv);
            for (const r of this.E.ordersOf(own(A.uid)))
                if (r.tag)
                    this.E.cancel(r.id);
        }
        closeAll(A, why) {
            this.stopTools(A, why);
            A.orders = [];
            this.tidy(A);
            for (const k of Object.keys(A.pos)) {
                const p = A.pos[k];
                if (!p)
                    continue;
                const lots = Math.abs(p.q) / this.s.conf.lot, side = -Math.sign(p.q);
                if (p.inst.type === "FUT")
                    this.futuresFill(A, side, lots, why, { band: .03 });
                else
                    this.optionFill(A, p.inst, side, lots, why);
            }
            A.ver++;
            if (!Object.keys(A.pos).length) {
                A.shut = false;
                this.even(A);
            }
            else
                A.shut = true;
        }
        toolFill(A, f) {
            var _a;
            const x = f.tag[0] === "a" ? (_a = A.adv) === null || _a === void 0 ? void 0 : _a.find((y) => "a" + y.id === f.tag) : void 0;
            if (x) {
                x.done += f.f;
                x.val += f.f * f.px;
            }
            if (f.taker && !(x === null || x === void 0 ? void 0 : x.exit))
                this.took(A, f.f);
            this.book(A, { type: "FUT" }, f.s, f.f * this.s.conf.lot, f.px, x ? ADV_NAMES[x.k] : "Quotes", true, x === null || x === void 0 ? void 0 : x.id);
            if (x && x.done >= x.lots && x.st === "on")
                this.finished(A, x);
        }
        rung(A, id, f, px) {
            var _a;
            const x = (_a = A.adv) === null || _a === void 0 ? void 0 : _a.find((y) => y.id === id);
            if (x) {
                x.done += f;
                x.val += f * px;
            }
        }
        recount(A) {
            var _a;
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (x.k === "lad" && live(x)) {
                    let n = 0, left = 0;
                    for (const o of A.orders)
                        if (o.adv === x.id) {
                            n++;
                            left += o.lots;
                        }
                    if (x.lots !== x.done + left) {
                        x.lots = x.done + left;
                        A.ver++;
                    }
                    if (!n) {
                        if (x.done)
                            this.finished(A, x);
                        else {
                            x.st = "off";
                            x.why || (x.why = "Cancelled by you.");
                            A.ver++;
                        }
                    }
                }
        }
        advOut(A, k) {
            var _a;
            if (k !== "FUT")
                return 0;
            let n = 0;
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (x.exit && live(x) && x.k !== "lad")
                    n += x.lots - x.done;
            for (const o of A.orders)
                if (o.adv && o.exit)
                    n += o.lots;
            return n;
        }
        clear(A, x) {
            for (const r of this.E.ordersOf(own(A.uid)))
                if (r.tag === "a" + x.id)
                    this.E.cancel(r.id);
            if (x.k === "lad") {
                A.orders = A.orders.filter((o) => o.adv !== x.id);
                this.tidy(A);
            }
            A.ver++;
        }
        finished(A, x) {
            x.st = "done";
            x.why = "";
            this.shelf(A);
            this.tell(A, `${advName(x)} finished: ${x.side > 0 ? "bought" : "sold"} ${this.W.lots(x.done)} at ${p2(x.val / x.done)} on average.`, false);
        }
        halt(A, x, why) {
            x.st = "off";
            x.why = why;
            this.clear(A, x);
            this.shelf(A);
            this.tell(A, `${advName(x)} stopped with ${this.W.n(x.done)} of ${this.W.lots(x.lots)} done. ${why}`);
        }
        shelf(A) {
            var _a;
            let n = 0;
            A.adv = ((_a = A.adv) !== null && _a !== void 0 ? _a : []).filter((x) => live(x) || n++ < 8);
            A.ver++;
        }
        dayVol() {
            const T = this.s.today;
            let v = this.E.d.vol;
            if (T)
                for (const b of T.bars)
                    v += b[4];
            for (const c of this.s.cur)
                v += c[3];
            return v;
        }
        tools() {
            for (const A of Object.values(this.s.accts))
                if (!A.out && A.adv) {
                    for (const x of A.adv.slice())
                        if (x.st === "on") {
                            if (x.k === "ice")
                                this.iceberg(A, x);
                            else if (x.k !== "lad" && this.E.d.bt === 0)
                                this.overTime(A, x);
                        }
                }
        }
        iceberg(A, x) {
            var _a, _b;
            const E = this.E, me = own(A.uid), tag = "a" + x.id;
            if (E.ordersOf(me).some((r) => r.tag === tag))
                return;
            const bad = x.exit ? null : this.room(A, x.side);
            if (bad)
                return this.halt(A, x, bad);
            let n = nextPart(x);
            if (E.lotsTo(x.side, x.px) > 0 && !x.exit)
                n = Math.min(n, (_a = this.takeLeft(A)) !== null && _a !== void 0 ? _a : n);
            if (n > 0) {
                x.parts = ((_b = x.parts) !== null && _b !== void 0 ? _b : 0) + 1;
                E.limit(me, x.side, x.px, n, { tag });
                A.ver++;
            }
        }
        overTime(A, x) {
            var _a, _b, _c, _d, _e;
            const E = this.E, me = own(A.uid), tag = "a" + x.id, s = x.side;
            for (const r of E.ordersOf(me))
                if (r.tag === tag)
                    E.cancel(r.id);
            if (this.step > x.to + 200)
                return this.halt(A, x, "Its time is over.");
            const b0 = (_a = x.base) !== null && _a !== void 0 ? _a : 0, goal = b0 + (x.lots - b0) * planned(x, this.step, this.dayVol() - x.v0, this.W.inr ? void 0 : Object.assign(Object.assign({}, this.W), { z: this.E.d.z })), late = x.done < goal * .85 - 2 || this.step >= x.to - 20;
            if (goal <= x.done && !late)
                return;
            const best = s > 0 ? E.bestAsk() : E.bestBid(), mine = s > 0 ? (_b = E.bestBid()) !== null && _b !== void 0 ? _b : E.d.last - 1 : (_c = E.bestAsk()) !== null && _c !== void 0 ? _c : E.d.last + 1, far = x.worst != null && best != null && (s > 0 ? best > x.worst : best < x.worst), why = far ? "Waits: the price is beyond your worst price." : "";
            if (x.why !== why) {
                x.why = why;
                A.ver++;
            }
            if (far)
                return;
            const bad = x.exit ? null : this.room(A, s);
            if (bad)
                return this.halt(A, x, bad);
            const n = Math.min(x.lots - x.done, Math.max(1, Math.ceil(goal - x.done)));
            if (!late) {
                E.limit(me, s, mine, n, { tag });
                return;
            }
            const k = x.exit ? n : Math.min(n, (_d = this.takeLeft(A)) !== null && _d !== void 0 ? _d : n), lim = (best !== null && best !== void 0 ? best : E.d.last) + s * (((_e = this.s.conf.range) !== null && _e !== void 0 ? _e : 5) - 1);
            if (k > 0)
                E.sweep(me, s, k, x.worst == null ? lim : s > 0 ? Math.min(lim, x.worst) : Math.max(lim, x.worst), 0, tag);
        }
        quotes() {
            const E = this.E, lot = this.s.conf.lot, FUT = { type: "FUT" };
            for (const A of Object.values(this.s.accts)) {
                const q = A.tool.mm;
                if (A.out || !(q === null || q === void 0 ? void 0 : q.on))
                    continue;
                const me = own(A.uid), inv = E.lots(me), way = inv > 0 ? 1 : -1, bad = Math.abs(inv) < q.max ? this.poor(A, FUT, way, lot, E.d.last) : null;
                if (bad) {
                    q.on = false;
                    q.why = bad;
                    this.tell(A, `Quotes stopped. ${bad}`);
                    continue;
                }
                const mid = E.midFor(me) + (q.lean ? -inv / q.max * (q.gap + 3) : 0);
                const want = new Map();
                for (let l = 0; l < q.levels; l++)
                    for (const s of [1, -1]) {
                        const n = Math.min(q.size, q.max - s * inv - l * q.size), at = mid - s * (q.gap + l * Math.max(1, Math.round(q.gap / 2)));
                        if (n > 0)
                            want.set(s * (s > 0 ? Math.floor(at) : Math.ceil(at)), n);
                    }
                for (const r of E.ordersOf(me))
                    if (r.tag === "mm") {
                        if (want.get(r.s * r.p) === r.q)
                            want.delete(r.s * r.p);
                        else
                            E.cancel(r.id);
                    }
                for (const [p, n] of want)
                    E.limit(me, p > 0 ? 1 : -1, Math.abs(p), n, {
                        tag: "mm",
                        post: true
                    });
            }
        }
        happen(p) {
            var _a;
            const E = this.E;
            if (p.kind === "vol" || p.kind === "ctl") {
                Object.assign(E.d.ctl, p.ctl);
                this.say("ctl", p.text);
            }
            else if (p.kind === "event") {
                this.say("ctl", p.text);
                E.fire(p.ev, (_a = p.dir) !== null && _a !== void 0 ? _a : 0);
            }
            else {
                const why = E.command(p.cmd, p.dir);
                this.say("ctl", why ? `${p.text} did not happen: ${why}` : p.text);
            }
        }
        asleep(A) {
            const idle = this.step - Math.max(A.last, A.since);
            return idle >= 1200 ? `Your controls are locked: you have not traded for ${Math.floor(idle / 20)} market minutes. Make a trade to unlock them (at least one every 60 minutes).` : null;
        }
        when(steps) {
            const at = this.step + steps, inDay = at % this.W.steps;
            return at < this.dayNo * this.W.steps + this.daySteps ? this.P.clock(Math.floor(inDay / 20)) : "the next open";
        }
        units(v, a, b) {
            const k = this.W.parts;
            if (k === 1)
                return int(v, a, b);
            const x = num(v), u = Math.round((x !== null && x !== void 0 ? x : NaN) * k);
            return x != null && Math.abs(u - x * k) < 1e-6 && u >= a && u <= b ? u : null;
        }
        between(a, b) {
            const W = this.W;
            return `Enter ${W.n(a)} to ${W.lots(b)}${W.parts > 1 ? `, in steps of ${W.n(1)}` : ""}.`;
        }
        like(n) {
            var _a;
            return Math.round(scaled(n, this.s.conf.market, (_a = this.s.conf.fx) === null || _a === void 0 ? void 0 : _a.lot) * this.W.parts);
        }
        get mostLots() {
            var _a;
            return largestOrder(this.s.conf.market, (_a = this.s.conf.fx) === null || _a === void 0 ? void 0 : _a.lot) * this.W.parts;
        }
        req(w, m, now, still = false) {
            var _a;
            const s = this.s, a = String((_a = m === null || m === void 0 ? void 0 : m.a) !== null && _a !== void 0 ? _a : ""), A = s.accts[w.uid], inIt = !!A && !A.out;
            const rid = typeof (m === null || m === void 0 ? void 0 : m.rid) === "string" ? w.uid + ":" + m.rid.slice(0, 24) : "";
            if (rid) {
                const old = s.rids.find((x) => x[0] === rid);
                if (old)
                    return old[1];
            }
            const out = this.does(w, a, m, now, A, inIt, still);
            if (rid) {
                s.rids.push([rid, out]);
                if (s.rids.length > this.ridsKept)
                    s.rids.shift();
            }
            return out;
        }
        does(w, a, m, now, A, inIt, still) {
            var _a;
            const s = this.s;
            if (s.st === "ended")
                return no("This competition is over.");
            if (!still)
                this.tick(now);
            if (s.st === "ended")
                return no("This competition is over.");
            this.P.last = this.E.d.last;
            if ((this.real || s.conf.alone) && s.st === "live" && s.clock.until == null && now - s.clock.at > 2 * STEP_MS && ![
                "join",
                "end",
                "leave"
            ].includes(a))
                return no("The market is catching up with the time when nobody was here. Try again in a few seconds.");
            this.mark = (_a = s.on) !== null && _a !== void 0 ? _a : 0;
            try {
                return this.ask(w, a, m, now, A, inIt);
            }
            finally {
                this.mark = 1e400;
            }
        }
        ask(w, a, m, now, A, inIt) {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const s = this.s;
            if (a === "join")
                return this.join(w, m);
            if (MASTER.has(a)) {
                const x = w.admin ? m : this.asAdmin(inIt ? A : void 0, a, m);
                return typeof x === "string" ? no(x) : this.master(w, a, x, now);
            }
            if (!inIt)
                return no("You are not in this competition yet.");
            if (typeof m.dev === "string")
                A.dev = m.dev.slice(0, 40);
            if (a === "leave") {
                this.leave(A, "left");
                this.say("player", `${A.name} left.`);
                return {
                    ok: true,
                    msg: "You left the competition. Your result stays in the ranking."
                };
            }
            if (a === "askRole") {
                if (!isRole(m.role))
                    return no("Unknown role.");
                if (m.role === A.role)
                    return no(`You already are ${an(A.role)}.`);
                A.want = m.role;
                A.ver++;
                return {
                    ok: true,
                    msg: `Asked for ${ROLES[m.role].name}. The Master decides.`
                };
            }
            if (a === "seen")
                return { ok: true };
            if (a === "cancel")
                return this.cancel(A, (_a = int(m.id, 1, 1e9)) !== null && _a !== void 0 ? _a : 0);
            if (a === "cancelAll")
                return this.barred(A) ? no(this.barred(A)) : this.cancelAll(A, m.side === 1 || m.side === -1 ? m.side : null);
            if (a === "adv" && ["pause", "cancel"].includes(m.op))
                return this.advanced(A, m);
            if (a === "ord" && m.op === "pause")
                return this.single(A, m);
            if (s.st === "lobby")
                return no("The competition has not started yet.");
            if (a === "exits")
                return this.setExits(A, String((_b = m.key) !== null && _b !== void 0 ? _b : ""), m);
            if (a === "move")
                return this.move(A, (_c = int(m.id, 1, 1e9)) !== null && _c !== void 0 ? _c : 0, m);
            if (s.st === "paused")
                return no("The market is closed. Orders are possible again when it opens.");
            if (!this.open)
                return no("The market is closed. It opens again in a moment.");
            if (A.shut)
                return no("Your positions are being closed. Try again in a moment.");
            if (a === "order")
                return this.order(A, (_d = m.o) !== null && _d !== void 0 ? _d : {});
            if (a === "exit")
                return this.exit(A, String((_e = m.key) !== null && _e !== void 0 ? _e : ""), m.lots == null ? void 0 : (_f = this.units(m.lots, 1, 1e8)) !== null && _f !== void 0 ? _f : 0);
            if (a === "exitAll")
                return this.exitAll(A, m.cancel !== false);
            if (a === "adv")
                return this.advanced(A, m);
            if (a === "ord")
                return this.single(A, m);
            if (a === "reverse")
                return this.reverse(A);
            if (a === "trail")
                return this.trailing(A, String((_g = m.key) !== null && _g !== void 0 ? _g : ""), m.dist == null ? null : (_h = int(m.dist, 1, 2e3)) !== null && _h !== void 0 ? _h : 0);
            if (a === "tool")
                return this.tool(A, m);
            return no("Unknown request.");
        }
        join(w, m) {
            var _a;
            const s = this.s, A = s.accts[w.uid];
            if (A && !A.out)
                return no("You are already in this competition.");
            const role = isRole(m.role) ? m.role : "retail", code = String((_a = m.code) !== null && _a !== void 0 ? _a : "").trim().toUpperCase();
            if (code) {
                if (!s.conf.codeOn || code !== s.conf.code)
                    return no("This code is not valid for this competition.");
                if ((A === null || A === void 0 ? void 0 : A.out) === "removed")
                    return no("The Master removed you from this competition. Ask to join instead.");
                if (A) {
                    this.back(A);
                    return {
                        ok: true,
                        msg: `Welcome back: ${ROLES[A.role].name}, your account goes on where you left it.`
                    };
                }
                this.enter(w, "retail", s.conf.caps.retail);
                if (role !== "retail")
                    s.accts[w.uid].want = role;
                return {
                    ok: true,
                    msg: `You are in: ${ROLES.retail.name} with ${inr(s.conf.caps.retail)}.${role !== "retail" ? ` Your request for ${ROLES[role].name} is with the Master.` : ""}`
                };
            }
            if (!s.conf.ask)
                return no("This competition is open with an invitation code only.");
            s.asks[w.uid] = Object.assign({ uid: w.uid, name: w.name, lid: w.lid, role, at: this.step }, A ? { was: r2(((A.cap + A.real - A.ch - A.base) / A.cap - 1) * 100) } : {});
            return {
                ok: true,
                msg: "Your request is with the Master. You are in as soon as it is approved."
            };
        }
        enter(w, role, cap, by = "") {
            const s = this.s;
            let A = s.accts[w.uid];
            delete s.asks[w.uid];
            if (!A) {
                A = s.accts[w.uid] = {
                    uid: w.uid,
                    name: w.name,
                    lid: w.lid,
                    role,
                    cap,
                    base: 0,
                    gone: 0,
                    pos: {},
                    orders: [],
                    closed: [],
                    trades: [],
                    real: 0,
                    ch: 0,
                    nid: 1,
                    cid: 1,
                    pn: 0,
                    ver: 1,
                    joined: this.step,
                    since: this.step,
                    last: this.step,
                    n: 0,
                    n0: 0,
                    tool: {},
                    note: null
                };
                s.issued += cap;
                this.say("player", `${A.name} joined.`, `${A.name} joined as ${an(role)}${by}.`);
                s.bv++;
                return A;
            }
            const wasOut = !!A.out, old = A.cap + A.real - A.ch - A.base;
            if (!wasOut) {
                A.gone += old - A.cap;
                s.issued += cap - old;
            }
            else
                s.issued += cap;
            A.base = A.real - A.ch;
            A.cap = cap;
            A.role = role;
            A.since = this.step;
            A.last = this.step;
            A.n0 = A.n;
            A.tool = {};
            delete A.adv;
            delete A.wind;
            delete A.win;
            delete A.fast;
            delete A.out;
            delete A.want;
            A.shut = false;
            A.ver++;
            this.say("player", wasOut ? `${A.name} is back.` : "", wasOut ? `${A.name} is back as ${an(role)}${by}.` : `${A.name} is now ${an(role)}${by}.`);
            s.bv++;
            return A;
        }
        back(A) {
            const eq = A.cap + A.real - A.ch - A.base;
            delete A.out;
            delete this.s.asks[A.uid];
            this.s.issued += eq;
            A.gone -= eq - A.cap;
            A.last = this.step;
            A.ver++;
            this.say("player", `${A.name} is back.`);
            this.s.bv++;
        }
        leave(A, how) {
            const why = how === "left" ? "Left the competition" : "Removed";
            if (this.open)
                this.closeAll(A, why);
            else
                this.squareAtLast(A, why);
            if (Object.keys(A.pos).length)
                this.squareAtLast(A, why);
            const eq = A.cap + A.real - A.ch - A.base;
            A.gone += eq - A.cap;
            this.s.issued -= eq;
            A.out = how;
            A.shut = false;
            delete A.want;
            delete A.adm;
            A.ver++;
            this.s.bv++;
        }
        squareAtLast(A, why) {
            A.orders = [];
            this.stopTools(A, why);
            this.tidy(A);
            const L = this.E.d.last;
            for (const k of Object.keys(A.pos)) {
                const p = A.pos[k];
                if (!p)
                    continue;
                const side = -Math.sign(p.q), qty = Math.abs(p.q);
                if (p.inst.type === "FUT") {
                    const n = side * qty / this.s.conf.lot, me = this.E.d.P[own(A.uid)], om = this.E.d.P[this.W.def.options ? "om" : "mm"];
                    me[0] += n;
                    me[1] -= n * L;
                    om[0] -= n;
                    om[1] += n * L;
                    this.book(A, p.inst, side, qty, L, why);
                }
                else {
                    const v = this.P.T(p.inst.exp) <= 0 ? settledValue(p.inst, this.P.ends(p.inst.exp), L) : this.quoteOf(p.inst).mid;
                    this.O.hand("om", p.inst, -side, qty / this.s.conf.lot, v);
                    this.book(A, p.inst, side, qty, v, why);
                }
            }
        }
        follow1st(now) {
            const c = this.s.clock, first = openMs(this.W.def, this.W.date(0)), x = sessionAt(this.W.def, now);
            c.speed = 1;
            c.at = first;
            if (now < first)
                c.until = first;
            return {
                ok: true,
                msg: x.open > now ? `It follows the real ${this.W.name} market. It opens on ${this.opening(x)}.` : `It follows the real ${this.W.name} market, which is open now.`
            };
        }
        opening(x) {
            return `${dayLabel(x.day)} at ${this.P.clock(0)} (${this.W.def.zone.split("/").pop().replace("_", " ")} time)`;
        }
        setTime(real, now) {
            const s = this.s, c = s.clock, name = this.W.name;
            if (s.conf.hours === "real" === real)
                return {
                    ok: true,
                    msg: "Saved."
                };
            if (!real) {
                delete s.conf.hours;
                delete c.own;
                if (s.st === "live" && c.until != null)
                    c.until = Math.min(c.until, now + s.conf.breakMs);
                if (s.st === "lobby")
                    return {
                        ok: true,
                        msg: "Forward time: you open the market when you want."
                    };
                this.say("comp", `The Master chose Forward time: the market stays open, and the next market day follows ${s.conf.breakMs ? "one minute after the close" : "at once"}.`);
                return {
                    ok: true,
                    msg: "Forward time: the market stays open."
                };
            }
            s.conf.hours = "real";
            if (s.st === "lobby")
                return {
                    ok: true,
                    msg: `Real time: once you open it, it follows the real ${name} market.`
                };
            if (c.until == null) {
                c.own = true;
                this.say("comp", `The Master chose Real time: when this market day is over, the market opens and closes with the real ${name} market.`);
                return {
                    ok: true,
                    msg: `Real time: this market day goes on to its close, then it follows the real ${name} market.`
                };
            }
            s.st = "live";
            c.at = now;
            const x = this.waitReal(now), on = this.opening(x);
            this.say("comp", `The Master chose Real time: the market opens and closes with the real ${name} market, next on ${on}.`);
            return {
                ok: true,
                msg: `Real time: it opens with the real ${name} market on ${on}.`
            };
        }
        asAdmin(A, a, m) {
            var _a, _b, _c, _d, _e, _f;
            const can = A === null || A === void 0 ? void 0 : A.adm;
            if (!A || !(can === null || can === void 0 ? void 0 : can.length))
                return "Only the Master can do that.";
            const uid = String((_a = m.uid) !== null && _a !== void 0 ? _a : ""), mine = uid === A.uid, B = this.s.accts[uid];
            const need = (c) => can.includes(c) ? null : `The Master did not give you this control: ${CONTROLS[c].name.toLowerCase()}.`;
            switch (a) {
                case "speed": return (_b = need("speed")) !== null && _b !== void 0 ? _b : { x: m.x };
                case "start":
                case "pause":
                case "resume": return (_c = need("open")) !== null && _c !== void 0 ? _c : (this.real && a !== "start" ? "This competition follows the real market: it opens and closes by itself." : {});
                case "assign": {
                    if (!mine)
                        return "You can change your own role only.";
                    const bad = need("role");
                    if (bad)
                        return bad;
                    if (A.wind)
                        return this.barred(A);
                    if (!isRole(m.role))
                        return "Choose a role.";
                    if (m.role === A.role)
                        return `You already are ${an(A.role)}.`;
                    return Object.keys(A.pos).length && !this.open ? "Your positions can only be closed while the market is open. Change your role then." : {
                        uid,
                        role: m.role
                    };
                }
                case "approve":
                case "reject": {
                    const bad = need("let");
                    if (bad)
                        return bad;
                    if (mine)
                        return can.includes("role") ? "Your own role: change it above." : "Your own request is for the Master to answer.";
                    const ask = (_e = (_d = this.s.asks[uid]) === null || _d === void 0 ? void 0 : _d.role) !== null && _e !== void 0 ? _e : (B && !B.out ? B.want : void 0);
                    if (!ask)
                        return "That request no longer exists.";
                    return a === "reject" ? { uid } : m.role === ask || m.role === "retail" && this.s.asks[uid] ? {
                        uid,
                        role: m.role
                    } : "You can give the role that was asked for, or let the player in as a Retail trader.";
                }
                case "remove": return (_f = need("remove")) !== null && _f !== void 0 ? _f : (mine ? "To go yourself, leave the competition." : (B === null || B === void 0 ? void 0 : B.adm) ? "Another admin can only be removed by the Master." : { uid });
            }
            return "Only the Master can do that.";
        }
        master(w, a, m, now) {
            var _a, _b, _c, _d, _e, _f;
            const s = this.s, c = s.clock, A = s.accts[String((_a = m.uid) !== null && _a !== void 0 ? _a : "")], me = w.admin ? null : s.accts[w.uid].name, by = me ? ` by ${me}` : "";
            const capOf = (role) => {
                const v = m.cap == null || m.cap === "" ? s.conf.caps[role] : num(m.cap);
                return v != null && v >= 1e4 && v <= mostCapital(s.conf.market) ? v : null;
            };
            switch (a) {
                case "start":
                    if (s.st !== "lobby")
                        return no("It has already started.");
                    s.st = "live";
                    c.at = now;
                    c.until = null;
                    this.say("comp", `${s.conf.name} started. Good luck!`);
                    if (this.real)
                        return this.follow1st(now);
                    return {
                        ok: true,
                        msg: this.W.inr ? "Started." : `The market is open for everybody. Day 1 begins at ${this.P.clock(0)}.`
                    };
                case "pause":
                    if (s.st !== "live")
                        return no("It is not running.");
                    if (this.real)
                        return no(FOLLOWS);
                    s.st = "paused";
                    c.at = now - c.at;
                    if (c.until != null)
                        c.until -= now;
                    this.say("comp", me ? `${me} closed the market.` : "The Master paused the competition.");
                    return {
                        ok: true,
                        msg: "Paused."
                    };
                case "resume":
                    if (s.st !== "paused")
                        return no("It is not paused.");
                    s.st = "live";
                    c.at = now - Math.max(0, Math.min(STEP_MS, c.at));
                    if (c.until != null)
                        c.until += now;
                    this.say("comp", me ? `${me} opened the market again.` : "The competition goes on.");
                    return {
                        ok: true,
                        msg: "Running again."
                    };
                case "speed": {
                    if (this.real)
                        return no("This competition follows the real market: it always runs at 1x.");
                    const x = Number(m.x);
                    if (!SPEEDS.includes(x))
                        return no("Choose 1x, 2x, 5x or 10x.");
                    if (x === c.speed)
                        return { ok: true };
                    if (s.st === "live" && c.until == null)
                        c.at = now - (now - c.at) * c.speed / x;
                    else if (s.st === "paused" && c.until == null)
                        c.at = c.at * c.speed / x;
                    c.speed = x;
                    this.say("comp", `${me ? `${me} set the speed to ${x}x` : `Speed is ${x}x now`}: one market day takes ${daysTake(x, this.W.DAY)}.`);
                    return {
                        ok: true,
                        msg: `Speed ${x}x.`
                    };
                }
                case "end":
                    this.finish(now, "The Master ended the competition.");
                    return {
                        ok: true,
                        msg: "The competition is over. The results are saved."
                    };
                case "approve":
                case "assign": {
                    const role = isRole(m.role) ? m.role : null;
                    if (!role)
                        return no("Choose a role.");
                    const cap = capOf(role);
                    if (cap == null)
                        return no(`Capital must be between ₹10,000 and ₹${(mostCapital(s.conf.market) / 1e7).toLocaleString("en-IN")} crore.`);
                    if ((A === null || A === void 0 ? void 0 : A.out) && A.role === role && (m.cap == null || m.cap === "")) {
                        this.back(A);
                        return {
                            ok: true,
                            msg: `${A.name} is back with the same account.`
                        };
                    }
                    const who = (_b = s.asks[String(m.uid)]) !== null && _b !== void 0 ? _b : (A ? {
                        uid: A.uid,
                        name: A.name,
                        lid: A.lid
                    } : m.name && m.uid ? {
                        uid: String(m.uid),
                        name: String(m.name).slice(0, 24),
                        lid: String((_c = m.lid) !== null && _c !== void 0 ? _c : "")
                    } : null);
                    if (!who)
                        return no("That request no longer exists.");
                    if (A && !A.out && role === "retail" && A.role !== "retail" && Object.keys(A.pos).length && !(me && w.uid === A.uid)) {
                        this.stopTools(A, "The Master took your role back.");
                        A.orders = A.orders.filter((o) => o.exit);
                        this.tidy(A);
                        A.wind = { cap };
                        delete A.want;
                        this.tell(A, this.barred(A));
                        this.say("player", "", `The role of ${A.name} was taken back; open positions stay.`);
                        s.bv++;
                        return {
                            ok: true,
                            msg: `${A.name} has no role any more. Open positions stay; when they are closed, the Retail account starts with ${inr(cap)}.`
                        };
                    }
                    if (A && !A.out) {
                        if (this.open)
                            this.closeAll(A, "Role changed");
                        if (Object.keys(A.pos).length || A.orders.length)
                            this.squareAtLast(A, "Role changed");
                        this.stopTools(A, "Role changed");
                        A.shut = false;
                    }
                    this.enter(who, role, cap, me ? who.uid === w.uid ? ", by own choice as an admin" : `, let in${by}` : "");
                    return {
                        ok: true,
                        msg: `${who.uid === w.uid && me ? "You are" : who.name + " is"} ${an(role)} with ${inr(cap)}.`
                    };
                }
                case "reject": {
                    const ask = s.asks[String(m.uid)];
                    if (ask) {
                        delete s.asks[ask.uid];
                        return {
                            ok: true,
                            msg: `${ask.name}'s request was turned down.`
                        };
                    }
                    if (A === null || A === void 0 ? void 0 : A.want) {
                        delete A.want;
                        this.tell(A, `${me !== null && me !== void 0 ? me : "The Master"} turned down your request for another role.`);
                        return {
                            ok: true,
                            msg: `${A.name} keeps the role ${ROLES[A.role].name}.`
                        };
                    }
                    return no("That request no longer exists.");
                }
                case "remove":
                    if (!A || A.out)
                        return no("That player is not in the competition.");
                    this.leave(A, "removed");
                    this.say("player", `${A.name} was removed by ${me !== null && me !== void 0 ? me : "the Master"}.`);
                    return {
                        ok: true,
                        msg: `${A.name} was removed.`
                    };
                case "admin": {
                    if (!A || A.out)
                        return no("That player is not in the competition.");
                    const can = CONTROL_LIST.filter((x) => Array.isArray(m.can) && m.can.includes(x)), had = (_d = A.adm) !== null && _d !== void 0 ? _d : [];
                    if (can.join() === had.join())
                        return {
                            ok: true,
                            msg: "Saved."
                        };
                    const words = can.map((x) => CONTROLS[x].name.toLowerCase()).join(", ");
                    if (can.length)
                        A.adm = can;
                    else
                        delete A.adm;
                    s.bv++;
                    this.tell(A, can.length ? `The Master ${had.length ? "changed your controls" : "made you an admin"}: ${words}.` : "The Master took your admin controls back.", !can.length);
                    if (!!can.length !== !!had.length)
                        this.say("comp", can.length ? `${A.name} is an admin of this competition now.` : `${A.name} is not an admin any more.`);
                    return {
                        ok: true,
                        msg: can.length ? `${A.name} is an admin: ${words}.` : `${A.name} is not an admin any more.`
                    };
                }
                case "conf": {
                    const n = m.name == null ? null : String(m.name).replace(/[\u0000-\u001f<>]/g, "").trim();
                    if (n != null) {
                        if (n.length < 2 || n.length > 40)
                            return no("The name needs 2 to 40 characters.");
                        s.conf.name = n;
                    }
                    if (typeof m.ask === "boolean")
                        s.conf.ask = m.ask;
                    if (typeof m.codeOn === "boolean")
                        s.conf.codeOn = m.codeOn;
                    if (typeof m.code === "string" && /^[A-Z0-9-]{4,20}$/.test(m.code))
                        s.conf.code = m.code;
                    if (m.days != null) {
                        const d = int(m.days, 0, 250);
                        if (d == null)
                            return no("0 to 250 market days.");
                        if (d > 0 && d <= this.s.days.length)
                            return no(`${this.s.days.length} days are already over.`);
                        s.conf.days = d;
                    }
                    if (m.range != null) {
                        const r = int(m.range, 1, 100);
                        if (r == null)
                            return no("The range of a market order: 1 to 100 points.");
                        s.conf.range = r;
                    }
                    if (!this.W.inr && (m.rates !== void 0 || m.vol !== void 0))
                        return no(`${this.W.name} has a commission and a number of contracts a day instead.`);
                    if (m.fx !== void 0) {
                        const bad = this.setFx(m.fx);
                        if (bad)
                            return no(bad);
                    }
                    if (m.rates !== void 0) {
                        const r = m.rates === null ? NSE_RATES : readRates(m.rates);
                        if (!r)
                            return no("A charge is not a number in its range.");
                        const now0 = this.rates;
                        if (!sameRates(r, now0)) {
                            if (sameRates(r, NSE_RATES))
                                delete s.conf.rates;
                            else
                                s.conf.rates = r;
                            this.say("comp", r.off ? "The Master switched charges off. Trades from now on cost nothing beside their price." : now0.off ? "The Master switched charges on again." : "The Master changed the charges. They count for trades from now on.");
                        }
                    }
                    if (m.vol !== void 0) {
                        const f = m.vol === null ? this.usual.fut : num((_e = m.vol) === null || _e === void 0 ? void 0 : _e.fut), o = m.vol === null ? this.usual.opt : num((_f = m.vol) === null || _f === void 0 ? void 0 : _f.opt);
                        if (f == null || o == null || f < 500 || f > TURNOVER_MOST.fut || o < 1e3 || o > TURNOVER_MOST.opt)
                            return no(`Traded value a day: futures ₹500 to ${TURNOVER_MOST.fut.toLocaleString("en-IN")} crore, options ₹1,000 to ${TURNOVER_MOST.opt.toLocaleString("en-IN")} crore.`);
                        if (f !== this.vol.fut || o !== this.vol.opt) {
                            if (f === this.usual.fut && o === this.usual.opt)
                                delete s.conf.vol;
                            else
                                s.conf.vol = {
                                    fut: Math.round(f),
                                    opt: Math.round(o)
                                };
                            this.resize();
                            this.say("comp", `The Master set the size of the market: about ${inr(this.vol.fut)} crore a day in futures and ${inr(this.vol.opt)} crore in options.`);
                        }
                    }
                    if (typeof m.alone === "boolean" && m.alone !== !!s.conf.alone) {
                        if (m.alone)
                            s.conf.alone = true;
                        else
                            delete s.conf.alone;
                        if (s.st !== "lobby")
                            this.say("comp", m.alone ? `From now on the market also goes on while nobody is connected, for up to 5 market days.` : "From now on the market waits again while nobody is connected.");
                    }
                    if (typeof m.timer === "boolean") {
                        s.conf.breakMs = m.timer ? BREAK_MS : 0;
                        if (!m.timer && s.clock.until != null && s.st === "live" && !this.real)
                            s.clock.until = Math.min(s.clock.until, now);
                    }
                    return m.hours === "real" || m.hours === "own" ? this.setTime(m.hours === "real", now) : {
                        ok: true,
                        msg: "Saved."
                    };
                }
            }
            return no("Unknown request.");
        }
        setFx(m) {
            const f = this.s.conf.fx;
            if (!f)
                return "This market has no such settings.";
            const L = fxLimits(this.W.def), was = Object.assign({}, f);
            for (const k of ["fee", "volume"])
                if ((m === null || m === void 0 ? void 0 : m[k]) != null) {
                    const v = num(m[k]), [a, b] = L[k];
                    if (v == null || v < a || v > b)
                        return k === "fee" ? `The commission of one lot: $${a} to $${b}.` : `Contracts a day: ${a.toLocaleString("en-IN")} to ${b.toLocaleString("en-IN")}.`;
                    f[k] = k === "fee" ? r2(v) : Math.round(v);
                }
            if (f.fee !== was.fee) {
                this.W.fee = f.fee * f.rate / this.W.parts;
                this.say("comp", f.fee ? `The commission is $${f.fee} for one lot and one side from now on.` : "There is no commission from now on.");
            }
            if (f.volume !== was.volume) {
                this.resize();
                this.say("comp", `The Master set the size of the market: about ${f.volume.toLocaleString("en-IN")} contracts a day.`);
            }
            return null;
        }
        finish(now, text) {
            const s = this.s;
            s.st = "ended";
            s.clock.until = null;
            s.endedAt = now;
            s.plan = [];
            for (const A of Object.values(s.accts))
                if (!A.out) {
                    this.squareAtLast(A, "Competition ended");
                    this.even(A);
                }
            s.asks = {};
            s.results = this.rows();
            s.bv++;
            const win = (g) => {
                const r = s.results.find((x) => x.group === g && x.rank === 1 && x.n > 0);
                return r ? `${r.name} ${r.ret > 0 ? "+" : r.ret < 0 ? "−" : ""}${Math.abs(r.ret).toFixed(2)}% (${GROUPS[g]})` : "";
            }, w = [
                "retail",
                "inst",
                "control"
            ].map(win).filter(Boolean).join(" · ");
            this.say("comp", text + (w ? ` Best: ${w}.` : ""));
        }
        contract(x) {
            if ((x === null || x === void 0 ? void 0 : x.type) === "FUT")
                return { type: "FUT" };
            if (!this.W.def.options || (x === null || x === void 0 ? void 0 : x.type) !== "CE" && (x === null || x === void 0 ? void 0 : x.type) !== "PE")
                return "Unknown contract.";
            const K = Number(x.K), exp = Number(x.exp), last = this.E.d.last;
            if (!(K > 0) || K % 50 !== 0 || Math.abs(K - last) > 3e3)
                return "This strike cannot be traded now.";
            if (!this.P.expiries().some((e) => e.d === exp) || this.P.T(exp) <= 0)
                return "This expiry is over. Choose another one.";
            return {
                type: x.type,
                K,
                exp
            };
        }
        order(A, x) {
            var _a, _b, _c, _d, _e, _f, _g;
            const inst = this.contract(x.inst);
            if (typeof inst === "string")
                return no(inst);
            const side = x.side === 1 || x.side === -1 ? x.side : null;
            if (!side)
                return no("Choose Buy or Sell.");
            const lots = this.units(x.lots, 1, this.mostLots);
            if (lots == null)
                return no(this.W.inr ? `Enter 1 to ${MAX_ORDER_LOTS} lots.` : this.between(1, this.mostLots));
            const type = x.type;
            if (type !== "MKT" && type !== "LMT" && type !== "SL")
                return no("Unknown order type.");
            if (((_b = (_a = A.tool.lab) === null || _a === void 0 ? void 0 : _a.quiet) !== null && _b !== void 0 ? _b : 0) > this.step)
                return no("You started a market event: you can trade again 1 minute after it.");
            if (A.wind) {
                const had = (_d = (_c = A.pos[keyOf(inst)]) === null || _c === void 0 ? void 0 : _c.q) !== null && _d !== void 0 ? _d : 0;
                if (Math.sign(had) !== -side || lots * this.s.conf.lot > Math.abs(had))
                    return no(this.barred(A));
            }
            const worst = x.worst == null ? null : num(x.worst);
            if (worst != null && (type !== "MKT" || !(worst > 0)))
                return no("The worst price belongs to a market order: enter a price above 0.");
            if (worst != null && this.barred(A))
                return no(this.barred(A));
            if (A.orders.length >= MOST.orders)
                return no(`At most ${MOST.orders} orders can wait at the same time.`);
            const lot = this.s.conf.lot, fut = inst.type === "FUT", q = this.quoteOf(inst), px = num(x.px), trig = num(x.trig), opt = (v) => {
                const y = num(v);
                return y != null && y > 0 ? y : null;
            };
            if (type === "LMT" && !(px > 0))
                return no("Enter a limit price.");
            if (type === "SL") {
                if (!(trig > 0))
                    return no("Enter a trigger price.");
                if (side > 0 ? trig <= q.ltp : trig >= q.ltp)
                    return no(side > 0 ? "A buy stop order needs a trigger above the LTP." : "A sell stop order needs a trigger below the LTP.");
            }
            if (fut && (type === "LMT" && Math.abs(px / q.ltp - 1) > .1 || type === "SL" && Math.abs(trig / q.ltp - 1) > .1))
                return no("The price is more than 10% away from the market.");
            let ref = type === "LMT" ? px : type === "SL" ? trig : side > 0 ? q.ask : q.bid;
            const qty = lots * lot;
            if (type === "MKT") {
                const at = inst.type === "FUT" ? this.E.estimate(side, Math.min(lots, this.like(300))) : this.O.estimate(inst, side, lots);
                if (at != null)
                    ref = at;
            }
            const bad = (_e = this.poor(A, inst, side, qty, ref)) !== null && _e !== void 0 ? _e : this.tooMany(A, inst, side, lots);
            if (bad)
                return no(bad);
            if (fut) {
                const wait = this.waiting(A, side);
                if (wait) {
                    const b2 = (_f = this.poor(A, inst, side, qty + wait * lot, ref)) !== null && _f !== void 0 ? _f : this.tooMany(A, inst, side, lots + wait);
                    if (b2)
                        return no(`Together with your waiting orders: ${b2}`);
                }
            }
            const o = Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ id: A.nid, inst,
                side,
                qty,
                lots,
                type }, type === "LMT" ? { px: fut ? Math.round(px) : r2(px) } : {}), type === "SL" ? { trig } : {}), worst != null ? { worst: fut ? Math.round(worst) : r2(worst) } : {}), fut && type === "MKT" && x.from != null && Math.abs(num(x.from) / q.ltp - 1) < .01 ? { from: num(x.from) } : {}), { tgt: opt(x.tgt), sl: opt(x.sl), ulTP: opt(x.ulTP), ulSL: opt(x.ulSL), t: this.P.stamp(), src: String((_g = x.src) !== null && _g !== void 0 ? _g : "").slice(0, 40) });
            const wrong = this.badExits(o, ref, q.delta);
            if (wrong)
                return no(wrong);
            A.nid++;
            A.ver++;
            if (type === "MKT" || fut && type === "LMT" && this.roles[A.role].burst != null && this.E.lotsTo(side, o.px) > 0) {
                if (type === "LMT")
                    o.hot = 1;
                this.go(A, o);
                return this.said(A, o);
            }
            A.orders.push(o);
            this.s.look = 1;
            if (fut && type === "LMT") {
                this.rest(A, o);
                this.settle();
            }
            return {
                ok: true,
                id: o.id,
                msg: A.orders.includes(o) ? "Order placed." : "Order filled."
            };
        }
        said(A, o) {
            var _a, _b, _c, _d, _e, _f;
            const all = (_a = o.all) !== null && _a !== void 0 ? _a : o.lots, done = (_b = o.done) !== null && _b !== void 0 ? _b : 0, on = A.orders.includes(o), avg = done ? p2(o.val / done) : "";
            if (done >= all)
                return {
                    ok: true,
                    id: o.id,
                    msg: `Filled at ${avg}.`
                };
            if (!on)
                return done ? {
                    ok: true,
                    id: o.id,
                    msg: `${this.W.n(done)} of ${this.W.lots(all)} filled at ${avg}. ${(_d = (_c = A.note) === null || _c === void 0 ? void 0 : _c.text.split(". ").slice(1).join(". ")) !== null && _d !== void 0 ? _d : ""}`.trim()
                } : no((_f = (_e = A.note) === null || _e === void 0 ? void 0 : _e.text) !== null && _f !== void 0 ? _f : "The order was cancelled.");
            return {
                ok: true,
                id: o.id,
                msg: done ? `${this.W.n(done)} of ${this.W.lots(all)} filled at ${avg} so far. The rest follows.` : o.worst != null ? `Order sent. It waits: the price is beyond your worst price (${o.inst.type === "FUT" ? fmt(o.worst) : p2(o.worst)}).` : "Order sent. It fills as soon as somebody takes the other side."
            };
        }
        badExits(o, ref, delta) {
            var _a, _b;
            const S = this.E.d.last, up = o.side * (delta || 1) > 0, fut = o.inst.type === "FUT", tp = fut ? (_a = o.tgt) !== null && _a !== void 0 ? _a : o.ulTP : o.tgt, sl = fut ? (_b = o.sl) !== null && _b !== void 0 ? _b : o.ulSL : o.sl;
            if (tp && (o.side > 0 ? tp <= ref : tp >= ref))
                return `The target must be ${o.side > 0 ? "above" : "below"} the entry (${ref.toFixed(2)}).`;
            if (sl && (o.side > 0 ? sl >= ref : sl <= ref))
                return `The stop must be ${o.side > 0 ? "below" : "above"} the entry (${ref.toFixed(2)}).`;
            if (!fut && o.ulTP && (up ? o.ulTP <= S : o.ulTP >= S))
                return `This trade gains when NIFTY ${up ? "rises" : "falls"}: the NIFTY target must be ${up ? "above" : "below"} ${fmt(S)}.`;
            if (!fut && o.ulSL && (up ? o.ulSL >= S : o.ulSL <= S))
                return `The NIFTY stop must be ${up ? "below" : "above"} ${fmt(S)}.`;
            return null;
        }
        cancel(A, id) {
            var _a;
            const o = A.orders.find((x) => x.id === id);
            if (!o)
                return no("That order no longer exists.");
            A.orders = A.orders.filter((x) => x !== o);
            this.tidy(A);
            if (o.adv)
                this.recount(A);
            A.ver++;
            return {
                ok: true,
                msg: taking(o) && o.done ? `The rest is cancelled: ${this.W.n(o.done)} of ${this.W.lots((_a = o.all) !== null && _a !== void 0 ? _a : o.done)} ${o.exit ? "closed" : "filled"}.` : o.exit && taking(o) ? "Exit stopped." : o.exit ? isTarget(o) ? "Target removed." : "Stop removed." : "Cancelled."
            };
        }
        exit(A, key, part) {
            var _a, _b, _c;
            const p = A.pos[key];
            if (!p)
                return no("That position is already closed.");
            if (((_b = (_a = A.tool.lab) === null || _a === void 0 ? void 0 : _a.quiet) !== null && _b !== void 0 ? _b : 0) > this.step)
                return no("You started a market event: you can trade again 1 minute after it.");
            const lot = this.s.conf.lot, all = Math.abs(p.q) / lot, lots = part == null ? all : part, side = -Math.sign(p.q);
            if (lots < 1 || lots > all)
                return no(this.W.inr ? `Enter 1 to ${all} lots: that is what you hold.` : `Enter ${this.W.n(1)} to ${this.W.lots(all)}: that is what you hold.`);
            if (p.inst.type === "FUT" && lots >= all)
                this.quiet(A, "You closed the position.");
            if (lots >= all) {
                for (const o of A.orders.slice())
                    if (!o.exit && taking(o) && keyOf(o.inst) === key)
                        this.end(A, o);
            }
            const old = A.orders.find((o) => o.exit && o.type === "MKT" && keyOf(o.inst) === key);
            if (old) {
                old.all = ((_c = old.done) !== null && _c !== void 0 ? _c : 0) + lots;
                old.lots = lots;
                old.qty = lots * lot;
                A.ver++;
                this.fillUp(A, old);
                return this.left(A, old, lots, all);
            }
            const o = {
                id: A.nid++,
                inst: p.inst,
                side,
                qty: lots * lot,
                lots,
                type: "MKT",
                exit: true,
                why: "Manual exit",
                t: this.P.stamp()
            };
            this.go(A, o);
            return this.left(A, o, lots, all);
        }
        quiet(A, why) {
            var _a;
            const names = [], q = A.tool.mm;
            if (q === null || q === void 0 ? void 0 : q.on) {
                q.on = false;
                q.why = why;
                names.push("Quotes");
                for (const r of this.E.ordersOf(own(A.uid)))
                    if (r.tag === "mm")
                        this.E.cancel(r.id);
            }
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (live(x)) {
                    x.st = "off";
                    x.why = why;
                    this.clear(A, x);
                    names.push(advName(x));
                }
            if (names.length) {
                this.shelf(A);
                this.tell(A, `Stopped: ${names.join(", ")}. ${why}`, false);
            }
        }
        left(A, o, lots, all) {
            var _a, _b;
            return !A.orders.includes(o) ? {
                ok: true,
                msg: lots >= all ? "Closed at market." : `${this.W.lots(lots)} closed at market.`
            } : {
                ok: true,
                id: o.id,
                msg: `Exiting: ${this.W.n((_a = o.done) !== null && _a !== void 0 ? _a : 0)} of ${this.W.lots((_b = o.all) !== null && _b !== void 0 ? _b : lots)} closed. The rest follows.`
            };
        }
        exitAll(A, cancel) {
            const k = Object.keys(A.pos);
            if (cancel) {
                for (const o of A.orders.slice())
                    if (!o.exit) {
                        if (taking(o))
                            this.end(A, o);
                        else
                            A.orders = A.orders.filter((x) => x !== o);
                    }
                this.quiet(A, "Cancelled by you.");
                this.tidy(A);
                A.ver++;
            }
            if (!k.length)
                return cancel ? {
                    ok: true,
                    msg: "All waiting orders are cancelled."
                } : no("You have no open position.");
            let bad = null;
            for (const x of k) {
                const r = this.exit(A, x);
                if (!r.ok)
                    bad = r;
            }
            const left = Object.keys(A.pos).length;
            return bad !== null && bad !== void 0 ? bad : {
                ok: true,
                msg: left ? `Closing ${left} position${left === 1 ? "" : "s"}. The rest follows.` : "All positions closed at market."
            };
        }
        barred(A) {
            if (A.wind)
                return `The Master took your role back. You can close your open positions; then your Retail account starts with ${inr(A.wind.cap)}.`;
            return this.roles[A.role].tools.includes("adv") ? null : `${an(A.role, true)} does not have advanced orders.`;
        }
        advanced(A, m) {
            var _a, _b, _c;
            const bar = this.barred(A), op = String((_a = m.op) !== null && _a !== void 0 ? _a : "new");
            if (bar)
                return no(bar);
            if (op === "new")
                return this.newAdv(A, m);
            const x = (_b = A.adv) === null || _b === void 0 ? void 0 : _b.find((y) => y.id === Number(m.id) && live(y));
            if (!x)
                return no("That order is over already.");
            const name = advName(x), kids = () => A.orders.filter((o) => o.adv === x.id);
            if (op === "cancel") {
                x.st = "off";
                x.why = "Cancelled by you.";
                this.clear(A, x);
                this.shelf(A);
                return {
                    ok: true,
                    msg: `${name} cancelled: ${this.W.n(x.done)} of ${this.W.lots(x.lots)} done.`
                };
            }
            if (op === "pause") {
                if (x.st === "paused")
                    return no("It is paused already.");
                x.st = "paused";
                x.why = "";
                x.at = this.step;
                x.vp = this.dayVol();
                for (const o of kids())
                    o.off = 1;
                this.tidy(A);
                A.ver++;
                return {
                    ok: true,
                    msg: `${name} paused: nothing of it stands in the book.`
                };
            }
            if (op === "resume") {
                if (x.st !== "paused")
                    return no("It is not paused.");
                x.st = "on";
                for (const o of kids())
                    delete o.off;
                const bad = x.exit ? null : this.room(A, x.side);
                if (bad) {
                    x.st = "paused";
                    for (const o of kids())
                        o.off = 1;
                    return no(bad);
                }
                if (x.to != null) {
                    const by = this.step - x.at;
                    x.from += by;
                    x.to = Math.max(this.step + 20, Math.min(x.to + by, this.dayNo * this.W.steps + this.daySteps));
                    x.v0 += this.dayVol() - x.vp;
                }
                for (const o of kids())
                    this.stand(A, o);
                A.ver++;
                return {
                    ok: true,
                    msg: `${name} goes on.`
                };
            }
            if (op !== "edit")
                return no("Unknown request.");
            const y = JSON.parse(JSON.stringify(x)), bad = (_c = this.shape(A, y, m)) !== null && _c !== void 0 ? _c : (y.exit ? this.tooFar(A, y, x.lots - x.done) : this.more(A, x.side, y.lots - x.lots));
            if (bad)
                return no(bad);
            const same = JSON.stringify([
                x.px,
                x.show,
                x.vary,
                x.p1,
                x.p2,
                x.n,
                x.lots
            ]) === JSON.stringify([
                y.px,
                y.show,
                y.vary,
                y.p1,
                y.p2,
                y.n,
                y.lots
            ]);
            for (const k of Object.keys(x))
                delete x[k];
            Object.assign(x, y);
            if (!same && x.k === "lad") {
                A.orders = A.orders.filter((o) => o.adv !== x.id);
                this.tidy(A);
                this.lay(A, x);
            }
            else if (!same && x.k === "ice") {
                for (const r of this.E.ordersOf(own(A.uid)))
                    if (r.tag === "a" + x.id)
                        this.E.cancel(r.id);
                if (x.st === "on")
                    this.iceberg(A, x);
            }
            this.settle();
            A.ver++;
            return {
                ok: true,
                msg: `${name} changed.`
            };
        }
        newAdv(A, m) {
            var _a, _b, _c, _d, _e;
            const k = m.k, side = m.side === 1 || m.side === -1 ? m.side : null;
            if (!Object.prototype.hasOwnProperty.call(ADV_NAMES, k))
                return no("Unknown order type.");
            if (!side)
                return no("Choose Buy or Sell.");
            if (((_b = (_a = A.tool.lab) === null || _a === void 0 ? void 0 : _a.quiet) !== null && _b !== void 0 ? _b : 0) > this.step)
                return no("You started a market event: you can trade again 1 minute after it.");
            if (((_c = A.adv) !== null && _c !== void 0 ? _c : []).filter(live).length >= MOST.adv)
                return no(`At most ${MOST.adv} advanced orders at the same time.`);
            const x = Object.assign({ id: A.nid, k,
                side, lots: 0, done: 0, val: 0, st: "on", why: "", t: this.P.stamp() }, m.exit ? { exit: 1 } : {}), bad = (_d = this.shape(A, x, m)) !== null && _d !== void 0 ? _d : (x.exit ? this.tooFar(A, x, 0) : this.more(A, side, x.lots));
            if (bad)
                return no(bad);
            if (k === "lad" && A.orders.length + x.n > MOST.orders)
                return no(`At most ${MOST.orders} orders can wait at the same time.`);
            A.nid++;
            A.ver++;
            ((_e = A.adv) !== null && _e !== void 0 ? _e : (A.adv = [])).unshift(x);
            this.shelf(A);
            if (x.exit && k !== "lad") {
                this.trim(A, "FUT");
                this.tidy(A);
            }
            if (k === "lad")
                this.lay(A, x);
            else if (k === "ice")
                this.iceberg(A, x);
            this.settle();
            const what = `${side > 0 ? "buy" : "sell"} ${this.W.lots(x.lots)}`;
            return {
                ok: true,
                id: x.id,
                msg: k === "ice" ? `Iceberg placed: ${what} at ${fmt(x.px)}, showing ${this.W.n(x.show)}.` : k === "lad" ? `Ladder placed: ${what} in ${x.n} orders from ${fmt(x.p1)} to ${fmt(x.p2)}.` : `${ADV_NAMES[k]} started: ${what} over ${Math.round((x.to - x.from) / 20)} minutes.`
            };
        }
        more(A, side, n) {
            var _a;
            if (!(n > 0))
                return null;
            const all = this.waiting(A, side) + n, F = { type: "FUT" };
            return (_a = this.poor(A, F, side, all * this.s.conf.lot, this.E.d.last)) !== null && _a !== void 0 ? _a : this.tooMany(A, F, side, all);
        }
        tooFar(A, x, mine) {
            const p = A.pos.FUT, held = p && Math.sign(p.q) === -x.side ? Math.abs(p.q) / this.s.conf.lot : 0, free = held - this.advOut(A, "FUT") + mine;
            if (!held)
                return "You hold no futures that this order could close.";
            return x.lots - x.done <= free ? null : free > 0 ? `Enter at most ${this.W.lots(x.done + free)}: the rest of your position is already being closed.` : "Your advanced exits already cover the whole position.";
        }
        shape(A, x, m) {
            var _a, _b, _c, _d, _e, _f;
            const W = this.W, show0 = this.like(MOST.show), R = this.roles[A.role], L = this.E.d.last, most = R.maxLots * 2, lots = m.lots == null && x.lots ? x.lots : this.units(m.lots, 2, most), near = (v) => {
                const p = num(v);
                return p != null && p > 0 && Math.abs(p / L - 1) <= .05 ? Math.round(p) : null;
            };
            if (lots == null)
                return W.inr ? `Enter 2 to ${most.toLocaleString("en-IN")} lots.` : this.between(2, most);
            if (lots <= x.done)
                return `${W.lots(x.done)} are done already. Enter more than that, or cancel the rest.`;
            x.lots = lots;
            if (x.k === "ice") {
                const px = m.px == null ? (_a = x.px) !== null && _a !== void 0 ? _a : null : near(m.px), show = m.show == null ? (_b = x.show) !== null && _b !== void 0 ? _b : null : this.units(m.show, 1, show0);
                if (px == null)
                    return "Enter a price within 5% of the market.";
                if (show == null || show > lots)
                    return `Show ${W.n(1)} to ${W.inr ? `${Math.min(MOST.show, lots)} lots` : W.lots(Math.min(show0, lots))}.`;
                if (m.px != null && this.E.lotsTo(x.side, px) > 0)
                    return `An iceberg waits in the book: its price must be ${x.side > 0 ? "below" : "above"} the market (${fmt(L)}).`;
                x.px = px;
                x.show = show;
                if (m.vary != null) {
                    if (m.vary)
                        x.vary = 1;
                    else
                        delete x.vary;
                }
                return null;
            }
            if (x.k === "lad") {
                const a = m.p1 == null ? (_c = x.p1) !== null && _c !== void 0 ? _c : null : near(m.p1), b = m.p2 == null ? (_d = x.p2) !== null && _d !== void 0 ? _d : null : near(m.p2), n = m.n == null ? (_e = x.n) !== null && _e !== void 0 ? _e : null : int(m.n, 2, MOST.rungs);
                if (a == null || b == null)
                    return "Enter a first and a last price within 5% of the market.";
                if (n == null)
                    return `Enter 2 to ${MOST.rungs} orders.`;
                if (lots - x.done < n)
                    return `${n} orders need at least ${W.inr ? `${n} lots` : W.lots(n)}.`;
                if (!rungs(a, b, n, lots - x.done))
                    return `The prices are too close together: ${n} orders need at least ${n - 1} points from the first to the last.`;
                x.p1 = a;
                x.p2 = b;
                x.n = n;
                return null;
            }
            const w = m.worst === void 0 ? (_f = x.worst) !== null && _f !== void 0 ? _f : null : m.worst == null || m.worst === "" ? null : near(m.worst);
            if (w == null && m.worst != null && m.worst !== "")
                return "The worst price must be within 5% of the market, or empty.";
            if (w == null)
                delete x.worst;
            else
                x.worst = w;
            if (m.mins == null && x.to != null)
                return null;
            const left = Math.floor((this.daySteps - this.inDay) / 20), mins = int(m.mins, 2, 240);
            if (left < 2)
                return "The market closes in a moment.";
            if (mins == null)
                return "Enter 2 to 240 market minutes.";
            if (mins > left)
                return `Only ${left} market minutes are left today.`;
            const least = x.exit || !R.pace ? 0 : Math.ceil((lots - x.done) / (R.pace * 60));
            if (mins < least)
                return `${W.lots(lots - x.done)} need at least ${least} minutes: ${an(A.role)} takes at most ${W.inr ? `${R.pace * 60} lots` : W.lots(R.pace * 60)} a minute.`;
            x.base = x.done;
            x.from = this.step;
            x.to = this.step + mins * 20;
            x.v0 = this.dayVol();
            return null;
        }
        lay(A, x) {
            const lot = this.s.conf.lot, L = rungs(x.p1, x.p2, x.n, x.lots - x.done).map(([px, lots]) => (Object.assign(Object.assign({ id: A.nid++, inst: { type: "FUT" }, side: x.side, qty: lots * lot, lots, type: "LMT", px, adv: x.id, t: this.P.stamp(), src: "Ladder" }, x.exit ? {
                exit: true,
                why: "Ladder"
            } : {}), x.st === "paused" ? { off: 1 } : {})));
            A.orders.push(...L);
            if (x.exit) {
                this.trim(A, "FUT");
                this.tidy(A);
            }
            for (const o of L)
                if (!o.off && A.orders.includes(o))
                    this.stand(A, o);
        }
        stand(A, o) {
            var _a, _b, _c, _d, _e;
            this.s.look = 1;
            if (o.inst.type !== "FUT" || o.type !== "LMT")
                return;
            if (this.open && this.E.lotsTo(o.side, o.px) > 0) {
                this.s.on = ((_a = this.s.on) !== null && _a !== void 0 ? _a : 0) + 1;
                o.hot = 1;
                o.at = this.s.on;
                (_b = o.all) !== null && _b !== void 0 ? _b : (o.all = o.lots + ((_c = o.done) !== null && _c !== void 0 ? _c : 0));
                (_d = o.done) !== null && _d !== void 0 ? _d : (o.done = 0);
                (_e = o.val) !== null && _e !== void 0 ? _e : (o.val = 0);
                this.fillUp(A, o);
            }
            else
                this.rest(A, o);
            this.settle();
        }
        single(A, m) {
            var _a, _b, _c, _d, _e, _f, _g;
            const bar = this.barred(A), op = String((_a = m.op) !== null && _a !== void 0 ? _a : ""), o = A.orders.find((x) => x.id === Number(m.id)), lot = this.s.conf.lot;
            if (bar)
                return no(bar);
            if (!o)
                return no("That order no longer exists.");
            const fixed = o.exit && !o.adv && !taking(o);
            if (op === "pause") {
                if (fixed)
                    return no("A target or a stop cannot be paused: move it or remove it.");
                if (o.off)
                    return no("It is paused already.");
                o.off = 1;
                this.tidy(A);
                A.ver++;
                return {
                    ok: true,
                    msg: "Paused: it waits until you let it go on."
                };
            }
            if (op === "resume") {
                if (!o.off)
                    return no("It is not paused.");
                delete o.off;
                const q = this.quoteOf(o.inst), bad = o.exit ? null : o.inst.type === "FUT" ? this.room(A, o.side) : this.poor(A, o.inst, o.side, o.qty, (_c = (_b = o.px) !== null && _b !== void 0 ? _b : o.trig) !== null && _c !== void 0 ? _c : (o.side > 0 ? q.ask : q.bid));
                if (bad) {
                    o.off = 1;
                    return no(bad);
                }
                if (!taking(o))
                    this.stand(A, o);
                A.ver++;
                return {
                    ok: true,
                    msg: "It goes on."
                };
            }
            if (op !== "edit")
                return no("Unknown request.");
            const lots = m.lots == null ? null : this.units(m.lots, 1, this.mostLots), done = (_d = o.done) !== null && _d !== void 0 ? _d : 0;
            if (m.lots != null) {
                if (fixed)
                    return no("A target and a stop always cover the whole position.");
                if (lots == null)
                    return no(this.between(1, this.mostLots));
                if (lots <= done)
                    return no(`${this.W.lots(done)} are filled already. Enter more than that, or cancel the rest.`);
                const more = lots - done - o.lots;
                if (more > 0) {
                    const bad = o.exit ? more > Math.abs((_f = (_e = A.pos[keyOf(o.inst)]) === null || _e === void 0 ? void 0 : _e.q) !== null && _f !== void 0 ? _f : 0) / lot - (o.adv ? this.advOut(A, "FUT") : o.lots) ? "That is more than you hold." : null : o.inst.type === "FUT" ? this.more(A, o.side, more) : this.poor(A, o.inst, o.side, (lots - done) * lot, (_g = o.px) !== null && _g !== void 0 ? _g : this.quoteOf(o.inst).ask);
                    if (bad)
                        return no(bad);
                }
            }
            if (m.price != null) {
                const r = this.move(A, o.id, { price: m.price });
                if (!r.ok)
                    return r;
            }
            if (m.worst !== void 0 && o.type === "MKT") {
                const w = m.worst === null || m.worst === "" ? null : num(m.worst);
                if (w == null)
                    delete o.worst;
                else
                    o.worst = o.inst.type === "FUT" ? Math.round(w) : r2(w);
            }
            if (lots != null && A.orders.includes(o)) {
                const up = lots - done > o.lots;
                o.lots = lots - done;
                o.qty = o.lots * lot;
                if (o.all != null || done)
                    o.all = lots;
                if (up && o.inst.type === "FUT" && o.type === "LMT" && !o.hot && !o.off) {
                    for (const r of this.E.ordersOf(own(A.uid)))
                        if (!r.tag && r.ref === o.id)
                            this.E.cancel(r.id);
                    this.rest(A, o);
                    this.settle();
                }
                else
                    this.tidy(A);
                if (o.exit)
                    this.trim(A, keyOf(o.inst));
                this.recount(A);
            }
            A.ver++;
            return {
                ok: true,
                msg: "Order changed."
            };
        }
        cancelAll(A, side) {
            var _a;
            let n = 0;
            for (const o of A.orders.slice())
                if (!o.adv && (!o.exit || taking(o)) && (!side || o.side === side)) {
                    n++;
                    if (taking(o))
                        this.end(A, o);
                    else
                        A.orders = A.orders.filter((x) => x !== o);
                }
            for (const x of (_a = A.adv) !== null && _a !== void 0 ? _a : [])
                if (live(x) && (!side || x.side === side)) {
                    n++;
                    x.st = "off";
                    x.why = "Cancelled by you.";
                    this.clear(A, x);
                }
            this.shelf(A);
            this.tidy(A);
            return n ? {
                ok: true,
                msg: `${n} order${n === 1 ? "" : "s"} cancelled. Targets and stops of open positions stay.`
            } : no(side ? `No ${side > 0 ? "buy" : "sell"} order is waiting.` : "No order is waiting.");
        }
        reverse(A) {
            var _a, _b, _c, _d;
            const bar = this.barred(A), p = A.pos.FUT, lot = this.s.conf.lot, F = { type: "FUT" };
            if (bar)
                return no(bar);
            if (!p)
                return no("You hold no futures.");
            if (((_b = (_a = A.tool.lab) === null || _a === void 0 ? void 0 : _a.quiet) !== null && _b !== void 0 ? _b : 0) > this.step)
                return no("You started a market event: you can trade again 1 minute after it.");
            const n = Math.abs(p.q) / lot, side = -Math.sign(p.q), bad = (_c = this.poor(A, F, side, 2 * n * lot, this.E.d.last)) !== null && _c !== void 0 ? _c : this.tooMany(A, F, side, 2 * n);
            if (bad)
                return no(bad);
            this.quiet(A, "You reversed the position.");
            for (const o of A.orders.slice())
                if (taking(o) && o.inst.type === "FUT")
                    this.end(A, o);
            A.orders = A.orders.filter((o) => !(o.exit && o.inst.type === "FUT"));
            this.tidy(A);
            const o = {
                id: A.nid++,
                inst: F,
                side,
                qty: 2 * n * lot,
                lots: 2 * n,
                type: "MKT",
                t: this.P.stamp(),
                src: "Reverse"
            };
            this.go(A, o);
            return A.orders.includes(o) ? {
                ok: true,
                id: o.id,
                msg: `Reversing: ${this.W.n((_d = o.done) !== null && _d !== void 0 ? _d : 0)} of ${this.W.lots(2 * n)} done. The rest follows.`
            } : {
                ok: true,
                id: o.id,
                msg: `Reversed: you are ${side > 0 ? "long" : "short"} ${this.W.lots(n)} now.`
            };
        }
        trailing(A, k, dist) {
            const bar = this.barred(A), p = A.pos[k], old = this.stopOf(A, k);
            if (bar)
                return no(bar);
            if (!p)
                return no("That position is already closed.");
            if (dist == null) {
                if (!(old === null || old === void 0 ? void 0 : old.trail))
                    return no("This stop does not follow the price.");
                delete old.trail;
                A.ver++;
                return {
                    ok: true,
                    msg: "The stop stays where it is now."
                };
            }
            if (dist < 1)
                return no("Enter a distance of 1 to 2,000 points.");
            const up = gainsUp(p.inst.type, p.q), L = this.E.d.last, at = L - (up ? dist : -dist), was = !old ? null : old.type === "ULX" ? old.lvl : p.inst.type === "FUT" ? old.trig : null, v = was == null ? at : up ? Math.max(at, was) : Math.min(at, was);
            this.put(A, k, { sl: { v } });
            const o = this.stopOf(A, k);
            if (o)
                o.trail = {
                    d: dist,
                    top: L
                };
            return {
                ok: true,
                msg: `The stop follows the price ${dist} points behind; now at ${fmt(v)}.`
            };
        }
        tool(A, m) {
            var _a;
            if (A.wind)
                return no(this.barred(A));
            const R = this.roles[A.role], W = this.W, t = A.tool, kind = String((_a = m.t) !== null && _a !== void 0 ? _a : "");
            const drop = (tag) => {
                for (const r of this.E.ordersOf(own(A.uid)))
                    if (r.tag === tag)
                        this.E.cancel(r.id);
            };
            if (kind === "program" || kind === "iceberg")
                return no(R.tools.includes("adv") ? "This page is older than the server. Refresh it: icebergs and orders over time are in the new panel." : `${an(A.role, true)} does not have this tool.`);
            if (kind === "quotes" && R.tools.includes("quotes")) {
                if (m.stop) {
                    if (t.mm) {
                        t.mm.on = false;
                        t.mm.why = "Stopped by you.";
                    }
                    drop("mm");
                    A.ver++;
                    return {
                        ok: true,
                        msg: "Quotes withdrawn. Your inventory stays open."
                    };
                }
                const biggest = this.like(50), gap = int(m.gap, 1, 25), size = this.units(m.size, 1, biggest), levels = int(m.levels, 1, 5), max = this.units(m.max, 5 * W.parts, R.maxLots);
                if (gap == null)
                    return no("Distance: 1 to 25 points from the price.");
                if (size == null)
                    return no(`Size: ${W.n(1)} to ${W.lots(biggest)} at each price.`);
                if (levels == null)
                    return no("1 to 5 prices on each side.");
                if (max == null)
                    return no(`Inventory limit: 5 to ${W.inr ? `${R.maxLots} lots` : W.lots(R.maxLots)}.`);
                t.mm = {
                    on: true,
                    gap,
                    size,
                    levels,
                    max,
                    lean: m.lean !== false,
                    why: ""
                };
                A.ver++;
                return {
                    ok: true,
                    msg: `Quoting ${W.inr ? `${size} lots` : W.lots(size)} × ${levels} on both sides, ${gap} point${gap === 1 ? "" : "s"} from the price.`
                };
            }
            if ([
                "vol",
                "event",
                "lab"
            ].includes(kind) && R.tools.includes(kind)) {
                const lock = this.asleep(A);
                if (lock)
                    return no(lock);
                return kind === "vol" ? this.setVol(A, m) : kind === "event" ? this.setEvent(A, m) : this.setLab(A, m);
            }
            return no(`${an(A.role, true)} does not have this tool.`);
        }
        announce(p, note, steps = 40) {
            var _a;
            const A = this.s.accts[p.by];
            if (((_a = p.ctl) === null || _a === void 0 ? void 0 : _a.vol) != null && this.W.prices)
                this.s.mins.lv = p.ctl.vol;
            this.s.plan.push(Object.assign(Object.assign({}, p), { at: this.step + steps }));
            this.say("ctl", note[0].toUpperCase() + note.slice(1), A ? `${A.name}: ${note}` : note);
        }
        setVol(A, m) {
            const level = String(m.level);
            if (!Object.prototype.hasOwnProperty.call(VOL_LEVELS, level))
                return no("Choose Calm, Normal or Active.");
            const v = A.tool.vol, wait = v ? 300 - (this.step - v.at) : 0;
            if (wait > 0)
                return no(`One change in 15 market minutes. The next one is possible in ${Math.ceil(wait / 20)}.`);
            A.tool.vol = {
                level,
                at: this.step
            };
            A.ver++;
            this.announce({
                kind: "vol",
                ctl: { vol: VOL_LEVELS[level] },
                by: A.uid,
                text: `Background volatility is ${level} now.`
            }, `background volatility goes to ${level} at ${this.when(40)}.`);
            return {
                ok: true,
                msg: `Announced. It changes in 2 market minutes.`
            };
        }
        setEvent(A, m) {
            const ev = String(m.ev);
            if (!Object.prototype.hasOwnProperty.call(EVENT_NAMES, ev))
                return no("Choose an event.");
            const day = this.dayNo, e = A.tool.ev && A.tool.ev.day === day ? A.tool.ev : {
                day,
                n: 0,
                at: -99999
            };
            if (e.n >= 3)
                return no(`3 events a day. You have used them.`);
            const wait = 200 - (this.step - e.at);
            if (wait > 0)
                return no(`Events need 10 market minutes between them. The next one is possible in ${Math.ceil(wait / 20)}.`);
            A.tool.ev = {
                day,
                n: e.n + 1,
                at: this.step
            };
            A.ver++;
            this.announce({
                kind: "event",
                ev,
                dir: 0,
                by: A.uid,
                text: `${EVENT_NAMES[ev]} is out.`
            }, `${EVENT_NAMES[ev].toLowerCase()} is expected at ${this.when(40)}. The direction is not known.`);
            return {
                ok: true,
                msg: "Announced. It comes in 2 market minutes; the market decides the direction."
            };
        }
        setLab(A, m) {
            var _a;
            if (m.ctl && typeof m.ctl === "object") {
                const c = {}, said = [], lim = {
                    mm: [
                        .3,
                        2,
                        "market makers"
                    ],
                    hfAgg: [
                        0,
                        2,
                        "hedge funds"
                    ],
                    bp: [
                        0,
                        2,
                        "big institutions"
                    ],
                    fomo: [
                        0,
                        2,
                        "retail crowd"
                    ],
                    vol: [
                        .3,
                        2,
                        "background volatility"
                    ],
                    news: [
                        0,
                        2,
                        "news"
                    ],
                    events: [
                        0,
                        2,
                        "sudden moves"
                    ]
                };
                for (const k of Object.keys(lim))
                    if (k in m.ctl) {
                        const v = num(m.ctl[k]);
                        if (v == null || v < lim[k][0] || v > lim[k][1])
                            return no(`${lim[k][2]}: ${lim[k][0] * 100}% to ${lim[k][1] * 100}%.`);
                        if (k === "hfAgg") {
                            c.hfOn = v > 0;
                            c.hfAgg = Math.max(.1, v);
                        }
                        else
                            c[k] = v;
                        said.push(`${lim[k][2]} ${Math.round(v * 100)}%`);
                    }
                if (m.ctl.reset) {
                    Object.assign(c, NORMAL);
                    said.length = 0;
                    said.push("everything back to normal");
                }
                if (!said.length)
                    return no("Nothing to change.");
                this.announce({
                    kind: "ctl",
                    ctl: c,
                    by: A.uid,
                    text: `Market Lab: ${said.join(", ")}.`
                }, `Market Lab: ${said.join(", ")} from ${this.when(40)}.`);
                A.ver++;
                return {
                    ok: true,
                    msg: "Announced. It changes in 2 market minutes."
                };
            }
            const ev = String((_a = m.ev) !== null && _a !== void 0 ? _a : ""), dir = m.dir === 1 || m.dir === -1 ? m.dir : null, names = Object.assign(Object.assign({}, EVENT_NAMES), { program: "A big institution starts to trade", hunt: "A hedge fund goes after the stops" });
            if (!names[ev] || !dir)
                return no("Unknown Market Lab action.");
            if (Object.keys(A.pos).length || A.orders.length)
                return no("Close your positions and orders first: you choose the direction of this event, so you cannot hold a position while it comes.");
            if (this.s.plan.some((p) => p.by === A.uid && p.kind !== "ctl"))
                return no("One event at a time. The last one is still to come.");
            A.tool.lab = { quiet: this.step + 40 + 20 };
            A.ver++;
            this.announce(ev === "program" || ev === "hunt" ? {
                kind: "cmd",
                cmd: ev,
                dir,
                by: A.uid,
                text: names[ev]
            } : {
                kind: "event",
                ev,
                dir,
                by: A.uid,
                text: `Market Lab: ${names[ev].toLowerCase()} is out.`
            }, `Market Lab: ${names[ev].toLowerCase()}, expected at ${this.when(40)}. The direction is not known.`);
            return {
                ok: true,
                msg: "Announced (without the direction). It comes in 2 market minutes. You can trade again 1 minute after it."
            };
        }
        equity(A) {
            return this.money(A).equity;
        }
        rows() {
            var _a;
            const all = Object.values(this.s.accts).filter((A) => !(A.out === "removed" && !A.n)).map((A) => {
                const eq = A.out ? A.cap + (A.real - A.ch - A.base) : this.equity(A);
                return Object.assign(Object.assign({ uid: A.uid, name: A.name, role: A.role, group: ROLES[A.role].group, eq: r2(eq), cap: A.cap, ret: Math.round((eq / A.cap - 1) * 1e5) / 1e3, n: A.n - A.n0, rank: 0 }, A.out ? { out: A.out } : {}), A.adm && this.s.st !== "ended" ? { adm: true } : {});
            });
            const g = {};
            all.sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name));
            for (const r of all)
                r.rank = g[r.group] = ((_a = g[r.group]) !== null && _a !== void 0 ? _a : 0) + 1;
            return all;
        }
        board(w, nulls) {
            var _a;
            const all = (_a = this.s.results) !== null && _a !== void 0 ? _a : this.rows();
            if (w.admin || this.s.st === "ended")
                return all;
            return all.slice().sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || b.ret - a.ret || a.name.localeCompare(b.name)).map((r, i) => r.uid === w.uid ? Object.assign(Object.assign({}, r), { place: i + 1 }) : Object.assign(Object.assign(Object.assign({ uid: r.uid, name: r.name, ret: r.ret, n: r.n, rank: i + 1, place: i + 1 }, r.out ? { out: r.out } : {}), r.adm ? { adm: r.adm } : {}), nulls ? {
                role: null,
                group: null,
                eq: null,
                cap: null
            } : {
                role: "retail",
                group: "retail",
                eq: 0,
                cap: 0
            }));
        }
        get bn() {
            return this.s.bv * 1e6 + Math.floor(this.step / 5);
        }
        flows(open = true) {
            const lot = this.s.conf.lot * this.W.pv, d = this.E.d, by = {
                retail: {
                    n: 0,
                    v: 0
                },
                inst: {
                    n: 0,
                    v: 0
                },
                control: {
                    n: 0,
                    v: 0
                }
            };
            for (const A of Object.values(this.s.accts)) {
                const g = by[ROLES[A.role].group];
                g.n++;
                g.v += A.gone + (A.out ? 0 : this.equity(A) - A.cap);
            }
            const W = this.O.worth(), opt = (b) => DESKS.includes(b) ? W[b] : 0;
            const rows = open ? Object.keys(by).filter((g) => by[g].n).map((g) => ({
                k: g,
                name: `${GROUPS[g]} (players)`,
                v: r2(by[g].v)
            })) : [{
                    k: "players",
                    name: "Players",
                    v: r2(by.retail.v + by.inst.v + by.control.v)
                }];
            for (const b of BOTS)
                if (b !== "om" || this.W.def.options)
                    rows.push({
                        k: b,
                        name: BOT_NAMES[b],
                        v: r2((d.P[b][1] + d.P[b][0] * d.last) * lot + opt(b))
                    });
            rows.push({
                k: "ex",
                name: "Exchange (charges)",
                v: r2(this.s.fees - this.s.cover)
            });
            return rows;
        }
        pot(open = true) {
            const sum = (o) => Object.values(o).reduce((a, x) => a + x, 0), v = this.vol, bots = this.W.inr ? sum(BOT_CAPITAL) * v.fut / TURNOVER_1.fut + sum(DESK_CAPITAL) * v.opt / TURNOVER_1.opt : (sum(BOT_CAPITAL) - BOT_CAPITAL.om) / 65 * this.E.d.z * this.W.pv;
            return [Math.round(bots), open ? this.live().reduce((a, A) => a + A.cap, 0) : null];
        }
        leak() {
            let v = this.s.fees - this.s.cover - this.s.issued;
            const lot = this.s.conf.lot * this.W.pv, W = this.O.worth();
            for (const A of Object.values(this.s.accts))
                if (!A.out)
                    v += this.equity(A);
            for (const b of BOTS)
                v += this.E.pnl(b) * lot;
            for (const g of DESKS)
                v += W[g];
            return v;
        }
        hello(w) {
            var _a, _b, _c, _d, _e, _f;
            const s = this.s, A = s.accts[w.uid];
            if (s.st === "ended" && !A && !w.admin)
                return null;
            return Object.assign(Object.assign(Object.assign(Object.assign({ id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, players: this.live().length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: this.P.k + (this.step ? 1 : 0), market: (_a = s.conf.market) !== null && _a !== void 0 ? _a : "nifty" }, s.conf.gen ? { gen: s.conf.gen } : {}), this.real ? {
                hours: "real",
                until: s.clock.until
            } : s.clock.own ? { then: "real" } : {}), { me: A && !A.out ? Object.assign(Object.assign({ role: A.wind ? "retail" : A.role, cap: A.cap, want: (_b = A.want) !== null && _b !== void 0 ? _b : null }, A.wind ? { wind: true } : {}), A.adm ? { adm: A.adm } : {}) : null, asked: (_d = (_c = s.asks[w.uid]) === null || _c === void 0 ? void 0 : _c.role) !== null && _d !== void 0 ? _d : null, out: (_e = A === null || A === void 0 ? void 0 : A.out) !== null && _e !== void 0 ? _e : null }), w.admin || ((_f = A === null || A === void 0 ? void 0 : A.adm) === null || _f === void 0 ? void 0 : _f.includes("let")) ? { asks: Object.keys(s.asks).length + this.live().filter((x) => x.want && (w.admin || x !== A)).length } : {});
        }
        stepsFrom(T, from) {
            var _a, _b;
            const mi = Math.floor(from / 20), openOf = (i) => i === 0 ? T.open : T.bars[i - 1][3], out = {
                last: [],
                hi: [],
                lo: [],
                v: []
            };
            let before = from === 0 ? T.open : NaN;
            for (let i = mi; i < T.bars.length; i++) {
                if (!T.steps[i])
                    return {
                        steps: "",
                        ok: false
                    };
                const d = decodeSteps(openOf(i), T.steps[i]), skip = i === mi ? from % 20 : 0;
                if (i === mi)
                    before = skip ? d.last[skip - 1] : openOf(i);
                for (let j = skip; j < d.last.length; j++) {
                    out.last.push(d.last[j]);
                    out.hi.push(d.hi[j]);
                    out.lo.push(d.lo[j]);
                    out.v.push(d.v[j]);
                }
            }
            const skip = mi >= T.bars.length ? from - T.bars.length * 20 : 0;
            if (mi >= T.bars.length)
                before = skip > 0 ? (_b = (_a = this.s.cur[skip - 1]) === null || _a === void 0 ? void 0 : _a[0]) !== null && _b !== void 0 ? _b : NaN : openOf(T.bars.length);
            for (const x of this.s.cur.slice(skip)) {
                out.last.push(x[0]);
                out.hi.push(x[1]);
                out.lo.push(x[2]);
                out.v.push(x[3]);
            }
            return {
                steps: out.last.length ? encodeSteps(before, out) : "",
                ok: true
            };
        }
        turnover() {
            var _a, _b;
            const F = (_b = (_a = this.s.today) === null || _a === void 0 ? void 0 : _a.fut) !== null && _b !== void 0 ? _b : [0, 0], o = this.O.today;
            if (!this.W.inr)
                return [Math.round(F[0] * this.W.size * 10) / 10, this.s.conf.fx.volume];
            return [
                F[0],
                r2(F[1] * this.s.conf.lot / 1e7),
                o.lots,
                r2(o.crore),
                this.vol.fut,
                this.vol.opt
            ];
        }
        view(w, cur, now) {
            var _a, _b, _c, _d, _e, _f, _g;
            const s = this.s, A = s.accts[w.uid], T = s.today, G = this.step;
            if (!w.admin && !A || !this.W.inr && !cur.mk || this.W.prices && !(cur.mk >= (this.W.def.mean ? 5 : this.W.index < this.W.DAY ? 4 : this.W.spread ? 3 : 2)))
                return null;
            const out = Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ id: s.conf.id, name: s.conf.name, st: s.st, now,
                G, speed: s.clock.speed, can: 16, hours: this.time, range: (_a = s.conf.range) !== null && _a !== void 0 ? _a : 5, rates: (_b = s.conf.rates) !== null && _b !== void 0 ? _b : null }, this.W.inr ? {} : { fx: s.conf.fx }), this.E.d.bt ? { part: [
                    this.E.d.last,
                    this.E.d.hi,
                    this.E.d.lo,
                    this.E.d.vol,
                    this.E.d.bt
                ] } : {}), { until: s.clock.until, ivx: this.P.ivx }), this.W.prices ? { iv: this.P.news() } : {}), { touch: [this.E.bestBid(), this.E.bestAsk()], dep: this.E.depth(cur.bk === "FUT" ? 20 : 5) }), cur.quick ? {} : { tv: this.turnover() }), { players: this.live().length });
            if (cur.bk && cur.bk !== "FUT") {
                const [e, K, t] = String(cur.bk).split("|"), i = this.contract({
                    type: t,
                    K: Number(K),
                    exp: Number(e)
                });
                if (typeof i !== "string" && i.type !== "FUT")
                    out.book = Object.assign({ k: keyOf(i) }, this.O.depth(i, 20));
            }
            if (cur.ch != null && !cur.quick)
                out.chain = {
                    exp: Number(cur.ch),
                    v: this.O.chain(Number(cur.ch))
                };
            const dayStart = T ? T.k * this.W.steps : 0, late = this.late(now), picture = (from) => {
                out.days = from > 0 ? s.days.filter((d) => d.k >= from) : s.days;
                if (T && s.days.length <= T.k) {
                    const n = T.bars.length * 20;
                    out.today = {
                        k: T.k,
                        date: T.date,
                        prev: T.prev,
                        open: T.open,
                        bars: T.bars,
                        from: n,
                        steps: this.stepsFrom(T, n).steps
                    };
                }
            };
            out.due = late > 200 && !cur.peek ? late : 0;
            if (cur.G === -2) { }
            else if (cur.G < 0) {
                out.mp = Object.assign(Object.assign(Object.assign({ id: s.conf.id, name: s.conf.name, start: s.conf.start, price0: s.conf.price0, lot: s.conf.lot, hseed: s.conf.hseed, created: s.conf.created }, s.conf.market ? {
                    market: s.conf.market,
                    fx: s.conf.fx
                } : {}), s.conf.hours ? { hours: s.conf.hours } : {}), s.conf.gen ? { gen: s.conf.gen } : {});
                picture(0);
            }
            else if (cur.G < G) {
                const x = T && cur.G >= dayStart ? this.stepsFrom(T, cur.G - dayStart) : null;
                if (x === null || x === void 0 ? void 0 : x.ok) {
                    out.k = T.k;
                    out.from = cur.G - dayStart;
                    out.open = T.open;
                    out.steps = x.steps;
                }
                else if (cur.join)
                    picture(Math.floor(cur.G / this.W.steps));
                else
                    out.again = true;
            }
            else if (cur.G > G)
                out.again = true;
            if (cur.F != null && !cur.quick && T && s.days.length <= T.k) {
                const n = T.bars.length, from = Math.max(0, n - 240, Math.min(n, cur.F - T.k * this.W.DAY)), F = (_c = T.flow) !== null && _c !== void 0 ? _c : [], H = (_d = T.heat) !== null && _d !== void 0 ? _d : [], lo = this.E.d.last - 40;
                out.flow = {
                    k: T.k,
                    from,
                    f: Array.from({ length: n - from }, (_, i) => { var _a; return (_a = F[from + i]) !== null && _a !== void 0 ? _a : ""; }),
                    h: Array.from({ length: n - from }, (_, i) => { var _a; return (_a = H[from + i]) !== null && _a !== void 0 ? _a : ""; }),
                    now: packFoot(this.E.d.fp),
                    book: packHeat({
                        lo,
                        q: this.E.bookAt(lo, 81)
                    }, this.heatStep)
                };
            }
            if (cur.fn < s.fn)
                out.feed = s.feed.filter((f) => f.n > cur.fn && (w.admin || f.text)).map((f) => {
                    var _a;
                    return ({
                        n: f.n,
                        step: f.step,
                        k: f.k,
                        text: w.admin ? (_a = f.full) !== null && _a !== void 0 ? _a : f.text : f.text
                    });
                });
            const bn = this.bn;
            if (bn !== cur.bn && !cur.quick) {
                out.bn = bn;
                out.board = this.board(w, cur.F != null);
                out.flows = this.flows(w.admin || s.st === "ended");
                out.pot = this.pot(w.admin || s.st === "ended");
            }
            if (A) {
                const m = this.money(A);
                out.bal = {
                    cash: r2(m.cash),
                    free: r2(m.free),
                    need: r2(m.need),
                    equity: r2(m.equity),
                    take: this.takeLeft(A),
                    lock: ROLES[A.role].group === "control" ? this.asleep(A) : null
                };
                if (A.ver !== cur.ver && cur.ver !== -2)
                    out.acct = this.acctView(A, (_e = cur.cid) !== null && _e !== void 0 ? _e : 0, cur.ver);
            }
            if ((A === null || A === void 0 ? void 0 : A.adm) && !cur.quick)
                out.caps = s.conf.caps;
            if (((_f = A === null || A === void 0 ? void 0 : A.adm) === null || _f === void 0 ? void 0 : _f.includes("let")) && !cur.quick)
                out.asks = [...Object.values(s.asks).map((x) => (Object.assign({ uid: x.uid, name: x.name, lid: x.lid, role: x.role }, x.was != null ? { was: x.was } : {}))), ...this.live().filter((x) => x.want && x !== A).map((x) => ({
                        uid: x.uid,
                        name: x.name,
                        lid: x.lid,
                        role: x.want,
                        inside: true
                    }))];
            if (w.admin && !cur.quick)
                out.master = Object.assign(Object.assign({ admins: true, code: s.conf.code, codeOn: s.conf.codeOn, ask: s.conf.ask, days: s.conf.days, range: (_g = s.conf.range) !== null && _g !== void 0 ? _g : 5 }, this.W.inr ? {
                    rates: this.rates,
                    vol: this.vol
                } : { fx: s.conf.fx }), { timer: s.conf.breakMs > 0, alone: !!s.conf.alone, hours: this.time, caps: s.conf.caps, asks: Object.values(s.asks), ctl: this.E.d.ctl, players: Object.values(s.accts).map((x) => {
                        var _a, _b, _c;
                        return (Object.assign(Object.assign(Object.assign({ uid: x.uid, name: x.name, lid: x.lid, role: x.role, cap: x.cap }, x.wind ? { wind: true } : {}), x.adm ? { adm: x.adm } : {}), { want: (_a = x.want) !== null && _a !== void 0 ? _a : null, out: (_b = x.out) !== null && _b !== void 0 ? _b : null, eq: r2(x.out ? x.cap + x.real - x.ch - x.base : this.equity(x)), n: x.n - x.n0, held: this.lotsHeld(x), on: now - ((_c = this.seen[x.uid]) !== null && _c !== void 0 ? _c : 0) < 3e4, idle: this.step - Math.max(x.last, x.since) }));
                    }) });
            return out;
        }
        acctView(A, cid, ver) {
            var _a, _b, _c;
            return Object.assign(Object.assign(Object.assign(Object.assign({ ver: A.ver, role: A.wind ? "retail" : A.role, cap: A.cap }, A.wind ? { wind: A.wind.cap } : {}), A.adm ? { adm: A.adm } : {}), this.barred(A) ? {} : { adv: ((_a = A.adv) !== null && _a !== void 0 ? _a : []).map((x) => x.k === "ice" && x.st === "on" ? Object.assign(Object.assign({}, x), { now: this.E.ordersOf(own(A.uid)).reduce((n, r) => n + (r.tag === "a" + x.id ? r.q : 0), 0) }) : x) }), { base: A.base, want: (_b = A.want) !== null && _b !== void 0 ? _b : null, out: (_c = A.out) !== null && _c !== void 0 ? _c : null, since: A.since, dev: A.dev, note: A.note, tool: A.tool, ctl: ROLES[A.role].tools.includes("lab") ? this.E.d.ctl : void 0, state: {
                    real: A.real,
                    ch: A.ch,
                    pos: A.pos,
                    orders: A.orders,
                    closed: A.closed.filter((c) => { var _a; return c.id >= cid || ((_a = c.u) !== null && _a !== void 0 ? _a : 0) > ver; }),
                    trades: A.trades.slice(0, 60),
                    nid: A.nid,
                    cid: A.cid
                } });
        }
    };
    const dayLabel = (day) => `${day.slice(8)} ${[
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
    ][Number(day.slice(5, 7)) - 1]}`;
    const FOLLOWS = "This competition follows the real market: it opens and closes by itself. You can end it at any time.";
    const PUBLIC = new Set([
        "open",
        "news",
        "bignews",
        "flash",
        "cascade",
        "liq"
    ]);
    const MASTER = new Set([
        "start",
        "pause",
        "resume",
        "speed",
        "end",
        "approve",
        "reject",
        "assign",
        "remove",
        "conf",
        "admin"
    ]);
    const sideWord = (s) => s > 0 ? "Buy" : "Sell";
    const an = (r, cap = false) => (cap ? "A" : "a") + (/^[AEIOU]/.test(ROLES[r].name) ? "n " : " ") + ROLES[r].name;
    const daysTake = (x, DAY = 375) => {
        const m = Math.round(DAY / x);
        return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
    };
    const ARENA_HISTORY = {
        histDays: 250,
        intraDays: 1310,
        history: "realistic"
    };
    const historyEnd = (start, market = "nifty") => {
        const [y, m, d] = openDayBefore(MARKETS[market], start).split("-").map(Number);
        return new Date(y, m - 1, d);
    };
    const tapeFor = (price0, c) => {
        const W = worldOf(c);
        return new TapeEngine(price0, {
            DAY: W.DAY,
            open: W.def.open,
            len: W.len,
            size: W.size
        });
    };
    const historyOf = (c) => {
        var _a;
        const def = defOfCup(c);
        return Object.assign(Object.assign({}, ARENA_HISTORY), def.id === "nifty" ? def.index ? { market: def } : {} : {
            intraDays: (_a = def.history.days) !== null && _a !== void 0 ? _a : ARENA_HISTORY.intraDays,
            market: def,
            fx: c.fx
        });
    };
    function arenaBefore(hseed, start, price0, n = 130, c = {}) {
        const mk = makeMarket(hseed, Object.assign(Object.assign({}, historyOf(c)), { engine: tapeFor(price0, Object.assign(Object.assign({}, c), { start, lot: 1 })), histEnd: historyEnd(start, c.market), endPrice: price0, remoteFills: true }));
        return mk.M.slice(mk.M.length - n).map((b) => [
            b.o,
            b.h,
            b.l,
            b.c,
            b.v,
            b.d - mk.LIVE0
        ]);
    }
    const PIECE = 6e4;
    const SAFE_MS = 6e4;
    const LOG_FULL = 6e3;
    const TICK_MS = 2400;
    const INDEX = "arena/index";
    const OTHERS = "arlive";
    const DAY_MS = 864e5;
    const PLACES = Array.from({ length: 3 }, (_, i) => i ? String(i + 1) : "");
    const readJson = (v) => {
        try {
            return v ? JSON.parse(v) : null;
        }
        catch (_a) {
            return null;
        }
    };
    const plain = (c) => String(c !== null && c !== void 0 ? c : "").trim().toUpperCase();
    function helloOf(m, w) {
        var _a, _b, _c, _d, _e, _f;
        const x = (_a = m.who[w.uid]) !== null && _a !== void 0 ? _a : "", out = x[0] === "-" ? x.slice(1) : null, asked = x[0] === "?" ? x.slice(1) : null;
        if (m.st === "ended" && !x && !w.admin)
            return null;
        return Object.assign(Object.assign(Object.assign(Object.assign({ id: m.id, name: m.name, st: m.st, ended: m.ended, players: m.players, ask: m.ask, codeOn: m.codeOn, speed: m.speed, days: m.days, day: m.day, market: (_b = m.market) !== null && _b !== void 0 ? _b : "nifty" }, m.gen ? { gen: m.gen } : {}), m.hours ? {
            hours: m.hours,
            until: (_c = m.until) !== null && _c !== void 0 ? _c : null
        } : m.then ? { then: m.then } : {}), { me: x && !out && !asked ? Object.assign({ role: x }, ((_d = m.adm) === null || _d === void 0 ? void 0 : _d[w.uid]) ? { adm: m.adm[w.uid] } : {}) : null, asked,
            out }), w.admin || ((_f = (_e = m.adm) === null || _e === void 0 ? void 0 : _e[w.uid]) === null || _f === void 0 ? void 0 : _f.includes("let")) ? { asks: m.asks } : {});
    }
    function archive(d, h, now) {
        var _a, _b;
        const s = h.s, id = s.conf.id, rows = (_a = s.results) !== null && _a !== void 0 ? _a : [], win = rows.filter((r) => r.rank === 1 && r.n > 0).map((r) => ({
            group: r.group,
            name: r.name,
            ret: r.ret
        }));
        const accounts = Object.values(s.accts).map((A) => {
            var _a;
            return ({
                uid: A.uid,
                name: A.name,
                id: A.lid,
                role: A.role,
                cap: A.cap,
                gone: A.gone,
                base: A.base,
                real: A.real,
                charges: A.ch,
                trades: A.n,
                joined: A.joined,
                out: (_a = A.out) !== null && _a !== void 0 ? _a : null,
                closed: A.closed
            });
        });
        d.rowPut(`arena/${id}/end`, JSON.stringify(Object.assign(Object.assign(Object.assign({ id, name: s.conf.name }, s.conf.market ? {
            market: s.conf.market,
            fx: s.conf.fx
        } : {}), s.conf.gen ? { gen: s.conf.gen } : {}), { hseed: s.conf.hseed, start: s.conf.start, price0: s.conf.price0, last: h.E.d.last, created: s.conf.created, ended: now, days: s.days.map((x) => ({
                date: x.date,
                open: x.open,
                close: x.close
            })), results: rows, flows: h.flows(), pot: h.pot(), accounts, feed: s.feed })));
        const list = (_b = readJson(d.rowGet(INDEX))) !== null && _b !== void 0 ? _b : [];
        d.rowPut(INDEX, JSON.stringify([Object.assign(Object.assign({ id, name: s.conf.name }, s.conf.market ? { market: s.conf.market } : {}), { created: s.conf.created, ended: now, days: Math.ceil(h.step / h.W.steps), players: rows.length, winners: win, uids: rows.map((r) => r.uid) }), ...list.filter((x) => x.id !== id)].slice(0, 200)));
    }
    var Place = class {
        constructor(d, at) {
            this.plate = 0;
            this.d = d;
            this.at = at;
            this.k = "ar" + at;
            this.state = "arena/state" + (at && "/" + at);
        }
        quick() {
            for (let go = 0; go < 2; go++) {
                const p = readJson(this.d.cacheGet(this.k + ":p"));
                if (!p)
                    return null;
                const keys = Array.from({ length: p.n }, (_, i) => `${this.k}:${p.at}:${i}`), got = this.d.cacheAll(keys);
                let out = "", ok = true;
                for (const k of keys) {
                    const v = got[k];
                    if (v == null || v.slice(0, p.tag.length) !== p.tag) {
                        ok = false;
                        break;
                    }
                    out += v.slice(p.tag.length);
                }
                if (ok)
                    return out;
            }
            return null;
        }
        quickPut(v, now) {
            var _a, _b;
            const at = (((_b = (_a = readJson(this.d.cacheGet(this.k + ":p"))) === null || _a === void 0 ? void 0 : _a.at) !== null && _b !== void 0 ? _b : -1) + 1) % 3, tag = now.toString(36) + "|", n = Math.ceil(v.length / PIECE), o = {};
            for (let i = 0; i < n; i++)
                o[`${this.k}:${at}:${i}`] = tag + v.slice(i * PIECE, (i + 1) * PIECE);
            this.d.cachePutAll(o);
            this.d.cachePut(this.k + ":p", JSON.stringify({
                at,
                n,
                tag
            }));
        }
        host(s) {
            const h = new ArenaHost(s.s);
            h.seq = s.seq;
            return this.own(h);
        }
        own(h) {
            const id = h.s.conf.id;
            h.spill = (uid, old) => this.spill(id, uid, old);
            if (this.d.kept)
                h.ridsKept = 400;
            return h;
        }
        load() {
            var _a;
            const K = this.d.kept;
            if (K) {
                const h = (_a = K.get(this.at)) !== null && _a !== void 0 ? _a : this.back();
                if (h)
                    K.set(this.at, h);
                return h;
            }
            const quick = readJson(this.quick());
            return quick ? this.host(quick) : this.back();
        }
        back() {
            var _a;
            const safe = readJson(this.d.rowGet(this.state));
            if (!safe)
                return null;
            const h = this.host(safe);
            for (const e of (_a = readJson(this.d.logGet(this.at))) !== null && _a !== void 0 ? _a : [])
                if (e.q > h.seq) {
                    if (e.to != null)
                        h.waited(e.t, e.to);
                    else if (e.w && e.m) {
                        if (e.b != null)
                            h.redo(e.w, e.m, e.t, e.b);
                        else
                            h.req(e.w, e.m, e.t);
                    }
                    h.seq = e.q;
                }
            return h;
        }
        safe() {
            const v = readJson(this.d.cacheGet(this.k + ":safe"));
            return typeof v === "number" ? {
                id: "",
                t: v,
                q: -1
            } : v !== null && v !== void 0 ? v : {
                id: "",
                t: 0,
                q: -1
            };
        }
        safePut(id, t, q) {
            this.d.cachePut(this.k + ":safe", JSON.stringify({
                id,
                t,
                q
            }));
        }
        save(h, now, safe, S) {
            const id = h.s.conf.id, q = h.seq, K = this.d.kept;
            if (K) {
                K.set(this.at, h);
                this.meta(h, now);
                if (!safe && !S)
                    return null;
            }
            const json = JSON.stringify({
                seq: q,
                s: h.dump()
            });
            if (K)
                safe = true;
            else {
                this.quickPut(json, now);
                this.meta(h, now);
            }
            if (safe) {
                this.d.rowPut(this.state, json);
                this.d.logPut(this.at, null);
                this.safePut(id, now, q);
                return null;
            }
            if (!S)
                return null;
            this.safePut(id, now, S.id === id ? S.q : -1);
            return () => {
                this.d.rowPut(this.state, json);
                const n = this.safe();
                if (n.id === id && n.q <= q) {
                    this.safePut(id, now, q);
                    return;
                }
                if (!this.d.turn(2e4, () => {
                    const x = this.load();
                    if (x)
                        this.save(x, this.d.now(), true);
                    return true;
                }))
                    this.safePut("", 0, -1);
            };
        }
        meta(h, now) {
            const s = h.s, who = {};
            for (const A of Object.values(s.accts))
                who[A.uid] = A.out ? "-" + A.out : A.role;
            for (const a of Object.values(s.asks))
                who[a.uid] = "?" + a.role;
            const adm = {};
            for (const A of Object.values(s.accts))
                if (A.adm && !A.out && s.st !== "ended")
                    adm[A.uid] = A.adm;
            const m = Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ id: s.conf.id, name: s.conf.name, st: s.st, ended: s.endedAt, t: now, step: h.step, players: Object.values(s.accts).filter((A) => !A.out).length, ask: s.conf.ask, codeOn: s.conf.codeOn, speed: s.clock.speed, days: s.conf.days, day: h.P.k + (h.step ? 1 : 0) }, s.conf.market ? { market: s.conf.market } : {}), s.conf.gen ? { gen: s.conf.gen } : {}), h.real ? {
                hours: "real",
                until: s.clock.until
            } : s.clock.own ? { then: "real" } : {}), { who }), Object.keys(adm).length ? { adm } : {}), { asks: Object.keys(s.asks).length + Object.values(s.accts).filter((A) => !A.out && A.want).length, code: s.conf.code });
            this.d.cachePut(this.k + ":meta", JSON.stringify(m));
            this.plate = now;
            return m;
        }
        getMeta(got) {
            const c = got === void 0 ? this.d.cacheGet(this.door) : got;
            if (c === "none")
                return null;
            const m = readJson(c);
            if (m)
                return m;
            const h = this.load();
            if (h)
                return this.meta(h, 0);
            this.d.cachePut(this.door, "none");
            return null;
        }
        get door() {
            return this.k + ":meta";
        }
        spill(id, uid, old) {
            var _a;
            const path = `arena/${id}/trades/${uid}`, had = (_a = readJson(this.d.rowGet(path))) !== null && _a !== void 0 ? _a : [], ids = new Set(had.map((c) => c.id));
            this.d.rowPut(path, JSON.stringify([...old.filter((c) => !ids.has(c.id)), ...had]));
        }
        serve(w, q, meta, now) {
            var _a, _b;
            let h = null, r;
            const inIt = w.admin || !!meta.who[w.uid], here = !!q.m || q.cur !== void 0 && !((_a = q.cur) === null || _a === void 0 ? void 0 : _a.peek), before = inIt && here ? this.present(w, now) : 0;
            if (q.m || inIt && here && meta.st === "live" && now - meta.t >= TICK_MS) {
                const got = this.d.turn(q.m ? 15e3 : 50, () => {
                    const x = this.load();
                    if (!x)
                        return null;
                    const S = this.safe(), log = q.m ? this.since(x, S) : [];
                    let safe = false, full = 0;
                    const w0 = this.waits(x, before, now);
                    if (w0) {
                        const l2 = q.m ? log : this.since(x, S);
                        l2.push(w0);
                        if (!q.m)
                            this.d.logPut(this.at, JSON.stringify(l2));
                    }
                    let a;
                    if (q.m) {
                        const was = x.s.st;
                        a = x.req(w, q.m, now);
                        log.push({
                            q: ++x.seq,
                            w,
                            m: q.m,
                            t: now,
                            b: x.beat
                        });
                        const t = JSON.stringify(log);
                        if (x.s.st === "ended" && was !== "ended") {
                            archive(this.d, x, now);
                            safe = true;
                        }
                        else if (t.length > LOG_FULL)
                            safe = true;
                        else {
                            this.d.logPut(this.at, t);
                            full = t.length / LOG_FULL;
                        }
                    }
                    else {
                        const was = x.s.st;
                        x.tick(now);
                        if (x.s.st === "ended" && was !== "ended") {
                            archive(this.d, x, now);
                            safe = true;
                        }
                    }
                    const age = now - S.t, due = age > (q.m ? 2 : 1) * SAFE_MS || full > .5 && age > SAFE_MS / 6;
                    return {
                        x,
                        a,
                        after: this.save(x, now, safe, due ? S : void 0)
                    };
                });
                if (got) {
                    h = got.x;
                    r = got.a;
                    try {
                        (_b = got.after) === null || _b === void 0 ? void 0 : _b.call(got);
                    }
                    catch (_c) { }
                }
                else if (q.m)
                    r = {
                        ok: false,
                        msg: "The market is busy at the moment. Nothing was sent; try again."
                    };
            }
            return Object.assign(Object.assign({ ok: true }, r ? { r } : {}), this.look(w, q, now, h));
        }
        since(x, S) {
            var _a;
            return ((_a = readJson(this.d.logGet(this.at))) !== null && _a !== void 0 ? _a : []).filter((e) => S.id !== x.s.conf.id || e.q > S.q);
        }
        waits(x, before, now) {
            const from = before > 0 && now - before > 9e5 ? before + IDLE_MS + x.alone : now;
            if (from >= now || x.s.st !== "live" || x.real)
                return null;
            x.waited(from, now);
            return {
                q: ++x.seq,
                t: from,
                to: now
            };
        }
        beat(now, here) {
            const x = this.load();
            if (!x || x.s.st === "ended")
                return false;
            let before = 0;
            for (const w of here) {
                const b = this.present(w, now);
                before || (before = b);
            }
            const S = this.safe(), w0 = this.waits(x, before, now);
            if (w0)
                this.d.logPut(this.at, JSON.stringify([...this.since(x, S), w0]));
            if (!here.length && !x.real && now - this.lastSeen() > 9e5 + x.alone)
                return false;
            x.tick(now);
            const over = x.s.st === "ended";
            if (over)
                archive(this.d, x, now);
            if (over || now - S.t > SAFE_MS)
                this.save(x, now, true);
            else if (now - this.plate > 1e3)
                this.meta(x, now);
            return true;
        }
        look(w, q, now, h) {
            var _a, _b;
            if (q.cur === void 0) {
                const m = h ? this.meta(h, now) : this.getMeta();
                return { hello: m ? helloOf(m, w) : null };
            }
            h !== null && h !== void 0 ? h : (h = this.load());
            if (!h)
                return { hello: null };
            h.seen = (_a = readJson(this.d.cacheGet(this.k + ":seen"))) !== null && _a !== void 0 ? _a : {};
            const cur = (_b = q.cur) !== null && _b !== void 0 ? _b : {
                G: -1,
                ver: -1,
                fn: 0,
                bn: -1,
                cid: 0
            }, view = h.view(w, cur, now);
            if ((view === null || view === void 0 ? void 0 : view.acct) && !(cur.cid > 0) && cur.ver !== -2) {
                const old = readJson(this.d.rowGet(`arena/${h.s.conf.id}/trades/${w.uid}`));
                if (old === null || old === void 0 ? void 0 : old.length) {
                    const have = new Set(view.acct.state.closed.map((c) => c.id));
                    view.acct.state.closed.push(...old.filter((c) => !have.has(c.id)));
                }
            }
            return {
                hello: h.hello(w),
                view
            };
        }
        seen() {
            var _a;
            return (_a = readJson(this.d.cacheGet(this.k + ":seen"))) !== null && _a !== void 0 ? _a : {};
        }
        lastSeen() {
            return Math.max(0, ...Object.values(this.seen()));
        }
        present(w, now) {
            var _a;
            const s = this.seen();
            if (now - ((_a = s[w.uid]) !== null && _a !== void 0 ? _a : 0) <= 8e3)
                return 0;
            const before = Math.max(0, ...Object.values(s));
            s[w.uid] = now;
            this.d.cachePut(this.k + ":seen", JSON.stringify(s));
            return before;
        }
        begin(w, h, now) {
            this.own(h);
            this.d.logPut(this.at, null);
            this.d.cachePut(this.k + ":seen", JSON.stringify({ [w.uid]: now }));
            this.save(h, now, true);
        }
    };
    var Keeper = class {
        constructor(d) {
            this.live = [];
            this.d = d;
            this.places = PLACES.map((p) => new Place(d, p));
        }
        doors() {
            var _a, _b;
            const O = this.d.others, got = this.d.cacheAll([...this.places.map((p) => p.door), ...O ? [OTHERS] : []]);
            this.live = O ? (_b = readJson((_a = got[OTHERS]) !== null && _a !== void 0 ? _a : null)) !== null && _b !== void 0 ? _b : O.call(this.d) : [];
            return this.places.map((p) => { var _a; return p.getMeta((_a = got[p.door]) !== null && _a !== void 0 ? _a : null); });
        }
        codes() {
            return [...this.doors(), ...this.live].flatMap((m) => m && m.codeOn && m.st !== "ended" && m.code ? [m.code] : []);
        }
        pick(w, q, M) {
            var _a;
            if (q.c)
                return M.findIndex((m) => (m === null || m === void 0 ? void 0 : m.id) === q.c);
            const code = ((_a = q.m) === null || _a === void 0 ? void 0 : _a.a) === "join" ? plain(q.m.code) : "";
            if (code) {
                const i = M.findIndex((m) => m && m.st !== "ended" && m.codeOn && m.code === code);
                if (i >= 0)
                    return i;
            }
            const near = (m) => {
                var _a;
                if (!m)
                    return 9;
                const x = (_a = m.who[w.uid]) !== null && _a !== void 0 ? _a : "", mine = x && x[0] !== "-" && x[0] !== "?";
                return m.st === "ended" ? mine ? 4 : 5 : mine ? 0 : x[0] === "?" ? 1 : x ? 2 : 3;
            };
            let best = -1;
            M.forEach((m, i) => {
                if (m && (best < 0 || near(m) < near(M[best])))
                    best = i;
            });
            return best;
        }
        list(w, now, M, at = -1, served) {
            return M.flatMap((m, i) => {
                var _a;
                if (i === at && served)
                    return [served];
                const h = m && !(m.st === "ended" && now - ((_a = m.ended) !== null && _a !== void 0 ? _a : 0) > DAY_MS) ? helloOf(m, w) : null;
                return h ? [h] : [];
            }).concat(this.live.flatMap((m) => {
                var _a;
                const h = m.st === "ended" && now - ((_a = m.ended) !== null && _a !== void 0 ? _a : 0) > DAY_MS ? null : helloOf(m, w);
                return h ? [Object.assign(Object.assign({}, h), { live: true })] : [];
            }));
        }
        beat(now, here) {
            this.doors().forEach((m, i) => {
                if (m && m.st !== "ended")
                    this.places[i].beat(now, here(m));
            });
        }
        see(w, id, cur, now) {
            const p = this.places.find((x) => { var _a; return ((_a = x.load()) === null || _a === void 0 ? void 0 : _a.s.conf.id) === id; });
            return p ? Object.assign(Object.assign({}, p.look(w, { cur }, now, null)), { day: p.load().W.DAY }) : null;
        }
        cups(w, now) {
            return this.list(w, now, this.doors());
        }
        plates() {
            return this.doors().flatMap((m) => m ? [m] : []);
        }
        keep(now) {
            for (const p of this.places) {
                const h = p.load();
                if (h && h.s.st !== "ended")
                    p.save(h, now, true);
            }
        }
        serve(w, q) {
            var _a;
            const now = this.d.now();
            if (q.past)
                return {
                    ok: true,
                    past: this.past(w)
                };
            if (q.open)
                return {
                    ok: true,
                    record: this.record(w, q.open)
                };
            const M = this.doors();
            let i, made;
            if (((_a = q.m) === null || _a === void 0 ? void 0 : _a.a) === "create") {
                const [r, p] = this.create(w, q.m, now, M);
                made = r;
                i = p ? this.places.indexOf(p) : this.pick(w, q, M);
                if (p)
                    M[i] = p.getMeta();
            }
            else
                i = this.pick(w, q, M);
            const m = M[i];
            if (!m)
                return {
                    ok: true,
                    r: made !== null && made !== void 0 ? made : (q.m ? {
                        ok: false,
                        msg: q.c ? "This competition is over." : "There is no competition now."
                    } : void 0),
                    hello: null,
                    cups: this.list(w, now, M)
                };
            const a = made ? Object.assign({ ok: true, r: made }, this.places[i].look(w, q, now, null)) : this.places[i].serve(w, q, m, now);
            return Object.assign(Object.assign({}, a), { cups: this.list(w, now, M, i, a.hello) });
        }
        create(w, m, now, M) {
            let at = null;
            const no = (msg) => ({
                ok: false,
                msg
            });
            return [(() => {
                    var _a, _b, _c, _d, _e, _f;
                    if (!w.admin)
                        return no("Only the Master can start a competition.");
                    const name = String((_a = m.name) !== null && _a !== void 0 ? _a : "").replace(/[\u0000-\u001f\u007f<>"`]/g, "").trim();
                    if (name.length < 2 || name.length > 40)
                        return no("Give the competition a name of 2 to 40 characters.");
                    const market = m.market == null ? "nifty" : String(m.market), def = Object.prototype.hasOwnProperty.call(MARKETS, market) ? MARKETS[market] : null;
                    if (!def)
                        return no("Choose a market.");
                    const inr = def.money === "₹", real = m.hours === "real";
                    const fx = inr ? void 0 : fxPrefsOf(m.fx, def), wrong = fx && FX_KEYS.find((k) => { var _a; return ((_a = m.fx) === null || _a === void 0 ? void 0 : _a[k]) != null && fx[k] !== Number(m.fx[k]); });
                    if (wrong)
                        return no(`${def.name}: the ${{
                            rate: "exchange rate",
                            lot: "size of a lot",
                            margin: "margin",
                            fee: "commission",
                            volume: "number of contracts a day"
                        }[wrong]} is outside its limits.`);
                    const price = Math.round(Number((_b = m.price) !== null && _b !== void 0 ? _b : def.history.to));
                    if (!(price >= 1e3 && price <= 2e5))
                        return no("Choose a start price between 1,000 and 2,00,000.");
                    const speed = real ? 1 : Number((_c = m.speed) !== null && _c !== void 0 ? _c : 1);
                    if (!SPEEDS.includes(speed))
                        return no("Choose 1x, 2x, 5x or 10x.");
                    const days = Math.floor(Number((_d = m.days) !== null && _d !== void 0 ? _d : 0));
                    if (!(days >= 0 && days <= 250))
                        return no("0 to 250 market days.");
                    const R0 = rolesOf(market, fx === null || fx === void 0 ? void 0 : fx.lot, 2), caps = {}, given = (_e = m.caps) !== null && _e !== void 0 ? _e : {};
                    for (const r of ROLE_LIST) {
                        const v = given[r] == null || given[r] === "" ? R0[r].capital : Number(given[r]);
                        if (!(v >= 1e4 && v <= mostCapital(market)))
                            return no(`${R0[r].name}: capital between ₹10,000 and ₹${(mostCapital(market) / 1e7).toLocaleString("en-IN")} crore.`);
                        caps[r] = Math.round(v);
                    }
                    return (_f = this.d.turn(2e4, () => {
                        const run = M.filter((x) => x && x.st !== "ended"), since = (i) => { var _a, _b; return (_b = (_a = M[i]) === null || _a === void 0 ? void 0 : _a.ended) !== null && _b !== void 0 ? _b : 0; }, free = this.places.map((_, i) => i).filter((i) => { var _a; return ((_a = M[i]) === null || _a === void 0 ? void 0 : _a.st) == null || M[i].st === "ended"; }).sort((a, b) => since(a) - since(b) || a - b).map((i) => this.places[i]).find((p) => {
                            const h = p.load();
                            return !h || h.s.st === "ended";
                        });
                        if (!free)
                            return no(`${run.length} competitions are running, the most at the same time: ${run.map((x) => x.name).join(", ")}. End one of them first.`);
                        if (run.some((x) => x.name.toLowerCase() === name.toLowerCase()))
                            return no(`${name} is running already. Choose another name.`);
                        const LET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                        let code = "";
                        for (let i = 0; i < 6; i++)
                            code += LET[this.d.random() % 32];
                        const hseed = this.d.random() % 2e9 + 1, start = real || !inr ? sessionAt(defOf(market, true), now).day : openDayFrom(def, dayAt(def, now));
                        const conf = Object.assign(Object.assign({ id: "a" + this.d.id(), name, seed: this.d.random() || 1, hseed,
                            start, price0: price, lot: inr ? 65 : 1, caps,
                            code, codeOn: m.codeOn !== false, ask: m.ask !== false, breakMs: m.timer === false ? 0 : 6e4, days, created: now, by: w.uid }, inr ? { gen: 6 } : {
                            market,
                            fx
                        }), real ? { hours: "real" } : m.alone === true ? { alone: true } : {});
                        const h = ArenaHost.create({
                            conf,
                            before: arenaBefore(hseed, start, price, 130, conf),
                            now
                        });
                        h.s.clock.speed = speed;
                        const role = m.myRole;
                        if (role && role !== "none") {
                            const a = h.req(w, {
                                a: "assign",
                                uid: w.uid,
                                name: w.name,
                                lid: w.lid,
                                role
                            }, now);
                            if (!a.ok)
                                return a;
                        }
                        const go = m.go || real ? h.req(w, { a: "start" }, now) : null;
                        if (go && real)
                            h.tick(now);
                        free.begin(w, h, now);
                        at = free;
                        return {
                            ok: true,
                            msg: real && (go === null || go === void 0 ? void 0 : go.ok) ? `${name} is ready. ${go.msg}` : m.go ? `${name} is running.` : `${name} is ready. Share the code ${code}, then press Start.`
                        };
                    })) !== null && _f !== void 0 ? _f : no("Another request is still running. Try again in a moment.");
                })(), at];
        }
        past(w) {
            var _a, _b, _c, _d, _e;
            return [...(_a = readJson(this.d.rowGet(INDEX))) !== null && _a !== void 0 ? _a : [], ...(_e = readJson((_d = (_c = (_b = this.d).other) === null || _c === void 0 ? void 0 : _c.call(_b, INDEX)) !== null && _d !== void 0 ? _d : null)) !== null && _e !== void 0 ? _e : []].sort((a, b) => b.ended - a.ended).filter((x) => w.admin || x.uids.includes(w.uid)).slice(0, 50).map((_a) => {
                var { uids } = _a, x = __rest(_a, ["uids"]);
                return (Object.assign(Object.assign({}, x), { me: null, mine: uids.includes(w.uid) }));
            });
        }
        record(w, id) {
            if (!/^a[a-z0-9]{4,16}$/i.test(id))
                return null;
            const own = this.d.rowGet(`arena/${id}/end`), row = (p) => { var _a, _b, _c; return own != null ? this.d.rowGet(p) : (_c = (_b = (_a = this.d).other) === null || _b === void 0 ? void 0 : _b.call(_a, p)) !== null && _c !== void 0 ? _c : null; }, e = readJson(own !== null && own !== void 0 ? own : row(`arena/${id}/end`));
            if (!e)
                return null;
            if (!w.admin && !e.results.some((r) => r.uid === w.uid))
                return null;
            const accounts = e.accounts.filter((a) => w.admin || a.uid === w.uid).map((a) => {
                var _a;
                const old = (_a = readJson(row(`arena/${id}/trades/${a.uid}`))) !== null && _a !== void 0 ? _a : [], have = new Set(a.closed.map((c) => c.id));
                return Object.assign(Object.assign({}, a), { closed: [...a.closed, ...old.filter((c) => !have.has(c.id))] });
            });
            return Object.assign(Object.assign({}, e), { accounts });
        }
    };
    const MP_VERSION = 3;
    exports.DAY = DAY;
    exports.DAY_STEPS = DAY_STEPS;
    exports.Keeper = Keeper;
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
    exports.zoneSource = zoneSource;
    return exports;
})({});
