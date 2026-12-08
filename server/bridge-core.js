// GENERATED from tools/bridge.gs by tools/make-server.mjs — do not edit.
// eslint-disable
export function bridgeCore({ DriveApp, CacheService, LockService, PropertiesService, Utilities, UrlFetchApp, MailApp, Session, ContentService }) {
/**
 * bridge.gs — הגשר של "מכבי גבעתיים" לגוגל דרייב.
 *
 * רץ בחשבון הגוגל של המנהל ומחזיק את כל נתוני העונה בתיקייה אחת בדרייב.
 * אף משתמש לא מתחבר לגוגל: האפליקציה פונה לגשר, והגשר מחליט מי רשאי מה.
 * הדפוס הגיע מ-family-vault, עם הבדל מהותי אחד: שם הסוד היה בידי המשתמש
 * היחיד, וכאן כתובת הגשר **ציבורית** — היא יושבת בקוד האפליקציה, שכל מי
 * שפותח את האתר מקבל. לכן שום דבר לא מוגן על ידי הכתובת, והכל נבדק כאן:
 *
 *   מכשיר לא מוכר   → יכול רק לבקש גישה ולשאול מה מצב הבקשה שלו.
 *   מכשיר מאושר     → יכול לקרוא את נתוני העונה ולצפות במשחק החי. לא לכתוב.
 *   מכשיר שולט      → מכשיר מאושר שמימש קוד חד-פעמי מהמנהל: מעדכן את
 *                      המשחק החי הנוכחי בלבד, ורק עד שהוא מסתיים.
 *   מכשיר מאמן      → מכשיר מאושר שהמנהל סימן כמאמן: קורא גם את דקות
 *                      המשחק, וכותב רק את נתוני המאמן (רף ונוכחות).
 *   קוד מנהל        → קורא, כותב, ומאשר / דוחה / מבטל גישה.
 *
 * מכשיר מזוהה במפתח אקראי שנוצר בדפדפן ונשמר בו. הגשר לא שומר את המפתח
 * עצמו אלא גיבוב שלו, כך שמי שרואה את קובץ ההרשאות בדרייב לא יכול להתחזות
 * לאף מכשיר.
 *
 * ---------- התקנה, פעם אחת ----------
 *
 *   1. script.google.com → New project → מדביקים את כל הקובץ הזה.
 *   2. Project Settings (גלגל שיניים) → Script properties → Add property:
 *        Property: ADMIN_CODE
 *        Value:    קוד מנהל — 12 תווים לפחות. זה הקוד שתקליד באפליקציה.
 *      הקוד לא נכתב בקובץ בכוונה: הקובץ הזה נמצא בריפו ציבורי.
 *   3. Deploy → New deployment → סוג: Web app
 *        Execute as:      Me
 *        Who has access:  Anyone
 *   4. מאשרים את ההרשאות במסך של גוגל.
 *   5. מעתיקים את כתובת ה-Web app (מסתיימת ב-/exec) ל-src/config.js.
 *
 * אחרי כל שינוי בקובץ: Deploy → Manage deployments → עריכה → New version.
 * בלי זה הכתובת ממשיכה להריץ את הגרסה הקודמת.
 *
 * להחלפת קוד המנהל: משנים את ADMIN_CODE ב-Script properties. אין צורך
 * בפריסה מחדש, והקוד הישן מפסיק לעבוד מיד.
 */

const ROOT_NAME = 'MGivatayim';
const MARKER = 'mgivatayim-root';
const SEASON_FILE = 'season.json';
const ACCESS_FILE = 'access.json';
const LIVE_FILE = 'live.json';
const COACH_FILE = 'coach.json';
const MESSAGE_FILE = 'message.json';
const LEAGUE_FILE = 'league.json';
const FEED_FILE = 'coach-feed.json';

const MIN_ADMIN_CODE = 12;
const MIN_DEVICE_KEY = 32;
const MAX_NAME = 40;
/* תקרה לבקשות ממתינות. הבקשה עצמה פתוחה לכל מי שמחזיק את הכתובת, ובלי
   תקרה מישהו יכול להציף את רשימת האישורים של המנהל. */
const MAX_PENDING = 40;
const MAX_SEASON_BYTES = 400 * 1024;
/* "נראה לאחרונה" מתעדכן לכל היותר פעם ביום, כדי שקריאה רגילה לא תהפוך
   לכתיבה לדרייב בכל פתיחה של האפליקציה. */
const SEEN_EVERY_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_S = 6 * 60 * 60;
const MAX_LIVE_BYTES = 200 * 1024;
const POSTER_DIR = 'posters';
const MAX_POSTER_BYTES = 1500 * 1024;
/* בלי User-Agent של דפדפן, פייסבוק ואינסטגרם מחזירות דף בלי תגיות og. */
const FETCH_OPTS = { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WhatsApp/2.0)' } };
/* קוד השליטה נבחר על ידי המנהל במקום, ולכן הוא יכול להיות קצר. מה שמגן
   עליו הוא התקרה: אחרי חמישה ניסיונות שגויים הוא נמחק, ומי שמנחש מקבל
   חמש הזדמנויות ולא מיליון. */
const MIN_LIVE_CODE = 4;
const MAX_LIVE_CODE = 24;
const MAX_CODE_ATTEMPTS = 5;
// A parent's own entry code (the owner, 1.88.3: a parent who clears Chrome's
// data loses the device key and asked again each time). Eight characters of
// RECOVERY_ABC, made in the manager's browser (crypto) and stored here as a
// hash. Wrong codes from anyone, in the last hour, stop the guessing at
// MAX_RECOVERY_FAILS: a device key is the asker's to choose, so a limit per
// device would stop nothing.
const RECOVERY_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const RECOVERY_LEN = 8;
const MAX_RECOVERY_FAILS = 20;
/* רף הדקות למשחק כשהמאמן עוד לא קבע אחר. */
const DEFAULT_MIN_MINUTES = 20;
const MAX_MIN_MINUTES = 200;
const MAX_ABSENT = 80;
const ROLES = ['parent', 'coach', 'player'];
/* קישורים להורים — תשלום, טופס, אישור רפואי, הסעות, חנות — לא נשלחים לשחקן. */
const PARENT_LINK_ICONS = ['card', 'doc', 'medical', 'bus', 'cart'];
const GALLERY_FILE = 'gallery.json';
const GALLERY_MODES = ['open', 'review', 'closed'];
const HIDE_WHY = ['mine', 'unfit'];
const MAX_GALLERY_ITEMS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SIGN_TTL_S = 60 * 60;
const MAX_SIGNS_PER_HOUR = 80;
const UPLOAD_FORMATS = { image: 'jpg,jpeg,png,webp,heic,heif', video: 'mp4,mov,m4v,webm,3gp' };
/* מי צופה עכשיו: מסך הלייב שואל כל 4 שניות. מכשיר שלא שאל חצי דקה —
   סגר את המסך או שהטלפון בכיס. */
const WATCH_FRESH_MS = 30 * 1000;
const WATCH_TTL_S = 120;

/* ---------- הכניסה ---------- */

function doPost(e) {
  // The move to the Cloudflare server (tools/move.gs, a second file in the
  // same Apps Script project): while moving, writes wait; after it, this
  // deployment passes requests on, and does the owner's errands for the
  // server. Without move.gs — and on the server itself — there is no gate.
  if (typeof gate_ === 'function') {
    const gated = gate_(e);
    if (gated) return gated;
  }
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_({ ok: true, result: handle_(req) });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err), code: (err && err.code) || 'error' });
  }
}

/* GET קיים רק כדי שפתיחת הכתובת בדפדפן תגיד משהו מובן במקום שגיאה. */
function doGet() {
  return json_({ ok: true, result: { service: 'mgivatayim-bridge' } });
}

function handle_(req) {
  switch (req.action) {
    // מכשיר — בלי קוד מנהל
    case 'hello':         return hello_(req);
    case 'requestAccess': return requestAccess_(req);
    case 'redeemCode':    return redeemCode_(req);
    case 'getSeason':     return getSeason_(req);
    case 'getLive':       return getLive_(req);
    case 'getPoster':     return getPoster_(req);
    case 'claimLive':     return claimLive_(req);
    case 'getGallery':    return getGallery_(req);
    case 'signUpload':    return signUpload_(req);
    case 'addGalleryItem': return addGalleryItem_(req);
    case 'hideGalleryItem': return hideGalleryItem_(req);
    case 'deleteGalleryItem': return deleteGalleryItem_(req);
    // מאמן או מנהל
    case 'setCoachMatch': return setCoachMatch_(req);
    case 'setAway':       return setAway_(req);
    case 'tagMe':         return tagMe_(req);
    case 'setTrainingChange': return setTrainingChange_(req);
    case 'setMessage':    return setMessage_(req);
    // שולט במשחק (מנהל או מכשיר שמימש קוד)
    case 'putLive':       return putLive_(req);
    case 'finishLive':    return finishLive_(req);
    // מנהל
    case 'adminPing':     return adminPing_(req);
    case 'listUsers':     return listUsers_(req);
    case 'setStatus':     return setStatus_(req);
    case 'setRole':       return setRole_(req);
    case 'renameUser':    return renameUser_(req);
    case 'removeUser':    return removeUser_(req);
    case 'replaceUser':   return replaceUser_(req);
    case 'setEntryCode':  return setEntryCode_(req);
    case 'putSeason':     return putSeason_(req);
    case 'putLeague':     return putLeague_(req);
    // מי שמחזיק את סוד הליגה (השליחה היומית לשרת)
    case 'pushLeague':    return pushLeague_(req);
    // מי שמחזיק את סוד הודעות המאמן (אינסטינקט) — רק הנקודה הזו
    case 'pushCoach':     return pushCoach_(req);
    case 'makePoster':    return makePoster_(req);
    case 'expandMapLink': return expandMapLink_(req);
    case 'putLogo':       return putLogo_(req);
    case 'startLive':     return startLive_(req);
    case 'publishLive':   return publishLive_(req);
    case 'setLiveCode':   return setLiveCode_(req);
    case 'clearLiveControl': return clearLiveControl_(req);
    case 'clearLive':     return clearLive_(req);
    case 'restoreGalleryItem': return restoreGalleryItem_(req);
    case 'setGallery':    return setGallery_(req);
    case 'tagGalleryItem': return tagGalleryItem_(req);
    case 'blockUploader': return blockUploader_(req);
    case 'grantQuota': return grantQuota_(req);
    default: throw fail_('פעולה לא מוכרת: ' + req.action, 'bad_action');
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function fail_(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/* ---------- זהות ---------- */

function adminCode_() {
  const code = PropertiesService.getScriptProperties().getProperty('ADMIN_CODE') || '';
  /* שתי הודעות ולא אחת: "לא הוגדר" ו"קצר מדי" הן תקלות שונות, והודעה אחת
     לשתיהן שולחת את המנהל לחפש במקום הלא נכון. */
  if (!code) throw fail_('קוד מנהל לא הוגדר בגשר (Script properties → ADMIN_CODE)', 'setup');
  if (code.length < MIN_ADMIN_CODE) {
    throw fail_('קוד המנהל בגשר קצר מדי — ' + code.length + ' תווים, נדרשים ' + MIN_ADMIN_CODE, 'setup');
  }
  return code;
}

/* השוואה בזמן קבוע, כדי שזמן התגובה לא ילמד כמה תווים מהקוד נוחשו נכון. */
function sameString_(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function isAdmin_(req) {
  return !!req.adminCode && sameString_(req.adminCode, adminCode_());
}

function requireAdmin_(req) {
  if (!isAdmin_(req)) throw fail_('קוד מנהל שגוי', 'bad_code');
}

function hash_(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return digest.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 32);
}

function deviceId_(req) {
  const key = String(req.deviceKey || '');
  if (key.length < MIN_DEVICE_KEY) throw fail_('מזהה מכשיר לא תקין', 'bad_device');
  return hash_(key);
}

/* מי פונה: מנהל, או מכשיר מאושר. כל השאר נעצרים כאן. */
function viewer_(req) {
  if (isAdmin_(req)) return { admin: true, coach: true, id: null, name: 'המנהל' };
  const id = deviceId_(req);
  const u = access_().users[id];
  if (!u || u.status !== 'approved') throw fail_('אין גישה', 'not_approved');
  return { admin: false, coach: u.role === 'coach', player: u.role === 'player', id: id, name: u.name, user: u };
}

/* דקות המשחק ונתוני המאמן: למנהל ולמכשיר שהמנהל סימן כמאמן. */
/* שחקן (ילד בן 11) צופה — לא מעלה לגלריה, לא מסתיר בה ולא מתעד משחק. */
function notPlayer_(who) {
  if (who.player) throw fail_('אין הרשאה', 'player');
  return who;
}

function requireCoach_(req) {
  const who = viewer_(req);
  if (!who.coach) throw fail_('אין הרשאה', 'not_coach');
  return who;
}

/* ---------- התיקייה ----------
   מסומנת ב-description ולא נשענת על מזהה שמור — כך היא נמצאת מחדש גם
   אחרי שינוי שם או העברה בתוך הדרייב. */

function root_() {
  const it = DriveApp.getFoldersByName(ROOT_NAME);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed() && f.getDescription() === MARKER) return f;
  }
  const made = DriveApp.createFolder(ROOT_NAME);
  made.setDescription(MARKER);
  return made;
}

/* A file found by name costs a walk: the root folder by name and its
   description, then the file by name — Drive calls on every write, under
   the lock, while a live match is being sent. The id found is kept in the
   cache; a file trashed or gone since then is looked up again. */
function file_(name) {
  const cache = CacheService.getScriptCache();
  const known = cache.get('fid:' + name);
  if (known) {
    try { const f = DriveApp.getFileById(known); if (!f.isTrashed()) return f; } catch (e) { /* gone: look it up */ }
  }
  const it = root_().getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) { cache.put('fid:' + name, f.getId(), CACHE_TTL_S); return f; }
  }
  return null;
}

/* The cache keeps up to 100KB under a key, counted in bytes, and a Hebrew
   letter is two of them. A file measured in characters passed for small
   and was refused: the Drive write done, the request failed anyway, and the
   cache kept serving the copy from before it for hours. A file past one
   piece — the season by mid-season, the gallery — is kept in pieces under
   one tag, so reading it is not a trip to Drive every time. */
const CACHE_PIECE = 90 * 1024;
function pieces_(text) {
  const out = [];
  let from = 0, bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const w = c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xD800 && c < 0xDC00 ? 4 : 3;
    if (bytes + w > CACHE_PIECE) { out.push(text.slice(from, i)); from = i; bytes = 0; }
    bytes += w;
    if (w === 4) i++;   // the pair's second half: never split from the first
  }
  out.push(text.slice(from));
  return out;
}

