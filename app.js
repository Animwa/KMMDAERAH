const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwM_3Qqta69G-kvWAJGSfw7uWtYZUNaBMU-LnIXGo_F1OHaGXTEl_RqZ0J-vvSf3laE/exec";
const PUBLIC_DATA_CACHE_KEY = "kmm_public_data_v1";

let appData = {
  pengurus: [],
  tupoksi: [],
  agenda: [],
  piket: [],
  tupoksiPiket: [],
  panitia: [],
  monitoring: []
};
let currentAdminTab = "Pengurus";
let currentAgendaFilter = "all";
let publicDataLoaded = false;
let publicFetchInProgress = false;
let pendingAdminDraft = null;
let adminMutationPending = false;
let deferredInstallPrompt = null;
let confirmResolver = null;
let modalReturnFocus = null;
let confirmReturnFocus = null;

document.getElementById("year-now").textContent = new Date().getFullYear();

// 1. SHORTCUT AKSES ADMIN (Ctrl+Alt+M) & TRIGGER 5x KLIK
(function initAdminTriggers() {
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.altKey && (e.key === "m" || e.key === "M")) {
      e.preventDefault();
      openAdminAccess();
    }
  });

  let clickCount = 0;
  let clickTimer = null;
  [document.getElementById("secret-admin-trigger"), document.getElementById("hero-title-trigger")].forEach((el) => {
    if (!el) return;
    el.addEventListener("click", () => {
      clickCount++;
      if (clickCount === 1) {
        clickTimer = setTimeout(() => {
          clickCount = 0;
        }, 3000);
      }
      if (clickCount >= 5) {
        clearTimeout(clickTimer);
        clickCount = 0;
        openAdminAccess();
      }
    });
  });
})();

// 2. FETCH DATA PUBLIK
function normalizePublicData(data) {
  const keys = ["pengurus", "tupoksi", "agenda", "piket", "tupoksiPiket", "panitia", "monitoring"];
  return Object.fromEntries(keys.map(key => [key, Array.isArray(data && data[key]) ? data[key] : []]));
}

function renderPublicData(data) {
  appData = normalizePublicData(data);
  publicDataLoaded = true;
  updateDashboardStats();
  populateDesaFilter();
  renderPengurus();
  renderTupoksi();
  renderAgenda();
  renderPiket();
  renderTupoksiPiket();
  renderPanitia();
  renderMonitoring();

  if (!document.getElementById("admin-panel-modal").classList.contains("hidden")) {
    renderAdminDataList();
  }
}

function readCachedPublicData() {
  try {
    const stored = localStorage.getItem(PUBLIC_DATA_CACHE_KEY);
    if (!stored) return null;
    const cached = JSON.parse(stored);
    if (!cached || !cached.data || typeof cached.updatedAt !== "number") return null;
    return cached;
  } catch {
    return null;
  }
}

function updateConnectionStatus(state, message) {
  const status = document.getElementById("connection-status");
  const label = document.getElementById("connection-status-text");
  status.dataset.state = state;
  label.textContent = message;
}

function loadCachedPublicData() {
  const cached = readCachedPublicData();
  if (!cached) return false;
  renderPublicData(cached.data);
  const updated = new Date(cached.updatedAt).toLocaleString("id-ID");
  updateConnectionStatus(navigator.onLine ? "cached" : "offline", `Data cache · diperbarui ${updated}`);
  return true;
}

async function fetchAllData(options = {}) {
  if (publicFetchInProgress) return false;
  publicFetchInProgress = true;
  const refreshButton = document.getElementById("btn-refresh-data");
  if (refreshButton) refreshButton.disabled = true;
  updateConnectionStatus("loading", "Memperbarui data publik...");

  try {
    const response = await fetch(SCRIPT_URL, { method: "GET", cache: "no-store" });
    if (!response.ok) throw new Error("Server tidak dapat dijangkau.");
    const result = await response.json();

    if (result.status !== "success" || !result.data || typeof result.data !== "object") {
      throw new Error("Format data server tidak valid.");
    }
    const data = normalizePublicData(result.data);
    const updatedAt = Date.now();
    renderPublicData(data);
    try {
      localStorage.setItem(PUBLIC_DATA_CACHE_KEY, JSON.stringify({ data, updatedAt }));
    } catch {
      showToast("Data berhasil dimuat, tetapi cache lokal tidak dapat diperbarui.", "error");
    }
    updateConnectionStatus("online", `Data diperbarui ${new Date(updatedAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`);
    if (options.announce) showToast("Data publik berhasil diperbarui.", "success");
    return true;
  } catch {
    const hasCachedData = publicDataLoaded || loadCachedPublicData();
    const message = hasCachedData
      ? "Offline atau server tidak tersedia · menampilkan cache terakhir"
      : "Data belum tersedia · periksa koneksi lalu coba lagi";
    if (!hasCachedData) renderPublicData({});
    updateConnectionStatus(navigator.onLine ? "error" : "offline", message);
    if (options.announce || !hasCachedData) {
      showToast(hasCachedData ? "Tidak dapat memperbarui data. Cache terakhir tetap digunakan." : "Data belum dapat dimuat. Periksa koneksi Anda.", "error");
    }
    return false;
  } finally {
    publicFetchInProgress = false;
    if (refreshButton) refreshButton.disabled = false;
  }
}

