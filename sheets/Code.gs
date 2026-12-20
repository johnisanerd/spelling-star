/**
 * Spelling Star: progress sheet, sync endpoint and reminder emails.
 *
 * Paste this whole file into Extensions → Apps Script of a Google Sheet.
 * Setup steps are in sheets/SETUP.md in the repo.
 *
 * What it does
 *  - Receives every finished test from the app (doPost "save") and writes it
 *    to the Tests and Missed tabs. Sending the same test twice is harmless.
 *  - Sends the whole history back to the app (doPost "pull"), so a new or
 *    wiped device gets every past test back.
 *  - Emails you at about 6 pm on days with no practice, and a summary on
 *    Sunday evening.
 *
 * The app proves it knows the password by sending SHA-256("sync:" + SALT +
 * password). The sheet stores only that key, set from the Spelling Star menu.
 */

var SALT = 'spelling-star:johnisanerd/spelling-star'; // must match the app's salt
var APP_URL = 'https://johnisanerd.github.io/spelling-star/';
var REMINDER_HOUR = 18; // 6 pm, in the script's time zone (Project Settings)
var SUMMARY_HOUR = 19;  // Sunday 7 pm, so it doesn't land with the 6 pm reminder

var TESTS = 'Tests';
var MISSED = 'Missed';
var SUMMARY = 'Summary';
var TESTS_HEADERS = ['Date', 'Time', 'Subject', 'List or skill', 'Level', 'Score %', 'Correct', 'Total',
  'Minutes', 'Best streak', 'Missed', 'Session ID', 'Started (ms)', 'Raw JSON'];
var MISSED_HEADERS = ['Date', 'Subject', 'List or skill', 'Word or problem', 'Her answer', 'Correct answer',
  'Fixed on 2nd try', 'Session ID'];
var COL_ID = 12;   // Session ID
var COL_AT = 13;   // Started (ms)
var COL_RAW = 14;  // Raw JSON

var TOPIC_NAMES = {
  read: 'Read & write', equiv: 'Equivalents', compare: 'Compare',
  ops: 'Add, subtract, multiply, divide', order: 'Least to greatest',
};

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Spelling Star')
    .addItem('Set password…', 'menuSetPassword')
    .addItem('Install reminders', 'menuInstallReminders')
    .addItem('Send test emails now', 'menuSendTestEmails')
    .addItem('Refresh summary', 'refreshSummary')
    .addToUi();
}

function menuSetPassword() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('Spelling Star', 'Type the password she uses to log in to the app:', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var pw = res.getResponseText();
  if (!pw) { ui.alert('No password typed. Nothing changed.'); return; }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SYNC_KEY', sha256Hex_('sync:' + SALT + pw));
  props.setProperty('SHEET_ID', SpreadsheetApp.getActiveSpreadsheet().getId());
  setupSheets_(SpreadsheetApp.getActiveSpreadsheet());
  ui.alert('Saved. The app can now save tests to this sheet once the web app is deployed.');
}

function menuInstallReminders() {
  installReminders_();
  SpreadsheetApp.getUi().alert('Reminders are on: about 6 pm each day with no practice, and a summary on Sunday about 7 pm (' +
    Session.getScriptTimeZone() + ' time).');
}

function menuSendTestEmails() {
  dailyReminder(true);
  weeklySummary();
  SpreadsheetApp.getUi().alert('Sent a sample reminder and a weekly summary to ' + Session.getEffectiveUser().getEmail() + '.');
}

function installReminders_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'dailyReminder' || f === 'weeklySummary') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('dailyReminder').timeBased().everyDays(1).atHour(REMINDER_HOUR).create();
  ScriptApp.newTrigger('weeklySummary').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(SUMMARY_HOUR).create();
}

// ---------------------------------------------------------------------------
// Web endpoint
// ---------------------------------------------------------------------------
function doGet() {
  return ContentService.createTextOutput('Spelling Star sync is running.');
}