function cacheText_(cache, name) {
  const hit = cache.get(name);
  if (!hit || hit.charAt(0) !== '\u0000') return hit;
  const head = hit.slice(1).split(':');
  const keys = [];
  for (let i = 0; i < Number(head[0]); i++) keys.push(name + '#' + head[1] + '#' + i);
  const got = cache.getAll(keys);
  return keys.every((k) => got[k] != null) ? keys.map((k) => got[k]).join('') : null;
}

function cacheKeep_(cache, name, text) {
  try {
    const parts = pieces_(text);
    if (parts.length === 1) { cache.put(name, text, CACHE_TTL_S); return; }
    const tag = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const all = {};
    parts.forEach((p, i) => { all[name + '#' + tag + '#' + i] = p; });
    cache.putAll(all, CACHE_TTL_S);
    // The head last: a reader finds all of the new pieces, or the old copy.
    cache.put(name, '\u0000' + parts.length + ':' + tag, CACHE_TTL_S);
  } catch (e) {
    try { cache.remove(name); } catch (e2) { /* nothing left to serve */ }
  }
}

function readJson_(name, fallback) {
  const cache = CacheService.getScriptCache();
  const hit = cacheText_(cache, name);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* a torn copy: Drive has the file */ } }
  const f = file_(name);
  const text = f ? f.getBlob().getDataAsString('UTF-8') : null;
  if (text) cacheKeep_(cache, name, text);
  return text ? JSON.parse(text) : fallback;
}

function writeJson_(name, obj) {
  const text = JSON.stringify(obj);
  const cache = CacheService.getScriptCache();
  const f = file_(name);
  if (f) f.setContent(text);
  else cache.put('fid:' + name, root_().createFile(name, text, 'application/json').getId(), CACHE_TTL_S);
  cacheKeep_(cache, name, text);
}

/* כל כתיבה עוברת במנעול. שני הורים שמבקשים גישה באותה שנייה היו אחרת
   קוראים את אותה רשימה, מוסיפים כל אחד את עצמו, ורק האחרון נשמר. */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw fail_('הגשר עסוק — נסו שוב בעוד רגע', 'busy');
  try { return fn(); } finally { lock.releaseLock(); }
}

function access_() {
  const a = readJson_(ACCESS_FILE, null);
  return a && a.users ? a : { users: {} };
}

/* ---------- מכשיר ---------- */

function hello_(req) {
  const id = deviceId_(req);
  const u = access_().users[id];
  return { status: u ? u.status : 'none', name: u ? u.name : '' };
}

function requestAccess_(req) {
  const id = deviceId_(req);
  const name = String(req.name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!name) throw fail_('צריך למלא שם', 'bad_name');
  // Who the requester says they are (the owner's request): a coach or a player,
  // else a parent. Only asked — the role applies when the manager approves,
  // and the manager sees it on the request first (setStatus_).
  const asked = req.role === 'coach' || req.role === 'player' ? req.role : null;

  return withLock_(() => {
    const a = access_();
    const u = a.users[id];
    if (u && u.status === 'approved') return { status: 'approved', name: u.name };
    if (u && u.status === 'pending') {
      u.name = name;
      if (asked) u.asked = asked; else delete u.asked;
      writeJson_(ACCESS_FILE, a);
      return { status: 'pending', name: name };
    }
    const pending = Object.keys(a.users).filter((k) => a.users[k].status === 'pending').length;
    if (pending >= MAX_PENDING) throw fail_('יש יותר מדי בקשות ממתינות. פנו למנהל.', 'too_many');
    a.users[id] = { name: name, status: 'pending', requestedAt: new Date().toISOString() };
    if (asked) a.users[id].asked = asked;
    writeJson_(ACCESS_FILE, a);
    notifyRequest_(name + (asked ? ' (' + (asked === 'coach' ? 'מאמן' : 'שחקן') + ')' : ''), pending + 1);
    return { status: 'pending', name: name };
  });
}

/* מייל למנהל על בקשת גישה חדשה (בקשת בעל הריפו) — רק על בקשה חדשה, לא על
   שליחה חוזרת מאותו מכשיר. כתובת הגשר ציבורית, ולכן לכל היותר מייל אחד בכל
   MAIL_EVERY_S: בקשות מזויפות לא יציפו את התיבה ולא יגמרו את מכסת המיילים
   היומית. הנמען: NOTIFY_EMAIL ב-Script properties, אחרת בעל החשבון שהגשר רץ
   בו; "off" מכבה. טקסט רגיל, לא HTML — השם מגיע מהמבקש. מייל שנכשל לא מכשיל
   את הבקשה. דורש הרשאת שליחת מייל: גוגל מבקש לאשר בפריסה הראשונה אחרי. */
const MAIL_EVERY_S = 10 * 60;
const APP_URL = 'https://lironcon2015-prog.github.io/MGivatayim/';
function mailTo_() {
  const set = String(PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL') || '').trim();
  if (set.toLowerCase() === 'off') return '';
  return set || Session.getEffectiveUser().getEmail();
}

function notifyRequest_(name, pending) {
  try {
    const to = mailTo_();
    if (!to) return;
    const cache = CacheService.getScriptCache();
    if (cache.get('mail:access')) return;
    cache.put('mail:access', '1', MAIL_EVERY_S);
    const waiting = pending > 1 ? '\n\nממתינות עכשיו ' + pending + ' בקשות.' : '';
    MailApp.sendEmail(to, 'בקשת גישה חדשה: ' + name,
      'התקבלה בקשת גישה לאפליקציה של הקבוצה: ' + name + '.' + waiting +
      '\n\nלאישור: ניהול ← גישה\n' + APP_URL + '#/admin');
  } catch (e) { /* המנהל יראה את הבקשה באפליקציה גם בלי מייל */ }
}

function getSeason_(req) {
  const who = viewer_(req);
  if (!who.admin) {
    const id = who.id;
    const u = who.user;
    const now = Date.now();
    if (!u.lastSeen || now - Date.parse(u.lastSeen) > SEEN_EVERY_MS) {
      try {
        withLock_(() => {
          const fresh = access_();
          if (fresh.users[id]) {
            fresh.users[id].lastSeen = new Date(now).toISOString();
            writeJson_(ACCESS_FILE, fresh);
          }
        });
      } catch (e) { /* "נראה לאחרונה" לא שווה כישלון של קריאה */ }
    }
  }
  const role = who.admin ? 'admin' : who.coach ? 'coach' : who.player ? 'player' : 'parent';
  const s = readJson_(SEASON_FILE, null) || { version: 0, updatedAt: null, season: null };
  const message = message_();
  const league = league_();
  /* שחקן: מה שהורה מקבל, בלי מה שמדרג ילדים ובלי מה שנכתב להורים, ועם
     הנתונים שלו בלבד (me). */
  if (who.player) {
    const out = Object.assign(forPlayers_(s, who.user.pid || null), { role: role, message: message, league: league });
    out.me.away = awayFor_(who.user.pid || null);
    return out;
  }
  /* מאמן מקבל את העונה המלאה, עם הדקות, ואת נתוני המאמן. הורה לא מקבל
     אף אחד מהם. */
  if (!who.coach) return Object.assign(forParents_(s), { role: role, message: message, league: league });
  return Object.assign({}, s, { role: role, coach: coach_(), message: message, league: league });
}

/* דקות משחק לשחקן — למנהל בלבד. ההסתרה כאן ולא בממשק: מה שמגיע לטלפון
   של הורה ניתן לקריאה. יורדות גם הדקות הידניות וגם ההרכבים הפותחים של
   משחקים שהסתיימו, כי מהם (עם החילופים) הדקות מחושבות. האירועים נשארים —
   מהם בנויים ציר הזמן והכובשים. */
function forParents_(s) {
  const out = JSON.parse(JSON.stringify(s));
  const season = out.season || {};
  (season.players || []).forEach((p) => { delete p.minutes; });
  (season.matches || []).forEach((m) => { delete m.lineup; });
  return out;
}

/* לשחקן (בקשת בעל הריפו): בלי טבלת מובילים — הבסיס הידני של שערים ובישולים
   יורד לכל שחקן חוץ ממנו; בלי "תמונת מצב" (טקסט שהמנהל כותב להורים); בלי
   קישורי ההורים. מי הבקיע בכל משחק נשאר — אלה האירועים, המשחק עצמו. מספר
   המשחקים שלו נספר כאן, מההרכבים, לפני שהם יורדים: רק הספירה שלו יוצאת,
   בלי הרכבים ובלי דקות. משחק אימון לא נספר, כמו בכל נתון אחר. */
function forPlayers_(s, pid) {
  let games = 0;
  ((s.season || {}).matches || []).forEach((m) => {
    if (!pid || m.friendly === true) return;
    const inLineup = (m.lineup || []).some((l) => l && l.pid === pid);
    const cameOn = (m.events || []).some((e) => e && e.type === 'sub' && e.in === pid);
    const named = (m.goals || []).some((g) => g && (g.scorer === pid || g.assist === pid));
    const scored = (m.events || []).some((e) => e && e.type === 'goal' && (e.scorer === pid || e.assist === pid));
    if (inLineup || cameOn || named || scored) games++;
  });
  const out = forParents_(s);
  const season = out.season || {};
  (season.players || []).forEach((p) => {
    const key = p.id || 'n:' + String(p.name || '').trim();
    if (key !== pid) { delete p.goals; delete p.assists; }
  });
  delete season.analysis;
  season.links = (season.links || []).filter((l) => PARENT_LINK_ICONS.indexOf(String((l && l.icon) || '')) < 0);
  /* הכרטיס שלו (בעל הריפו): בכל משחק לייב — באילו עמדות שיחק, ומשחקי לייב
     שלא שיחק בהם. רק שמות עמדות יוצאים, בלי זמנים ובלי הרכבים. */
  const positions = {}, missed = [];
  ((s.season || {}).matches || []).forEach((m) => {
    if (!pid || !m || !m.liveId || !Array.isArray(m.lineup)) return;
    const got = positionsPlayed_(m)[pid];
    if (got) positions[String(m.liveId)] = got; else missed.push(String(m.liveId));
  });
  out.me = { pid: pid, games: games, positions: positions, missed: missed };
  return out;
}

/* איפה כל שחקן שיחק במשחק שהסתיים, לפי הסדר: ההרכב, החילופים ושינויי המערך.
   עמדה של פחות מ-5 דקות לא נספרת; מי שלא החזיק אף אחת כך — הארוכה שלו.
   זהה ל-positionsPlayed ב-src/live/model.js (tests/units.mjs משווה). */
const POS_MIN_MS = 5 * 60000;
function positionsPlayed_(m) {
  const format = Array.isArray(m.format) ? m.format : [];
  const events = (Array.isArray(m.events) ? m.events : []).filter((e) => e && typeof e === 'object');
  const lengths = format.map((_, p) => {
    const end = events.find((e) => e.type === 'period_end' && e.period === p);
    return end ? Number(end.atMs) || 0 : 0;
  });
  const held = {}, order = {}, field = {};
  const stand = (pid, pos) => {
    if (!pid || !pos) return;
    field[pid] = pos;
    if (!held[pid]) { held[pid] = {}; order[pid] = []; }
    if (!(pos in held[pid])) { held[pid][pos] = 0; order[pid].push(pos); }
  };
  (Array.isArray(m.lineup) ? m.lineup : []).forEach((l) => { if (l) stand(l.pid, l.pos); });
  const changes = events.map((e, i) => ({ e: e, i: i })).filter((x) => x.e.type === 'sub' || x.e.type === 'shape')
    .sort((a, b) => a.e.period - b.e.period || a.e.atMs - b.e.atMs || a.i - b.i).map((x) => x.e);
  const credit = (d) => { if (d > 0) Object.keys(field).forEach((pid) => { held[pid][field[pid]] += d; }); };
  const apply = (e) => {
    if (e.type === 'shape') {
      (e.moves || []).forEach((mv) => { if (mv && field[mv.pid]) stand(mv.pid, mv.pos); });
      return;
    }
    // As M.takes: a sub bringing on a player already there is left out.
    if (!e.in || !field[e.out] || field[e.in]) return;
    const pos = e.pos || field[e.out];
    delete field[e.out];
    stand(e.in, pos);
  };
  let k = 0;
  for (let p = 0; p < format.length; p++) {
    const L = lengths[p];
    let cursor = 0;
    while (k < changes.length && changes[k].period < p) apply(changes[k++]);
    while (k < changes.length && changes[k].period === p) {
      const at = Math.min(Math.max(changes[k].atMs, 0), L);
      credit(at - cursor);
      cursor = at;
      apply(changes[k++]);
    }
    credit(L - cursor);
  }
  while (k < changes.length) apply(changes[k++]);
  const out = {};
  Object.keys(held).forEach((pid) => {
    const long = order[pid].filter((pos) => held[pid][pos] >= POS_MIN_MS);
    out[pid] = long.length ? long : [order[pid].reduce((a, b) => (held[pid][b] > held[pid][a] ? b : a))];
  });
  return out;
}

/* ---------- הודעה לקבוצה ----------
   שורה אחת שהמאמן או המנהל כותבים, וכולם רואים (בקשת בעל הריפו). קובץ משלה
   ולא בעונה: המאמן לא כותב לעונה, ושמירה שלה לא צריכה להתנגש בעריכה של המנהל. */
function message_() {
  const m = readJson_(MESSAGE_FILE, null);
  return m && m.text ? { text: String(m.text), at: m.at || null } : null;
}

function setMessage_(req) {
  requireCoach_(req);
  const text = String(req.text == null ? '' : req.text).replace(/\s+/g, ' ').trim().slice(0, 300);
  return withLock_(() => {
    const next = text ? { text: text, at: new Date().toISOString() } : { text: '', at: null };
    writeJson_(MESSAGE_FILE, next);
    return { message: next.text ? next : null };
  });
}

/* ---------- טבלת הליגה ----------
   קובץ טקסט מאתר וואלה: כל המשחקים והטבלה של הליגה (בעל הריפו). הוא מגיע
   בשליחה יומית לשרת (pushLeague, עם הסוד LEAGUE_TOKEN), או בהדבקה של המנהל
   (putLeague). כולם רואים אותו — מידע ציבורי. קובץ שלא עבר את הבדיקה לא
   מחליף את הקודם: עדיף נתון של אתמול מטבלה חסרה. כל שדה נבנה מחדש עם טיפוס
   כפוי, כי השמות נוחתים ב-HTML אצל כל הצופים. */
const MAX_LEAGUE_BYTES = 200 * 1024;
const MIN_LEAGUE_TOKEN = 24;
const LEAGUE_GAMES_HEAD = 'ROUND|DATE|TIME|HOME|AWAY|SCORE|STATUS';
const LEAGUE_TABLE_HEAD = 'POS|TEAM|P|W|D|L|GF|GA|GD|PTS';

function league_() {
  const l = readJson_(LEAGUE_FILE, null);
  return l && Array.isArray(l.table) && l.table.length ? l : null;
}

function utf8Bytes_(text) {
  text = String(text);
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xD800 && c < 0xDC00) { bytes += 4; i++; } else bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
  }
  return bytes;
}