function showInitialSkeletons() {
  if (publicDataLoaded) return;
  const skeleton = `<div class="skeleton-card" aria-hidden="true"><span></span><span></span><span></span></div>`;
  ["tupoksi-container", "agenda-container", "tupoksi-piket-container", "piket-container", "panitia-container", "monitoring-container"]
    .forEach(id => {
      document.getElementById(id).innerHTML = skeleton.repeat(3);
    });
  document.getElementById("table-pengurus-body").innerHTML =
    `<tr>${Array.from({ length: 5 }, () => `<td><span class="loading-skeleton">&nbsp;</span></td>`).join("")}</tr>`;
}

function updateDashboardStats() {
  document.getElementById("stat-pengurus").textContent = appData.pengurus.length;
  document.getElementById("stat-piket").textContent = appData.piket.length;
  document.getElementById("stat-panitia").textContent = appData.panitia.length;
  document.getElementById("stat-monitoring").textContent = appData.monitoring.length;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = appData.agenda
    .map((item, index) => ({ item, index, date: parseLocalDate(item.Tanggal) }))
    .filter(entry => entry.date && entry.date >= today)
    .sort((a, b) => a.date - b.date || a.index - b.index);
  const highlightEl = document.getElementById("highlight-agenda");

  if (upcoming.length > 0) {
    const nearest = upcoming[0];
    const activity = String(nearest.item.Kegiatan || "Agenda kegiatan").trim();
    const date = new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(nearest.date);
    highlightEl.textContent = `${activity} · ${date}`;
  } else {
    highlightEl.textContent = "Belum ada agenda mendatang.";
  }
}

function parseLocalDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
  return date;
}

function populateDesaFilter() {
  const select = document.getElementById("filter-desa");
  const currentVal = select.value;
  const desaSet = new Set(appData.pengurus.map((p) => String(p.Desa || "").trim()).filter(Boolean));
  select.replaceChildren(new Option("Semua Desa", ""));
  [...desaSet].sort((a, b) => a.localeCompare(b, "id")).forEach((desa) => {
    select.add(new Option(desa, desa));
  });
  select.value = [...desaSet].includes(currentVal) ? currentVal : "";
}

function renderPengurus() {
  const tbody = document.getElementById("table-pengurus-body");
  const keyword = document.getElementById("search-pengurus").value.trim().toLocaleLowerCase("id");
  const filterDesa = document.getElementById("filter-desa").value;

  const filtered = appData.pengurus.filter((item) => {
    const matchText =
      String(item.Nama || "").toLocaleLowerCase("id").includes(keyword) ||
      String(item.Dapukan || "").toLocaleLowerCase("id").includes(keyword) ||
      String(item.Kelompok || "").toLocaleLowerCase("id").includes(keyword) ||
      String(item.Desa || "").toLocaleLowerCase("id").includes(keyword);
    const matchDesa = filterDesa === "" || String(item.Desa || "") === filterDesa;
    return matchText && matchDesa;
  });
  tbody.setAttribute("aria-busy", "false");

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="py-10 text-center text-slate-400">Data pengurus tidak ditemukan.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (item, index) => `
    <tr class="hover:bg-emerald-50/50 transition">
      <td class="py-3.5 px-6 text-slate-500 font-medium">${index + 1}</td>
      <td class="py-3.5 px-6 font-bold text-slate-900">${escapeHtml(item.Nama)}</td>
      <td class="py-3.5 px-6"><span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-900 font-semibold text-xs">${escapeHtml(item.Dapukan)}</span></td>
      <td class="py-3.5 px-6 text-slate-700">${escapeHtml(item.Desa)}</td>
      <td class="py-3.5 px-6 text-slate-700">${escapeHtml(item.Kelompok)}</td>
    </tr>
  `
    )
    .join("");
}

document.getElementById("search-pengurus").addEventListener("input", renderPengurus);
document.getElementById("filter-desa").addEventListener("change", renderPengurus);

