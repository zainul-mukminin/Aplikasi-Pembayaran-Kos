const STORAGE_API_KEY = 'apps_kos_script_url';

const state = {
  publicData: null,
  selectedRoomId: '',
  tenantPin: '',
  tenantData: null,
  ownerPin: '',
  ownerData: null,
  uploadBuffers: {}
};

function isValidScriptUrl(url) {
  return /^https:\/\/script\.google\.com\/.+\/exec(\?.*)?$/i.test(String(url || '').trim());
}

function getApiUrl() {
  const configured = (window.APP_CONFIG && window.APP_CONFIG.APPS_SCRIPT_URL) || '';
  if (isValidScriptUrl(configured)) {
    return configured.trim();
  }
  const saved = (localStorage.getItem(STORAGE_API_KEY) || '').trim();
  if (isValidScriptUrl(saved)) {
    return saved;
  }
  return '';
}

function saveManualApiUrl() {
  const val = document.getElementById('manualApiUrlInput').value.trim();
  if (!isValidScriptUrl(val)) {
    showToast('Masukkan URL Google Apps Script yang diawali https://script.google.com/ dan berakhiran /exec.', 'error');
    return;
  }
  localStorage.setItem(STORAGE_API_KEY, val);
  document.getElementById('apiConfigBanner').classList.add('hidden');
  loadInitialData();
}

async function callApi(action, ...args) {
  const apiUrl = getApiUrl();
  if (!apiUrl) {
    document.getElementById('apiConfigBanner').classList.remove('hidden');
    throw new Error('URL Google Apps Script belum valid atau belum dikonfigurasi di config.js.');
  }

  const response = await fetch(apiUrl, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify({ action: action, args: args })
  });

  if (!response.ok) {
    if (response.status === 404) {
      document.getElementById('apiConfigBanner').classList.remove('hidden');
      throw new Error('Gagal menghubungi server (HTTP 404). Pastikan URL /exec di config.js aktif dan tidak terpotong.');
    }
    throw new Error('Gagal menghubungi server (HTTP ' + response.status + ').');
  }

  let json;
  try {
    json = await response.json();
  } catch (e) {
    throw new Error('Respon server bukan JSON. Pastikan Code.gs sudah dideploy versi terbaru.');
  }

  if (!json.ok) {
    throw new Error(json.error || 'Terjadi kesalahan pada server.');
  }
  return json.data;
}

document.addEventListener('DOMContentLoaded', () => {
  if (!getApiUrl()) {
    document.getElementById('apiConfigBanner').classList.remove('hidden');
    document.getElementById('tenantRoomSelect').innerHTML =
      '<option value="">-- Isi URL Apps Script terlebih dahulu --</option>';
    return;
  }
  loadInitialData();
});

// ============================================================================
// INITIALIZATION & NAVIGATION
// ============================================================================

async function loadInitialData() {
  setLoading(true, 'Memuat data kos...');
  try {
    const data = await callApi('getInitialPublicData');
    state.publicData = data;
    document.getElementById('headerKosName').textContent = data.nama_kos || 'Aplikasi Kos';
    document.title = (data.nama_kos || 'Kos') + ' - Pembayaran Bulanan';
    document.getElementById('generatePeriodeInput').value = data.current_periode || '';
    renderTenantRoomSelect();
  } catch (err) {
    showToast(err.message || 'Gagal memuat data awal', 'error');
  } finally {
    setLoading(false);
  }
}

function switchMode(mode) {
  const isTenant = mode === 'tenant';
  document.getElementById('tenantSection').classList.toggle('hidden', !isTenant);
  document.getElementById('ownerSection').classList.toggle('hidden', isTenant);
  document.getElementById('tabTenantBtn').classList.toggle('active', isTenant);
  document.getElementById('tabOwnerBtn').classList.toggle('active', !isTenant);
}

function switchOwnerTab(tab) {
  document.getElementById('ownerBillsTab').classList.toggle('hidden', tab !== 'bills');
  document.getElementById('ownerRoomsTab').classList.toggle('hidden', tab !== 'rooms');
  document.getElementById('ownerSettingsTab').classList.toggle('hidden', tab !== 'settings');

  document.getElementById('subtabBillsBtn').classList.toggle('active', tab === 'bills');
  document.getElementById('subtabRoomsBtn').classList.toggle('active', tab === 'rooms');
  document.getElementById('subtabSettingsBtn').classList.toggle('active', tab === 'settings');
}

// ============================================================================
// PORTAL PENYEWA
// ============================================================================

function renderTenantRoomSelect() {
  const select = document.getElementById('tenantRoomSelect');
  const rooms = (state.publicData && state.publicData.rooms) || [];

  if (rooms.length === 0) {
    select.innerHTML = '<option value="">Belum ada kamar terisi</option>';
    return;
  }

  select.innerHTML =
    '<option value="">-- Pilih Kamar Anda --</option>' +
    rooms
      .map((r) => {
        const label = escapeHtml(r.nama_kamar) + (r.nama_penyewa ? ' - ' + escapeHtml(r.nama_penyewa) : '');
        return '<option value="' + escapeHtml(r.id_kamar) + '">' + label + '</option>';
      })
      .join('');
}

function onTenantRoomChange() {
  const idKamar = document.getElementById('tenantRoomSelect').value;
  const rooms = (state.publicData && state.publicData.rooms) || [];
  const room = rooms.find((r) => r.id_kamar === idKamar);
  const pinGroup = document.getElementById('tenantPinGroup');
  const pinInput = document.getElementById('tenantPinInput');

  pinInput.value = '';
  if (room && room.requires_pin) {
    pinGroup.classList.remove('hidden');
  } else {
    pinGroup.classList.add('hidden');
  }
  document.getElementById('tenantBillsContainer').innerHTML = '';
}

