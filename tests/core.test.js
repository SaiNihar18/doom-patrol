// Run with: npm test   (or: node --test "tests/*.test.js")
const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../shared/core.js");

test("dateKey uses the local calendar day", () => {
  assert.equal(Core.dateKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  assert.equal(Core.dateKey(new Date(2026, 11, 31, 0, 1)), "2026-12-31");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(Core.addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(Core.addDays("2026-12-31", 1), "2027-01-01");
});

test("detectFeed attributes YouTube pages correctly", () => {
  assert.equal(Core.detectFeed("www.youtube.com", "/shorts/abc"), "youtubeShorts");
  assert.equal(Core.detectFeed("m.youtube.com", "/watch"), "youtubeVideos");
  assert.equal(Core.detectFeed("www.youtube.com", "/"), "");
  assert.equal(Core.detectFeed("www.youtube.com", "/@channel"), "");
  assert.equal(Core.detectFeed("www.instagram.com", "/reels/"), "instagram");
  assert.equal(Core.detectFeed("notyoutube.com", "/shorts/x"), "");
});

test("normalizeSettings fills defaults and migrates legacy keys", () => {
  const s = Core.normalizeSettings({
    monitoredSites: { youtube: true, instagram: false, twitter: true },
    siteBlockLimits: { youtube: "30" },
    reminderTimeMins: "abc",
    frictionType: "bogus",
    leaveUrl: "javascript:alert(1)"
  });
  assert.equal(s.monitoredSites.youtubeShorts, true);
  assert.equal(s.monitoredSites.instagram, false);
  assert.equal("twitter" in s.monitoredSites, false);
  assert.equal(s.siteBlockLimits.youtubeShorts, 30);
  assert.equal(s.siteBlockLimits.instagram, null);
  assert.equal(s.reminderTimeMins, 7);
  assert.equal(s.frictionType, "delay");
  assert.equal(s.leaveUrl, Core.DEFAULT_LEAVE_URL);
  assert.equal(s.overlayEnabled, true);
});

test("isTracked: monitored OR capped", () => {
  const s = Core.normalizeSettings({
    monitoredSites: { instagram: false, youtubeShorts: false, youtubeVideos: false },
    siteBlockLimits: { instagram: 20 }
  });
  assert.equal(Core.isTracked(s, "instagram"), true);
  assert.equal(Core.isTracked(s, "youtubeShorts"), false);
  assert.equal(Core.isTracked(s, ""), false);
});

test("withinActiveHours handles normal and overnight windows", () => {
  const at = (h, m = 0) => new Date(2026, 0, 1, h, m);
  const day = Core.normalizeSettings({ activeHoursEnabled: true, activeHoursStart: "09:00", activeHoursEnd: "17:00" });
  assert.equal(Core.withinActiveHours(day, at(8, 59)), false);
  assert.equal(Core.withinActiveHours(day, at(9)), true);
  assert.equal(Core.withinActiveHours(day, at(17)), false);

  const night = Core.normalizeSettings({ activeHoursEnabled: true, activeHoursStart: "22:00", activeHoursEnd: "02:00" });
  assert.equal(Core.withinActiveHours(night, at(23)), true);
  assert.equal(Core.withinActiveHours(night, at(1, 30)), true);
  assert.equal(Core.withinActiveHours(night, at(12)), false);

  const off = Core.normalizeSettings({ activeHoursEnabled: false });
  assert.equal(Core.withinActiveHours(off, at(3)), true);
});

test("normalizeUsage converts the legacy minute format to seconds", () => {
  const u = Core.normalizeUsage({ instagram: 3, youtubeShorts: 2, total: 5, snoozeCount: 1, snoozeMinutes: 7 }, "2026-01-01");
  assert.equal(u.v, 2);
  assert.equal(u.seconds.instagram, 180);
  assert.equal(u.seconds.youtubeShorts, 120);
  assert.equal(u.snoozeCount, 1);
  assert.equal(Core.totalSeconds(u), 300);
});

test("addSeconds counts real seconds and flags a hit cap", () => {
  const s = Core.normalizeSettings({ siteBlockLimits: { instagram: 1 } });
  let u = Core.emptyUsage("2026-01-01");
  u = Core.addSeconds(u, "instagram", 31, s);
  assert.equal(Core.toMinutes(u.seconds.instagram), 0, "31s is not a whole minute");
  assert.equal(u.capHit, false);
  u = Core.addSeconds(u, "instagram", 29, s);
  assert.equal(u.seconds.instagram, 60);
  assert.equal(u.capHit, true);
  assert.equal(Core.addSeconds(u, "twitter", 10, s).seconds.twitter, undefined);
  assert.equal(Core.addSeconds(Core.emptyUsage("d"), "instagram", 99999, s).seconds.instagram, 300, "clamped");
});

test("usageLevel thresholds", () => {
  assert.equal(Core.usageLevel(100, null), "nolimit");
  assert.equal(Core.usageLevel(60 * 7, 10), "ok");
  assert.equal(Core.usageLevel(60 * 8, 10), "warn");
  assert.equal(Core.usageLevel(60 * 10, 10), "over");
});

test("archiveDay stores used days and trims old ones", () => {
  let h = {};
  for (let i = 0; i < 40; i++) {
    const u = Core.emptyUsage(Core.addDays("2026-01-01", i));
    u.seconds.instagram = 60;
    h = Core.archiveDay(h, u);
  }
  assert.equal(Object.keys(h).length, Core.HISTORY_DAYS);
  assert.ok(!h["2026-01-01"]);
  assert.equal(Object.keys(Core.archiveDay({}, Core.emptyUsage("2026-05-05"))).length, 0, "empty days are skipped");
});

test("computeStreak stops at a cap-hit day and at the install date", () => {
  const today = Core.emptyUsage("2026-01-10");
  const history = { "2026-01-07": { capHit: true, seconds: {} }, "2026-01-08": { capHit: false, seconds: {} } };
  assert.equal(Core.computeStreak(history, today, "2026-01-01"), 3); // 10, 9 (no record), 8
  assert.equal(Core.computeStreak({}, today, "2026-01-09"), 2);
  assert.equal(Core.computeStreak({}, { ...today, capHit: true }, "2026-01-01"), 0);
});

test("lastDays returns n days oldest-first including today", () => {
  const today = Core.emptyUsage("2026-01-10");
  today.seconds.instagram = 120;
  const days = Core.lastDays({ "2026-01-09": { seconds: { instagram: 600 } } }, today, 7);
  assert.equal(days.length, 7);
  assert.equal(days[0].key, "2026-01-04");
  assert.equal(days[5].seconds, 600);
  assert.equal(days[6].seconds, 120);
});

test("isSafeLeaveUrl only allows http(s)", () => {
  assert.equal(Core.isSafeLeaveUrl("https://example.com"), true);
  assert.equal(Core.isSafeLeaveUrl("javascript:alert(1)"), false);
  assert.equal(Core.isSafeLeaveUrl("example.com"), false);
});