// Render Tupoksi Pengurus
function renderTupoksi() {
  const container = document.getElementById("tupoksi-container");
  if (appData.tupoksi.length === 0) {
    container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400">Belum ada rincian tupoksi.</div>`;
    return;
  }
  container.innerHTML = appData.tupoksi
    .map((item) => {
      const lines = String(item.Tupoksi || "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      const listHtml = lines
        .map(
          (line, idx) => `
      <li class="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed py-0.5">
        <span class="text-amber-700 font-extrabold min-w-[1.25rem]">${idx + 1}.</span>
        <span>${escapeHtml(line.replace(/^([-•*]|\d+[\.\)])\s*/, ""))}</span>
      </li>
    `
        )
        .join("");

      return `
      <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <div class="flex items-center gap-3 border-b border-slate-100 pb-3 mb-4">
          <div class="w-9 h-9 rounded-lg bg-emerald-900 text-amber-400 flex items-center justify-center font-bold text-sm shrink-0">📋</div>
          <h3 class="font-bold text-lg text-emerald-950">${escapeHtml(item.Dapukan)}</h3>
        </div>
        <ol class="space-y-2 list-none">${listHtml}</ol>
      </div>
    `;
    })
    .join("");
}

function filterAgenda(type) {
  currentAgendaFilter = ["all", "upcoming", "past"].includes(type) ? type : "all";
  document.querySelectorAll(".agenda-filter-btn").forEach((btn) => {
    const active = btn.dataset.filter === currentAgendaFilter;
    btn.setAttribute("aria-pressed", String(active));
    btn.className = active
      ? "agenda-filter-btn px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-900 text-white transition"
      : "agenda-filter-btn px-4 py-2 rounded-xl text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition";
  });
  renderAgenda();
}

function renderAgenda() {
  const container = document.getElementById("agenda-container");
  const today = getLocalISODate();
  const filtered = appData.agenda.filter((item) => {
    const tgl = String(item.Tanggal || "");
    if (currentAgendaFilter === "upcoming") return tgl >= today;
    if (currentAgendaFilter === "past") return tgl < today;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400">Tidak ada agenda kegiatan.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const isUpcoming = String(item.Tanggal || "") >= today;
      return `
      <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between gap-2 mb-3">
            <span class="text-xs font-bold px-2.5 py-1 rounded-full ${isUpcoming ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">${isUpcoming ? "Akan Datang" : "Terlaksana"}</span>
            <span class="text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">${escapeHtml(formatTanggalIndo(item.Tanggal))}</span>
          </div>
          <h3 class="font-bold text-lg text-slate-900 mb-2">${escapeHtml(item.Kegiatan)}</h3>
          ${item.WaktuTempat ? `<p class="text-xs font-medium text-emerald-700 mb-2">📍 ${escapeHtml(item.WaktuTempat)}</p>` : ""}
          <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(item.Keterangan || "-")}</p>
        </div>
      </div>
    `;
    })
    .join("");
}

// Render Tupoksi Piket
function renderTupoksiPiket() {
  const container = document.getElementById("tupoksi-piket-container");
  if (appData.tupoksiPiket.length === 0) {
    container.innerHTML = `<div class="col-span-full py-6 text-center text-slate-400 bg-white rounded-2xl border border-slate-200">Belum ada panduan tupoksi piket.</div>`;
    return;
  }

  container.innerHTML = appData.tupoksiPiket
    .map((item) => {
      const lines = String(item.IsiTupoksi || "")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const listHtml = lines
        .map(
          (line, idx) => `
      <li class="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed py-0.5">
        <span class="text-emerald-800 font-extrabold min-w-[1.25rem]">${idx + 1}.</span>
        <span>${escapeHtml(line.replace(/^([-•*]|\d+[\.\)])\s*/, ""))}</span>
      </li>
    `
        )
        .join("");

      return `
      <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm">
        <h4 class="font-bold text-base text-emerald-950 mb-3 flex items-center gap-2">
          <svg class="w-4 h-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
          ${escapeHtml(item.JudulBagian)}
        </h4>
        <ol class="space-y-2 list-none">${listHtml}</ol>
      </div>
    `;
    })
    .join("");
}

// Render Jadwal Piket Bulanan (Maksimal 3 Bulan Terbaru)
function getPiketPeriodSortKey(value) {
  const period = String(value || "").trim();
  const iso = period.match(/^(\d{4})-(\d{2})$/);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) {
    return Number(iso[1]) * 12 + Number(iso[2]) - 1;
  }
  const match = period.toLocaleLowerCase("id").match(/^([a-z]+)\s+(\d{4})$/);
  if (!match) return null;
  const monthIndex = {
    januari: 0, jan: 0, februari: 1, feb: 1, maret: 2, mar: 2,
    april: 3, apr: 3, mei: 4, juni: 5, jun: 5, juli: 6, jul: 6,
    agustus: 7, agu: 7, agt: 7, september: 8, sep: 8,
    oktober: 9, okt: 9, november: 10, nov: 10, desember: 11, des: 11
  }[match[1]];
  return monthIndex === undefined ? null : Number(match[2]) * 12 + monthIndex;
}

function renderPiket() {
  const container = document.getElementById("piket-container");
  if (appData.piket.length === 0) {
    container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400">Belum ada jadwal piket bulanan.</div>`;
    return;
  }

  const latestPiket = appData.piket
    .map((item, index) => ({ item, index, period: getPiketPeriodSortKey(item.Bulan) }))
    .sort((a, b) => {
      if (a.period === null && b.period === null) return b.index - a.index;
      if (a.period === null) return 1;
      if (b.period === null) return -1;
      return b.period - a.period;
    })
    .slice(0, 3)
    .map(entry => entry.item);

  container.innerHTML = latestPiket
    .map((item) => {
      const petugasList = String(item.NamaPetugas || "")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const petugasHtml = petugasList
        .map(
          (p, idx) => `
      <li class="text-sm sm:text-base font-bold text-slate-900 flex items-start gap-2.5 py-1">
        <span class="text-emerald-700 font-extrabold min-w-[1.25rem]">${idx + 1}.</span>
        <span>${escapeHtml(p.replace(/^([-•*]|\d+[\.\)])\s*/, ""))}</span>
      </li>
    `
        )
        .join("");

      const catatanList = String(item.CatatanTugas || "Menjaga kebersihan dan ketertiban sekretariat.")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      const catatanHtml = catatanList
        .map(
          (c, idx) => `
      <li class="flex items-start gap-2 text-xs sm:text-sm text-emerald-900 leading-relaxed py-0.5">
        <span class="text-emerald-800 font-bold min-w-[1.1rem]">${idx + 1}.</span>
        <span>${escapeHtml(c.replace(/^([-•*]|\d+[\.\)])\s*/, ""))}</span>
      </li>
    `
        )
        .join("");

      return `
      <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex justify-center mb-5">
            <span class="px-4 py-1.5 rounded-full bg-amber-100 text-amber-900 font-extrabold text-xs sm:text-sm tracking-wide uppercase shadow-sm">
              Periode: ${escapeHtml(item.Bulan)}
            </span>
          </div>

          <div class="mb-5">
            <p class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Anggota Terjadwal:</p>
            <ol class="space-y-1 bg-slate-50/80 p-3.5 rounded-xl border border-slate-100 list-none">${petugasHtml || "<li>-</li>"}</ol>
          </div>
        </div>

        <div class="bg-emerald-50/80 border border-emerald-100 p-4 rounded-xl mt-2">
          <p class="text-xs font-bold text-emerald-950 uppercase tracking-wider mb-2 flex items-center gap-1.5">
            <svg class="w-4 h-4 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            Catatan Tugas Piket:
          </p>
          <ol class="space-y-1 list-none">${catatanHtml}</ol>
        </div>
      </div>
    `;
    })
    .join("");
}

