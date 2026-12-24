/**
 * Aplikasi Pembayaran Bulanan Sewa Kamar Kos
 * Backend Google Apps Script + Database Google Sheets + Penyimpanan Foto Google Drive
 */

const SHEET_PENGATURAN = 'Pengaturan';
const SHEET_KAMAR = 'Kamar';
const SHEET_TAGIHAN = 'Tagihan';

const DEFAULT_SETTINGS = {
  nama_kos: 'Kos Sejahtera',
  tarif_kwh: 1500,
  biaya_air_default: 50000,
  biaya_sampah_default: 25000,
  biaya_banjar_default: 25000,
  folder_foto_id: '',
  pin_owner: '1234',
  info_rekening: 'BCA 1234567890 a.n. Pemilik Kos'
};

const HEADERS_PENGATURAN = ['Kunci', 'Nilai', 'Keterangan'];

const HEADERS_KAMAR = [
  'id_kamar',
  'nama_kamar',
  'nama_penyewa',
  'no_wa',
  'biaya_sewa',
  'biaya_air',
  'biaya_sampah',
  'biaya_banjar',
  'kwh_awal_terakhir',
  'pin_penyewa',
  'status_kamar'
];

const HEADERS_TAGIHAN = [
  'id_tagihan',
  'periode',
  'id_kamar',
  'nama_kamar',
  'nama_penyewa',
  'biaya_sewa',
  'biaya_air',
  'biaya_sampah',
  'biaya_banjar',
  'kwh_awal',
  'kwh_akhir',
  'kwh_terpakai',
  'tarif_kwh',
  'biaya_listrik',
  'total_tagihan',
  'foto_kwh_url',
  'foto_bukti_url',
  'tanggal_bayar',
  'status_pembayaran',
  'catatan'
];

// ============================================================================
// MENU SPREADSHEET & WEB APP ENTRYPOINT
// ============================================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Aplikasi Kos')
    .addItem('Inisialisasi / Periksa Database Sheet', 'setupDatabaseMenu')
    .addItem('Buat Folder Foto Drive', 'initPhotoFolderMenu')
    .addSeparator()
    .addItem('Aktifkan Tagihan Otomatis (Tgl 1)', 'enableAutoMonthlyTriggerMenu')
    .addItem('Nonaktifkan Tagihan Otomatis', 'disableAutoMonthlyTriggerMenu')
    .addToUi();
}

function setupDatabaseMenu() {
  setupDatabase();
  SpreadsheetApp.getUi().alert(
    'Database sheet berhasil diinisialisasi! Tab Pengaturan, Kamar, dan Tagihan siap digunakan.'
  );
}

function initPhotoFolderMenu() {
  const settings = getSettingsMap_();
  const folderId = getOrCreatePhotoFolder_(settings.folder_foto_id);
  SpreadsheetApp.getUi().alert('Folder foto Google Drive siap. Folder ID: ' + folderId);
}

function enableAutoMonthlyTriggerMenu() {
  ensureDatabase_();
  const msg = configureAutoMonthlyTrigger_(true, 1);
  SpreadsheetApp.getUi().alert(msg);
}

function disableAutoMonthlyTriggerMenu() {
  ensureDatabase_();
  const msg = configureAutoMonthlyTrigger_(false, 1);
  SpreadsheetApp.getUi().alert(msg);
}