function parseLeague_(text) {
  const bad = (line, why) => fail_((line ? 'שורה ' + line + ': ' : '') + why, 'bad_league');
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map((l, i) => ({ n: i + 1, t: l.trim() })).filter((l) => l.t);
  if (!lines.length) throw bad(0, 'הקובץ ריק');
  if (lines[lines.length - 1].t !== '[END]') throw bad(0, 'הקובץ לא שלם: חסרה שורת [END] בסוף');
  const cut = (t) => t.split('|').map((x) => x.trim());
  const name = (v, line) => {
    const t = String(v || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 80) throw bad(line, 'שם קבוצה חסר או ארוך מדי');
    return t;
  };
  const int = (v, line, what) => {
    if (!/^[+-]?\d{1,4}$/.test(v)) throw bad(line, what + ' אינו מספר: ' + v);
    return Number(v);
  };
  const out = { league: { id: '', name: '' }, team: '', reportDate: '', games: [], table: [] };
  let part = 'head';
  for (const l of lines.slice(0, -1)) {
    if (l.t === '[GAMES]' || l.t === '[TABLE]') {
      part = l.t === '[GAMES]' ? 'games-head' : 'table-head';
      continue;
    }
    if (l.t === '[END]') throw bad(l.n, '[END] באמצע הקובץ');
    const f = cut(l.t);
    if (part === 'head') {
      if (f[0] === 'LEAGUE') out.league = { id: String(f[1] || '').slice(0, 20), name: String(f[2] || '').slice(0, 80) };
      else if (f[0] === 'TEAM') out.team = name(f[1], l.n);
      else if (f[0] === 'REPORT_DATE') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f[1] || '')) throw bad(l.n, 'תאריך הדוח לא בצורה YYYY-MM-DD');
        out.reportDate = f[1];
      }
      continue;
    }
    if (part === 'games-head' || part === 'table-head') {
      const want = part === 'games-head' ? LEAGUE_GAMES_HEAD : LEAGUE_TABLE_HEAD;
      if (f.join('|') !== want) throw bad(l.n, 'שורת הכותרות צריכה להיות ' + want);
      part = part === 'games-head' ? 'games' : 'table';
      continue;
    }
    if (part === 'games') {
      if (f.length !== 7) throw bad(l.n, 'במשחק צריכים להיות 7 שדות');
      const round = (f[0].match(/\d{1,3}/) || [null])[0];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f[1])) throw bad(l.n, 'תאריך לא בצורה YYYY-MM-DD');
      if (f[2] && !/^\d{1,2}:\d{2}$/.test(f[2])) throw bad(l.n, 'שעה לא בצורה HH:MM');
      const blank = f[5] === '-' || f[5] === '';
      const sc = blank ? null : f[5].match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
      if (!blank && !sc) throw bad(l.n, 'תוצאה לא בצורה 5-2 או -');
      out.games.push({
        round: round == null ? null : Number(round), date: f[1],
        // 00:00 is the site's "not set yet".
        time: f[2] && f[2] !== '00:00' ? (f[2].length === 4 ? '0' + f[2] : f[2]) : '',
        home: name(f[3], l.n), away: name(f[4], l.n),
        hg: sc ? Number(sc[1]) : null, ag: sc ? Number(sc[2]) : null,
      });
      if (out.games.length > 400) throw bad(l.n, 'יותר מדי משחקים');
      continue;
    }
    if (part === 'table') {
      if (f.length !== 10) throw bad(l.n, 'בשורת טבלה צריכים להיות 10 שדות');
      out.table.push({
        pos: int(f[0], l.n, 'המקום'), team: name(f[1], l.n),
        p: int(f[2], l.n, 'משחקים'), w: int(f[3], l.n, 'ניצחונות'), d: int(f[4], l.n, 'תיקו'), l: int(f[5], l.n, 'הפסדים'),
        gf: int(f[6], l.n, 'שערי זכות'), ga: int(f[7], l.n, 'שערי חובה'), gd: int(f[8], l.n, 'הפרש'), pts: int(f[9], l.n, 'נקודות'),
      });
      if (out.table.length > 30) throw bad(l.n, 'יותר מדי קבוצות בטבלה');
      continue;
    }
  }
  if (out.table.length < 2) throw bad(0, 'חסרה הטבלה ([TABLE])');
  const teams = out.table.map((r) => r.team);
  if (!out.team) throw bad(0, 'חסרה שורת TEAM');
  if (teams.indexOf(out.team) < 0) throw bad(0, 'הקבוצה שלנו (' + out.team + ') לא בטבלה');
  for (const g of out.games) {
    for (const t of [g.home, g.away]) if (teams.indexOf(t) < 0) throw bad(0, 'קבוצה במשחקים שאינה בטבלה: ' + t);
  }
  return out;
}

function saveLeague_(text, via) {
  if (utf8Bytes_(text) > MAX_LEAGUE_BYTES) throw fail_('הקובץ גדול מדי', 'too_big');
  const parsed = parseLeague_(text);
  return withLock_(() => {
    const next = Object.assign(parsed, { updatedAt: new Date().toISOString(), via: via });
    writeJson_(LEAGUE_FILE, next);
    return { updatedAt: next.updatedAt, reportDate: next.reportDate, games: next.games.length, teams: next.table.length };
  });
}

function putLeague_(req) {
  requireAdmin_(req);
  return saveLeague_(req.text, 'manual');
}

/* השליחה היומית: סוד ארוך ב-Script properties (LEAGUE_TOKEN), לא קוד המנהל —
   מי ששולח את הקובץ לא צריך לקרוא שום דבר אחר. */
function pushLeague_(req) {
  const token = PropertiesService.getScriptProperties().getProperty('LEAGUE_TOKEN') || '';
  if (token.length < MIN_LEAGUE_TOKEN || !sameString_(String(req.token || ''), token)) throw fail_('סיסמה שגויה', 'bad_token');
  return saveLeague_(req.text, 'auto');
}

/* ---------- הודעות המאמן (אינסטינקט) ----------
   אותו רעיון כמו פיד הליגה: מי שמחזיק סוד אחד (COACH_TOKEN) שולח אירועים
   מובנים, והגשר מעדכן את העונה. אין לו קוד מנהל ואין לו קריאה לשום דבר אחר.
   התאריך מגיע מוחלט (YYYY-MM-DD) — "יום חמישי הבא" מתורגם אצלו, לא כאן.
   המזהה הוא הנושא + התאריך (training:2026-12-08, game:2026-12-10): שינוי
   שעה וביטול מעדכנים את אותו אימון, הסעה מעדכנת את אותו משחק.
   dryRun מחזיר מה היה משתנה ולא כותב. הטקסט המקורי נשמר ליד האירוע, לא על המסך. */
const MIN_COACH_TOKEN = 24;
const MAX_COACH_EVENTS = 20;
const MAX_COACH_TEXT = 2000;
const MAX_FEED_EVENTS = 120;
const COACH_TYPES = { training: 1, game: 1, cancel: 1, time: 1, transport: 1 };
const COACH_DATE = /^\d{4}-\d{2}-\d{2}$/;

function coachClip_(v, n) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
}

function coachTime_(v) {
  if (v == null || String(v).trim() === '') return '';
  const t = String(v).trim();
  if (!HHMM.test(t)) throw fail_('שעה לא תקינה: ' + t, 'bad_time');
  return t;
}

function coachDate_(v) {
  const d = String(v == null ? '' : v).trim();
  if (!COACH_DATE.test(d)) throw fail_('תאריך חייב להיות YYYY-MM-DD', 'bad_date');
  const p = d.split('-');
  const dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  if (dt.getUTCFullYear() !== +p[0] || dt.getUTCMonth() !== +p[1] - 1 || dt.getUTCDate() !== +p[2]) {
    throw fail_('תאריך לא קיים', 'bad_date');
  }
  return d;
}

function coachWeekday_(iso) {
  const p = iso.split('-');
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
}

