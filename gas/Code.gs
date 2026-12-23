const API_VERSION = 1;

// Deliberately fake URL for the assignment. This value is only returned to an
// attendee whose current registration status is 正取.
const MEETING_URL = "https://meet.example.com/online-webinar-room";

const REGISTRATIONS_SHEET = "registrations";
const SETTINGS_SHEET = "settings";
const REGISTRATION_HEADERS = [
  "時間",
  "查詢碼",
  "狀態",
  "姓名",
  "Email",
  "電話",
  "服務單位",
  "想問講者的問題",
  "候補順位"
];
const SETTINGS_HEADERS = ["key", "value"];
const DEFAULT_SETTINGS = [
  ["capacity", "5"],
  ["deadline", "2027-02-28T23:59:00+08:00"],
  ["open", "true"],
  ["eventTitle", "第 14 題｜線上講座"]
];
const ACTIVE_STATUSES = ["正取", "候補"];

/** Create and initialize the two required sheets. Safe to run repeatedly. */
function setup() {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const props = PropertiesService.getScriptProperties();
    const existingId = props.getProperty("SPREADSHEET_ID");
    const ss = existingId ? SpreadsheetApp.openById(existingId) :
      (SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create("線上講座報名資料"));

    const registrations = ensureSheet_(ss, REGISTRATIONS_SHEET, REGISTRATION_HEADERS);
    const settings = ensureSheet_(ss, SETTINGS_SHEET, SETTINGS_HEADERS);
    seedSettings_(settings);
    props.setProperty("SPREADSHEET_ID", ss.getId());
    if (!props.getProperty("ADMIN_PASSWORD")) {
      props.setProperty("ADMIN_PASSWORD", Utilities.getUuid() + Utilities.getUuid());
    }
    console.log("試算表已初始化：" + ss.getUrl());
    console.log("後台密碼存於專案設定的 ADMIN_PASSWORD 指令碼屬性。");

    registrations.setFrozenRows(1);
    settings.setFrozenRows(1);
    return { ok: true, message: "setup 完成", sheets: [REGISTRATIONS_SHEET, SETTINGS_SHEET] };
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    if (err && err.apiError) return { ok: false, error: err.apiError };
    return { ok: false, error: "SERVER" };
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}

/** GET requests return the public event information. */
function doGet() {
  try {
    return jsonOutput_(handleInfo_());
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return jsonOutput_(err && err.apiError
      ? { ok: false, error: err.apiError }
      : { ok: false, error: "SERVER" });
  }
}

/** POST requests use JSON in e.postData.contents (no custom request headers needed). */
function doPost(e) {
  try {
    if (!e || !e.postData || typeof e.postData.contents !== "string") {
      throw apiError_("INVALID", "body");
    }
    let body;
    try {
      body = JSON.parse(e.postData.contents);
    } catch (parseError) {
      throw apiError_("INVALID", "body");
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw apiError_("INVALID", "body");
    }

    let result;
    switch (body.action) {
      case "info": result = handleInfo_(); break;
      case "register": result = handleRegister_(body); break;
      case "lookup": result = handleLookup_(body); break;
      case "cancel": result = handleCancel_(body); break;
      case "adminList": result = handleAdminList_(body); break;
      case "adminSet": result = handleAdminSet_(body); break;
      default: throw apiError_("INVALID", "action");
    }
    return jsonOutput_(result);
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    if (err && err.apiError) {
      const response = { ok: false, error: err.apiError };
      if (err.field) response.field = err.field;
      return jsonOutput_(response);
    }
    return jsonOutput_({ ok: false, error: "SERVER" });
  }
}