function doGet(e) {
  if (e && e.parameter && e.parameter.action) {
    try {
      const action = String(e.parameter.action).trim();
      if (action === 'ping') {
        return jsonResponse_({ ok: true, message: 'API Aplikasi Kos aktif' });
      }
      if (action === 'getInitialPublicData') {
        return jsonResponse_({ ok: true, data: getInitialPublicData() });
      }
      return jsonResponse_({ ok: false, error: 'Action GET tidak dikenal.' });
    } catch (err) {
      return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
    }
  }

  ensureDatabase_();
  const settings = getSettingsMap_();
  const template = HtmlService.createTemplateFromFile('index');
  template.appName = settings.nama_kos || 'Aplikasi Pembayaran Kos';

  return template
    .evaluate()
    .setTitle((settings.nama_kos || 'Kos') + ' - Pembayaran Bulanan')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();
    const args = Array.isArray(body.args) ? body.args : [];
    const data = dispatchApiAction_(action, args);
    return jsonResponse_({ ok: true, data: data });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function dispatchApiAction_(action, args) {
  const handlers = {
    getInitialPublicData: function () { return getInitialPublicData(); },
    getTenantBills: function (a) { return getTenantBills(a[0], a[1]); },
    submitTenantPayment: function (a) { return submitTenantPayment(a[0]); },
    verifyOwnerPin: function (a) { return verifyOwnerPin(a[0]); },
    saveSettings: function (a) { return saveSettings(a[0], a[1]); },
    saveRoom: function (a) { return saveRoom(a[0], a[1]); },
    deleteRoom: function (a) { return deleteRoom(a[0], a[1]); },
    generateMonthlyBills: function (a) { return generateMonthlyBills(a[0], a[1], a[2]); },
    setAutoMonthlyTrigger: function (a) { return setAutoMonthlyTrigger(a[0], a[1], a[2]); },
    saveSingleBill: function (a) { return saveSingleBill(a[0], a[1]); },
    updateBillStatus: function (a) { return updateBillStatus(a[0], a[1], a[2], a[3]); },
    deleteBill: function (a) { return deleteBill(a[0], a[1]); },
    getDriveImageDataUrl: function (a) { return getDriveImageDataUrl(a[0], a[1]); }
  };

  if (!Object.prototype.hasOwnProperty.call(handlers, action)) {
    throw new Error('Action API tidak valid: ' + action);
  }
  return handlers[action](args);
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ============================================================================
// INISIALISASI DATABASE GOOGLE SHEETS
// ============================================================================

function setupDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Sheet Pengaturan
  let sheetPengaturan = ss.getSheetByName(SHEET_PENGATURAN);
  if (!sheetPengaturan) {
    sheetPengaturan = ss.insertSheet(SHEET_PENGATURAN);
    styleHeader_(sheetPengaturan, HEADERS_PENGATURAN, '#1e3a8a');
    const rows = [
      ['nama_kos', DEFAULT_SETTINGS.nama_kos, 'Nama properti kos yang tampil di aplikasi'],
      ['tarif_kwh', DEFAULT_SETTINGS.tarif_kwh, 'Tarif listrik per KWH (Rp)'],
      ['biaya_air_default', DEFAULT_SETTINGS.biaya_air_default, 'Biaya air default per bulan (Rp)'],
      ['biaya_sampah_default', DEFAULT_SETTINGS.biaya_sampah_default, 'Iuran sampah default per bulan (Rp)'],
      ['biaya_banjar_default', DEFAULT_SETTINGS.biaya_banjar_default, 'Iuran keamanan/banjar default per bulan (Rp)'],
      ['folder_foto_id', DEFAULT_SETTINGS.folder_foto_id, 'ID folder Google Drive untuk menyimpan foto KWH meter'],
      ['pin_owner', DEFAULT_SETTINGS.pin_owner, 'PIN akses menu Owner/Admin'],
      ['info_rekening', DEFAULT_SETTINGS.info_rekening, 'Info rekening / QRIS untuk pembayaran penyewa']
    ];
    sheetPengaturan.getRange(2, 2, rows.length, 1).setNumberFormat('@');
    sheetPengaturan.getRange(2, 1, rows.length, 3).setValues(rows);
    sheetPengaturan.autoResizeColumns(1, 3);
  }

  // 2. Sheet Kamar
  let sheetKamar = ss.getSheetByName(SHEET_KAMAR);
  if (!sheetKamar) {
    sheetKamar = ss.insertSheet(SHEET_KAMAR);
    styleHeader_(sheetKamar, HEADERS_KAMAR, '#0f766e');
    const sampleRooms = [
      ['K01', 'Kamar 01', 'Budi Santoso', '081234567890', 1200000, 50000, 25000, 25000, 1250, '1111', 'Terisi'],
      ['K02', 'Kamar 02', 'Siti Aminah', '081298765432', 1350000, 50000, 25000, 25000, 2410, '2222', 'Terisi']
    ];
    sheetKamar.getRange(2, 4, sampleRooms.length, 1).setNumberFormat('@');
    sheetKamar.getRange(2, 10, sampleRooms.length, 1).setNumberFormat('@');
    sheetKamar.getRange(2, 1, sampleRooms.length, HEADERS_KAMAR.length).setValues(sampleRooms);
    sheetKamar.getRange(2, 5, sampleRooms.length, 4).setNumberFormat('#,##0');
    sheetKamar.autoResizeColumns(1, HEADERS_KAMAR.length);
  }

  // 3. Sheet Tagihan
  let sheetTagihan = ss.getSheetByName(SHEET_TAGIHAN);
  if (!sheetTagihan) {
    sheetTagihan = ss.insertSheet(SHEET_TAGIHAN);
    styleHeader_(sheetTagihan, HEADERS_TAGIHAN, '#334155');
    sheetTagihan.setColumnWidth(1, 160);
    sheetTagihan.setColumnWidth(16, 220);
    sheetTagihan.setColumnWidth(17, 220);
    sheetTagihan.setColumnWidth(18, 150);
    sheetTagihan.setColumnWidth(19, 160);
  }

  return true;
}

function ensureDatabase_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (
    !ss.getSheetByName(SHEET_PENGATURAN) ||
    !ss.getSheetByName(SHEET_KAMAR) ||
    !ss.getSheetByName(SHEET_TAGIHAN)
  ) {
    setupDatabase();
  }
}

function styleHeader_(sheet, headers, bgColor) {
  const range = sheet.getRange(1, 1, 1, headers.length);
  range.setValues([headers]);
  range.setBackground(bgColor);
  range.setFontColor('#ffffff');
  range.setFontWeight('bold');
  range.setVerticalAlignment('middle');
  sheet.setFrozenRows(1);
}