function coachWords_(s) {
  return String(s || '').replace(/[״"'׳`.`]/g, '').replace(/[-–,]/g, ' ').replace(/\s+/g, ' ').trim().split(' ')
    .filter((w) => w && w.length > 1 && w !== 'הפועל' && w !== 'מכבי' && w !== 'ביתר');
}

function coachSameTeam_(a, b) {
  const A = coachWords_(a), B = coachWords_(b);
  if (!A.length || !B.length) return false;
  let n = 0;
  A.forEach((w) => { if (B.indexOf(w) >= 0) n++; });
  return n >= 2 && n * 2 >= Math.min(A.length, B.length);
}

function coachSubject_(ev) {
  if (ev.type === 'game' || ev.type === 'transport') return 'game';
  if ((ev.type === 'cancel' || ev.type === 'time') && ev.subject === 'game') return 'game';
  return 'training';
}

function coachTransportNote_(ev) {
  if (ev.notes) return ev.notes;
  const bits = [];
  if (ev.depart || ev.from) bits.push(['הסעה', ev.depart, ev.from].filter(Boolean).join(' '));
  if (ev.cost) bits.push(ev.cost.indexOf('₪') >= 0 ? ev.cost : ev.cost + ' ₪');
  if (ev.back) bits.push('חזרה ' + ev.back);
  return bits.join(' · ').slice(0, 300);
}

function normalizeCoachEvent_(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail_('אירוע לא תקין', 'bad_event');
  const type = String(raw.type || '');
  if (!COACH_TYPES[type]) throw fail_('סוג לא מוכר: ' + type, 'bad_type');
  const date = coachDate_(raw.date);
  let subject = '';
  if (raw.subject != null && String(raw.subject).trim() !== '') {
    subject = String(raw.subject).trim();
    if (subject !== 'training' && subject !== 'game') throw fail_('נושא לא מוכר', 'bad_type');
  }
  // Kickoff is a game event. type "time" only moves a training, so a game hour
  // sent this way must not look like it landed.
  if (type === 'time' && subject === 'game') throw fail_('שעת משחק נשלחת כסוג game עם time', 'bad_type');
  const place = raw.place && typeof raw.place === 'object' && !Array.isArray(raw.place) ? raw.place : null;
  const ev = {
    type: type, date: date, subject: subject,
    start: coachTime_(raw.start), end: coachTime_(raw.end), time: coachTime_(raw.time),
    arrival: coachTime_(raw.arrival), depart: coachTime_(raw.depart), back: coachTime_(raw.back),
    place: coachClip_(place ? place.name : raw.place, 80),
    address: coachClip_(place && place.address != null ? place.address : raw.address, 200),
    from: coachClip_(raw.from, 80), opponent: coachClip_(raw.opponent, 80),
    kit: coachClip_(raw.kit, 120), notes: coachClip_(raw.notes, 300),
    cost: coachClip_(raw.cost, 20), text: coachClip_(raw.text, MAX_COACH_TEXT),
    round: null, home: null, friendly: false,
  };
  if (raw.round != null && String(raw.round).trim() !== '') {
    const r = Number(raw.round);
    if (!isFinite(r) || r !== Math.floor(r) || r < 1 || r > 40) throw fail_('מחזור לא תקין', 'bad_event');
    ev.round = r;
  }
  if (raw.home === true || raw.home === false) ev.home = raw.home;
  if (raw.friendly === true) ev.friendly = true;
  if (type === 'transport') ev.notes = coachTransportNote_(ev);
  if (type === 'transport' && !ev.notes) throw fail_('אין מה לעדכן בהסעה', 'bad_event');
  if (type === 'time' && !ev.start && !ev.end) throw fail_('חסרה שעה', 'bad_time');
  ev.id = coachSubject_(ev) + ':' + date;
  return ev;
}

function coachEvents_(req) {
  let list = req.events;
  if (list == null && req.type) list = [req];
  if (!Array.isArray(list) || !list.length) throw fail_('אין אירועים', 'bad_event');
  if (list.length > MAX_COACH_EVENTS) throw fail_('יותר מדי אירועים', 'too_big');
  return list.map(normalizeCoachEvent_);
}

function coachRoutine_(season, date) {
  const day = String(coachWeekday_(date));
  const list = season.trainings || [];
  for (let i = 0; i < list.length; i++) if (list[i] && String(list[i].day) === day) return list[i];
  return null;
}

function coachPlayed_(season, f) {
  if (!f) return false;
  const key = f.date + '|' + String(f.opponent || '').trim();
  const matches = season.matches || [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (!m) continue;
    if (m.date === f.date) return true;
    if (m.fixture && (m.fixture.date + '|' + String(m.fixture.opponent || '').trim()) === key) return true;
  }
  return false;
}

function coachFindFixture_(season, id, date, opponent, round, strict) {
  const fixtures = season.fixtures || [];
  let i, f;
  for (i = 0; i < fixtures.length; i++) if (fixtures[i] && fixtures[i].feedId === id) return fixtures[i];
  for (i = 0; i < fixtures.length; i++) if ((f = fixtures[i]) && f.date === date) return f;
  if (strict) return null;
  if (round != null) {
    for (i = 0; i < fixtures.length; i++) if ((f = fixtures[i]) && f.round === round && !coachPlayed_(season, f)) return f;
  }
  if (opponent) {
    for (i = 0; i < fixtures.length; i++) {
      f = fixtures[i];
      if (f && !coachPlayed_(season, f) && coachSameTeam_(opponent, f.opponent)) return f;
    }
  }
  return null;
}

function coachCleanStored_(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: coachClip_(raw.id, 40), subject: raw.subject === 'game' ? 'game' : 'training',
    date: COACH_DATE.test(String(raw.date || '')) ? String(raw.date) : '',
    cancelled: raw.cancelled === true,
    start: HHMM.test(String(raw.start || '')) ? String(raw.start) : '',
    end: HHMM.test(String(raw.end || '')) ? String(raw.end) : '',
    time: HHMM.test(String(raw.time || '')) ? String(raw.time) : '',
    arrival: HHMM.test(String(raw.arrival || '')) ? String(raw.arrival) : '',
    place: coachClip_(raw.place, 80), address: coachClip_(raw.address, 200),
    opponent: coachClip_(raw.opponent, 80),
    round: (isFinite(raw.round) && raw.round === Math.floor(raw.round) && raw.round >= 1 && raw.round <= 40) ? raw.round : null,
    home: raw.home === true || raw.home === false ? raw.home : null,
    friendly: raw.friendly === true, kit: coachClip_(raw.kit, 120),
    notes: coachClip_(raw.notes, 300), text: coachClip_(raw.text, MAX_COACH_TEXT),
  };
}

function coachRecord_(prev, ev) {
  const rec = coachCleanStored_(prev) || {
    id: ev.id, subject: ev.id.slice(0, ev.id.indexOf(':')), date: ev.date, cancelled: false,
    start: '', end: '', time: '', arrival: '', place: '', address: '', opponent: '',
    round: null, home: null, friendly: false, kit: '', notes: '', text: '',
  };
  rec.id = ev.id;
  rec.subject = ev.id.slice(0, ev.id.indexOf(':'));
  rec.date = ev.date;
  if (ev.type === 'cancel') { rec.cancelled = true; rec.touchStatus = true; }
  if (ev.type === 'training' || ev.type === 'time' || ev.type === 'game') rec.cancelled = false;
  if (ev.type === 'game') rec.reschedule = true;
  const put = (k) => { if (ev[k]) rec[k] = ev[k]; };
  if (ev.type === 'training' || ev.type === 'time') { put('start'); put('end'); put('place'); put('address'); put('notes'); }
  if (ev.type === 'game') {
    put('time'); put('arrival'); put('place'); put('address'); put('opponent'); put('kit'); put('notes');
    if (ev.round != null) rec.round = ev.round;
    if (ev.home === true || ev.home === false) rec.home = ev.home;
    if (ev.friendly) rec.friendly = true;
  }
  if (ev.type === 'cancel') put('notes');
  if (ev.type === 'transport') { put('notes'); put('arrival'); }
  if (ev.text) rec.text = ev.text;
  rec.at = new Date().toISOString();
  return rec;
}

function coachChanges_(pairs) {
  const out = [];
  pairs.forEach((p) => {
    const from = p[1] == null ? '' : String(p[1]);
    const to = p[2] == null ? '' : String(p[2]);
    if (from !== to) out.push({ field: p[0], from: from, to: to });
  });
  return out;
}

function coachShownTraining_(season, date) {
  const routine = coachRoutine_(season, date);
  const c = (season.trainingChanges || []).filter((x) => x && x.date === date)[0];
  if (!routine && !c) return null;
  if (c && c.cancelled === true) return { cancelled: true, start: '', end: '', place: '', note: c.note || '' };
  return {
    cancelled: false,
    start: (c && c.start) || (routine && routine.start) || '',
    end: (c && c.end) || (routine && routine.end) || '',
    place: (c && c.venue && c.venue.name) || (routine && routine.venue && routine.venue.name) || '',
    note: (c && c.note) || '',
  };
}

function coachDiffTraining_(before, after) {
  if (!before && !after) return { action: 'unchanged', changes: [] };
  const b = before || { cancelled: false, start: '', end: '', place: '', note: '' };
  const a = after || { cancelled: false, start: '', end: '', place: '', note: '' };
  let changes;
  if (a.cancelled && !b.cancelled) {
    changes = [{ field: 'מצב', from: before ? 'מתקיים' : '', to: 'בוטל' }];
    if ((b.note || '') !== (a.note || '')) changes.push({ field: 'הערה', from: b.note || '', to: a.note || '' });
  } else {
    changes = coachChanges_([
      ['מצב', before ? (b.cancelled ? 'בוטל' : 'מתקיים') : '', a.cancelled ? 'בוטל' : 'מתקיים'],
      ['שעה', b.start, a.start], ['עד', b.end, a.end], ['מגרש', b.place, a.place], ['הערה', b.note, a.note],
    ]);
  }
  if (!changes.length) return { action: 'unchanged', changes: [] };
  if (!before) return { action: 'create', changes: changes };
  if (a.cancelled && !b.cancelled) return { action: 'cancel', changes: changes };
  return { action: 'update', changes: changes };
}

function coachProjectTraining_(season, rec) {
  const before = coachShownTraining_(season, rec.date);
  const routine = coachRoutine_(season, rec.date);
  const prev = (season.trainingChanges || []).filter((x) => x && x.date === rec.date)[0];
  const list = (season.trainingChanges || []).filter((x) => x && x.date !== rec.date);
  const rStart = (routine && routine.start) || '';
  const rEnd = (routine && routine.end) || '';
  const rPlace = (routine && routine.venue && routine.venue.name) || '';
  const rAddr = (routine && routine.venue && routine.venue.address) || '';
  const samePlace = (rec.place || '') === rPlace && (rec.address || '') === rAddr;
  const note = rec.notes || '';
  const backToRoutine = !rec.cancelled && !note && (rec.start || '') === rStart && (rec.end || '') === rEnd && samePlace && !!routine;
  if (!routine && !rec.cancelled && !rec.start && !prev) throw fail_('אין אימון בתאריך הזה', 'no_event');
  if (backToRoutine) season.trainingChanges = list;
  else {
    list.push({
      date: rec.date, cancelled: rec.cancelled === true,
      start: rec.cancelled ? '' : ((rec.start || '') === rStart ? '' : (rec.start || '')),
      end: rec.cancelled ? '' : ((rec.end || '') === rEnd ? '' : (rec.end || '')),
      venue: (rec.cancelled || samePlace) ? { name: '', address: '', waze: '' } : { name: rec.place || '', address: rec.address || '', waze: '' },
      note: note, via: 'coach', feedId: rec.id,
    });
    season.trainingChanges = list;
  }
  return coachDiffTraining_(before, coachShownTraining_(season, rec.date));
}

function coachShownGame_(f) {
  if (!f) return null;
  return {
    date: f.date || '', time: f.time || '', arrival: f.arrival || '', opponent: f.opponent || '',
    place: (f.venue && f.venue.name) || '', address: (f.venue && f.venue.address) || '',
    kit: f.kit || '', note: f.note || '',
    home: f.home === false ? 'חוץ' : 'בית',
    round: f.round == null ? '' : String(f.round),
    status: f.status === 'cancelled' ? 'בוטל' : f.status === 'postponed' ? 'נדחה' : 'מתקיים',
  };
}

function coachDiffGame_(before, after) {
  const fields = ['תאריך', 'שעה', 'התכנסות', 'יריבה', 'מגרש', 'כתובת', 'תלבושת', 'הערה', 'בית/חוץ', 'מחזור', 'מצב'];
  const keys = ['date', 'time', 'arrival', 'opponent', 'place', 'address', 'kit', 'note', 'home', 'round', 'status'];
  if (!before && !after) return { action: 'unchanged', changes: [] };
  const b = before || {};
  const a = after || {};
  const changes = coachChanges_(fields.map((name, i) => [name, b[keys[i]] || '', a[keys[i]] || '']));
  if (!changes.length) return { action: 'unchanged', changes: [] };
  if (!before) return { action: 'create', changes: changes };
  if (a.status === 'בוטל' && b.status !== 'בוטל') return { action: 'cancel', changes: changes.filter((c) => c.field === 'מצב' || c.field === 'הערה') };
  return { action: 'update', changes: changes };
}

function coachProjectGame_(season, rec) {
  if (!season.fixtures) season.fixtures = [];
  const loose = rec.reschedule === true;
  const found = coachFindFixture_(season, rec.id, rec.date, loose ? rec.opponent : '', loose ? rec.round : null, !loose);
  if (found && coachPlayed_(season, found)) throw fail_('המשחק כבר שוחק', 'played');
  if (!found && !rec.opponent) throw fail_('חסרה יריבה', 'bad_event');
  const before = coachShownGame_(found);
  let f = found;
  if (!f) {
    f = {
      date: rec.date, time: rec.time || '', opponent: rec.opponent, home: rec.home !== false,
      round: rec.round, venue: { name: rec.place || '', address: rec.address || '', waze: '' },
      arrival: rec.arrival || '', kit: rec.kit || '', note: rec.notes || '', via: 'coach', feedId: rec.id,
    };
    if (rec.friendly) f.friendly = true;
    if (rec.cancelled) f.status = 'cancelled';
    season.fixtures.push(f);
  } else {
    const oldAddr = (f.venue && f.venue.address) || '';
    if (rec.reschedule) {
      f.date = rec.date;
      if (f.tbd === true) delete f.tbd;
      if (!rec.cancelled && (f.status === 'cancelled' || f.status === 'postponed')) delete f.status;
    }
    if (rec.touchStatus && rec.cancelled) f.status = 'cancelled';
    if (rec.time) f.time = rec.time;
    if (rec.arrival) f.arrival = rec.arrival;
    if (rec.opponent) f.opponent = rec.opponent;
    if (rec.home === true || rec.home === false) f.home = rec.home;
    if (rec.round != null) f.round = rec.round;
    if (rec.kit) f.kit = rec.kit;
    if (rec.notes) f.note = rec.notes;
    if (rec.friendly) f.friendly = true;
    f.venue = { name: (f.venue && f.venue.name) || '', address: oldAddr, waze: (f.venue && f.venue.waze) || '' };
    if (rec.place) f.venue.name = rec.place;
    if (rec.address && rec.address !== oldAddr) { f.venue.address = rec.address; f.venue.waze = ''; }
    else if (rec.address) f.venue.address = rec.address;
    f.via = 'coach';
    f.feedId = rec.id;
  }
  return coachDiffGame_(before, coachShownGame_(f));
}

function coachTrimFeed_(feed) {
  const ids = Object.keys(feed.events || {});
  if (ids.length <= MAX_FEED_EVENTS) return;
  ids.sort((a, b) => String(feed.events[a].date || '').localeCompare(String(feed.events[b].date || '')));
  ids.slice(0, ids.length - MAX_FEED_EVENTS).forEach((id) => { delete feed.events[id]; });
}

function applyCoachEvent_(season, feed, ev) {
  const subject = ev.id.slice(0, ev.id.indexOf(':'));
  let prev = feed.events[ev.id] ? coachCleanStored_(feed.events[ev.id]) : null;
  if (subject === 'training' && !prev && (ev.type === 'time' || ev.type === 'cancel' || ev.type === 'training')) {
    const routine = coachRoutine_(season, ev.date);
    const existing = (season.trainingChanges || []).filter((x) => x && x.date === ev.date)[0];
    if ((ev.type === 'time' || ev.type === 'cancel') && !routine && !existing) throw fail_('אין אימון בתאריך הזה', 'no_event');
    if (ev.type === 'training' && !ev.start && !routine && !existing) throw fail_('חסרה שעה', 'bad_time');
    prev = {
      id: ev.id, subject: 'training', date: ev.date, cancelled: !!(existing && existing.cancelled),
      start: (existing && existing.start) || (routine && routine.start) || '',
      end: (existing && existing.end) || (routine && routine.end) || '',
      place: (existing && existing.venue && existing.venue.name) || (routine && routine.venue && routine.venue.name) || '',
      address: (existing && existing.venue && existing.venue.address) || (routine && routine.venue && routine.venue.address) || '',
      notes: (existing && existing.note) || '',
      time: '', arrival: '', opponent: '', round: null, home: null, friendly: false, kit: '', text: '',
    };
  }
  if (subject === 'game' && ev.type !== 'game') {
    const found = coachFindFixture_(season, ev.id, ev.date, '', null, true);
    if (!found) throw fail_('אין משחק בתאריך הזה', 'no_event');
    if (coachPlayed_(season, found)) throw fail_('המשחק כבר שוחק', 'played');
    if (!prev) {
      prev = {
        id: ev.id, subject: 'game', date: found.date, cancelled: found.status === 'cancelled',
        time: found.time || '', arrival: found.arrival || '',
        place: (found.venue && found.venue.name) || '', address: (found.venue && found.venue.address) || '',
        opponent: found.opponent || '', round: found.round != null ? found.round : null,
        home: found.home === false ? false : true, friendly: found.friendly === true,
        kit: found.kit || '', notes: found.note || '', text: '', start: '', end: '',
      };
    }
  }
  if (subject === 'game' && ev.type === 'game' && !prev && !ev.opponent && !coachFindFixture_(season, ev.id, ev.date, '', ev.round)) {
    throw fail_('חסרה יריבה', 'bad_event');
  }
  const rec = coachRecord_(prev, ev);
  feed.events[ev.id] = rec;
  const diff = subject === 'game' ? coachProjectGame_(season, rec) : coachProjectTraining_(season, rec);
  return { id: ev.id, type: ev.type, date: ev.date, action: diff.action, changes: diff.changes };
}

function pushCoach_(req) {
  const token = PropertiesService.getScriptProperties().getProperty('COACH_TOKEN') || '';
  if (token.length < MIN_COACH_TOKEN || !sameString_(String(req.token || ''), token)) throw fail_('סיסמה שגויה', 'bad_token');
  const events = coachEvents_(req);
  const dry = req.dryRun === true;
  return withLock_(() => {
    const current = readJson_(SEASON_FILE, null) || { version: 0, season: {} };
    const season = JSON.parse(JSON.stringify(current.season || {}));
    if (!Array.isArray(season.fixtures)) season.fixtures = [];
    if (!Array.isArray(season.trainingChanges)) season.trainingChanges = [];
    if (!Array.isArray(season.trainings)) season.trainings = [];
    const stored = readJson_(FEED_FILE, null);
    const feed = { events: {} };
    if (stored && stored.events && typeof stored.events === 'object' && !Array.isArray(stored.events)) {
      Object.keys(stored.events).forEach((id) => {
        const clean = coachCleanStored_(stored.events[id]);
        if (clean && clean.date) feed.events[id] = clean;
      });
    }
    const report = [];
    for (let i = 0; i < events.length; i++) report.push(applyCoachEvent_(season, feed, events[i]));
    const changed = report.some((r) => r.action !== 'unchanged');
    let version = null;
    if (!dry && changed) {
      if (JSON.stringify(season).length > MAX_SEASON_BYTES) throw fail_('נתוני העונה גדולים מדי', 'too_big');
      coachTrimFeed_(feed);
      const next = { version: Number(current.version || 0) + 1, updatedAt: new Date().toISOString(), season: season };
      writeJson_(SEASON_FILE, next);
      writeJson_(FEED_FILE, feed);
      version = next.version;
    }
    return { dryRun: dry, saved: !dry && changed, version: version, events: report };
  });
}

/* ---------- תמונות לסרטונים ----------
   הדפוס מ-nines: הגשר מוצא תמונה לקישור ושומר אותה בתיקייה posters בדרייב,
   וכל מכשיר מאושר מקבל אותה דרכו. השרת אינו דפדפן — UrlFetchApp אינו כפוף
   ל-CORS, והוא הולך אחרי הפניות. הסדר: יוטיוב (התמונה הקבועה שלו), קובץ
   בדרייב (התמונה המוקטנת שדרייב מייצר — הגשר רץ בחשבון המנהל ורואה אותו),
   ובכל השאר og:image מהדף, כמו שוואטסאפ מציג קישור. */

function posterDir_() {
  const it = root_().getFoldersByName(POSTER_DIR);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  return root_().createFolder(POSTER_DIR);
}

function youtubeId_(url) {
  let m = url.match(/^https?:\/\/(?:www\.)?youtu\.be\/([\w-]{6,})/i);
  if (m) return m[1];
  if (!/^https?:\/\/(?:[\w-]+\.)?youtube(?:-nocookie)?\.com\//i.test(url)) return null;
  m = url.match(/[?&]v=([\w-]{6,})/) || url.match(/\/(?:shorts|embed|live|v)\/([\w-]{6,})/);
  return m ? m[1] : null;
}

function driveId_(url) {
  if (!/^https?:\/\/drive\.google\.com\//i.test(url)) return null;
  const m = url.match(/\/file\/d\/([\w-]{10,})/) || url.match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : null;
}

function metaContent_(html, keys) {
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i].replace(/:/g, '\\:');
    const a = html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + k + '["\'][^>]+content=["\']([^"\']+)["\']', 'i'))
      || html.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']' + k + '["\']', 'i'));
    if (a) return a[1].replace(/&amp;/g, '&');
  }
  return null;
}