// Render Panitia Kecil
function renderPanitia() {
  const container = document.getElementById("panitia-container");
  if (appData.panitia.length === 0) {
    container.innerHTML = `<div class="col-span-full py-10 text-center text-slate-400">Belum ada data panitia kecil.</div>`;
    return;
  }

  container.innerHTML = appData.panitia
    .map((item) => {
      const panitiaList = String(item.DaftarPanitia || "")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const panitiaHtml = panitiaList
        .map((p) => `<span class="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">${escapeHtml(p)}</span>`)
        .join("");

      return `
      <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
        <div>
          <h3 class="font-bold text-lg text-slate-900 mb-2">${escapeHtml(item.NamaKegiatan)}</h3>
          <p class="text-xs text-slate-500 mb-4">${escapeHtml(item.Keterangan || "-")}</p>
          <div class="mb-2">
            <p class="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Daftar Panitia:</p>
            <div class="flex flex-wrap gap-1.5">${panitiaHtml || "-"}</div>
          </div>
        </div>
      </div>
    `;
    })
    .join("");
}

// Render Monitoring (Validasi Protokol HTTP/HTTPS)
function renderMonitoring() {
  const container = document.getElementById("monitoring-container");
  if (appData.monitoring.length === 0) {
    container.innerHTML = `<div class="col-span-full py-10 text-center text-emerald-300">Belum ada tautan monitoring.</div>`;
    return;
  }

  const cards = appData.monitoring
    .map((item) => {
      const safeUrl = sanitizeUrl(item.Link, "");
      if (!safeUrl) return "";
      return `
      <div class="bg-emerald-900/70 border border-emerald-800 rounded-2xl p-6 flex flex-col justify-between items-center text-center hover:border-amber-400/50 transition">
        <div class="w-full">
          <h3 class="font-bold text-lg text-white mb-6 leading-snug px-2">${escapeHtml(item.Kegiatan)}</h3>
        </div>
        <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-emerald-950 font-bold text-sm text-center transition flex items-center justify-center gap-2 shadow-md">
          <span>Buka Tautan Kegiatan</span>
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
        </a>
      </div>
    `;
    })
    .filter(Boolean);
  container.innerHTML = cards.length
    ? cards.join("")
    : `<div class="col-span-full py-10 text-center text-emerald-300">Belum ada tautan monitoring dengan URL yang valid.</div>`;
}

// 3. ADMIN & CRUD
function openAdminAccess() {
  modalReturnFocus = document.activeElement;
  const token = sessionStorage.getItem("kmm_admin_token");
  if (token) {
    openAdminPanel();
  } else {
    openLoginModal();
  }
}

function openLoginModal() {
  modalReturnFocus = document.activeElement;
  const error = document.getElementById("login-error-msg");
  error.textContent = "";
  error.classList.add("hidden");
  document.getElementById("admin-pin-input").value = "";
  document.getElementById("admin-login-modal").classList.remove("hidden");
  document.getElementById("admin-pin-input").focus();
}

function closeLoginModal() {
  document.getElementById("admin-login-modal").classList.add("hidden");
  if (modalReturnFocus && typeof modalReturnFocus.focus === "function") modalReturnFocus.focus();
}

function openAdminPanel(options = {}) {
  document.getElementById("admin-login-modal").classList.add("hidden");
  document.getElementById("admin-panel-modal").classList.remove("hidden");
  document.getElementById("admin-panel-title").focus();
  if (options.draft) {
    restoreAdminDraft(options.draft);
  } else {
    switchAdminTab("Pengurus");
  }
}

function closeAdminPanel() {
  document.getElementById("admin-panel-modal").classList.add("hidden");
  if (modalReturnFocus && typeof modalReturnFocus.focus === "function") modalReturnFocus.focus();
}