// ============================================================================
// PUBLIC API UNTUK PENYEWA (PORTAL PENYEWA)
// ============================================================================

function getInitialPublicData() {
  ensureDatabase_();
  const settings = getSettingsMap_();
  const rooms = getAllRooms_()
    .filter(function (r) {
      return String(r.status_kamar).toLowerCase() === 'terisi';
    })
    .map(function (r) {
      return {
        id_kamar: r.id_kamar,
        nama_kamar: r.nama_kamar,
        nama_penyewa: r.nama_penyewa,
        requires_pin: String(r.pin_penyewa || '').trim() !== ''
      };
    });

  return {
    nama_kos: settings.nama_kos,
    tarif_kwh: toNumber_(settings.tarif_kwh),
    info_rekening: settings.info_rekening,
    rooms: rooms,
    current_periode: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM')
  };
}

function getTenantBills(idKamar, pin) {
  ensureDatabase_();
  const room = getAllRooms_().find(function (r) {
    return r.id_kamar === String(idKamar || '').trim();
  });

  if (!room) {
    throw new Error('Data kamar tidak ditemukan.');
  }

  const requiredPin = String(room.pin_penyewa || '').trim();
  if (requiredPin !== '' && String(pin || '').trim() !== requiredPin) {
    throw new Error('PIN kamar salah. Silakan hubungi pemilik kos.');
  }

  const settings = getSettingsMap_();
  const bills = getAllBills_()
    .filter(function (b) {
      return b.id_kamar === room.id_kamar;
    })
    .sort(function (a, b) {
      return String(b.periode).localeCompare(String(a.periode));
    });

  return {
    room: {
      id_kamar: room.id_kamar,
      nama_kamar: room.nama_kamar,
      nama_penyewa: room.nama_penyewa,
      kwh_awal_terakhir: toNumber_(room.kwh_awal_terakhir)
    },
    info_rekening: settings.info_rekening,
    bills: bills
  };
}

function submitTenantPayment(payload) {
  ensureDatabase_();
  if (!payload || !payload.id_tagihan || !payload.id_kamar) {
    throw new Error('Data tagihan tidak lengkap.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const room = getAllRooms_().find(function (r) {
      return r.id_kamar === String(payload.id_kamar).trim();
    });
    if (!room) {
      throw new Error('Kamar tidak ditemukan.');
    }

    const requiredPin = String(room.pin_penyewa || '').trim();
    if (requiredPin !== '' && String(payload.pin || '').trim() !== requiredPin) {
      throw new Error('PIN kamar tidak valid.');
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TAGIHAN);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, payload.id_tagihan);

    if (rowIndex === -1) {
      throw new Error('Tagihan tidak ditemukan.');
    }

    const row = values[rowIndex - 1];
    if (String(row[2]) !== room.id_kamar) {
      throw new Error('Tagihan bukan milik kamar yang dipilih.');
    }

    if (String(row[18]) === 'Lunas') {
      throw new Error('Tagihan ini sudah berstatus Lunas.');
    }

    const kwhAwal = toNumber_(row[9]);
    const kwhAkhir = toNumber_(payload.kwh_akhir);

    if (isNaN(kwhAkhir) || payload.kwh_akhir === '' || payload.kwh_akhir === null) {
      throw new Error('Angka KWH meter akhir wajib diisi.');
    }
    if (kwhAkhir < kwhAwal) {
      throw new Error(
        'Angka KWH akhir (' + kwhAkhir + ') tidak boleh lebih kecil dari KWH awal (' + kwhAwal + ').'
      );
    }

    const existingFotoKwhUrl = String(row[15] || '').trim();
    if (!payload.foto_kwh_base64 && !existingFotoKwhUrl) {
      throw new Error('Foto KWH meter wajib diupload.');
    }

    const settings = getSettingsMap_();
    const folderId = getOrCreatePhotoFolder_(settings.folder_foto_id);

    let fotoKwhUrl = existingFotoKwhUrl;
    if (payload.foto_kwh_base64) {
      const kwhFilename =
        'KWH_' + row[1] + '_' + room.id_kamar + '_' + Date.now() + '.jpg';
      fotoKwhUrl = saveBase64ImageToDrive_(
        payload.foto_kwh_base64,
        payload.foto_kwh_name || kwhFilename,
        folderId
      );
    }

    let fotoBuktiUrl = String(row[16] || '');
    if (payload.foto_bukti_base64) {
      const buktiFilename =
        'BUKTI_' + row[1] + '_' + room.id_kamar + '_' + Date.now() + '.jpg';
      fotoBuktiUrl = saveBase64ImageToDrive_(
        payload.foto_bukti_base64,
        payload.foto_bukti_name || buktiFilename,
        folderId
      );
    }

    const biayaSewa = toNumber_(row[5]);
    const biayaAir = toNumber_(row[6]);
    const biayaSampah = toNumber_(row[7]);
    const biayaBanjar = toNumber_(row[8]);
    const tarifKwh = toNumber_(row[12]);

    const kwhTerpakai = Math.round((kwhAkhir - kwhAwal) * 100) / 100;
    const biayaListrik = Math.round(kwhTerpakai * tarifKwh);
    const totalTagihan = biayaSewa + biayaAir + biayaSampah + biayaBanjar + biayaListrik;
    const tanggalBayar = Utilities.formatDate(
      new Date(),
      Session.getScriptTimeZone(),
      'yyyy-MM-dd HH:mm:ss'
    );
    const statusBaru = 'Menunggu Verifikasi';
    const catatan = String(payload.catatan || '').trim();

    // Update kolom kwh_akhir (index 10) sampai catatan (index 19)
    sheet.getRange(rowIndex, 11, 1, 10).setValues([[
      kwhAkhir,
      kwhTerpakai,
      tarifKwh,
      biayaListrik,
      totalTagihan,
      fotoKwhUrl,
      fotoBuktiUrl,
      tanggalBayar,
      statusBaru,
      catatan
    ]]);

    const updatedRow = sheet.getRange(rowIndex, 1, 1, HEADERS_TAGIHAN.length).getValues()[0];
    return rowToBillObject_(updatedRow);
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// ADMIN / OWNER API (DILINDUNGI PIN OWNER)
// ============================================================================