function doPost(e) {
  var out;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = handle_(body);
  } catch (err) {
    out = { ok: false, error: 'bad request' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(body) {
  var key = PropertiesService.getScriptProperties().getProperty('SYNC_KEY');
  if (!key) return { ok: false, error: 'not set up' };
  if (!body || typeof body.key !== 'string' || body.key !== key) return { ok: false, error: 'wrong key' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = book_();
    setupSheets_(ss);
    if (body.action === 'save') {
      var saved = saveSessions_(ss, Array.isArray(body.sessions) ? body.sessions.slice(0, 50) : []);
      try { refreshSummary_(ss); } catch (err) { /* the summary is a convenience */ }
      return { ok: true, saved: saved };
    }
    if (body.action === 'pull') return { ok: true, sessions: readSessions_(ss) };
    return { ok: false, error: 'unknown action' };
  } finally {
    lock.releaseLock();
  }
}

function book_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
}

// ---------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------
function setupSheets_(ss) {
  var tests = ss.getSheetByName(TESTS);
  if (!tests) {
    tests = ss.insertSheet(TESTS, 0);
    tests.getRange(1, 1, 1, TESTS_HEADERS.length).setValues([TESTS_HEADERS]).setFontWeight('bold');
    tests.setFrozenRows(1);
    tests.getRange('A:A').setNumberFormat('ddd, mmm d, yyyy');
    tests.getRange('B:B').setNumberFormat('h:mm am/pm');
    tests.getRange('F:F').setNumberFormat('0%');
    ['C:C', 'D:D', 'E:E', 'K:K', 'L:L', 'N:N'].forEach(function (a) { tests.getRange(a).setNumberFormat('@'); });
    tests.setColumnWidth(11, 360);
    tests.hideColumns(COL_AT, 2);
    var blank = ss.getSheetByName('Sheet1');
    if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  }
  var missed = ss.getSheetByName(MISSED);
  if (!missed) {
    missed = ss.insertSheet(MISSED, 1);
    missed.getRange(1, 1, 1, MISSED_HEADERS.length).setValues([MISSED_HEADERS]).setFontWeight('bold');
    missed.setFrozenRows(1);
    missed.getRange('A:A').setNumberFormat('ddd, mmm d, yyyy');
    ['B:B', 'C:C', 'D:D', 'E:E', 'F:F', 'G:G', 'H:H'].forEach(function (a) { missed.getRange(a).setNumberFormat('@'); });
  }
  var summary = ss.getSheetByName(SUMMARY);
  if (!summary) {
    summary = ss.insertSheet(SUMMARY, 0);
    summary.setColumnWidth(1, 260);
    summary.setColumnWidth(2, 200);
    summary.setColumnWidth(3, 140);
    try {
      var chart = summary.newChart().asScatterChart()
        .addRange(tests.getRange('A1:A'))
        .addRange(tests.getRange('F1:F'))
        .setNumHeaders(1)
        .setOption('title', 'Score on each test')
        .setOption('legend', { position: 'none' })
        .setOption('vAxis', { format: 'percent', viewWindow: { min: 0, max: 1 } })
        .setPosition(1, 5, 0, 0)
        .build();
      summary.insertChart(chart);
    } catch (err) { /* the chart is optional */ }
  }
}

function saveSessions_(ss, sessions) {
  var tests = ss.getSheetByName(TESTS);
  var missed = ss.getSheetByName(MISSED);
  var tz = ss.getSpreadsheetTimeZone();
  var have = {};
  var last = tests.getLastRow();
  if (last > 1) tests.getRange(2, COL_ID, last - 1, 1).getValues().forEach(function (r) { have[String(r[0])] = true; });
  var testRows = [];
  var missRows = [];
  var saved = [];
  sessions.forEach(function (s) {
    if (!validSession_(s)) return;
    saved.push(s.id); // already there counts as saved
    if (have[s.id]) return;
    have[s.id] = true;
    testRows.push(testRow_(s));
    missRows = missRows.concat(missedRows_(s));
  });
  if (testRows.length) {
    testRows.sort(function (a, b) { return a[COL_AT - 1] - b[COL_AT - 1]; });
    tests.getRange(tests.getLastRow() + 1, 1, testRows.length, TESTS_HEADERS.length).setValues(testRows);
  }
  if (missRows.length) missed.getRange(missed.getLastRow() + 1, 1, missRows.length, MISSED_HEADERS.length).setValues(missRows);
  return saved;
}

function readSessions_(ss) {
  var tests = ss.getSheetByName(TESTS);
  var last = tests.getLastRow();
  if (last < 2) return [];
  return tests.getRange(2, COL_RAW, last - 1, 1).getValues()
    .map(function (r) { try { return JSON.parse(r[0]); } catch (err) { return null; } })
    .filter(validSession_);
}

function validSession_(s) {
  return !!s && typeof s.id === 'string' && s.id.length > 0 && s.id.length <= 40 &&
    typeof s.at === 'number' && isFinite(s.at) && Array.isArray(s.results);
}

// ---------------------------------------------------------------------------
// Row building (pure: tested under Node)
// ---------------------------------------------------------------------------
function subjectOf_(s) { return s.kind === 'math' ? 'Fractions & Decimals' : 'Spelling'; }

function text_(v) {
  var t = v == null ? '' : String(v);
  return /^[=+\-@]/.test(t) ? "'" + t : t; // never let a typed answer become a formula
}

function missedSummary_(s) {
  return s.results.filter(function (r) { return !r.ok; }).map(function (r) {
    var fix = r.fixed ? ' (fixed)' : '';
    if (s.kind === 'math') return r.q + ' → ' + (r.t || '?') + ' (answer ' + r.a + ')' + fix;
    return r.w + ' → ' + (r.t || '?') + fix;
  }).join('; ');
}

function testRow_(s) {
  var total = Number(s.total) || s.results.length;
  var correct = Number(s.correct) || 0;
  var end = Number(s.end) || s.at;
  var raw = JSON.stringify(s);
  if (raw.length > 49000) raw = JSON.stringify(Object.assign({}, s, { results: [], trimmed: true }));
  return [
    new Date(s.at), new Date(s.at), subjectOf_(s), text_(s.list || ''),
    s.kind === 'math' ? (s.level === 2 ? 'Grade 5' : 'Grade 4') : '',
    total ? correct / total : 0, correct, total,
    Math.max(1, Math.round((end - s.at) / 60000)), Number(s.bestCombo) || 0,
    text_(missedSummary_(s)), s.id, s.at, raw,
  ];
}

function missedRows_(s) {
  return s.results.filter(function (r) { return !r.ok; }).map(function (r) {
    var math = s.kind === 'math';
    return [
      new Date(s.at), subjectOf_(s), text_(math ? (TOPIC_NAMES[r.topic] || r.topic || '') : (s.list || '')),
      text_(math ? r.q : r.w), text_(r.t || ''), text_(math ? r.a : r.w), r.fixed ? 'yes' : '', s.id,
    ];
  });
}

// ---------------------------------------------------------------------------
// Stats (pure: tested under Node)
// ---------------------------------------------------------------------------
function dayKey_(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }

function shiftDay_(key, n) {
  var p = key.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n, 12));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