async function loadTenantBills() {
  const idKamar = document.getElementById('tenantRoomSelect').value;
  const pin = document.getElementById('tenantPinInput').value;
  if (!idKamar) {
    showToast('Silakan pilih kamar terlebih dahulu.', 'error');
    return;
  }

  setLoading(true, 'Mengambil data tagihan...');
  try {
    const res = await callApi('getTenantBills', idKamar, pin);
    state.selectedRoomId = idKamar;
    state.tenantPin = pin;
    state.tenantData = res;
    renderTenantBills();
  } catch (err) {
    showToast(err.message || 'Gagal membuka tagihan kamar', 'error');
  } finally {
    setLoading(false);
  }
}

function renderTenantBills() {
  const container = document.getElementById('tenantBillsContainer');
  const data = state.tenantData;
  if (!data) {
    container.innerHTML = '';
    return;
  }

  const bills = data.bills || [];
  if (bills.length === 0) {
    container.innerHTML =
      '<div class="card"><p style="margin:0;color:var(--text-muted);">Belum ada tagihan bulanan untuk <strong>' +
      escapeHtml(data.room.nama_kamar) +
      '</strong>. Hubungi pemilik kos jika tagihan bulan ini belum dibuat.</p></div>';
    return;
  }

  container.innerHTML = bills.map((b) => renderTenantBillCard(b, data.info_rekening)).join('');
}

function renderTenantBillCard(bill, infoRekening) {
  const id = escapeHtml(bill.id_tagihan);
  const isLunas = bill.status_pembayaran === 'Lunas';
  const isWaitingKwh = bill.status_pembayaran === 'Menunggu Input KWH';
  const canSubmit = !isLunas;

  const kwhAkhirVal = bill.kwh_akhir !== '' && bill.kwh_akhir !== null ? bill.kwh_akhir : '';
  const kwhTerpakai = kwhAkhirVal !== '' ? Math.max(0, round2(Number(kwhAkhirVal) - Number(bill.kwh_awal))) : 0;
  const biayaListrik = kwhAkhirVal !== '' ? Math.round(kwhTerpakai * Number(bill.tarif_kwh)) : 0;
  const fixedTotal =
    Number(bill.biaya_sewa) +
    Number(bill.biaya_air) +
    Number(bill.biaya_sampah) +
    Number(bill.biaya_banjar);
  const grandTotal = fixedTotal + biayaListrik;

  return (
    '<div class="card" id="billCard_' + id + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:10px;margin-bottom:14px;">' +
        '<div>' +
          '<h3 class="card-title" style="margin:0;">Tagihan Periode ' + escapeHtml(bill.periode) + '</h3>' +
          '<p class="card-subtitle" style="margin:4px 0 0;">' +
            escapeHtml(bill.nama_kamar) + ' &bull; ' + escapeHtml(bill.nama_penyewa) + ' &bull; ' + id +
          '</p>' +
        '</div>' +
        statusBadge(bill.status_pembayaran) +
      '</div>' +

      '<div class="breakdown-box">' +
        '<div class="breakdown-row"><span>Biaya Sewa Kamar</span><strong>' + formatRupiah(bill.biaya_sewa) + '</strong></div>' +
        '<div class="breakdown-row"><span>Biaya Pemakaian Air</span><strong>' + formatRupiah(bill.biaya_air) + '</strong></div>' +
        '<div class="breakdown-row"><span>Biaya Iuran Sampah</span><strong>' + formatRupiah(bill.biaya_sampah) + '</strong></div>' +
        '<div class="breakdown-row"><span>Biaya Keamanan / Banjar</span><strong>' + formatRupiah(bill.biaya_banjar) + '</strong></div>' +
        '<div class="breakdown-row">' +
          '<span>Listrik (' + formatNumber(bill.kwh_awal) + ' &rarr; ' +
            '<span id="lblKwhAkhir_' + id + '">' + (kwhAkhirVal !== '' ? formatNumber(kwhAkhirVal) : '?') + '</span> KWH = ' +
            '<strong id="lblKwhUsed_' + id + '">' + formatNumber(kwhTerpakai) + ' KWH</strong> &times; ' +
            formatRupiah(bill.tarif_kwh) + '/KWH)</span>' +
          '<strong id="lblBiayaListrik_' + id + '">' + formatRupiah(biayaListrik) + '</strong>' +
        '</div>' +
      '</div>' +

      '<div class="total-banner">' +
        '<div>' +
          '<div class="label">Total Biaya Sewa yang Harus Dibayar</div>' +
          '<div style="font-size:12px;opacity:0.85;">Sewa + Air + Sampah + Banjar + Listrik</div>' +
        '</div>' +
        '<div class="amount" id="lblTotal_' + id + '">' + formatRupiah(grandTotal) + '</div>' +
      '</div>' +

      (infoRekening
        ? '<div class="info-box"><strong>Info Pembayaran / Transfer:</strong> ' + escapeHtml(infoRekening) + '</div>'
        : '') +

      (canSubmit
        ? renderTenantInputForm(bill, isWaitingKwh)
        : renderTenantCompletedSummary(bill)) +
    '</div>'
  );
}