function fetchImage_(src) {
  const res = UrlFetchApp.fetch(src, FETCH_OPTS);
  if (res.getResponseCode() >= 400) return null;
  const blob = res.getBlob();
  return /^image\//.test(blob.getContentType() || '') ? blob : null;
}

function findPoster_(url) {
  const yt = youtubeId_(url);
  if (yt) return fetchImage_('https://i.ytimg.com/vi/' + encodeURIComponent(yt) + '/hqdefault.jpg');
  const drive = driveId_(url);
  if (drive) {
    try { const t = DriveApp.getFileById(drive).getThumbnail(); if (t) return t; } catch (e) { /* ננסה את הדף */ }
  }
  const page = UrlFetchApp.fetch(url, FETCH_OPTS);
  if (page.getResponseCode() >= 400) return null;
  const img = metaContent_(page.getContentText(), ['og:image:secure_url', 'og:image', 'twitter:image']);
  return img ? fetchImage_(img) : null;
}

/* מנהל בלבד: מכין תמונה לקישור, שומר אותה, ומחזיר ref — מזהה הקובץ. השם
   נגזר מהקישור, כך ששמירה חוזרת של אותו סרטון מחליפה ולא מכפילה. */
function makePoster_(req) {
  requireAdmin_(req);
  const url = String(req.url || '').trim();
  if (!/^https?:\/\//i.test(url)) throw fail_('קישור לא תקין', 'bad_url');
  let blob = null;
  try { blob = findPoster_(url); } catch (e) { blob = null; }
  if (!blob) throw fail_('לא נמצאה תמונה לקישור הזה', 'no_poster');
  if (blob.getBytes().length > MAX_POSTER_BYTES) throw fail_('התמונה גדולה מדי', 'too_big');
  const name = hash_(url) + '.img';
  const dir = posterDir_();
  const old = dir.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);
  const saved = dir.createFile(blob.setName(name));
  return { ref: saved.getId() };
}

/* מנהל ומאמן: קישור מקוצר של גוגל מפות (maps.app.goo.gl) → הקואורדינטות, כדי
   שהניווט ייפתח בווייז ולא בגוגל מפות. הקישור המקוצר לא מכיל מיקום עד
   שפותחים אותו, והדפדפן לא יכול לעקוב אחרי ההפניה (CORS). הולכים אחרי
   הפניות רק בתוך הדומיינים של גוגל, ומחפשים קואורדינטות בכתובת הסופית ואז
   בדף עצמו (התמונה של המפה נושאת center=lat%2Clng). */
const MAP_HOST = /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl|(?:www\.|maps\.)?google\.[a-z.]+)\//i;
const MAP_N = '(-?\\d{1,3}\\.\\d+)';
const MAP_RES = [
  new RegExp('!3d' + MAP_N + '!4d' + MAP_N),
  new RegExp('[?&](?:q|query|ll|daddr|destination|center)=' + MAP_N + '(?:,|%2C)(?:\\+|%20)?' + MAP_N, 'i'),
  new RegExp('/(?:search|place|dir)/' + MAP_N + '(?:,|%2C)(?:\\+|%20)?' + MAP_N, 'i'),
  new RegExp('@' + MAP_N + ',' + MAP_N),
  new RegExp('(?:center|markers)=' + MAP_N + '%2C' + MAP_N, 'i'),
];
function mapCoords_(text) {
  for (let i = 0; i < MAP_RES.length; i++) {
    const m = String(text || '').match(MAP_RES[i]);
    if (m && Math.abs(Number(m[1])) <= 90 && Math.abs(Number(m[2])) <= 180) return m[1] + ',' + m[2];
  }
  return null;
}
function expandMapLink_(req) {
  requireCoach_(req);
  let url = String(req.url || '').trim();
  if (!MAP_HOST.test(url)) throw fail_('זה לא קישור של גוגל מפות', 'bad_url');
  let page = '';
  for (let hop = 0; hop < 5; hop++) {
    const r = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true });
    const code = r.getResponseCode();
    if (code >= 300 && code < 400) {
      const h = r.getHeaders() || {};
      const next = String(h.Location || h.location || '');
      if (!next || !MAP_HOST.test(next)) break;
      url = next;
      if (mapCoords_(url)) break;
      continue;
    }
    if (code === 200) page = r.getContentText().slice(0, 500000);
    break;
  }
  const coords = mapCoords_(url) || mapCoords_(page);
  if (!coords) throw fail_('לא נמצא מיקום בקישור', 'no_coords');
  return { coords: coords };
}

/* מנהל בלבד: סמל של קבוצה יריבה, שהמנהל העלה מהטלפון (מוקטן שם). נשמר
   באותה תיקייה כמו תמונות הסרטונים, כדי שהורים יקבלו אותו ב-getPoster —
   ולא בנתוני העונה, שכל סמל היה מנפח. */
const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MAX_LOGO_BYTES = 200 * 1024;
function putLogo_(req) {
  requireAdmin_(req);
  const mime = String(req.mime || '');
  if (!LOGO_TYPES[mime]) throw fail_('סוג תמונה לא נתמך', 'bad_image');
  const data = String(req.data || '');
  if (!data || data.length > MAX_LOGO_BYTES * 4 / 3 + 4 || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw fail_('התמונה גדולה מדי או פגומה', 'bad_image');
  const bytes = Utilities.base64Decode(data);
  const name = 'logo-' + hash_(data) + '.' + LOGO_TYPES[mime];
  const dir = posterDir_();
  const same = dir.getFilesByName(name);
  while (same.hasNext()) { const f = same.next(); if (!f.isTrashed()) return { ref: f.getId() }; }
  return { ref: dir.createFile(Utilities.newBlob(bytes, mime, name)).getId() };
}

/* כל מכשיר מאושר. ref הוא מזהה קובץ בדרייב, ולכן חובה לוודא שהקובץ יושב
   בתיקיית התמונות — אחרת הורה עם מזהה של קובץ אחר קורא דרך הגשר כל קובץ
   בדרייב של המנהל. */
function getPoster_(req) {
  viewer_(req);
  const ref = String(req.ref || '');
  const missing = () => fail_('התמונה לא נמצאה', 'not_found');
  if (!/^[\w-]{10,}$/.test(ref)) throw missing();
  let f;
  try { f = DriveApp.getFileById(ref); } catch (e) { throw missing(); }
  const dirId = posterDir_().getId();
  let inside = false;
  const parents = f.getParents();
  while (parents.hasNext()) if (parents.next().getId() === dirId) inside = true;
  if (!inside || f.isTrashed()) throw missing();
  const blob = f.getBlob();
  return { mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- משחק חי ----------
   live.json: { version, updatedAt, state, meta }. `state` הוא מה שהאפליקציה
   בונה ומציגה (ראו src/live/model.js); הגשר לא מפרש אותו מעבר לבדיקות גודל
   וזהות. `meta` הוא של הגשר בלבד — מי רשאי לשלוט, והקוד החד-פעמי — ושום
   כתיבה של לקוח לא נוגעת בו, אחרת מכשיר שולט היה יכול להוסיף לעצמו חברים.

   הגרסה עולה רק כש-state משתנה. צופים שואלים "יש משהו חדש מאז גרסה N?"
   כל כמה שניות, ותשובה "אין" היא בלי גוף — זה מה שמחזיק את הגשר קל גם
   כשחצי מההורים צופים. */

function live_() {
  const l = readJson_(LIVE_FILE, null);
  return l && typeof l === 'object' ? Object.assign({ version: 0, state: null, meta: {} }, l) : { version: 0, state: null, meta: {} };
}

/* מכשיר שמימש קוד שולט רק עד שהמשחק מסתיים. `allowEnded` קיים בשביל
   finishLive בלבד: סיום שנשלח שוב אחרי ניתוק — כשהראשון דווקא הגיע —
   צריך לקבל "conflict" ולא "אין הרשאה", כדי שהלקוח יביא את הגרסה ויוותר
   על התור בשקט (שם, ב-finishLive, הוא גם נעצר). עריכה של משחק שהסתיים
   נשארת בידי המנהל. */
function canControl_(who, l, allowEnded) {
  if (who.admin) return true;
  if (!l.state || (l.state.status === 'ended' && !allowEnded)) return false;
  /* המאמן שולט בכל משחק חי, כמו מי שמימש קוד (בקשת בעל הריפו): הרכב,
     חילופים, שערים. לא פותח, לא מפרסם, לא מבטל, ולא מתקן אחרי הסיום. */
  return who.coach || (l.meta.controllers || []).indexOf(who.id) >= 0;
}

function requireControl_(req, l, allowEnded) {
  const who = viewer_(req);
  if (!canControl_(who, l, allowEnded)) throw fail_('אין הרשאה לעדכן את המשחק', 'not_controller');
  return who;
}

/* משחק חי שהמנהל עוד לא פרסם (meta.hidden): המנהל מכין הרכב הרבה לפני
   המשחק, והמאמן צריך לראות אותו כדי לסמן מי הגיע — אבל אצל ההורים הוא
   מופיע רק כשהמנהל מפרסם (publishLive), או לבד בשריקת הפתיחה, כדי שמשחק
   לא יתועד בלי שאף הורה רואה אותו. נאכף כאן: הורה מקבל "אין משחק חי". */
function seesLive_(who, l) {
  if (!l.state || !l.meta.hidden) return true;
  return who.admin || who.coach || (l.meta.controllers || []).indexOf(who.id) >= 0;
}

function checkLiveState_(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state) || !state.id) {
    throw fail_('נתוני משחק לא תקינים', 'bad_live');
  }
  if (JSON.stringify(state).length > MAX_LIVE_BYTES) throw fail_('נתוני המשחק גדולים מדי', 'too_big');
}

function getLive_(req) {
  const who = viewer_(req);
  const l = live_();
  // נוכחות בלבד, במטמון ולא בדרייב: כתיבה לקובץ כל 4 שניות מכל טלפון
  // הייתה חונקת את הגשר. מפתח לכל מכשיר — בלי רשימה משותפת שאפשר לדרוס.
  const cache = CacheService.getScriptCache();
  const sees = seesLive_(who, l);
  if (!who.admin && sees && req.watching && l.state && l.state.status !== 'ended') {
    cache.put('watch:' + who.id, String(Date.now()), WATCH_TTL_S);
  }
  const out = {
    version: l.version, updatedAt: l.updatedAt || null, serverNow: Date.now(),
    canControl: sees && canControl_(who, l), isAdmin: who.admin,
  };
  if (l.state && l.meta.hidden && sees) out.hidden = true;
  if (who.admin) {
    const users = access_().users;
    out.control = {
      codeActive: !!(l.meta.code && l.meta.code.hash),
      attemptsLeft: l.meta.code ? MAX_CODE_ATTEMPTS - (l.meta.code.attempts || 0) : 0,
      controllers: (l.meta.controllers || []).map((id) => (users[id] ? users[id].name : 'מכשיר שהוסר')),
      watchers: watchers_(users, cache),
    };
  }
  if (req.since != null && Number(req.since) === Number(l.version)) out.unchanged = true;
  else out.state = sees ? l.state : null;
  return out;
}

/* רק מכשירים שמאושרים עכשיו: מי שבוטל לא מופיע גם אם שאל לפני רגע. */
function watchers_(users, cache) {
  const ids = Object.keys(users).filter((id) => users[id].status === 'approved');
  if (!ids.length) return [];
  const seen = cache.getAll(ids.map((id) => 'watch:' + id));
  const now = Date.now();
  return ids
    .filter((id) => now - Number(seen['watch:' + id] || 0) < WATCH_FRESH_MS)
    .map((id) => ({ name: users[id].name, coach: users[id].role === 'coach' }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
}

function startLive_(req) {
  requireAdmin_(req);
  checkLiveState_(req.state);
  return withLock_(() => {
    const l = live_();
    if (l.state && l.state.status !== 'ended' && l.state.id !== req.state.id && !req.replace) {
      throw fail_('כבר יש משחק חי פתוח. סיימו או בטלו אותו קודם.', 'live_exists');
    }
    // A new match starts hidden from parents until it is published or kicks
    // off; `publish` opens it at once.
    const hidden = req.publish !== true && (!req.state.status || req.state.status === 'setup');
    const next = { version: l.version + 1, updatedAt: new Date().toISOString(), state: req.state, meta: { controllers: [], code: null, hidden: hidden } };
    writeJson_(LIVE_FILE, next);
    return { version: next.version, serverNow: Date.now() };
  });
}

/* מנהל בלבד: פרסום להורים (או הסתרה חוזרת, רק לפני שריקת הפתיחה). הגרסה
   עולה, כדי שהורה ששואל "מאז גרסה N" יקבל את המשחק. */
function publishLive_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const l = live_();
    if (!l.state) throw fail_('אין משחק חי', 'no_live');
    const hide = req.hidden === true;
    if (hide && l.state.status !== 'setup') throw fail_('אי אפשר להסתיר משחק שכבר התחיל', 'bad_live');
    l.meta.hidden = hide;
    const next = { version: l.version + 1, updatedAt: new Date().toISOString(), state: l.state, meta: l.meta };
    writeJson_(LIVE_FILE, next);
    return { version: next.version, serverNow: Date.now() };
  });
}

function putLive_(req) {
  checkLiveState_(req.state);
  return withLock_(() => {
    const l = live_();
    requireControl_(req, l);
    if (!l.state) throw fail_('אין משחק חי', 'no_live');
    if (l.state.id !== req.state.id) throw fail_('המשחק הוחלף בינתיים', 'conflict');
    if (Number(req.baseVersion) !== Number(l.version)) throw fail_('המשחק עודכן ממכשיר אחר', 'conflict');
    // Kick-off publishes a hidden match: a match under way is everyone's.
    if (req.state.status && req.state.status !== 'setup') l.meta.hidden = false;
    const next = { version: l.version + 1, updatedAt: new Date().toISOString(), state: req.state, meta: l.meta };
    writeJson_(LIVE_FILE, next);
    return { version: next.version, serverNow: Date.now() };
  });
}