function niceDay_(key) {
  var p = key.split('-').map(Number);
  var d = new Date(Date.UTC(p[0], p[1] - 1, p[2], 12));
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return days[d.getUTCDay()] + ', ' + months[d.getUTCMonth()] + ' ' + d.getUTCDate();
}

function pct_(a, b) { return b ? Math.round((a / b) * 100) : null; }

function computeStats_(sessions, tz, now) {
  var today = dayKey_(now, tz);
  var days = {};
  sessions.forEach(function (s) { days[dayKey_(s.at, tz)] = true; });
  var keys = Object.keys(days).sort();
  var lastDay = keys.length ? keys[keys.length - 1] : null;

  // Streak: days in a row ending today, or yesterday if today isn't done yet.
  var streak = 0;
  var d = days[today] ? today : shiftDay_(today, -1);
  while (days[d]) { streak++; d = shiftDay_(d, -1); }

  function windowStats(fromKey, toKey) {
    var inWin = sessions.filter(function (s) { var k = dayKey_(s.at, tz); return k >= fromKey && k <= toKey; });
    var w = { tests: inWin.length, days: {}, spelling: [0, 0], math: [0, 0], skills: {}, words: {} };
    inWin.forEach(function (s) {
      w.days[dayKey_(s.at, tz)] = true;
      var bucket = s.kind === 'math' ? w.math : w.spelling;
      bucket[0] += Number(s.correct) || 0;
      bucket[1] += Number(s.total) || 0;
      s.results.forEach(function (r) {
        if (s.kind === 'math') {
          var name = TOPIC_NAMES[r.topic] || r.topic || 'Other';
          var k = w.skills[name] || (w.skills[name] = [0, 0]);
          if (r.ok) k[0]++;
          k[1]++;
        } else if (!r.ok) {
          var word = String(r.w).toLowerCase();
          var m = w.words[word] || (w.words[word] = { word: r.w, misses: 0, fixed: 0 });
          m.misses++;
          if (r.fixed) m.fixed++;
        }
      });
    });
    var avgAll = pct_(w.spelling[0] + w.math[0], w.spelling[1] + w.math[1]);
    return {
      tests: w.tests,
      daysPracticed: Object.keys(w.days).length,
      spellingPct: pct_(w.spelling[0], w.spelling[1]),
      mathPct: pct_(w.math[0], w.math[1]),
      avgPct: avgAll,
      skills: Object.keys(w.skills).map(function (n) {
        return { name: n, pct: pct_(w.skills[n][0], w.skills[n][1]), count: w.skills[n][1] };
      }).sort(function (a, b) { return a.pct - b.pct; }),
      missedWords: Object.keys(w.words).map(function (k) { return w.words[k]; })
        .sort(function (a, b) { return b.misses - a.misses || a.word.localeCompare(b.word); }),
    };
  }

  return {
    today: today,
    practicedToday: !!days[today],
    lastDay: lastDay,
    daysSinceLast: lastDay ? daysBetween_(lastDay, today) : null,
    streak: streak,
    totalTests: sessions.length,
    week: windowStats(shiftDay_(today, -6), today),
    prevWeek: windowStats(shiftDay_(today, -13), shiftDay_(today, -7)),
    allTime: windowStats('0000-00-00', '9999-99-99'),
  };
}