function renderTenantInputForm(bill, isWaitingKwh) {
  const id = escapeHtml(bill.id_tagihan);
  const kwhAkhirVal = bill.kwh_akhir !== '' && bill.kwh_akhir !== null ? bill.kwh_akhir : '';

  return (
    '<div style="border-top:1px solid var(--border);padding-top:16px;margin-top:8px;">' +
      (bill.status_pembayaran === 'Menunggu Verifikasi'
        ? '<div class="info-box" style="background:#fef3c7;border-color:#fde68a;color:#92400e;">' +
            'Data KWH &amp; foto sudah dikirim pada <strong>' + escapeHtml(bill.tanggal_bayar) + '</strong> dan sedang menunggu verifikasi pemilik kos. Anda masih dapat memperbarui input di bawah jika ada koreksi.' +
          '</div>'
        : '') +
      '<div class="grid-2">' +
        '<div class="form-group">' +
          '<label>Angka KWH Meter Awal (Diisi Owner)</label>' +
          '<input type="number" value="' + escapeHtml(bill.kwh_awal) + '" readonly>' +
        '</div>' +
        '<div class="form-group">' +
          '<label for="inKwhAkhir_' + id + '">Angka KWH Meter Akhir (Saat Tanggal Bayar) *</label>' +
          '<input type="number" id="inKwhAkhir_' + id + '" step="0.01" min="' + escapeHtml(bill.kwh_awal) + '" ' +
            'value="' + escapeHtml(kwhAkhirVal) + '" ' +
            'placeholder="Contoh: ' + (Number(bill.kwh_awal) + 50) + '" ' +
            'oninput="recalculateTenantBill(\'' + id + '\', ' + Number(bill.kwh_awal) + ', ' + Number(bill.tarif_kwh) + ', ' +
              (Number(bill.biaya_sewa) + Number(bill.biaya_air) + Number(bill.biaya_sampah) + Number(bill.biaya_banjar)) + ')">' +
          '<div id="kwhError_' + id + '" style="color:var(--danger);font-size:12px;margin-top:4px;" class="hidden"></div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="form-group">' +
          '<label for="inFotoKwh_' + id + '">Upload Foto KWH Meter *</label>' +
          '<input type="file" id="inFotoKwh_' + id + '" accept="image/*" capture="environment" ' +
            'onchange="handleImageSelect(\'' + id + '\', \'kwh\', this)">' +
          '<img id="prevKwh_' + id + '" class="preview-img hidden" alt="Preview Foto KWH">' +
          (bill.foto_kwh_url
            ? '<div style="margin-top:6px;font-size:12px;"><a href="' + escapeHtml(bill.foto_kwh_url) + '" target="_blank" rel="noopener">Lihat foto KWH yang sudah terupload</a></div>'
            : '') +
        '</div>' +
        '<div class="form-group">' +
          '<label for="inFotoBukti_' + id + '">Upload Bukti Transfer (Opsional)</label>' +
          '<input type="file" id="inFotoBukti_' + id + '" accept="image/*" ' +
            'onchange="handleImageSelect(\'' + id + '\', \'bukti\', this)">' +
          '<img id="prevBukti_' + id + '" class="preview-img hidden" alt="Preview Bukti Transfer">' +
          (bill.foto_bukti_url
            ? '<div style="margin-top:6px;font-size:12px;"><a href="' + escapeHtml(bill.foto_bukti_url) + '" target="_blank" rel="noopener">Lihat bukti transfer yang sudah terupload</a></div>'
            : '') +
        '</div>' +
      '</div>' +

      '<div class="form-group">' +
        '<label for="inCatatan_' + id + '">Catatan (Opsional)</label>' +
        '<input type="text" id="inCatatan_' + id + '" value="' + escapeHtml(bill.catatan || '') + '" placeholder="Misal: Sudah transfer via BCA">' +
      '</div>' +

      '<button type="button" class="btn btn-success" onclick="submitTenantBill(\'' + id + '\', ' + Number(bill.kwh_awal) + ', ' + Boolean(bill.foto_kwh_url) + ')">' +
        (isWaitingKwh ? 'Kirim Angka KWH &amp; Foto Meteran' : 'Perbarui Data KWH &amp; Pembayaran') +
      '</button>' +
    '</div>'
  );
}

function renderTenantCompletedSummary(bill) {
  return (
    '<div style="font-size:13px;color:var(--text-muted);display:flex;flex-wrap:wrap;gap:14px;align-items:center;">' +
      '<span>Tanggal Bayar: <strong>' + escapeHtml(bill.tanggal_bayar || '-') + '</strong></span>' +
      (bill.foto_kwh_url
        ? '<a href="' + escapeHtml(bill.foto_kwh_url) + '" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Lihat Foto KWH</a>'
        : '') +
      (bill.foto_bukti_url
        ? '<a href="' + escapeHtml(bill.foto_bukti_url) + '" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Lihat Bukti Transfer</a>'
        : '') +
    '</div>'
  );
}

function recalculateTenantBill(billId, kwhAwal, tarifKwh, fixedTotal) {
  const input = document.getElementById('inKwhAkhir_' + billId);
  const errEl = document.getElementById('kwhError_' + billId);
  const raw = input.value;

  if (raw === '') {
    errEl.classList.add('hidden');
    document.getElementById('lblKwhAkhir_' + billId).textContent = '?';
    document.getElementById('lblKwhUsed_' + billId).textContent = '0 KWH';
    document.getElementById('lblBiayaListrik_' + billId).textContent = formatRupiah(0);
    document.getElementById('lblTotal_' + billId).textContent = formatRupiah(fixedTotal);
    return;
  }

  const kwhAkhir = Number(raw);
  if (kwhAkhir < kwhAwal) {
    errEl.textContent = 'Angka KWH akhir tidak boleh lebih kecil dari KWH awal (' + kwhAwal + ').';
    errEl.classList.remove('hidden');
    document.getElementById('lblKwhAkhir_' + billId).textContent = formatNumber(kwhAkhir);
    document.getElementById('lblKwhUsed_' + billId).textContent = '0 KWH';
    document.getElementById('lblBiayaListrik_' + billId).textContent = formatRupiah(0);
    document.getElementById('lblTotal_' + billId).textContent = formatRupiah(fixedTotal);
    return;
  }

  errEl.classList.add('hidden');
  const used = round2(kwhAkhir - kwhAwal);
  const listrik = Math.round(used * tarifKwh);
  const total = fixedTotal + listrik;

  document.getElementById('lblKwhAkhir_' + billId).textContent = formatNumber(kwhAkhir);
  document.getElementById('lblKwhUsed_' + billId).textContent = formatNumber(used) + ' KWH';
  document.getElementById('lblBiayaListrik_' + billId).textContent = formatRupiah(listrik);
  document.getElementById('lblTotal_' + billId).textContent = formatRupiah(total);
}

