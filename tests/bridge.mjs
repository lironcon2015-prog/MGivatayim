// Server-side rules of tools/bridge.gs, run against the real file.
//   node tests/bridge.mjs                 → as Apps Script runs it
//   BRIDGE=server node tests/bridge.mjs   → as the Cloudflare server runs it
// (tests/server.mjs runs the second; every rule here holds on both.)
const { createBridge } = await import(process.env.BRIDGE === 'server' ? './server-bridge.mjs' : './mock-bridge.mjs');
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const ADMIN = 'test-admin-code-1234';
const devA = 'a'.repeat(64), devB = 'b'.repeat(64);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓', name); };
const err = (r) => (r.ok ? null : r.code);

const b = createBridge({ adminCode: ADMIN });

test('unknown device sees status none', () => {
  assert.equal(b.post({ action: 'hello', deviceKey: devA }).result.status, 'none');
});

test('a short device key is refused', () => {
  assert.equal(err(b.post({ action: 'hello', deviceKey: 'short' })), 'bad_device');
});

test('an unknown device cannot read the season', () => {
  assert.equal(err(b.post({ action: 'getSeason', deviceKey: devA })), 'not_approved');
});

test('requesting access needs a name', () => {
  assert.equal(err(b.post({ action: 'requestAccess', deviceKey: devA, name: '   ' })), 'bad_name');
});

test('a request becomes pending, and a pending device still cannot read', () => {
  assert.equal(b.post({ action: 'requestAccess', deviceKey: devA, name: 'אמא של איתי' }).result.status, 'pending');
  assert.equal(err(b.post({ action: 'getSeason', deviceKey: devA })), 'not_approved');
});

test('the raw device key never reaches Drive', () => {
  assert.ok(!b.driveFile('access.json').includes(devA));
});

test('admin actions refuse a wrong code', () => {
  assert.equal(err(b.post({ action: 'listUsers', adminCode: 'wrong-code-xxxxx' })), 'bad_code');
  assert.equal(err(b.post({ action: 'listUsers' })), 'bad_code');
});

test('a device key is not an admin code', () => {
  assert.equal(err(b.post({ action: 'putSeason', deviceKey: devA, season: {}, baseVersion: 0 })), 'bad_code');
});

let idA;
test('admin sees the pending request and approves it', () => {
  const users = b.post({ action: 'listUsers', adminCode: ADMIN }).result;
  assert.equal(users.length, 1);
  assert.equal(users[0].name, 'אמא של איתי');
  idA = users[0].id;
  assert.equal(b.post({ action: 'setStatus', adminCode: ADMIN, id: idA, status: 'approved' }).result.status, 'approved');
});

test('an approved device reads an empty season before anything is saved', () => {
  const r = b.post({ action: 'getSeason', deviceKey: devA }).result;
  assert.equal(r.version, 0);
  assert.equal(r.season, null);
});

test('admin saves; the approved device reads it back from Drive', () => {
  const r = b.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: { team: { name: 'מכבי גבעתיים' } } }).result;
  assert.equal(r.version, 1);
  b.clearCache();
  const s = b.post({ action: 'getSeason', deviceKey: devA }).result;
  assert.equal(s.version, 1);
  assert.equal(s.season.team.name, 'מכבי גבעתיים');
});

test('player minutes and past lineups reach the manager only', () => {
  const cur = b.post({ action: 'getSeason', adminCode: ADMIN }).result;
  const season = { ...cur.season,
    players: [{ id: 'p1', name: 'איתי', goals: 2, minutes: 120 }],
    matches: [{ date: '2026-09-19', opponent: 'בני לוד', gf: 1, ga: 0, lineup: [{ pid: 'p1', pos: 'ST' }], events: [{ id: 'g', type: 'goal', side: 'us', scorer: 'p1' }] }] };
  const r = b.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: cur.version, season }).result;
  b.clearCache();
  const parent = b.post({ action: 'getSeason', deviceKey: devA }).result.season;
  assert.equal('minutes' in parent.players[0], false, 'minutes sent to a parent');
  assert.equal(parent.players[0].goals, 2, 'the rest of the player stays');
  assert.equal('lineup' in parent.matches[0], false, 'a past lineup lets minutes be recomputed');
  assert.equal(parent.matches[0].events.length, 1, 'events stay: the timeline is built from them');
  const admin = b.post({ action: 'getSeason', adminCode: ADMIN }).result.season;
  assert.equal(admin.players[0].minutes, 120);
  assert.equal(admin.matches[0].lineup.length, 1);
  const again = b.post({ action: 'getSeason', adminCode: ADMIN }).result.season;
  assert.equal(again.players[0].minutes, 120, 'stripping for a parent must not touch the stored copy');
  assert.equal(r.version, cur.version + 1);
});

test('a short Google Maps link is opened for its coordinates, by the manager only, within Google', () => {
  b.redirect('https://maps.app.goo.gl/pin', 'https://www.google.com/maps/search/31.956020,+34.834553?entry=tts');
  b.redirect('https://maps.app.goo.gl/place', 'https://www.google.com/maps/place/X/data=!4m2');
  b.web('https://www.google.com/maps/place/X/data=!4m2', 'text/html', '<meta property="og:image" content="https://maps.google.com/maps/api/staticmap?center=32.070100%2C34.810500&amp;zoom=15">');
  b.redirect('https://maps.app.goo.gl/away', 'https://evil.example.com/?q=1.5,2.5');
  const go = (url, who = { adminCode: ADMIN }) => b.post({ action: 'expandMapLink', url, ...who });
  assert.equal(err(go('https://maps.app.goo.gl/pin', { deviceKey: devA })), 'not_coach', 'a parent cannot make the bridge fetch');
  assert.equal(go('https://maps.app.goo.gl/pin').result.coords, '31.956020,34.834553');
  assert.equal(go('https://maps.app.goo.gl/place').result.coords, '32.070100,34.810500', 'from the page when the link has none');
  assert.equal(err(go('https://maps.app.goo.gl/away')), 'no_coords', 'a redirect out of Google is not followed');
  assert.ok(!b.fetched.some((f) => f.url.startsWith('https://evil.example.com')));
  assert.equal(err(go('https://example.com/maps')), 'bad_url', 'only Google Maps links are fetched');
});

test('video posters: made by the manager, read by approved devices only', () => {
  const JPG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
  b.web('https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg', 'image/jpeg', JPG);
  b.web('https://example.com/clip', 'text/html', '<html><head><meta property="og:image" content="https://cdn.example.com/p.jpg?a=1&amp;b=2"></head></html>');
  b.web('https://cdn.example.com/p.jpg?a=1&b=2', 'image/png', [0x89, 0x50]);
  b.drivePicture('1AbCdEfGhIjKlMn', [9, 9, 9]);

  assert.equal(err(b.post({ action: 'makePoster', deviceKey: devA, url: 'https://youtu.be/abcDEF12345' })), 'bad_code');
  const yt = b.post({ action: 'makePoster', adminCode: ADMIN, url: 'https://www.youtube.com/watch?v=abcDEF12345' }).result.ref;
  const got = b.post({ action: 'getPoster', deviceKey: devA, ref: yt }).result;
  assert.equal(got.mime, 'image/jpeg');
  assert.deepEqual([...Buffer.from(got.data, 'base64')], JPG);

  const og = b.post({ action: 'makePoster', adminCode: ADMIN, url: 'https://example.com/clip' }).result.ref;
  assert.equal(b.post({ action: 'getPoster', deviceKey: devA, ref: og }).result.mime, 'image/png', 'og:image, &amp; decoded');
  const dr = b.post({ action: 'makePoster', adminCode: ADMIN, url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view' }).result.ref;
  assert.deepEqual([...Buffer.from(b.post({ action: 'getPoster', deviceKey: devA, ref: dr }).result.data, 'base64')], [9, 9, 9]);

  assert.equal(err(b.post({ action: 'makePoster', adminCode: ADMIN, url: 'https://nothing.example.com/x' })), 'no_poster');
  const again = b.post({ action: 'makePoster', adminCode: ADMIN, url: 'https://www.youtube.com/watch?v=abcDEF12345' }).result.ref;
  assert.equal(b.fileById(yt).isTrashed(), true, 'the same link replaces its old image instead of piling up');
  assert.notEqual(again, yt);

  assert.equal(err(b.post({ action: 'getPoster', deviceKey: devB, ref: again })), 'not_approved');
  const season = b.driveFileId('season.json');
  assert.ok(season);
  assert.equal(err(b.post({ action: 'getPoster', deviceKey: devA, ref: season })), 'not_found', 'getPoster must not read files outside posters/');
  assert.equal(err(b.post({ action: 'getPoster', deviceKey: devA, ref: yt })), 'not_found', 'a trashed image is gone');

  // Opponent crests: the manager uploads the bytes, parents read them back.
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
  assert.equal(err(b.post({ action: 'putLogo', deviceKey: devA, mime: 'image/png', data: png })), 'bad_code', 'a parent cannot upload a crest');
  assert.equal(err(b.post({ action: 'putLogo', adminCode: ADMIN, mime: 'text/html', data: png })), 'bad_image');
  assert.equal(err(b.post({ action: 'putLogo', adminCode: ADMIN, mime: 'image/png', data: '<svg>' })), 'bad_image');
  assert.equal(err(b.post({ action: 'putLogo', adminCode: ADMIN, mime: 'image/png', data: 'A'.repeat(300 * 1024) })), 'bad_image', 'size cap');
  const logo = b.post({ action: 'putLogo', adminCode: ADMIN, mime: 'image/png', data: png }).result.ref;
  const shown = b.post({ action: 'getPoster', deviceKey: devA, ref: logo }).result;
  assert.equal(shown.mime, 'image/png');
  assert.equal(shown.data, png);
  assert.equal(b.post({ action: 'putLogo', adminCode: ADMIN, mime: 'image/png', data: png }).result.ref, logo, 'the same image is kept once');
});

test('a save over a stale version is rejected, not silently overwritten', () => {
  assert.equal(err(b.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: { x: 1 } })), 'conflict');
  const s = b.post({ action: 'getSeason', adminCode: ADMIN }).result;
  assert.equal(s.season.team.name, 'מכבי גבעתיים');
});

test('a malformed season is rejected', () => {
  assert.equal(err(b.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 1, season: [1, 2] })), 'bad_season');
});

test('an approved device cannot write', () => {
  assert.equal(err(b.post({ action: 'putSeason', deviceKey: devA, baseVersion: 1, season: {} })), 'bad_code');
});

test('revoking locks the device out immediately', () => {
  b.post({ action: 'setStatus', adminCode: ADMIN, id: idA, status: 'revoked' });
  assert.equal(err(b.post({ action: 'getSeason', deviceKey: devA })), 'not_approved');
  assert.equal(b.post({ action: 'hello', deviceKey: devA }).result.status, 'revoked');
});

test('a revoked device may ask again, landing back in pending — not approved', () => {
  assert.equal(b.post({ action: 'requestAccess', deviceKey: devA, name: 'שוב' }).result.status, 'pending');
  assert.equal(err(b.post({ action: 'getSeason', deviceKey: devA })), 'not_approved');
});

test('another device is unaffected by the first one\'s approval', () => {
  assert.equal(b.post({ action: 'hello', deviceKey: devB }).result.status, 'none');
});

