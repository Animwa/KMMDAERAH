const TOKEN_TTL_SECONDS = 3600;
const MAX_LOGIN_ATTEMPTS = 3;
const LOCKOUT_SECONDS = 900;
const MAX_REQUEST_LENGTH = 20000;

const SHEET_SCHEMAS = {
  Pengurus: ["ID", "Nama", "Dapukan", "Desa", "Kelompok"],
  Tupoksi: ["ID", "Dapukan", "Tupoksi"],
  Agenda: ["ID", "Kegiatan", "Tanggal", "WaktuTempat", "Keterangan"],
  Piket: ["ID", "Bulan", "NamaPetugas", "CatatanTugas"],
  TupoksiPiket: ["ID", "JudulBagian", "IsiTupoksi"],
  Panitia: ["ID", "NamaKegiatan", "DaftarPanitia", "Keterangan"],
  Monitoring: ["ID", "Kegiatan", "Link"]
};

const FIELD_RULES = {
  Pengurus: {
    Nama: { required: true, maxLength: 120 },
    Dapukan: { required: true, maxLength: 120 },
    Desa: { required: true, maxLength: 120 },
    Kelompok: { required: true, maxLength: 120 }
  },
  Tupoksi: {
    Dapukan: { required: true, maxLength: 120 },
    Tupoksi: { required: true, maxLength: 5000 }
  },
  Agenda: {
    Kegiatan: { required: true, maxLength: 160 },
    Tanggal: { required: true, maxLength: 10, type: "date" },
    WaktuTempat: { required: false, maxLength: 200 },
    Keterangan: { required: false, maxLength: 2000 }
  },
  Piket: {
    Bulan: { required: true, maxLength: 80 },
    NamaPetugas: { required: true, maxLength: 5000 },
    CatatanTugas: { required: false, maxLength: 3000 }
  },
  TupoksiPiket: {
    JudulBagian: { required: true, maxLength: 160 },
    IsiTupoksi: { required: true, maxLength: 5000 }
  },
  Panitia: {
    NamaKegiatan: { required: true, maxLength: 160 },
    DaftarPanitia: { required: true, maxLength: 5000 },
    Keterangan: { required: false, maxLength: 1000 }
  },
  Monitoring: {
    Kegiatan: { required: true, maxLength: 160 },
    Link: { required: true, maxLength: 2048, type: "url" }
  }
};

function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEET_SCHEMAS).forEach(function (sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) sheet = ss.insertSheet(sheetName);
    if (sheet.getLastRow() === 0) {
      const headers = SHEET_SCHEMAS[sheetName];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight("bold")
        .setBackground("#153f63")
        .setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }
  });
  console.log("Sheet yang belum ada telah disiapkan. Data pada sheet yang sudah ada tidak diubah.");
}

function setupAdminPin() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt(
    "Atur PIN Admin",
    "Masukkan PIN baru minimal 8 karakter. PIN hanya disimpan sebagai hash di Script Properties.",
    ui.ButtonSet.OK_CANCEL
  );
  if (result.getSelectedButton() !== ui.Button.OK) return;
  gantiPinAdmin(result.getResponseText());
  console.log("PIN Admin berhasil disimpan sebagai hash di Script Properties.");
}

function gantiPinAdmin(newPin) {
  if (typeof newPin !== "string") throw new Error("PIN harus berupa teks.");
  const cleanPin = newPin.trim();
  if (cleanPin.length < 8 || cleanPin.length > 128 || /[\u0000-\u001f\u007f]/.test(cleanPin)) {
    throw new Error("PIN Admin harus terdiri dari 8–128 karakter yang valid.");
  }
  const salt = Utilities.getUuid();
  const pinHash = hashWithSalt(cleanPin, salt);
  PropertiesService.getScriptProperties().setProperties({
    ADMIN_PIN_SALT: salt,
    ADMIN_PIN_HASH: pinHash
  });
  CacheService.getScriptCache().remove("login_fail_count");
}

function verifyAdminPin(inputPin) {
  const properties = PropertiesService.getScriptProperties();
  const salt = properties.getProperty("ADMIN_PIN_SALT");
  const expectedHash = properties.getProperty("ADMIN_PIN_HASH");
  if (!salt || !expectedHash || typeof inputPin !== "string") return false;
  return constantTimeEquals(hashWithSalt(inputPin.trim(), salt), expectedHash);
}

function hashWithSalt(value, salt) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ":" + value,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64Encode(digest);
}