async function logoutAdmin() {
  const token = sessionStorage.getItem("kmm_admin_token");
  sessionStorage.removeItem("kmm_admin_token");
  closeAdminPanel();
  pendingAdminDraft = null;
  showToast("Sesi admin diakhiri.", "success");
  if (!token || !navigator.onLine) return;
  try {
    const response = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "logout", token })
    });
    const result = await response.json();
    if (result.status !== "success") showToast("Sesi lokal berakhir; token server akan kedaluwarsa otomatis.", "error");
  } catch {
    showToast("Sesi lokal berakhir; token server akan kedaluwarsa otomatis.", "error");
  }
}

function handleUnauthorizedSession() {
  if (!document.getElementById("admin-panel-modal").classList.contains("hidden")) {
    pendingAdminDraft = captureAdminDraft();
  }
  sessionStorage.removeItem("kmm_admin_token");
  closeAdminPanel();
  openLoginModal();
  showToast("Sesi admin berakhir. Masuk kembali; isian formulir tetap disimpan sementara.", "error");
}

function showToast(message, type = "info") {
  const region = document.getElementById("toast-region");
  const toast = document.createElement("div");
  toast.className = "toast-message";
  toast.dataset.type = type;
  toast.textContent = String(message || "");
  region.appendChild(toast);
  window.setTimeout(() => toast.remove(), 4800);
}

function showConfirmModal(message) {
  const modal = document.getElementById("confirm-modal");
  if (confirmResolver) confirmResolver(false);
  confirmReturnFocus = document.activeElement;
  document.getElementById("confirm-message").textContent = String(message || "");
  modal.classList.remove("hidden");
  document.getElementById("confirm-cancel").focus();
  return new Promise(resolve => {
    confirmResolver = resolve;
  });
}

function resolveConfirmModal(confirmed) {
  if (!confirmResolver) return;
  const resolve = confirmResolver;
  confirmResolver = null;
  document.getElementById("confirm-modal").classList.add("hidden");
  if (confirmReturnFocus && typeof confirmReturnFocus.focus === "function") confirmReturnFocus.focus();
  confirmReturnFocus = null;
  resolve(confirmed);
}

document.getElementById("confirm-cancel").addEventListener("click", () => resolveConfirmModal(false));
document.getElementById("confirm-accept").addEventListener("click", () => resolveConfirmModal(true));
document.getElementById("confirm-modal").addEventListener("click", event => {
  if (event.target.id === "confirm-modal") resolveConfirmModal(false);
});
document.addEventListener("keydown", event => {
  const modal = confirmResolver
    ? document.getElementById("confirm-modal")
    : ["admin-login-modal", "admin-panel-modal"]
      .map(id => document.getElementById(id))
      .find(element => !element.classList.contains("hidden"));
  if (!modal) {
    const menuButton = document.getElementById("mobile-menu-btn");
    if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
      document.getElementById("mobile-menu").classList.add("hidden");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.focus();
    }
    return;
  }

  if (event.key === "Escape") {
    if (modal.id === "confirm-modal") resolveConfirmModal(false);
    else if (modal.id === "admin-login-modal") closeLoginModal();
    else closeAdminPanel();
    return;
  }
  if (event.key !== "Tab") return;

  const focusable = [...modal.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter(element => element.getClientRects().length > 0);
  if (focusable.length === 0) {
    event.preventDefault();
    modal.focus();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
});

document.getElementById("admin-login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pinInput = document.getElementById("admin-pin-input").value.trim();
  const btn = document.getElementById("btn-submit-login");
  const errEl = document.getElementById("login-error-msg");

  btn.disabled = true;
  btn.textContent = "Verifikasi...";
  errEl.classList.add("hidden");

  try {
    const response = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "login", pin: pinInput })
    });
    const res = await response.json();
    if (res.status === "success" && res.token) {
      sessionStorage.setItem("kmm_admin_token", res.token);
      const draft = pendingAdminDraft;
      pendingAdminDraft = null;
      openAdminPanel(draft ? { draft } : {});
    } else {
      errEl.textContent = res.message || "PIN tidak dapat diverifikasi.";
      errEl.classList.remove("hidden");
    }
  } catch {
    errEl.textContent = "Koneksi server gagal. Silakan coba kembali.";
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Verifikasi PIN";
  }
});