test('a request says who is asking; the role applies only when the manager approves', () => {
  const c = createBridge({ adminCode: ADMIN });
  const key = (i) => String(i).padStart(64, 'r');
  c.post({ action: 'requestAccess', deviceKey: key(1), name: 'המאמן', role: 'coach' });
  c.post({ action: 'requestAccess', deviceKey: key(2), name: 'עידו', role: 'player' });
  c.post({ action: 'requestAccess', deviceKey: key(3), name: 'מתחזה', role: 'admin' });
  const users = () => c.post({ action: 'listUsers', adminCode: ADMIN }).result;
  const by = (n) => users().find((u) => u.name === n);
  assert.equal(by('המאמן').asked, 'coach');
  assert.equal(by('המאמן').role, undefined, 'a request granted its role before approval');
  assert.equal(by('מתחזה').asked, undefined, 'an unknown role was kept');
  assert.equal(err(c.post({ action: 'getSeason', deviceKey: key(1) })), 'not_approved');
  c.post({ action: 'setStatus', adminCode: ADMIN, id: by('המאמן').id, status: 'approved' });
  c.post({ action: 'setStatus', adminCode: ADMIN, id: by('עידו').id, status: 'approved' });
  assert.equal(by('המאמן').role, 'coach');
  assert.equal(by('עידו').role, 'player');
  assert.equal(by('עידו').pid, undefined, 'a player was linked without the manager');
  assert.equal(by('המאמן').asked, undefined);
  assert.equal(c.post({ action: 'getSeason', deviceKey: key(1) }).result.role, 'coach');
  // Changing one's mind before the answer: the request carries the new choice.
  c.post({ action: 'requestAccess', deviceKey: key(4), name: 'גל', role: 'coach' });
  c.post({ action: 'requestAccess', deviceKey: key(4), name: 'גל' });
  assert.equal(by('גל').asked, undefined);
});

test('a new access request mails the owner, at most once in a while', () => {
  const c = createBridge({ adminCode: ADMIN });
  const key = (i) => String(i).padStart(64, 'm');
  c.post({ action: 'requestAccess', deviceKey: key(1), name: 'דנה כהן' });
  assert.equal(c.mails.length, 1);
  assert.equal(c.mails[0].to, 'owner@example.com');
  assert.match(c.mails[0].subject, /דנה כהן/);
  assert.match(c.mails[0].body, /#\/admin/);
  assert.ok(!c.mails[0].body.includes(key(1)), 'the device key went out by mail');
  // Sending again from the same phone is not a new request.
  c.post({ action: 'requestAccess', deviceKey: key(1), name: 'דנה' });
  // Another request inside the window waits for the next mail.
  c.post({ action: 'requestAccess', deviceKey: key(2), name: 'יוסי' });
  assert.equal(c.mails.length, 1, 'mailed again inside the window');
  c.clearCache();                                   // the window is over
  c.post({ action: 'requestAccess', deviceKey: key(3), name: 'רוני' });
  assert.equal(c.mails.length, 2);
  assert.match(c.mails[1].body, /ממתינות עכשיו 3 בקשות/);
  // NOTIFY_EMAIL picks the address; "off" turns it off.
  c.setProp('NOTIFY_EMAIL', 'manager@example.com'); c.clearCache();
  c.post({ action: 'requestAccess', deviceKey: key(4), name: 'גל' });
  assert.equal(c.mails.at(-1).to, 'manager@example.com');
  c.setProp('NOTIFY_EMAIL', 'off'); c.clearCache();
  c.post({ action: 'requestAccess', deviceKey: key(5), name: 'עדי' });
  assert.equal(c.mails.length, 3);
});

test('a mail that fails does not fail the request', () => {
  const c = createBridge({ adminCode: ADMIN });
  c.mails.push = () => { throw new Error('quota'); };
  assert.equal(c.post({ action: 'requestAccess', deviceKey: 'f'.repeat(64), name: 'נועה' }).result.status, 'pending');
});

test('pending requests are capped', () => {
  const c = createBridge({ adminCode: ADMIN });
  let last;
  for (let i = 0; i < 45; i++) last = c.post({ action: 'requestAccess', deviceKey: String(i).padStart(40, 'x'), name: 'n' + i });
  assert.equal(err(last), 'too_many');
});

test('a missing or short admin code in the bridge is reported as a setup problem', () => {
  const c = createBridge({ adminCode: '' });
  assert.equal(err(c.post({ action: 'adminPing', adminCode: 'x' })), 'setup');
  c.setProp('ADMIN_CODE', 'short');
  assert.match(c.post({ action: 'adminPing', adminCode: 'short' }).error, /קצר מדי/);
});

// ---- live ----
console.log('live:');
{
  const L = createBridge({ adminCode: ADMIN });
  const dev = (ch) => ch.repeat(64);
  const approve = (key, name) => {
    L.post({ action: 'requestAccess', deviceKey: key, name });
    const id = L.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.name === name).id;
    L.post({ action: 'setStatus', adminCode: ADMIN, id, status: 'approved' });
    return id;
  };
  const parent = dev('p'), other = dev('o'), stranger = dev('s');
  const parentId = approve(parent, 'אבא של איתי');
  approve(other, 'אמא של דניאל');
  const state = (extra = {}) => ({ id: 'M1', status: 'running', opponent: 'בני לוד', date: '2026-10-03', format: [30, 30, 20],
    lineup: [], players: [], events: [], ...extra });

  test('no live match yet: an approved device reads an empty state', () => {
    const r = L.post({ action: 'getLive', deviceKey: parent }).result;
    assert.equal(r.state, null);
    assert.equal(r.canControl, false);
    assert.ok(r.serverNow > 0);
  });

  test('a device that was never approved cannot watch', () => {
    assert.equal(err(L.post({ action: 'getLive', deviceKey: stranger })), 'not_approved');
  });

  test('only the manager can start a live match', () => {
    assert.equal(err(L.post({ action: 'startLive', deviceKey: parent, state: state() })), 'bad_code');
    assert.equal(L.post({ action: 'startLive', adminCode: ADMIN, state: state() }).result.version, 1);
  });

  test('a second live match is refused while one is open', () => {
    assert.equal(err(L.post({ action: 'startLive', adminCode: ADMIN, state: state({ id: 'M2' }) })), 'live_exists');
  });

  test('watchers get the state, then "unchanged" with no body until it changes', () => {
    const r1 = L.post({ action: 'getLive', deviceKey: parent }).result;
    assert.equal(r1.state.id, 'M1');
    const r2 = L.post({ action: 'getLive', deviceKey: parent, since: r1.version }).result;
    assert.equal(r2.unchanged, true);
    assert.equal(r2.state, undefined);
  });

  test('the manager sees who has the live screen open, and only the manager', () => {
    L.post({ action: 'getLive', deviceKey: parent, watching: true });
    L.post({ action: 'getLive', deviceKey: other });   // app open, not on the live screen
    const w = L.post({ action: 'getLive', adminCode: ADMIN }).result.control.watchers;
    assert.deepEqual(w, [{ name: 'אבא של איתי', coach: false }]);
    assert.equal(L.post({ action: 'getLive', deviceKey: other, watching: true }).result.control, undefined);
    assert.equal(L.post({ action: 'getLive', adminCode: ADMIN }).result.control.watchers.length, 2);
  });

  test('watching is kept in the cache, never written to Drive', () => {
    const before = L.writes;
    L.post({ action: 'getLive', deviceKey: parent, watching: true });
    assert.equal(L.writes, before);
  });

  test('an approved parent without a code cannot update the match', () => {
    assert.equal(err(L.post({ action: 'putLive', deviceKey: parent, baseVersion: 1, state: state() })), 'not_controller');
  });

  test('the manager updates; a stale base version is a conflict', () => {
    assert.equal(L.post({ action: 'putLive', adminCode: ADMIN, baseVersion: 1, state: state({ events: [{ id: 'g1', type: 'goal', side: 'us' }] }) }).result.version, 2);
    assert.equal(err(L.post({ action: 'putLive', adminCode: ADMIN, baseVersion: 1, state: state() })), 'conflict');
  });

  test('a live code must be 4–24 characters and is set by the manager only', () => {
    assert.equal(err(L.post({ action: 'setLiveCode', adminCode: ADMIN, code: '12' })), 'bad_code_format');
    assert.equal(err(L.post({ action: 'setLiveCode', deviceKey: parent, code: '4821' })), 'bad_code');
    assert.equal(L.post({ action: 'setLiveCode', adminCode: ADMIN, code: '4821' }).result.codeActive, true);
  });

  test('the code is stored hashed, not as typed', () => {
    assert.ok(!L.driveFile('live.json').includes('4821'));
  });

  test('a wrong code counts down the attempts', () => {
    assert.match(L.post({ action: 'claimLive', deviceKey: parent, code: '0000' }).error, /נותרו 4/);
    assert.equal(L.post({ action: 'getLive', adminCode: ADMIN }).result.control.attemptsLeft, 4);
  });

  test('the right code gives this device control — once', () => {
    assert.equal(L.post({ action: 'claimLive', deviceKey: parent, code: '4821' }).result.canControl, true);
    assert.equal(L.post({ action: 'getLive', deviceKey: parent }).result.canControl, true);
    assert.equal(err(L.post({ action: 'claimLive', deviceKey: other, code: '4821' })), 'no_code');
    assert.deepEqual(L.post({ action: 'getLive', adminCode: ADMIN }).result.control.controllers, ['אבא של איתי']);
  });

  test('the parent in control can update; a watching parent still cannot', () => {
    assert.equal(L.post({ action: 'putLive', deviceKey: parent, baseVersion: 2, state: state({ events: [{ id: 'g1', type: 'goal', side: 'us' }, { id: 'g2', type: 'goal', side: 'them' }] }) }).result.version, 3);
    assert.equal(err(L.post({ action: 'putLive', deviceKey: other, baseVersion: 3, state: state() })), 'not_controller');
  });

  test('a client cannot grant control by writing it into the state', () => {
    L.post({ action: 'putLive', deviceKey: parent, baseVersion: 3, state: state({ meta: { controllers: ['x'] }, events: [{ id: 'g1', type: 'goal', side: 'us' }, { id: 'g2', type: 'goal', side: 'them' }] }) });
    assert.equal(L.post({ action: 'getLive', deviceKey: other }).result.canControl, false);
  });

  test('five wrong codes lock the code for everyone', () => {
    L.post({ action: 'setLiveCode', adminCode: ADMIN, code: 'SECRET1' });
    let last;
    for (let i = 0; i < 5; i++) last = L.post({ action: 'claimLive', deviceKey: other, code: 'guess' + i });
    assert.equal(err(last), 'code_locked');
    assert.equal(err(L.post({ action: 'claimLive', deviceKey: other, code: 'SECRET1' })), 'no_code');
  });

  test('revoking a parent\'s access also ends their control', () => {
    L.post({ action: 'setStatus', adminCode: ADMIN, id: parentId, status: 'revoked' });
    assert.ok(!L.post({ action: 'getLive', adminCode: ADMIN }).result.control.watchers.some((x) => x.name === 'אבא של איתי'), 'a revoked device still listed as watching');
    assert.equal(err(L.post({ action: 'putLive', deviceKey: parent, baseVersion: 4, state: state() })), 'not_approved');
    L.post({ action: 'setStatus', adminCode: ADMIN, id: parentId, status: 'approved' });
  });

  test('finishing writes the result into the season, counted from the events', () => {
    L.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: { team: { name: 'מכבי גבעתיים' }, nextMatch: { opponent: 'בני לוד' }, matches: [] } });
    const v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    const ended = state({ status: 'ended', round: '<img src=x>', events: [
      { id: 'a', type: 'goal', side: 'us', scorer: 'p1' }, { id: 'b', type: 'goal', side: 'us' }, { id: 'c', type: 'goal', side: 'them' }] });
    const r = L.post({ action: 'finishLive', deviceKey: parent, baseVersion: v, state: ended }).result;
    assert.deepEqual([r.gf, r.ga], [2, 1]);
    const season = L.post({ action: 'getSeason', deviceKey: parent }).result.season;
    assert.equal(season.matches.length, 1);
    assert.equal(season.matches[0].liveId, 'M1');
    assert.equal(season.matches[0].round, null, 'a round that is not a number is not stored');
    assert.equal(season.matches[0].friendly, false, 'a league match came out a training match');
    assert.equal(season.nextMatch, null);
  });

  test('finishing again after a correction replaces the row, never duplicates it', () => {
    const v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    const ended = state({ status: 'ended', events: [{ id: 'a', type: 'goal', side: 'us' }], fixture: { date: '2030-11-08', opponent: 'בני לוד', extra: 'x' } });
    L.post({ action: 'finishLive', adminCode: ADMIN, baseVersion: v, state: ended });
    const season = L.post({ action: 'getSeason', adminCode: ADMIN }).result.season;
    assert.equal(season.matches.length, 1);
    assert.deepEqual([season.matches[0].gf, season.matches[0].ga], [1, 0]);
    assert.deepEqual(season.matches[0].fixture, { date: '2030-11-08', opponent: 'בני לוד' }, 'the schedule row it came from, and nothing else from the client');
    assert.equal(season.matches[0].date, '2026-10-03', 'dated by the match, not by the schedule');
  });

  test('a training match finished live stays one, and the flag is only ever true or false', () => {
    // Ends as it began — one goal, not a training match — for the tests after it.
    for (const [sent, kept] of [[true, true], ['<b>', false]]) {
      const v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
      L.post({ action: 'finishLive', adminCode: ADMIN, baseVersion: v, state: state({ status: 'ended', friendly: sent, events: [{ id: 'a', type: 'goal', side: 'us' }] }) });
      assert.equal(L.post({ action: 'getSeason', adminCode: ADMIN }).result.season.matches[0].friendly, kept);
    }
  });

  test('after the match ends the parent\'s control ends with it', () => {
    const v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    assert.equal(err(L.post({ action: 'putLive', deviceKey: parent, baseVersion: v, state: state({ status: 'ended' }) })), 'not_controller');
    const rewrite = state({ status: 'ended', events: Array.from({ length: 9 }, (_, i) => ({ id: 'x' + i, type: 'goal', side: 'us' })) });
    assert.equal(err(L.post({ action: 'finishLive', deviceKey: parent, baseVersion: v, state: rewrite })), 'conflict',
      'a finished match is not the parent\'s to rewrite');
    assert.equal(L.post({ action: 'getSeason', adminCode: ADMIN }).result.season.matches[0].gf, 1);
    assert.equal(L.post({ action: 'getLive', deviceKey: parent }).result.canControl, false);
  });

  test('clearing the live match leaves nothing to watch; a new one can start', () => {
    L.post({ action: 'clearLive', adminCode: ADMIN });
    assert.equal(L.post({ action: 'getLive', deviceKey: parent }).result.state, null);
    assert.ok(L.post({ action: 'startLive', adminCode: ADMIN, state: state({ id: 'M2' }) }).ok);
    assert.deepEqual(L.post({ action: 'getLive', adminCode: ADMIN }).result.control.controllers, []);
    assert.ok(L.post({ action: 'getSeason', adminCode: ADMIN }).result.season.matches.some((m) => m.liveId === 'M1'),
      'closing the screen after the end keeps the saved result');
  });

  test('cancelling a match that was saved, reopened and then cancelled takes its row out of the season', () => {
    let v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    const goal = [{ id: 'z1', type: 'goal', side: 'us', pid: 'p9' }];
    L.post({ action: 'finishLive', adminCode: ADMIN, baseVersion: v, state: state({ id: 'M2', status: 'ended', events: goal }) });
    assert.ok(L.post({ action: 'getSeason', adminCode: ADMIN }).result.season.matches.some((m) => m.liveId === 'M2'));
    v = L.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    L.post({ action: 'putLive', adminCode: ADMIN, baseVersion: v, state: state({ id: 'M2', status: 'fulltime', events: goal }) });   // reopened
    const r = L.post({ action: 'clearLive', adminCode: ADMIN, discard: true }).result;
    const matches = L.post({ action: 'getSeason', adminCode: ADMIN }).result.season.matches;
    assert.ok(!matches.some((m) => m.liveId === 'M2'), 'the cancelled match is still in the season');
    assert.ok(matches.some((m) => m.liveId === 'M1'), 'another live match was taken out with it');
    assert.ok(r.seasonVersion > 0, 'the client is not told the season changed');
  });

  test('only the manager can cancel', () => {
    assert.equal(err(L.post({ action: 'clearLive', deviceKey: parent, discard: true })), 'bad_code');
  });
}

