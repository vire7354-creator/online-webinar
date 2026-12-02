const registrationForm = document.getElementById("registration-form");
const registerButton = document.getElementById("register-button");
const registrationFeedback = document.getElementById("register-feedback");
const lookupForm = document.getElementById("lookup-form");
const lookupButton = document.getElementById("lookup-button");
const lookupResult = document.getElementById("lookup-result");
const cancelConfirm = document.getElementById("cancel-confirm");
let eventInfo = null;
let pendingCancellation = null;

const validators = {
  name(value) {
    return value.trim() ? "" : "請填寫姓名。";
  },
  email(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? "" : "請輸入有效的 Email。";
  },
  phone(value) {
    return /^09\d{8}$/.test(value.trim()) ? "" : "請輸入 09 開頭的 10 碼電話。";
  },
  serviceUnit(value) {
    return value.trim() ? "" : "請填寫服務單位。";
  },
  speakerQuestion(value) {
    return value.length <= 1000 ? "" : "問題最多 1000 字。";
  },
  consent(value) {
    return value === "true" ? "" : "請先勾選個資告知同意。";
  }
};

function setFieldError(name, message) {
  const error = document.getElementById(name + "-error");
  if (error) error.textContent = message;
  const field = document.querySelector('[data-field="' + name + '"]');
  if (field) field.classList.toggle("has-error", Boolean(message));
}

function validateField(name) {
  let value;
  if (name === "consent") value = String(document.getElementById("consent").checked);
  else value = document.getElementById(name).value;
  const message = validators[name](value);
  setFieldError(name, message);
  return !message;
}

["name", "email", "phone", "serviceUnit", "speakerQuestion"].forEach(function (name) {
  const input = document.getElementById(name);
  input.addEventListener("input", function () {
    if (input.dataset.touched === "true") validateField(name);
  });
  input.addEventListener("blur", function () {
    input.dataset.touched = "true";
    validateField(name);
  });
});
document.getElementById("consent").addEventListener("change", function () { validateField("consent"); });

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "時間設定錯誤";
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false
  }).format(date);
}

function renderInfo(info) {
  eventInfo = info;
  document.getElementById("capacity-count").textContent = String(info.capacity);
  document.getElementById("admitted-count").textContent = String(info.admittedCount);
  document.getElementById("waitlist-count").textContent = String(info.waitlistCount);
  document.getElementById("deadline-value").textContent = formatDate(info.deadline);
  document.getElementById("api-version").textContent = "v" + info.apiVersion;

  const badge = document.getElementById("open-status");
  const message = document.getElementById("info-message");
  badge.className = "status-pill " + (info.isOpen ? "status-open" : "status-closed");
  badge.textContent = info.isOpen ? "開放報名" : "目前未開放";
  message.hidden = info.isOpen;
  if (!info.isOpen) {
    message.textContent = info.closedReason === "DEADLINE"
      ? "已超過報名截止時間，現在不能送出報名；仍可查詢與取消。"
      : "報名目前由管理者關閉；仍可查詢與取消。";
  }
  registerButton.disabled = !info.isOpen;
  registerButton.textContent = info.isOpen ? "送出報名" : "目前無法報名";
}

async function loadInfo() {
  try {
    const info = await apiRequest({ action: "info" });
    renderInfo(info);
  } catch (error) {
    eventInfo = null;
    document.getElementById("open-status").className = "status-pill status-closed";
    document.getElementById("open-status").textContent = "無法連線";
    document.getElementById("info-message").textContent = apiErrorMessage(error);
    document.getElementById("info-message").hidden = false;
    registerButton.disabled = true;
    registerButton.textContent = "暫時無法報名";
  }
}

registrationForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  registrationFeedback.textContent = "";
  if (!eventInfo || !eventInfo.isOpen) {
    registrationFeedback.textContent = "目前無法送出報名，請查看上方活動狀態。";
    return;
  }
  const valid = Object.keys(validators).map(validateField).every(Boolean);
  if (!valid) {
    registrationFeedback.textContent = "請修正欄位旁的提示後再送出。";
    return;
  }

  const payload = {
    action: "register",
    name: document.getElementById("name").value.trim(),
    email: document.getElementById("email").value.trim(),
    phone: document.getElementById("phone").value.trim(),
    serviceUnit: document.getElementById("serviceUnit").value.trim(),
    speakerQuestion: document.getElementById("speakerQuestion").value.trim(),
    consent: document.getElementById("consent").checked
  };

  registerButton.disabled = true;
  registerButton.textContent = "處理中…";
  try {
    const result = await apiRequest(payload);
    document.getElementById("success-code").textContent = result.code;
    if (result.status === "正取") {
      document.getElementById("success-title").textContent = "報名完成，取得正取名額";
      document.getElementById("success-detail").textContent = "請保存查詢碼；會議連結需在查詢時確認正取狀態後取得。";
    } else {
      document.getElementById("success-title").textContent = "已加入候補名單";
      document.getElementById("success-detail").textContent = "目前是候補第 " + result.waitlistPosition + " 位。若遞補成正取，之後查詢即可查看會議連結。";
    }
    document.getElementById("register-success").hidden = false;
    registrationFeedback.textContent = "";
    registrationForm.reset();
    document.querySelectorAll(".field").forEach(function (field) { field.classList.remove("has-error"); });
    document.querySelectorAll(".field-error").forEach(function (field) { field.textContent = ""; });
    await loadInfo();
  } catch (error) {
    registrationFeedback.textContent = apiErrorMessage(error);
    if (error.field && validators[error.field]) validateField(error.field);
    await loadInfo();
  } finally {
    registerButton.disabled = !eventInfo || !eventInfo.isOpen;
    registerButton.textContent = eventInfo && eventInfo.isOpen ? "送出報名" : "目前無法報名";
  }
});