function handleInfo_() {
  const ss = getSpreadsheet_();
  const settings = getSettings_(ss);
  const counts = countStatuses_(getRegistrationRecords_(ss));
  const deadline = parseDeadline_(settings.deadline);
  const open = parseBoolean_(settings.open);
  const isOpen = open && new Date().getTime() <= deadline.getTime();

  return {
    ok: true,
    apiVersion: API_VERSION,
    title: settings.eventTitle || "第 14 題｜線上講座",
    capacity: positiveInteger_(settings.capacity, "capacity"),
    admittedCount: counts.admitted,
    waitlistCount: counts.waitlist,
    deadline: deadline.toISOString(),
    open: open,
    isOpen: isOpen,
    closedReason: isOpen ? "" : (open ? "DEADLINE" : "CLOSED")
  };
}

function handleRegister_(body) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const input = validateRegistration_(body);
    const ss = getSpreadsheet_();
    const settings = getSettings_(ss);
    assertRegistrationOpen_(settings);

    const sheet = ss.getSheetByName(REGISTRATIONS_SHEET);
    const records = getRegistrationRecords_(ss);
    const normalizedEmail = input.email.toLowerCase();
    if (records.some(function (record) {
      return ACTIVE_STATUSES.indexOf(record.status) !== -1 &&
        record.email.toLowerCase() === normalizedEmail;
    })) {
      throw apiError_("DUPLICATE");
    }

    const capacity = positiveInteger_(settings.capacity, "capacity");
    const admittedCount = records.filter(function (record) { return record.status === "正取"; }).length;
    const status = admittedCount < capacity ? "正取" : "候補";
    const code = newQueryCode_(records);
    const row = [
      new Date(),
      code,
      status,
      sheetSafeText_(input.name),
      sheetSafeText_(input.email),
      "'" + input.phone,
      sheetSafeText_(input.serviceUnit),
      sheetSafeText_(input.speakerQuestion),
      ""
    ];
    sheet.appendRow(row);
    recalculateWaitlist_(sheet);

    const updated = getRegistrationRecords_(ss);
    const registered = updated.find(function (record) { return record.code === code; });
    return {
      ok: true,
      code: code,
      status: status,
      waitlistPosition: status === "候補" ? registered.waitlistPosition : null
    };
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}

function handleLookup_(body) {
  const credentials = validateLookupCredentials_(body);
  const record = findRegistration_(getSpreadsheet_(), credentials.code, credentials.email);
  if (!record) throw apiError_("NOT_FOUND");

  const response = {
    ok: true,
    status: record.status,
    waitlistPosition: record.status === "候補" ? record.waitlistPosition : null,
    name: maskName_(record.name)
  };
  if (record.status === "正取") response.meetingLink = MEETING_URL;
  return response;
}

function handleCancel_(body) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const credentials = validateLookupCredentials_(body);
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(REGISTRATIONS_SHEET);
    const records = getRegistrationRecords_(ss);
    const record = records.find(function (item) {
      return item.code === credentials.code && item.email.toLowerCase() === credentials.email.toLowerCase();
    });
    if (!record) throw apiError_("NOT_FOUND");
    if (record.status === "已取消") throw apiError_("ALREADY_CANCELLED");

    const wasAdmitted = record.status === "正取";
    sheet.getRange(record.rowNumber, 3).setValue("已取消");
    let promoted = false;
    if (wasAdmitted) {
      const firstWaitlisted = records.find(function (item) { return item.status === "候補"; });
      if (firstWaitlisted) {
        sheet.getRange(firstWaitlisted.rowNumber, 3).setValue("正取");
        promoted = true;
      }
    }
    recalculateWaitlist_(sheet);
    return { ok: true, cancelled: true, promoted: promoted };
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}