function verifyOwnerPin(pin) {
  ensureDatabase_();
  assertOwnerPin_(pin);
  return getOwnerDashboardData_(pin);
}

function getOwnerDashboardData_(pin) {
  assertOwnerPin_(pin);
  const settings = getSettingsMap_();
  const rooms = getAllRooms_();
  const bills = getAllBills_().sort(function (a, b) {
    const pCmp = String(b.periode).localeCompare(String(a.periode));
    if (pCmp !== 0) return pCmp;
    return String(a.id_kamar).localeCompare(String(b.id_kamar));
  });

  return {
    settings: {
      nama_kos: settings.nama_kos,
      tarif_kwh: toNumber_(settings.tarif_kwh),
      biaya_air_default: toNumber_(settings.biaya_air_default),
      biaya_sampah_default: toNumber_(settings.biaya_sampah_default),
      biaya_banjar_default: toNumber_(settings.biaya_banjar_default),
      folder_foto_id: settings.folder_foto_id,
      pin_owner: settings.pin_owner,
      info_rekening: settings.info_rekening
    },
    rooms: rooms,
    bills: bills,
    autoTrigger: getAutoTriggerStatus_()
  };
}

function saveSettings(pin, newSettings) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_PENGATURAN);
    const values = sheet.getDataRange().getValues();

    const updates = {
      nama_kos: String(newSettings.nama_kos || DEFAULT_SETTINGS.nama_kos).trim(),
      tarif_kwh: toNumber_(newSettings.tarif_kwh),
      biaya_air_default: toNumber_(newSettings.biaya_air_default),
      biaya_sampah_default: toNumber_(newSettings.biaya_sampah_default),
      biaya_banjar_default: toNumber_(newSettings.biaya_banjar_default),
      folder_foto_id: String(newSettings.folder_foto_id || '').trim(),
      pin_owner: String(newSettings.pin_owner || pin).trim(),
      info_rekening: String(newSettings.info_rekening || '').trim()
    };

    if (!updates.pin_owner) {
      throw new Error('PIN Owner tidak boleh kosong.');
    }

    for (let i = 1; i < values.length; i++) {
      const key = String(values[i][0]).trim();
      if (Object.prototype.hasOwnProperty.call(updates, key)) {
        sheet.getRange(i + 1, 2).setNumberFormat('@').setValue(String(updates[key]));
      }
    }

    return getOwnerDashboardData_(updates.pin_owner);
  } finally {
    lock.releaseLock();
  }
}

function saveRoom(pin, roomData) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const idKamar = String(roomData.id_kamar || '').trim().toUpperCase();
    if (!idKamar) {
      throw new Error('ID Kamar wajib diisi (contoh: K01).');
    }

    const rowValues = [
      idKamar,
      String(roomData.nama_kamar || idKamar).trim(),
      String(roomData.nama_penyewa || '').trim(),
      String(roomData.no_wa || '').trim(),
      toNumber_(roomData.biaya_sewa),
      toNumber_(roomData.biaya_air),
      toNumber_(roomData.biaya_sampah),
      toNumber_(roomData.biaya_banjar),
      toNumber_(roomData.kwh_awal_terakhir),
      String(roomData.pin_penyewa || '').trim(),
      String(roomData.status_kamar || 'Terisi').trim()
    ];

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_KAMAR);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, idKamar);

    const targetRow = rowIndex === -1 ? sheet.getLastRow() + 1 : rowIndex;
    sheet.getRange(targetRow, 4).setNumberFormat('@');
    sheet.getRange(targetRow, 10).setNumberFormat('@');
    sheet.getRange(targetRow, 1, 1, HEADERS_KAMAR.length).setValues([rowValues]);
    sheet.getRange(targetRow, 5, 1, 4).setNumberFormat('#,##0');

    return getOwnerDashboardData_(pin);
  } finally {
    lock.releaseLock();
  }
}