function handleImageSelect(billId, kind, inputEl) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;

  compressImageToDataUrl(file, 1280, 0.78)
    .then((dataUrl) => {
      if (!state.uploadBuffers[billId]) state.uploadBuffers[billId] = {};
      if (kind === 'kwh') {
        state.uploadBuffers[billId].kwh = dataUrl;
        state.uploadBuffers[billId].kwhName = file.name;
        const prev = document.getElementById('prevKwh_' + billId);
        prev.src = dataUrl;
        prev.classList.remove('hidden');
      } else {
        state.uploadBuffers[billId].bukti = dataUrl;
        state.uploadBuffers[billId].buktiName = file.name;
        const prev = document.getElementById('prevBukti_' + billId);
        prev.src = dataUrl;
        prev.classList.remove('hidden');
      }
    })
    .catch(() => {
      showToast('Gagal memproses file gambar. Gunakan format JPG/PNG.', 'error');
    });
}

async function submitTenantBill(billId, kwhAwal, hasExistingPhoto) {
  const kwhVal = document.getElementById('inKwhAkhir_' + billId).value;
  if (kwhVal === '') {
    showToast('Angka KWH meter akhir wajib diisi.', 'error');
    return;
  }
  const kwhAkhir = Number(kwhVal);
  if (kwhAkhir < kwhAwal) {
    showToast('Angka KWH akhir harus lebih besar atau sama dengan KWH awal (' + kwhAwal + ').', 'error');
    return;
  }

  const buf = state.uploadBuffers[billId] || {};
  if (!buf.kwh && !hasExistingPhoto) {
    showToast('Silakan pilih / ambil foto KWH meter terlebih dahulu.', 'error');
    return;
  }

  const payload = {
    id_tagihan: billId,
    id_kamar: state.selectedRoomId,
    pin: state.tenantPin,
    kwh_akhir: kwhAkhir,
    foto_kwh_base64: buf.kwh || '',
    foto_kwh_name: buf.kwhName || '',
    foto_bukti_base64: buf.bukti || '',
    foto_bukti_name: buf.buktiName || '',
    catatan: document.getElementById('inCatatan_' + billId).value
  };

  setLoading(true, 'Mengupload foto KWH & menyimpan tagihan...');
  try {
    const updatedBill = await callApi('submitTenantPayment', payload);
    delete state.uploadBuffers[billId];
    state.tenantData.bills = state.tenantData.bills.map((b) =>
      b.id_tagihan === updatedBill.id_tagihan ? updatedBill : b
    );
    renderTenantBills();
    showToast('Berhasil dikirim! Total tagihan: ' + formatRupiah(updatedBill.total_tagihan), 'success');
  } catch (err) {
    showToast(err.message || 'Gagal mengirim pembayaran', 'error');
  } finally {
    setLoading(false);
  }
}

// ============================================================================
// PANEL OWNER
// ============================================================================

async function loginOwner() {
  const pin = document.getElementById('ownerPinInput').value.trim();
  if (!pin) {
    showToast('Masukkan PIN Owner.', 'error');
    return;
  }

  setLoading(true, 'Memverifikasi PIN Owner...');
  try {
    const data = await callApi('verifyOwnerPin', pin);
    state.ownerPin = pin;
    state.ownerData = data;
    document.getElementById('ownerLoginCard').classList.add('hidden');
    document.getElementById('ownerDashboard').classList.remove('hidden');
    renderOwnerAll();
  } catch (err) {
    showToast(err.message || 'PIN Owner salah', 'error');
  } finally {
    setLoading(false);
  }
}

function logoutOwner() {
  state.ownerPin = '';
  state.ownerData = null;
  document.getElementById('ownerPinInput').value = '';
  document.getElementById('ownerDashboard').classList.add('hidden');
  document.getElementById('ownerLoginCard').classList.remove('hidden');
}

function renderOwnerAll() {
  if (!state.ownerData) return;
  populatePeriodeFilter();
  renderOwnerStats();
  renderAutoTriggerStatus();
  renderOwnerBills();
  renderOwnerRooms();
  fillSettingsForm();
}

function renderAutoTriggerStatus() {
  const info = (state.ownerData && state.ownerData.autoTrigger) || {};
  const badge = document.getElementById('autoTriggerBadge');
  const infoEl = document.getElementById('autoTriggerInfo');
  const hourSelect = document.getElementById('autoTriggerHourSelect');
  const btnEnable = document.getElementById('btnEnableAutoTrigger');
  const btnDisable = document.getElementById('btnDisableAutoTrigger');

  if (info.hour !== undefined && info.hour !== null) {
    const hStr = String(info.hour);
    if (Array.from(hourSelect.options).some((o) => o.value === hStr)) {
      hourSelect.value = hStr;
    }
  }

  if (info.enabled) {
    badge.className = 'badge badge-success';
    badge.textContent = 'Aktif (Tanggal 1)';
    btnEnable.textContent = 'Simpan Jam';
    btnDisable.classList.remove('hidden');
  } else {
    badge.className = 'badge badge-neutral';
    badge.textContent = 'Nonaktif';
    btnEnable.textContent = 'Aktifkan Otomatis Tgl 1';
    btnDisable.classList.add('hidden');
  }

  if (info.permission_missing) {
    infoEl.innerHTML =
      '<span style="color:var(--danger);">Izin trigger belum diotorisasi. Buka editor Apps Script lalu jalankan <strong>enableAutoMonthlyTriggerMenu</strong> atau deploy ulang untuk memberi izin.</span>';
  } else {
    const parts = ['Tagihan akan otomatis dibuat setiap tanggal 1 untuk seluruh kamar berstatus Terisi.'];
    if (info.last_run) {
      parts.push('Terakhir jalan: <strong>' + escapeHtml(info.last_run) + '</strong>');
    }
    infoEl.innerHTML = parts.join(' &bull; ');
  }
}

