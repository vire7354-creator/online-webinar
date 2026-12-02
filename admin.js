const ADMIN_SESSION_KEY = "onlineWebinarAdminPassword";
const loginForm = document.getElementById("login-form");
const loginPanel = document.getElementById("login-panel");
const adminContent = document.getElementById("admin-content");
const loginFeedback = document.getElementById("login-feedback");
const adminFeedback = document.getElementById("admin-feedback");
let adminData = null;

function textCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value == null || value === "" ? "—" : String(value);
  row.appendChild(cell);
}

function dateCell(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).format(date);
}

function renderRows() {
  const query = document.getElementById("search-input").value.trim().toLowerCase();
  const allRows = adminData ? adminData.registrations : [];
  const rows = allRows.filter(function (item) {
    return [item.time, item.code, item.status, item.name, item.email, item.phone, item.serviceUnit, item.speakerQuestion, item.waitlistPosition]
      .join(" ").toLowerCase().includes(query);
  });
  const body = document.getElementById("registration-rows");
  body.replaceChildren();
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 9;
    cell.className = "empty-row";
    cell.textContent = allRows.length ? "沒有符合搜尋條件的資料。" : "目前沒有報名資料。";
    row.appendChild(cell);
    body.appendChild(row);
  } else {
    rows.forEach(function (item) {
      const row = document.createElement("tr");
      textCell(row, dateCell(item.time));
      textCell(row, item.code);
      const status = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = "table-status status-" + (item.status === "正取" ? "admitted" : item.status === "候補" ? "waitlist" : "cancelled");
      badge.textContent = item.status;
      status.appendChild(badge);
      row.appendChild(status);
      textCell(row, item.name);
      textCell(row, item.email);
      textCell(row, item.phone);
      textCell(row, item.serviceUnit);
      textCell(row, item.speakerQuestion);
      textCell(row, item.waitlistPosition);
      body.appendChild(row);
    });
  }
  document.getElementById("table-count").textContent = "顯示 " + rows.length + " / " + allRows.length + " 筆資料";
}

function renderAdmin(data, info) {
  adminData = data;
  const counts = data.counts;
  document.getElementById("admin-admitted").textContent = counts.admitted;
  document.getElementById("admin-waitlist").textContent = counts.waitlist;
  document.getElementById("admin-cancelled").textContent = counts.cancelled;
  document.getElementById("admin-capacity").textContent = counts.admitted + " / " + counts.capacity;
  document.getElementById("api-version").textContent = "v" + info.apiVersion;

  const openDetail = document.getElementById("admin-open-detail");
  const toggle = document.getElementById("toggle-open");
  const configuredOpen = counts.open;
  const actuallyOpen = info.isOpen;
  const current = actuallyOpen ? "可報名" : (info.closedReason === "DEADLINE" ? "已截止" : "停止報名");
  openDetail.textContent = "設定：" + (configuredOpen ? "開啟" : "關閉") + " · 目前狀態：" + current + " · 截止：" + dateCell(counts.deadline);
  toggle.textContent = configuredOpen ? "關閉報名" : "開放報名";
  toggle.dataset.nextOpen = String(!configuredOpen);
  toggle.disabled = false;
  document.getElementById("admin-status").className = "status-pill status-open";
  document.getElementById("admin-status").textContent = "已登入";
  loginPanel.hidden = true;
  adminContent.hidden = false;
  renderRows();
}

async function loadAdmin(password, retainPassword) {
  const data = await apiRequest({ action: "adminList", password: password });
  const info = await apiRequest({ action: "info" });
  renderAdmin(data, info);
  if (retainPassword) sessionStorage.setItem(ADMIN_SESSION_KEY, password);
  loginFeedback.textContent = "";
  adminFeedback.textContent = "";
}

loginForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  const passwordInput = document.getElementById("admin-password");
  const password = passwordInput.value;
  const button = document.getElementById("login-button");
  button.disabled = true;
  button.textContent = "驗證中…";
  loginFeedback.textContent = "";
  try {
    await loadAdmin(password, true);
    passwordInput.value = "";
  } catch (error) {
    loginFeedback.textContent = apiErrorMessage(error);
    if (error.code === "UNAUTHORIZED" || error.code === "ADMIN_PASSWORD_NOT_SET") {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } finally {
    button.disabled = false;
    button.textContent = "登入並載入名單";
  }
});

document.getElementById("search-input").addEventListener("input", renderRows);

document.getElementById("toggle-open").addEventListener("click", async function () {
  const password = sessionStorage.getItem(ADMIN_SESSION_KEY);
  if (!password) {
    adminFeedback.textContent = "登入狀態已失效，請重新登入。";
    loginPanel.hidden = false;
    adminContent.hidden = true;
    return;
  }
  const button = this;
  const nextOpen = button.dataset.nextOpen === "true";
  button.disabled = true;
  button.textContent = "更新中…";
  adminFeedback.textContent = "";
  try {
    await apiRequest({ action: "adminSet", password: password, open: nextOpen });
    await loadAdmin(password, false);
    adminFeedback.textContent = nextOpen ? "已開放報名。" : "已關閉報名。";
  } catch (error) {
    adminFeedback.textContent = apiErrorMessage(error);
    if (error.code === "UNAUTHORIZED" || error.code === "ADMIN_PASSWORD_NOT_SET") {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      loginPanel.hidden = false;
      adminContent.hidden = true;
    }
  } finally {
    button.disabled = false;
  }
});

function csvEscape(value) {
  let text = value == null ? "" : String(value);
  if (/^\s*[=+@\-]/.test(text)) text = "'" + text;
  return "\"" + text.replace(/"/g, "\"\"") + "\"";
}

document.getElementById("export-csv").addEventListener("click", function () {
  if (!adminData) return;
  const header = ["時間", "查詢碼", "狀態", "姓名", "Email", "電話", "服務單位", "想問講者的問題", "候補順位"];
  const rows = [header].concat(adminData.registrations.map(function (item) {
    return [dateCell(item.time), item.code, item.status, item.name, item.email, item.phone, item.serviceUnit, item.speakerQuestion, item.waitlistPosition];
  }));
  const csv = "\uFEFF" + rows.map(function (row) { return row.map(csvEscape).join(","); }).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "online-webinar-registrations.csv";
  anchor.click();
  URL.revokeObjectURL(url);
});

document.getElementById("logout-button").addEventListener("click", function () {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  adminData = null;
  adminContent.hidden = true;
  loginPanel.hidden = false;
  document.getElementById("admin-status").className = "status-pill status-closed";
  document.getElementById("admin-status").textContent = "尚未登入";
  adminFeedback.textContent = "已登出。";
});

const savedPassword = sessionStorage.getItem(ADMIN_SESSION_KEY);
if (savedPassword) {
  document.getElementById("login-button").disabled = true;
  document.getElementById("login-button").textContent = "載入中…";
  loadAdmin(savedPassword, false).catch(function (error) {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    loginFeedback.textContent = apiErrorMessage(error);
  }).finally(function () {
    document.getElementById("login-button").disabled = false;
    document.getElementById("login-button").textContent = "登入並載入名單";
  });
}