function handleAdminList_(body) {
  assertAdmin_(body.password);
  const ss = getSpreadsheet_();
  const settings = getSettings_(ss);
  const records = getRegistrationRecords_(ss);
  const counts = countStatuses_(records);
  const deadline = parseDeadline_(settings.deadline);
  const open = parseBoolean_(settings.open);
  return {
    ok: true,
    headers: REGISTRATION_HEADERS.slice(),
    registrations: records.map(function (record) {
      return {
        time: record.time instanceof Date ? record.time.toISOString() : String(record.time || ""),
        code: record.code,
        status: record.status,
        name: record.name,
        email: record.email,
        phone: record.phone,
        serviceUnit: record.serviceUnit,
        speakerQuestion: record.speakerQuestion,
        waitlistPosition: record.waitlistPosition
      };
    }),
    counts: {
      total: records.length,
      admitted: counts.admitted,
      waitlist: counts.waitlist,
      cancelled: counts.cancelled,
      capacity: positiveInteger_(settings.capacity, "capacity"),
      deadline: deadline.toISOString(),
      open: open,
      isOpen: open && new Date().getTime() <= deadline.getTime()
    }
  };
}

function handleAdminSet_(body) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    assertAdmin_(body.password);
    if (typeof body.open !== "boolean") throw apiError_("INVALID", "open");
    const ss = getSpreadsheet_();
    const settingsSheet = ss.getSheetByName(SETTINGS_SHEET);
    setSetting_(settingsSheet, "open", String(body.open));
    const settings = getSettings_(ss);
    const deadline = parseDeadline_(settings.deadline);
    return {
      ok: true,
      open: body.open,
      isOpen: body.open && new Date().getTime() <= deadline.getTime()
    };
  } finally {
    try { lock.releaseLock(); } catch (ignored) {}
  }
}

function validateRegistration_(body) {
  const name = requiredText_(body.name, "name", 80);
  const email = requiredText_(body.email, "email", 254);
  const phone = requiredText_(body.phone, "phone", 10);
  const serviceUnit = requiredText_(body.serviceUnit, "serviceUnit", 120);
  const questionValue = body.speakerQuestion == null ? "" : body.speakerQuestion;
  if (typeof questionValue !== "string") throw apiError_("INVALID", "speakerQuestion");
  const speakerQuestion = questionValue.trim();
  if (speakerQuestion.length > 1000) throw apiError_("INVALID", "speakerQuestion");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError_("INVALID", "email");
  if (!/^09\d{8}$/.test(phone)) throw apiError_("INVALID", "phone");
  if (body.consent !== true) throw apiError_("INVALID", "consent");
  return { name: name, email: email, phone: phone, serviceUnit: serviceUnit, speakerQuestion: speakerQuestion };
}

function validateLookupCredentials_(body) {
  const code = requiredText_(body.code, "code", 8).toUpperCase();
  const email = requiredText_(body.email, "email", 254);
  if (!/^[A-Z0-9]{8}$/.test(code)) throw apiError_("INVALID", "code");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError_("INVALID", "email");
  return { code: code, email: email };
}

function assertRegistrationOpen_(settings) {
  const deadline = parseDeadline_(settings.deadline);
  if (!parseBoolean_(settings.open)) throw apiError_("CLOSED");
  if (new Date().getTime() > deadline.getTime()) throw apiError_("DEADLINE");
}

function assertAdmin_(password) {
  const expected = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!expected) throw apiError_("ADMIN_PASSWORD_NOT_SET");
  if (typeof password !== "string" || password !== expected) throw apiError_("UNAUTHORIZED");
}

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  let ss = null;
  if (id) ss = SpreadsheetApp.openById(id);
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss || !ss.getSheetByName(REGISTRATIONS_SHEET) || !ss.getSheetByName(SETTINGS_SHEET)) {
    throw apiError_("SETUP_REQUIRED");
  }
  return ss;
}

function getSettings_(ss) {
  const sheet = ss.getSheetByName(SETTINGS_SHEET);
  const values = sheet.getDataRange().getValues();
  const result = {};
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || "").trim();
    if (key) result[key] = values[i][1];
  }
  return result;
}