function populatePeriodeFilter() {
  const select = document.getElementById('filterPeriode');
  const current = select.value;
  const periodes = Array.from(new Set(state.ownerData.bills.map((b) => b.periode))).sort().reverse();

  select.innerHTML =
    '<option value="">Semua Periode</option>' +
    periodes.map((p) => '<option value="' + escapeHtml(p) + '">' + escapeHtml(p) + '</option>').join('');
  if (periodes.includes(current)) {
    select.value = current;
  }
}

function renderOwnerStats() {
  const bills = state.ownerData.bills || [];
  const totalCount = bills.length;
  const lunasCount = bills.filter((b) => b.status_pembayaran === 'Lunas').length;
  const verifyCount = bills.filter((b) => b.status_pembayaran === 'Menunggu Verifikasi').length;
  const waitingCount = bills.filter((b) => b.status_pembayaran === 'Menunggu Input KWH').length;
  const totalLunasNominal = bills
    .filter((b) => b.status_pembayaran === 'Lunas')
    .reduce((acc, b) => acc + Number(b.total_tagihan || 0), 0);

  document.getElementById('ownerStatsGrid').innerHTML =
    '<div class="stat-card"><div class="stat-label">Total Tagihan</div><div class="stat-value">' + totalCount + '</div></div>' +
    '<div class="stat-card"><div class="stat-label">Menunggu Input KWH</div><div class="stat-value" style="color:var(--warning);">' + waitingCount + '</div></div>' +
    '<div class="stat-card"><div class="stat-label">Menunggu Verifikasi</div><div class="stat-value" style="color:var(--primary);">' + verifyCount + '</div></div>' +
    '<div class="stat-card"><div class="stat-label">Lunas (' + lunasCount + ')</div><div class="stat-value" style="color:var(--success);">' + formatRupiah(totalLunasNominal) + '</div></div>';
}

function renderOwnerBills() {
  const periodeFilter = document.getElementById('filterPeriode').value;
  const statusFilter = document.getElementById('filterStatus').value;
  const bills = (state.ownerData.bills || []).filter((b) => {
    if (periodeFilter && b.periode !== periodeFilter) return false;
    if (statusFilter && b.status_pembayaran !== statusFilter) return false;
    return true;
  });

  const wrap = document.getElementById('ownerBillsTableWrap');
  if (bills.length === 0) {
    wrap.innerHTML = '<p style="color:var(--text-muted);margin:8px 0;">Belum ada data tagihan sesuai filter.</p>';
    return;
  }

  const rowsHtml = bills
    .map((b) => {
      const kwhInfo =
        b.kwh_akhir !== '' && b.kwh_akhir !== null
          ? formatNumber(b.kwh_awal) + ' &rarr; ' + formatNumber(b.kwh_akhir) + '<br><small>' + formatNumber(b.kwh_terpakai) + ' KWH (' + formatRupiah(b.biaya_listrik) + ')</small>'
          : 'Awal: ' + formatNumber(b.kwh_awal) + '<br><small style="color:var(--text-muted);">Belum input akhir</small>';

      const fotoBtns =
        (b.foto_kwh_url
          ? '<button type="button" class="btn btn-outline btn-sm" onclick="previewDrivePhoto(\'' + escapeHtml(b.foto_kwh_url) + '\', \'Foto KWH - ' + escapeHtml(b.nama_kamar) + '\')">Foto KWH</button> '
          : '') +
        (b.foto_bukti_url
          ? '<button type="button" class="btn btn-outline btn-sm" onclick="previewDrivePhoto(\'' + escapeHtml(b.foto_bukti_url) + '\', \'Bukti Transfer - ' + escapeHtml(b.nama_kamar) + '\')">Bukti</button>'
          : '');

      return (
        '<tr>' +
          '<td><strong>' + escapeHtml(b.periode) + '</strong><br><small style="color:var(--text-muted);">' + escapeHtml(b.id_tagihan) + '</small></td>' +
          '<td><strong>' + escapeHtml(b.nama_kamar) + '</strong><br><small>' + escapeHtml(b.nama_penyewa) + '</small></td>' +
          '<td>' +
            '<small>Sewa: ' + formatRupiah(b.biaya_sewa) + '</small><br>' +
            '<small>Air: ' + formatRupiah(b.biaya_air) + ' | Sampah: ' + formatRupiah(b.biaya_sampah) + '</small><br>' +
            '<small>Banjar: ' + formatRupiah(b.biaya_banjar) + '</small>' +
          '</td>' +
          '<td>' + kwhInfo + '</td>' +
          '<td><strong>' + formatRupiah(b.total_tagihan) + '</strong></td>' +
          '<td>' + (fotoBtns || '<small style="color:var(--text-muted);">-</small>') + '</td>' +
          '<td>' + statusBadge(b.status_pembayaran) + (b.tanggal_bayar ? '<br><small>' + escapeHtml(b.tanggal_bayar) + '</small>' : '') + '</td>' +
          '<td><div class="actions-cell">' +
            (b.status_pembayaran !== 'Lunas'
              ? '<button type="button" class="btn btn-success btn-sm" onclick="changeBillStatus(\'' + escapeHtml(b.id_tagihan) + '\', \'Lunas\')">Tandai Lunas</button>'
              : '<button type="button" class="btn btn-outline btn-sm" onclick="changeBillStatus(\'' + escapeHtml(b.id_tagihan) + '\', \'Menunggu Verifikasi\')">Batal Lunas</button>') +
            '<button type="button" class="btn btn-outline btn-sm" onclick="openBillModal(\'' + escapeHtml(b.id_tagihan) + '\')">Edit</button>' +
            '<button type="button" class="btn btn-danger btn-sm" onclick="removeBill(\'' + escapeHtml(b.id_tagihan) + '\')">Hapus</button>' +
          '</div></td>' +
        '</tr>'
      );
    })
    .join('');

  wrap.innerHTML =
    '<table>' +
      '<thead><tr>' +
        '<th>Periode</th><th>Kamar</th><th>Rincian Tetap</th><th>Listrik (KWH)</th><th>Total</th><th>Foto</th><th>Status</th><th>Aksi</th>' +
      '</tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
    '</table>';
}