/* סיום: המשחק נכנס לתוצאות העונה כאן, בגשר, כדי שגם הורה ששלט במשחק
   יוכל לסיים אותו — להורה אין הרשאת כתיבה לעונה, ואסור שתהיה לו.
   התוצאה נספרת מהאירועים ולא נלקחת מהלקוח. שורה קיימת עם אותו liveId
   מוחלפת, כך שסיום חוזר אחרי תיקון לא יוצר משחק כפול. */
function finishLive_(req) {
  checkLiveState_(req.state);
  if (req.state.status !== 'ended') throw fail_('המשחק עוד לא הסתיים', 'bad_live');
  return withLock_(() => {
    const l = live_();
    const who = requireControl_(req, l, true);
    if (!l.state || l.state.id !== req.state.id) throw fail_('המשחק הוחלף בינתיים', 'conflict');
    if (Number(req.baseVersion) !== Number(l.version)) throw fail_('המשחק עודכן ממכשיר אחר', 'conflict');
    /* משחק שכבר נשמר נפתח לתיקון רק בידי המנהל. בלי זה מכשיר שולט היה יכול
       לשכתב את התוצאה בעונה עד שהמשחק הבא נפתח. "conflict" ולא "אין הרשאה":
       הלקוח מביא את הגרסה, רואה שהמשחק הסתיים ומוותר על התור בשקט. */
    if (!who.admin && l.state.status === 'ended') throw fail_('המשחק כבר נשמר', 'conflict');

    const st = req.state;
    const round = Number(st.round);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(st.date)) ? String(st.date) : new Date().toISOString().slice(0, 10);
    let gf = 0, ga = 0;
    (st.events || []).forEach((e) => { if (e.type === 'goal') { if (e.side === 'them') ga++; else gf++; } });
    const match = {
      liveId: st.id, date: date, opponent: String(st.opponent || ''),
      home: st.home !== false, round: st.round == null || st.round === '' || !isFinite(round) ? null : round, gf: gf, ga: ga,
      friendly: st.friendly === true,
      format: st.format, lineup: st.lineup, events: st.events, players: st.players,
      // The schedule row this match was opened from: it takes the row off the
      // schedule even when the match was played on another day.
      fixture: st.fixture && st.fixture.date ? { date: String(st.fixture.date), opponent: String(st.fixture.opponent || '') } : null,
    };

    const s = readJson_(SEASON_FILE, null) || { version: 0, season: { team: { name: 'מכבי גבעתיים' } } };
    const season = s.season || { team: { name: 'מכבי גבעתיים' } };
    season.matches = (season.matches || []).filter((m) => m.liveId !== st.id).concat([match]);
    if (season.nextMatch && season.nextMatch.opponent && season.nextMatch.opponent === match.opponent) season.nextMatch = null;
    const nextSeason = { version: Number(s.version || 0) + 1, updatedAt: new Date().toISOString(), season: season };
    writeJson_(SEASON_FILE, nextSeason);

    const next = { version: l.version + 1, updatedAt: new Date().toISOString(), state: st, meta: l.meta };
    writeJson_(LIVE_FILE, next);
    return { version: next.version, seasonVersion: nextSeason.version, gf: gf, ga: ga, serverNow: Date.now() };
  });
}

function setLiveCode_(req) {
  requireAdmin_(req);
  const code = String(req.code || '').trim();
  if (code.length < MIN_LIVE_CODE || code.length > MAX_LIVE_CODE) {
    throw fail_('קוד שליטה צריך להיות באורך ' + MIN_LIVE_CODE + '–' + MAX_LIVE_CODE + ' תווים', 'bad_code_format');
  }
  return withLock_(() => {
    const l = live_();
    if (!l.state || l.state.status === 'ended') throw fail_('אין משחק חי פתוח', 'no_live');
    l.meta.code = { hash: hash_(l.state.id + '|' + code), attempts: 0 };
    writeJson_(LIVE_FILE, l);
    return { codeActive: true };
  });
}

function claimLive_(req) {
  const who = notPlayer_(viewer_(req));
  const code = String(req.code || '').trim();
  return withLock_(() => {
    const l = live_();
    if (!l.state || l.state.status === 'ended') throw fail_('אין משחק חי פתוח', 'no_live');
    if (canControl_(who, l)) return { canControl: true };
    const c = l.meta.code;
    if (!c || !c.hash) throw fail_('אין קוד שליטה פעיל למשחק הזה. בקשו מהמנהל.', 'no_code');
    if (hash_(l.state.id + '|' + code) !== c.hash) {
      c.attempts = (c.attempts || 0) + 1;
      const left = MAX_CODE_ATTEMPTS - c.attempts;
      if (left <= 0) l.meta.code = null;
      writeJson_(LIVE_FILE, l);
      if (left <= 0) throw fail_('הקוד ננעל אחרי ' + MAX_CODE_ATTEMPTS + ' ניסיונות שגויים. בקשו מהמנהל קוד חדש.', 'code_locked');
      throw fail_('קוד שגוי. נותרו ' + left + ' ניסיונות.', 'bad_live_code');
    }
    // חד-פעמי: הקוד נמחק ברגע שמומש, והשליטה עוברת למכשיר עצמו.
    l.meta.controllers = (l.meta.controllers || []).concat([who.id]);
    l.meta.code = null;
    writeJson_(LIVE_FILE, l);
    return { canControl: true };
  });
}

function clearLiveControl_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const l = live_();
    l.meta = { controllers: [], code: null };
    writeJson_(LIVE_FILE, l);
    return { ok: true };
  });
}

/* שתי דרכים לפנות את המסך החי: "סגירה" אחרי סיום (התוצאה נשארת בעונה),
   ו"ביטול" (`discard`) — שום דבר מהמשחק לא נשמר. משחק שהסתיים, נפתח מחדש
   לתיקון ואז בוטל כבר נכתב לעונה בסיום הראשון; בלי ההסרה כאן השורה נשארה,
   עם הכובשים שלה, והורידה מהלוח את המשחק שממנו נפתח. */
function clearLive_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const l = live_();
    let seasonVersion = null;
    if (req.discard && l.state && l.state.id) {
      const s = readJson_(SEASON_FILE, null);
      const matches = (s && s.season && s.season.matches) || [];
      if (matches.some((m) => m.liveId === l.state.id)) {
        s.season.matches = matches.filter((m) => m.liveId !== l.state.id);
        const nextSeason = { version: Number(s.version || 0) + 1, updatedAt: new Date().toISOString(), season: s.season };
        writeJson_(SEASON_FILE, nextSeason);
        seasonVersion = nextSeason.version;
      }
    }
    const next = { version: l.version + 1, updatedAt: new Date().toISOString(), state: null, meta: { controllers: [], code: null } };
    writeJson_(LIVE_FILE, next);
    return { version: next.version, seasonVersion: seasonVersion };
  });
}

/* ---------- מאמן ----------
   רף הדקות ונוכחות לכל משחק חי, לפי liveId. קובץ נפרד ולא חלק מ-live.json:
   הורים קוראים את live.json, המאמן לא שולט במשחק, ועריכה שלו לא צריכה
   להתנגש בתור של מי שמתעד. הדקות עצמן לא נשמרות — הן מחושבות מהאירועים.

   ברירת המחדל לרף היא מה שהמאמן קבע בפעם האחרונה. כשהיא משתנה, משחקים
   קודמים שלא נקבע להם רף מקבלים את הערך הקודם — אחרת שינוי היום היה
   משנה בדיעבד מי "שיחק מתחת לרף" לפני חודש. */

function coach_() {
  const c = readJson_(COACH_FILE, null);
  return {
    minDefault: c && isFinite(Number(c.minDefault)) ? Number(c.minDefault) : DEFAULT_MIN_MINUTES,
    matches: c && c.matches && typeof c.matches === 'object' && !Array.isArray(c.matches) ? c.matches : {},
    away: c && c.away && typeof c.away === 'object' && !Array.isArray(c.away) ? c.away : {},
  };
}

/* מנהל ומאמן: שינוי באימון של תאריך אחד, ממסך הבית (בקשת בעל הריפו). נוגע
   רק בשינויים של אותו תאריך ב-trainingChanges — המאמן לא יכול לכתוב דרכו שום
   שדה אחר בעונה. change: null מחזיר את התאריך ללוז הקבוע. בונה את השינוי
   מחדש שדה-שדה: מה שנכתב כאן מוצג לכל ההורים. */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function setTrainingChange_(req) {
  requireCoach_(req);
  const date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail_('תאריך לא תקין', 'bad_date');
  let entry = null;
  if (req.change != null) {
    const c = req.change;
    if (typeof c !== 'object' || Array.isArray(c)) throw fail_('שינוי לא תקין', 'bad_change');
    const hhmm = (v) => {
      const t = String(v == null ? '' : v).trim();
      if (t && !HHMM.test(t)) throw fail_('שעה לא תקינה', 'bad_time');
      return t;
    };
    const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
    const v = c.venue && typeof c.venue === 'object' ? c.venue : {};
    entry = {
      date: date, cancelled: c.cancelled === true, start: hhmm(c.start), end: hhmm(c.end),
      venue: { name: str(v.name, 80), address: str(v.address, 200), waze: str(v.waze, 300) },
    };
    // Moved to another day: the same change, with where it went.
    if (c.movedTo != null && c.movedTo !== '') {
      const to = String(c.movedTo);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) throw fail_('תאריך לא תקין', 'bad_date');
      if (to !== date) entry.movedTo = to;
    }
  }
  return withLock_(() => {
    const current = readJson_(SEASON_FILE, null) || { version: 0, season: {} };
    const season = current.season || {};
    const prev = (Array.isArray(season.trainingChanges) ? season.trainingChanges : []).find((x) => x && x.date === date);
    const list = (Array.isArray(season.trainingChanges) ? season.trainingChanges : []).filter((x) => x && x.date !== date);
    // A note the feed wrote (חולצות, טרנינג) stays when the coach only moves the hour.
    if (entry && prev && prev.note && !entry.note) entry.note = String(prev.note).slice(0, 300);
    if (entry && prev && prev.via === 'coach') {
      entry.via = 'coach';
      if (prev.feedId) entry.feedId = prev.feedId;
    }
    if (entry) list.push(entry);
    season.trainingChanges = list;
    if (JSON.stringify(season).length > MAX_SEASON_BYTES) throw fail_('נתוני העונה גדולים מדי', 'too_big');
    const next = { version: Number(current.version) + 1, updatedAt: new Date().toISOString(), season: season };
    writeJson_(SEASON_FILE, next);
    return { version: next.version, updatedAt: next.updatedAt };
  });
}

function setCoachMatch_(req) {
  requireCoach_(req);
  const liveId = String(req.liveId || '');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(liveId)) throw fail_('משחק לא מוכר', 'bad_match');
  let min = null;
  if (req.min != null) {
    min = Number(req.min);
    if (!isFinite(min) || min !== Math.floor(min) || min < 0 || min > MAX_MIN_MINUTES) throw fail_('רף לא תקין', 'bad_min');
  }
  const ids = (list) => {
    if (list == null) return null;
    if (!Array.isArray(list) || list.length > MAX_ABSENT) throw fail_('רשימת נוכחות לא תקינה', 'bad_absent');
    const out = [];
    list.forEach((pid) => {
      const v = String(pid).slice(0, 80);
      if (v && out.indexOf(v) < 0) out.push(v);
    });
    return out;
  };
  /* absent: מי שהמאמן סימן חסר. here: מי שסימן בעצמו שלא יגיע, והמאמן
     סימן שהגיע — ההחלטה של המאמן גוברת. */
  const absent = ids(req.absent);
  const here = ids(req.here);
  return withLock_(() => {
    const c = coach_();
    const entry = c.matches[liveId] || {};
    if (min != null && min !== c.minDefault) {
      const s = readJson_(SEASON_FILE, null);
      const l = live_();
      const ids = ((s && s.season && s.season.matches) || []).map((m) => m.liveId).concat([l.state && l.state.id]);
      ids.forEach((id) => {
        if (!id || id === liveId) return;
        c.matches[id] = c.matches[id] || {};
        if (c.matches[id].min == null) c.matches[id].min = c.minDefault;
      });
      c.minDefault = min;
    }
    if (min != null) entry.min = min;
    if (absent) entry.absent = absent;
    if (here) entry.here = here;
    c.matches[liveId] = entry;
    writeJson_(COACH_FILE, c);
    return c;
  });
}

/* שחקן: "לא אגיע" למשחק מהלוח (בקשת בעל הריפו), עד שריקת הפתיחה. נשמר
   בנתוני המאמן לפי תאריך המשחק בלוח — המשחק החי עוד לא נפתח כשהילד מסמן.
   המאמן רואה אותו כחסר ויכול לשנות (setCoachMatch, here); אחרי שהמאמן
   החליט, הסימון של השחקן נעול. */