// The coach: an approved device the manager marked. It reads what the
// manager reads about minutes and writes only its own data (threshold and
// attendance) — never the season, the live match or anyone's access.
{
  const C = createBridge({ adminCode: ADMIN });
  const coach = 'c'.repeat(64), parent = 'd'.repeat(64), other = 'e'.repeat(64);
  const approve = (key, name) => {
    C.post({ action: 'requestAccess', deviceKey: key, name });
    const id = C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.name === name).id;
    C.post({ action: 'setStatus', adminCode: ADMIN, id, status: 'approved' });
    return id;
  };
  const coachId = approve(coach, 'המאמן');
  approve(parent, 'הורה');
  approve(other, 'הורה אחר');
  C.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: {
    players: [{ id: 'p1', name: 'איתי', minutes: 30 }],
    matches: [{ liveId: 'OLD', date: '2026-09-19', opponent: 'בני לוד', gf: 1, ga: 0, lineup: [{ pid: 'p1', pos: 'ST' }], events: [] }] } });

  test('only the manager can mark a coach, and only with a known role', () => {
    assert.equal(err(C.post({ action: 'setRole', deviceKey: coach, id: coachId, role: 'coach' })), 'bad_code');
    assert.equal(err(C.post({ action: 'setRole', adminCode: ADMIN, id: coachId, role: 'admin' })), 'bad_role');
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: 25 })), 'not_coach',
      'an approved device is not a coach until marked');
    assert.equal(C.post({ action: 'setRole', adminCode: ADMIN, id: coachId, role: 'coach' }).result.role, 'coach');
    assert.equal(C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.id === coachId).role, 'coach');
  });

  test('only the manager renames a device, and an approved device keeps the new name', () => {
    assert.equal(err(C.post({ action: 'renameUser', deviceKey: coach, id: coachId, name: 'מישהו אחר' })), 'bad_code');
    assert.equal(err(C.post({ action: 'renameUser', adminCode: ADMIN, id: coachId, name: '   ' })), 'bad_name');
    assert.equal(err(C.post({ action: 'renameUser', adminCode: ADMIN, id: 'nobody', name: 'x' })), 'not_found');
    assert.equal(C.post({ action: 'renameUser', adminCode: ADMIN, id: coachId, name: '  דני   המאמן ' }).result.name, 'דני המאמן');
    const u = C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((x) => x.id === coachId);
    assert.equal(u.name, 'דני המאמן');
    assert.equal(u.role, 'coach', 'renaming leaves the role alone');
    assert.equal(u.status, 'approved');
    // The device asking again does not undo the manager's name.
    assert.equal(C.post({ action: 'requestAccess', deviceKey: coach, name: 'המאמן' }).result.name, 'דני המאמן');
  });

  test('the coach reads minutes and past lineups; a parent still does not', () => {
    const c = C.post({ action: 'getSeason', deviceKey: coach }).result;
    assert.equal(c.role, 'coach');
    assert.equal(c.season.matches[0].lineup.length, 1);
    assert.deepEqual(c.coach, { minDefault: 20, matches: {}, away: {} });
    const p = C.post({ action: 'getSeason', deviceKey: parent }).result;
    assert.equal(p.role, 'parent');
    assert.equal('lineup' in p.season.matches[0], false);
    assert.equal('coach' in p, false, 'coach data sent to a parent');
    assert.equal(C.post({ action: 'getSeason', adminCode: ADMIN }).result.role, 'admin');
  });

  test('a parent cannot write coach data', () => {
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: parent, liveId: 'M1', min: 5 })), 'not_coach');
  });

  test('the coach writes threshold and attendance; the new threshold becomes the default without rewriting the past', () => {
    const r = C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: 25, absent: ['p2', 'p2', 'p3'] }).result;
    assert.equal(r.minDefault, 25);
    assert.deepEqual(r.matches.M1, { min: 25, absent: ['p2', 'p3'] });
    assert.equal(r.matches.OLD.min, 20, 'a match played under the old default keeps it');
    const again = C.post({ action: 'setCoachMatch', adminCode: ADMIN, liveId: 'M1', absent: [] }).result;
    assert.deepEqual(again.matches.M1, { min: 25, absent: [] }, 'attendance alone leaves the threshold');
    C.clearCache();
    assert.equal(C.post({ action: 'getSeason', deviceKey: coach }).result.coach.minDefault, 25);
  });

  test('coach data is validated', () => {
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: '<img>', min: 20 })), 'bad_match');
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: -1 })), 'bad_min');
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: 2.5 })), 'bad_min');
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', absent: 'p1' })), 'bad_absent');
  });

  test('a match opened ahead is hidden from parents until published; the coach and a controller see it', () => {
    C.post({ action: 'clearLive', adminCode: ADMIN, discard: true });
    C.post({ action: 'startLive', adminCode: ADMIN, state: { id: 'H1', status: 'setup', opponent: 'x' } });
    const p0 = C.post({ action: 'getLive', deviceKey: parent }).result;
    assert.equal(p0.state, null, 'a parent sees a match that was not published');
    assert.equal(p0.canControl, false);
    assert.equal(C.post({ action: 'getLive', deviceKey: coach }).result.state.id, 'H1', 'the coach does not see it');
    assert.equal(C.post({ action: 'getLive', deviceKey: coach }).result.hidden, true);
    // A parent who got a code sees it before it is published.
    C.post({ action: 'setLiveCode', adminCode: ADMIN, code: '5151' });
    assert.ok(C.post({ action: 'claimLive', deviceKey: parent, code: '5151' }).ok);
    assert.equal(C.post({ action: 'getLive', deviceKey: parent }).result.state.id, 'H1', 'the controller does not see it');
    assert.equal(C.post({ action: 'getLive', deviceKey: other }).result.state, null);
    // Only the manager publishes; the parent polling "since" gets it.
    const since = C.post({ action: 'getLive', deviceKey: other }).result.version;
    assert.equal(err(C.post({ action: 'publishLive', deviceKey: parent })), 'bad_code');
    assert.equal(err(C.post({ action: 'publishLive', deviceKey: coach })), 'bad_code');
    C.post({ action: 'publishLive', adminCode: ADMIN });
    const p1 = C.post({ action: 'getLive', deviceKey: other, since }).result;
    assert.equal(p1.state && p1.state.id, 'H1', 'published, but a polling parent is told nothing changed');
    assert.equal(p1.hidden, undefined);
    // Hidden again before kick-off; kick-off publishes by itself.
    C.post({ action: 'publishLive', adminCode: ADMIN, hidden: true });
    assert.equal(C.post({ action: 'getLive', deviceKey: other }).result.state, null);
    const v = C.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    C.post({ action: 'putLive', adminCode: ADMIN, baseVersion: v, state: { id: 'H1', status: 'running', opponent: 'x' } });
    assert.equal(C.post({ action: 'getLive', deviceKey: other }).result.state.status, 'running', 'kick-off did not publish');
    assert.equal(err(C.post({ action: 'publishLive', adminCode: ADMIN, hidden: true })), 'bad_live');
    C.post({ action: 'clearLive', adminCode: ADMIN, discard: true });
  });

  test('the coach controls the live match like a code holder, and writes nothing else: not the season, not access', () => {
    assert.equal(err(C.post({ action: 'putSeason', deviceKey: coach, baseVersion: 1, season: {} })), 'bad_code');
    assert.equal(err(C.post({ action: 'startLive', deviceKey: coach, state: { id: 'X', status: 'setup' } })), 'bad_code');
    C.post({ action: 'clearLive', adminCode: ADMIN, discard: true });
    C.post({ action: 'startLive', adminCode: ADMIN, state: { id: 'X', status: 'setup' } });
    // A parent without a code still cannot.
    const pv = C.post({ action: 'getLive', deviceKey: other }).result;
    assert.equal(pv.canControl, false);
    const v = C.post({ action: 'getLive', deviceKey: coach }).result;
    assert.equal(v.canControl, true, 'the coach controls the match without a code');
    assert.equal(C.post({ action: 'putLive', deviceKey: coach, baseVersion: v.version, state: { id: 'X', status: 'setup', lineup: [{ pid: 'p1', pos: 'GK' }] } }).ok, true);
    assert.equal(err(C.post({ action: 'putLive', deviceKey: other, baseVersion: v.version + 1, state: { id: 'X', status: 'running' } })), 'not_controller');
    // Opening, publishing, codes and discarding stay the manager's.
    assert.equal(err(C.post({ action: 'publishLive', deviceKey: coach })), 'bad_code');
    assert.equal(err(C.post({ action: 'setLiveCode', deviceKey: coach, code: '1234' })), 'bad_code');
    assert.equal(err(C.post({ action: 'clearLive', deviceKey: coach, discard: true })), 'bad_code');
    // The coach finishes it; once saved, only the manager corrects it.
    const v2 = C.post({ action: 'getLive', deviceKey: coach }).result.version;
    const ended = { id: 'X', status: 'ended', opponent: 'y', date: '2026-10-01', events: [] };
    assert.equal(C.post({ action: 'finishLive', deviceKey: coach, baseVersion: v2, state: ended }).ok, true);
    const v3 = C.post({ action: 'getLive', deviceKey: coach }).result.version;
    assert.equal(err(C.post({ action: 'finishLive', deviceKey: coach, baseVersion: v3, state: ended })), 'conflict');
    assert.equal(err(C.post({ action: 'putLive', deviceKey: coach, baseVersion: v3, state: { ...ended, status: 'running' } })), 'not_controller');
    C.post({ action: 'clearLive', adminCode: ADMIN, discard: true });
    assert.equal(err(C.post({ action: 'setStatus', deviceKey: coach, id: coachId, status: 'approved' })), 'bad_code');
  });

  test('a training change for one date: the coach and the manager write it, and nothing else in the season', () => {
    const before = C.post({ action: 'getSeason', adminCode: ADMIN }).result;
    const change = { cancelled: false, start: '16:30', end: '', venue: { name: 'מכביה', address: 'פרץ ברנשטיין 7', waze: '31.9,34.8' }, junk: 1 };
    assert.equal(err(C.post({ action: 'setTrainingChange', deviceKey: parent, date: '2026-10-01', change })), 'not_coach');
    assert.equal(err(C.post({ action: 'setTrainingChange', deviceKey: coach, date: 'tomorrow', change })), 'bad_date');
    assert.equal(err(C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-01', change: { start: '<b>' } })), 'bad_time');
    const r = C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-01', change }).result;
    assert.equal(r.version, before.version + 1, 'a new version, so every phone picks it up');
    // A second change on the same date replaces the first.
    C.post({ action: 'setTrainingChange', adminCode: ADMIN, date: '2026-10-01', change: { ...change, cancelled: true } });
    C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-03', change: { start: '09:00' } });
    const after = C.post({ action: 'getSeason', adminCode: ADMIN }).result.season;
    assert.deepEqual(after.trainingChanges, [
      { date: '2026-10-01', cancelled: true, start: '16:30', end: '', venue: { name: 'מכביה', address: 'פרץ ברנשטיין 7', waze: '31.9,34.8' } },
      { date: '2026-10-03', cancelled: false, start: '09:00', end: '', venue: { name: '', address: '', waze: '' } },
    ], 'rebuilt field by field, one per date');
    const { trainingChanges: _t, ...rest } = after;
    const { trainingChanges: _b, ...restBefore } = before.season;
    assert.deepEqual(rest, restBefore, 'nothing else in the season changed');
    // Moved to another day: kept on its own date, with where it went.
    assert.equal(err(C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-03', change: { movedTo: 'soon' } })), 'bad_date');
    C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-03', change: { movedTo: '2026-10-04', start: '10:00' } });
    const moved = C.post({ action: 'getSeason', adminCode: ADMIN }).result.season.trainingChanges.find((c) => c.date === '2026-10-03');
    assert.deepEqual([moved.movedTo, moved.start], ['2026-10-04', '10:00']);
    // Back to the routine.
    C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-03', change: null });
    assert.deepEqual(C.post({ action: 'getSeason', adminCode: ADMIN }).result.season.trainingChanges.map((c) => c.date), ['2026-10-01']);
  });

  test('unmarking or revoking a coach takes the minutes away', () => {
    C.post({ action: 'setRole', adminCode: ADMIN, id: coachId, role: 'parent' });
    const r = C.post({ action: 'getSeason', deviceKey: coach }).result;
    assert.equal(r.role, 'parent');
    assert.equal('coach' in r, false);
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: 20 })), 'not_coach');
    C.post({ action: 'setRole', adminCode: ADMIN, id: coachId, role: 'coach' });
    C.post({ action: 'setStatus', adminCode: ADMIN, id: coachId, status: 'revoked' });
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', min: 20 })), 'not_approved');
    assert.equal(err(C.post({ action: 'setTrainingChange', deviceKey: coach, date: '2026-10-01', change: null })), 'not_approved');
  });
}