function renderOwnerRooms() {
  const rooms = state.ownerData.rooms || [];
  const wrap = document.getElementById('ownerRoomsTableWrap');
  if (rooms.length === 0) {
    wrap.innerHTML = '<p style="color:var(--text-muted);">Belum ada data kamar.</p>';
    return;
  }

  const rowsHtml = rooms
    .map((r) =>
      '<tr>' +
        '<td><strong>' + escapeHtml(r.id_kamar) + '</strong><br>' + escapeHtml(r.nama_kamar) + '</td>' +
        '<td>' + escapeHtml(r.nama_penyewa || '-') + '<br><small style="color:var(--text-muted);">' + escapeHtml(r.no_wa || '-') + '</small></td>' +
        '<td>' + formatRupiah(r.biaya_sewa) + '</td>' +
        '<td><small>Air: ' + formatRupiah(r.biaya_air) + '<br>Sampah: ' + formatRupiah(r.biaya_sampah) + '<br>Banjar: ' + formatRupiah(r.biaya_banjar) + '</small></td>' +
        '<td><strong>' + formatNumber(r.kwh_awal_terakhir) + ' KWH</strong></td>' +
        '<td>' + (r.pin_penyewa ? '<code>' + escapeHtml(r.pin_penyewa) + '</code>' : '<small>-</small>') + '</td>' +
        '<td><span class="badge ' + (r.status_kamar === 'Terisi' ? 'badge-success' : 'badge-neutral') + '">' + escapeHtml(r.status_kamar) + '</span></td>' +
        '<td><div class="actions-cell">' +
          '<button type="button" class="btn btn-outline btn-sm" onclick="openRoomModal(\'' + escapeHtml(r.id_kamar) + '\')">Edit</button>' +
          '<button type="button" class="btn btn-danger btn-sm" onclick="removeRoom(\'' + escapeHtml(r.id_kamar) + '\')">Hapus</button>' +
        '</div></td>' +
      '</tr>'
    )
    .join('');

  wrap.innerHTML =
    '<table>' +
      '<thead><tr>' +
        '<th>Kamar</th><th>Penyewa</th><th>Sewa</th><th>Air / Sampah / Banjar</th><th>KWH Awal</th><th>PIN</th><th>Status</th><th>Aksi</th>' +
      '</tr></thead>' +
      '<tbody>' + rowsHtml + '</tbody>' +
    '</table>';
}

function fillSettingsForm() {
  const s = state.ownerData.settings;
  document.getElementById('setNamaKos').value = s.nama_kos || '';
  document.getElementById('setTarifKwh').value = s.tarif_kwh || 0;
  document.getElementById('setBiayaAir').value = s.biaya_air_default || 0;
  document.getElementById('setBiayaSampah').value = s.biaya_sampah_default || 0;
  document.getElementById('setBiayaBanjar').value = s.biaya_banjar_default || 0;
  document.getElementById('setPinOwner').value = s.pin_owner || '';
  document.getElementById('setFolderFotoId').value = s.folder_foto_id || '';
  document.getElementById('setInfoRekening').value = s.info_rekening || '';
}

async function handleSaveSettings() {
  const newPin = document.getElementById('setPinOwner').value.trim();
  if (!newPin) {
    showToast('PIN Owner tidak boleh kosong.', 'error');
    return;
  }

  const payload = {
    nama_kos: document.getElementById('setNamaKos').value,
    tarif_kwh: document.getElementById('setTarifKwh').value,
    biaya_air_default: document.getElementById('setBiayaAir').value,
    biaya_sampah_default: document.getElementById('setBiayaSampah').value,
    biaya_banjar_default: document.getElementById('setBiayaBanjar').value,
    pin_owner: newPin,
    folder_foto_id: document.getElementById('setFolderFotoId').value,
    info_rekening: document.getElementById('setInfoRekening').value
  };

  setLoading(true, 'Menyimpan pengaturan...');
  try {
    const data = await callApi('saveSettings', state.ownerPin, payload);
    state.ownerPin = newPin;
    state.ownerData = data;
    renderOwnerAll();
    loadInitialData();
    showToast('Pengaturan berhasil disimpan.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan pengaturan', 'error');
  } finally {
    setLoading(false);
  }
}

// ============================================================================
// OWNER MODALS: KAMAR & TAGIHAN
// ============================================================================