function setAway_(req) {
  const who = viewer_(req);
  const pid = who.player ? String(who.user.pid || '') : '';
  if (!pid) throw fail_('אין הרשאה', 'not_player');
  const date = String(req.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail_('תאריך לא תקין', 'bad_date');
  const away = req.away === true;
  return withLock_(() => {
    const s = readJson_(SEASON_FILE, null);
    const season = (s && s.season) || {};
    if ((season.matches || []).some((m) => m && (m.date === date || (m.fixture && m.fixture.date === date)))) throw fail_('המשחק כבר התקיים', 'started');
    if (!(season.fixtures || []).some((f) => f && f.date === date)) throw fail_('המשחק לא בלוח', 'bad_match');
    const c = coach_();
    const l = live_();
    const st = l.state;
    if (st && st.fixture && st.fixture.date === date) {
      if (st.status !== 'setup') throw fail_('המשחק כבר התחיל', 'started');
      const e = c.matches[st.id] || {};
      if ((e.absent || []).indexOf(pid) >= 0 || (e.here || []).indexOf(pid) >= 0) throw fail_('המאמן כבר עדכן', 'coach_set');
    }
    const list = (Array.isArray(c.away[date]) ? c.away[date] : []).filter((x) => x !== pid);
    if (away) list.push(pid);
    if (list.length) c.away[date] = list; else delete c.away[date];
    writeJson_(COACH_FILE, c);
    return { away: away };
  });
}

/* מה שהשחקן רואה על עצמו: לכל תאריך — אם סימן שלא יגיע, ומה המאמן החליט
   במשחק החי שנפתח מאותה שורה בלוח. */
function awayFor_(pid) {
  const out = {};
  if (!pid) return out;
  const c = coach_();
  Object.keys(c.away).forEach((date) => {
    if (Array.isArray(c.away[date]) && c.away[date].indexOf(pid) >= 0) out[date] = { self: true, coach: null };
  });
  const st = live_().state;
  if (st && st.fixture && st.fixture.date && st.status !== 'ended') {
    const e = c.matches[st.id] || {};
    const say = (e.absent || []).indexOf(pid) >= 0 ? 'out' : (e.here || []).indexOf(pid) >= 0 ? 'in' : null;
    if (say) out[st.fixture.date] = { self: !!(out[st.fixture.date] && out[st.fixture.date].self), coach: say };
  }
  return out;
}

/* ---------- גלריה ----------
   הקבצים עצמם ב-Cloudinary, לא בדרייב: ההורים מעלים ישירות מהטלפון, והגשר
   רק חותם. החתימה (מפתח סודי ב-Script properties) קובעת את שם הקובץ ואת
   סוגי הקבצים המותרים, ותקפה שעה; בלי חתימה Cloudinary מסרב. הרשימה —
   מי העלה מה, לאיזה משחק, מה הוסתר — בקובץ נפרד בדרייב, gallery.json: הורים
   כותבים אליו, והוא לא צריך להתנגש בשמירות של המנהל לעונה.
   פרסום מיידי ("open"), והסתרה בידי כל הורה; המנהל מחזיר או מוחק. "review"
   ו-"closed" הם מתג חירום. הורה לא מקבל מזהי מכשירים ולא את מי שהסתיר. */

function cloudinary_() {
  const p = PropertiesService.getScriptProperties();
  const cloud = String(p.getProperty('CLOUDINARY_CLOUD') || '').trim();
  const key = String(p.getProperty('CLOUDINARY_KEY') || '').trim();
  const secret = String(p.getProperty('CLOUDINARY_SECRET') || '').trim();
  if (!/^[a-z0-9_-]{2,64}$/i.test(cloud) || !key || !secret) return null;
  return { cloud: cloud, key: key, secret: secret };
}

function sha1Hex_(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, String(text), Utilities.Charset.UTF_8);
  return digest.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

/* החתימה של Cloudinary: הפרמטרים ממוינים, key=value מחוברים ב-&, והסוד בסוף. */
function cloudSign_(params, secret) {
  return sha1Hex_(Object.keys(params).sort().map((k) => k + '=' + params[k]).join('&') + secret);
}

function gallery_() {
  const g = readJson_(GALLERY_FILE, null) || {};
  const s = g.settings || {};
  return {
    version: Number(g.version) || 0,
    settings: {
      mode: GALLERY_MODES.indexOf(s.mode) >= 0 ? s.mode : 'open',
      dayPhotos: isFinite(s.dayPhotos) ? Number(s.dayPhotos) : 30,
      dayVideos: isFinite(s.dayVideos) ? Number(s.dayVideos) : 3,
    },
    items: Array.isArray(g.items) ? g.items : [],
    blocked: Array.isArray(g.blocked) ? g.blocked : [],
    extra: g.extra && typeof g.extra === 'object' ? g.extra : {},
  };
}

function saveGallery_(g) {
  g.version = g.version + 1;
  writeJson_(GALLERY_FILE, g);
}

/* מי מעלה: המכשיר, גם כשהוא של המנהל (קוד מנהל לא מזהה טלפון). */
function uploader_(req, who) {
  if (!who.admin) return { id: who.id, name: who.name };
  if (String(req.deviceKey || '').length < MIN_DEVICE_KEY) return { id: 'admin', name: 'צוות הקבוצה' };
  const id = deviceId_(req);
  const u = access_().users[id];
  return { id: id, name: u && u.name ? u.name : 'צוות הקבוצה' };
}

function galleryId_() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function usedToday_(g, id, kind) {
  const since = Date.now() - DAY_MS;
  return g.items.filter((it) => it.by === id && it.kind === kind && Date.parse(it.at) > since).length;
}

/* תוספת חד-פעמית שהמנהל נתן למכשיר (בקשת בעל הריפו): תמונות מעבר למכסה
   היומית, ל-24 השעות שמרגע הנתינה. אחר כך היא פשוט לא נספרת. */
function extraPhotos_(g, id) {
  const x = g.extra[id];
  return x && Date.parse(x.at) > Date.now() - DAY_MS ? Number(x.image) || 0 : 0;
}

function leftToday_(g, id) {
  return {
    image: Math.max(0, g.settings.dayPhotos + extraPhotos_(g, id) - usedToday_(g, id, 'image')),
    video: Math.max(0, g.settings.dayVideos - usedToday_(g, id, 'video')),
  };
}

function publicItem_(it, me, admin) {
  const out = {
    id: it.id, kind: it.kind, pid: it.pid, w: it.w || null, h: it.h || null, dur: it.dur || null,
    match: it.match || null, byName: it.byName, at: it.at, mine: it.by === me, status: it.status,
    players: Array.isArray(it.players) ? it.players : [],
  };
  if (admin) {
    out.by = it.by;
    if (it.hiddenBy) out.hiddenBy = { name: it.hiddenBy.name, why: it.hiddenBy.why, at: it.hiddenBy.at };
  } else if (!out.mine) {
    out.status = 'live';
  }
  return out;
}

function getGallery_(req) {
  const who = viewer_(req);
  const c = cloudinary_();
  if (!c) return { enabled: false };
  const g = gallery_();
  const me = uploader_(req, who).id;
  const items = g.items
    .filter((it) => who.admin || it.status === 'live' || it.by === me)
    .map((it) => publicItem_(it, me, who.admin))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const out = {
    enabled: true, cloud: c.cloud, mode: g.settings.mode, version: g.version,
    dayPhotos: g.settings.dayPhotos, dayVideos: g.settings.dayVideos,
    left: leftToday_(g, me), blocked: g.blocked.indexOf(me) >= 0, items: items,
  };
  if (who.admin) {
    const users = access_().users;
    out.blockedList = g.blocked.map((id) => ({ id: id, name: users[id] ? users[id].name : 'מכשיר שהוסר' }));
    out.extraList = Object.keys(g.extra).filter((id) => extraPhotos_(g, id) > 0).map((id) => ({
      id: id, name: users[id] ? users[id].name : 'מכשיר שהוסר', image: extraPhotos_(g, id),
      until: new Date(Date.parse(g.extra[id].at) + DAY_MS).toISOString(),
    }));
    out.people = Object.keys(users).filter((id) => users[id].status === 'approved').map((id) => ({ id: id, name: users[id].name }));
  }
  return out;
}

function signUpload_(req) {
  const who = notPlayer_(viewer_(req));
  const c = cloudinary_();
  if (!c) throw fail_('הגלריה עוד לא הופעלה', 'no_gallery');
  const kind = req.kind === 'video' ? 'video' : 'image';
  const g = gallery_();
  const me = uploader_(req, who);
  if (!who.admin && g.settings.mode === 'closed') throw fail_('העלאות סגורות כרגע', 'closed');
  if (!who.admin && g.blocked.indexOf(me.id) >= 0) throw fail_('אין אפשרות להעלות מהמכשיר הזה', 'blocked');
  if (!who.admin && leftToday_(g, me.id)[kind] <= 0) throw fail_('הגעתם למכסה היומית', 'quota');
  const cache = CacheService.getScriptCache();
  const countKey = 'signs:' + me.id;
  const signs = Number(cache.get(countKey) || 0);
  if (!who.admin && signs >= MAX_SIGNS_PER_HOUR) throw fail_('יותר מדי העלאות — נסו שוב מאוחר יותר', 'quota');
  cache.put(countKey, String(signs + 1), SIGN_TTL_S);
  const params = { allowed_formats: UPLOAD_FORMATS[kind], public_id: 'mg/' + galleryId_(), timestamp: Math.floor(Date.now() / 1000) };
  cache.put('sig:' + params.public_id, JSON.stringify({ by: me.id, kind: kind }), SIGN_TTL_S);
  return {
    cloud: c.cloud, apiKey: c.key, kind: kind, timestamp: params.timestamp,
    public_id: params.public_id, allowed_formats: params.allowed_formats, signature: cloudSign_(params, c.secret),
  };
}

function cleanMatchRef_(m) {
  if (!m || typeof m !== 'object') return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(m.date)) ? String(m.date) : null;
  if (!date) return null;
  return { date: date, opponent: String(m.opponent || '').slice(0, 60) };
}

const num_ = (v, max) => (isFinite(v) && Number(v) > 0 ? Math.min(max, Math.round(Number(v))) : null);

function addGalleryItem_(req) {
  const who = notPlayer_(viewer_(req));
  const me = uploader_(req, who);
  const cache = CacheService.getScriptCache();
  const sig = JSON.parse(cache.get('sig:' + String(req.pid || '')) || 'null');
  // Only a file this device was just allowed to upload: an id picked by
  // the client would let a parent list someone else's file as their own.
  if (!sig || sig.by !== me.id) throw fail_('ההעלאה לא אושרה', 'bad_upload');
  return withLock_(() => {
    const g = gallery_();
    if (!who.admin && g.settings.mode === 'closed') throw fail_('העלאות סגורות כרגע', 'closed');
    if (!who.admin && g.blocked.indexOf(me.id) >= 0) throw fail_('אין אפשרות להעלות מהמכשיר הזה', 'blocked');
    if (!who.admin && leftToday_(g, me.id)[sig.kind] <= 0) throw fail_('הגעתם למכסה היומית', 'quota');
    if (g.items.length >= MAX_GALLERY_ITEMS) throw fail_('הגלריה מלאה', 'too_big');
    const it = {
      id: galleryId_(), kind: sig.kind, pid: String(req.pid),
      w: num_(req.w, 20000), h: num_(req.h, 20000), dur: sig.kind === 'video' ? num_(req.dur, 36000) : null,
      match: cleanMatchRef_(req.match), by: me.id, byName: me.name, at: new Date().toISOString(),
      status: g.settings.mode === 'review' && !who.admin ? 'pending' : 'live',
    };
    g.items.push(it);
    saveGallery_(g);
    cache.remove('sig:' + it.pid);
    return publicItem_(it, me.id, who.admin);
  });
}

function findItem_(g, id) {
  const it = g.items.find((x) => x.id === String(id || ''));
  if (!it) throw fail_('הפריט לא נמצא', 'not_found');
  return it;
}

function hideGalleryItem_(req) {
  const who = notPlayer_(viewer_(req));
  if (HIDE_WHY.indexOf(req.why) < 0) throw fail_('סיבה לא מוכרת', 'bad_why');
  const me = uploader_(req, who);
  return withLock_(() => {
    const g = gallery_();
    const it = findItem_(g, req.id);
    if (it.status === 'live') {
      it.status = 'hidden';
      it.hiddenBy = { id: me.id, name: me.name, why: req.why, at: new Date().toISOString() };
      saveGallery_(g);
    }
    return { ok: true };
  });
}

/* Several files in one go: fetchAll sends the destroy calls side by side,
   so deleting thirty photos takes as long as deleting one. */
function destroyCloud_(c, items) {
  const ts = Math.floor(Date.now() / 1000);
  const reqs = items.map((it) => ({
    url: 'https://api.cloudinary.com/v1_1/' + c.cloud + '/' + (it.kind === 'video' ? 'video' : 'image') + '/destroy',
    method: 'post', muteHttpExceptions: true,
    payload: { public_id: it.pid, timestamp: String(ts), api_key: c.key, signature: cloudSign_({ public_id: it.pid, timestamp: ts }, c.secret) },
  }));
  try { UrlFetchApp.fetchAll(reqs); } catch (e) { /* the rows are gone either way; an orphan file costs storage only */ }
}

const MAX_DELETE = 100;

/* One item (`id`) or several (`ids`). All or nothing: a parent's selection
   that holds someone else's item is refused whole, not half-done. */
function deleteGalleryItem_(req) {
  const who = viewer_(req);
  const me = uploader_(req, who);
  const ids = Array.isArray(req.ids) ? req.ids.map(String) : [String(req.id || '')];
  if (!ids.length || ids.length > MAX_DELETE) throw fail_('בחירה לא תקינה', 'bad_ids');
  return withLock_(() => {
    const g = gallery_();
    const doomed = ids.map((id) => findItem_(g, id));
    if (!who.admin && doomed.some((it) => it.by !== me.id)) throw fail_('אפשר למחוק רק העלאות שלך', 'not_yours');
    g.items = g.items.filter((x) => doomed.indexOf(x) < 0);
    saveGallery_(g);
    const c = cloudinary_();
    if (c) destroyCloud_(c, doomed);
    return { ok: true, deleted: doomed.length };
  });
}

function restoreGalleryItem_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const g = gallery_();
    const it = findItem_(g, req.id);
    it.status = 'live';
    delete it.hiddenBy;
    saveGallery_(g);
    return { ok: true };
  });
}

/* מי בתמונה (תשתית, בלי ממשק עדיין — בעל הריפו): מזהי שחקנים מהסגל, בידי המנהל. */
function tagGalleryItem_(req) {
  requireAdmin_(req);
  const players = (Array.isArray(req.players) ? req.players : [])
    .map((x) => String(x || '').slice(0, 120)).filter(Boolean).slice(0, 30);
  return withLock_(() => {
    const g = gallery_();
    const it = findItem_(g, req.id);
    if (players.length) it.players = players; else delete it.players;
    saveGallery_(g);
    return { ok: true, players: players };
  });
}

/* שחקן מתייג את עצמו בתמונה, או מסיר את התיוג שלו (בקשת בעל הריפו) — רק
   את עצמו, ורק בפריט שכולם רואים. המנהל מסיר כל תיוג (tagGalleryItem). */
function tagMe_(req) {
  const who = viewer_(req);
  const pid = who.player ? String(who.user.pid || '') : '';
  if (!pid) throw fail_('אין הרשאה', 'not_player');
  const on = req.on === true;
  return withLock_(() => {
    const g = gallery_();
    const it = findItem_(g, req.id);
    if (it.status !== 'live') throw fail_('הפריט לא נמצא', 'not_found');
    const players = (Array.isArray(it.players) ? it.players : []).filter((x) => x !== pid);
    if (on) {
      if (players.length >= 30) throw fail_('יותר מדי תיוגים', 'too_big');
      players.push(pid);
    }
    if (players.length) it.players = players; else delete it.players;
    saveGallery_(g);
    return { ok: true, players: players };
  });
}