// The gallery: parents upload straight to Cloudinary with a signature the
// bridge makes; the list lives in gallery.json. Published at once, hidden
// by any parent, restored or deleted by the manager.
console.log('gallery:');
{
  const G = createBridge({ adminCode: ADMIN });
  const approve = (key, name) => {
    G.post({ action: 'requestAccess', deviceKey: key, name });
    const id = G.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.name === name).id;
    G.post({ action: 'setStatus', adminCode: ADMIN, id, status: 'approved' });
    return id;
  };
  const noa = 'n'.repeat(64), gal = 'g'.repeat(64), stranger = 's'.repeat(64);
  const noaId = approve(noa, 'אמא של נועם');
  approve(gal, 'אבא של גיא');
  const upload = (key, kind = 'image', extra = {}) => {
    const sig = G.post({ action: 'signUpload', deviceKey: key, kind });
    if (!sig.ok) return sig;
    return G.post({ action: 'addGalleryItem', deviceKey: key, pid: sig.result.public_id, w: 1600, h: 1200, match: { date: '2026-09-19', opponent: 'בני לוד' }, ...extra });
  };

  test('without Cloudinary keys the gallery is off, and nothing is signed', () => {
    assert.equal(G.post({ action: 'getGallery', deviceKey: noa }).result.enabled, false);
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' })), 'no_gallery');
  });

  G.setProp('CLOUDINARY_CLOUD', 'mg-demo');
  G.setProp('CLOUDINARY_KEY', '123456');
  G.setProp('CLOUDINARY_SECRET', 'shh-secret');

  test('only an approved device gets a signature', () => {
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: stranger, kind: 'image' })), 'not_approved');
    assert.equal(err(G.post({ action: 'getGallery', deviceKey: stranger })), 'not_approved');
  });

  test('the signature is Cloudinary\'s: sorted params and the secret, and the secret never leaves', () => {
    const r = G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' });
    const { public_id, timestamp, allowed_formats, signature } = r.result;
    const expected = createHash('sha1').update(`allowed_formats=${allowed_formats}&public_id=${public_id}&timestamp=${timestamp}shh-secret`).digest('hex');
    assert.equal(signature, expected);
    assert.ok(!JSON.stringify(r).includes('shh-secret'));
    assert.match(public_id, /^mg\/[a-z0-9]+$/);
    assert.ok(!allowed_formats.includes('mp4'), 'an image signature allows video formats');
  });

  test('an upload is published at once and carries the uploader\'s name', () => {
    const r = upload(noa);
    assert.ok(r.ok, JSON.stringify(r));
    const g = G.post({ action: 'getGallery', deviceKey: gal }).result;
    assert.equal(g.items.length, 1);
    assert.equal(g.items[0].byName, 'אמא של נועם');
    assert.equal(g.items[0].mine, false);
    assert.equal('by' in g.items[0], false, 'a parent gets another device\'s id');
  });

  test('a file id the device was not signed for cannot be listed', () => {
    const sig = G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' }).result;
    assert.equal(err(G.post({ action: 'addGalleryItem', deviceKey: gal, pid: sig.public_id })), 'bad_upload');
    assert.equal(err(G.post({ action: 'addGalleryItem', deviceKey: gal, pid: 'mg/made-up' })), 'bad_upload');
  });

  test('the daily limit is kept per device and per kind', () => {
    G.post({ action: 'setGallery', adminCode: ADMIN, dayPhotos: 2, dayVideos: 1 });
    assert.ok(upload(gal).ok && upload(gal).ok);
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: gal, kind: 'image' })), 'quota');
    assert.ok(upload(gal, 'video', { dur: 40 }).ok, 'the photo limit also stopped a video');
    assert.equal(G.post({ action: 'getGallery', deviceKey: gal }).result.left.video, 0);
    G.post({ action: 'setGallery', adminCode: ADMIN, dayPhotos: 30, dayVideos: 3 });
  });

  let item;
  test('any parent hides; the item leaves everyone else\'s gallery, the uploader still sees it', () => {
    item = G.post({ action: 'getGallery', deviceKey: gal }).result.items.find((x) => x.byName === 'אמא של נועם');
    assert.ok(G.post({ action: 'hideGalleryItem', deviceKey: gal, id: item.id, why: 'mine' }).ok);
    assert.ok(!G.post({ action: 'getGallery', deviceKey: gal }).result.items.some((x) => x.id === item.id));
    const own = G.post({ action: 'getGallery', deviceKey: noa }).result.items.find((x) => x.id === item.id);
    assert.equal(own.status, 'hidden');
    assert.equal('hiddenBy' in own, false, 'the uploader learns who hid it');
  });

  test('the manager sees who hid it and why, and restores it', () => {
    const it = G.post({ action: 'getGallery', adminCode: ADMIN }).result.items.find((x) => x.id === item.id);
    assert.deepEqual([it.hiddenBy.name, it.hiddenBy.why], ['אבא של גיא', 'mine']);
    assert.equal(G.post({ action: 'adminPing', adminCode: ADMIN }).result.galleryWaiting, 1);
    assert.equal(err(G.post({ action: 'restoreGalleryItem', deviceKey: noa, id: item.id })), 'bad_code');
    G.post({ action: 'restoreGalleryItem', adminCode: ADMIN, id: item.id });
    assert.ok(G.post({ action: 'getGallery', deviceKey: gal }).result.items.some((x) => x.id === item.id));
  });

  test('only the uploader deletes their own; the file goes from Cloudinary too', () => {
    assert.equal(err(G.post({ action: 'deleteGalleryItem', deviceKey: gal, id: item.id })), 'not_yours');
    assert.ok(G.post({ action: 'deleteGalleryItem', deviceKey: noa, id: item.id }).ok);
    assert.ok(!G.post({ action: 'getGallery', deviceKey: noa }).result.items.some((x) => x.id === item.id));
    const call = G.fetched.find((f) => f.url === 'https://api.cloudinary.com/v1_1/mg-demo/image/destroy');
    assert.ok(call && call.opts.payload.public_id === item.pid, 'no destroy call to Cloudinary');
  });

  test('several items go in one call; a selection with someone else\'s is refused whole', () => {
    const a = upload(noa).result, b2 = upload(noa).result, theirs = upload(gal).result;
    assert.equal(err(G.post({ action: 'deleteGalleryItem', deviceKey: noa, ids: [a.id, theirs.id] })), 'not_yours');
    const left = () => G.post({ action: 'getGallery', adminCode: ADMIN }).result.items.map((x) => x.id);
    assert.ok([a.id, b2.id, theirs.id].every((id) => left().includes(id)), 'a refused selection deleted something');
    const before = G.fetched.length;
    assert.equal(G.post({ action: 'deleteGalleryItem', deviceKey: noa, ids: [a.id, b2.id] }).result.deleted, 2);
    assert.ok(![a.id, b2.id].some((id) => left().includes(id)));
    assert.equal(G.fetched.length - before, 2, 'each file is destroyed at Cloudinary');
    assert.equal(G.post({ action: 'deleteGalleryItem', adminCode: ADMIN, ids: [theirs.id] }).result.deleted, 1, 'the manager deletes anyone\'s');
  });

  test('review mode holds new uploads back from others; closed takes uploads away', () => {
    G.post({ action: 'setGallery', adminCode: ADMIN, mode: 'review' });
    const r = upload(noa).result;
    assert.equal(r.status, 'pending');
    assert.ok(!G.post({ action: 'getGallery', deviceKey: gal }).result.items.some((x) => x.id === r.id));
    G.post({ action: 'setGallery', adminCode: ADMIN, mode: 'closed' });
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' })), 'closed');
    assert.equal(err(G.post({ action: 'setGallery', deviceKey: noa, mode: 'open' })), 'bad_code');
    G.post({ action: 'setGallery', adminCode: ADMIN, mode: 'open' });
  });

  test('a blocked device keeps watching but cannot upload', () => {
    G.post({ action: 'blockUploader', adminCode: ADMIN, id: noaId, blocked: true });
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' })), 'blocked');
    assert.equal(G.post({ action: 'getGallery', deviceKey: noa }).result.blocked, true);
    G.post({ action: 'blockUploader', adminCode: ADMIN, id: noaId, blocked: false });
    assert.ok(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' }).ok);
  });

  test('a one-time extra lifts one device over the daily photo limit, for 24 hours', () => {
    G.post({ action: 'setGallery', adminCode: ADMIN, dayPhotos: 0 });
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' })), 'quota');
    assert.equal(err(G.post({ action: 'grantQuota', deviceKey: noa, id: noaId, image: 5 })), 'bad_code');
    const used = G.post({ action: 'getGallery', adminCode: ADMIN }).result.items.filter((x) => x.by === noaId && x.kind === 'image').length;
    assert.ok(G.post({ action: 'grantQuota', adminCode: ADMIN, id: noaId, image: used + 1 }).ok);
    assert.equal(G.post({ action: 'getGallery', deviceKey: noa }).result.left.image, 1);
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: gal, kind: 'image' })), 'quota', 'the extra reached another device');
    assert.ok(upload(noa).ok);
    assert.equal(err(G.post({ action: 'signUpload', deviceKey: noa, kind: 'image' })), 'quota', 'the extra is not spent by an upload');
    const list = G.post({ action: 'getGallery', adminCode: ADMIN }).result.extraList;
    assert.deepEqual(list.map((x) => [x.id, x.image]), [[noaId, used + 1]]);
    const g = JSON.parse(G.driveFile('gallery.json'));
    g.extra[noaId].at = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
    G.fileById(G.driveFileId('gallery.json')).setContent(JSON.stringify(g));
    G.clearCache();
    assert.equal(G.post({ action: 'getGallery', adminCode: ADMIN }).result.extraList.length, 0, 'an expired extra still counts');
    assert.ok(G.post({ action: 'grantQuota', adminCode: ADMIN, id: noaId, image: 0 }).ok);
    G.post({ action: 'setGallery', adminCode: ADMIN, dayPhotos: 30 });
  });

  test('the gallery never lands in the season file', () => {
    assert.equal(G.driveFile('season.json'), null);
    assert.ok(G.driveFile('gallery.json'));
    assert.ok(!G.driveFile('gallery.json').includes(noa), 'a raw device key in Drive');
  });
}

