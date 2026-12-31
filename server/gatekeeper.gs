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