function deleteRoom(pin, idKamar) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_KAMAR);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, idKamar);
    if (rowIndex === -1) {
      throw new Error('Kamar tidak ditemukan.');
    }
    sheet.deleteRow(rowIndex);
    return getOwnerDashboardData_(pin);
  } finally {
    lock.releaseLock();
  }
}

function generateMonthlyBills(pin, periode, overwriteExisting) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const result = generateMonthlyBillsCore_(periode, overwriteExisting);
  const data = getOwnerDashboardData_(pin);
  data.message =
    'Generate selesai (' +
    result.periode +
    '): ' +
    result.createdCount +
    ' tagihan baru dibuat' +
    (result.updatedCount > 0 ? ', ' + result.updatedCount + ' tagihan diperbarui.' : '.');
  return data;
}

function autoGenerateMonthlyBillsTrigger() {
  ensureDatabase_();
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  const periode = Utilities.formatDate(now, tz, 'yyyy-MM');
  const timestamp = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm:ss');

  try {
    const result = generateMonthlyBillsCore_(periode, false);
    upsertSettingValue_(
      'auto_generate_last_run',
      timestamp + ' (Periode ' + periode + ': ' + result.createdCount + ' tagihan dibuat)',
      'Catatan eksekusi terakhir tagihan otomatis tanggal 1'
    );
  } catch (err) {
    upsertSettingValue_(
      'auto_generate_last_run',
      timestamp + ' (Periode ' + periode + ': ' + (err && err.message ? err.message : String(err)) + ')',
      'Catatan eksekusi terakhir tagihan otomatis tanggal 1'
    );
  }
}

function setAutoMonthlyTrigger(pin, enabled, hour) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const message = configureAutoMonthlyTrigger_(Boolean(enabled), hour);
  const data = getOwnerDashboardData_(pin);
  data.message = message;
  return data;
}

function configureAutoMonthlyTrigger_(enabled, hour) {
  const handlerName = 'autoGenerateMonthlyBillsTrigger';
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === handlerName) {
      ScriptApp.deleteTrigger(t);
    }
  });

  if (!enabled) {
    upsertSettingValue_('auto_generate_enabled', 'false', 'Status jadwal tagihan otomatis tanggal 1');
    return 'Generate tagihan otomatis setiap tanggal 1 dinonaktifkan.';
  }

  let validHour = parseInt(hour, 10);
  if (isNaN(validHour) || validHour < 0 || validHour > 23) {
    validHour = 1;
  }

  ScriptApp.newTrigger(handlerName)
    .timeBased()
    .onMonthDay(1)
    .atHour(validHour)
    .create();

  upsertSettingValue_('auto_generate_enabled', 'true', 'Status jadwal tagihan otomatis tanggal 1');
  upsertSettingValue_('auto_generate_hour', String(validHour), 'Jam eksekusi tagihan otomatis tanggal 1');

  const padHour = (validHour < 10 ? '0' : '') + validHour + ':00';
  return 'Generate tagihan otomatis aktif: berjalan setiap tanggal 1 sekitar pukul ' + padHour + '.';
}

function getAutoTriggerStatus_() {
  const settings = getSettingsMap_();
  const savedHour = settings.auto_generate_hour !== undefined && settings.auto_generate_hour !== ''
    ? parseInt(settings.auto_generate_hour, 10)
    : 1;
  const lastRun = String(settings.auto_generate_last_run || '').trim();

  try {
    const triggers = ScriptApp.getProjectTriggers();
    const active = triggers.some(function (t) {
      return t.getHandlerFunction() === 'autoGenerateMonthlyBillsTrigger';
    });
    return {
      enabled: active,
      hour: isNaN(savedHour) ? 1 : savedHour,
      last_run: lastRun,
      permission_missing: false
    };
  } catch (err) {
    return {
      enabled: String(settings.auto_generate_enabled || '') === 'true',
      hour: isNaN(savedHour) ? 1 : savedHour,
      last_run: lastRun,
      permission_missing: true,
      error: err && err.message ? err.message : String(err)
    };
  }
}