function openRoomModal(idKamar) {
  const s = state.ownerData.settings;
  const room = idKamar ? state.ownerData.rooms.find((r) => r.id_kamar === idKamar) : null;

  document.getElementById('roomModalTitle').textContent = room ? 'Edit Kamar ' + room.id_kamar : 'Tambah Kamar Baru';
  const idInput = document.getElementById('rmId');
  idInput.value = room ? room.id_kamar : '';
  idInput.readOnly = Boolean(room);

  document.getElementById('rmNama').value = room ? room.nama_kamar : '';
  document.getElementById('rmPenyewa').value = room ? room.nama_penyewa : '';
  document.getElementById('rmWa').value = room ? room.no_wa : '';
  document.getElementById('rmSewa').value = room ? room.biaya_sewa : 1000000;
  document.getElementById('rmAir').value = room ? room.biaya_air : s.biaya_air_default;
  document.getElementById('rmSampah').value = room ? room.biaya_sampah : s.biaya_sampah_default;
  document.getElementById('rmBanjar').value = room ? room.biaya_banjar : s.biaya_banjar_default;
  document.getElementById('rmKwhAwal').value = room ? room.kwh_awal_terakhir : 0;
  document.getElementById('rmPin').value = room ? room.pin_penyewa : '';
  document.getElementById('rmStatus').value = room ? room.status_kamar : 'Terisi';

  document.getElementById('roomModalBackdrop').classList.remove('hidden');
}

async function handleSaveRoom() {
  const payload = {
    id_kamar: document.getElementById('rmId').value.trim(),
    nama_kamar: document.getElementById('rmNama').value.trim(),
    nama_penyewa: document.getElementById('rmPenyewa').value.trim(),
    no_wa: document.getElementById('rmWa').value.trim(),
    biaya_sewa: document.getElementById('rmSewa').value,
    biaya_air: document.getElementById('rmAir').value,
    biaya_sampah: document.getElementById('rmSampah').value,
    biaya_banjar: document.getElementById('rmBanjar').value,
    kwh_awal_terakhir: document.getElementById('rmKwhAwal').value,
    pin_penyewa: document.getElementById('rmPin').value.trim(),
    status_kamar: document.getElementById('rmStatus').value
  };

  if (!payload.id_kamar) {
    showToast('ID Kamar wajib diisi.', 'error');
    return;
  }

  setLoading(true, 'Menyimpan data kamar...');
  try {
    const data = await callApi('saveRoom', state.ownerPin, payload);
    state.ownerData = data;
    closeModal('roomModalBackdrop');
    renderOwnerAll();
    loadInitialData();
    showToast('Data kamar berhasil disimpan.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan kamar', 'error');
  } finally {
    setLoading(false);
  }
}

async function removeRoom(idKamar) {
  if (!confirm('Hapus data kamar ' + idKamar + '?')) return;
  setLoading(true, 'Menghapus kamar...');
  try {
    const data = await callApi('deleteRoom', state.ownerPin, idKamar);
    state.ownerData = data;
    renderOwnerAll();
    loadInitialData();
    showToast('Kamar berhasil dihapus.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menghapus kamar', 'error');
  } finally {
    setLoading(false);
  }
}

async function handleGenerateBills() {
  const periode = document.getElementById('generatePeriodeInput').value;
  if (!periode) {
    showToast('Pilih periode bulan terlebih dahulu.', 'error');
    return;
  }

  setLoading(true, 'Membuat tagihan bulanan...');
  try {
    const data = await callApi('generateMonthlyBills', state.ownerPin, periode, false);
    state.ownerData = data;
    renderOwnerAll();
    showToast(data.message || 'Tagihan berhasil dibuat.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal membuat tagihan', 'error');
  } finally {
    setLoading(false);
  }
}

async function toggleAutoTrigger(enabled) {
  const hour = Number(document.getElementById('autoTriggerHourSelect').value || 1);
  setLoading(true, enabled ? 'Mengaktifkan jadwal otomatis tanggal 1...' : 'Menonaktifkan jadwal otomatis...');
  try {
    const data = await callApi('setAutoMonthlyTrigger', state.ownerPin, enabled, hour);
    state.ownerData = data;
    renderOwnerAll();
    showToast(data.message || 'Jadwal otomatis diperbarui.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal mengatur jadwal otomatis', 'error');
  } finally {
    setLoading(false);
  }
}

function openBillModal(idTagihan) {
  const rooms = state.ownerData.rooms || [];
  const kamarSelect = document.getElementById('blKamar');
  kamarSelect.innerHTML = rooms
    .map((r) => '<option value="' + escapeHtml(r.id_kamar) + '">' + escapeHtml(r.nama_kamar) + ' - ' + escapeHtml(r.nama_penyewa) + '</option>')
    .join('');

  const bill = idTagihan ? state.ownerData.bills.find((b) => b.id_tagihan === idTagihan) : null;
  document.getElementById('billModalTitle').textContent = bill ? 'Edit Tagihan ' + bill.id_tagihan : 'Buat Tagihan Satuan';
  document.getElementById('blIdTagihan').value = bill ? bill.id_tagihan : '';
  document.getElementById('blPeriode').value = bill ? bill.periode : (document.getElementById('generatePeriodeInput').value || '');

  if (bill) {
    kamarSelect.value = bill.id_kamar;
    document.getElementById('blSewa').value = bill.biaya_sewa;
    document.getElementById('blAir').value = bill.biaya_air;
    document.getElementById('blSampah').value = bill.biaya_sampah;
    document.getElementById('blBanjar').value = bill.biaya_banjar;
    document.getElementById('blKwhAwal').value = bill.kwh_awal;
    document.getElementById('blTarifKwh').value = bill.tarif_kwh;
    document.getElementById('blKwhAkhir').value = bill.kwh_akhir !== '' ? bill.kwh_akhir : '';
    document.getElementById('blStatus').value = bill.status_pembayaran;
    document.getElementById('blCatatan').value = bill.catatan || '';
  } else {
    onBillRoomSelectChange();
    document.getElementById('blKwhAkhir').value = '';
    document.getElementById('blStatus').value = 'Menunggu Input KWH';
    document.getElementById('blCatatan').value = '';
  }

  document.getElementById('billModalBackdrop').classList.remove('hidden');
}