{
  // The cache holds 100KB a key, in bytes; Hebrew is two bytes a letter.
  const C = createBridge({ adminCode: ADMIN });
  const season = (tag, n) => ({ team: { name: 'מכבי גבעתיים' }, players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: `שחקן ${tag} מספר ${i} עם שם משפחה ארוך מאוד בעברית` })) });
  const size = (o) => JSON.stringify(o).length;

  test('a season of Hebrew over the cache\'s size in bytes (not in letters) is saved, and read back fresh', () => {
    const s1 = season('א', 1200);
    assert.ok(size(s1) < 90 * 1024 && Buffer.byteLength(JSON.stringify(s1)) > 100 * 1024, 'the case: under the old letter count, over the byte limit');
    const r = C.post({ action: 'putSeason', adminCode: ADMIN, season: s1, baseVersion: 0 });
    assert.ok(r.ok, 'refused after it was written to Drive: ' + r.error);
    const s2 = season('ב', 1200);
    assert.ok(C.post({ action: 'putSeason', adminCode: ADMIN, season: s2, baseVersion: 1 }).ok);
    const got = C.post({ action: 'getSeason', adminCode: ADMIN }).result;
    assert.equal(got.version, 2);
    assert.equal(got.season.players[5].name, s2.players[5].name, 'the cache served the copy from before the save');
  });

  test('a file past one cache piece is read from the cache, not from Drive every time', () => {
    const big = season('ג', 5000);
    assert.ok(Buffer.byteLength(JSON.stringify(big)) > 300 * 1024);
    assert.ok(C.post({ action: 'putSeason', adminCode: ADMIN, season: big, baseVersion: 2 }).ok);
    // Drive changed behind the bridge's back: a read that still shows the
    // saved copy came from the cache.
    const f = C.fileById(C.driveFileId('season.json'));
    f.text = JSON.stringify({ version: 99, season: { team: { name: 'מהדרייב' } } });
    const got = C.post({ action: 'getSeason', adminCode: ADMIN }).result;
    assert.equal(got.version, 3, 'read from Drive, not from the cache');
    assert.equal(got.season.players.length, 5000);
    assert.equal(got.season.players[4999].name, big.players[4999].name);
    C.clearCache();
    assert.equal(C.post({ action: 'getSeason', adminCode: ADMIN }).result.version, 99, 'with the cache gone, Drive is read');
  });

  test('a write goes to the file by the id it kept, not by walking the folder again', () => {
    const v = C.post({ action: 'getSeason', adminCode: ADMIN }).result.version;
    assert.ok(C.post({ action: 'putSeason', adminCode: ADMIN, season: season('ד', 3), baseVersion: v }).ok);
    const walked = C.walks;
    assert.ok(C.post({ action: 'putSeason', adminCode: ADMIN, season: season('ה', 3), baseVersion: v + 1 }).ok);
    assert.equal(C.walks, walked, 'the second save looked the file up by name again');
  });

  test('a file trashed by hand is never written to: the live one is found, or made', () => {
    const [old] = C.driveFiles('season.json');
    const before = old.text;
    old.setTrashed(true);
    const v = C.post({ action: 'getSeason', adminCode: ADMIN }).result.version;
    assert.ok(C.post({ action: 'putSeason', adminCode: ADMIN, season: season('ו', 3), baseVersion: v }).ok);
    assert.equal(old.text, before, 'the save went into the trash');
    const live = C.driveFiles('season.json').filter((f) => !f.isTrashed());
    assert.equal(live.length, 1);
    assert.ok(live[0].text.includes('שחקן ו'), 'the save is not in the live file');
  });

  test('the manager\'s ping answers from the cache alone', () => {
    const r = C.post({ action: 'adminPing', adminCode: ADMIN }).result;
    assert.deepEqual(Object.keys(r).sort(), ['galleryWaiting', 'pending']);
  });
}