const adminFieldConfigs = {
  Pengurus: [
    { name: "Nama", label: "Nama Lengkap Pengurus", type: "text", required: true, maxLength: 120 },
    { name: "Dapukan", label: "Dapukan / Jabatan", type: "text", required: true, maxLength: 120 },
    { name: "Desa", label: "Asal Desa", type: "text", required: true, maxLength: 120 },
    { name: "Kelompok", label: "Asal Kelompok", type: "text", required: true, maxLength: 120 }
  ],
  Tupoksi: [
    { name: "Dapukan", label: "Nama Dapukan", type: "text", required: true, maxLength: 120 },
    { name: "Tupoksi", label: "Daftar Tupoksi (Pisahkan tiap poin dengan baris baru)", type: "textarea", required: true, maxLength: 5000 }
  ],
  Agenda: [
    { name: "Kegiatan", label: "Nama Kegiatan", type: "text", required: true, maxLength: 160 },
    { name: "Tanggal", label: "Tanggal", type: "date", required: true, maxLength: 10 },
    { name: "WaktuTempat", label: "Waktu & Tempat", type: "text", required: false, maxLength: 200 },
    { name: "Keterangan", label: "Keterangan", type: "textarea", required: false, maxLength: 2000 }
  ],
  Piket: [
    { name: "Bulan", label: "Periode Bulan (Contoh: November 2026)", type: "text", required: true, maxLength: 80 },
    { name: "NamaPetugas", label: "Daftar Anggota Terjadwal (Pisahkan dengan baris baru)", type: "textarea", required: true, maxLength: 5000 },
    { name: "CatatanTugas", label: "Catatan Tugas Piket", type: "textarea", required: false, maxLength: 3000 }
  ],
  TupoksiPiket: [
    { name: "JudulBagian", label: "Judul Bagian Tupoksi (Contoh: Tugas Umum / Kebersihan)", type: "text", required: true, maxLength: 160 },
    { name: "IsiTupoksi", label: "Daftar Poin Tupoksi Piket (Pisahkan dengan baris baru)", type: "textarea", required: true, maxLength: 5000 }
  ],
  Panitia: [
    { name: "NamaKegiatan", label: "Nama Kegiatan", type: "text", required: true, maxLength: 160 },
    { name: "DaftarPanitia", label: "Daftar Anggota Panitia (Pilih dari dropdown atau ketik manual)", type: "textarea", required: true, maxLength: 5000, isPanitiaField: true },
    { name: "Keterangan", label: "Keterangan / Deskripsi", type: "text", required: false, maxLength: 1000 }
  ],
  Monitoring: [
    { name: "Kegiatan", label: "Nama Kegiatan / Musyawarah", type: "text", required: true, maxLength: 160 },
    { name: "Link", label: "URL Link Tujuan (https://...)", type: "url", required: true, maxLength: 2048 }
  ]
};

function switchAdminTab(tabName) {
  if (!Object.prototype.hasOwnProperty.call(adminFieldConfigs, tabName)) return;
  currentAdminTab = tabName;
  document.querySelectorAll(".admin-tab-btn").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? "admin-tab-btn py-3.5 text-sm font-bold border-b-2 border-emerald-800 text-emerald-900 whitespace-nowrap"
      : "admin-tab-btn py-3.5 text-sm font-medium border-b-2 border-transparent text-slate-500 hover:text-slate-800 whitespace-nowrap";
    btn.setAttribute("aria-selected", String(active));
  });
  switchAdminMobileView("form");
  resetAdminForm();
  renderAdminDataList();
}

function getDataKey(sheetName) {
  return ({
    Pengurus: "pengurus",
    Tupoksi: "tupoksi",
    Agenda: "agenda",
    Piket: "piket",
    TupoksiPiket: "tupoksiPiket",
    Panitia: "panitia",
    Monitoring: "monitoring"
  })[sheetName];
}