function onBillRoomSelectChange() {
  if (document.getElementById('blIdTagihan').value) return;
  const idKamar = document.getElementById('blKamar').value;
  const room = state.ownerData.rooms.find((r) => r.id_kamar === idKamar);
  if (!room) return;

  document.getElementById('blSewa').value = room.biaya_sewa;
  document.getElementById('blAir').value = room.biaya_air;
  document.getElementById('blSampah').value = room.biaya_sampah;
  document.getElementById('blBanjar').value = room.biaya_banjar;
  document.getElementById('blKwhAwal').value = room.kwh_awal_terakhir;
  document.getElementById('blTarifKwh').value = state.ownerData.settings.tarif_kwh;
}

async function handleSaveBill() {
  const payload = {
    id_tagihan: document.getElementById('blIdTagihan').value,
    periode: document.getElementById('blPeriode').value,
    id_kamar: document.getElementById('blKamar').value,
    biaya_sewa: document.getElementById('blSewa').value,
    biaya_air: document.getElementById('blAir').value,
    biaya_sampah: document.getElementById('blSampah').value,
    biaya_banjar: document.getElementById('blBanjar').value,
    kwh_awal: document.getElementById('blKwhAwal').value,
    tarif_kwh: document.getElementById('blTarifKwh').value,
    kwh_akhir: document.getElementById('blKwhAkhir').value,
    status_pembayaran: document.getElementById('blStatus').value,
    catatan: document.getElementById('blCatatan').value,
    sync_room_kwh: document.getElementById('blSyncKwh').checked
  };

  if (!payload.periode || !payload.id_kamar) {
    showToast('Periode dan kamar wajib dipilih.', 'error');
    return;
  }

  setLoading(true, 'Menyimpan tagihan...');
  try {
    const data = await callApi('saveSingleBill', state.ownerPin, payload);
    state.ownerData = data;
    closeModal('billModalBackdrop');
    renderOwnerAll();
    showToast('Tagihan berhasil disimpan.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menyimpan tagihan', 'error');
  } finally {
    setLoading(false);
  }
}

async function changeBillStatus(idTagihan, newStatus) {
  setLoading(true, 'Memperbarui status pembayaran...');
  try {
    const data = await callApi('updateBillStatus', state.ownerPin, idTagihan, newStatus);
    state.ownerData = data;
    renderOwnerAll();
    showToast('Status tagihan diubah menjadi: ' + newStatus, 'success');
  } catch (err) {
    showToast(err.message || 'Gagal mengubah status', 'error');
  } finally {
    setLoading(false);
  }
}

async function removeBill(idTagihan) {
  if (!confirm('Hapus tagihan ' + idTagihan + '?')) return;
  setLoading(true, 'Menghapus tagihan...');
  try {
    const data = await callApi('deleteBill', state.ownerPin, idTagihan);
    state.ownerData = data;
    renderOwnerAll();
    showToast('Tagihan berhasil dihapus.', 'success');
  } catch (err) {
    showToast(err.message || 'Gagal menghapus tagihan', 'error');
  } finally {
    setLoading(false);
  }
}

async function previewDrivePhoto(fileUrl, title) {
  document.getElementById('photoModalTitle').textContent = title || 'Preview Foto';
  document.getElementById('photoModalBody').innerHTML = '<p style="color:var(--text-muted);">Memuat foto dari Google Drive...</p>';
  document.getElementById('photoModalBackdrop').classList.remove('hidden');

  try {
    const dataUrl = await callApi('getDriveImageDataUrl', state.ownerPin, fileUrl);
    document.getElementById('photoModalBody').innerHTML =
      '<img src="' + dataUrl + '" style="max-width:100%;max-height:70vh;border-radius:8px;border:1px solid var(--border);" alt="Foto Meteran">' +
      '<div style="margin-top:12px;"><a href="' + escapeHtml(fileUrl) + '" target="_blank" rel="noopener" class="btn btn-outline btn-sm">Buka di Google Drive</a></div>';
  } catch (err) {
    document.getElementById('photoModalBody').innerHTML =
      '<p style="color:var(--danger);">' + escapeHtml(err.message || 'Gagal memuat foto') + '</p>' +
      '<a href="' + escapeHtml(fileUrl) + '" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Buka Link Google Drive</a>';
  }
}

// ============================================================================
// UTILITIES
// ============================================================================

function compressImageToDataUrl(file, maxSize, quality) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxSize || h > maxSize) {
          if (w > h) {
            h = Math.round((h * maxSize) / w);
            w = maxSize;
          } else {
            w = Math.round((w * maxSize) / h);
            h = maxSize;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function setLoading(show, text) {
  document.getElementById('loadingText').textContent = text || 'Memproses...';
  document.getElementById('loadingOverlay').classList.toggle('hidden', !show);
}

let toastTimer = null;
function showToast(message, type) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'toast ' + (type || 'info');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 4200);
}

function statusBadge(status) {
  if (status === 'Lunas') return '<span class="badge badge-success">Lunas</span>';
  if (status === 'Menunggu Verifikasi') return '<span class="badge badge-info">Menunggu Verifikasi</span>';
  return '<span class="badge badge-warning">Menunggu Input KWH</span>';
}

function formatRupiah(amount) {
  return 'Rp ' + Math.round(Number(amount || 0)).toLocaleString('id-ID');
}

function formatNumber(val) {
  return Number(val || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