function constantTimeEquals(first, second) {
  if (typeof first !== "string" || typeof second !== "string") return false;
  let difference = first.length ^ second.length;
  const length = Math.max(first.length, second.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (first.charCodeAt(index) || 0) ^ (second.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function resetBlokirLoginAdmin() {
  CacheService.getScriptCache().remove("login_fail_count");
  console.log("Counter login admin direset.");
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function sanitizeCellValue(value) {
  const text = String(value == null ? "" : value).trim();
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return false;
  const match = value.match(/^https?:\/\/([^/?#]+)(?:[/?#][^\s]*)?$/i);
  if (!match) return false;
  const authority = match[1];
  if (authority.indexOf("@") !== -1 || authority.indexOf("\\") !== -1) return false;

  let hostname = authority;
  const portMatch = authority.match(/:(\d+)$/);
  if (portMatch) {
    const port = Number(portMatch[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
    hostname = authority.slice(0, -portMatch[0].length);
  }
  if (/^\[[0-9a-f:.]+\]$/i.test(hostname)) return true;
  if (hostname.length > 253 || hostname.indexOf(":") !== -1) return false;
  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  return labels.every(function (label) {
    return label.length > 0 && label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label);
  });
}

function getSheetData(sheetName) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2 || sheet.getLastColumn() < 1) return [];

  const values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  const headers = values[0].map(function (header) { return String(header || "").trim(); });
  const publicColumns = SHEET_SCHEMAS[sheetName].filter(function (header) {
    return headers.indexOf(header) !== -1;
  });

  return values.slice(1).filter(function (row) {
    return row.some(function (cell) { return cell !== "" && cell !== null; });
  }).map(function (row) {
    const record = {};
    publicColumns.forEach(function (header) {
      const columnIndex = headers.indexOf(header);
      const value = row[columnIndex];
      record[header] = value instanceof Date
        ? Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd")
        : value;
    });
    return record;
  });
}

function doGet() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const data = {};
    const dataKeys = {
      Pengurus: "pengurus",
      Tupoksi: "tupoksi",
      Agenda: "agenda",
      Piket: "piket",
      TupoksiPiket: "tupoksiPiket",
      Panitia: "panitia",
      Monitoring: "monitoring"
    };
    Object.keys(dataKeys).forEach(function (sheetName) {
      if (!ss.getSheetByName(sheetName)) throw new Error("Sheet database belum lengkap.");
      data[dataKeys[sheetName]] = getSheetData(sheetName);
    });
    return jsonResponse({ status: "success", data: data });
  } catch (error) {
    console.error("Gagal memuat data publik:", error);
    return jsonResponse({ status: "error", message: "Data belum dapat dimuat. Periksa konfigurasi database." });
  }
}

function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeRecord(sheetName, record, headers, partial) {
  if (!isPlainRecord(record)) return { ok: false, message: "Format data tidak valid." };
  const rules = FIELD_RULES[sheetName];
  const normalized = {};
  const suppliedKeys = Object.keys(record);

  for (let index = 0; index < suppliedKeys.length; index += 1) {
    const key = suppliedKeys[index];
    if (!Object.prototype.hasOwnProperty.call(rules, key) || headers.indexOf(key) === -1) continue;
    const value = record[key];
    const rule = rules[key];
    if (typeof value !== "string") return { ok: false, message: "Setiap nilai harus berupa teks yang valid." };
    const cleanValue = value.trim();
    if (cleanValue.length > rule.maxLength ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(cleanValue)) {
      return { ok: false, message: "Ada isian yang melampaui batas atau berisi karakter tidak valid." };
    }
    if (rule.required && cleanValue.length === 0) {
      return { ok: false, message: "Lengkapi semua isian wajib." };
    }
    if (cleanValue && rule.type === "date" && !isValidDate(cleanValue)) {
      return { ok: false, message: "Format tanggal harus valid." };
    }
    if (cleanValue && rule.type === "url" && !isValidHttpUrl(cleanValue)) {
      return { ok: false, message: "Link harus berupa URL http:// atau https:// yang valid." };
    }
    normalized[key] = cleanValue;
  }

  if (!partial) {
    const requiredFields = Object.keys(rules).filter(function (key) { return rules[key].required; });
    for (let index = 0; index < requiredFields.length; index += 1) {
      const key = requiredFields[index];
      if (headers.indexOf(key) === -1) {
        return { ok: false, message: "Header sheet belum sesuai dengan struktur aplikasi." };
      }
      if (!Object.prototype.hasOwnProperty.call(normalized, key) || normalized[key] === "") {
        return { ok: false, message: "Lengkapi semua isian wajib." };
      }
    }
  }
  if (Object.keys(normalized).length === 0) {
    return { ok: false, message: "Tidak ada kolom yang dapat diperbarui." };
  }
  return { ok: true, record: normalized };
}

function unauthorizedResponse() {
  return jsonResponse({
    status: "error",
    code: "UNAUTHORIZED",
    message: "Sesi admin berakhir. Silakan masuk kembali."
  });
}

function failLogin(cache, attemptKey, failCount) {
  cache.put(attemptKey, String(failCount + 1), LOCKOUT_SECONDS);
  return jsonResponse({ status: "error", message: "PIN tidak valid atau percobaan login dibatasi." });
}

function doPost(event) {
  const lock = LockService.getScriptLock();
  let lockAcquired = false;
  try {
    if (!event || !event.postData || typeof event.postData.contents !== "string" ||
        event.postData.contents.length > MAX_REQUEST_LENGTH) {
      return jsonResponse({ status: "error", message: "Permintaan tidak valid." });
    }

    let body;
    try {
      body = JSON.parse(event.postData.contents);
    } catch (error) {
      return jsonResponse({ status: "error", message: "Format permintaan tidak valid." });
    }
    if (!isPlainRecord(body) || typeof body.action !== "string") {
      return jsonResponse({ status: "error", message: "Permintaan tidak valid." });
    }

    const cache = CacheService.getScriptCache();
    if (body.action === "login") {
      const attemptKey = "login_fail_count";
      const failCount = parseInt(cache.get(attemptKey) || "0", 10);
      if (failCount >= MAX_LOGIN_ATTEMPTS) {
        return jsonResponse({ status: "error", message: "Terlalu banyak percobaan gagal. Coba kembali dalam 15 menit." });
      }
      if (typeof body.pin !== "string" || body.pin.length > 128 || !verifyAdminPin(body.pin)) {
        return failLogin(cache, attemptKey, failCount);
      }
      cache.remove(attemptKey);
      const token = Utilities.getUuid() + "-" + Utilities.getUuid();
      cache.put("session_" + token, "active", TOKEN_TTL_SECONDS);
      return jsonResponse({ status: "success", token: token, message: "Login berhasil." });
    }

    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (token.length > 80 || !/^[a-f0-9-]{60,80}$/i.test(token) ||
        cache.get("session_" + token) !== "active") {
      return unauthorizedResponse();
    }
    if (body.action === "logout") {
      cache.remove("session_" + token);
      return jsonResponse({ status: "success", message: "Sesi admin diakhiri." });
    }
    if (!["create", "update", "delete"].includes(body.action)) {
      return jsonResponse({ status: "error", message: "Aksi tidak dikenali." });
    }

    const sheetName = typeof body.sheet === "string" ? body.sheet : "";
    if (!Object.prototype.hasOwnProperty.call(SHEET_SCHEMAS, sheetName)) {
      return jsonResponse({ status: "error", message: "Target sheet tidak valid." });
    }
    cache.put("session_" + token, "active", TOKEN_TTL_SECONDS);
    lock.waitLock(10000);
    lockAcquired = true;

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
    if (!sheet || sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) {
      return jsonResponse({ status: "error", message: "Sheet belum memiliki header. Jalankan setup database." });
    }
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    const rows = sheet.getRange(1, 1, lastRow, lastColumn).getValues();
    const headers = rows[0].map(function (header) { return String(header || "").trim(); });
    const idColumn = headers.indexOf("ID");
    if (idColumn === -1) return jsonResponse({ status: "error", message: "Kolom ID tidak ditemukan pada sheet." });

    if (body.action === "create") {
      const result = normalizeRecord(sheetName, body.record, headers, false);
      if (!result.ok) return jsonResponse({ status: "error", message: result.message });
      const id = "KMM-" + Utilities.getUuid();
      const newRow = headers.map(function (header) {
        if (header === "ID") return id;
        if (!Object.prototype.hasOwnProperty.call(FIELD_RULES[sheetName], header)) return "";
        return Object.prototype.hasOwnProperty.call(result.record, header)
          ? sanitizeCellValue(result.record[header])
          : "";
      });
      sheet.appendRow(newRow);
      return jsonResponse({ status: "success", message: "Data berhasil ditambahkan.", id: id });
    }

    if (typeof body.id !== "string" || !body.id.trim() || body.id.length > 100) {
      return jsonResponse({ status: "error", message: "ID data tidak valid." });
    }
    const targetId = body.id.trim();
    const rowIndex = rows.findIndex(function (row, index) {
      return index > 0 && String(row[idColumn]) === targetId;
    });
    if (rowIndex === -1) return jsonResponse({ status: "error", message: "ID data tidak ditemukan." });

    if (body.action === "delete") {
      sheet.deleteRow(rowIndex + 1);
      return jsonResponse({ status: "success", message: "Data berhasil dihapus." });
    }

    const result = normalizeRecord(sheetName, body.record, headers, true);
    if (!result.ok) return jsonResponse({ status: "error", message: result.message });
    Object.keys(result.record).forEach(function (header) {
      const columnIndex = headers.indexOf(header);
      if (columnIndex !== -1 && header !== "ID") {
        sheet.getRange(rowIndex + 1, columnIndex + 1).setValue(sanitizeCellValue(result.record[header]));
      }
    });
    return jsonResponse({ status: "success", message: "Data berhasil diperbarui." });
  } catch (error) {
    console.error("doPost gagal:", error);
    return jsonResponse({ status: "error", message: "Operasi belum dapat diproses. Silakan coba kembali." });
  } finally {
    if (lockAcquired && lock.hasLock()) lock.releaseLock();
  }
}