// The player: a child's own phone. It sees what a parent sees, less what ranks
// children (the leaderboard's base, the manager's analysis) and the parents'
// links, with its own card; it uploads nothing, hides nothing, records nothing.
{
  const C = createBridge({ adminCode: ADMIN });
  C.setProp('CLOUDINARY_CLOUD', 'mg-demo');
  C.setProp('CLOUDINARY_KEY', '123456');
  C.setProp('CLOUDINARY_SECRET', 'shh-secret');
  const kid = 'k'.repeat(64), parent = 'm'.repeat(64);
  const approve = (key, name) => {
    C.post({ action: 'requestAccess', deviceKey: key, name });
    const id = C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.name === name).id;
    C.post({ action: 'setStatus', adminCode: ADMIN, id, status: 'approved' });
    return id;
  };
  const kidId = approve(kid, 'דניאל');
  approve(parent, 'אבא של איתי');
  C.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: {
    players: [{ id: 'p10', name: 'דניאל', goals: 2, assists: 1, minutes: 90 }, { id: 'p9', name: 'איתי', goals: 5, assists: 0 }],
    analysis: { items: [{ label: 'הגנה', text: 'חלשה' }] },
    links: [{ title: 'תשלום', url: 'https://pay.example', icon: 'card' }, { title: 'אינסטגרם', url: 'https://instagram.com/x', icon: 'instagram' }],
    matches: [
      { liveId: 'L1', date: '2026-09-20', opponent: 'א', gf: 1, ga: 0, lineup: [{ pid: 'p10', pos: 'CM' }], events: [] },
      { liveId: 'L2', date: '2026-09-27', opponent: 'ב', gf: 1, ga: 1, lineup: [{ pid: 'p9', pos: 'ST' }], events: [{ type: 'sub', in: 'p10', out: 'p9' }] },
      { liveId: 'L3', date: '2026-10-01', opponent: 'ג', gf: 2, ga: 0, friendly: true, lineup: [{ pid: 'p10', pos: 'CM' }], events: [] },
      { date: '2026-09-13', opponent: 'ד', gf: 1, ga: 0, goals: [{ scorer: 'p9', assist: 'p10' }] },
      { liveId: 'L4', date: '2026-10-04', opponent: 'ה', gf: 0, ga: 0, lineup: [{ pid: 'p9', pos: 'ST' }], events: [] },
    ] } });

  test('only the manager marks a player, linked to one child of the squad', () => {
    assert.equal(err(C.post({ action: 'setRole', deviceKey: kid, id: kidId, role: 'player', pid: 'p10' })), 'bad_code');
    const r = C.post({ action: 'setRole', adminCode: ADMIN, id: kidId, role: 'player', pid: 'p10' }).result;
    assert.equal(r.role, 'player');
    assert.equal(r.pid, 'p10');
    const u = C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((x) => x.id === kidId);
    assert.equal(u.role, 'player');
    assert.equal(u.pid, 'p10');
  });

  test('a player gets the parents\' season, less the rankings and the parents\' links, with his own count', () => {
    const r = C.post({ action: 'getSeason', deviceKey: kid }).result;
    assert.equal(r.role, 'player');
    const s = r.season;
    const me = s.players.find((p) => p.id === 'p10'), other = s.players.find((p) => p.id === 'p9');
    assert.equal(me.goals, 2, 'his own base went missing');
    assert.ok(!('goals' in other) && !('assists' in other), 'another child\'s totals reached a player');
    assert.ok(!('minutes' in me), 'minutes reached a player');
    assert.ok(s.matches.every((m) => !m.lineup), 'a past lineup reached a player');
    assert.ok(!s.analysis, 'the manager\'s analysis reached a player');
    assert.deepEqual(s.links.map((l) => l.icon), ['instagram'], 'a parents\' link reached a player');
    // Started one, came on in one, assisted in a typed result; the friendly is not counted.
    // Where he played in each live match (names only), and the one he missed.
    assert.deepEqual(r.me, { pid: 'p10', games: 3, positions: { L1: ['CM'], L2: ['ST'], L3: ['CM'] }, missed: ['L4'], away: {} });
    const p = C.post({ action: 'getSeason', deviceKey: parent }).result;
    assert.equal(p.role, 'parent');
    assert.ok(!p.me && p.season.analysis && p.season.links.length === 2, 'a parent lost what is theirs');
  });

  test('a player uploads nothing, hides nothing and takes no control', () => {
    assert.equal(err(C.post({ action: 'signUpload', deviceKey: kid, kind: 'image' })), 'player');
    assert.equal(err(C.post({ action: 'addGalleryItem', deviceKey: kid, pid: 'mg/x' })), 'player');
    assert.equal(err(C.post({ action: 'hideGalleryItem', deviceKey: kid, id: 'x', why: 'mine' })), 'player');
    assert.equal(err(C.post({ action: 'claimLive', deviceKey: kid, code: '1234' })), 'player');
  });

  test('a player not linked yet sees everything but a card', () => {
    C.post({ action: 'setRole', adminCode: ADMIN, id: kidId, role: 'player' });
    const r = C.post({ action: 'getSeason', deviceKey: kid }).result;
    assert.deepEqual(r.me, { pid: null, games: 0, positions: {}, missed: [], away: {} });
    assert.ok(r.season.players.every((p) => !('goals' in p)), 'an unlinked player got a child\'s totals');
    C.post({ action: 'setRole', adminCode: ADMIN, id: kidId, role: 'parent' });
    assert.ok(!('pid' in C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((x) => x.id === kidId)), 'a parent kept a child link');
  });

  test('the team message: the coach and the manager write it, everyone reads it', () => {
    assert.equal(err(C.post({ action: 'setMessage', deviceKey: parent, text: 'שלום' })), 'not_coach');
    assert.equal(C.post({ action: 'getSeason', deviceKey: parent }).result.message, null);
    const m = C.post({ action: 'setMessage', adminCode: ADMIN, text: '  מחר   חולצה לבנה ' }).result.message;
    assert.equal(m.text, 'מחר חולצה לבנה');
    assert.equal(C.post({ action: 'getSeason', deviceKey: parent }).result.message.text, 'מחר חולצה לבנה');
    assert.ok(C.post({ action: 'setMessage', adminCode: ADMIN, text: 'x'.repeat(400) }).result.message.text.length === 300);
    assert.equal(C.post({ action: 'setMessage', adminCode: ADMIN, text: '' }).result.message, null);
    assert.equal(C.post({ action: 'getSeason', deviceKey: parent }).result.message, null);
  });

  test('who is in a photo: the manager only', () => {
    assert.equal(err(C.post({ action: 'tagGalleryItem', deviceKey: parent, id: 'x', players: ['p10'] })), 'bad_code');
  });
}