function generateMonthlyBillsCore_(periode, overwriteExisting) {
  const cleanPeriode = String(periode || '').trim();
  if (!/^\d{4}-\d{2}$/.test(cleanPeriode)) {
    throw new Error('Format periode harus YYYY-MM (contoh: 2026-12).');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const settings = getSettingsMap_();
    const tarifKwh = toNumber_(settings.tarif_kwh);
    const rooms = getAllRooms_().filter(function (r) {
      return String(r.status_kamar).toLowerCase() === 'terisi';
    });

    if (rooms.length === 0) {
      throw new Error('Tidak ada kamar berstatus Terisi.');
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TAGIHAN);
    const existingValues = sheet.getDataRange().getValues();
    const allBills = getAllBills_();

    let createdCount = 0;
    let updatedCount = 0;

    rooms.forEach(function (room) {
      const idTagihan = 'INV-' + cleanPeriode.replace('-', '') + '-' + room.id_kamar;
      const existingRowIndex = findRowIndexById_(existingValues, 0, idTagihan);

      const biayaSewa = toNumber_(room.biaya_sewa);
      const biayaAir = toNumber_(room.biaya_air);
      const biayaSampah = toNumber_(room.biaya_sampah);
      const biayaBanjar = toNumber_(room.biaya_banjar);
      const kwhAwal = resolveInitialKwhForRoom_(room, allBills, cleanPeriode);

      if (existingRowIndex === -1) {
        const nextRow = sheet.getLastRow() + 1;
        sheet.getRange(nextRow, 2).setNumberFormat('@');
        sheet.getRange(nextRow, 1, 1, HEADERS_TAGIHAN.length).setValues([[
          idTagihan,
          cleanPeriode,
          room.id_kamar,
          room.nama_kamar,
          room.nama_penyewa,
          biayaSewa,
          biayaAir,
          biayaSampah,
          biayaBanjar,
          kwhAwal,
          '',
          0,
          tarifKwh,
          0,
          biayaSewa + biayaAir + biayaSampah + biayaBanjar,
          '',
          '',
          '',
          'Menunggu Input KWH',
          ''
        ]]);
        createdCount++;
      } else if (overwriteExisting && String(existingValues[existingRowIndex - 1][18]) === 'Menunggu Input KWH') {
        sheet.getRange(existingRowIndex, 4, 1, 7).setValues([[
          room.nama_kamar,
          room.nama_penyewa,
          biayaSewa,
          biayaAir,
          biayaSampah,
          biayaBanjar,
          kwhAwal
        ]]);
        sheet.getRange(existingRowIndex, 13).setValue(tarifKwh);
        sheet
          .getRange(existingRowIndex, 15)
          .setValue(biayaSewa + biayaAir + biayaSampah + biayaBanjar);
        updatedCount++;
      }
    });

    return {
      periode: cleanPeriode,
      createdCount: createdCount,
      updatedCount: updatedCount
    };
  } finally {
    lock.releaseLock();
  }
}

function resolveInitialKwhForRoom_(room, allBills, targetPeriode) {
  const priorBills = allBills
    .filter(function (b) {
      return b.id_kamar === room.id_kamar && String(b.periode) < targetPeriode;
    })
    .sort(function (a, b) {
      return String(b.periode).localeCompare(String(a.periode));
    });

  if (
    priorBills.length > 0 &&
    priorBills[0].status_pembayaran === 'Menunggu Verifikasi' &&
    priorBills[0].kwh_akhir !== '' &&
    priorBills[0].kwh_akhir !== null
  ) {
    return toNumber_(priorBills[0].kwh_akhir);
  }
  return toNumber_(room.kwh_awal_terakhir);
}