function setGallery_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const g = gallery_();
    if (req.mode != null) {
      if (GALLERY_MODES.indexOf(req.mode) < 0) throw fail_('מצב לא מוכר', 'bad_mode');
      g.settings.mode = req.mode;
    }
    const lim = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v))));
    if (req.dayPhotos != null && isFinite(req.dayPhotos)) g.settings.dayPhotos = lim(req.dayPhotos, 500);
    if (req.dayVideos != null && isFinite(req.dayVideos)) g.settings.dayVideos = lim(req.dayVideos, 50);
    saveGallery_(g);
    return g.settings;
  });
}

function blockUploader_(req) {
  requireAdmin_(req);
  const id = String(req.id || '');
  if (!/^[0-9a-f]{32}$/.test(id)) throw fail_('מכשיר לא מוכר', 'bad_id');
  return withLock_(() => {
    const g = gallery_();
    g.blocked = g.blocked.filter((x) => x !== id);
    if (req.blocked) g.blocked.push(id);
    saveGallery_(g);
    return { blocked: g.blocked.length };
  });
}

const MAX_EXTRA_PHOTOS = 500;

function grantQuota_(req) {
  requireAdmin_(req);
  const id = String(req.id || '');
  if (!/^[0-9a-f]{32}$/.test(id)) throw fail_('מכשיר לא מוכר', 'bad_id');
  const n = Math.round(Number(req.image));
  if (!isFinite(n) || n < 0 || n > MAX_EXTRA_PHOTOS) throw fail_('מספר לא תקין', 'bad_extra');
  const u = access_().users[id];
  if (n && (!u || u.status !== 'approved')) throw fail_('המכשיר לא מאושר', 'not_found');
  return withLock_(() => {
    const g = gallery_();
    // Expired grants go on every write: the file holds only live ones.
    Object.keys(g.extra).forEach((k) => { if (!extraPhotos_(g, k)) delete g.extra[k]; });
    if (n) g.extra[id] = { image: n, at: new Date().toISOString() };
    else delete g.extra[id];
    saveGallery_(g);
    return { image: n };
  });
}

/* ---------- מנהל ---------- */

function adminPing_(req) {
  requireAdmin_(req);
  const users = access_().users;
  const pending = Object.keys(users).filter((k) => users[k].status === 'pending').length;
  const galleryWaiting = gallery_().items.filter((it) => it.status !== 'live').length;
  // Nothing from Drive itself: the manager's app asks this every minute and
  // on every season load, and the folder's name it once returned went unused.
  return { pending: pending, galleryWaiting: galleryWaiting };
}

function listUsers_(req) {
  requireAdmin_(req);
  const users = access_().users;
  // The entry code's hash stays here: eight characters are few enough to try
  // them all against it.
  return Object.keys(users).map((id) => {
    const u = Object.assign({ id: id }, users[id]);
    if (u.entry) u.hasCode = true;
    delete u.entry;
    return u;
  });
}

const STATUSES = ['approved', 'rejected', 'revoked', 'pending'];

function setStatus_(req) {
  requireAdmin_(req);
  const status = String(req.status || '');
  if (STATUSES.indexOf(status) < 0) throw fail_('סטטוס לא מוכר: ' + status, 'bad_status');
  return withLock_(() => {
    const a = access_();
    const u = a.users[String(req.id || '')];
    if (!u) throw fail_('המשתמש לא נמצא', 'not_found');
    u.status = status;
    u.decidedAt = new Date().toISOString();
    // Access taken away takes the entry code with it.
    if (status !== 'approved') delete u.entry;
    // Approving a request takes the role it asked for; a player's link to the
    // squad is still the manager's to pick.
    if (status === 'approved' && u.asked) {
      if (!u.role) u.role = u.asked;
      delete u.asked;
    }
    writeJson_(ACCESS_FILE, a);
    return { id: req.id, status: status };
  });
}

/* תפקיד שייך למכשיר, לא לאדם: מאמן עם טלפון ומחשב = שני מכשירים. */
function setRole_(req) {
  requireAdmin_(req);
  const role = String(req.role || '');
  if (ROLES.indexOf(role) < 0) throw fail_('תפקיד לא מוכר: ' + role, 'bad_role');
  return withLock_(() => {
    const a = access_();
    const u = a.users[String(req.id || '')];
    if (!u) throw fail_('המשתמש לא נמצא', 'not_found');
    delete u.pid;
    if (role === 'parent') delete u.role;
    else u.role = role;
    // A player's phone is linked to one child of the squad, by id; none yet
    // is "not linked" — the app shows everything but the child's own card.
    if (role === 'player' && req.pid) u.pid = String(req.pid).slice(0, 120);
    writeJson_(ACCESS_FILE, a);
    return { id: req.id, role: role, pid: u.pid || null };
  });
}

/* שינוי שם של מכשיר בידי המנהל (בקשת בעל הריפו). רק המנהל: שם הוא מה שהמנהל
   רואה כשהוא מאשר ומי שצופה בלייב, והורה שמשנה את שמו יכול להתחזות לאחר. */
function renameUser_(req) {
  requireAdmin_(req);
  const name = String(req.name || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  if (!name) throw fail_('צריך למלא שם', 'bad_name');
  return withLock_(() => {
    const a = access_();
    const u = a.users[String(req.id || '')];
    if (!u) throw fail_('המשתמש לא נמצא', 'not_found');
    u.name = name;
    writeJson_(ACCESS_FILE, a);
    return { id: req.id, name: name };
  });
}

function removeUser_(req) {
  requireAdmin_(req);
  return withLock_(() => {
    const a = access_();
    delete a.users[String(req.id || '')];
    writeJson_(ACCESS_FILE, a);
    return { id: req.id };
  });
}

/* החלפת מכשיר (בקשת בעל הריפו, נבחר מול מוקאפ): הורה שניקה באנדרואיד את נתוני
   האתר מקבל מפתח מכשיר חדש ומבקש גישה שוב. המנהל מחליף — הבקשה (`from`) לוקחת את
   הרשומה המאושרת (`to`): שם, תפקיד, שחקן מהסגל והצטרפות. מה שקשור למכשיר עובר
   איתו — ההעלאות שלו (אחרת לא היה יכול למחוק אותן), חסימת העלאות, תוספת תמונות,
   ושליטה במשחק החי — והמפתח הישן נמחק. מנהל בלבד, ותמיד בבחירה: השם בבקשה הוא
   טקסט חופשי, וכתובת הגשר ציבורית — מי שכותב את שם המאמן לא יורש את התפקיד. */
function replaceUser_(req) {
  requireAdmin_(req);
  const from = String(req.from || ''), to = String(req.to || '');
  if (!from || from === to) throw fail_('בחירה לא תקינה', 'bad_id');
  return withLock_(() => {
    const a = access_();
    const nu = a.users[from], old = a.users[to];
    if (!nu || nu.status !== 'pending') throw fail_('הבקשה לא נמצאה', 'not_found');
    if (!old || old.status !== 'approved') throw fail_('המכשיר הקודם לא נמצא', 'not_found');
    const moved = moveDevice_(a, from, to);
    return { id: from, name: moved.name, role: moved.role || 'parent', pid: moved.pid || null };
  });
}

/* The approved record `to` moves to the device `from`, with everything tied to
   the device; the old key is gone. replaceUser_ and redeemCode_. */
function moveDevice_(a, from, to) {
  const now = new Date().toISOString();
  const moved = Object.assign({}, a.users[to], { decidedAt: now, replacedAt: now });
  delete moved.lastSeen;
  delete moved.asked;
  a.users[from] = moved;
  delete a.users[to];
  writeJson_(ACCESS_FILE, a);

  const g = gallery_();
  let touched = false;
  g.items.forEach((it) => {
    if (it.by === to) { it.by = from; touched = true; }
    if (it.hiddenBy && it.hiddenBy.id === to) { it.hiddenBy.id = from; touched = true; }
  });
  if (g.blocked.indexOf(to) >= 0) { g.blocked = g.blocked.map((x) => (x === to ? from : x)); touched = true; }
  if (g.extra[to]) { g.extra[from] = g.extra[to]; delete g.extra[to]; touched = true; }
  if (touched) saveGallery_(g);

  const l = live_();
  if ((l.meta.controllers || []).indexOf(to) >= 0) {
    l.meta.controllers = l.meta.controllers.map((x) => (x === to ? from : x));
    writeJson_(LIVE_FILE, l);
  }
  return moved;
}

/* קוד כניסה אישי (בעל הריפו): קוד קבוע למכשיר מאושר, שהמנהל נותן להורה. הורה
   שניקה את נתוני הדפדפן מקליד אותו ונכנס בלי בקשה ובלי אישור — הרשומה שלו עוברת
   לטלפון החדש (moveDevice_), והקודם מתנתק: הקוד עובד בטלפון אחד בכל רגע. המנהל
   מחליף אותו (קוד שדלף) או מוחק; ביטול גישה מוחק אותו. */
function entryCode_(text) {
  const code = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== RECOVERY_LEN) return '';
  for (let i = 0; i < code.length; i++) if (RECOVERY_ABC.indexOf(code[i]) < 0) return '';
  return code;
}

function setEntryCode_(req) {
  requireAdmin_(req);
  const remove = req.remove === true;
  const code = remove ? '' : entryCode_(req.code);
  if (!remove && !code) throw fail_('קוד לא תקין', 'bad_entry_code');
  return withLock_(() => {
    const a = access_();
    const id = String(req.id || '');
    const u = a.users[id];
    if (!u || u.status !== 'approved') throw fail_('המשתמש לא נמצא', 'not_found');
    if (remove) delete u.entry;
    else {
      const h = hash_('entry|' + code);
      if (Object.keys(a.users).some((k) => k !== id && a.users[k].entry === h)) throw fail_('הקוד תפוס — נסו שוב', 'bad_entry_code');
      u.entry = h;
    }
    writeJson_(ACCESS_FILE, a);
    return { id: id, hasCode: !remove };
  });
}

function redeemCode_(req) {
  const id = deviceId_(req);
  const code = entryCode_(req.code);
  return withLock_(() => {
    const cache = CacheService.getScriptCache();
    const fails = Number(cache.get('entry:fails') || 0);
    if (fails >= MAX_RECOVERY_FAILS) throw fail_('יותר מדי ניסיונות. נסו שוב בעוד שעה.', 'too_many');
    const a = access_();
    const h = code ? hash_('entry|' + code) : '';
    const to = h ? Object.keys(a.users).filter((k) => a.users[k].status === 'approved' && a.users[k].entry === h)[0] : null;
    if (!to) {
      cache.put('entry:fails', String(fails + 1), 3600);
      throw fail_('הקוד לא מוכר. בדקו אותו, או פנו למנהל.', 'bad_entry_code');
    }
    if (to === id) return { status: 'approved', name: a.users[id].name };
    const here = a.users[id];
    if (here && here.status === 'approved') throw fail_('הטלפון הזה כבר מחובר בשם אחר', 'already_approved');
    const moved = moveDevice_(a, id, to);
    try {
      const mail = mailTo_();
      if (mail) MailApp.sendEmail(mail, 'כניסה בקוד: ' + moved.name,
        moved.name + ' נכנס/ה לאפליקציה עם קוד הכניסה האישי, מטלפון חדש. הטלפון הקודם נותק.' +
        '\n\nאם זה לא היה צפוי — ניהול ← גישה ← ' + moved.name + ' ← קוד חדש.\n' + APP_URL + '#/admin');
    } catch (e) { /* the entry stands without the mail */ }
    return { status: 'approved', name: moved.name };
  });
}

/* baseVersion הוא הגרסה שהמנהל ערך מעליה. אם בינתיים נשמרה גרסה אחרת —
   מטלפון אחר, או מלשונית ישנה — השמירה נדחית במקום לדרוס בשקט עבודה
   שהמנהל עצמו לא ראה. */
function putSeason_(req) {
  requireAdmin_(req);
  const season = req.season;
  if (!season || typeof season !== 'object' || Array.isArray(season)) {
    throw fail_('נתוני עונה לא תקינים', 'bad_season');
  }
  const text = JSON.stringify(season);
  if (text.length > MAX_SEASON_BYTES) throw fail_('נתוני העונה גדולים מדי', 'too_big');

  return withLock_(() => {
    const current = readJson_(SEASON_FILE, null) || { version: 0 };
    if (Number(req.baseVersion) !== Number(current.version)) {
      throw fail_('הנתונים עודכנו ממכשיר אחר מאז שנפתחו כאן. רעננו ונסו שוב.', 'conflict');
    }
    const next = { version: Number(current.version) + 1, updatedAt: new Date().toISOString(), season: season };
    writeJson_(SEASON_FILE, next);
    return { version: next.version, updatedAt: next.updatedAt };
  });
}

return { doPost, doGet, handle_, json_, fail_, adminCode_, sameString_, isAdmin_, requireAdmin_, hash_, deviceId_, viewer_, notPlayer_, requireCoach_, root_, file_, pieces_, cacheText_, cacheKeep_, readJson_, writeJson_, withLock_, access_, hello_, requestAccess_, mailTo_, notifyRequest_, getSeason_, forParents_, forPlayers_, positionsPlayed_, message_, setMessage_, league_, utf8Bytes_, parseLeague_, saveLeague_, putLeague_, pushLeague_, coachClip_, coachTime_, coachDate_, coachWeekday_, coachWords_, coachSameTeam_, coachSubject_, coachTransportNote_, normalizeCoachEvent_, coachEvents_, coachRoutine_, coachPlayed_, coachFindFixture_, coachCleanStored_, coachRecord_, coachChanges_, coachShownTraining_, coachDiffTraining_, coachProjectTraining_, coachShownGame_, coachDiffGame_, coachProjectGame_, coachTrimFeed_, applyCoachEvent_, pushCoach_, posterDir_, youtubeId_, driveId_, metaContent_, fetchImage_, findPoster_, makePoster_, mapCoords_, expandMapLink_, putLogo_, getPoster_, live_, canControl_, requireControl_, seesLive_, checkLiveState_, getLive_, watchers_, startLive_, publishLive_, putLive_, finishLive_, setLiveCode_, claimLive_, clearLiveControl_, clearLive_, coach_, setTrainingChange_, setCoachMatch_, setAway_, awayFor_, cloudinary_, sha1Hex_, cloudSign_, gallery_, saveGallery_, uploader_, galleryId_, usedToday_, extraPhotos_, leftToday_, publicItem_, getGallery_, signUpload_, cleanMatchRef_, addGalleryItem_, findItem_, hideGalleryItem_, destroyCloud_, deleteGalleryItem_, restoreGalleryItem_, tagGalleryItem_, tagMe_, setGallery_, blockUploader_, grantQuota_, adminPing_, listUsers_, setStatus_, setRole_, renameUser_, removeUser_, replaceUser_, moveDevice_, entryCode_, setEntryCode_, redeemCode_, putSeason_ };
}