// A player's own word: "I won't come" to a fixture, until kick-off, and the
// coach's word over it; and tagging himself in a photo, which the manager
// may take off.
{
  const C = createBridge({ adminCode: ADMIN });
  C.setProp('CLOUDINARY_CLOUD', 'mg-demo');
  C.setProp('CLOUDINARY_KEY', '123456');
  C.setProp('CLOUDINARY_SECRET', 'shh-secret');
  const kid = 'k'.repeat(64), parent = 'm'.repeat(64), coach = 'c'.repeat(64);
  const approve = (key, name, role, pid) => {
    C.post({ action: 'requestAccess', deviceKey: key, name });
    const id = C.post({ action: 'listUsers', adminCode: ADMIN }).result.find((u) => u.name === name).id;
    C.post({ action: 'setStatus', adminCode: ADMIN, id, status: 'approved' });
    if (role) C.post({ action: 'setRole', adminCode: ADMIN, id, role, pid });
  };
  approve(kid, 'יואב', 'player', 'p8');
  approve(parent, 'אמא של נועם');
  approve(coach, 'המאמן', 'coach');
  const fixture = { date: '2026-10-10', time: '10:00', opponent: 'הפועל רמת גן', home: true };
  C.post({ action: 'putSeason', adminCode: ADMIN, baseVersion: 0, season: {
    players: [{ id: 'p8', name: 'יואב' }, { id: 'p9', name: 'נועם' }],
    fixtures: [fixture, { date: '2026-10-17', opponent: 'בני יהודה' }],
    matches: [{ date: '2026-09-26', opponent: 'מכבי יפו', gf: 1, ga: 0 }],
  } });
  const away = (key, date, on = true) => C.post({ action: 'setAway', deviceKey: key, date, away: on });
  const meAway = () => C.post({ action: 'getSeason', deviceKey: kid }).result.me.away;
  const coachData = () => C.post({ action: 'getSeason', deviceKey: coach }).result.coach;

  test('a player says he won\'t come; the coach sees it, nobody else may say it for him', () => {
    assert.equal(err(away(parent, '2026-10-10')), 'not_player');
    assert.equal(err(away(coach, '2026-10-10')), 'not_player');
    assert.equal(err(away(kid, '2026-11-01')), 'bad_match', 'a date not on the schedule');
    assert.equal(err(away(kid, '2026-09-26')), 'started', 'a match already played');
    assert.equal(err(away(kid, '10/10/2026')), 'bad_date');
    assert.ok(away(kid, '2026-10-10').ok);
    assert.deepEqual(coachData().away, { '2026-10-10': ['p8'] });
    assert.deepEqual(meAway(), { '2026-10-10': { self: true, coach: null } });
    assert.ok(away(kid, '2026-10-10', false).ok, 'and takes it back');
    assert.deepEqual(coachData().away, {});
    assert.ok(away(kid, '2026-10-10').ok);
    assert.ok(!('coach' in C.post({ action: 'getSeason', deviceKey: parent }).result), 'coach data reached a parent');
  });

  test('the coach\'s word wins: once he decides, the player\'s mark is locked', () => {
    const st = { id: 'M1', status: 'setup', opponent: fixture.opponent, date: '', format: [30, 30, 20], lineup: [], players: [], events: [], fixture: { date: fixture.date, opponent: fixture.opponent } };
    assert.equal(C.post({ action: 'startLive', adminCode: ADMIN, state: st }).result.version, 1);
    const r = C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', absent: [], here: ['p8', 'p8'] }).result;
    assert.deepEqual(r.matches.M1.here, ['p8']);
    assert.deepEqual(r.away, { '2026-10-10': ['p8'] }, 'the coach\'s save dropped the players\' own marks');
    assert.deepEqual(meAway(), { '2026-10-10': { self: true, coach: 'in' } });
    assert.equal(err(away(kid, '2026-10-10', false)), 'coach_set');
    C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', absent: ['p8'], here: [] });
    assert.deepEqual(meAway(), { '2026-10-10': { self: true, coach: 'out' } });
    assert.equal(err(C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', here: 'p8' })), 'bad_absent');
  });

  test('after kick-off the mark is closed', () => {
    C.post({ action: 'setCoachMatch', deviceKey: coach, liveId: 'M1', absent: [], here: [] });
    assert.ok(away(kid, '2026-10-17').ok);
    const v = C.post({ action: 'getLive', adminCode: ADMIN }).result.version;
    C.post({ action: 'putLive', adminCode: ADMIN, baseVersion: v, state: { id: 'M1', status: 'running', opponent: fixture.opponent, date: '2026-10-10', format: [30, 30, 20], lineup: [], players: [], events: [], fixture: { date: fixture.date, opponent: fixture.opponent } } });
    assert.equal(err(away(kid, '2026-10-10', false)), 'started');
  });

  test('a player tags only himself, in what everyone sees; the manager takes a tag off', () => {
    const add = () => {
      const sig = C.post({ action: 'signUpload', adminCode: ADMIN, kind: 'image' }).result;
      return C.post({ action: 'addGalleryItem', adminCode: ADMIN, pid: sig.public_id, w: 10, h: 10 }).result.id;
    };
    const a = add(), hidden = add();
    C.post({ action: 'hideGalleryItem', deviceKey: parent, id: hidden, why: 'mine' });
    assert.equal(err(C.post({ action: 'tagMe', deviceKey: parent, id: a, on: true })), 'not_player');
    assert.equal(err(C.post({ action: 'tagMe', adminCode: ADMIN, id: a, on: true })), 'not_player');
    assert.equal(err(C.post({ action: 'tagMe', deviceKey: kid, id: hidden, on: true })), 'not_found', 'a hidden photo');
    assert.deepEqual(C.post({ action: 'tagMe', deviceKey: kid, id: a, on: true, players: ['p9'] }).result.players, ['p8'], 'he tagged someone else');
    assert.deepEqual(C.post({ action: 'tagMe', deviceKey: kid, id: a, on: true }).result.players, ['p8'], 'tagged twice');
    const seen = (key) => C.post({ action: 'getGallery', deviceKey: key }).result.items.find((it) => it.id === a).players;
    assert.deepEqual(seen(parent), ['p8'], 'a parent does not see the names');
    assert.deepEqual(C.post({ action: 'tagGalleryItem', adminCode: ADMIN, id: a, players: [] }).result.players, []);
    assert.deepEqual(seen(kid), []);
    C.post({ action: 'tagMe', deviceKey: kid, id: a, on: true });
    assert.deepEqual(C.post({ action: 'tagMe', deviceKey: kid, id: a, on: false }).result.players, [], 'he took his own tag off');
  });
}

// A parent who cleared site data on Android comes back with a new key and asks
// again. The manager replaces: the request takes the old record and everything
// tied to the device, and the old key stops working.
{
  const R = createBridge({ adminCode: ADMIN });
  R.setProp('CLOUDINARY_CLOUD', 'mg-demo');
  R.setProp('CLOUDINARY_KEY', '123456');
  R.setProp('CLOUDINARY_SECRET', 'shh-secret');
  const users = () => R.post({ action: 'listUsers', adminCode: ADMIN }).result;
  const idOf = (name, status) => users().find((u) => u.name === name && u.status === status).id;
  const oldKey = 'o'.repeat(64), newKey = 'w'.repeat(64), sneak = 'x'.repeat(64);
  R.post({ action: 'requestAccess', deviceKey: oldKey, name: 'דנה כהן' });
  const oldId = idOf('דנה כהן', 'pending');
  R.post({ action: 'setStatus', adminCode: ADMIN, id: oldId, status: 'approved' });
  const sig = R.post({ action: 'signUpload', deviceKey: oldKey, kind: 'image' }).result;
  R.post({ action: 'addGalleryItem', deviceKey: oldKey, pid: sig.public_id, w: 1600, h: 1200, match: { date: '2026-09-19', opponent: 'בני לוד' } });
  R.post({ action: 'setRole', adminCode: ADMIN, id: oldId, role: 'player', pid: 'p7' });
  R.post({ action: 'renameUser', adminCode: ADMIN, id: oldId, name: 'דנה (נועם 7)' });
  R.post({ action: 'blockUploader', adminCode: ADMIN, id: oldId, blocked: true });
  R.post({ action: 'requestAccess', deviceKey: newKey, name: 'דנה כהן', role: 'coach' });
  const newId = idOf('דנה כהן', 'pending');

  test('replacing a device: only the manager, only a request over an approved device', () => {
    assert.equal(err(R.post({ action: 'replaceUser', deviceKey: oldKey, from: newId, to: oldId })), 'bad_code');
    assert.equal(err(R.post({ action: 'replaceUser', adminCode: ADMIN, from: oldId, to: newId })), 'not_found', 'an approved device is not a request');
    assert.equal(err(R.post({ action: 'replaceUser', adminCode: ADMIN, from: newId, to: newId })), 'bad_id');
    R.post({ action: 'requestAccess', deviceKey: sneak, name: 'מישהו' });
    assert.equal(err(R.post({ action: 'replaceUser', adminCode: ADMIN, from: newId, to: idOf('מישהו', 'pending') })), 'not_found', 'a request does not take another request');
  });

  test('the request takes the old record, its uploads and its block, and the old key is gone', () => {
    const r = R.post({ action: 'replaceUser', adminCode: ADMIN, from: newId, to: oldId });
    assert.equal(r.ok, true);
    const list = users();
    assert.ok(!list.some((u) => u.id === oldId), 'the old device is still on the list');
    const u = list.find((x) => x.id === newId);
    assert.deepEqual([u.status, u.name, u.role, u.pid, u.asked], ['approved', 'דנה (נועם 7)', 'player', 'p7', undefined],
      'the manager\'s name, role and squad link carry over; the request\'s own ask does not');
    assert.equal(R.post({ action: 'hello', deviceKey: oldKey }).result.status, 'none', 'the old key still works');
    assert.equal(R.post({ action: 'hello', deviceKey: newKey }).result.status, 'approved');
    const g = JSON.parse(R.driveFile('gallery.json'));
    assert.ok(g.items.every((it) => it.by === newId), 'the uploads stayed with the old key');
    assert.deepEqual(g.blocked, [newId], 'the upload block did not carry over');
    const mine = R.post({ action: 'getGallery', deviceKey: newKey }).result.items;
    assert.ok(mine.length && mine.every((it) => it.mine), 'the new phone cannot tell its own uploads');
  });
}

// A parent's own entry code (the owner): a parent who keeps clearing Chrome's
// data types it and is in, on that phone alone. The manager replaces or
// deletes it; taking access away takes the code too.
{
  const R = createBridge({ adminCode: ADMIN });
  R.setProp('NOTIFY_EMAIL', 'owner@example.com');
  const users = () => R.post({ action: 'listUsers', adminCode: ADMIN }).result;
  const idOf = (name) => users().find((u) => u.name === name).id;
  const k1 = 'a'.repeat(64), k2 = 'b'.repeat(64), k3 = 'c'.repeat(64), other = 'd'.repeat(64);
  R.post({ action: 'requestAccess', deviceKey: k1, name: 'אבא של נועם' });
  const id1 = idOf('אבא של נועם');
  R.post({ action: 'setStatus', adminCode: ADMIN, id: id1, status: 'approved' });
  R.post({ action: 'setRole', adminCode: ADMIN, id: id1, role: 'coach' });
  R.post({ action: 'requestAccess', deviceKey: other, name: 'אמא של איתי' });
  R.post({ action: 'setStatus', adminCode: ADMIN, id: idOf('אמא של איתי'), status: 'approved' });
  const CODE = 'K7PM-Q2XA';

  test('only the manager sets an entry code, only a well-formed one, and the list never carries its hash', () => {
    assert.equal(err(R.post({ action: 'setEntryCode', deviceKey: k1, id: id1, code: CODE })), 'bad_code');
    assert.equal(err(R.post({ action: 'setEntryCode', adminCode: ADMIN, id: id1, code: '1234' })), 'bad_entry_code');
    assert.equal(err(R.post({ action: 'setEntryCode', adminCode: ADMIN, id: id1, code: 'K7PM-Q2X0' })), 'bad_entry_code', 'a 0 is not in the alphabet');
    assert.equal(R.post({ action: 'setEntryCode', adminCode: ADMIN, id: id1, code: CODE }).result.hasCode, true);
    const u = users().find((x) => x.id === id1);
    assert.equal(u.hasCode, true);
    assert.equal(u.entry, undefined, 'the code\'s hash reached the list');
    assert.ok(!R.driveFile('access.json').includes('K7PMQ2XA'), 'the code itself was stored');
  });

  test('a new phone types the code and is in, as the same record; the old phone is out', () => {
    assert.equal(R.post({ action: 'hello', deviceKey: k2 }).result.status, 'none');
    const r = R.post({ action: 'redeemCode', deviceKey: k2, code: ' k7pm q2xa ' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.result.status, 'approved');
    assert.equal(R.post({ action: 'hello', deviceKey: k2 }).result.status, 'approved');
    assert.equal(R.post({ action: 'hello', deviceKey: k1 }).result.status, 'none', 'the old phone still has access');
    const u = users().find((x) => x.name === 'אבא של נועם');
    assert.equal(u.role, 'coach', 'the role did not carry over');
    assert.equal(u.hasCode, true, 'the code stopped working after one use');
    assert.equal(R.post({ action: 'redeemCode', deviceKey: k2, code: CODE }).result.status, 'approved', 'the same phone again');
    assert.equal(err(R.post({ action: 'redeemCode', deviceKey: other, code: CODE })), 'already_approved', 'an approved phone took another\'s record');
    assert.ok(R.mails.some((m) => m.to === 'owner@example.com' && m.subject.includes('אבא של נועם')), 'no mail to the manager');
  });

  test('a replaced code stops working, a deleted one too, and revoking access deletes it', () => {
    const id = idOf('אבא של נועם');
    R.post({ action: 'setEntryCode', adminCode: ADMIN, id, code: 'ABCD-EFGH' });
    assert.equal(err(R.post({ action: 'redeemCode', deviceKey: k3, code: CODE })), 'bad_entry_code');
    assert.equal(R.post({ action: 'redeemCode', deviceKey: k3, code: 'abcdefgh' }).result.status, 'approved');
    const id3 = idOf('אבא של נועם');
    R.post({ action: 'setEntryCode', adminCode: ADMIN, id: id3, remove: true });
    assert.equal(users().find((x) => x.id === id3).hasCode, undefined);
    R.post({ action: 'setEntryCode', adminCode: ADMIN, id: id3, code: 'ABCD-EFGH' });
    R.post({ action: 'setStatus', adminCode: ADMIN, id: id3, status: 'revoked' });
    assert.equal(err(R.post({ action: 'redeemCode', deviceKey: k1, code: 'ABCD-EFGH' })), 'bad_entry_code', 'a revoked device\'s code still works');
    R.post({ action: 'setStatus', adminCode: ADMIN, id: id3, status: 'approved' });
    assert.equal(err(R.post({ action: 'redeemCode', deviceKey: k1, code: 'ABCD-EFGH' })), 'bad_entry_code', 'approving again brought the old code back');
  });

  test('guessing stops after a number of wrong codes in an hour, whoever guesses', () => {
    const id = idOf('אבא של נועם');
    R.post({ action: 'setEntryCode', adminCode: ADMIN, id, code: 'WXYZ-2345' });
    let last = '';
    for (let i = 0; i < 40 && last !== 'too_many'; i++) last = err(R.post({ action: 'redeemCode', deviceKey: String(i).padStart(64, 'e'), code: 'ZZZZ-ZZZZ' }));
    assert.equal(last, 'too_many');
    assert.equal(err(R.post({ action: 'redeemCode', deviceKey: 'f'.repeat(64), code: 'WXYZ-2345' })), 'too_many', 'the right code gets through the limit');
  });
}

{
  // The league file: the daily push (its own secret) and the manager's paste;
  // everyone approved reads it; a file that fails the check keeps the last one.
  const { readFileSync } = await import('node:fs');
  const SAMPLE = readFileSync(new URL('./fixtures/league-sample.txt', import.meta.url), 'utf8');
  const L = createBridge({ adminCode: ADMIN });
  const TOKEN = 'L'.repeat(40);
  const par = 'c'.repeat(64);
  L.post({ action: 'requestAccess', deviceKey: par, name: 'הורה' });
  const pid = JSON.parse(L.driveFile('access.json')).users;
  L.post({ action: 'setStatus', adminCode: ADMIN, id: Object.keys(pid)[0], status: 'approved' });

  test('the league push needs its secret, set and long', () => {
    assert.equal(err(L.post({ action: 'pushLeague', token: TOKEN, text: SAMPLE })), 'bad_token', 'no secret set: refused');
    L.setProp('LEAGUE_TOKEN', 'short'); L.clearCache();
    assert.equal(err(L.post({ action: 'pushLeague', token: 'short', text: SAMPLE })), 'bad_token', 'a short secret is no secret');
    L.setProp('LEAGUE_TOKEN', TOKEN); L.clearCache();
    assert.equal(err(L.post({ action: 'pushLeague', token: TOKEN + 'x', text: SAMPLE })), 'bad_token');
    assert.equal(err(L.post({ action: 'pushLeague', deviceKey: par, text: SAMPLE })), 'bad_token', 'an approved device is not the sender');
    assert.equal(err(L.post({ action: 'putLeague', deviceKey: par, text: SAMPLE })), 'bad_code', 'only the manager pastes');
  });

  test('a good file is parsed, kept, and read by every role', () => {
    const r = L.post({ action: 'pushLeague', token: TOKEN, text: SAMPLE }).result;
    assert.equal(r.games, 66); assert.equal(r.teams, 12); assert.equal(r.reportDate, '2026-11-20');
    const lg = L.post({ action: 'getSeason', deviceKey: par }).result.league;
    assert.equal(lg.team, 'מכבי גבעתיים צפון "צו פיוס"');
    assert.equal(lg.via, 'auto');
    assert.deepEqual(lg.table[6], { pos: 7, team: 'מכבי גבעתיים צפון "צו פיוס"', p: 4, w: 2, d: 0, l: 2, gf: 7, ga: 14, gd: -7, pts: 6 });
    const g = lg.games.find((x) => x.round === 1 && x.away === lg.team);
    assert.deepEqual([g.home, g.hg, g.ag, g.time], ['הפ\' ניר רמת השרון צפון "צו פיוס"', 6, 3, '15:30']);
    const later = lg.games.find((x) => x.round === 5 && x.away === lg.team);
    assert.deepEqual([later.hg, later.ag, later.time], [null, null, ''], 'unplayed, and 00:00 is no time');
    assert.ok(L.post({ action: 'getSeason', adminCode: ADMIN }).result.league, 'the manager reads it too');
  });

  test('a bad file is refused with a reason, and the last good one stays', () => {
    const bad = (text) => L.post({ action: 'putLeague', adminCode: ADMIN, text });
    assert.equal(err(bad(SAMPLE.replace('[END]', ''))), 'bad_league', 'cut short');
    assert.match(bad(SAMPLE.replace('[END]', '')).error, /END/);
    assert.equal(err(bad(SAMPLE.replace('|0-4|', '|0:4|'))), 'bad_league', 'a score not as 5-2');
    assert.equal(err(bad(SAMPLE.replace('2026-10-15', '15/10/2026'))), 'bad_league', 'a date not ISO');
    assert.equal(err(bad(SAMPLE.replace('|הכח מכבי עמידר ר"ג צפון|ה.מ.', '|הכח מכבי עמידר|ה.מ.'))), 'bad_league', 'a name not in the table');
    assert.equal(err(bad(SAMPLE.replace(/^TEAM\|.*$/m, 'TEAM|מישהו אחר'))), 'bad_league', 'our team not in the table');
    assert.equal(err(bad(SAMPLE.replace('POS|TEAM|P', 'POS|TEAM|X'))), 'bad_league');
    assert.equal(err(bad(SAMPLE.replace('|-7|6', '|abc|6'))), 'bad_league');
    assert.equal(err(bad(SAMPLE + '\n' + 'x'.repeat(210 * 1024))), 'too_big');
    assert.equal(L.post({ action: 'getSeason', deviceKey: par }).result.league.reportDate, '2026-11-20');
  });

  test('a paste replaces the league, marked manual; HTML in a name stays text', () => {
    const t = SAMPLE.replace('2026-11-20\n', '2026-11-21\n').replaceAll('שמשון ת"א צפון', 'שמשון <b>ת"א</b>');
    const r = L.post({ action: 'putLeague', adminCode: ADMIN, text: t }).result;
    assert.equal(r.reportDate, '2026-11-21');
    const lg = L.post({ action: 'getSeason', deviceKey: par }).result.league;
    assert.equal(lg.via, 'manual');
    assert.ok(lg.table.some((x) => x.team === 'שמשון <b>ת"א</b>'), 'kept as text: the app escapes it');
    assert.equal(Object.keys(lg.table[0]).length, 10, 'every row rebuilt field by field');
  });
}

{
  // Coach messages, the way Instinct sends them: one token, absolute dates,
  // a stable id, a dry run that writes nothing.
  const C = createBridge({ adminCode: ADMIN });
  const TOKEN = 'C'.repeat(40);
  const season = () => JSON.parse(C.driveFile('season.json'));
  const send = (body) => C.post(Object.assign({ action: 'pushCoach', token: TOKEN }, body));
  C.post({
    action: 'putSeason', adminCode: ADMIN, baseVersion: 0,
    season: {
      team: { name: 'מכבי גבעתיים' },
      trainings: [
        { day: '0', start: '14:45', end: '', venue: { name: 'בית שרת', address: '' } },
        { day: '2', start: '18:30', end: '', venue: { name: 'כפר המכביה', address: '' } },
        { day: '5', start: '14:00', end: '', venue: { name: 'בית שרת', address: '' } },
      ],
      trainingChanges: [],
      fixtures: [{ date: '2026-12-10', time: '', opponent: 'מ.כ קרית אונו', home: false, round: 5, venue: { name: '', address: '' }, arrival: '', kit: '' }],
      matches: [],
    },
  });

  test('the coach feed takes the league secret — one secret for the sender, never the admin code', () => {
    const ev = { type: 'time', date: '2026-12-08', start: '17:30', end: '19:00' };
    assert.equal(err(C.post({ action: 'pushCoach', events: [ev] })), 'bad_token', 'no secret set');
    assert.equal(err(send({ events: [ev] })), 'bad_token', 'no secret set: even the right-looking token is refused');
    C.setProp('COACH_TOKEN', TOKEN); C.clearCache();
    assert.equal(err(send({ events: [ev] })), 'bad_token', 'COACH_TOKEN alone opens nothing');
    C.setProp('LEAGUE_TOKEN', 'short'); C.clearCache();
    assert.equal(err(C.post({ action: 'pushCoach', token: 'short', events: [ev] })), 'bad_token', 'a short secret is no secret');
    C.setProp('LEAGUE_TOKEN', TOKEN); C.clearCache();
    assert.equal(err(C.post({ action: 'pushCoach', events: [ev] })), 'bad_token', 'no token sent');
    assert.equal(err(C.post({ action: 'pushCoach', token: TOKEN + 'x', events: [ev] })), 'bad_token');
    assert.equal(err(C.post({ action: 'pushCoach', token: ADMIN, events: [ev] })), 'bad_token', 'the admin code is not this token');
    assert.equal(err(send({ events: [{ type: 'time', date: 'יום שלישי', start: '17:30' }] })), 'bad_date');
    assert.equal(err(send({ events: [{ type: 'time', date: '10.12.2026', start: '17:30' }] })), 'bad_date');
    assert.equal(err(send({ events: [{ type: 'parade', date: '2026-12-08' }] })), 'bad_type');
    assert.equal(err(send({ events: [{ type: 'time', subject: 'game', date: '2026-12-10', time: '17:15' }] })), 'bad_type', 'a kickoff is type game');
    assert.equal(season().version, 1, 'a refusal wrote nothing');
  });

  test('a dry run says what would change and does not save; the same training is one id', () => {
    const preview = send({
      dryRun: true,
      events: [
        { type: 'training', date: '2026-12-06', start: '14:45', place: 'בית שרת', text: 'יום א אימון בשעה 14:45 בית שרת' },
        { type: 'time', date: '2026-12-08', start: '17:30', end: '19:00', notes: 'מי שמגיע בלי טרנינג ארוך לא יורשה להתאמן', text: 'האימון היום הוקדם' },
      ],
    });
    assert.equal(preview.ok, true, preview.error);
    assert.equal(preview.result.dryRun, true);
    assert.equal(preview.result.saved, false);
    assert.equal(preview.result.version, null);
    const byId = Object.fromEntries(preview.result.events.map((e) => [e.id, e]));
    assert.equal(byId['training:2026-12-06'].action, 'unchanged', 'the routine already says Sunday 14:45');
    assert.equal(byId['training:2026-12-08'].action, 'update');
    assert.deepEqual(byId['training:2026-12-08'].changes.find((c) => c.field === 'שעה'), { field: 'שעה', from: '18:30', to: '17:30' });
    assert.equal(season().version, 1, 'dry run wrote nothing');
    assert.equal(C.driveFile('coach-feed.json'), null);
  });

  test('saving updates the season once, a repeat is unchanged, cancel and transport hit the same event', () => {
    const moved = send({ events: [{ type: 'time', date: '2026-12-08', start: '17:30', end: '19:00', notes: 'טרנינג ארוך', text: 'הוקדם' }] });
    assert.equal(moved.result.saved, true);
    assert.equal(moved.result.events[0].id, 'training:2026-12-08');
    assert.equal(moved.result.events[0].action, 'update');
    assert.equal(season().version, 2);
    const again = send({ events: [{ type: 'time', date: '2026-12-08', start: '17:30', end: '19:00' }] });
    assert.equal(again.result.events[0].action, 'unchanged');
    assert.equal(again.result.saved, false);
    assert.equal(season().version, 2, 'an unchanged send does not bump the version');
    const off = send({ events: [{ type: 'cancel', date: '2026-12-08', notes: 'בוטל בגלל מזג האוויר', text: 'האימון היום בוטל' }] });
    assert.equal(off.result.events[0].id, 'training:2026-12-08');
    assert.equal(off.result.events[0].action, 'cancel');
    const change = season().season.trainingChanges.find((c) => c.date === '2026-12-08');
    assert.equal(change.cancelled, true);
    assert.equal(change.note, 'בוטל בגלל מזג האוויר');
    assert.equal(change.via, 'coach');
    const game = send({
      events: [{
        type: 'game', date: '2026-12-10', round: 5, opponent: 'מ.כ קרית אונו', home: false,
        arrival: '16:15', time: '17:00', place: 'מגרש קפלן', address: 'מגרש קפלן קרית אונו',
        kit: 'חולצה לבנה, בתיק חולצה צהובה, טרנינג ארוך', text: 'משחק ליגה',
      }],
    });
    assert.equal(game.result.events[0].id, 'game:2026-12-10');
    assert.equal(game.result.events[0].action, 'update');
    const ride = send({
      events: [{ type: 'transport', date: '2026-12-10', depart: '15:45', from: 'קניון גבעתיים', cost: '30', back: '19:15', text: 'הסעה' }],
    });
    assert.equal(ride.result.events[0].id, 'game:2026-12-10', 'a ride updates the game, it does not add a second one');
    const row = season().season.fixtures.find((f) => f.date === '2026-12-10');
    assert.equal(row.time, '17:00', 'the ride left the kickoff');
    assert.equal(row.arrival, '16:15');
    assert.equal(row.kit, 'חולצה לבנה, בתיק חולצה צהובה, טרנינג ארוך');
    assert.equal(row.venue.name, 'מגרש קפלן');
    assert.equal(row.note, 'הסעה 15:45 קניון גבעתיים · 30 ₪ · חזרה 19:15');
    assert.equal(season().season.fixtures.length, 1);
    const kick = send({ events: [{ type: 'game', date: '2026-12-10', time: '17:15', text: 'תחילת משחק 17:15' }] });
    assert.equal(kick.result.events[0].action, 'update');
    assert.equal(season().season.fixtures.find((f) => f.feedId === 'game:2026-12-10').time, '17:15');
    assert.equal(season().season.fixtures.find((f) => f.feedId === 'game:2026-12-10').note, row.note, 'a new kickoff kept the ride');
    const feed = JSON.parse(C.driveFile('coach-feed.json'));
    assert.ok(feed.events['game:2026-12-10'].text, 'the original text is kept beside the event');
    assert.equal(err(send({ events: [{ type: 'transport', date: '2026-12-11', depart: '15:00', from: 'בית' }] })), 'no_event');
  });
}

console.log(`\nbridge: ${passed} passed`);