document.getElementById("copy-code").addEventListener("click", async function () {
  const code = document.getElementById("success-code").textContent;
  const button = this;
  try {
    await navigator.clipboard.writeText(code);
    button.textContent = "已複製";
  } catch (error) {
    button.textContent = "請手動複製";
  }
  window.setTimeout(function () { button.textContent = "複製"; }, 1800);
});

function addResultLine(parent, label, value) {
  const line = document.createElement("p");
  const key = document.createElement("strong");
  key.textContent = label + "：";
  line.append(key, document.createTextNode(value));
  parent.appendChild(line);
}

function renderLookup(result) {
  lookupResult.replaceChildren();
  lookupResult.hidden = false;
  const title = document.createElement("h3");
  title.textContent = "查詢結果";
  lookupResult.appendChild(title);
  addResultLine(lookupResult, "姓名", result.name);
  addResultLine(lookupResult, "狀態", result.status);
  if (result.status === "候補") addResultLine(lookupResult, "候補順位", "第 " + result.waitlistPosition + " 位");
  if (result.status === "已取消") addResultLine(lookupResult, "說明", "這筆報名已取消，沒有會議連結。");

  if (result.status === "正取" && result.meetingLink) {
    const linkBox = document.createElement("div");
    linkBox.className = "meeting-link-box";
    const label = document.createElement("strong");
    label.textContent = "你的會議連結";
    const anchor = document.createElement("a");
    try {
      const url = new URL(result.meetingLink);
      if (url.protocol !== "https:") throw new Error("Only HTTPS links are allowed");
      anchor.href = url.toString();
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = "開啟線上講座會議 ↗";
      linkBox.append(label, anchor);
      lookupResult.appendChild(linkBox);
    } catch (error) {
      addResultLine(lookupResult, "會議連結", "連結格式有誤，請聯絡管理者。");
    }
  } else if (result.status === "候補") {
    addResultLine(lookupResult, "會議連結", "候補者目前沒有會議連結；遞補後可再查詢。");
  }

  pendingCancellation = result.status === "正取" || result.status === "候補"
    ? { code: document.getElementById("lookup-code").value.trim().toUpperCase(), email: document.getElementById("lookup-email").value.trim() }
    : null;
  cancelConfirm.hidden = !pendingCancellation;
}

lookupForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  document.getElementById("lookup-code-error").textContent = "";
  document.getElementById("lookup-email-error").textContent = "";
  const code = document.getElementById("lookup-code").value.trim().toUpperCase();
  const email = document.getElementById("lookup-email").value.trim();
  if (!/^[A-Z0-9]{8}$/.test(code)) {
    document.getElementById("lookup-code-error").textContent = "請輸入 8 碼英數字查詢碼。";
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    document.getElementById("lookup-email-error").textContent = "請輸入有效的 Email。";
    return;
  }
  lookupButton.disabled = true;
  lookupButton.textContent = "查詢中…";
  lookupResult.hidden = true;
  cancelConfirm.hidden = true;
  try {
    const result = await apiRequest({ action: "lookup", code: code, email: email });
    renderLookup(result);
  } catch (error) {
    lookupResult.replaceChildren();
    lookupResult.hidden = false;
    const message = document.createElement("p");
    message.className = "result-error";
    message.textContent = apiErrorMessage(error);
    lookupResult.appendChild(message);
  } finally {
    lookupButton.disabled = false;
    lookupButton.textContent = "查詢報名";
  }
});

document.getElementById("cancel-no").addEventListener("click", function () {
  cancelConfirm.hidden = true;
});

document.getElementById("cancel-yes").addEventListener("click", async function () {
  if (!pendingCancellation) return;
  const button = this;
  button.disabled = true;
  button.textContent = "處理中…";
  try {
    const result = await apiRequest({ action: "cancel", code: pendingCancellation.code, email: pendingCancellation.email });
    cancelConfirm.hidden = true;
    const lookup = await apiRequest({ action: "lookup", code: pendingCancellation.code, email: pendingCancellation.email });
    renderLookup(lookup);
    const notice = document.createElement("p");
    notice.className = "cancel-notice";
    notice.textContent = result.promoted ? "報名已取消，候補第一位已遞補成正取。" : "報名已取消。";
    lookupResult.appendChild(notice);
    pendingCancellation = null;
    await loadInfo();
  } catch (error) {
    const notice = document.createElement("p");
    notice.className = "result-error";
    notice.textContent = apiErrorMessage(error);
    lookupResult.appendChild(notice);
  } finally {
    button.disabled = false;
    button.textContent = "確認取消";
  }
});

document.getElementById("lookup-code").addEventListener("input", function () {
  this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
});

loadInfo();