function daysBetween_(a, b) {
  var pa = a.split('-').map(Number);
  var pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}

// ---------------------------------------------------------------------------
// Emails (pure text building: tested under Node)
// ---------------------------------------------------------------------------
function esc_(s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function reminderEmail_(st, sheetUrl) {
  var last = !st.lastDay ? 'She hasn\'t taken a test yet.'
    : st.daysSinceLast === 1 ? 'Her last practice was yesterday (' + niceDay_(st.lastDay) + ').'
      : 'Her last practice was ' + st.daysSinceLast + ' days ago (' + niceDay_(st.lastDay) + ').';
  var streak = st.streak > 0 ? ' A test tonight keeps her ' + st.streak + '-day streak going.' : '';
  var week = 'This week: ' + st.week.tests + ' test' + (st.week.tests === 1 ? '' : 's') + ' on ' +
    st.week.daysPracticed + ' of the last 7 days.';
  var lines = ['No Spelling Star practice yet today.', '', last + streak, week, '', 'App: ' + APP_URL];
  if (sheetUrl) lines.push('Progress sheet: ' + sheetUrl);
  return {
    subject: 'Spelling Star: no practice yet today',
    text: lines.join('\n'),
    html: '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">' +
      '<p><b>No Spelling Star practice yet today.</b></p><p>' + esc_(last + streak) + '<br>' + esc_(week) + '</p>' +
      '<p><a href="' + APP_URL + '">Open the app</a>' + (sheetUrl ? ' · <a href="' + esc_(sheetUrl) + '">Progress sheet</a>' : '') +
      '</p></div>',
  };
}

function summaryEmail_(st, sheetUrl) {
  var w = st.week;
  var p = st.prevWeek;
  var lines = [];
  var rows = [];
  function add(label, value) { lines.push(label + ': ' + value); rows.push([label, value]); }
  add('Tests taken', w.tests + (p.tests ? ' (last week ' + p.tests + ')' : ''));
  add('Days practiced', w.daysPracticed + ' of 7');
  add('Current streak', st.streak + ' day' + (st.streak === 1 ? '' : 's'));
  if (w.spellingPct != null) add('Spelling score', w.spellingPct + '%' + (p.spellingPct != null ? ' (last week ' + p.spellingPct + '%)' : ''));
  if (w.mathPct != null) add('Fractions & decimals score', w.mathPct + '%' + (p.mathPct != null ? ' (last week ' + p.mathPct + '%)' : ''));
  var words = w.missedWords.slice(0, 10).map(function (m) {
    return m.word + (m.misses > 1 ? ' ×' + m.misses : '') + (m.fixed ? ' (fixed ' + m.fixed + ')' : '');
  });
  var skills = w.skills.map(function (k) { return k.name + ' ' + k.pct + '% of ' + k.count; });

  var text = ['Spelling Star: the week ending ' + niceDay_(st.today), ''].concat(lines);
  if (words.length) text.push('', 'Most-missed words: ' + words.join(', '));
  if (skills.length) text.push('', 'Fraction skills, weakest first: ' + skills.join('; '));
  if (!w.tests) text.push('', 'No tests this week.');
  text.push('', 'App: ' + APP_URL);
  if (sheetUrl) text.push('Progress sheet: ' + sheetUrl);

  var td = 'style="padding:4px 12px 4px 0"';
  var html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">' +
    '<p><b>Spelling Star: the week ending ' + esc_(niceDay_(st.today)) + '</b></p>' +
    '<table>' + rows.map(function (r) { return '<tr><td ' + td + '>' + esc_(r[0]) + '</td><td><b>' + esc_(r[1]) + '</b></td></tr>'; }).join('') + '</table>' +
    (words.length ? '<p><b>Most-missed words</b><br>' + esc_(words.join(', ')) + '</p>' : '') +
    (skills.length ? '<p><b>Fraction skills, weakest first</b><br>' + skills.map(esc_).join('<br>') + '</p>' : '') +
    (!w.tests ? '<p>No tests this week.</p>' : '') +
    '<p><a href="' + APP_URL + '">Open the app</a>' + (sheetUrl ? ' · <a href="' + esc_(sheetUrl) + '">Progress sheet</a>' : '') + '</p></div>';
  return { subject: 'Spelling Star weekly summary: ' + w.tests + ' test' + (w.tests === 1 ? '' : 's') + ', ' + w.daysPracticed + ' of 7 days', text: text.join('\n'), html: html };
}

// ---------------------------------------------------------------------------
// Scheduled jobs
// ---------------------------------------------------------------------------
function statsNow_(ss) {
  return computeStats_(readSessions_(ss), ss.getSpreadsheetTimeZone(), Date.now());
}

function send_(mail) {
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: mail.subject, body: mail.text, htmlBody: mail.html });
}

