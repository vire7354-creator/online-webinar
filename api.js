const API_ERRORS = {
  INVALID: "資料格式不正確，請檢查欄位後再試一次。",
  CLOSED: "目前已停止報名。",
  DEADLINE: "報名截止時間已過。",
  DUPLICATE: "這個 Email 已有有效報名；取消後才能重新報名。",
  NOT_FOUND: "查無符合的報名資料，請確認查詢碼和 Email。",
  ALREADY_CANCELLED: "這筆報名已經取消。",
  UNAUTHORIZED: "後台密碼不正確。",
  ADMIN_PASSWORD_NOT_SET: "後台尚未設定密碼，請聯絡管理者。",
  SETUP_REQUIRED: "後端資料表尚未初始化，請聯絡管理者。",
  SCHEMA_MISMATCH: "試算表標題列與系統欄位不符，請聯絡管理者。",
  CONFIG_INVALID: "後端設定有誤，請聯絡管理者。",
  API_URL_NOT_SET: "請先在 config.js 填入 Apps Script 網頁應用程式 /exec 網址。",
  NETWORK: "目前無法連線到報名服務，請稍後再試。",
  SERVER: "系統暫時發生錯誤，請稍後再試。"
};

const API_FIELDS = {
  name: "姓名",
  email: "Email",
  phone: "電話",
  serviceUnit: "服務單位",
  speakerQuestion: "想問講者的問題",
  consent: "個資告知同意",
  code: "查詢碼",
  password: "後台密碼",
  open: "報名開關",
  action: "操作"
};

async function apiRequest(data) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(String(API_URL || ""))) {
    throw apiException("API_URL_NOT_SET");
  }

  let response;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      body: JSON.stringify(data)
    });
  } catch (error) {
    throw apiException("NETWORK");
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw apiException("SERVER");
  }
  if (!response.ok || !result || result.ok !== true) {
    const code = result && result.error ? result.error : "SERVER";
    const failure = apiException(code);
    if (result && result.field) failure.field = result.field;
    throw failure;
  }
  return result;
}

function apiException(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function apiErrorMessage(error) {
  const code = error && error.code ? error.code : "SERVER";
  let message = API_ERRORS[code] || API_ERRORS.SERVER;
  if (error && error.field && API_FIELDS[error.field]) {
    message += "（請檢查「" + API_FIELDS[error.field] + "」欄位。）";
  }
  return message;
}