function saveSingleBill(pin, billInput) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cleanPeriode = String(billInput.periode || '').trim();
    if (!/^\d{4}-\d{2}$/.test(cleanPeriode)) {
      throw new Error('Format periode harus YYYY-MM.');
    }

    const room = getAllRooms_().find(function (r) {
      return r.id_kamar === String(billInput.id_kamar || '').trim();
    });
    if (!room) {
      throw new Error('Kamar tidak ditemukan.');
    }

    const idTagihan =
      String(billInput.id_tagihan || '').trim() ||
      'INV-' + cleanPeriode.replace('-', '') + '-' + room.id_kamar;

    const biayaSewa = toNumber_(billInput.biaya_sewa);
    const biayaAir = toNumber_(billInput.biaya_air);
    const biayaSampah = toNumber_(billInput.biaya_sampah);
    const biayaBanjar = toNumber_(billInput.biaya_banjar);
    const kwhAwal = toNumber_(billInput.kwh_awal);
    const tarifKwh = toNumber_(billInput.tarif_kwh);

    const hasKwhAkhir =
      billInput.kwh_akhir !== '' &&
      billInput.kwh_akhir !== null &&
      billInput.kwh_akhir !== undefined;
    const kwhAkhir = hasKwhAkhir ? toNumber_(billInput.kwh_akhir) : '';
    const kwhTerpakai = hasKwhAkhir
      ? Math.max(0, Math.round((kwhAkhir - kwhAwal) * 100) / 100)
      : 0;
    const biayaListrik = hasKwhAkhir ? Math.round(kwhTerpakai * tarifKwh) : 0;
    const totalTagihan =
      biayaSewa + biayaAir + biayaSampah + biayaBanjar + biayaListrik;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TAGIHAN);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, idTagihan);

    if (rowIndex === -1) {
      const nextRow = sheet.getLastRow() + 1;
      sheet.getRange(nextRow, 2).setNumberFormat('@');
      sheet.getRange(nextRow, 1, 1, HEADERS_TAGIHAN.length).setValues([[
        idTagihan,
        cleanPeriode,
        room.id_kamar,
        room.nama_kamar,
        room.nama_penyewa,
        biayaSewa,
        biayaAir,
        biayaSampah,
        biayaBanjar,
        kwhAwal,
        kwhAkhir,
        kwhTerpakai,
        tarifKwh,
        biayaListrik,
        totalTagihan,
        '',
        '',
        '',
        String(billInput.status_pembayaran || 'Menunggu Input KWH'),
        String(billInput.catatan || '')
      ]]);
    } else {
      const existing = values[rowIndex - 1];
      sheet.getRange(rowIndex, 2).setNumberFormat('@');
      sheet.getRange(rowIndex, 1, 1, HEADERS_TAGIHAN.length).setValues([[
        idTagihan,
        cleanPeriode,
        room.id_kamar,
        room.nama_kamar,
        room.nama_penyewa,
        biayaSewa,
        biayaAir,
        biayaSampah,
        biayaBanjar,
        kwhAwal,
        kwhAkhir,
        kwhTerpakai,
        tarifKwh,
        biayaListrik,
        totalTagihan,
        existing[15] || '',
        existing[16] || '',
        existing[17] || '',
        String(billInput.status_pembayaran || existing[18] || 'Menunggu Input KWH'),
        String(billInput.catatan !== undefined ? billInput.catatan : existing[19] || '')
      ]]);
    }

    // Sinkronkan kwh_awal_terakhir kamar jika tagihan baru berstatus Menunggu Input KWH
    if (String(billInput.sync_room_kwh) === 'true' || billInput.sync_room_kwh === true) {
      updateRoomLastKwh_(room.id_kamar, kwhAwal);
    }

    return getOwnerDashboardData_(pin);
  } finally {
    lock.releaseLock();
  }
}

function updateBillStatus(pin, idTagihan, newStatus, catatan) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const allowedStatuses = ['Menunggu Input KWH', 'Menunggu Verifikasi', 'Lunas'];
  if (allowedStatuses.indexOf(newStatus) === -1) {
    throw new Error('Status pembayaran tidak valid.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TAGIHAN);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, idTagihan);

    if (rowIndex === -1) {
      throw new Error('Tagihan tidak ditemukan.');
    }

    const row = values[rowIndex - 1];
    sheet.getRange(rowIndex, 19).setValue(newStatus);
    if (catatan !== undefined && catatan !== null) {
      sheet.getRange(rowIndex, 20).setValue(String(catatan));
    }

    // Saat ditandai Lunas, simpan kwh_akhir ke kwh_awal_terakhir kamar untuk bulan berikutnya
    if (newStatus === 'Lunas' && row[10] !== '' && row[10] !== null) {
      updateRoomLastKwh_(String(row[2]), toNumber_(row[10]));
    }

    return getOwnerDashboardData_(pin);
  } finally {
    lock.releaseLock();
  }
}

function deleteBill(pin, idTagihan) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_TAGIHAN);
    const values = sheet.getDataRange().getValues();
    const rowIndex = findRowIndexById_(values, 0, idTagihan);

    if (rowIndex === -1) {
      throw new Error('Tagihan tidak ditemukan.');
    }
    sheet.deleteRow(rowIndex);
    return getOwnerDashboardData_(pin);
  } finally {
    lock.releaseLock();
  }
}

function getDriveImageDataUrl(pin, fileUrl) {
  ensureDatabase_();
  assertOwnerPin_(pin);

  const settings = getSettingsMap_();
  const allowedFolderId = String(settings.folder_foto_id || '').trim();
  if (!allowedFolderId) {
    throw new Error('Folder foto belum dikonfigurasi.');
  }

  const fileId = extractDriveFileId_(fileUrl);
  if (!fileId) {
    throw new Error('ID file Google Drive tidak valid.');
  }

  const file = DriveApp.getFileById(fileId);
  if (!isFileInFolder_(file, allowedFolderId)) {
    throw new Error('Akses ditolak: file berada di luar folder foto kos.');
  }

  const blob = file.getBlob();
  const contentType = String(blob.getContentType() || '');
  if (!contentType.startsWith('image/')) {
    throw new Error('File bukan gambar yang valid.');
  }

  const base64 = Utilities.base64Encode(blob.getBytes());
  return 'data:' + contentType + ';base64,' + base64;
}

function isFileInFolder_(file, folderId) {
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === folderId) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

function assertOwnerPin_(pin) {
  const settings = getSettingsMap_();
  if (String(pin || '').trim() !== String(settings.pin_owner || '').trim()) {
    throw new Error('PIN Owner salah.');
  }
}

function getSettingsMap_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_PENGATURAN);
  const map = Object.assign({}, DEFAULT_SETTINGS);
  if (!sheet) return map;

  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    if (key) {
      map[key] = values[i][1];
    }
  }
  return map;
}