function dailyReminder(force) {
  var ss = book_();
  setupSheets_(ss);
  var st = statsNow_(ss);
  try { refreshSummary_(ss); } catch (err) { /* convenience only */ }
  if (st.practicedToday && force !== true) return;
  send_(reminderEmail_(st, ss.getUrl()));
}

function weeklySummary() {
  var ss = book_();
  setupSheets_(ss);
  send_(summaryEmail_(statsNow_(ss), ss.getUrl()));
}

function refreshSummary() { var ss = book_(); setupSheets_(ss); refreshSummary_(ss); }

function summaryRows_(st) {
  var a = st.allTime;
  var w = st.week;
  var v = function (x, suffix) { return x == null ? '—' : x + (suffix || ''); };
  var rows = [
    ['Spelling Star progress', '', ''],
    ['Updated', new Date(), ''],
    ['', '', ''],
    ['Last practice', st.lastDay ? niceDay_(st.lastDay) : 'Not yet', ''],
    ['Current streak (days)', st.streak, ''],
    ['', 'Last 7 days', 'All time'],
    ['Tests', w.tests, a.tests],
    ['Days practiced', w.daysPracticed, a.daysPracticed],
    ['Spelling score', v(w.spellingPct, '%'), v(a.spellingPct, '%')],
    ['Fractions & decimals score', v(w.mathPct, '%'), v(a.mathPct, '%')],
    ['', '', ''],
    ['Most-missed words (all time)', 'Times missed', 'Fixed on 2nd try'],
  ];
  var words = a.missedWords.slice(0, 10);
  if (!words.length) rows.push(['None yet', '', '']);
  words.forEach(function (m) { rows.push([text_(m.word), m.misses, m.fixed]); });
  rows.push(['', '', '']);
  rows.push(['Fraction skills (all time)', 'Right first try', 'Questions']);
  if (!a.skills.length) rows.push(['None yet', '', '']);
  a.skills.forEach(function (k) { rows.push([k.name, k.pct + '%', k.count]); });
  return rows;
}

function refreshSummary_(ss) {
  var sheet = ss.getSheetByName(SUMMARY);
  var rows = summaryRows_(statsNow_(ss));
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), rows.length), 3).clearContent().setFontWeight('normal');
  sheet.getRange(1, 1, rows.length, 3).setValues(rows);
  sheet.getRange(2, 2).setNumberFormat('ddd mmm d, h:mm am/pm');
  sheet.getRange(1, 1).setFontWeight('bold').setFontSize(14);
  rows.forEach(function (r, i) {
    if (r[1] === 'Last 7 days' || /\(all time\)$/.test(r[0])) sheet.getRange(i + 1, 1, 1, 3).setFontWeight('bold');
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function sha256Hex_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

if (typeof module !== 'undefined') {
  module.exports = {
    testRow_: testRow_, missedRows_: missedRows_, computeStats_: computeStats_, reminderEmail_: reminderEmail_,
    summaryEmail_: summaryEmail_, summaryRows_: summaryRows_, validSession_: validSession_, shiftDay_: shiftDay_,
    text_: text_, handle_: handle_, saveSessions_: saveSessions_, readSessions_: readSessions_, sha256Hex_: sha256Hex_,
  };
}
