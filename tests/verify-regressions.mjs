import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFile(path.join(projectRoot, relativePath), 'utf8');

const [app, service, config, html, rules, firebaseConfig, styles] = await Promise.all([
  read('docs/app.js'),
  read('docs/firebase-service.js'),
  read('docs/firebase-config.js'),
  read('docs/index.html'),
  read('firebase/firestore.rules'),
  read('firebase.json').then(JSON.parse),
  read('docs/styles.css'),
]);

const checks = [];
function check(name, assertion) {
  assertion();
  checks.push(name);
}

check('release version has one source of truth', () => {
  assert.match(config, /releaseVersion:\s*['\x22]1\.0\.13['\x22]/);
  assert.match(service, /CONFIG\.releaseVersion\s*\|\|\s*'1\.0\.13'/);
  assert.match(app, /EMPLOYEE_HUB_FIREBASE_CONFIG\?\.releaseVersion\s*\|\|\s*'1\.0\.13'/);
  assert.doesNotMatch(service, /releaseVersion\s*!==\s*['\x22]1\.0\.3['\x22]/);
});

check('HTML assets are cache-busted and external icon script has integrity', () => {
  assert.match(html, /styles\.css\?v=1\.0\.19/);
  assert.match(html, /firebase-config\.js\?v=2\.0\.3/);
  assert.match(html, /firebase-service\.js\?v=1\.0\.18/);
  assert.match(html, /app\.js\?v=1\.0\.26/);
  assert.match(html, /integrity=['\x22]sha384-/);
  assert.match(html, /crossorigin=['\x22]anonymous['\x22]/);
});

check('calendar defaults and browser navigation are local-time safe', () => {
  assert.match(app, /monthlyMonth:\s*currentYearMonth\(\)/);
  assert.match(app, /addEventListener\(['\x22]hashchange['\x22]/);
  assert.match(app, /addEventListener\(['\x22]popstate['\x22]/);
});

check('date, month, and year controls use Gregorian international presentation', () => {
  const temporalInputs = [...app.matchAll(/<input[^>]+type="(?:date|month)"[^>]*>/g)].map((match) => match[0]);
  assert.equal(temporalInputs.length, 13);
  for (const input of temporalInputs) {
    assert.match(input, /lang="en-GB"/);
    assert.match(input, /data-calendar="gregorian"/);
  }
  assert.match(app, /function annualYearOptions[\s\S]*?\$\{year - 543\}/);
  assert.match(app, /function performanceYearOptions[\s\S]*?\$\{year - 543\}/);
  assert.match(app, /EmployeeHubDatabase\.addPerformanceYear\(Number\(value\) \+ 543\)/);
  assert.match(app, /id="balanceYearFilter"[^>]+ค\.ศ\./);
  assert.doesNotMatch(app, /label: "ปีประเมิน \(พ\.ศ\.\)"/);
});

check('workday export keeps one employee row and aggregates leave types into columns', () => {
  assert.match(app, /id="leaveMonthFilter"\s+type="month"/);
  assert.match(app, /if \(!\/\^\\d\{4\}-\\d\{2\}\$\/\.test\(selectedMonth\)\) return/);
  assert.match(app, /record\.yearMonth[^\n]+!== state\.workdayMonth/);
  assert.match(app, /function exportWorkdayCsv\(\)/);
  assert.match(app, /\["เดือน", "รหัสพนักงาน", "ชื่อพนักงาน", "นาทีสาย", "คะแนนเวลา", "ลาป่วย \(วัน\)", "ลากิจ \(วัน\)"/);
  assert.match(app, /leaveByEmployee\.set\(record\.employeeId, \{ sick: 0, personal: 0, vacation: 0, other: 0/);
  assert.doesNotMatch(app, /\["วันลา", state\.workdayMonth/);
  assert.match(app, /workday-attendance-leave-\$\{state\.workdayMonth\}\.csv/);
  assert.doesNotMatch(app, /function exportAttendanceCsv\(\)/);
  assert.doesNotMatch(app, /function exportLeaveCsv\(\)/);

  const source = app.match(/function exportWorkdayCsv\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  let downloaded = null;
  const employees = [
    { id: 'e1', employeeCode: 'E001', fullName: 'คนที่หนึ่ง' },
    { id: 'e2', employeeCode: 'E002', fullName: 'คนที่สอง' },
  ];
  const state = {
    workdayTab: 'leave',
    workdayMonth: '2026-08',
    leaveEmployeeId: 'e1',
    leaveTypeFilter: 'sick',
    attendanceMonthly: [
      { employeeId: 'e1', yearMonth: '2026-08', lateMinutes: 35, lateScore: 90, updatedAt: '2026-08-31' },
      { employeeId: 'e2', yearMonth: '2026-08', lateMinutes: 0, lateScore: 100, updatedAt: '2026-08-31' },
    ],
    leaveRecords: [
      { employeeId: 'e1', yearMonth: '2026-08', date: '2026-08-10', leaveType: 'sick', days: 1, note: 'ไข้หวัด', updatedAt: '2026-08-10' },
      { employeeId: 'e1', yearMonth: '2026-08', date: '2026-08-12', leaveType: 'sick', days: 2, note: 'พักฟื้น', updatedAt: '2026-08-12' },
      { employeeId: 'e1', yearMonth: '2026-08', date: '2026-08-20', leaveType: 'vacation', days: 0.5, note: '', updatedAt: '2026-08-20' },
      { employeeId: 'e2', yearMonth: '2026-08', date: '2026-08-22', leaveType: 'personal', days: 1, note: '', updatedAt: '2026-08-22' },
    ],
  };
  const runExport = Function('state', 'sortedActiveEmployees', 'normalizedLeaveType', 'showToast', 'downloadCsv',
    `${source}; return exportWorkdayCsv();`);
  const dependencies = [
    state,
    () => employees,
    (type) => type,
    () => assert.fail('export unexpectedly reported no data'),
    (rows, filename) => { downloaded = { rows, filename }; },
  ];
  runExport(...dependencies);
  assert.equal(downloaded.filename, 'workday-attendance-leave-2026-08.csv');
  assert.equal(downloaded.rows.length, 2);
  assert.equal(downloaded.rows[1][1], 'E001');
  assert.equal(downloaded.rows[1][3], 35);
  assert.equal(downloaded.rows[1][5], 3);
  assert.equal(downloaded.rows[1][6], 0);
  assert.equal(downloaded.rows[1][7], 0.5);
  assert.equal(downloaded.rows[1][9], 3.5);
  assert.equal(downloaded.rows[1][10], 'ไข้หวัด | พักฟื้น');

  state.workdayTab = 'attendance';
  runExport(...dependencies);
  assert.equal(downloaded.rows.length, 3);
  assert.deepEqual(downloaded.rows.slice(1).map((row) => row[1]), ['E001', 'E002']);
  assert.equal(downloaded.rows[2][6], 1);
});

check('performance summary exports only the selected month with ranking and KPI detail', () => {
  assert.match(app, /id="exportPerformanceMonthlyCsv"/);
  assert.match(app, /function exportPerformanceMonthlyCsv\(\)/);
  assert.match(app, /performance-summary-monthly-\$\{state\.performanceYear\}-\$\{monthNumber\}\.csv/);
  assert.match(app, /\["อันดับ", "ปี", "เดือน", "รหัสพนักงาน", "ชื่อพนักงาน", \.\.\.PERFORMANCE_KPIS/);

  const source = app.match(/function exportPerformanceMonthlyCsv\(\) \{[\s\S]*?\n\}/)?.[0] || '';
  let downloaded = null;
  const state = {
    performanceYear: 2569,
    performanceMonth: 7,
    performanceEvaluations: [
      { employeeId: 'e2', year: 2569, month: 7, scores: [80, 80, 80, 80, 80, 80], disciplinePending: true, syncStatus: 'synced', note: 'รอหัวข้อ 6', updatedAt: '2026-08-03' },
      { employeeId: 'e3', year: 2569, month: 7, scores: [80, 80, 80, 80, 80, 80], disciplinePending: false, syncStatus: 'manual', note: '', updatedAt: '2026-08-02' },
      { employeeId: 'e1', year: 2569, month: 7, scores: [100, 100, 100, 100, 100, 100], disciplinePending: false, syncStatus: 'synced', note: 'ดีมาก', updatedAt: '2026-08-01' },
      { employeeId: 'e1', year: 2569, month: 6, scores: [60, 60, 60, 60, 60, 60], disciplinePending: false },
    ],
  };
  const employees = new Map([
    ['e1', { employeeCode: 'E001', fullName: 'คนที่หนึ่ง', sortOrder: 1 }],
    ['e2', { employeeCode: 'E002', fullName: 'คนที่สอง', sortOrder: 2 }],
    ['e3', { employeeCode: 'E003', fullName: 'คนที่สาม', sortOrder: 3 }],
  ]);
  const kpis = Array.from({ length: 6 }, (_, index) => ({ title: `KPI ${index + 1}` }));
  const calculate = (scores) => {
    const percentage = scores.reduce((sum, value) => sum + value, 0) / scores.length - 5;
    return { gpa: percentage / 25, percentage };
  };
  const runExport = Function('state', 'employeeMap', 'calculatePerformanceSummary', 'performanceResultMeta', 'showToast', 'downloadCsv', 'PERFORMANCE_MONTHS', 'PERFORMANCE_KPIS',
    `${source}; return exportPerformanceMonthlyCsv();`);
  runExport(
    state,
    () => employees,
    calculate,
    (percentage) => ({ label: percentage >= 90 ? 'ยอดเยี่ยม' : 'ดี' }),
    () => assert.fail('export unexpectedly reported no data'),
    (rows, filename) => { downloaded = { rows, filename }; },
    ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม'],
    kpis,
  );
  assert.equal(downloaded.filename, 'performance-summary-monthly-2569-08.csv');
  assert.equal(downloaded.rows.length, 4);
  assert.deepEqual(downloaded.rows.slice(1).map((row) => row[3]), ['E001', 'E003', 'E002']);
  assert.deepEqual(downloaded.rows.slice(1).map((row) => row[0]), [1, 2, '']);
  assert.equal(downloaded.rows[1][2], 'สิงหาคม');
  assert.equal(downloaded.rows[1][11], '3.80');
  assert.equal(downloaded.rows[1][12], '95.00');
  assert.equal(downloaded.rows[3][14], 'รอกรอกหัวข้อ 6');
});


check('monthly history colors scores relative to each criterion normal score', () => {
  assert.match(app, /function applyMonthlyHistoryScoreColors\(\)/);
  assert.match(app, /score > criterion\.normalScore/);
  assert.match(app, /score < criterion\.normalScore/);
  assert.match(app, /applyMonthlyHistoryScoreColors\(\);/);
  assert.ok(app.indexOf('function applyMonthlyHistoryScoreColors') < app.indexOf('function renderMonthlyHistorySection'));
  assert.match(app, /function renderMonthlyHistorySection\(\) \{\s+const employeesById = employeeMap\(\);/);
  assert.match(styles, /\.monthly-history-table \.score-good/);
  assert.match(styles, /\.monthly-history-table \.score-low/);
});

check('secondary helper copy is hidden without hiding notices or field labels', () => {
  assert.match(styles, /\.page-description,[\s\S]*?\.panel-head p:not\(\.eyebrow\),[\s\S]*?\.criterion-hint \{ display: none; \}/);
  assert.doesNotMatch(styles, /\.notice[^}]*display:\s*none/);
});

check('workday leave writes and removes a linked monthly performance entry atomically', () => {
  const saveBody = service.match(/async function saveLeaveRecord[\s\S]*?\n  async function deleteLeaveRecord/)?.[0] || '';
  const deleteBody = service.match(/async function deleteLeaveRecord[\s\S]*?\n  function normalizePolicyNumber/)?.[0] || '';
  assert.match(service, /async function syncLeaveToMonthlyPerformance/);
  const rangeHelpers = service.match(/function addIsoDays[\s\S]*?(?=\n  async function syncLeaveToMonthlyPerformance)/)?.[0] || '';
  const leaveCoveredDates = Function(`${rangeHelpers}; return leaveCoveredDates;`)();
  assert.deepEqual(leaveCoveredDates('2026-08-19', 3, false), ['2026-08-19', '2026-08-20', '2026-08-21']);
  assert.deepEqual(leaveCoveredDates('2026-08-21', 3, true), ['2026-08-21', '2026-08-24', '2026-08-25']);
  assert.match(service, /sourceRecordId: leaveId/);
  assert.match(service, /return String\(note \|\| ""\)\.trim\(\)\.slice\(0, 1000\)/);
  assert.match(saveBody, /ensureMonthlyMonthEditable/);
  assert.match(saveBody, /syncLeaveToMonthlyPerformance/);
  assert.match(deleteBody, /leaveCoveredDates/);
  assert.match(deleteBody, /linkedMonthly/);
  assert.match(rules, /data\.status == 'OTHER_LEAVE'/);
});

check('daily batch save uses one Firestore batch instead of serial transactions', () => {
  const body = service.match(/async function saveDailyPerformanceEntriesBatch[\s\S]*?\n  async function /)?.[0] || '';
  assert.match(body, /writeBatch\(db\)/);
  assert.match(body, /batch\.commit\(\)/);
  assert.match(body, /const uid = currentUid\(\)/);
  assert.match(body, /Promise\.all\(employeeIds\.map/);
  assert.match(body, /String\(before\?\.source \|\| ''\) === 'Workday Insight'/);
  assert.match(body, /skippedLeaveCount/);
  assert.doesNotMatch(body, /await\s+saveDailyPerformanceEntry\(/);
});

check('critical audit records are committed with their business writes', () => {
  assert.match(service, /transaction\.set\(auditRef,/);
  assert.match(service, /batch\.set\(auditRef,/);
  assert.doesNotMatch(service, /function writePerformanceAuditLog/);
  assert.doesNotMatch(service, /function writeMonthlyAuditLog/);
});

check('summary and annual loads avoid unbounded collection scans', () => {
  assert.match(service, /getCountFromServer/);
  assert.match(service, /async function loadAnnualSnapshot/);
  assert.match(service, /orderBy\(['\x22]yearMonth['\x22],\s*['\x22]desc['\x22]\)/);
});

check('Firestore rules explicitly cover every runtime collection', () => {
  const collections = [
    'profiles', 'settings', 'employees', 'employeeNames', 'evaluations',
    'serviceIncentives', 'hubSettings', 'attendanceMonthly', 'leaveRecords',
    'workdaySettings', 'dailyPerformanceEntries', 'monthlyPerformanceOverrides',
    'monthlyPerformanceStatus', 'monthClosures', 'auditLogs',
  ];
  for (const collection of collections) {
    assert.match(rules, new RegExp(`match \/${collection}\/\\{`), `missing rules for ${collection}`);
  }
  assert.match(rules, /function monthIsEditable/);
  assert.match(rules, /data\.lateScore == expectedLateScore\(data\.lateMinutes\)/);
  assert.match(rules, /versionIncrementsByOne/);
  assert.equal((rules.match(/\{/g) || []).length, (rules.match(/\}/g) || []).length, 'unbalanced rule braces');
});

check('hosting uses immutable versioned assets and revalidates HTML', () => {
  const headers = firebaseConfig.hosting?.headers || [];
  const assetRule = headers.find((row) => row.source === '**/*.@(js|css)');
  const htmlRule = headers.find((row) => row.source === '**/*.@(html|json)');
  const headerValue = (row, key) => row?.headers?.find((item) => item.key === key)?.value || '';
  assert.match(headerValue(assetRule, 'Cache-Control'), /immutable/);
  assert.match(headerValue(htmlRule, 'Cache-Control'), /must-revalidate/);
  assert.doesNotMatch(JSON.stringify(firebaseConfig), /no-store/);
  assert.match(JSON.stringify(firebaseConfig), /Content-Security-Policy/);
});

check('monthly leave notes display only the user-entered note', () => {
  assert.doesNotMatch(service, /Workday Insight - \x24\{labels\[leaveType\]/);
  const helperSource = app.match(/function monthlyEntryNoteForDisplay\(entry\) \{[\s\S]*?\n\}/)?.[0] || '';
  const monthlyEntryNoteForDisplay = Function(`${helperSource}; return monthlyEntryNoteForDisplay;`)();
  assert.equal(monthlyEntryNoteForDisplay({ source: 'Workday Insight', note: 'Workday Insight - ลาพักร้อน 1 วัน: ไปต่างจังหวัด' }), 'ไปต่างจังหวัด');
  assert.equal(monthlyEntryNoteForDisplay({ source: 'Workday Insight', note: 'ลากิจ 1 วัน' }), '');
  assert.equal(monthlyEntryNoteForDisplay({ source: 'Workday Insight', note: 'ข้อความจากหมายเหตุ' }), 'ข้อความจากหมายเหตุ');
  assert.match(app, /escapeHtml\(monthlyEntryNoteForDisplay\(entry\) \|\| "-"\)/);
});

check('monthly vacation status has its own distinct badge color', () => {
  assert.match(app, /VACATION:\s*\x22badge-vacation\x22/);
  assert.match(styles, /\.badge-vacation\s*\{[^}]*color:\s*#6639a6;[^}]*background:\s*#eee5ff;/);
});

check('monthly and workday leave types use matching labels and unique colors', () => {
  assert.match(app, /\{ id: \x22VACATION\x22, name: \x22ลาพักร้อน\x22, countsAsWork: false \}/);
  assert.match(app, /sick: \x22badge-danger\x22,[\s\S]*?personal: \x22badge-progress\x22,[\s\S]*?vacation: \x22badge-vacation\x22,[\s\S]*?other: \x22badge-other-leave\x22/);
  assert.match(app, /SICK_LEAVE: \x22badge-danger\x22,[\s\S]*?PERSONAL_LEAVE: \x22badge-progress\x22,[\s\S]*?VACATION: \x22badge-vacation\x22,[\s\S]*?OTHER_LEAVE: \x22badge-other-leave\x22/);
  assert.match(styles, /\.badge-other-leave\s*\{[^}]*color:\s*#0f6674;[^}]*background:\s*#dff4f6;/);
});

check('compensation preview and CSV keep provisional and missing months separate from finalized results', () => {
  let exported;
  const { state, buildCompensationReport, renderCompensationPanel, exportCompensationCsv, exportCompensationSummaryCsv } = Function(
    'window', 'captureDownload',
    app + '\ndownloadCsv = captureDownload;\nreturn { state, buildCompensationReport, renderCompensationPanel, exportCompensationCsv, exportCompensationSummaryCsv };'
  )({ addEventListener() {} }, (rows, filename) => { exported = { rows, filename }; });
  state.profile = { role: 'admin' };
  state.annualYear = 2567;
  state.compensation.month = 3;
  const workScore = { C1: 2, C2: 2, C3: 2, C4: 2, C5: 2 };
  const snapshot = {
    fetchedAt: '2024-04-02T02:00:00.000Z',
    months: ['2024-01', '2024-02', '2024-03'],
    employees: [
      { id: 'a', employeeCode: 'A', fullName: 'พนักงาน ก', isActive: true, startDate: '2024-01-01' },
      { id: 'b', employeeCode: 'B', fullName: 'พนักงาน ข', isActive: true, startDate: '2024-02-20' },
    ],
    closures: [{ yearMonth: '2024-01', status: 'FINALIZED' }, { yearMonth: '2024-03', status: 'REOPENED' }],
    evaluations: [
      { employeeId: 'a', month: 0, scores: [80, 80, 80, 80, 80, 80] },
      { employeeId: 'a', month: 1, scores: [20, 20, 20, 20, 20, 85] },
      { employeeId: 'a', month: 2, scores: [90, 90, 90, 90, 90, 90], disciplinePending: true },
    ],
    attendance: [
      { employeeId: 'a', yearMonth: '2024-01', lateMinutes: 0, lateScore: 100 },
      { employeeId: 'a', yearMonth: '2024-02', lateMinutes: 2, lateScore: 95 },
      { employeeId: 'a', yearMonth: '2024-03', lateMinutes: 4, lateScore: 90 },
      { employeeId: 'a', yearMonth: '2024-04', lateMinutes: 15, lateScore: 85 },
    ],
    entries: [
      { employeeId: 'a', yearMonth: '2024-02', date: '2024-02-06', status: 'WORK', scores: workScore },
      { employeeId: 'b', yearMonth: '2024-02', date: '2024-02-23', status: 'WORK', scores: { ...workScore, C1: 3 } },
      { employeeId: 'a', yearMonth: '2024-03', date: '2024-03-05', status: 'WORK', scores: { C1: 2 } },
    ],
    overrides: [],
    incentives: [
      { employeeId: "a", yearMonth: "2024-01", salesAmount: 50, evaluationAmount: 100, timeAmount: 25, totalAmount: 175 },
      { employeeId: "a", yearMonth: "2024-02", salesAmount: 20, evaluationAmount: 50, timeAmount: 10, totalAmount: 80 },
      { employeeId: "a", yearMonth: "2024-04", salesAmount: 10, evaluationAmount: 25, timeAmount: 15, totalAmount: 50 },
    ],
    leaveRecords: [
      { employeeId: "a", yearMonth: "2024-01", leaveType: "sick", days: 0.5 },
      { employeeId: "a", yearMonth: "2024-03", leaveType: "vacation", days: 2 },
      { employeeId: "a", yearMonth: "2024-04", leaveType: "other", days: 1 },
    ],
  };
  state.compensation.preview = buildCompensationReport(snapshot);
  const [first, second] = state.compensation.preview.employees;
  const [finalized, provisional, incomplete] = first.rows;
  assert.deepEqual(first.rows.map((row) => row.status), ['FINALIZED', 'PRELIMINARY', 'INCOMPLETE']);
  assert.deepEqual(second.rows.map((row) => row.yearMonth), ['2024-02', '2024-03']);
  assert.equal(finalized.result.gpa, 3);
  assert.notEqual(provisional.scores[0], 20);
  assert.deepEqual(provisional.scores.slice(4), [95, 85]);
  assert.deepEqual(incomplete.scores.slice(1), [null, null, null, 90, null]);
  assert.equal(incomplete.closureStatus, 'REOPENED');
  assert.equal(incomplete.result, null);
  assert.equal(first.finalizedCount, 1);
  assert.equal(first.completeCount, 2);
  assert.equal(first.combinedGpa, (3 + provisional.result.gpa) / 2);
  assert.match(renderCompensationPanel(), /รับรองแล้ว[\s\S]*คะแนนเบื้องต้น[\s\S]*ข้อมูลไม่ครบ/);
  exportCompensationCsv();
  assert.equal(exported.rows.length, 6);
  const allProvisionalRow = exported.rows[2];
  assert.equal(first.incentive.totalAmount, 255);
  assert.equal(first.lateMinutes, 6);
  assert.equal(first.attendanceMonths, 3);
  assert.equal(first.leaveDays, 2.5);
  assert.deepEqual(first.leaveByType, { sick: 0.5, personal: 0, vacation: 2, other: 0 });
  assert.match(renderCompensationPanel(), /ติดตามคะแนนที่รอกรอก · 2024-03 · 2\/2 คน/);
  assert.match(renderCompensationPanel(), /Monthly Performance \/ Performance Summary/);
  assert.match(renderCompensationPanel(), /data-pending-source="workday" data-employee-id="b" data-year-month="2024-03"/);
  assert.match(renderCompensationPanel(), /data-pending-source="performance" data-employee-id="a" data-year-month="2024-03"/);
  assert.doesNotMatch(renderCompensationPanel(), /data-pending-source="workday" data-employee-id="a"/);
  const ready = structuredClone(snapshot);
  ready.employees = ready.employees.slice(0, 1);
  ready.entries.find((row) => row.yearMonth === '2024-03').scores = workScore;
  ready.evaluations.find((row) => row.month === 2).disciplinePending = false;
  state.compensation.preview = buildCompensationReport(ready);
  assert.match(renderCompensationPanel(), /คะแนนเดือน 2024-03 ครบแล้ว 1 คน/);
  assert.doesNotMatch(renderCompensationPanel(), /ติดตามคะแนนที่รอกรอก/);
  assert.equal(state.compensation.preview.employees[0].rows[2].status, 'PRELIMINARY');
  state.compensation.preview = buildCompensationReport(snapshot);
  exportCompensationSummaryCsv();
  assert.equal(exported.filename, 'compensation-summary-2024-03.csv');
  assert.equal(exported.rows.length, 3);
  assert.deepEqual(exported.rows[1].slice(12, 26), ['2024-02 / 2024-03', '2024-03', 70, 150, 35, 255, 2, 6, 3, 2.5, 0.5, 0, 2, 0]);
  assert.deepEqual(exported.rows[2].slice(14, 21), ['', '', '', '', 0, '', 0]);
  state.annualEmployeeId = 'a';
  exportCompensationCsv();
  assert.equal(exported.filename, 'compensation-review-2024-03.csv');
  assert.equal(exported.rows.length, 4);
  assert.deepEqual(exported.rows.slice(1).map((row) => row.slice(2, 5)), [
    ['2024-01', 'FINALIZED', 'รับรองแล้ว'],
    ['2024-02', 'OPEN', 'คะแนนเบื้องต้น'],
    ['2024-03', 'REOPENED', 'ข้อมูลไม่ครบ'],
  ]);
  assert.deepEqual(exported.rows[2], allProvisionalRow);
  assert.deepEqual(exported.rows[3].slice(11, 13), ['', '']);
  assert.equal(exported.rows[3].at(-1), snapshot.fetchedAt);
  exportCompensationSummaryCsv();
  assert.equal(exported.rows.length, 2);
  assert.equal(exported.rows[1][2], 'A');
  state.compensation.month = 2;
  exported = null;
  exportCompensationCsv();
  assert.equal(exported, null);
});

const extract = service.match(/  async function loadCompensationSnapshot\(throughMonth\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(extract);
const identity = (row) => row;
const closure = { yearMonth: '2024-01', status: 'FINALIZED', version: 1 };
const reads = [];
let changeClosure = false;
let closureReads = 0;
const firestore = {
  collection: (_db, name) => ({ name }),
  query: (source, constraint) => ({ ...source, constraint }),
  where: (key, operator, value) => ({ key, operator, value }),
  async getDocsFromServer(source) {
    reads.push(source);
    const rows = source.name === 'monthClosures' ? [
      ++closureReads % 2 === 0 && changeClosure ? { ...closure, status: 'REOPENED', version: 2 } : closure,
    ] : [];
    return { docs: rows };
  },
};
const loadCompensationSnapshot = Function(
  'assertReady', 'parseYearMonth', 'firestoreApi', 'db', 'monthClosureFromSnapshot', 'employeeFromSnapshot',
  'performanceEvaluationFromSnapshot', 'attendanceFromSnapshot', 'monthlyEntryFromSnapshot', 'monthlyOverrideFromSnapshot',
  'incentiveFromSnapshot', 'leaveFromSnapshot', 'friendlyError', extract + '\nreturn loadCompensationSnapshot;'
)(() => {}, () => ({ year: 2024, month: 2 }), firestore, null, identity, identity, identity, identity, identity, identity, identity, identity, identity);
const compensationSnapshot = await loadCompensationSnapshot('2024-02');
assert.deepEqual(compensationSnapshot.months, ['2024-01', '2024-02']);
assert.deepEqual(reads.filter((source) => source.constraint?.operator === 'in').map((source) => source.constraint.value),
  [['2024-02'], ['2024-02']]);
for (const name of ['attendanceMonthly', 'serviceIncentives', 'leaveRecords']) {
  assert.deepEqual(reads.find((source) => source.name === name).constraint, { key: 'year', operator: '==', value: 2024 });
}
assert.equal(reads.find((source) => source.name === 'evaluations').constraint.value, 2567);
changeClosure = true;
await assert.rejects(loadCompensationSnapshot('2024-02'), /สถานะรอบเดือนเปลี่ยน/);
checks.push('compensation loader uses server data, reads sources for open months and detects a closure change');

const shortcutVisits = [];
const performanceLoads = [];
const returnLoads = [];
let pendingRead;
const trackerActions = [];
const trackedTable = { scrollLeft: 0 };
const trackedRow = {
  dataset: { pendingEmployee: "employee-1" },
  focus: (options) => trackerActions.push(["focus", options]),
  scrollIntoView: (options) => trackerActions.push(["scroll", options]),
  closest: () => trackedTable,
};
let pendingRowsInView = [trackedRow];
const tracker = { open: false, querySelectorAll: () => pendingRowsInView };
const monthlyRow = {
  dataset: { compensationEmployee: "employee-1", compensationMonth: "2026-12" },
  focus: (options) => trackerActions.push(["monthly-focus", options]),
  scrollIntoView: (options) => trackerActions.push(["monthly-scroll", options]),
};
const monthlyDetails = { open: false, querySelectorAll: () => [monthlyRow] };
const latestReturnSnapshot = {
  months: Array.from({ length: 12 }, (_, index) => "2026-" + String(index + 1).padStart(2, "0")),
  employees: [{ id: "employee-1", isActive: true, startDate: "2026-12-01", employeeCode: "EMP001", fullName: "พนักงานทดสอบ" }],
  evaluations: [{ employeeId: "employee-1", month: 11, scores: [80, 80, 80, 80, 80, 80] }],
  attendance: [], incentives: [], leaveRecords: [], entries: [], overrides: [], closures: [],
  fetchedAt: "2026-12-13T05:00:00Z",
};
const shortcut = Function("window", "visit", "document", app + "\nshowView = visit; setSyncStatus = () => {}; renderAnnualReport = () => {}; return { state, openPendingScoreSource, refreshPerformanceData, renderPendingScoreReturnButton, returnToPendingScores, restorePendingScoreRow, renderCompensationPanel };")({
  addEventListener() {},
  requestAnimationFrame: (callback) => callback(),
  EmployeeHubDatabase: {
    async loadPerformanceSnapshot(year) {
      performanceLoads.push(year);
      return { settings: { activeYear: year }, evaluations: [{ month: 10 }] };
    },
    loadCompensationSnapshot(period) {
      returnLoads.push(period);
      return new Promise((resolve, reject) => { pendingRead = { resolve, reject }; });
    },
  },
}, (view, options) => shortcutVisits.push([view, options]), {
  getElementById: (id) => ({ compensationPendingScores: tracker, compensationMonthlyDetails: monthlyDetails })[id] || null,
});
shortcut.state.user = { uid: "admin" };
shortcut.state.profile = { role: "admin" };
shortcut.state.compensation.preview = { throughMonth: "2026-12", employees: [{ employee: { id: "employee-1", isActive: true } }] };
shortcut.openPendingScoreSource("workday", "employee-1", "2026-12");
assert.deepEqual([shortcut.state.workdayMonth, shortcut.state.workdayYear, shortcut.state.workdayTab, shortcut.state.attendanceEmployeeId],
  ["2026-12", 2026, "attendance", "employee-1"]);
shortcut.openPendingScoreSource("performance", "employee-1", "2026-12");
await shortcut.refreshPerformanceData();
assert.deepEqual(performanceLoads, [2569]);
assert.deepEqual([shortcut.state.performanceYear, shortcut.state.performanceMonth, shortcut.state.performanceTab, shortcut.state.performanceEmployeeId],
  [2569, 11, "entry", "employee-1"], "December must stay selected even when only November has an evaluation");
assert.equal(shortcut.state.performanceManualOverride, false);
shortcut.openPendingScoreSource("workday", "unlisted", "2026-12");
assert.deepEqual(shortcutVisits, [["workday", undefined], ["performance", undefined]]);
checks.push("pending-score shortcuts select the employee and requested month without writes");

for (const source of ["workday", "performance"]) {
  shortcut.state.annualEmployeeId = "employee-1";
  shortcut.openPendingScoreSource(source, "employee-1", "2026-12", 157);
  assert.match(shortcut.renderPendingScoreReturnButton(source), /กลับไปติดตามคะแนนที่รอกรอก/);
  assert.equal(shortcut.renderPendingScoreReturnButton(source === "workday" ? "performance" : "workday"), "");
  shortcut.state.annualEmployeeId = "all";
  shortcut.state.annualYear = 2568;
  shortcut.state.compensation.month = 1;
  const previousPreview = shortcut.state.compensation.preview;
  const loaded = shortcut.returnToPendingScores();
  assert.equal(returnLoads.at(-1), "2026-12");
  assert.equal(shortcut.state.compensation.preview, previousPreview, "keep the last report while refreshing");
  assert.deepEqual(shortcutVisits.at(-1), ["annual", { scrollToTop: false }]);
  assert.deepEqual([shortcut.state.annualYear, shortcut.state.compensation.month, shortcut.state.annualEmployeeId], [2569, 12, "employee-1"]);
  shortcut.state.currentView = "annual";
  shortcut.restorePendingScoreRow();
  assert.equal(tracker.open, false, "wait for the latest scores before restoring the row");
  pendingRead.resolve(latestReturnSnapshot);
  await loaded;
  assert.equal(shortcut.state.compensation.preview.fetchedAt, latestReturnSnapshot.fetchedAt);
  assert.equal(shortcut.state.compensation.preview.employees[0].rows[0].status, "INCOMPLETE");
  shortcut.state.annualLoading = true;
  shortcut.restorePendingScoreRow();
  assert.equal(tracker.open, false, "wait for the annual report to finish rendering");
  shortcut.state.annualLoading = false;
  shortcut.restorePendingScoreRow();
  assert.equal(tracker.open, true);
  assert.equal(trackedTable.scrollLeft, 157);
  assert.deepEqual(trackerActions.slice(-2), [["focus", { preventScroll: true }], ["scroll", { block: "center", inline: "nearest", behavior: "instant" }]]);
  assert.equal(shortcut.state.pendingScoreRestore, null);
  tracker.open = false;
}
assert.deepEqual(returnLoads, ["2026-12", "2026-12"]);
checks.push("both return buttons refresh before restoring the period, filter and row");

shortcut.openPendingScoreSource("performance", "employee-1", "2026-12");
const completedReturn = shortcut.returnToPendingScores();
pendingRead.resolve({ ...latestReturnSnapshot,
  attendance: [{ employeeId: "employee-1", yearMonth: "2026-12", lateMinutes: 0, lateScore: 100 }],
  entries: [{ employeeId: "employee-1", yearMonth: "2026-12", date: "2026-12-01", status: "WORK", scores: { C1: 2, C2: 2, C3: 2, C4: 2, C5: 2 } }],
});
await completedReturn;
pendingRowsInView = [];
shortcut.restorePendingScoreRow();
assert.equal(shortcut.state.compensation.preview.employees[0].rows[0].status, "PRELIMINARY");
assert.equal(tracker.open, false);
assert.equal(monthlyDetails.open, true);
assert.deepEqual(trackerActions.slice(-2).map(([action]) => action), ["monthly-focus", "monthly-scroll"]);
checks.push("refreshing a completed employee restores the same employee and month in monthly details");

shortcut.openPendingScoreSource("workday", "employee-1", "2026-12");
const previous = shortcut.state.compensation.preview;
const failed = shortcut.returnToPendingScores();
pendingRead.reject(new Error("Network unavailable"));
await failed;
assert.equal(shortcut.state.compensation.preview, previous);
assert.match(shortcut.renderCompensationPanel(), /Network unavailable · แสดงข้อมูลจากการโหลดครั้งก่อน/);
checks.push("return refresh failures retain the prior report and label it as stale");

console.log(`PASS ${checks.length} regression groups`);
for (const name of checks) console.log(`  - ${name}`);