function switchAdminMobileView(view) {
  const content = document.getElementById("admin-panel-content");
  content.dataset.mobileView = view === "list" ? "list" : "form";
  document.querySelectorAll(".admin-mobile-tab").forEach(button => {
    const active = button.dataset.adminView === content.dataset.mobileView;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
}

document.querySelectorAll(".admin-mobile-tab").forEach(button => {
  button.addEventListener("click", () => switchAdminMobileView(button.dataset.adminView));
});

function resetAdminForm() {
  document.getElementById("edit-record-id").value = "";
  document.getElementById("admin-form-title").textContent = `Tambah Data ${currentAdminTab}`;
  document.getElementById("btn-cancel-edit").classList.add("hidden");
  const container = document.getElementById("dynamic-form-fields");

  container.innerHTML = adminFieldConfigs[currentAdminTab]
    .map((f) => {
      if (f.isPanitiaField) {
        return `
        <div>
          <label for="field-${f.name}" class="block text-xs font-semibold text-slate-700 mb-1">${f.label}</label>
          <div class="mb-2 flex flex-wrap gap-1">
            <span class="text-[11px] text-slate-500">Pilih cepat dari data pengurus:</span>
            <select id="quick-pengurus-select" onchange="appendPengurusToPanitia(this)" class="w-full text-xs px-2 py-1.5 rounded border border-slate-300 bg-white">
              <option value="">-- Tarik Nama dari Struktur Pengurus --</option>
              ${appData.pengurus
                .map((p) => `<option value="${escapeHtml(p.Nama)} - ${escapeHtml(p.Dapukan)}">${escapeHtml(p.Nama)} (${escapeHtml(p.Dapukan)})</option>`)
                .join("")}
            </select>
          </div>
          <textarea id="field-${f.name}" rows="5" maxlength="${f.maxLength || 5000}" ${f.required ? "required" : ""} class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-700 outline-none"></textarea>
        </div>
      `;
      }
      if (f.type === "textarea") {
        return `<div><label for="field-${f.name}" class="block text-xs font-semibold text-slate-700 mb-1">${f.label}</label><textarea id="field-${f.name}" rows="5" maxlength="${f.maxLength || 5000}" ${f.required ? "required" : ""} class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-700 outline-none"></textarea></div>`;
      }
      return `<div><label for="field-${f.name}" class="block text-xs font-semibold text-slate-700 mb-1">${f.label}</label><input type="${f.type}" id="field-${f.name}" maxlength="${f.maxLength || 300}" ${f.required ? "required" : ""} class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-700 outline-none" /></div>`;
    })
    .join("");
}

function captureAdminDraft() {
  const values = {};
  (adminFieldConfigs[currentAdminTab] || []).forEach(field => {
    const element = document.getElementById(`field-${field.name}`);
    if (element) values[field.name] = element.value;
  });
  return {
    tab: currentAdminTab,
    editId: document.getElementById("edit-record-id").value,
    values
  };
}

function restoreAdminDraft(draft) {
  switchAdminTab(draft.tab);
  Object.entries(draft.values || {}).forEach(([name, value]) => {
    const input = document.getElementById(`field-${name}`);
    if (input) input.value = String(value);
  });
  if (draft.editId) {
    document.getElementById("edit-record-id").value = draft.editId;
    document.getElementById("admin-form-title").textContent = `Edit Data ${currentAdminTab}`;
    document.getElementById("btn-cancel-edit").classList.remove("hidden");
  }
  showToast("Isian formulir sebelumnya telah dipulihkan.", "success");
}

function appendPengurusToPanitia(selectEl) {
  const val = selectEl.value;
  if (!val) return;
  const textarea = document.getElementById("field-DaftarPanitia");
  if (textarea) {
    textarea.value = textarea.value ? `${textarea.value}\n${val}` : val;
  }
  selectEl.value = "";
}

function renderAdminDataList() {
  const listEl = document.getElementById("admin-data-list");
  const key = getDataKey(currentAdminTab);
  const items = appData[key] || [];
  document.getElementById("admin-list-count").textContent = items.length;

  if (items.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-slate-400 py-6 text-center">Belum ada data.</p>`;
    return;
  }

  listEl.innerHTML = items
    .map((item) => {
      const title = item.Nama || item.Dapukan || item.Kegiatan || item.Bulan || item.NamaKegiatan || item.JudulBagian || "Item";
      const subtitle = item.Nama ? `${item.Dapukan || ""} • ${item.Desa || ""}` : item.NamaPetugas || item.DaftarPanitia || item.IsiTupoksi || item.Link || "";
      const safeId = escapeHtml(item.ID);
      return `
      <div class="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="font-bold text-sm text-slate-900 truncate">${escapeHtml(title)}</p>
          <p class="text-xs text-slate-500 truncate">${escapeHtml(subtitle)}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" data-action="edit" data-id="${safeId}" class="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-xs font-semibold"${adminMutationPending ? " disabled" : ""}>Edit</button>
          <button type="button" data-action="delete" data-id="${safeId}" class="px-2.5 py-1.5 rounded-lg bg-red-100 text-red-700 text-xs font-semibold"${adminMutationPending ? " disabled" : ""}>Hapus</button>
        </div>
      </div>
    `;
    })
    .join("");
}

document.getElementById("admin-data-list").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;
  const id = btn.dataset.id;
  const action = btn.dataset.action;
  const key = getDataKey(currentAdminTab);
  const item = (appData[key] || []).find((x) => String(x.ID) === String(id));

  if (action === "edit" && item) {
    editAdminRecord(item);
  } else if (action === "delete" && id) {
    deleteAdminRecord(id, btn);
  }
});

function editAdminRecord(item) {
  switchAdminMobileView("form");
  document.getElementById("edit-record-id").value = item.ID || "";
  document.getElementById("admin-form-title").textContent = `Edit Data ${currentAdminTab}`;
  document.getElementById("btn-cancel-edit").classList.remove("hidden");
  adminFieldConfigs[currentAdminTab].forEach((f) => {
    const el = document.getElementById(`field-${f.name}`);
    if (el) el.value = item[f.name] || "";
  });
}

document.getElementById("admin-crud-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (adminMutationPending) return;
  const token = sessionStorage.getItem("kmm_admin_token");
  if (!token) {
    handleUnauthorizedSession();
    return;
  }

  const editId = document.getElementById("edit-record-id").value;
  const action = editId ? "update" : "create";
  const record = {};
  adminFieldConfigs[currentAdminTab].forEach((f) => {
    const el = document.getElementById(`field-${f.name}`);
    if (el) record[f.name] = el.value.trim();
  });

  if (currentAdminTab === "Monitoring") {
    const validLink = sanitizeUrl(record.Link, "");
    if (!validLink) {
      showToast("URL Monitoring harus berupa tautan http:// atau https:// yang valid.", "error");
      return;
    }
    record.Link = validLink;
  }

  const btn = document.getElementById("btn-save-crud");
  adminMutationPending = true;
  btn.disabled = true;
  btn.textContent = "Menyimpan...";
  renderAdminDataList();

  try {
    const response = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        token: token,
        action: action,
        sheet: currentAdminTab,
        id: editId,
        record: record
      })
    });
    if (!response.ok) throw new Error("Server tidak dapat dijangkau.");
    const res = await response.json();
    if (res.status === "success") {
      resetAdminForm();
      const refreshed = await fetchAllData();
      showToast(res.message || "Data berhasil disimpan.", "success");
      if (!refreshed) showToast("Data tersimpan, tetapi daftar terbaru belum berhasil dimuat.", "error");
    } else if (res.code === "UNAUTHORIZED") {
      handleUnauthorizedSession();
    } else {
      showToast(res.message || "Operasi gagal. Periksa kembali isian Anda.", "error");
    }
  } catch {
    showToast("Koneksi gagal. Isian formulir tetap tersedia untuk dicoba kembali.", "error");
  } finally {
    adminMutationPending = false;
    const saveButton = document.getElementById("btn-save-crud");
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "Simpan ke Spreadsheet";
    }
    renderAdminDataList();
  }
});