function getRegistrationRecords_(ss) {
  const sheet = ss.getSheetByName(REGISTRATIONS_SHEET);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, REGISTRATION_HEADERS.length).getValues();
  return values.map(function (row, index) {
    return {
      rowNumber: index + 2,
      time: row[0],
      code: String(row[1] || "").trim().toUpperCase(),
      status: String(row[2] || "").trim(),
      name: stripSheetText_(row[3]),
      email: stripSheetText_(row[4]),
      phone: stripStoredPhone_(row[5]),
      serviceUnit: stripSheetText_(row[6]),
      speakerQuestion: stripSheetText_(row[7]),
      waitlistPosition: row[8] === "" || row[8] == null ? null : Number(row[8])
    };
  }).filter(function (record) { return !!record.code; });
}

function findRegistration_(ss, code, email) {
  return getRegistrationRecords_(ss).find(function (record) {
    return record.code === code && record.email.toLowerCase() === email.toLowerCase();
  }) || null;
}

function recalculateWaitlist_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const values = sheet.getRange(2, 3, lastRow - 1, 7).getValues();
  let position = 0;
  const ranks = values.map(function (row) {
    if (String(row[0]) === "候補") return [++position];
    return [""];
  });
  sheet.getRange(2, 9, ranks.length, 1).setValues(ranks);
}

function countStatuses_(records) {
  return records.reduce(function (counts, record) {
    if (record.status === "正取") counts.admitted++;
    else if (record.status === "候補") counts.waitlist++;
    else if (record.status === "已取消") counts.cancelled++;
    return counts;
  }, { admitted: 0, waitlist: 0, cancelled: 0 });
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const width = headers.length;
  const firstRow = sheet.getRange(1, 1, 1, width).getValues()[0];
  const isEmpty = firstRow.every(function (value) { return value === ""; });
  if (isEmpty) {
    sheet.getRange(1, 1, 1, width).setValues([headers]);
    sheet.getRange(1, 1, 1, width).setFontWeight("bold");
  } else if (!headers.every(function (header, index) { return String(firstRow[index]) === header; })) {
    throw apiError_("SCHEMA_MISMATCH");
  }
  return sheet;
}

function seedSettings_(sheet) {
  const values = sheet.getDataRange().getValues();
  const existing = {};
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || "").trim();
    if (key) existing[key] = i + 1;
  }
  DEFAULT_SETTINGS.forEach(function (entry) {
    if (!existing[entry[0]]) sheet.appendRow(entry);
  });
}

function setSetting_(sheet, key, value) {
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function requiredText_(value, field, maxLength) {
  if (typeof value !== "string") throw apiError_("INVALID", field);
  const text = value.trim();
  if (!text || text.length > maxLength) throw apiError_("INVALID", field);
  return text;
}

function parseDeadline_(value) {
  const date = new Date(value);
  if (!value || isNaN(date.getTime())) throw apiError_("CONFIG_INVALID");
  return date;
}

function positiveInteger_(value, field) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw apiError_("CONFIG_INVALID", field);
  return number;
}

function parseBoolean_(value) {
  return value === true || String(value).trim().toLowerCase() === "true";
}

function newQueryCode_(records) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const existing = {};
  records.forEach(function (record) { existing[record.code] = true; });
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = "";
    for (let i = 0; i < 8; i++) code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    if (!existing[code]) return code;
  }
  throw apiError_("SERVER");
}

function maskName_(name) {
  const chars = Array.from(String(name || ""));
  if (chars.length <= 1) return "Ｏ";
  if (chars.length === 2) return chars[0] + "Ｏ";
  return chars[0] + "Ｏ" + chars[chars.length - 1];
}

function sheetSafeText_(value) {
  const text = String(value == null ? "" : value);
  return /^[=+@\-]/.test(text) ? "'" + text : text;
}

function stripSheetText_(value) {
  const text = String(value == null ? "" : value);
  return /^'[=+@\-]/.test(text) ? text.slice(1) : text;
}

function stripStoredPhone_(value) {
  const text = String(value == null ? "" : value);
  return text.charAt(0) === "'" ? text.slice(1) : text;
}

function apiError_(code, field) {
  const error = new Error(code);
  error.apiError = code;
  if (field) error.field = field;
  return error;
}

function jsonOutput_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