function getAllRooms_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_KAMAR);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  const rooms = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!String(r[0] || '').trim()) continue;
    rooms.push({
      id_kamar: String(r[0]).trim(),
      nama_kamar: String(r[1] || r[0]).trim(),
      nama_penyewa: String(r[2] || '').trim(),
      no_wa: String(r[3] || '').trim(),
      biaya_sewa: toNumber_(r[4]),
      biaya_air: toNumber_(r[5]),
      biaya_sampah: toNumber_(r[6]),
      biaya_banjar: toNumber_(r[7]),
      kwh_awal_terakhir: toNumber_(r[8]),
      pin_penyewa: String(r[9] || '').trim(),
      status_kamar: String(r[10] || 'Terisi').trim()
    });
  }
  return rooms;
}

function getAllBills_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_TAGIHAN);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  const bills = [];
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!String(r[0] || '').trim()) continue;
    bills.push(rowToBillObject_(r));
  }
  return bills;
}

function rowToBillObject_(r) {
  return {
    id_tagihan: String(r[0] || '').trim(),
    periode: formatCellValue_(r[1], 'yyyy-MM'),
    id_kamar: String(r[2] || '').trim(),
    nama_kamar: String(r[3] || '').trim(),
    nama_penyewa: String(r[4] || '').trim(),
    biaya_sewa: toNumber_(r[5]),
    biaya_air: toNumber_(r[6]),
    biaya_sampah: toNumber_(r[7]),
    biaya_banjar: toNumber_(r[8]),
    kwh_awal: toNumber_(r[9]),
    kwh_akhir: r[10] === '' || r[10] === null ? '' : toNumber_(r[10]),
    kwh_terpakai: toNumber_(r[11]),
    tarif_kwh: toNumber_(r[12]),
    biaya_listrik: toNumber_(r[13]),
    total_tagihan: toNumber_(r[14]),
    foto_kwh_url: String(r[15] || '').trim(),
    foto_bukti_url: String(r[16] || '').trim(),
    tanggal_bayar: formatCellValue_(r[17], 'yyyy-MM-dd HH:mm:ss'),
    status_pembayaran: String(r[18] || 'Menunggu Input KWH').trim(),
    catatan: String(r[19] || '').trim()
  };
}

function updateRoomLastKwh_(idKamar, kwhValue) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_KAMAR);
  const values = sheet.getDataRange().getValues();
  const rowIndex = findRowIndexById_(values, 0, idKamar);
  if (rowIndex !== -1) {
    sheet.getRange(rowIndex, 9).setValue(toNumber_(kwhValue));
  }
}

function findRowIndexById_(values, colIndex, id) {
  const target = String(id || '').trim();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][colIndex] || '').trim() === target) {
      return i + 1; // 1-based sheet row
    }
  }
  return -1;
}

function getOrCreatePhotoFolder_(existingId) {
  if (existingId) {
    try {
      const folder = DriveApp.getFolderById(existingId);
      return folder.getId();
    } catch (e) {
      // Folder tidak ditemukan / akses berubah -> buat baru
    }
  }

  const folderName = 'Foto KWH Meter Kos';
  const existingFolders = DriveApp.getFoldersByName(folderName);
  const folder = existingFolders.hasNext()
    ? existingFolders.next()
    : DriveApp.createFolder(folderName);

  const folderId = folder.getId();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_PENGATURAN);
  if (sheet) {
    const values = sheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]).trim() === 'folder_foto_id') {
        sheet.getRange(i + 1, 2).setNumberFormat('@').setValue(folderId);
        break;
      }
    }
  }
  return folderId;
}

function saveBase64ImageToDrive_(dataUrl, filename, folderId) {
  const matches = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);
  if (!matches) {
    throw new Error('Format file gambar tidak valid.');
  }
  const contentType = matches[1];
  const bytes = Utilities.base64Decode(matches[2]);
  const blob = Utilities.newBlob(bytes, contentType, filename);

  const folder = DriveApp.getFolderById(folderId);
  const file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // Abaikan jika kebijakan Workspace membatasi sharing publik; preview tetap bisa via Owner API
  }

  return file.getUrl();
}

function extractDriveFileId_(url) {
  const str = String(url || '');
  const m1 = str.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m1) return m1[1];
  const m2 = str.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2) return m2[1];
  return '';
}

function formatCellValue_(val, datePattern) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), datePattern);
  }
  return String(val).trim();
}

function upsertSettingValue_(key, value, description) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_PENGATURAN);
  if (!sheet) return;

  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0] || '').trim() === key) {
      sheet.getRange(i + 1, 2).setNumberFormat('@').setValue(String(value));
      return;
    }
  }
  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 2).setNumberFormat('@');
  sheet.getRange(nextRow, 1, 1, 3).setValues([[key, String(value), description || '']]);
}

function toNumber_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[^\d.-]/g, '');
  const parsed = Number(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}