async function deleteAdminRecord(id, triggerButton) {
  if (adminMutationPending) return;
  const confirmed = await showConfirmModal("Data yang dihapus tidak dapat dipulihkan. Lanjutkan menghapus data ini?");
  if (!confirmed) return;
  const token = sessionStorage.getItem("kmm_admin_token");
  if (!token) {
    handleUnauthorizedSession();
    return;
  }

  adminMutationPending = true;
  document.querySelectorAll("#admin-data-list button[data-action]").forEach(button => {
    button.disabled = true;
  });
  if (triggerButton) triggerButton.textContent = "Menghapus...";
  try {
    const response = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        token: token,
        action: "delete",
        sheet: currentAdminTab,
        id: id
      })
    });
    if (!response.ok) throw new Error("Server tidak dapat dijangkau.");
    const res = await response.json();
    if (res.status === "success") {
      const refreshed = await fetchAllData();
      showToast(res.message || "Data berhasil dihapus.", "success");
      if (!refreshed) showToast("Data dihapus, tetapi daftar terbaru belum berhasil dimuat.", "error");
    } else if (res.code === "UNAUTHORIZED") {
      handleUnauthorizedSession();
    } else {
      showToast(res.message || "Data gagal dihapus.", "error");
    }
  } catch {
    showToast("Koneksi gagal. Data belum dapat dihapus.", "error");
  } finally {
    adminMutationPending = false;
    renderAdminDataList();
  }
}

document.getElementById("mobile-menu-btn").addEventListener("click", () => {
  const menu = document.getElementById("mobile-menu");
  const isExpanded = document.getElementById("mobile-menu-btn").getAttribute("aria-expanded") === "true";
  menu.classList.toggle("hidden", isExpanded);
  document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", String(!isExpanded));
});

document.querySelectorAll(".mobile-nav-link").forEach((l) => {
  l.addEventListener("click", () => {
    document.getElementById("mobile-menu").classList.add("hidden");
    document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", "false");
  });
});

const desktopNavigationQuery = window.matchMedia("(min-width: 1024px)");
const syncMobileNavigation = event => {
  if (!event.matches) return;
  document.getElementById("mobile-menu").classList.add("hidden");
  document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", "false");
};
if (desktopNavigationQuery.addEventListener) {
  desktopNavigationQuery.addEventListener("change", syncMobileNavigation);
} else {
  desktopNavigationQuery.addListener(syncMobileNavigation);
}

function sanitizeUrl(rawUrl, fallback = "#") {
  const value = String(rawUrl || "").trim();
  if (!value || value.length > 2048 || /[\u0000-\u0020\\]/.test(value)) return fallback;
  try {
    const parsed = new URL(value);
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.hostname && !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch (_) {
    return fallback;
  }
  return fallback;
}

function escapeHtml(text) {
  if (text === null || text === undefined) return "";
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatTanggalIndo(dateStr) {
  if (!dateStr) return "-";
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const parts = String(dateStr).split("-");
  if (parts.length !== 3) return dateStr;
  const monthIdx = parseInt(parts[1], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return dateStr;
  return `${parts[2]} ${months[monthIdx]} ${parts[0]}`;
}

function getLocalISODate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function initAdminMobileTabs() {
  switchAdminMobileView("form");
}

function initInstallPrompt() {
  const banner = document.getElementById("pwa-install-banner");
  const installButton = document.getElementById("btn-install-app");
  const iosButton = document.getElementById("btn-ios-install-help");
  const iosHelp = document.getElementById("ios-install-help");
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) &&
    !window.MSStream;

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (!isStandalone && !sessionStorage.getItem("kmm_install_dismissed")) {
      banner.classList.remove("hidden");
      installButton.classList.remove("hidden");
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    banner.classList.add("hidden");
    showToast("Aplikasi KMM berhasil dipasang.", "success");
  });

  if (isIos && !isStandalone && !sessionStorage.getItem("kmm_install_dismissed")) {
    banner.classList.remove("hidden");
    installButton.classList.add("hidden");
    iosButton.classList.remove("hidden");
  }

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice && choice.outcome === "accepted") banner.classList.add("hidden");
  });

  iosButton.addEventListener("click", () => iosHelp.classList.toggle("hidden"));
  document.getElementById("btn-dismiss-install").addEventListener("click", () => {
    banner.classList.add("hidden");
    sessionStorage.setItem("kmm_install_dismissed", "1");
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register("./sw.js")
    .catch(() => showToast("Mode offline belum aktif. Buka aplikasi melalui HTTPS untuk mengaktifkan PWA.", "error"));
}

window.addEventListener("online", () => {
  updateConnectionStatus("loading", "Koneksi pulih · memperbarui data...");
  fetchAllData();
});
window.addEventListener("offline", () => {
  updateConnectionStatus("offline", publicDataLoaded ? "Offline · menampilkan cache terakhir" : "Offline · data akan dimuat saat tersambung");
});
window.addEventListener("DOMContentLoaded", () => {
  initAdminMobileTabs();
  initInstallPrompt();
  showInitialSkeletons();
  loadCachedPublicData();
  fetchAllData();
  registerServiceWorker();
});
