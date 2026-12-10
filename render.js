/* ==========================================================================
   RENDER — Membangun DOM untuk setiap section dashboard dari objek metrics.
   Chart dibuat dengan Chart.js. Setiap section punya kontrol interaktif
   (toggle bulan/kuartal/semester, filter produk/perusahaan) yang re-render
   chart secara dinamis tanpa reload data.
   ========================================================================== */

const CHART_REGISTRY = {}; // simpan instance Chart.js per canvasId agar bisa di-destroy sebelum re-render

function makeChart(canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  if (CHART_REGISTRY[canvasId]) {
    CHART_REGISTRY[canvasId].destroy();
  }
  const chart = new Chart(canvas.getContext('2d'), config);
  CHART_REGISTRY[canvasId] = chart;
  return chart;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str === null || str === undefined ? '' : String(str);
  return div.innerHTML;
}

function zonePillHtml(zone) {
  const map = { hijau: ['Hijau', 'zone-hijau'], kuning: ['Kuning', 'zone-kuning'], merah: ['Merah', 'zone-merah'] };
  const [label, cls] = map[zone] || ['-', ''];
  return `<span class="zone-pill ${cls}">${label}</span>`;
}

function deltaHtml(pct) {
  const cls = pct >= 0 ? 'delta-up' : 'delta-down';
  const sign = pct >= 0 ? '+' : '';
  const arrow = pct >= 0 ? '&#8593;' : '&#8595;';
  return `<span class="delta ${cls}">${arrow} ${sign}${fmtPct(pct)}</span>`;
}

function achievementPillHtml(actual, target) {
  if (!target || target <= 0) return '<span class="achv-pill achv-na">&ndash;</span>';
  const pct = (actual / target) * 100;
  const cls = pct >= 100 ? 'achv-hit' : (pct >= 80 ? 'achv-near' : 'achv-miss');
  return `<span class="achv-pill ${cls}">${fmtPct(pct)}</span>`;
}

// Chart.js default font & color agar konsisten dengan tema dashboard
function applyChartDefaults() {
  Chart.defaults.font.family = "'Inter', 'Segoe UI', sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.color = '#596175';
  Chart.defaults.borderColor = 'rgba(70,60,75,0.10)';
  Chart.defaults.animation.duration = 650;
  Chart.defaults.animation.easing = 'easeOutQuart';
  Chart.defaults.elements.bar.borderRadius = 5;
  Chart.defaults.elements.bar.borderSkipped = false;
  Chart.defaults.elements.line.borderWidth = 2.5;
  Chart.defaults.elements.line.capBezierPoints = true;
  Chart.defaults.elements.arc.hoverOffset = 6;
  Chart.defaults.elements.arc.borderColor = '#ffffff';
  Chart.defaults.scale.grid.color = 'rgba(70,60,75,0.08)';
  Chart.defaults.scale.grid.tickColor = 'transparent';
  Chart.defaults.scale.border.display = false;
  Chart.defaults.scale.ticks.color = '#596175';
  Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(29,34,48,0.94)';
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.plugins.tooltip.boxPadding = 4;
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;

  // Mobile-friendly tap targets: tooltip muncul begitu jari menyentuh dekat
  // batang/titik data (tidak perlu presisi tap tepat di atasnya), teks tooltip
  // dan legend diperbesar sedikit, serta titik line-chart diperbesar area sentuhnya.
  Chart.defaults.interaction.mode = 'nearest';
  Chart.defaults.interaction.intersect = false;
  Chart.defaults.interaction.axis = 'xy';
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.titleFont = { size: 13, weight: '600' };
  Chart.defaults.plugins.tooltip.bodyFont = { size: 12.5 };
  Chart.defaults.plugins.tooltip.displayColors = true;
  Chart.defaults.plugins.legend.labels.font = { size: 12.5 };
  Chart.defaults.plugins.legend.labels.padding = 14;
  Chart.defaults.elements.point.radius = 3.5;
  Chart.defaults.elements.point.hoverRadius = 6;
  Chart.defaults.elements.point.hitRadius = 12; // area sentuh lebih lebar dari titik yang terlihat
  Chart.defaults.elements.bar.hoverBackgroundColor = undefined; // biarkan warna asli, cuma andalkan tooltip
  Chart.defaults.onHover = (event, elements, chart) => {
    if (event.native) event.native.target.style.cursor = elements.length ? 'pointer' : 'default';
  };
}

// Plugin custom untuk menampilkan label nominal Rupiah di atas bar chart
const rpDataLabels = {
  id: 'rpDataLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    chart.data.datasets.forEach((dataset, dsIndex) => {
      if (!dataset.showLabel) return;
      const meta = chart.getDatasetMeta(dsIndex);
      meta.data.forEach((bar, idx) => {
        const value = dataset.data[idx];
        if (!value) return;
        ctx.save();
        ctx.font = '600 10px IBM Plex Mono, monospace';
        ctx.fillStyle = '#596175';
        ctx.textAlign = 'center';
        const label = dataset.labelFormat === 'rupiah' ? fmtRupiahShort(value) : fmtNum(value);
        ctx.fillText(label, bar.x, bar.y - 6);
        ctx.restore();
      });
    });
  }
};
if (typeof Chart !== 'undefined') Chart.register(rpDataLabels);

// Versi singkat khusus untuk label di atas chart (supaya tidak menumpuk),
// catatan: tabel & ringkasan tetap pakai fmtRupiah penuh sesuai permintaan.
function fmtRupiahShort(n) {
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, '') + ' M';
  if (abs >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + ' Jt';
  return fmtNum(n);
}

/* ==========================================================================
   HELPER — PAGINATION STATIS
   Untuk tabel-tabel non-reaktif (bukan state-driven), makePagBtns menghasilkan
   HTML tombol pagination, attachPagBtns mengikat event listener-nya.
   ========================================================================== */
function makePagBtns(id, currentPage, totalPages, onPage) {
  if (totalPages <= 1) return '';
  const pages = [];
  if (totalPages <= 7) { for (let i=1; i<=totalPages; i++) pages.push(i); }
  else {
    pages.push(1);
    if (currentPage > 3) pages.push('...');
    for (let i=Math.max(2,currentPage-1); i<=Math.min(totalPages-1,currentPage+1); i++) pages.push(i);
    if (currentPage < totalPages-2) pages.push('...');
    pages.push(totalPages);
  }
  return `
    <button class="page-btn page-nav" data-dir="prev" ${currentPage===1?'disabled':''} aria-label="Sebelumnya">&larr;</button>
    ${pages.map(p => p==='...'
      ? `<span class="page-ellipsis">&hellip;</span>`
      : `<button class="page-btn ${p===currentPage?'active':''}" data-page="${p}">${p}</button>`
    ).join('')}
    <button class="page-btn page-nav" data-dir="next" ${currentPage===totalPages?'disabled':''} aria-label="Berikutnya">&rarr;</button>
  `;
}
function attachPagBtns(elId, onPage) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.querySelectorAll('.page-btn[data-page]').forEach(btn =>
    btn.addEventListener('click', () => onPage(parseInt(btn.dataset.page, 10)))
  );
  el.querySelectorAll('.page-btn[data-dir]').forEach(btn =>
    btn.addEventListener('click', () => {
      const cur = parseInt(el.querySelector('.page-btn.active')?.textContent || '1', 10);
      const total = Math.max(...[...el.querySelectorAll('.page-btn[data-page]')].map(b => parseInt(b.dataset.page,10)).filter(n=>!isNaN(n)));
      if (btn.dataset.dir==='prev' && cur>1) onPage(cur-1);
      if (btn.dataset.dir==='next' && cur<total) onPage(cur+1);
    })
  );
}

/* ==========================================================================
   SECTION 00 — DAILY PERFORMANCE (Lampiran Harian, 4 Sub-Section)
   Sub-section: Sales (Grand Data 2027), Revenue (Rev SUM kolom A-E),
   Account Receivable (AR 2027 kolom L-S), Delivery (Grand Data 2027,
   fokus status pengiriman). Setiap sub-section punya filter bulan +
   search sendiri, diurutkan ascending berdasarkan tanggal, dipaginasi
   20 baris per halaman, navigasi via tab horizontal (bukan scroll).
   ========================================================================== */
const DAILY_PERF_PAGE_SIZE = 20;

// State per sub-tab, terpisah supaya filter/halaman tidak saling timpa
// ketika berpindah tab.
const dailyPerfState = {
  kpi:      { month: 'all' }, // default Semua Bulan
  sales:    { month: 'all', search: '', page: 1 },
  revenue:  { month: 'all', search: '', page: 1 },
  delivery: { month: 'all', search: '', page: 1 },
};
let dailyPerfActiveTab = 'kpi';

function renderDailyPerformanceSection(m) {
  const tx2027 = filterYear(m.transactions, CURRENT_YEAR);
  const rev2027 = m.revAllNormalized.filter(r => r.paymentDate && r.paymentDate.getFullYear() === CURRENT_YEAR);

  const html = `
    <div class="section-head">
      <div class="eyebrow">01 &mdash; Lampiran Harian</div>
      <h2>Daily Performance Cabang Makassar</h2>
      <p class="lede">Ringkasan KPI dan rincian transaksi harian untuk Cabang Makassar tahun 2027. Pilih tab di bawah untuk berpindah antar panel.</p>
    </div>

    <div class="subtab-bar" id="dailyPerfTabBar">
      <button class="subtab-btn active" data-tab="kpi">KPI Monitoring</button>
      <button class="subtab-btn" data-tab="delivery">Delivery</button>
      <button class="subtab-btn" data-tab="logistik">Turnover Gudang</button>
      <button class="subtab-btn" data-tab="sales">Sales</button>
      <button class="subtab-btn" data-tab="revenue">Revenue</button>
    </div>

    <div class="subtab-panel active" id="dpPanel-kpi"></div>
    <div class="subtab-panel" id="dpPanel-delivery"></div>
    <div class="subtab-panel" id="dpPanel-logistik"></div>
    <div class="subtab-panel" id="dpPanel-sales"></div>
    <div class="subtab-panel" id="dpPanel-revenue"></div>
  `;
  document.getElementById('s0').innerHTML = html;

  document.getElementById('dailyPerfTabBar').addEventListener('click', (e) => {
    const btn = e.target.closest('.subtab-btn');
    if (!btn) return;
    dailyPerfActiveTab = btn.dataset.tab;
    document.querySelectorAll('#dailyPerfTabBar .subtab-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('#s0 .subtab-panel').forEach(p => p.classList.remove('active'));
    document.getElementById(`dpPanel-${dailyPerfActiveTab}`).classList.add('active');
  });

  renderDpKpiPanel(tx2027, rev2027, m.yoyComparison.months);
  renderDpSalesPanel(tx2027);
  renderDpRevenuePanel(rev2027);
  renderDpDeliveryPanel(tx2027);
  renderDpLogistikPanel(tx2027, m.stock);
}

/* ----- Helper generik: kerangka panel filter bulan + search + tabel + pagination ----- */
function dpMonthSelectHtml(id) {
  const monthOptions = MONTH_NAMES_ID.map((label, idx) => `<option value="${idx}">${label}</option>`).join('');
  return `
    <select id="${id}" class="select-input">
      <option value="all">Semua Bulan</option>
      ${monthOptions}
    </select>
  `;
}

function dpPeriodLabel(monthVal) {
  return monthVal === 'all' ? 'seluruh tahun 2027' : `bulan <strong>${MONTH_NAMES_ID[parseInt(monthVal, 10)]}</strong>`;
}

function dpRangeLabel(totalRows, startIdx, shownLen) {
  return totalRows
    ? `${fmtNum(startIdx + 1)}&ndash;${fmtNum(startIdx + shownLen)} dari ${fmtNum(totalRows)}`
    : '0';
}

function renderDpPagination(elId, state, totalPages, onRender) {
  const el = document.getElementById(elId);
  if (totalPages <= 1) { el.innerHTML = ''; return; }

  const pages = [];
  const windowSize = 7;
  if (totalPages <= windowSize) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    let start = Math.max(2, state.page - 2);
    let end = Math.min(totalPages - 1, state.page + 2);
    if (start > 2) pages.push('...');
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < totalPages - 1) pages.push('...');
    pages.push(totalPages);
  }

  el.innerHTML = `
    <button class="page-btn page-nav" id="${elId}-prev" ${state.page === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">&larr;</button>
    ${pages.map(p => p === '...'
      ? `<span class="page-ellipsis">&hellip;</span>`
      : `<button class="page-btn ${p === state.page ? 'active' : ''}" data-page="${p}">${p}</button>`
    ).join('')}
    <button class="page-btn page-nav" id="${elId}-next" ${state.page === totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">&rarr;</button>
  `;

  el.querySelectorAll('.page-btn[data-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.page = parseInt(btn.dataset.page, 10);
      onRender();
      document.getElementById('s0').scrollTop = 0;
    });
  });
  const prevBtn = document.getElementById(`${elId}-prev`);
  const nextBtn = document.getElementById(`${elId}-next`);
  if (prevBtn) prevBtn.addEventListener('click', () => {
    if (state.page > 1) { state.page -= 1; onRender(); document.getElementById('s0').scrollTop = 0; }
  });
  if (nextBtn) nextBtn.addEventListener('click', () => {
    if (state.page < totalPages) { state.page += 1; onRender(); document.getElementById('s0').scrollTop = 0; }
  });
}

/* ----- Pagination generik ringan (tanpa efek scroll khusus Daily Performance),
   dipakai untuk tabel mini di luar section Daily Performance, mis. Section 06. ----- */
function renderMiniPagination(elId, state, totalPages, onRender) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (totalPages <= 1) { el.innerHTML = ''; return; }

  const pages = [];
  const windowSize = 7;
  if (totalPages <= windowSize) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    let start = Math.max(2, state.page - 2);
    let end = Math.min(totalPages - 1, state.page + 2);
    if (start > 2) pages.push('...');
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < totalPages - 1) pages.push('...');
    pages.push(totalPages);
  }

  el.innerHTML = `
    <button class="page-btn page-nav" id="${elId}-prev" ${state.page === 1 ? 'disabled' : ''} aria-label="Halaman sebelumnya">&larr;</button>
    ${pages.map(p => p === '...'
      ? `<span class="page-ellipsis">&hellip;</span>`
      : `<button class="page-btn ${p === state.page ? 'active' : ''}" data-page="${p}">${p}</button>`
    ).join('')}
    <button class="page-btn page-nav" id="${elId}-next" ${state.page === totalPages ? 'disabled' : ''} aria-label="Halaman berikutnya">&rarr;</button>
  `;

  el.querySelectorAll('.page-btn[data-page]').forEach(btn => {
    btn.addEventListener('click', () => { state.page = parseInt(btn.dataset.page, 10); onRender(); });
  });
  const prevBtn = document.getElementById(`${elId}-prev`);
  const nextBtn = document.getElementById(`${elId}-next`);
  if (prevBtn) prevBtn.addEventListener('click', () => { if (state.page > 1) { state.page -= 1; onRender(); } });
  if (nextBtn) nextBtn.addEventListener('click', () => { if (state.page < totalPages) { state.page += 1; onRender(); } });
}

/* ----- Sub-section: KPI MONITORING ----- */
function renderDpKpiPanel(tx2027, rev2027, yoyMonths) {
  const html = `
    <div class="panel">
      <div class="panel-head daily-perf-controls">
        <div class="filter-field">
          <label for="dpKpiMonth">Periode</label>
          ${dpMonthSelectHtml('dpKpiMonth')}
        </div>
      </div>
      <div id="dpKpiContent"></div>
    </div>
  `;
  document.getElementById('dpPanel-kpi').innerHTML = html;

  // Set default ke bulan berjalan; 'all' = semua bulan
  const kpiMonthEl = document.getElementById('dpKpiMonth');
  kpiMonthEl.value = dailyPerfState.kpi.month;

  const kpiBar = (pct, thresholdHit = 100, thresholdWarn = 60) => {
    const capped = Math.min(pct, 100);
    const cls = pct >= thresholdHit ? 'kmc-bar-hit' : pct >= thresholdWarn ? 'kmc-bar-warn' : 'kmc-bar-miss';
    return `<div class="kmc-bar-wrap"><div class="kmc-bar ${cls}" style="width:${capped.toFixed(1)}%"></div></div>`;
  };

  const kpiStatus = (pct, thresholdHit = 100, thresholdWarn = 60) => {
    if (pct >= thresholdHit) return `<span class="kmc-status kmc-status-hit">&#10003; TARGET HIT</span>`;
    if (pct >= thresholdWarn) return `<span class="kmc-status kmc-status-warn">&#9650; ON PROGRESS</span>`;
    return `<span class="kmc-status kmc-status-miss">&#9888; BELUM ACHIEVE</span>`;
  };

  // Indikator target harian DINAMIS: (sisa target yang belum tercapai) ÷
  // (sisa HARI KERJA Senin-Sabtu, termasuk hari ini — Minggu tidak dihitung).
  // Kalau hari-hari sebelumnya kurang dari target, target hari ini otomatis
  // naik; kalau sudah lebih dari target, target hari ini otomatis turun.
  // Hanya relevan saat bulan yang dipilih adalah bulan berjalan.
  const countWorkdays = (year, monthIdx, startDay, endDay) => {
    let count = 0;
    for (let d = startDay; d <= endDay; d++) {
      if (new Date(year, monthIdx, d).getDay() !== 0) count++;
    }
    return count;
  };

  const dailyTargetHtml = (metricTarget, monthActualSoFar, actualToday, todayMKI, todayCFN, isCurrentMonthCtx, daysInMonthCtx, fmtFn, todayLabelCtx, suffix = '') => {
    if (!isCurrentMonthCtx || !(metricTarget > 0)) return '';
    const actualBeforeToday = monthActualSoFar - actualToday;
    const dayOfMonth = TODAY.getDate();
    const isSundayToday = TODAY.getDay() === 0;
    const workdaysRemaining = Math.max(countWorkdays(TODAY.getFullYear(), TODAY.getMonth(), dayOfMonth, daysInMonthCtx), 1);
    const remainingTarget = Math.max(metricTarget - actualBeforeToday, 0);
    const dailyTarget = isSundayToday ? 0 : remainingTarget / workdaysRemaining;
    const achieved = isSundayToday ? null : Math.round(actualToday) >= Math.round(dailyTarget);
    const statusHtml = isSundayToday
      ? `<span class="kmc-status kmc-status-neutral">&#128197; HARI MINGGU &mdash; TIDAK DIHITUNG</span>`
      : `<span class="kmc-status ${achieved ? 'kmc-status-hit' : 'kmc-status-miss'}">${achieved ? '&#10003; DAILY ACHIEVED' : '&#10005; DAILY NOT ACHIEVED'}</span>`;
    return `
      <div class="kmc-daily">
        <div class="kmc-pace-label">TARGET HARIAN</div>
        <div class="kmc-sub">Hari ini (${todayLabelCtx}): <strong class="kmc-today-value">${fmtFn(actualToday)}${suffix}</strong></div>
        <div class="kmc-sub">Target/hari: <strong>${fmtFn(dailyTarget)}${suffix}</strong></div>
        ${statusHtml}
        <div class="kmc-daily-breakdown">
          <span class="kmc-daily-breakdown-label">Breakdown Hari Ini</span>
          <span class="kmc-daily-breakdown-vals"><span class="kmc-daily-mki">MKI ${fmtFn(todayMKI)}</span>&nbsp;&nbsp;<span class="kmc-daily-cfn">CFN ${fmtFn(todayCFN)}</span></span>
        </div>
      </div>`;
  };

  const render = () => {
    const isAll = dailyPerfState.kpi.month === 'all';
    const monthIdx = isAll ? -1 : parseInt(dailyPerfState.kpi.month, 10);
    const monthLabel = isAll ? 'Semua Bulan' : MONTH_NAMES_ID[monthIdx];

    // txMonth TIDAK mengecualikan invoice retur — disamakan dengan metodologi
    // Section 02 (Tren Penjualan), di mana invoice retur (nomor invoice
    // berawalan "R-" atau Amount negatif) tetap masuk hitungan sehingga
    // otomatis berfungsi sebagai nilai pengurang terhadap Sales/Qty/Invoice.
    const txMonth = tx2027.filter(t =>
      t.orderDate &&
      (isAll || t.orderDate.getMonth() === monthIdx)
    );
    const revMonth = rev2027.filter(r =>
      r.paymentDate && (isAll || r.paymentDate.getMonth() === monthIdx)
    );

    const todayStr   = [TODAY.getFullYear(), String(TODAY.getMonth()+1).padStart(2,'0'), String(TODAY.getDate()).padStart(2,'0')].join('-');
    const toIsoLocal = d => d ? [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-') : '';
    const txToday    = txMonth.filter(t => toIsoLocal(t.orderDate) === todayStr);
    const revToday   = revMonth.filter(r => toIsoLocal(r.paymentDate) === todayStr);
    const todayLabel = TODAY.toLocaleDateString('id-ID', { day: 'numeric', month: 'long' });

    // Konteks pace harian: hanya berlaku kalau bulan yang dipilih adalah bulan berjalan.
    const isCurrentMonth = !isAll && monthIdx === TODAY.getMonth();
    const daysInMonth    = new Date(TODAY.getFullYear(), monthIdx + 1, 0).getDate();

    // Target satu tahun (jumlah target semua bulan) — dipakai khusus saat "Semua Bulan" dipilih,
    // supaya Total Sales & Total Revenue tetap punya acuan capaian meski tidak per-bulan.
    const annualTarget = sum(yoyMonths, m => m.targetSalesRevenue);

    // 1. SALES
    const totalSales  = sum(txMonth, t => t.amount);
    const pctSalesAnnual = annualTarget > 0 ? (totalSales / annualTarget) * 100 : 0;
    const dailySales  = sum(txToday, t => t.amount);
    const dailySalesMKI = sum(txToday.filter(t => t.company === 'MKI'), t => t.amount);
    const dailySalesCFN = sum(txToday.filter(t => t.company === 'CFN'), t => t.amount);
    const salesMKI    = sum(txMonth.filter(t => t.company === 'MKI'), t => t.amount);
    const salesCFN    = sum(txMonth.filter(t => t.company === 'CFN'), t => t.amount);
    const monthData   = isAll ? null : yoyMonths.find(mo => mo.monthIdx === monthIdx);
    const targetSales = monthData ? monthData.targetSalesRevenue : 0;
    const pctSales    = targetSales > 0 ? (totalSales / targetSales) * 100 : 0;

    // 2. REVENUE
    const totalRevenue = sum(revMonth, r => r.pelunasan);
    const pctRevenueAnnual = annualTarget > 0 ? (totalRevenue / annualTarget) * 100 : 0;
    const dailyRevenue = sum(revToday, r => r.pelunasan);
    const dailyRevenueMKI = sum(revToday.filter(r => r.company === 'MKI'), r => r.pelunasan);
    const dailyRevenueCFN = sum(revToday.filter(r => r.company === 'CFN'), r => r.pelunasan);
    const revMKI       = sum(revMonth.filter(r => r.company === 'MKI'), r => r.pelunasan);
    const revCFN       = sum(revMonth.filter(r => r.company === 'CFN'), r => r.pelunasan);
    const pctRevenue   = targetSales > 0 ? (totalRevenue / targetSales) * 100 : 0;

    // 3. SALES TO REVENUE RATIO
    const collectionRate = totalSales > 0 ? (totalRevenue / totalSales) * 100 : 0;

    // 4. OTD — dihitung dari SEMUA invoice, termasuk Hand Carry.
    const invoiceUnikTotal = uniqueCount(txMonth, t => t.noInvoice);
    const invoiceOTD       = uniqueCount(txMonth.filter(t => (t.stage || '').toLowerCase() === 'complete' && t.statusKirim === 'Same Day'), t => t.noInvoice);
    const otdPct           = invoiceUnikTotal > 0 ? (invoiceOTD / invoiceUnikTotal) * 100 : 0;
    const otdTarget        = 80;
    const invTodayTotal    = uniqueCount(txToday, t => t.noInvoice);
    const invTodayOTD      = uniqueCount(txToday.filter(t => (t.stage || '').toLowerCase() === 'complete' && t.statusKirim === 'Same Day'), t => t.noInvoice);
    const otdPctToday      = invTodayTotal > 0 ? (invTodayOTD / invTodayTotal) * 100 : null;
    const totalQtyNoHC     = sum(txMonth, t => t.qty);
    const totalKoliNoHC    = sum(txMonth, t => t.koli);

    // 5. INVOICE — invoice retur (kode "R-.../R/..." atau amount negatif, lihat
    // t.isRetur) TIDAK dihitung sebagai invoice unik, karena bukan invoice
    // penjualan baru melainkan pembatalan/pengembalian barang.
    const TARGET_INVOICE = 280;
    const txMonthNonRetur = txMonth.filter(t => !t.isRetur);
    const txTodayNonRetur = txToday.filter(t => !t.isRetur);
    const invoiceUnikAll = uniqueCount(txMonthNonRetur, t => t.noInvoice);
    const invoiceMKI     = uniqueCount(txMonthNonRetur.filter(t => t.company === 'MKI'), t => t.noInvoice);
    const invoiceCFN     = uniqueCount(txMonthNonRetur.filter(t => t.company === 'CFN'), t => t.noInvoice);
    const dailyInvoice   = uniqueCount(txTodayNonRetur, t => t.noInvoice);
    const dailyInvoiceMKI = uniqueCount(txTodayNonRetur.filter(t => t.company === 'MKI'), t => t.noInvoice);
    const dailyInvoiceCFN = uniqueCount(txTodayNonRetur.filter(t => t.company === 'CFN'), t => t.noInvoice);
    const pctInvoice     = isAll ? null : (invoiceUnikAll / TARGET_INVOICE) * 100;

    // 6. WILAYAH
    const lokasiMap = {};
    txMonth.forEach(t => {
      const lok = (t.lokasi || '').trim();
      if (!lok) return;
      if (!lokasiMap[lok]) lokasiMap[lok] = new Set();
      lokasiMap[lok].add(t.noInvoice);
    });
    const totalLokasiAktif = Object.keys(lokasiMap).length;
    const top5Wilayah = Object.entries(lokasiMap)
      .sort((a, b) => b[1].size - a[1].size)
      .slice(0, 5)
      .map(([lok, invSet]) => ({ lokasi: lok, invoiceUnik: invSet.size }));

    const companyRow = (label, valMki, valCfn, fmtFn) => `
      <div class="kmc-company-row">
        <span class="kmc-company-row-label">${escapeHtml(label)}</span>
        <span class="kmc-company-row-vals">
          <span style="color:var(--terra); font-weight:600;">MKI ${fmtFn(valMki)}</span>
          &nbsp;&nbsp;
          <span style="color:var(--cfn); font-weight:600;">CFN ${fmtFn(valCfn)}</span>
        </span>
      </div>`;

    const noTargetNote = '<div class="kmc-sub" style="margin-top:8px;">Target tersedia per bulan &mdash; pilih bulan spesifik</div>';

    const cardSales = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">Total Sales &mdash; ${escapeHtml(monthLabel)}</div>
        <div class="kmc-value">${fmtRupiah(totalSales)}</div>
        ${companyRow('Breakdown', salesMKI, salesCFN, fmtRupiah)}
        ${targetSales > 0 ? `
          <div class="kmc-target" style="margin-top:10px;">Target: ${fmtRupiah(targetSales)} &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(pctSales)}</strong></div>
          ${kpiBar(pctSales)}${kpiStatus(pctSales)}
          ${dailyTargetHtml(targetSales, totalSales, dailySales, dailySalesMKI, dailySalesCFN, isCurrentMonth, daysInMonth, fmtRupiah, escapeHtml(todayLabel))}
        ` : isAll && annualTarget > 0 ? `
          <div class="kmc-target" style="margin-top:10px;">Target 1 Tahun: ${fmtRupiah(annualTarget)} &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(pctSalesAnnual)}</strong></div>
          ${kpiBar(pctSalesAnnual)}${kpiStatus(pctSalesAnnual)}
        ` : noTargetNote}
      </div>`;

    const cardRevenue = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">Total Revenue &mdash; ${escapeHtml(monthLabel)}</div>
        <div class="kmc-value">${fmtRupiah(totalRevenue)}</div>
        ${companyRow('Breakdown', revMKI, revCFN, fmtRupiah)}
        ${targetSales > 0 ? `
          <div class="kmc-target" style="margin-top:10px;">Target: ${fmtRupiah(targetSales)} &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(pctRevenue)}</strong></div>
          ${kpiBar(pctRevenue)}${kpiStatus(pctRevenue)}
          ${dailyTargetHtml(targetSales, totalRevenue, dailyRevenue, dailyRevenueMKI, dailyRevenueCFN, isCurrentMonth, daysInMonth, fmtRupiah, escapeHtml(todayLabel))}
        ` : isAll && annualTarget > 0 ? `
          <div class="kmc-target" style="margin-top:10px;">Target 1 Tahun: ${fmtRupiah(annualTarget)} &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(pctRevenueAnnual)}</strong></div>
          ${kpiBar(pctRevenueAnnual)}${kpiStatus(pctRevenueAnnual)}
        ` : noTargetNote}
      </div>`;

    const cardInvoice = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">Total Invoice &mdash; ${escapeHtml(monthLabel)}</div>
        <div class="kmc-value">${fmtNum(invoiceUnikAll)}</div>
        ${companyRow('Breakdown', invoiceMKI, invoiceCFN, fmtNum)}
        ${pctInvoice !== null ? `
          <div class="kmc-target" style="margin-top:10px;">Target: ${fmtNum(TARGET_INVOICE)} &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(pctInvoice)}</strong></div>
          ${kpiBar(pctInvoice)}${kpiStatus(pctInvoice)}
          ${dailyTargetHtml(TARGET_INVOICE, invoiceUnikAll, dailyInvoice, dailyInvoiceMKI, dailyInvoiceCFN, isCurrentMonth, daysInMonth, fmtNum, escapeHtml(todayLabel), ' invoice')}
        ` : noTargetNote}
      </div>`;

    const cardOTD = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">OTD Accuracy &mdash; ${escapeHtml(monthLabel)}</div>
        <div class="kmc-value">${fmtPct(otdPct)}</div>
        <div class="kmc-sub" style="margin-top:8px;">${fmtNum(invoiceOTD)} Same Day Complete / ${fmtNum(invoiceUnikTotal)} total invoice (termasuk Hand Carry)</div>
        <div class="kmc-sub" style="margin-top:2px;">Total Qty: <strong>${fmtNum(totalQtyNoHC)}</strong> &nbsp;|&nbsp; Total Koli: <strong>${fmtNum(totalKoliNoHC)}</strong></div>
        <div class="kmc-target">Target: ${otdTarget}% &nbsp;&mdash;&nbsp; Capaian: <strong>${fmtPct(otdPct)}</strong></div>
        ${kpiBar(otdPct, otdTarget, 60)}${kpiStatus(otdPct, otdTarget, 60)}
        ${!isAll ? `
        <div class="kmc-daily">
          <div class="kmc-pace-label">TARGET HARIAN</div>
          <div class="kmc-sub">Hari ini: <strong class="kmc-today-value">${invTodayTotal > 0 ? fmtPct(otdPctToday) : '&ndash;'}</strong> &nbsp;(${fmtNum(invTodayOTD)}/${fmtNum(invTodayTotal)} invoice)</div>
          ${invTodayTotal >= 1
            ? `<span class="kmc-status ${otdPctToday >= otdTarget ? 'kmc-status-hit' : 'kmc-status-miss'}">${otdPctToday >= otdTarget ? '&#10003;' : '&#10005;'} ${otdPctToday >= otdTarget ? 'DAILY ACHIEVED' : 'DAILY NOT ACHIEVED'} (target ${otdTarget}%)</span>`
            : `<div class="kmc-sub" style="font-style:italic; margin-top:4px;">Belum ada invoice hari ini</div>`
          }
        </div>
        ` : ''}
      </div>`;

    const cardCollection = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">Sales to Revenue Ratio</div>
        <div class="kmc-value">${fmtPct(collectionRate)}</div>
        <div class="kmc-sub">Sales: ${fmtRupiah(totalSales)} &nbsp;|&nbsp; Revenue: ${fmtRupiah(totalRevenue)}</div>
      </div>`;

    const cardWilayah = `
      <div class="kpi-monitor-card">
        <div class="kmc-label">Performa Wilayah &mdash; ${escapeHtml(monthLabel)}</div>
        <div class="kmc-value">${fmtNum(totalLokasiAktif)} <span style="font-size:16px; font-weight:400; color:var(--ink-soft);">area aktif</span></div>
        <div class="kmc-sub">Coverage wilayah dengan minimal 1 invoice pada periode ini</div>
        <div class="mini-table-title" style="margin-top:14px;">Top 5 Wilayah</div>
        <table style="width:100%; font-size:12.5px; border-collapse:collapse; margin-top:4px;">
          ${top5Wilayah.map((w, i) => `
            <tr>
              <td style="padding:3px 0; color:var(--ink-soft);">${i+1}. ${escapeHtml(w.lokasi)}</td>
              <td style="padding:3px 0; text-align:right; font-weight:600;">${fmtNum(w.invoiceUnik)} invoice</td>
            </tr>`).join('')}
        </table>
      </div>`;

    document.getElementById('dpKpiContent').innerHTML = `
      <div class="wa-share-wrap"><button class="wa-share-btn" id="btnWaShare">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
        Bagikan via WhatsApp
      </button></div>
      <div class="kpi-monitor-grid">
        ${cardSales}${cardRevenue}${cardInvoice}${cardOTD}${cardCollection}${cardWilayah}
      </div>`;
  };

  render();

  const attachWaBtn = () => {
    const btn = document.getElementById('btnWaShare');
    if (!btn) return;
    btn.addEventListener('click', () => {
      // Buka halaman kpi-share.html yang generate gambar KPI real-time via Canvas.
      // User simpan gambar → kirim ke grup WA sebagai foto (bukan link).
      // Kirim juga filter bulan yang sedang aktif di halaman (termasuk "all" /
      // Semua Bulan) supaya gambar yang di-share konsisten dengan tampilan layar,
      // bukan selalu berdasarkan tanggal berjalan.
      window.open('kpi-share.html?month=' + encodeURIComponent(dailyPerfState.kpi.month) + '&_=' + Date.now(), '_blank');
    });
  };
  attachWaBtn();

  kpiMonthEl.addEventListener('change', (e) => {
    dailyPerfState.kpi.month = e.target.value;
    render();
    attachWaBtn();
  });
}


/* ----- Sub-section: SALES (Grand Data 2027, header lengkap) ----- */
function renderDpSalesPanel(tx2027) {
  const todayTx = tx2027.filter(t => t.orderDate && isSameLocalDay(t.orderDate) && !t.isRetur);
  const totalToday = sum(todayTx, t => t.amount);
  const qtyToday = sum(todayTx, t => t.qty);
  const invoiceUnikToday = uniqueCount(todayTx, t => t.noInvoice);
  const mkiToday = sum(todayTx.filter(t => t.company === 'MKI'), t => t.amount);
  const cfnToday = sum(todayTx.filter(t => t.company === 'CFN'), t => t.amount);
  const todayLabel = fmtDateShort(TODAY);
  const rows = [...todayTx].sort((a, b) => (a.orderDate?.getTime() || 0) - (b.orderDate?.getTime() || 0));

  const html = `
    <div class="wa-share-wrap"><button class="wa-share-btn" id="btnWaShareSales">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
      Bagikan via WhatsApp
    </button></div>
    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">Total Sales Hari Ini (${todayLabel})</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(totalToday)}</div>
        <div class="kpi-sub">${fmtNum(invoiceUnikToday)} invoice &bull; ${fmtNum(qtyToday)} unit</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">MKI Hari Ini</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(mkiToday)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">CFN Hari Ini</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(cfnToday)}</div>
      </div>
    </div>
    <div class="panel">
      <h3>Daftar Transaksi Sales Hari Ini</h3>
      <p class="panel-note" id="dpSalesCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="dpSalesTable">
          <thead>
            <tr>
              <th>Order Date</th><th>No Invoice</th><th>Payment</th><th>Kode Pelanggan</th><th>Customer</th>
              <th>Kode Barang</th><th>Qty</th><th>Amount</th><th>Company</th><th>Lokasi</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="dpSalesPagination"></div>
    </div>
  `;
  document.getElementById('dpPanel-sales').innerHTML = html;

  const waBtnSales = document.getElementById('btnWaShareSales');
  if (waBtnSales) waBtnSales.addEventListener('click', () => window.open('sales-share.html?_=' + Date.now(), '_blank'));

  const state = dailyPerfState.sales; // dipakai cuma untuk state halaman, tanpa filter bulan/search lagi
  const renderTable = () => {
    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / DAILY_PERF_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * DAILY_PERF_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + DAILY_PERF_PAGE_SIZE);

    document.getElementById('dpSalesCount').innerHTML =
      `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> transaksi hari ini.`;

    document.querySelector('#dpSalesTable tbody').innerHTML = shown.length
      ? shown.map(t => `
        <tr>
          <td>${fmtDateShort(t.orderDate)}</td>
          <td>${escapeHtml(t.noInvoice)}</td>
          <td>${escapeHtml(t.payment)}</td>
          <td>${escapeHtml(t.kodePelanggan)}</td>
          <td>${escapeHtml(t.customer)}</td>
          <td>${escapeHtml(t.kodeBarang)}</td>
          <td>${fmtNum(t.qty)}</td>
          <td>${fmtRupiah(t.amount)}</td>
          <td>${escapeHtml(t.company)}</td>
          <td>${escapeHtml(t.lokasi)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="10" class="empty-row">Belum ada transaksi sales hari ini.</td></tr>`;

    renderDpPagination('dpSalesPagination', state, totalPages, renderTable);
  };
  renderTable();
}

/* ----- Sub-section: REVENUE (Rev SUM, hari ini saja) ----- */
function renderDpRevenuePanel(rev2027) {
  const todayRev = rev2027.filter(r => r.paymentDate && isSameLocalDay(r.paymentDate));
  const totalToday = sum(todayRev, r => r.pelunasan);
  const invoiceUnikToday = uniqueCount(todayRev, r => r.noFaktur);
  const mkiToday = sum(todayRev.filter(r => r.company === 'MKI'), r => r.pelunasan);
  const cfnToday = sum(todayRev.filter(r => r.company === 'CFN'), r => r.pelunasan);
  const todayLabel = fmtDateShort(TODAY);
  const rows = [...todayRev].sort((a, b) => (a.paymentDate?.getTime() || 0) - (b.paymentDate?.getTime() || 0));

  const html = `
    <div class="wa-share-wrap"><button class="wa-share-btn" id="btnWaShareRevenue">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
      Bagikan via WhatsApp
    </button></div>
    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">Total Revenue Hari Ini (${todayLabel})</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(totalToday)}</div>
        <div class="kpi-sub">${fmtNum(invoiceUnikToday)} invoice terbayar</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">MKI Hari Ini</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(mkiToday)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">CFN Hari Ini</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(cfnToday)}</div>
      </div>
    </div>
    <div class="panel">
      <h3>Daftar Pelunasan Revenue Hari Ini</h3>
      <p class="panel-note" id="dpRevCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="dpRevTable">
          <thead>
            <tr>
              <th>Payment Date</th><th>No Faktur</th><th>Kode Pelanggan</th><th>Customer</th><th>Pelunasan</th><th>Company</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="dpRevPagination"></div>
    </div>
  `;
  document.getElementById('dpPanel-revenue').innerHTML = html;

  const waBtnRevenue = document.getElementById('btnWaShareRevenue');
  if (waBtnRevenue) waBtnRevenue.addEventListener('click', () => window.open('revenue-share.html?_=' + Date.now(), '_blank'));

  const state = dailyPerfState.revenue;
  const renderTable = () => {
    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / DAILY_PERF_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * DAILY_PERF_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + DAILY_PERF_PAGE_SIZE);

    document.getElementById('dpRevCount').innerHTML =
      `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> pelunasan hari ini.`;

    document.querySelector('#dpRevTable tbody').innerHTML = shown.length
      ? shown.map(r => `
        <tr>
          <td>${fmtDateShort(r.paymentDate)}</td>
          <td>${escapeHtml(r.noFaktur)}</td>
          <td>${escapeHtml(r.kodePelanggan)}</td>
          <td>${escapeHtml(r.customer)}</td>
          <td>${fmtRupiah(r.pelunasan)}</td>
          <td>${escapeHtml(r.company)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="6" class="empty-row">Belum ada pelunasan revenue hari ini.</td></tr>`;

    renderDpPagination('dpRevPagination', state, totalPages, renderTable);
  };
  renderTable();
}

/* ----- Sub-section: ACCOUNT RECEIVABLE (AR 2027, kolom L-S) ----- */
function renderDpDeliveryPanel(tx2027) {
  // Filter otomatis: hanya transaksi yang Stage-nya bukan "Complete" dan
  // bukan "Return" — yaitu yang masih dalam proses pengiriman atau belum
  // diterima customer. Angka (1-25) dan nilai seperti "Cut Off"/"Same Day"
  // yang belum "Complete" tetap ditampilkan.
  const EXCLUDED_STAGES = ['complete', 'return'];
  const txPending = tx2027.filter(t => !EXCLUDED_STAGES.includes((t.stage || '').toLowerCase()));

  // Delivery Harian: transaksi dengan Stage "Complete" yang TANGGAL TERKIRIM-nya
  // hari ini (bukan tanggal input/order invoice) — supaya invoice yang diinput
  // hari sebelumnya tapi baru terkirim hari ini tetap terhitung.
  const txDeliveredToday = tx2027
    .filter(t => (t.stage || '').toLowerCase() === 'complete' && isSameLocalDay(t.tglTerkirim))
    .sort((a, b) => (a.noInvoice || '').localeCompare(b.noInvoice || '', undefined, { numeric: true }));
  const todayLabel = TODAY.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  const html = `
    <div class="panel">
      <div class="panel-head">
        <h3>Delivery Harian &mdash; Terkirim Hari Ini (${escapeHtml(todayLabel)})</h3>
        <button class="wa-share-btn" id="btnWaShareDelivery">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
          Bagikan via WhatsApp
        </button>
      </div>
      <p class="panel-note">${fmtNum(txDeliveredToday.length)} baris transaksi dengan Stage <strong>Complete</strong> dan Tanggal Terkirim hari ini, diurutkan berdasarkan No Invoice.</p>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr>
              <th>Order Date</th><th>Tgl Terkirim</th><th>No Invoice</th><th>Customer</th>
              <th>Kode Barang</th><th>Qty</th><th>Amount</th><th>Status</th>
              <th>Company</th><th>Koli</th><th>Status Ekspedisi</th><th>Lokasi</th>
            </tr>
          </thead>
          <tbody>
            ${txDeliveredToday.length ? txDeliveredToday.map(t => `
              <tr>
                <td>${fmtDateShort(t.orderDate)}</td>
                <td>${fmtDateShort(t.tglTerkirim)}</td>
                <td>${escapeHtml(t.noInvoice)}</td>
                <td>${escapeHtml(t.customer)}</td>
                <td>${escapeHtml(t.kodeBarang)}</td>
                <td>${fmtNum(t.qty)}</td>
                <td>${fmtRupiah(t.amount)}</td>
                <td>${escapeHtml(t.statusKirim)}</td>
                <td>${escapeHtml(t.company)}</td>
                <td>${fmtNum(t.koli)}</td>
                <td>${escapeHtml(t.statusEkspedisi)}</td>
                <td>${escapeHtml(t.lokasi)}</td>
              </tr>
            `).join('') : `<tr><td colspan="12" class="empty-row">Belum ada transaksi terkirim (Stage Complete) hari ini.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head daily-perf-controls">
        <h3 style="width:100%;">Transaksi Belum Dikirim</h3>
        <div class="filter-field">
          <label for="dpDelMonth">Filter Bulan</label>
          ${dpMonthSelectHtml('dpDelMonth')}
        </div>
        <div class="filter-field filter-field-grow">
          <label for="dpDelSearch">Cari Customer / No Invoice</label>
          <input type="text" id="dpDelSearch" class="text-input" placeholder="Ketik nama customer atau no invoice&hellip;" />
        </div>
      </div>
      <p class="panel-note" id="dpDelCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="dpDelTable">
          <thead>
            <tr>
              <th>Order Date</th><th>No Invoice</th><th>Customer</th>
              <th>Kode Barang</th><th>Qty</th><th>Amount</th><th>Status</th>
              <th>Company</th><th>Koli</th><th>Status Ekspedisi</th>
              <th>Lokasi</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="dpDelPagination"></div>
    </div>
  `;
  document.getElementById('dpPanel-delivery').innerHTML = html;

  const waBtn = document.getElementById('btnWaShareDelivery');
  if (waBtn) waBtn.addEventListener('click', () => window.open('delivery-share.html?_=' + Date.now(), '_blank'));

  const renderTable = () => {
    const state = dailyPerfState.delivery;
    let rows = txPending;
    if (state.month !== 'all') {
      const monthIdx = parseInt(state.month, 10);
      rows = rows.filter(t => t.orderDate && t.orderDate.getMonth() === monthIdx);
    }
    const q = state.search.trim().toUpperCase();
    if (q) rows = rows.filter(t => t.customer.includes(q) || t.noInvoice.toUpperCase().includes(q));
    rows = [...rows].sort((a, b) => (a.orderDate?.getTime() || 0) - (b.orderDate?.getTime() || 0));

    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / DAILY_PERF_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * DAILY_PERF_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + DAILY_PERF_PAGE_SIZE);

    document.getElementById('dpDelCount').innerHTML =
      `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> transaksi pengiriman belum selesai pada ${dpPeriodLabel(state.month)}.`;

    document.querySelector('#dpDelTable tbody').innerHTML = shown.length
      ? shown.map(t => `
        <tr>
          <td>${fmtDateShort(t.orderDate)}</td>
          <td>${escapeHtml(t.noInvoice)}</td>
          <td>${escapeHtml(t.customer)}</td>
          <td>${escapeHtml(t.kodeBarang)}</td>
          <td>${fmtNum(t.qty)}</td>
          <td>${fmtRupiah(t.amount)}</td>
          <td>${escapeHtml(t.statusKirim)}</td>
          <td>${escapeHtml(t.company)}</td>
          <td>${fmtNum(t.koli)}</td>
          <td>${escapeHtml(t.statusEkspedisi)}</td>
          <td>${escapeHtml(t.lokasi)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="11" class="empty-row">Tidak ada transaksi pengiriman yang belum selesai pada periode ini.</td></tr>`;

    renderDpPagination('dpDelPagination', state, totalPages, renderTable);
  };

  renderTable();
  document.getElementById('dpDelMonth').addEventListener('change', (e) => {
    dailyPerfState.delivery.month = e.target.value; dailyPerfState.delivery.page = 1; renderTable();
  });
  document.getElementById('dpDelSearch').addEventListener('input', (e) => {
    dailyPerfState.delivery.search = e.target.value; dailyPerfState.delivery.page = 1; renderTable();
  });
}

/* ----- Sub-section: PO GUDANG ----- */
function renderDpLogistikPanel(tx2027, stock) {
  const stockByKode = {};
  (stock.items || []).forEach(i => { stockByKode[i.kode] = i; });

  const rows = tx2027
    .filter(t => isSameLocalDay(t.orderDate) && !t.isRetur)
    .sort((a, b) => (a.noInvoice || '').localeCompare(b.noInvoice || '', undefined, { numeric: true }));

  const todayLabel = TODAY.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });

  const html = `
    <div class="panel">
      <div class="panel-head">
        <h3>Turnover Gudang &mdash; Kode Barang Keluar Hari Ini (${escapeHtml(todayLabel)})</h3>
        <button class="wa-share-btn" id="btnWaShareLogistik">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
          Bagikan via WhatsApp
        </button>
      </div>
      <p class="panel-note">${fmtNum(rows.length)} baris kode barang keluar pada tanggal berjalan. MKI/CFN Turnover dalam quantity unit; Sisa Stock adalah stock gudang terkini (sudah otomatis bersih dari turnover hari ini sesuai sheet Stock GD MKS).</p>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr>
              <th>No Invoice</th><th>Nama Customer</th><th>Kode Barang</th>
              <th>MKI Turnover</th><th>CFN Turnover</th>
              <th>Sisa Stock MKI</th><th>Sisa Stock CFN</th><th>Sisa Stock All Company</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map(t => {
              const st = stockByKode[t.kodeBarang];
              const sisaMKI = st ? st.stockMKI : null;
              const sisaCFN = st ? st.stockCFN : null;
              const sisaAll = st ? st.stockTotal : null;
              return `
              <tr>
                <td>${escapeHtml(t.noInvoice)}</td>
                <td>${escapeHtml(t.customer)}</td>
                <td>${escapeHtml(t.kodeBarang)}</td>
                <td>${t.company === 'MKI' ? fmtNum(t.qty) : '&ndash;'}</td>
                <td>${t.company === 'CFN' ? fmtNum(t.qty) : '&ndash;'}</td>
                <td>${st ? fmtNum(sisaMKI) : '&ndash;'}</td>
                <td>${st ? fmtNum(sisaCFN) : '&ndash;'}</td>
                <td>${st ? fmtNum(sisaAll) : '&ndash;'}</td>
              </tr>`;
            }).join('') : `<tr><td colspan="8" class="empty-row">Belum ada kode barang keluar hari ini.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
  document.getElementById('dpPanel-logistik').innerHTML = html;

  const waBtn = document.getElementById('btnWaShareLogistik');
  if (waBtn) waBtn.addEventListener('click', () => window.open('logistik-share.html?_=' + Date.now(), '_blank'));
}

/* ----- Sub-tab: COVERAGE AREA (Daily Performance) -----
   Lampiran seluruh wilayah cakupan dengan paginasi 10/halaman + pencarian.
   Saat wilayah dicari, muncul daftar customer dengan pembelanjaan terbesar
   (by total sales) di wilayah yang cocok dengan pencarian tsb, juga
   dipaginasi 10/halaman. ----- */
let salesViewMode = 'bulanan';

function renderSalesSection(m) {
  const s = m.salesTrend;
  const ic = m.invoiceCustomerSummary;
  const yoy = m.yoyComparison;
  const byco = m.salesByCompany;

  const html = `
    <div class="section-head">
      <div class="eyebrow">02 &mdash; Penjualan</div>
      <h2>Tren Penjualan (Sales) Tahun 2027</h2>
      <p class="lede">Analisis pergerakan nilai penjualan dari sheet Grand Data 2027, mencakup ringkasan invoice dan customer unik, komparasi terhadap tahun 2026, serta pembagian kontribusi antar perusahaan.</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Sales 2027 (s.d. hari ini)</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(ic.totalSales)}</div>
        <div class="kpi-sub">${fmtNum(ic.totalQty)} unit terjual</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Invoice Unik 2027</div>
        <div class="kpi-value">${fmtNum(ic.totalInvoiceUnik)}</div>
        <div class="kpi-sub">Per ${fmtDate(ic.asOf)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Customer Unik 2027</div>
        <div class="kpi-value">${fmtNum(ic.totalCustomerUnik)}</div>
        <div class="kpi-sub">Pelanggan aktif bertransaksi</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pertumbuhan Sales vs 2026</div>
        <div class="kpi-value">${deltaHtml(yoy.growthSales)}</div>
        <div class="kpi-sub">${fmtRupiah(yoy.totalSales2026)} &rarr; ${fmtRupiah(yoy.totalSales2027)}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Tren Penjualan per Periode</h3>
        <div class="toggle-group" id="salesViewToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
          <button class="toggle-btn" data-mode="semester">Per Semester</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartSalesTrend"></canvas></div>
    </div>

    <div class="panel">
      <h3>Komparasi Sales 2026 vs 2027 &amp; Target Tahunan</h3>
      <p class="panel-note">Sumber: sheet Sales SUM. Target Sales 2027: <strong>${fmtRupiah(yoy.totalTarget)}</strong> &mdash; tercapai <strong>${fmtPct(yoy.achievementSales)}</strong> dari target.</p>
      <div class="chart-wrap chart-wrap-md"><canvas id="chartYoySales"></canvas></div>
      <details class="fold-table">
        <summary>Lihat tabel rincian per bulan</summary>
        <div class="table-scroll"><table class="data-table" id="tblYoySales"></table></div>
      </details>
    </div>

    <div class="panel">
      <h3>Sales by Company &mdash; MKI vs CFN</h3>
      <div class="donut-pair">
        <div class="donut-box"><div class="mini-table-title">Share Sales per Company</div><div class="chart-wrap chart-wrap-xs"><canvas id="chartSalesByCompany"></canvas></div></div>
        <div class="donut-box"><div class="mini-table-title">Cash vs Credit (Semua Company)</div><div class="chart-wrap chart-wrap-xs"><canvas id="chartSalesByPayment"></canvas></div></div>
      </div>
      <div class="company-cards company-cards-row">
        <div class="company-card company-all">
            <div class="company-card-head">
              <span class="company-badge company-badge-all">ALL</span>
              <span class="company-pct">100%</span>
            </div>
            <div class="company-card-value">${fmtRupiah(byco.totalSales)}</div>
            <div class="company-card-row"><span>Quantity</span><strong>${fmtNum(byco.totalQty)} unit</strong></div>
            <div class="company-card-row"><span>Invoice Unik</span><strong>${fmtNum(byco.invoiceUnik)}</strong></div>
            <div class="company-card-row"><span>Customer Unik</span><strong>${fmtNum(byco.customerUnik)}</strong></div>
            <div class="company-card-sub">Berdasarkan Payment</div>
            <div class="company-card-row"><span>Cash</span><strong>${fmtRupiah(byco.payment.cash)} <em class="pay-pct">(${fmtPct(byco.payment.cashPct)})</em></strong></div>
            <div class="company-card-row"><span>Credit</span><strong>${fmtRupiah(byco.payment.credit)} <em class="pay-pct">(${fmtPct(byco.payment.creditPct)})</em></strong></div>
            ${byco.payment.lain ? `<div class="company-card-row"><span>Lainnya</span><strong>${fmtRupiah(byco.payment.lain)}</strong></div>` : ''}
          </div>
          ${byco.companies.map(c => `
            <div class="company-card company-${c.company.toLowerCase()}">
              <div class="company-card-head">
                <span class="company-badge company-badge-${c.company.toLowerCase()}">${c.company}</span>
                <span class="company-pct">${fmtPct(c.pct)}</span>
              </div>
              <div class="company-card-value">${fmtRupiah(c.sales)}</div>
              <div class="company-card-row"><span>Quantity</span><strong>${fmtNum(c.qty)} unit</strong></div>
              <div class="company-card-row"><span>Invoice Unik</span><strong>${fmtNum(c.invoiceUnik)}</strong></div>
              <div class="company-card-row"><span>Customer Unik</span><strong>${fmtNum(c.customerUnik)}</strong></div>
              <div class="company-card-sub">Berdasarkan Payment</div>
              <div class="company-card-row"><span>Cash</span><strong>${fmtRupiah(c.payment.cash)} <em class="pay-pct">(${fmtPct(c.payment.cashPct)})</em></strong></div>
              <div class="company-card-row"><span>Credit</span><strong>${fmtRupiah(c.payment.credit)} <em class="pay-pct">(${fmtPct(c.payment.creditPct)})</em></strong></div>
              ${c.payment.lain ? `<div class="company-card-row"><span>Lainnya</span><strong>${fmtRupiah(c.payment.lain)}</strong></div>` : ''}
            </div>
          `).join('')}
      </div>
    </div>

    <div class="panel">
      <h3>Rincian Transaksi Sales</h3>
      <div class="panel-head daily-perf-controls">
        <div class="filter-field">
          <label for="salesDetailMonth">Filter Bulan</label>
          ${dpMonthSelectHtml('salesDetailMonth')}
        </div>
        <div class="filter-field filter-field-grow">
          <label for="salesDetailSearch">Cari Customer / No Invoice / Kode Barang</label>
          <input type="text" id="salesDetailSearch" class="text-input" placeholder="Ketik nama customer, no invoice, atau kode barang&hellip;" />
        </div>
      </div>
      <p class="panel-note" id="salesDetailCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="salesDetailTable">
          <thead>
            <tr>
              <th>Order Date</th><th>No Invoice</th><th>Payment</th><th>Kode Pelanggan</th><th>Customer</th>
              <th>Kode Barang</th><th>Qty</th><th>Amount</th><th>Status</th>
              <th>Company</th><th>Koli</th><th>Stage</th><th>Status Ekspedisi</th>
              <th>Lokasi</th><th>Tgl Terkirim</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="salesDetailPagination"></div>
    </div>
  `;
  document.getElementById('s1').innerHTML = html;

  renderSalesTrendChart(s, salesViewMode);
  renderYoySalesChart(yoy);
  renderYoySalesTable(yoy);
  renderSalesByCompanyChart(byco);
  renderSalesDetailTable(filterYear(m.transactions, CURRENT_YEAR));

  document.querySelectorAll('#salesViewToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#salesViewToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      salesViewMode = btn.dataset.mode;
      renderSalesTrendChart(s, salesViewMode);
    });
  });
}

const SALES_DETAIL_PAGE_SIZE = 10;
let salesDetailState = { month: 'all', search: '', page: 1 };

function renderSalesDetailTable(tx2027) {
  const renderTable = () => {
    const state = salesDetailState;
    let rows = tx2027;
    if (state.month !== 'all') {
      const monthIdx = parseInt(state.month, 10);
      rows = rows.filter(t => t.orderDate && t.orderDate.getMonth() === monthIdx);
    }
    const q = state.search.trim().toUpperCase();
    if (q) rows = rows.filter(t => t.customer.includes(q) || t.noInvoice.toUpperCase().includes(q) || String(t.kodeBarang || '').toUpperCase().includes(q) || String(t.kodePelanggan || '').toUpperCase().includes(q));
    rows = [...rows].sort((a, b) => (a.orderDate?.getTime() || 0) - (b.orderDate?.getTime() || 0));

    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / SALES_DETAIL_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * SALES_DETAIL_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + SALES_DETAIL_PAGE_SIZE);

    document.getElementById('salesDetailCount').innerHTML =
      `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> transaksi pada ${dpPeriodLabel(state.month)}.`;

    document.querySelector('#salesDetailTable tbody').innerHTML = shown.length
      ? shown.map(t => `
        <tr>
          <td>${fmtDateShort(t.orderDate)}</td>
          <td>${escapeHtml(t.noInvoice)}</td>
          <td>${escapeHtml(t.payment)}</td>
          <td>${escapeHtml(t.kodePelanggan)}</td>
          <td>${escapeHtml(t.customer)}</td>
          <td>${escapeHtml(t.kodeBarang)}</td>
          <td>${fmtNum(t.qty)}</td>
          <td>${fmtRupiah(t.amount)}</td>
          <td>${escapeHtml(t.statusKirim)}</td>
          <td>${escapeHtml(t.company)}</td>
          <td>${fmtNum(t.koli)}</td>
          <td>${escapeHtml(t.stage)}</td>
          <td>${escapeHtml(t.statusEkspedisi)}</td>
          <td>${escapeHtml(t.lokasi)}</td>
          <td>${fmtDateShort(t.tglTerkirim)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="15" class="empty-row">Tidak ada transaksi yang cocok dengan filter ini.</td></tr>`;

    renderDpPagination('salesDetailPagination', state, totalPages, renderTable);
  };

  renderTable();
  document.getElementById('salesDetailMonth').addEventListener('change', (e) => {
    salesDetailState.month = e.target.value; salesDetailState.page = 1; renderTable();
  });
  document.getElementById('salesDetailSearch').addEventListener('input', (e) => {
    salesDetailState.search = e.target.value; salesDetailState.page = 1; renderTable();
  });
}

function renderSalesTrendChart(s, mode) {
  let labels, data;
  if (mode === 'bulanan') { labels = s.monthly.map(x => MONTH_NAMES_SHORT_ID[x.monthIdx]); data = s.monthly.map(x => x.value); }
  else if (mode === 'kuartal') { labels = s.quarters.map(x => x.label); data = s.quarters.map(x => x.value); }
  else { labels = s.semesters.map(x => x.label); data = s.semesters.map(x => x.value); }

  makeChart('chartSalesTrend', {
    type: 'line',
    data: { labels, datasets: [{
      label: 'Sales', data,
      borderColor: PALETTE.terra, backgroundColor: 'rgba(61,74,99,0.12)',
      fill: true, tension: 0.35, pointRadius: 6, pointHoverRadius: 9,
      pointBackgroundColor: PALETTE.terra, borderWidth: 2.5, pointHitRadius: 20,
    }]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderYoySalesChart(yoy) {
  makeChart('chartYoySales', {
    type: 'bar',
    data: {
      labels: yoy.months.map(m => MONTH_NAMES_SHORT_ID[m.monthIdx]),
      datasets: [
        { label: 'Sales 2026', data: yoy.months.map(m => m.sales2026), backgroundColor: PALETTE.slateLight, borderRadius: 4 },
        { label: 'Sales 2027', data: yoy.months.map(m => m.sales2027), backgroundColor: PALETTE.terra, borderRadius: 4 },
        { label: 'Target', data: yoy.months.map(m => m.targetSalesRevenue), type: 'line', borderColor: PALETTE.amber, borderDash: [6,4], borderWidth: 2, pointRadius: 0, fill: false },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtRupiah(ctx.parsed.y)}` } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderYoySalesTable(yoy) {
  const rows = yoy.months.map(m => `
    <tr>
      <td>${m.label}</td>
      <td>${fmtRupiah(m.sales2026)}</td>
      <td>${fmtRupiah(m.sales2027)}</td>
      <td>${deltaHtml(growthPct(m.sales2027, m.sales2026))}</td>
      <td>${fmtRupiah(m.targetSalesRevenue)}</td>
      <td>${achievementPillHtml(m.sales2027, m.targetSalesRevenue)}</td>
    </tr>
  `).join('');
  document.getElementById('tblYoySales').innerHTML = `
    <thead><tr><th>Bulan</th><th>Sales 2026</th><th>Sales 2027</th><th>Pertumbuhan</th><th>Target</th><th>Capaian vs Target</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr>
      <td>Total</td><td>${fmtRupiah(yoy.totalSales2026)}</td><td>${fmtRupiah(yoy.totalSales2027)}</td>
      <td>${deltaHtml(yoy.growthSales)}</td><td>${fmtRupiah(yoy.totalTarget)}</td>
      <td>${achievementPillHtml(yoy.totalSales2027, yoy.totalTarget)}</td>
    </tr></tfoot>
  `;
}

function renderSalesByCompanyChart(byco) {
  const colorMapSales = COMPANY_COLORS;
  const pay = byco.payment;
  makeChart('chartSalesByPayment', {
    type: 'doughnut',
    data: {
      labels: ['Cash', 'Credit'].concat(pay.lain ? ['Lainnya'] : []),
      datasets: [{ data: [pay.cash, pay.credit].concat(pay.lain ? [pay.lain] : []), backgroundColor: [PALETTE.sage, PALETTE.amber, PALETTE.slate], borderWidth: 0 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtRupiah(ctx.parsed)}` } } },
    },
  });
  makeChart('chartSalesByCompany', {
    type: 'doughnut',
    data: {
      labels: byco.companies.map(c => c.company),
      datasets: [{ data: byco.companies.map(c => c.sales), backgroundColor: byco.companies.map(c => colorMapSales[c.company] || PALETTE.slate), borderWidth: 0 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtRupiah(ctx.parsed)} (${fmtPct(byco.companies[ctx.dataIndex].pct)})` } } },
    },
  });
}

/* ==========================================================================
   SECTION 02 — TREN REVENUE
   ========================================================================== */
let revViewMode = 'bulanan';

function renderRevenueSection(m) {
  const r = m.revTrend;
  const yoy = m.yoyComparison;
  const byco = m.revenueByCompany;

  const html = `
    <div class="section-head">
      <div class="eyebrow">03 &mdash; Pendapatan</div>
      <h2>Tren Pendapatan (Revenue) Tahun 2027</h2>
      <p class="lede">Revenue dihitung dari pelunasan yang benar-benar diterima (sheet Rev SUM), berbeda dengan Sales yang mencatat nilai transaksi saat invoice terbit.</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Revenue 2027 (s.d. hari ini)</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(r.total)}</div>
        <div class="kpi-sub">Pelunasan diterima</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Invoice Unik Terbayar</div>
        <div class="kpi-value">${fmtNum(r.invoiceUnik)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Customer Unik Membayar</div>
        <div class="kpi-value">${fmtNum(r.customerUnik)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pertumbuhan Revenue vs 2026</div>
        <div class="kpi-value">${deltaHtml(yoy.growthRev)}</div>
        <div class="kpi-sub">${fmtRupiah(yoy.totalRev2026)} &rarr; ${fmtRupiah(yoy.totalRev2027)}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Tren Pendapatan per Periode</h3>
        <div class="toggle-group" id="revViewToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
          <button class="toggle-btn" data-mode="semester">Per Semester</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartRevTrend"></canvas></div>
    </div>

    <div class="panel">
      <h3>Komparasi Revenue 2026 vs 2027 &amp; Target Tahunan</h3>
      <p class="panel-note">Sumber: sheet Sales SUM. Target Revenue 2027: <strong>${fmtRupiah(yoy.totalTarget)}</strong> &mdash; tercapai <strong>${fmtPct(yoy.achievementRev)}</strong> dari target.</p>
      <div class="chart-wrap"><canvas id="chartYoyRev"></canvas></div>
      <table class="data-table" id="tblYoyRev"></table>
    </div>

    <div class="panel">
      <h3>Revenue by Company &mdash; MKI vs CFN</h3>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartRevByCompany"></canvas></div>
        <div class="company-cards">
          ${byco.companies.map(c => `
            <div class="company-card company-${c.company.toLowerCase()}">
              <div class="company-card-head">
                <span class="company-badge company-badge-${c.company.toLowerCase()}">${c.company}</span>
                <span class="company-pct">${fmtPct(c.pct)}</span>
              </div>
              <div class="company-card-value">${fmtRupiah(c.revenue)}</div>
              <div class="company-card-row"><span>Invoice Unik Terbayar</span><strong>${fmtNum(c.invoiceUnik)}</strong></div>
              <div class="company-card-row"><span>Customer Unik</span><strong>${fmtNum(c.customerUnik)}</strong></div>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Rincian Pelunasan Revenue</h3>
      <div class="panel-head daily-perf-controls">
        <div class="filter-field">
          <label for="revDetailMonth">Filter Bulan</label>
          ${dpMonthSelectHtml('revDetailMonth')}
        </div>
        <div class="filter-field filter-field-grow">
          <label for="revDetailSearch">Cari Customer / No Faktur</label>
          <input type="text" id="revDetailSearch" class="text-input" placeholder="Ketik nama customer atau no faktur&hellip;" />
        </div>
      </div>
      <p class="panel-note" id="revDetailCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="revDetailTable">
          <thead>
            <tr>
              <th>Payment Date</th><th>No Faktur</th><th>Kode Pelanggan</th><th>Customer</th><th>Pelunasan</th><th>Company</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="revDetailPagination"></div>
    </div>
  `;
  document.getElementById('s2').innerHTML = html;

  renderRevTrendChart(r, revViewMode);
  renderYoyRevChart(yoy);
  renderYoyRevTable(yoy);
  renderRevByCompanyChart(byco);
  renderRevenueDetailTable(m.revAllNormalized.filter(rv => rv.paymentDate && rv.paymentDate.getFullYear() === CURRENT_YEAR));

  document.querySelectorAll('#revViewToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#revViewToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      revViewMode = btn.dataset.mode;
      renderRevTrendChart(r, revViewMode);
    });
  });
}

const REV_DETAIL_PAGE_SIZE = 10;
let revDetailState = { month: 'all', search: '', page: 1 };

function renderRevenueDetailTable(rev2027) {
  const renderTable = () => {
    const state = revDetailState;
    let rows = rev2027;
    if (state.month !== 'all') {
      const monthIdx = parseInt(state.month, 10);
      rows = rows.filter(r => r.paymentDate && r.paymentDate.getMonth() === monthIdx);
    }
    const q = state.search.trim().toUpperCase();
    if (q) rows = rows.filter(r => r.customer.includes(q) || r.noFaktur.toUpperCase().includes(q));
    rows = [...rows].sort((a, b) => (a.paymentDate?.getTime() || 0) - (b.paymentDate?.getTime() || 0));

    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / REV_DETAIL_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * REV_DETAIL_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + REV_DETAIL_PAGE_SIZE);

    document.getElementById('revDetailCount').innerHTML =
      `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> transaksi pada ${dpPeriodLabel(state.month)}.`;

    document.querySelector('#revDetailTable tbody').innerHTML = shown.length
      ? shown.map(r => `
        <tr>
          <td>${fmtDateShort(r.paymentDate)}</td>
          <td>${escapeHtml(r.noFaktur)}</td>
          <td>${escapeHtml(r.kodePelanggan)}</td>
          <td>${escapeHtml(r.customer)}</td>
          <td>${fmtRupiah(r.pelunasan)}</td>
          <td>${escapeHtml(r.company)}</td>
        </tr>
      `).join('')
      : `<tr><td colspan="6" class="empty-row">Tidak ada data yang cocok dengan filter ini.</td></tr>`;

    renderDpPagination('revDetailPagination', state, totalPages, renderTable);
  };

  renderTable();
  document.getElementById('revDetailMonth').addEventListener('change', (e) => {
    revDetailState.month = e.target.value; revDetailState.page = 1; renderTable();
  });
  document.getElementById('revDetailSearch').addEventListener('input', (e) => {
    revDetailState.search = e.target.value; revDetailState.page = 1; renderTable();
  });
}

function renderRevTrendChart(r, mode) {
  let labels, data;
  if (mode === 'bulanan') { labels = r.monthly.map(x => MONTH_NAMES_SHORT_ID[x.monthIdx]); data = r.monthly.map(x => x.value); }
  else if (mode === 'kuartal') { labels = r.quarters.map(x => x.label); data = r.quarters.map(x => x.value); }
  else { labels = r.semesters.map(x => x.label); data = r.semesters.map(x => x.value); }

  makeChart('chartRevTrend', {
    type: 'line',
    data: { labels, datasets: [{
      label: 'Revenue', data,
      borderColor: PALETTE.sage, backgroundColor: 'rgba(31,157,138,0.14)',
      fill: true, tension: 0.35, pointRadius: 6, pointHoverRadius: 9,
      pointBackgroundColor: PALETTE.sage, borderWidth: 2.5, pointHitRadius: 20,
    }]},
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderYoyRevChart(yoy) {
  makeChart('chartYoyRev', {
    type: 'bar',
    data: {
      labels: yoy.months.map(m => MONTH_NAMES_SHORT_ID[m.monthIdx]),
      datasets: [
        { label: 'Revenue 2026', data: yoy.months.map(m => m.rev2026), backgroundColor: PALETTE.slateLight, borderRadius: 4 },
        { label: 'Revenue 2027', data: yoy.months.map(m => m.rev2027), backgroundColor: PALETTE.sage, borderRadius: 4 },
        { label: 'Target', data: yoy.months.map(m => m.targetSalesRevenue), type: 'line', borderColor: PALETTE.amber, borderDash: [6,4], borderWidth: 2, pointRadius: 0, fill: false },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtRupiah(ctx.parsed.y)}` } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderYoyRevTable(yoy) {
  const rows = yoy.months.map(m => `
    <tr>
      <td>${m.label}</td>
      <td>${fmtRupiah(m.rev2026)}</td>
      <td>${fmtRupiah(m.rev2027)}</td>
      <td>${deltaHtml(growthPct(m.rev2027, m.rev2026))}</td>
      <td>${fmtRupiah(m.targetSalesRevenue)}</td>
      <td>${achievementPillHtml(m.rev2027, m.targetSalesRevenue)}</td>
    </tr>
  `).join('');
  document.getElementById('tblYoyRev').innerHTML = `
    <thead><tr><th>Bulan</th><th>Revenue 2026</th><th>Revenue 2027</th><th>Pertumbuhan</th><th>Target</th><th>Capaian vs Target</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr>
      <td>Total</td><td>${fmtRupiah(yoy.totalRev2026)}</td><td>${fmtRupiah(yoy.totalRev2027)}</td>
      <td>${deltaHtml(yoy.growthRev)}</td><td>${fmtRupiah(yoy.totalTarget)}</td>
      <td>${achievementPillHtml(yoy.totalRev2027, yoy.totalTarget)}</td>
    </tr></tfoot>
  `;
}

function renderRevByCompanyChart(byco) {
  const colorMap = COMPANY_COLORS;
  makeChart('chartRevByCompany', {
    type: 'doughnut',
    data: {
      labels: byco.companies.map(c => c.company),
      datasets: [{ data: byco.companies.map(c => c.revenue), backgroundColor: byco.companies.map(c => colorMap[c.company] || PALETTE.slate), borderWidth: 0 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtRupiah(ctx.parsed)} (${fmtPct(byco.companies[ctx.dataIndex].pct)})` } } },
    },
  });
}

/* ==========================================================================
   SECTION 03 — RASIO SALES TO REVENUE
   ========================================================================== */
let ratioViewMode = 'bulanan';

function fmtJamKerjaId(hours) {
  const totalMin = Math.round((hours || 0) * 60);
  const h = Math.floor(totalMin / 60);
  const mnt = totalMin % 60;
  return `${h} jam ${mnt} menit`;
}

function monthLabelIdKpi(ym) {
  if (!ym) return '';
  if (ym === 'ALL') return 'Semua Bulan';
  const clean = String(ym).replace(/^K/, '');
  const [y, mm] = clean.split('-');
  const names = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const idx = parseInt(mm, 10) - 1;
  return names[idx] ? `${names[idx]} ${y}` : clean;
}

function monthShortIdKpi(ym) {
  const clean = String(ym || '').replace(/^K/, '');
  const [, mm] = clean.split('-');
  const names = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  const idx = parseInt(mm, 10) - 1;
  return names[idx] || clean;
}

/* Bingkai gambar share KPI Personel: header merah-gelap + footer, sama seperti halaman share lain */
function frameKpiShareImage(src, title) {
  const W = 1080, L = 40, headH = 106, footH = 56, gap = 24;
  const bw = W - 2 * L, bh = Math.round(src.height * bw / src.width);
  const H = headH + 4 + gap + bh + gap + footH;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#f4f5f8'; cx.fillRect(0, 0, W, H);
  let g = cx.createRadialGradient(W * 1.05, 160, 10, W * 1.05, 160, 520); g.addColorStop(0, 'rgba(209,25,32,.07)'); g.addColorStop(1, 'rgba(209,25,32,0)'); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  g = cx.createRadialGradient(-40, H * 0.6, 10, -40, H * 0.6, 480); g.addColorStop(0, 'rgba(47,111,224,.06)'); g.addColorStop(1, 'rgba(47,111,224,0)'); cx.fillStyle = g; cx.fillRect(0, 0, W, H);
  const hg = cx.createLinearGradient(0, 0, W, 0); hg.addColorStop(0, '#1d2230'); hg.addColorStop(0.55, '#7d141a'); hg.addColorStop(1, '#d11920');
  cx.fillStyle = hg; cx.fillRect(0, 0, W, headH);
  cx.save(); cx.beginPath(); cx.rect(0, 0, W, headH); cx.clip();
  const rg = cx.createRadialGradient(W * 0.86, -20, 10, W * 0.86, -20, headH * 3); rg.addColorStop(0, 'rgba(231,35,43,.55)'); rg.addColorStop(1, 'rgba(231,35,43,0)');
  cx.fillStyle = rg; cx.fillRect(0, 0, W, headH); cx.lineWidth = 2;
  for (let i = 0; i < 4; i++) { cx.strokeStyle = 'rgba(255,255,255,' + (0.07 + i * 0.025) + ')'; cx.beginPath(); cx.moveTo(-20, headH * (0.2 + i * 0.22)); cx.bezierCurveTo(W * 0.3, headH * (-0.4 + i * 0.3), W * 0.6, headH * (1.5 - i * 0.2), W + 20, headH * (0.1 + i * 0.25)); cx.stroke(); }
  cx.restore();
  const ag = cx.createLinearGradient(0, 0, W, 0); ag.addColorStop(0, '#d11920'); ag.addColorStop(1, '#e7232b'); cx.fillStyle = ag; cx.fillRect(0, headH, W, 4);
  cx.fillStyle = 'rgba(255,255,255,.65)'; cx.font = '600 20px Inter,sans-serif'; cx.fillText('MKI — CABANG MAKASSAR', 44, 34);
  cx.fillStyle = '#fff'; cx.font = '800 26px "Plus Jakarta Sans",Inter,sans-serif'; cx.fillText(title, 44, 72);
  const DY = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'], MO = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  const T = new Date();
  cx.fillStyle = 'rgba(255,255,255,.75)'; cx.font = '400 16px Inter,sans-serif'; cx.textAlign = 'right';
  cx.fillText(DY[T.getDay()] + ', ' + T.getDate() + ' ' + MO[T.getMonth()] + ' ' + T.getFullYear(), W - 44, 62); cx.textAlign = 'left';
  const by = headH + 4 + gap;
  cx.save(); cx.shadowColor = 'rgba(29,34,48,.12)'; cx.shadowBlur = 14; cx.shadowOffsetY = 3; cx.fillStyle = '#fff';
  cx.beginPath(); cx.roundRect ? cx.roundRect(L, by, bw, bh, 14) : cx.rect(L, by, bw, bh); cx.fill(); cx.restore();
  cx.save(); cx.beginPath(); cx.roundRect ? cx.roundRect(L, by, bw, bh, 14) : cx.rect(L, by, bw, bh); cx.clip();
  cx.drawImage(src, L, by, bw, bh); cx.restore();
  cx.fillStyle = '#e9ecf2'; cx.fillRect(0, H - footH, W, footH);
  cx.fillStyle = '#8a91a2'; cx.font = '400 13px Inter,sans-serif';
  cx.fillText('mkimakassar84-dev.github.io/Makassar2027  •  ' + new Date().toLocaleString('id-ID'), 44, H - 20);
  return cv;
}

const KPI_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbyZjdcOqCzQZ3i54Y2pAZVfbnMfuaEHmPFOaMhlpPqBgD958CWKTN5iujN4lPOkvJ43/exec';
let kpiPersonelState = null; // { months, byMonth, currentMonthLabel } — disimpan supaya filter bulan tidak perlu fetch ulang

function renderKpiPersonelSection(m) {
  const k = m.kpiPersonel;
  kpiPersonelState = k;

  const monthOptions = k.months.map(ym =>
    `<option value="${ym}"${ym === k.currentMonthLabel ? ' selected' : ''}>${monthLabelIdKpi(ym)}</option>`
  ).join('');

  const html = `
    <div class="section-head">
      <div class="eyebrow">13 &mdash; KPI Personel</div>
      <h2>KPI Personel &amp; Kepatuhan Absensi</h2>
      <p class="lede">Ringkasan kepatuhan kinerja harian seluruh staf cabang (Marketing &amp; Logistik), diambil langsung dari sistem KPI Personel. Klik nama personel untuk lihat detail tren &amp; indikator hariannya.</p>
    </div>

    <div class="kpi-month-filter">
      <label for="kpiMonthSelect">Bulan:</label>
      <select id="kpiMonthSelect">${monthOptions}</select>
    </div>

    <div class="wa-share-wrap"><button class="wa-share-btn" id="btnWaShareKpiPersonel">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
      Bagikan via WhatsApp
    </button></div>

    <div id="kpiPersonelBody"></div>
  `;
  document.getElementById('s11').innerHTML = html;

  document.getElementById('btnWaShareKpiPersonel').addEventListener('click', async () => {
    // Ambil snapshot kartu + grafik + ranking yang SEDANG tampil di dashboard,
    // kirim sebagai gambar ke WhatsApp. Caption menyertakan link ke
    // kpi-personel-share.html — halaman interaktif bersih (tanpa tombol share)
    // supaya penerima bisa tap nama personel dan lihat detailnya sendiri.
    const btn = document.getElementById('btnWaShareKpiPersonel');
    const activeMonth = document.getElementById('kpiMonthSelect').value;
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Menyiapkan gambar…';
    try {
      const captureEl = document.getElementById('kpiPersonelOnlyBody');
      const chartCanvas = document.getElementById('chartKpiPersonel');
      const chartInstance = CHART_REGISTRY['chartKpiPersonel'];
      // Chart.js sudah menggambar canvas ini di lebar layar HP yang sebenarnya (sempit).
      // html2canvas hanya memotret apa adanya — jadi sebelum motret, paksa chart resize
      // dulu ke lebar capture (1160px, mengikuti windowWidth 1200 di bawah dikurangi padding),
      // baru redraw, baru screenshot, baru kembalikan ke ukuran responsif semula.
      const captureWidth = 1160;
      const prevInlineWidth = chartCanvas.style.width;
      const prevInlineHeight = chartCanvas.style.height;
      if (chartInstance) {
        chartCanvas.style.width = captureWidth + 'px';
        chartInstance.resize(captureWidth, chartCanvas.height ? chartCanvas.clientHeight : 320);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
      const rawCanvas = await html2canvas(captureEl, { backgroundColor: '#ffffff', scale: 2, windowWidth: 1200 });
      try { await Promise.all(['600 20px Inter', '400 13px Inter', '800 26px "Plus Jakarta Sans"'].map(f => document.fonts.load(f))); } catch (e) {}
      const canvas = frameKpiShareImage(rawCanvas, 'KPI Personel — ' + monthLabelIdKpi(activeMonth));
      if (chartInstance) {
        chartCanvas.style.width = prevInlineWidth;
        chartCanvas.style.height = prevInlineHeight;
        chartInstance.resize();
      }
      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      const fn = 'KPI-Personel-' + activeMonth + '.png';
      const file = new File([blob], fn, { type: 'image/png' });
      const link = location.origin + location.pathname.replace(/[^/]*$/, '') + 'kpi-personel-share.html?month=' + encodeURIComponent(activeMonth);
      const caption = '📊 *KPI Personel \u2014 ' + monthLabelIdKpi(activeMonth) + '*\nCabang Makassar\n\nLihat detail & tren tiap personel di sini:\n' + link;
      const shareOrFallback = async () => {
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'KPI Personel', text: caption }).catch((e) => { if (e && e.name !== 'AbortError') fallback(); });
        } else {
          fallback();
        }
      };
      function fallback() {
        const a = document.createElement('a'); a.download = fn; a.href = canvas.toDataURL('image/png'); a.click();
        setTimeout(() => window.open('https://wa.me/?text=' + encodeURIComponent(caption), '_blank'), 700);
      }
      await shareOrFallback();
    } catch (err) {
      alert('Gagal membuat gambar: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  });

  document.getElementById('kpiMonthSelect').addEventListener('change', (e) => {
    renderKpiPersonelBody(kpiPersonelState.byMonth[e.target.value]);
  });

  renderKpiPersonelBody(k.byMonth[k.currentMonthLabel]);
}

function renderKpiPersonelBody(monthData) {
  const k = monthData;
  const rankingRows = k.people.map((p, i) => {
    return `
    <tr data-name="${escapeHtml(p.name)}">
      <td>${i + 1}</td>
      <td>${escapeHtml(p.name)}</td>
      <td><strong>${p.hasData ? (p.skorAkhir || 0) : '&ndash;'}</strong></td>
      <td>${p.hasData ? fmtPct(p.percent) : '&ndash;'}</td>
      <td>${p.hasData ? (p.hariSubmit + ' hari') : '&ndash;'}</td>
      <td>${p.hasData ? fmtJamKerjaId(p.totalJamKerja) : '&ndash;'}</td>
    </tr>
  `;
  }).join('');

  const html = `
    <div id="kpiPersonelOnlyBody">
      <div class="kpi-grid kpi-grid-4">
        <div class="kpi-card kpi-card-accent">
          <div class="kpi-label">Rata-Rata Kepatuhan Tim</div>
          <div class="kpi-value">${fmtPct(k.avgPercent)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Personel Terbaik (Skor Akhir)</div>
          <div class="kpi-value" style="font-size:22px">${k.best ? escapeHtml(k.best.name) + ' (' + (k.best.skorAkhir || 0) + ')' : '&ndash;'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Jam Kerja Tim</div>
          <div class="kpi-value" style="font-size:20px">${fmtJamKerjaId(k.totalJamTeam)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Jam Kerja Terbanyak</div>
          <div class="kpi-value" style="font-size:18px">${k.mostHours ? escapeHtml(k.mostHours.name) : '&ndash;'}</div>
          <div class="kpi-label" style="margin-top:4px; margin-bottom:0">${k.mostHours ? fmtJamKerjaId(k.mostHours.totalJamKerja) : ''}</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Perbandingan Kepatuhan per Personel</h3></div>
        <div class="chart-wrap"><canvas id="chartKpiPersonel"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Ranking Tim &mdash; ${monthLabelIdKpi(k.yearMonth)}</h3></div>
        <table class="data-table kpi-clickable">
          <thead><tr><th>#</th><th>Nama</th><th>Skor Akhir</th><th>Kepatuhan</th><th>Total Hari Submit</th><th>Total Jam Kerja</th></tr></thead>
          <tbody>${rankingRows}</tbody>
        </table>
      </div>
    </div>

    <div class="section-head" style="margin-top:32px">
      <div class="eyebrow">13.1 &mdash; KPI Cabang Makassar</div>
      <h2>Rekap Kinerja Cabang MAKASSAR</h2>
      <p class="lede">Rekap kepatuhan gabungan cabang (bukan per personel) &mdash; target sales/revenue/invoice harian, delivery, absensi marketing &amp; logistik, dan laporan harian.</p>
    </div>

    <div class="wa-share-wrap"><button class="wa-share-btn" id="btnWaShareKpiMakassar">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
      Bagikan via WhatsApp
    </button></div>

    <div id="kpiMakassarBody"></div>
  `;
  document.getElementById('kpiPersonelBody').innerHTML = html;
  renderKpiPersonelChart(k);
  renderKpiMakassarSubsection(k.yearMonth === 'ALL' ? kpiPersonelState.currentMonthLabel : k.yearMonth);

  document.getElementById('btnWaShareKpiMakassar').addEventListener('click', async () => {
    const activeMonth = k.yearMonth === 'ALL' ? kpiPersonelState.currentMonthLabel : k.yearMonth;
    const btn = document.getElementById('btnWaShareKpiMakassar');
    const originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Menyiapkan gambar…';
    try {
      const canvas = await html2canvas(document.getElementById('kpiMakassarBody'), { backgroundColor: '#ffffff', scale: 2, windowWidth: 1200 });
      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      const fn = 'KPI-Cabang-Makassar-' + activeMonth + '.png';
      const file = new File([blob], fn, { type: 'image/png' });
      const link = location.origin + location.pathname.replace(/[^/]*$/, '') + 'kpi-makassar-share.html?month=' + encodeURIComponent(activeMonth);
      const caption = '📊 *Rekap Kinerja Cabang MAKASSAR \u2014 ' + monthLabelIdKpi(activeMonth) + '*\nCabang Makassar\n\nLihat detail & tren lengkap di sini:\n' + link;
      const shareOrFallback = async () => {
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Rekap Kinerja Cabang Makassar', text: caption }).catch((e) => { if (e && e.name !== 'AbortError') fallback(); });
        } else {
          fallback();
        }
      };
      function fallback() {
        const a = document.createElement('a'); a.download = fn; a.href = canvas.toDataURL('image/png'); a.click();
        setTimeout(() => window.open('https://wa.me/?text=' + encodeURIComponent(caption), '_blank'), 700);
      }
      await shareOrFallback();
    } catch (err) {
      alert('Gagal membuat gambar: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    }
  });

  document.querySelectorAll('#kpiPersonelBody .data-table.kpi-clickable tbody tr').forEach(tr => {
    tr.addEventListener('click', () => {
      const targetMonth = k.yearMonth === 'ALL' ? kpiPersonelState.currentMonthLabel : k.yearMonth;
      openKpiPersonelDetail(tr.dataset.name, targetMonth);
    });
  });
}

const KPI_PHOTO_MAP = {
  ASTRID: 'astrid.jpg',
  ADI: 'adi.jpg',
  REZA: 'reza.jpg',
  PUTRI: 'putri.jpg',
  BURHAMIN: 'burhamin.jpg',
  ZUL: 'zul.jpg',
  ASPAR: 'aspar.jpg',
  TAUFIK: 'taufik.jpg',
};
const kpiPhotoImageCache = {}; // nama -> Image() sudah dimuat, dipakai ulang antar render supaya tidak load ulang tiap ganti bulan

function getKpiPhotoImage(name) {
  if (kpiPhotoImageCache[name]) return kpiPhotoImageCache[name];
  const img = new Image();
  img.src = KPI_PHOTO_MAP[name] || '';
  kpiPhotoImageCache[name] = img;
  return img;
}

// Plugin custom: gambar foto personel di dalam area batang (bar), rata atas
// (supaya wajah tetap kelihatan meski batangnya pendek), dengan sedikit warna
// overlay sesuai status kepatuhan (hijau/kuning/merah) di bagian bawah batang.
const kpiPersonelPhotoPlugin = {
  id: 'kpiPersonelPhoto',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    const labels = chart.data.labels;
    const colors = chart.data.datasets[0].backgroundColor;

    meta.data.forEach((bar, i) => {
      const name = labels[i];
      const img = getKpiPhotoImage(name);
      const x0 = bar.x - bar.width / 2;
      const rectW = bar.width;
      const rectH = bar.base - bar.y;
      if (rectW <= 0 || rectH <= 0) return;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, bar.y, rectW, rectH);
      ctx.clip();

      if (img.complete && img.naturalWidth > 0) {
        const imgRatio = img.naturalWidth / img.naturalHeight;
        const rectRatio = rectW / rectH;
        let drawW, drawH, drawX, drawY;
        if (imgRatio > rectRatio) {
          drawH = rectH; drawW = drawH * imgRatio;
          drawX = x0 - (drawW - rectW) / 2; drawY = bar.y;
        } else {
          drawW = rectW; drawH = drawW / imgRatio;
          drawX = x0; drawY = bar.y; // rata atas — wajah tetap tampak walau batang pendek
        }
        ctx.drawImage(img, drawX, drawY, drawW, drawH);
        ctx.fillStyle = 'rgba(58,53,48,.12)';
        ctx.fillRect(x0, bar.y, rectW, rectH);
      } else {
        ctx.fillStyle = colors[i];
        ctx.fillRect(x0, bar.y, rectW, rectH);
        if (!img.__wired) {
          img.__wired = true;
          img.addEventListener('load', () => chart.draw());
        }
      }

      ctx.fillStyle = colors[i];
      ctx.fillRect(x0, bar.base - 5, rectW, 5);
      ctx.restore();
    });
  },
};

function renderKpiPersonelChart(k) {
  makeChart('chartKpiPersonel', {
    type: 'bar',
    data: {
      labels: k.people.map(p => p.name),
      datasets: [{
        label: 'Kepatuhan (%)',
        data: k.people.map(p => p.hasData ? Math.round(p.percent * 10) / 10 : 0),
        backgroundColor: k.people.map(p => p.percent >= 80 ? PALETTE.green : (p.percent >= 50 ? PALETTE.yellow : PALETTE.red)),
        borderRadius: 4,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => fmtPct(ctx.parsed.y) } },
      },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false } },
      },
    },
    plugins: [kpiPersonelPhotoPlugin],
  });
}

/* ---- Sub-section 12.1 — KPI Cabang Makassar: rekap kepatuhan gabungan
   cabang (bukan per personel), ditampilkan inline di bawah Ranking Tim
   dengan tampilan & komponen yang sama persis dengan modal detail personel
   (kartu indikator terkuat/terlemah, tren harian, tren bulanan, kepatuhan
   per indikator) — hanya beda dirender langsung di section, bukan overlay. ---- */
function kpiPerformanceLabelDash(percent) {
  if (percent >= 90) return { text: 'SANGAT BAIK', color: PALETTE.green };
  if (percent >= 75) return { text: 'BAIK', color: PALETTE.yellow };
  return { text: 'CUKUP', color: PALETTE.red };
}

function renderKpiMakassarDayDetail(detail, dayNum) {
  const area = document.getElementById('kpiMakassarDayDetail');
  if (!area) return;
  const d = detail.days.find(x => x.day === Number(dayNum));
  const rows = (detail.indicatorStats || []).map((s, i) => {
    const on = d && d.values[i];
    const evi = d && on ? renderKpiEvidenceHtml(d.evidence[i]) : '';
    return `<div class="kpi-indicator-row${evi ? ' has-evi' : ''}"><span>${escapeHtml(s.label)}</span><span class="kpi-indicator-badge ${on ? 'ok' : 'low'}">${on ? 'YA' : 'TIDAK'}</span></div>${evi}`;
  }).join('');
  const jamInfo = d && (d.jamDatang || d.jamPulang)
    ? `<div class="kpi-modal-sub" style="margin:0 0 6px">Jam Datang: ${d.jamDatang || '-'} &middot; Jam Pulang: ${d.jamPulang || '-'}</div>`
    : '';
  const heading = `<div class="kpi-modal-sub" style="margin:0 0 6px; font-weight:600">Tanggal ${dayNum}</div>`;
  area.innerHTML = heading + jamInfo + (rows || '<p class="kpi-modal-loading">Belum diisi hari itu.</p>');
}

const KPI_WEEKDAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function renderKpiMakassarSubsection(yearMonthKey) {
  const wrap = document.getElementById('kpiMakassarBody');
  if (!wrap) return;
  const detail = buildKpiPersonDetail('MAKASSAR', yearMonthKey, kpiPersonelState.byPersonMonth, kpiPersonelState.months);
  const perfLbl = kpiPerformanceLabelDash(detail.monthPercent || 0);

  const indicatorRows = (detail.indicatorStats || []).map(s => {
    const cls = s.percent >= 80 ? 'ok' : (s.percent >= 50 ? 'mid' : 'low');
    return `<div class="kpi-indicator-row"><span>${escapeHtml(s.label)}</span><span class="kpi-indicator-badge ${cls}">${s.percent}%</span></div>`;
  }).join('');

  wrap.innerHTML = `
    <div class="kpi-perf-banner" style="background:${perfLbl.color}22; color:${perfLbl.color}; border:1px solid ${perfLbl.color}55; border-radius:8px; padding:8px 14px; font-weight:600; margin-bottom:14px;">
      Predikat Bulan Ini: ${perfLbl.text}
    </div>

    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card accent">
        <div class="kpi-label">Persentase Kinerja Harian Bulan ini</div>
        <div class="kpi-value">${fmtPct(detail.monthPercent || 0)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Jumlah Hari Kerja Terhitung</div>
        <div class="kpi-value">${detail.countedDays || 0}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Indikator Terkuat</div>
        <div class="kpi-value" style="font-size:15px">${detail.strongest ? escapeHtml(detail.strongest.label) : '&ndash;'}</div>
        <div class="kpi-label" style="margin-top:4px; margin-bottom:0; color:${PALETTE.green}">${detail.strongest ? detail.strongest.percent + '%' : ''}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Indikator Terlemah</div>
        <div class="kpi-value" style="font-size:15px">${detail.weakest ? escapeHtml(detail.weakest.label) : '&ndash;'}</div>
        <div class="kpi-label" style="margin-top:4px; margin-bottom:0; color:${PALETTE.red}">${detail.weakest ? detail.weakest.percent + '%' : ''}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>Tren Kinerja Harian</h3></div>
      <div class="chart-wrap" style="height:220px"><canvas id="chartMakassarDaily"></canvas></div>
      <p class="kpi-modal-sub" style="margin-top:6px">Klik salah satu batang untuk lihat performa indikator hari itu.</p>
      <div id="kpiMakassarDayDetail" style="margin-top:8px"></div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>Tren Kepatuhan Bulanan</h3></div>
      <div class="chart-wrap" style="height:200px"><canvas id="chartMakassarMonthly"></canvas></div>
    </div>

    <div class="panel">
      <div class="panel-head"><h3>Kepatuhan per Indikator</h3></div>
      ${indicatorRows || '<p class="kpi-modal-loading">Belum ada data indikator.</p>'}
    </div>
  `;

  makeChart('chartMakassarDaily', {
    type: 'bar',
    data: {
      labels: detail.days.map(d => d.day),
      datasets: [{
        label: 'Kepatuhan harian (%)',
        data: detail.days.map(d => d.submitted ? d.dailyPercent : null),
        backgroundColor: ctx => {
          const v = ctx.raw;
          if (v === null || v === undefined) return PALETTE.slateLight;
          return v >= 80 ? PALETTE.green : (v >= 50 ? PALETTE.yellow : PALETTE.red);
        },
        borderRadius: 3,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, elements) => {
        if (!elements || !elements.length) return;
        const idx = elements[0].index;
        const dayNum = detail.days[idx] ? detail.days[idx].day : null;
        if (dayNum) renderKpiMakassarDayDetail(detail, dayNum);
      },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ctx.parsed.y === null ? 'Belum diisi hari itu' : fmtPct(ctx.parsed.y) } } },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 9 } } },
      },
    },
  });

  // (Tidak auto-render hari terakhir lagi — detail hanya muncul saat batang grafik diklik.)

  makeChart('chartMakassarMonthly', {
    type: 'line',
    data: {
      labels: detail.trend.map(t => monthShortIdKpi(t.month)),
      datasets: [{
        label: 'Kepatuhan bulanan (%)',
        data: detail.trend.map(t => t.percent),
        borderColor: PALETTE.slate,
        backgroundColor: PALETTE.slateLight,
        fill: true, tension: 0.25,
        pointRadius: 5, pointHoverRadius: 8, pointHitRadius: 20, pointBackgroundColor: PALETTE.slate,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      layout: { padding: { top: 8 } },
      clip: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtPct(ctx.parsed.y) } } },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false } },
      },
    },
  });
}

/* ---- Detail personel: klik nama -> modal dengan tren harian, tren bulanan,
   dan kepatuhan per indikator, persis seperti tampilan aplikasi KPI REKAP
   (data diambil dari endpoint backend yang sama). ---- */
function openKpiPersonelDetail(name, yearMonthKey) {
  const overlay = document.createElement('div');
  overlay.className = 'kpi-modal-overlay';
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('show'));

  const detail = buildKpiPersonDetail(name, yearMonthKey, kpiPersonelState.byPersonMonth, kpiPersonelState.months);
  renderKpiPersonelModalBody(overlay, name, yearMonthKey, detail);
}

function renderKpiPersonelModalBody(overlay, name, yearMonthKey, detail) {
  const perfLbl = kpiPerformanceLabelDash(detail.monthPercent || 0);
  const indicatorRows = (detail.indicatorStats || []).map(s => {
    const cls = s.percent >= 80 ? 'ok' : (s.percent >= 50 ? 'mid' : 'low');
    return `<div class="kpi-indicator-row"><span>${escapeHtml(s.label)}</span><span class="kpi-indicator-badge ${cls}">${s.percent}%</span></div>`;
  }).join('');

  const submittedDays = detail.days.filter(d => d.submitted);
  const dateOptions = submittedDays.map(d =>
    `<option value="${d.day}">${d.day} ${monthLabelIdKpi(yearMonthKey).split(' ')[0]}</option>`
  ).join('');
  const defaultDay = submittedDays.length ? submittedDays[submittedDays.length - 1].day : null;

  overlay.innerHTML = `
    <div class="kpi-modal-box">
      <div class="kpi-modal-head">
        <div>
          <h3>${escapeHtml(name)}</h3>
          <div class="kpi-modal-sub">${monthLabelIdKpi(yearMonthKey)} &middot; Kepatuhan bulan ini: ${fmtPct(detail.monthPercent || 0)} &middot; ${detail.countedDays || 0} hari kerja terhitung</div>
        </div>
        <button type="button" class="kpi-modal-close" aria-label="Tutup">&times;</button>
      </div>

      <div class="kpi-grid kpi-grid-3">
        <div class="kpi-card">
          <div class="kpi-label">Predikat Bulan Ini</div>
          <div class="kpi-value" style="font-size:16px; color:${perfLbl.color}">${perfLbl.text}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Indikator Terkuat</div>
          <div class="kpi-value" style="font-size:15px">${detail.strongest ? escapeHtml(detail.strongest.label) : '&ndash;'}</div>
          <div class="kpi-label" style="margin-top:4px; margin-bottom:0; color:${PALETTE.green}">${detail.strongest ? detail.strongest.percent + '%' : ''}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Indikator Terlemah</div>
          <div class="kpi-value" style="font-size:15px">${detail.weakest ? escapeHtml(detail.weakest.label) : '&ndash;'}</div>
          <div class="kpi-label" style="margin-top:4px; margin-bottom:0; color:${PALETTE.red}">${detail.weakest ? detail.weakest.percent + '%' : ''}</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Tren Kepatuhan Harian</h3></div>
        <div class="chart-wrap" style="height:220px"><canvas id="kpiModalDailyChart"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Tren Kepatuhan Bulanan</h3></div>
        <div class="chart-wrap" style="height:200px"><canvas id="kpiModalMonthlyChart"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Kepatuhan per Indikator</h3></div>
        ${indicatorRows || '<p class="kpi-modal-loading">Belum ada data indikator.</p>'}
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Cek Indikator per Tanggal</h3></div>
        ${dateOptions ? `
          <div class="kpi-month-filter" style="margin-top:0">
            <label for="kpiDaySelect">Tanggal:</label>
            <select id="kpiDaySelect">${dateOptions}</select>
          </div>
          <div id="kpiDayDetail"></div>
        ` : '<p class="kpi-modal-loading">Belum ada hari yang tersubmit bulan ini.</p>'}
      </div>
    </div>
  `;

  const close = () => { overlay.classList.remove('show'); setTimeout(() => overlay.remove(), 200); };
  overlay.querySelector('.kpi-modal-close').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  makeChart('kpiModalDailyChart', {
    type: 'bar',
    data: {
      labels: detail.days.map(d => d.day),
      datasets: [{
        label: 'Kepatuhan harian (%)',
        data: detail.days.map(d => d.submitted ? d.dailyPercent : null),
        backgroundColor: ctx => {
          const v = ctx.raw;
          if (v === null || v === undefined) return PALETTE.slateLight;
          return v >= 80 ? PALETTE.green : (v >= 50 ? PALETTE.yellow : PALETTE.red);
        },
        borderRadius: 3,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ctx.parsed.y === null ? 'Belum diisi hari itu' : fmtPct(ctx.parsed.y) } } },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 9 } } },
      },
    },
  });

  makeChart('kpiModalMonthlyChart', {
    type: 'line',
    data: {
      labels: detail.trend.map(t => monthShortIdKpi(t.month)),
      datasets: [{
        label: 'Kepatuhan bulanan (%)',
        data: detail.trend.map(t => t.percent),
        borderColor: PALETTE.slate,
        backgroundColor: PALETTE.slateLight,
        fill: true, tension: 0.25,
        pointRadius: 5, pointHoverRadius: 8, pointHitRadius: 20, pointBackgroundColor: PALETTE.slate,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      layout: { padding: { top: 8 } },
      clip: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtPct(ctx.parsed.y) } } },
      scales: {
        y: { beginAtZero: true, max: 100, ticks: { callback: v => v + '%' }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false } },
      },
    },
  });

  if (defaultDay) {
    const daySelect = overlay.querySelector('#kpiDaySelect');
    daySelect.value = String(defaultDay);
    const renderDay = (dayNum) => {
      const d = detail.days.find(x => x.day === Number(dayNum));
      const rows = (detail.indicatorStats || []).map((s, i) => {
        const on = d && d.values[i];
        const evi = d && on ? renderKpiEvidenceHtml(d.evidence[i]) : '';
        return `<div class="kpi-indicator-row${evi ? ' has-evi' : ''}"><span>${escapeHtml(s.label)}</span><span class="kpi-indicator-badge ${on ? 'ok' : 'low'}">${on ? 'YA' : 'TIDAK'}</span></div>${evi}`;
      }).join('');
      const jamInfo = d && (d.jamDatang || d.jamPulang)
        ? `<div class="kpi-modal-sub" style="margin:8px 0 4px">Jam Datang: ${d.jamDatang || '-'} &middot; Jam Pulang: ${d.jamPulang || '-'}</div>`
        : '';
      overlay.querySelector('#kpiDayDetail').innerHTML = jamInfo + rows;
    };
    renderDay(defaultDay);
    daySelect.addEventListener('change', (e) => renderDay(e.target.value));
  }
}

// Render isi bukti/evidence 1 indikator (disimpan sistem KPI Personel sebagai JSON —
// objek tunggal untuk indikator non-repeatable, atau array objek untuk yang bisa
// diisi berkali-kali dalam 1 hari, seperti "Baris 1", "Baris 2" dst di aplikasi asli).
function renderKpiEvidenceHtml(raw) {
  if (!raw) return '';
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { return ''; }
  if (!parsed) return '';

  const renderKv = (obj) => Object.keys(obj).map(k =>
    `<div class="kpi-evi-row"><span class="kpi-evi-k">${escapeHtml(k)}</span><span class="kpi-evi-v">${escapeHtml(obj[k])}</span></div>`
  ).join('');

  if (Array.isArray(parsed)) {
    if (!parsed.length) return '';
    return `<div class="kpi-evi-block">${parsed.map((item, i) =>
      `<div class="kpi-evi-baris">Baris ${i + 1}</div>${renderKv(item)}`
    ).join('')}</div>`;
  }
  if (typeof parsed === 'object') {
    if (!Object.keys(parsed).length) return '';
    return `<div class="kpi-evi-block">${renderKv(parsed)}</div>`;
  }
  return '';
}

function renderRatioSection(m) {
  const ratio = m.salesToRevenueRatio;

  const html = `
    <div class="section-head">
      <div class="eyebrow">04 &mdash; Rasio</div>
      <h2>Rasio Sales terhadap Revenue 2027</h2>
      <p class="lede">Mengukur seberapa besar nilai penjualan yang sudah benar-benar terkonversi menjadi pendapatan (lunas dibayar). Sales bersumber dari Grand Data 2027, Revenue dari Rev SUM.</p>
    </div>

    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">Total Sales 2027</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(ratio.totalSales)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Revenue 2027</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(ratio.totalRevenue)}</div>
      </div>
      <div class="kpi-card kpi-card-accent">
        <div class="kpi-label">Rasio Revenue / Sales</div>
        <div class="kpi-value">${fmtPct(ratio.totalRatio)}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Rasio Sales to Revenue per Periode</h3>
        <div class="toggle-group" id="ratioViewToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
          <button class="toggle-btn" data-mode="semester">Per Semester</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartRatio"></canvas></div>
      <table class="data-table" id="tblRatio"></table>
    </div>
  `;
  document.getElementById('s3').innerHTML = html;

  renderRatioChart(ratio, ratioViewMode);
  renderRatioTable(ratio, ratioViewMode);

  document.querySelectorAll('#ratioViewToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#ratioViewToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      ratioViewMode = btn.dataset.mode;
      renderRatioChart(ratio, ratioViewMode);
      renderRatioTable(ratio, ratioViewMode);
    });
  });
}

function getRatioData(ratio, mode) {
  if (mode === 'bulanan') return ratio.monthly.map(x => ({ label: MONTH_NAMES_SHORT_ID[x.monthIdx], ...x }));
  if (mode === 'kuartal') return ratio.quarters;
  return ratio.semesters;
}

function renderRatioChart(ratio, mode) {
  const data = getRatioData(ratio, mode);
  makeChart('chartRatio', {
    data: {
      labels: data.map(x => x.label),
      datasets: [
        { type: 'bar', label: 'Sales', data: data.map(x => x.sales), backgroundColor: PALETTE.terraLight, borderRadius: 4, yAxisID: 'y' },
        { type: 'bar', label: 'Revenue', data: data.map(x => x.revenue), backgroundColor: PALETTE.sageLight, borderRadius: 4, yAxisID: 'y' },
        { type: 'line', label: 'Rasio (%)', data: data.map(x => x.ratio), borderColor: PALETTE.amber, borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: PALETTE.amber, yAxisID: 'y1', tension: 0.3 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { tooltip: { callbacks: { label: ctx => ctx.dataset.yAxisID === 'y1' ? `Rasio: ${fmtPct(ctx.parsed.y)}` : `${ctx.dataset.label}: ${fmtRupiah(ctx.parsed.y)}` } } },
      scales: {
        y: { position: 'left', ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } },
        y1: { position: 'right', ticks: { callback: v => v + '%' }, grid: { display: false }, min: 0 },
        x: { grid: { display: false } },
      },
    },
  });
}

function renderRatioTable(ratio, mode) {
  const data = getRatioData(ratio, mode);
  const rows = data.map(x => `<tr><td>${x.label}</td><td>${fmtRupiah(x.sales)}</td><td>${fmtRupiah(x.revenue)}</td><td>${fmtPct(x.ratio)}</td></tr>`).join('');
  document.getElementById('tblRatio').innerHTML = `
    <thead><tr><th>Periode</th><th>Sales</th><th>Revenue</th><th>Rasio</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>Total</td><td>${fmtRupiah(ratio.totalSales)}</td><td>${fmtRupiah(ratio.totalRevenue)}</td><td>${fmtPct(ratio.totalRatio)}</td></tr></tfoot>
  `;
}

/* ==========================================================================
   SECTION 04 — PERFORMA & ZONA WILAYAH KABUPATEN/KOTA
   ========================================================================== */
let zonaCoverageMode = 'bulanan';
let zonaCustUnikMode = 'bulanan';
let zonaFilter = 'semua'; // semua | hijau | kuning | merah
let wilayahSearch = '';
let wilayahTablePage = 1;
const WILAYAH_PAGE_SIZE = 15;

function renderZonaSection(m) {
  const z = m.zonaWilayah;
  const custTrend = m.customerUnikTrend;
  const tx2027ForCustUnik = filterYear(m.transactions, CURRENT_YEAR);
  const grandTotalSales = m.invoiceCustomerSummary.totalSales;
  const wilayahMonthlyAgg = buildMonthlyAggByKey(m.transactions, t => t.lokasi);

  const html = `
    <div class="section-head">
      <div class="eyebrow">06 &mdash; Wilayah</div>
      <h2>Performa &amp; Zona Wilayah Kabupaten/Kota</h2>
      <p class="lede">Pembagian zona berdasarkan total invoice unik tahun 2027 (sheet KPI Monitoring). Zona <strong>Merah</strong>: 0&ndash;20 invoice, <strong>Kuning</strong>: 20&ndash;50 invoice, <strong>Hijau</strong>: lebih dari 50 invoice.</p>
    </div>

    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card">
        <div class="kpi-label">Total Wilayah Tercatat</div>
        <div class="kpi-value">${fmtNum(z.totalWilayah)}</div>
      </div>
      <div class="kpi-card kpi-card-zone-hijau">
        <div class="kpi-label">Zona Hijau (&gt;50 invoice)</div>
        <div class="kpi-value">${fmtNum(z.zoneCounts.hijau)}</div>
        <div class="kpi-sub">${fmtPct(z.totalWilayah > 0 ? (z.zoneCounts.hijau / z.totalWilayah) * 100 : 0)} dari total wilayah</div>
      </div>
      <div class="kpi-card kpi-card-zone-kuning">
        <div class="kpi-label">Zona Kuning (20&ndash;50 invoice)</div>
        <div class="kpi-value">${fmtNum(z.zoneCounts.kuning)}</div>
        <div class="kpi-sub">${fmtPct(z.totalWilayah > 0 ? (z.zoneCounts.kuning / z.totalWilayah) * 100 : 0)} dari total wilayah</div>
      </div>
      <div class="kpi-card kpi-card-zone-merah">
        <div class="kpi-label">Zona Merah (0&ndash;20 invoice)</div>
        <div class="kpi-value">${fmtNum(z.zoneCounts.merah)}</div>
        <div class="kpi-sub">${fmtPct(z.totalWilayah > 0 ? (z.zoneCounts.merah / z.totalWilayah) * 100 : 0)} dari total wilayah</div>
      </div>
    </div>

    <div class="panel">
      <h3>Coverage Area by Invoice</h3>
      <div class="panel-head">
        <p class="panel-note">Jumlah wilayah yang memiliki transaksi (invoice &gt; 0) pada periode tersebut. Klik salah satu batang untuk melihat daftar wilayahnya.</p>
        <div class="toggle-group" id="zonaCoverageToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartCoverage"></canvas></div>
      <div id="coverageDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="coverageDrillTitle"></h4>
        <div class="chip-list" id="coverageDrillList"></div>
      </div>
    </div>

    <div class="panel">
      <h3>Customer Unik by Transaksi</h3>
      <div class="panel-head">
        <p class="panel-note">Jumlah customer unik (seluruh wilayah) yang bertransaksi pada periode tersebut. Klik salah satu batang untuk lihat rincian per wilayah.</p>
        <div class="toggle-group" id="zonaCustUnikToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartZonaCustUnik"></canvas></div>
      <div id="custUnikDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="custUnikDrillTitle"></h4>
        <table class="data-table" id="tblCustUnikDrill"></table>
        <div class="pagination" id="pagCustUnikDrill"></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Distribusi Zona Wilayah</h3>
      </div>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartZonaDist"></canvas></div>
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartTop10Wilayah"></canvas></div>
      </div>
      <h4 class="sub-heading">Peta Sebaran Zona per Provinsi</h4>
      <p class="panel-note">Warna tiap provinsi mengikuti agregat total invoice seluruh kabupaten/kota di dalamnya (threshold sama dengan zona wilayah). Provinsi abu-abu = belum ada data tercatat.</p>
      <div class="map-legend">
        <span class="map-legend-item"><span class="map-legend-swatch map-legend-hijau"></span>Hijau (&gt;50 invoice)</span>
        <span class="map-legend-item"><span class="map-legend-swatch map-legend-kuning"></span>Kuning (20&ndash;50 invoice)</span>
        <span class="map-legend-item"><span class="map-legend-swatch map-legend-merah"></span>Merah (&lt;20 invoice)</span>
        <span class="map-legend-item"><span class="map-legend-swatch map-legend-none"></span>Belum ada data</span>
      </div>
      <div id="indonesiaMapWrap" class="indonesia-map-wrap">
        <div class="indonesia-map-loading">Memuat peta&hellip;</div>
      </div>
      <div id="mapTooltip" class="map-tooltip hidden"></div>
      <div id="mapProvinceDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="mapProvinceDrillTitle"></h4>
        <p class="panel-note" id="mapProvinceDrillNote"></p>
        <table class="data-table" id="tblMapProvinceDrill"></table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Detail Performa per Wilayah</h3>
        <div class="toggle-group" id="zonaFilterToggle">
          <button class="toggle-btn active" data-zone="semua">Semua</button>
          <button class="toggle-btn" data-zone="hijau">Hijau</button>
          <button class="toggle-btn" data-zone="kuning">Kuning</button>
          <button class="toggle-btn" data-zone="merah">Merah</button>
        </div>
      </div>
      <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
        <div class="filter-field filter-field-grow">
          <label for="wilayahSearch">Cari Kabupaten/Kota</label>
          <input type="text" id="wilayahSearch" class="text-input" placeholder="Ketik nama kabupaten/kota&hellip;" />
        </div>
      </div>
      <p class="panel-note">Klik nama kabupaten/kota untuk melihat tren penjualan bulanannya.</p>
      <table class="data-table" id="tblWilayah"></table>
      <div class="pagination" id="pagWilayah"></div>
      <div id="wilayahDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="wilayahDrillTitle"></h4>
        <p class="panel-note" id="wilayahDrillNote"></p>
        <div class="two-col">
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartWilayahDrillSales"></canvas></div>
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartWilayahDrillInvoice"></canvas></div>
        </div>
        <div class="drill-contribution hidden" id="wilayahDrillContribution">
          <div class="kpi-label" id="wilayahDrillContribLabel"></div>
          <div class="kpi-value" id="wilayahDrillContribValue"></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Wilayah Tanpa Pembelanjaan sejak Januari 2027</h3>
      <p class="panel-note">${z.wilayahTanpaPembelanjaan.length} wilayah belum tercatat transaksi sama sekali sepanjang tahun 2027.</p>
      <div class="chip-list">
        ${z.wilayahTanpaPembelanjaan.length > 0
          ? z.wilayahTanpaPembelanjaan.map(w => `<span class="chip chip-muted">${escapeHtml(w.nama)}</span>`).join('')
          : '<span class="chip-empty">Seluruh wilayah tercatat memiliki transaksi pada tahun 2027.</span>'}
      </div>
    </div>
  `;
  document.getElementById('s4').innerHTML = html;

  renderCoverageChart(z, zonaCoverageMode);
  renderZonaCustUnikChart(custTrend, zonaCustUnikMode, tx2027ForCustUnik);
  renderZonaDistChart(z);
  renderTop10WilayahChart(z);
  renderIndonesiaMap(z);
  renderWilayahTable(z, zonaFilter, grandTotalSales, wilayahMonthlyAgg);

  document.querySelectorAll('#zonaCustUnikToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#zonaCustUnikToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      zonaCustUnikMode = btn.dataset.mode;
      renderZonaCustUnikChart(custTrend, zonaCustUnikMode, tx2027ForCustUnik);
    });
  });

  document.querySelectorAll('#zonaCoverageToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#zonaCoverageToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      zonaCoverageMode = btn.dataset.mode;
      renderCoverageChart(z, zonaCoverageMode);
    });
  });

  document.querySelectorAll('#zonaFilterToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#zonaFilterToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      zonaFilter = btn.dataset.zone;
      wilayahTablePage = 1;
      renderWilayahTable(z, zonaFilter, grandTotalSales, wilayahMonthlyAgg);
    });
  });

  const wilayahSearchEl = document.getElementById('wilayahSearch');
  if (wilayahSearchEl) {
    wilayahSearchEl.value = wilayahSearch;
    wilayahSearchEl.addEventListener('input', (e) => {
      wilayahSearch = e.target.value;
      wilayahTablePage = 1;
      renderWilayahTable(z, zonaFilter, grandTotalSales, wilayahMonthlyAgg);
    });
  }
}

function renderZonaCustUnikChart(custTrend, mode, tx2027) {
  const data = mode === 'bulanan'
    ? custTrend.perBulan.map(x => ({ label: MONTH_NAMES_SHORT_ID[x.monthIdx], ...x }))
    : custTrend.perKuartal;
  makeChart('chartZonaCustUnik', {
    type: 'bar',
    data: { labels: data.map(x => x.label), datasets: [{ label: 'Customer Unik', data: data.map(x => x.customerUnik), backgroundColor: PALETTE.terra, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showZonaCustUnikDrilldown(tx2027, mode, els[0].index); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtNum(ctx.parsed.y) + ' customer' } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
  document.getElementById('custUnikDrillPanel').classList.add('hidden');
}

let custUnikDrillRows = [];
let custUnikDrillPage = 1;
const CUST_UNIK_DRILL_PAGE_SIZE = 15;

function showZonaCustUnikDrilldown(tx2027, mode, index) {
  const panel = document.getElementById('custUnikDrillPanel');
  let monthIdxs, periodLabel;
  if (mode === 'bulanan') {
    monthIdxs = [index];
    periodLabel = MONTH_NAMES_ID[index];
  } else {
    const q = index + 1;
    monthIdxs = [0,1,2,3,4,5,6,7,8,9,10,11].filter(mi => QUARTER_OF_MONTH[mi] === q);
    periodLabel = `Kuartal ${q}`;
  }
  const rowsInPeriod = tx2027.filter(t => t.orderDate && monthIdxs.includes(t.orderDate.getMonth()));

  const byWilayah = {};
  rowsInPeriod.forEach(t => {
    const key = t.lokasi || 'TIDAK TERCATAT';
    if (!byWilayah[key]) byWilayah[key] = { nama: key, customerSet: new Set(), invoiceSet: new Set(), totalSales: 0 };
    if (t.customer) byWilayah[key].customerSet.add(t.customer);
    if (t.noInvoice) byWilayah[key].invoiceSet.add(t.noInvoice);
    byWilayah[key].totalSales += t.amount || 0;
  });
  custUnikDrillRows = Object.values(byWilayah)
    .map(w => ({ nama: w.nama, customerUnik: w.customerSet.size, invoiceUnik: w.invoiceSet.size, totalSales: w.totalSales }))
    .sort((a, b) => b.customerUnik - a.customerUnik);
  custUnikDrillPage = 1;

  panel.classList.remove('hidden');
  document.getElementById('custUnikDrillTitle').textContent = `Customer Unik per Wilayah — ${periodLabel} ${CURRENT_YEAR} (${fmtNum(custUnikDrillRows.length)} wilayah)`;
  renderZonaCustUnikDrillTable();
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderZonaCustUnikDrillTable() {
  const PAGE = CUST_UNIK_DRILL_PAGE_SIZE;
  const rows = custUnikDrillRows;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE));
  if (custUnikDrillPage > totalPages) custUnikDrillPage = totalPages;
  const shown = rows.slice((custUnikDrillPage - 1) * PAGE, custUnikDrillPage * PAGE);

  document.getElementById('tblCustUnikDrill').innerHTML = `
    <thead><tr><th>Kabupaten/Kota</th><th>Customer Unik</th><th>Invoice Unik</th><th>Total Sales</th></tr></thead>
    <tbody>${shown.length ? shown.map(w => `<tr><td>${escapeHtml(w.nama)}</td><td>${fmtNum(w.customerUnik)}</td><td>${fmtNum(w.invoiceUnik)}</td><td>${fmtRupiah(w.totalSales)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-row">Tidak ada transaksi pada periode ini.</td></tr>'}</tbody>
  `;
  const pagHtml = makePagBtns('pagCustUnikDrill', custUnikDrillPage, totalPages, p => { custUnikDrillPage = p; renderZonaCustUnikDrillTable(); });
  document.getElementById('pagCustUnikDrill').innerHTML = pagHtml;
  attachPagBtns('pagCustUnikDrill', p => { custUnikDrillPage = p; renderZonaCustUnikDrillTable(); });
}

function renderCoverageChart(z, mode) {
  const data = mode === 'bulanan' ? z.coveragePerBulan.map(x => ({ label: MONTH_NAMES_SHORT_ID[x.monthIdx], ...x })) : z.coveragePerKuartal;
  makeChart('chartCoverage', {
    type: 'bar',
    data: { labels: data.map(x => x.label), datasets: [{ label: 'Jumlah Wilayah Aktif', data: data.map(x => x.coverage), backgroundColor: PALETTE.sage, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showCoverageDrilldown(z, mode, els[0].index); },
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
  document.getElementById('coverageDrillPanel').classList.add('hidden');
}

function showCoverageDrilldown(z, mode, index) {
  const panel = document.getElementById('coverageDrillPanel');
  let monthIdxs, periodLabel;
  if (mode === 'bulanan') {
    monthIdxs = [index];
    periodLabel = MONTH_NAMES_ID[index];
  } else {
    const q = index + 1;
    monthIdxs = [0,1,2,3,4,5,6,7,8,9,10,11].filter(mi => QUARTER_OF_MONTH[mi] === q);
    periodLabel = `Kuartal ${q}`;
  }
  const active = z.wilayahData
    .filter(w => monthIdxs.some(mi => w.monthly[mi].invoice > 0))
    .sort((a, b) => b.total - a.total);

  panel.classList.remove('hidden');
  document.getElementById('coverageDrillTitle').textContent = `Wilayah Aktif — ${periodLabel} ${CURRENT_YEAR} (${fmtNum(active.length)} wilayah)`;
  document.getElementById('coverageDrillList').innerHTML = active.length
    ? active.map(w => `<span class="chip">${escapeHtml(w.nama)}</span>`).join('')
    : '<span class="chip-empty">Tidak ada wilayah dengan invoice pada periode ini.</span>';
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderZonaDistChart(z) {
  makeChart('chartZonaDist', {
    type: 'doughnut',
    data: {
      labels: ['Hijau (>50)', 'Kuning (20-50)', 'Merah (0-20)'],
      datasets: [{ data: [z.zoneCounts.hijau, z.zoneCounts.kuning, z.zoneCounts.merah], backgroundColor: [PALETTE.green, PALETTE.yellow, PALETTE.red], borderWidth: 0 }],
    },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom' } } },
  });
}

function renderTop10WilayahChart(z) {
  const top10 = z.wilayahData.slice(0, 10);
  makeChart('chartTop10Wilayah', {
    type: 'bar',
    data: {
      labels: top10.map(w => w.nama),
      datasets: [{ label: 'Total Invoice 2027', data: top10.map(w => w.total), backgroundColor: top10.map(w => w.zone === 'hijau' ? PALETTE.green : w.zone === 'kuning' ? PALETTE.yellow : PALETTE.red), borderRadius: 4 }],
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, y: { grid: { display: false } } },
    },
  });
}

let indonesiaMapSvgCache = null; // cache teks SVG mentah supaya cuma fetch sekali

const PROVINCE_NAMES = {
  IDAC:'Aceh', IDBA:'Bali', IDBB:'Bangka Belitung', IDBE:'Bengkulu', IDBT:'Banten', IDGO:'Gorontalo',
  IDJA:'Jambi', IDJB:'Jawa Barat', IDJI:'Jawa Timur', IDJK:'DKI Jakarta', IDJT:'Jawa Tengah',
  IDKB:'Kalimantan Barat', IDKI:'Kalimantan Timur', IDKR:'Kepulauan Riau', IDKS:'Kalimantan Selatan',
  IDKT:'Kalimantan Tengah', IDKU:'Kalimantan Utara', IDLA:'Lampung', IDMA:'Maluku', IDMU:'Maluku Utara',
  IDNB:'Nusa Tenggara Barat', IDNT:'Nusa Tenggara Timur', IDPA:'Papua', IDPB:'Papua Barat', IDRI:'Riau',
  IDSA:'Sulawesi Utara', IDSB:'Sumatera Barat', IDSG:'Sulawesi Tenggara', IDSN:'Sulawesi Selatan',
  IDSR:'Sulawesi Barat', IDSS:'Sumatera Selatan', IDST:'Sulawesi Tengah', IDSU:'Sumatera Utara', IDYO:'Yogyakarta',
};
const ZONE_COLOR = { hijau: '#5fc596', kuning: '#f0c75a', merah: '#e8858c' };
const ZONE_NONE_COLOR = '#e6e8ee';

async function renderIndonesiaMap(z) {
  const wrap = document.getElementById('indonesiaMapWrap');
  if (!wrap) return;

  try {
    if (!indonesiaMapSvgCache) {
      const res = await fetch('indonesia-map.svg', { cache: 'force-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      indonesiaMapSvgCache = await res.text();
    }
    wrap.innerHTML = indonesiaMapSvgCache;
    const svg = wrap.querySelector('svg');
    if (!svg) throw new Error('SVG kosong');
    svg.removeAttribute('height');
    svg.setAttribute('width', '100%');
    svg.style.height = 'auto';

    // Titik-titik label bawaan simplemaps tidak dipakai (kita pakai tooltip sendiri).
    const pointsGroup = svg.querySelector('#points');
    const labelPointsGroup = svg.querySelector('#label_points');
    if (pointsGroup) pointsGroup.style.display = 'none';
    if (labelPointsGroup) labelPointsGroup.style.display = 'none';

    const tooltip = document.getElementById('mapTooltip');
    svg.querySelectorAll('#features path[id]').forEach(path => {
      const code = path.id;
      const info = z.provinceZones[code];
      const color = info ? ZONE_COLOR[info.zone] : ZONE_NONE_COLOR;
      path.style.fill = color;
      path.style.cursor = 'pointer';
      path.style.transition = 'fill .15s';
      path.classList.add('map-province-path');

      const showTooltip = (evt) => {
        const name = PROVINCE_NAMES[code] || code;
        const html = info
          ? `<strong>${escapeHtml(name)}</strong><br>${fmtNum(info.total)} total invoice &bull; ${fmtNum(info.wilayahCount)} kabupaten/kota<br><span class="map-tooltip-zone">Zona ${info.zone.charAt(0).toUpperCase() + info.zone.slice(1)}</span>`
          : `<strong>${escapeHtml(name)}</strong><br>Belum ada data tercatat`;
        tooltip.innerHTML = html;
        tooltip.classList.remove('hidden');
        positionTooltip(evt, tooltip, wrap);
      };
      path.addEventListener('mousemove', showTooltip);
      path.addEventListener('mouseenter', showTooltip);
      path.addEventListener('mouseleave', () => tooltip.classList.add('hidden'));
      path.addEventListener('click', (evt) => {
        showTooltip(evt); // tetap tampilkan tooltip singkat juga (berguna di HP/tap)
        showMapProvinceDrilldown(code, info);
      });
    });
  } catch (err) {
    wrap.innerHTML = `<div class="indonesia-map-loading">Peta tidak bisa dimuat: ${escapeHtml(err.message)}</div>`;
  }
}

function showMapProvinceDrilldown(code, info) {
  const name = PROVINCE_NAMES[code] || code;
  const panel = document.getElementById('mapProvinceDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('mapProvinceDrillTitle').textContent = `Detail Kabupaten/Kota — ${name}`;

  if (!info || !info.wilayahList.length) {
    document.getElementById('mapProvinceDrillNote').textContent = 'Belum ada data invoice tercatat untuk provinsi ini.';
    document.getElementById('tblMapProvinceDrill').innerHTML = '';
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  document.getElementById('mapProvinceDrillNote').textContent = `${fmtNum(info.wilayahCount)} kabupaten/kota dengan total ${fmtNum(info.total)} invoice, zona ${info.zone.charAt(0).toUpperCase() + info.zone.slice(1)}.`;
  const rows = info.wilayahList.map(w => `<tr><td>${escapeHtml(w.nama)}</td><td>${fmtNum(w.total)}</td></tr>`).join('');
  document.getElementById('tblMapProvinceDrill').innerHTML = `
    <thead><tr><th>Kabupaten/Kota</th><th>Total Invoice 2027</th></tr></thead>
    <tbody>${rows}</tbody>
  `;
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function positionTooltip(evt, tooltip, wrap) {
  const wrapRect = wrap.getBoundingClientRect();
  const x = (evt.clientX - wrapRect.left) + 12;
  const y = (evt.clientY - wrapRect.top) + 12;
  tooltip.style.left = Math.min(x, wrapRect.width - 180) + 'px';
  tooltip.style.top = y + 'px';
}



let wilayahDrillSelected = null; // nama wilayah yang sedang dibuka drill-down-nya

function renderWilayahTable(z, filter, grandTotalSales, wilayahMonthlyAgg) {
  const PAGE = WILAYAH_PAGE_SIZE;
  let data = filter === 'semua' ? z.wilayahData : z.wilayahData.filter(w => w.zone === filter);
  const q = wilayahSearch.trim().toUpperCase();
  if (q) data = data.filter(w => w.nama.toUpperCase().includes(q));
  const salesMap = new Map(z.salesByWilayah.map(s => [s.lokasi, s]));

  const totalPages = Math.max(1, Math.ceil(data.length / PAGE));
  if (wilayahTablePage > totalPages) wilayahTablePage = totalPages;
  const shown = data.slice((wilayahTablePage-1)*PAGE, wilayahTablePage*PAGE);

  const rows = shown.map(w => {
    const salesInfo = salesMap.get(w.nama);
    const salesVal = salesInfo ? salesInfo.sales : 0;
    const contribPct = grandTotalSales > 0 ? (salesVal / grandTotalSales) * 100 : 0;
    return `<tr class="clickable-row" data-wilayah="${escapeHtml(w.nama)}">
      <td>${escapeHtml(w.nama)}</td>
      <td>${fmtNum(w.total)}</td>
      <td>${zonePillHtml(w.zone)}</td>
      <td>${fmtRupiah(salesVal)}</td>
      <td>${fmtPct(contribPct)}</td>
    </tr>`;
  }).join('');
  document.getElementById('tblWilayah').outerHTML = `<table class="data-table" id="tblWilayah">
    <thead><tr><th>Kabupaten/Kota</th><th>Total Invoice 2027</th><th>Zona</th><th>Total Sales</th><th>Kontribusi by Total Sales</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="empty-row">Tidak ada data untuk filter ini.</td></tr>'}</tbody>
  </table>`;

  const pagHtml = makePagBtns('pagWilayah', wilayahTablePage, totalPages, p => { wilayahTablePage = p; renderWilayahTable(z, zonaFilter, grandTotalSales, wilayahMonthlyAgg); });
  document.getElementById('pagWilayah').innerHTML = pagHtml;
  attachPagBtns('pagWilayah', p => { wilayahTablePage = p; renderWilayahTable(z, zonaFilter, grandTotalSales, wilayahMonthlyAgg); });

  document.querySelectorAll('#tblWilayah tbody tr[data-wilayah]').forEach(tr => {
    tr.addEventListener('click', () => showWilayahDrilldown(tr.dataset.wilayah, wilayahMonthlyAgg));
  });

  // Kalau wilayah yang lagi dibuka drill-down-nya masih ada di daftar yang
  // ditampilkan sekarang, refresh drill-down-nya juga (mis. setelah pindah halaman).
  if (wilayahDrillSelected && data.some(w => w.nama === wilayahDrillSelected)) {
    showWilayahDrilldown(wilayahDrillSelected, wilayahMonthlyAgg);
  } else if (wilayahDrillSelected) {
    document.getElementById('wilayahDrillPanel').classList.add('hidden');
    wilayahDrillSelected = null;
  }
}

function showWilayahDrilldown(nama, wilayahMonthlyAgg) {
  wilayahDrillSelected = nama;
  const monthly = wilayahMonthlyAgg.byKey[nama] || Array.from({ length: 12 }, () => ({ sales: 0, qty: 0, invoiceUnik: 0 }));

  document.querySelectorAll('#tblWilayah tbody tr[data-wilayah]').forEach(tr => {
    tr.classList.toggle('row-selected', tr.dataset.wilayah === nama);
  });

  const panel = document.getElementById('wilayahDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('wilayahDrillTitle').textContent = `Tren Penjualan Bulanan — ${nama}`;
  document.getElementById('wilayahDrillNote').textContent = 'Klik salah satu titik/batang grafik untuk melihat persentase kontribusi wilayah ini pada bulan tersebut.';
  document.getElementById('wilayahDrillContribution').classList.add('hidden');

  makeChart('chartWilayahDrillSales', {
    type: 'bar',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Sales', data: monthly.map(mo => mo.sales), backgroundColor: PALETTE.terra, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showWilayahMonthContribution(nama, els[0].index, wilayahMonthlyAgg); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  makeChart('chartWilayahDrillInvoice', {
    type: 'line',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Invoice Unik', data: monthly.map(mo => mo.invoiceUnik), borderColor: PALETTE.sage, backgroundColor: PALETTE.sage, tension: 0.3 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showWilayahMonthContribution(nama, els[0].index, wilayahMonthlyAgg); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtNum(ctx.parsed.y) + ' invoice' } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showWilayahMonthContribution(nama, monthIdx, wilayahMonthlyAgg) {
  const monthly = wilayahMonthlyAgg.byKey[nama];
  const salesInMonth = monthly ? monthly[monthIdx].sales : 0;
  const totalInMonth = wilayahMonthlyAgg.totalsByMonth[monthIdx].sales;
  const pct = totalInMonth > 0 ? (salesInMonth / totalInMonth) * 100 : 0;
  document.getElementById('wilayahDrillContribLabel').textContent = `Kontribusi ${nama} — ${MONTH_NAMES_ID[monthIdx]} 2027`;
  document.getElementById('wilayahDrillContribValue').textContent = `${fmtPct(pct)}  (${fmtRupiah(salesInMonth)} dari ${fmtRupiah(totalInMonth)} total sales seluruh wilayah)`;
  document.getElementById('wilayahDrillContribution').classList.remove('hidden');
}

/* ==========================================================================
   SECTION 05 — KODE BARANG TERLARIS
   ========================================================================== */
let topProductMetric = 'sales'; // sales | qty
let topProductCompanyFilter = 'semua'; // semua | MKI | CFN

let stockMovementState = { tidak: { page: 1 }, dibawah5: { page: 1 } };
const STOCK_MOVEMENT_PAGE_SIZE = 10;

function renderTopProductsSection(m) {
  const tp = m.topProducts;
  const st = m.stock;
  const kodeBarangMonthlyAgg = buildMonthlyAggByKey(m.transactions, t => t.kodeBarang);

  const html = `
    <div class="section-head">
      <div class="eyebrow">07 &mdash; Produk</div>
      <h2>Turnover Gudang</h2>
      <p class="lede">Peringkat kode barang berdasarkan nilai penjualan dan quantity terjual sepanjang tahun 2027, dari sheet Grand Data 2027, lengkap dengan pembagian per perusahaan.</p>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Peringkat Kode Barang Terlaris</h3>
        <div class="toggle-group-wrap">
          <div class="toggle-group" id="topProductMetricToggle">
            <button class="toggle-btn active" data-metric="sales">By Sales</button>
            <button class="toggle-btn" data-metric="qty">By Quantity</button>
          </div>
          <div class="toggle-group" id="topProductCompanyToggle">
            <button class="toggle-btn active" data-co="semua">Semua</button>
            <button class="toggle-btn" data-co="MKI">MKI</button>
            <button class="toggle-btn" data-co="CFN">CFN</button>
          </div>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartTopProducts"></canvas></div>
      <div class="panel-head daily-perf-controls" style="margin:12px 0;">
        <div class="filter-field filter-field-grow">
          <label for="topProductsSearch">Cari Kode Barang</label>
          <input type="text" id="topProductsSearch" class="text-input" placeholder="Ketik kode barang&hellip;" />
        </div>
      </div>
      <p class="panel-note">Klik kode barang untuk melihat tren penjualan bulanannya.</p>
      <table class="data-table" id="tblTopProducts"></table>
      <div class="pagination" id="pagTopProducts"></div>
      <div id="kodeBarangDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="kodeBarangDrillTitle"></h4>
        <p class="panel-note" id="kodeBarangDrillNote"></p>
        <div class="two-col">
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartKodeBarangDrillSales"></canvas></div>
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartKodeBarangDrillQty"></canvas></div>
        </div>
        <div class="drill-contribution hidden" id="kodeBarangDrillContribution">
          <div class="kpi-label" id="kodeBarangDrillContribLabel"></div>
          <div class="kpi-value" id="kodeBarangDrillContribValue"></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Barang Ada Stock Namun Tidak Bergerak / Terjual Dibawah 5 Unit (2027)</h3>
      <div class="two-col">
        <div>
          <div class="mini-table-title">Stock Ada, Belum Pernah Terjual (${fmtNum(st.stockTidakTerjual.length)})</div>
          <table class="data-table data-table-compact">
            <thead><tr><th>Kode</th><th>Deskripsi</th><th>Stock</th></tr></thead>
            <tbody id="tblStockTidakTerjual"></tbody>
          </table>
          <div class="pagination" id="pgStockTidakTerjual"></div>
        </div>
        <div>
          <div class="mini-table-title">Terjual Dibawah 5 Unit (${fmtNum(st.stockTerjualDibawah5.length)})</div>
          <table class="data-table data-table-compact">
            <thead><tr><th>Kode</th><th>Deskripsi</th><th>Terjual</th></tr></thead>
            <tbody id="tblStockDibawah5"></tbody>
          </table>
          <div class="pagination" id="pgStockDibawah5"></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Peringkat Kode Barang per Bulan</h3>
        <div class="filter-field">
          <label for="kodeBarangMonthFilter">Bulan</label>
          <select id="kodeBarangMonthFilter" class="select-input">
            <option value="semua" ${kodeBarangMonthFilter === 'semua' ? 'selected' : ''}>Semua Bulan</option>
            ${MONTH_NAMES_ID.map((mo, i) => `<option value="${i}" ${String(i) === String(kodeBarangMonthFilter) ? 'selected' : ''}>${mo}</option>`).join('')}
          </select>
        </div>
      </div>
      <p class="panel-note">Peringkat kode barang berdasarkan total penjualan pada bulan yang dipilih.</p>
      <table class="data-table" id="tblKodeBarangMonthRank"></table>
      <div class="pagination" id="pagKodeBarangMonthRank"></div>
    </div>
  `;
  document.getElementById('s5').innerHTML = html;

  const grandTotalSales = m.invoiceCustomerSummary.totalSales;
  renderTopProductsChart(tp, topProductMetric, topProductCompanyFilter, grandTotalSales, kodeBarangMonthlyAgg);
  renderStockMovementTables(st);
  renderKodeBarangMonthRankTable(kodeBarangMonthlyAgg, kodeBarangMonthFilter);

  document.getElementById('kodeBarangMonthFilter').addEventListener('change', (e) => {
    kodeBarangMonthFilter = e.target.value;
    kodeBarangMonthRankPage = 1;
    renderKodeBarangMonthRankTable(kodeBarangMonthlyAgg, kodeBarangMonthFilter);
  });

  document.querySelectorAll('#topProductMetricToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#topProductMetricToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      topProductMetric = btn.dataset.metric;
      topProductsTablePage = 1;
      renderTopProductsChart(tp, topProductMetric, topProductCompanyFilter, grandTotalSales, kodeBarangMonthlyAgg);
    });
  });
  document.querySelectorAll('#topProductCompanyToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#topProductCompanyToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      topProductCompanyFilter = btn.dataset.co;
      topProductsTablePage = 1;
      renderTopProductsChart(tp, topProductMetric, topProductCompanyFilter, grandTotalSales, kodeBarangMonthlyAgg);
    });
  });

  const topProductsSearchEl = document.getElementById('topProductsSearch');
  if (topProductsSearchEl) {
    topProductsSearchEl.value = topProductsSearch;
    topProductsSearchEl.addEventListener('input', (e) => {
      topProductsSearch = e.target.value;
      topProductsTablePage = 1;
      renderTopProductsTable(getTopProductData(tp, topProductMetric, topProductCompanyFilter), grandTotalSales, kodeBarangMonthlyAgg);
    });
  }
}

function renderStockMovementTables(st) {
  const renderTidak = () => {
    const state = stockMovementState.tidak;
    const totalPages = Math.max(1, Math.ceil(st.stockTidakTerjual.length / STOCK_MOVEMENT_PAGE_SIZE));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * STOCK_MOVEMENT_PAGE_SIZE;
    const shown = st.stockTidakTerjual.slice(start, start + STOCK_MOVEMENT_PAGE_SIZE);
    document.getElementById('tblStockTidakTerjual').innerHTML = shown.length
      ? shown.map(i => `<tr><td>${escapeHtml(i.kode)}</td><td>${escapeHtml(i.deskripsi)}</td><td>${fmtNum(i.stockTotal)}</td></tr>`).join('')
      : '<tr><td colspan="3" class="empty-row">Tidak ada.</td></tr>';
    renderMiniPagination('pgStockTidakTerjual', state, totalPages, renderTidak);
  };
  const renderDibawah5 = () => {
    const state = stockMovementState.dibawah5;
    const totalPages = Math.max(1, Math.ceil(st.stockTerjualDibawah5.length / STOCK_MOVEMENT_PAGE_SIZE));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * STOCK_MOVEMENT_PAGE_SIZE;
    const shown = st.stockTerjualDibawah5.slice(start, start + STOCK_MOVEMENT_PAGE_SIZE);
    document.getElementById('tblStockDibawah5').innerHTML = shown.length
      ? shown.map(i => `<tr><td>${escapeHtml(i.kode)}</td><td>${escapeHtml(i.deskripsi)}</td><td>${fmtNum(i.qtyTerjual)}</td></tr>`).join('')
      : '<tr><td colspan="3" class="empty-row">Tidak ada.</td></tr>';
    renderMiniPagination('pgStockDibawah5', state, totalPages, renderDibawah5);
  };
  renderTidak();
  renderDibawah5();
}

let topProductsTablePage = 1;
let topProductsSearch = '';

function getTopProductData(tp, metric, coFilter) {
  let source;
  if (coFilter === 'semua') source = metric === 'sales' ? tp.topBySales : tp.topByQty;
  else source = metric === 'sales' ? tp.byCompany[coFilter].topBySales : tp.byCompany[coFilter].topByQty;
  return source;
}

let kodeBarangDrillSelected = null; // kode barang yang sedang dibuka drill-down-nya
let kodeBarangMonthFilter = 'semua'; // 'semua' atau index bulan 0-11
let kodeBarangMonthRankPage = 1;
const KODE_BARANG_MONTH_RANK_PAGE_SIZE = 10;

function renderKodeBarangMonthRankTable(kodeBarangMonthlyAgg, monthFilter) {
  const PAGE = KODE_BARANG_MONTH_RANK_PAGE_SIZE;

  // Susun {kode, sales, qty} untuk bulan terpilih (atau total tahunan kalau "Semua Bulan").
  const list = Object.keys(kodeBarangMonthlyAgg.byKey).map(kode => {
    const monthly = kodeBarangMonthlyAgg.byKey[kode];
    if (monthFilter === 'semua') {
      const sales = sum(monthly, mo => mo.sales);
      const qty = sum(monthly, mo => mo.qty);
      return { kode, sales, qty };
    }
    const mo = monthly[parseInt(monthFilter, 10)];
    return { kode, sales: mo.sales, qty: mo.qty };
  }).filter(p => p.sales !== 0 || p.qty !== 0).sort((a, b) => b.sales - a.sales);

  const grandTotalForScope = monthFilter === 'semua'
    ? sum(kodeBarangMonthlyAgg.totalsByMonth, mo => mo.sales)
    : kodeBarangMonthlyAgg.totalsByMonth[parseInt(monthFilter, 10)].sales;

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE));
  if (kodeBarangMonthRankPage > totalPages) kodeBarangMonthRankPage = totalPages;
  const shown = list.slice((kodeBarangMonthRankPage - 1) * PAGE, kodeBarangMonthRankPage * PAGE);

  const rows = shown.map((p, i) => {
    const rank = (kodeBarangMonthRankPage - 1) * PAGE + i + 1;
    const contribPct = grandTotalForScope > 0 ? (p.sales / grandTotalForScope) * 100 : 0;
    return `<tr><td>${rank}</td><td>${escapeHtml(p.kode)}</td><td>${fmtRupiah(p.sales)}</td><td>${fmtNum(p.qty)}</td><td>${fmtPct(contribPct)}</td></tr>`;
  }).join('');

  document.getElementById('tblKodeBarangMonthRank').innerHTML = `
    <thead><tr><th>Peringkat</th><th>Kode Barang</th><th>Sales</th><th>Quantity</th><th>Kontribusi by Total Sales</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="5" class="empty-row">Belum ada transaksi pada bulan ini.</td></tr>'}</tbody>
  `;

  const pagHtml = makePagBtns('pagKodeBarangMonthRank', kodeBarangMonthRankPage, totalPages, p => { kodeBarangMonthRankPage = p; renderKodeBarangMonthRankTable(kodeBarangMonthlyAgg, monthFilter); });
  document.getElementById('pagKodeBarangMonthRank').innerHTML = pagHtml;
  attachPagBtns('pagKodeBarangMonthRank', p => { kodeBarangMonthRankPage = p; renderKodeBarangMonthRankTable(kodeBarangMonthlyAgg, monthFilter); });
}

function renderTopProductsChart(tp, metric, coFilter, grandTotalSales, kodeBarangMonthlyAgg) {
  const full = getTopProductData(tp, metric, coFilter);
  const data = full.slice(0, 10);
  makeChart('chartTopProducts', {
    type: 'bar',
    data: {
      labels: data.map(p => p.kode),
      datasets: [{
        label: metric === 'sales' ? 'Sales' : 'Quantity',
        data: data.map(p => metric === 'sales' ? p.sales : p.qty),
        backgroundColor: coFilter === 'MKI' ? COMPANY_COLORS.MKI : (coFilter === 'CFN' ? COMPANY_COLORS.CFN : PALETTE.amber), borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => metric === 'sales' ? fmtRupiah(ctx.parsed.x) : `${fmtNum(ctx.parsed.x)} unit` } } },
      scales: { x: { beginAtZero: true, ticks: { callback: v => metric === 'sales' ? fmtRupiahShort(v) : fmtNum(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, y: { grid: { display: false } } },
    },
  });

  renderTopProductsTable(full, grandTotalSales, kodeBarangMonthlyAgg);
}

function renderTopProductsTable(fullData, grandTotalSales, kodeBarangMonthlyAgg) {
  const PAGE = 10;
  const render = () => {
    const q = topProductsSearch.trim().toUpperCase();
    const data = q ? fullData.filter(p => p.kode.toUpperCase().includes(q)) : fullData;
    const total = data.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (topProductsTablePage > totalPages) topProductsTablePage = totalPages;
    const shown = data.slice((topProductsTablePage - 1) * PAGE, topProductsTablePage * PAGE);
    document.getElementById('tblTopProducts').outerHTML = `<table class="data-table" id="tblTopProducts">
      <thead><tr><th>Peringkat</th><th>Kode Barang</th><th>Sales</th><th>Quantity</th><th>Kontribusi by Total Sales</th></tr></thead>
      <tbody>${shown.length ? shown.map((p, i) => `<tr class="clickable-row" data-kode="${escapeHtml(p.kode)}"><td>${(topProductsTablePage - 1) * PAGE + i + 1}</td><td>${escapeHtml(p.kode)}</td><td>${fmtRupiah(p.sales)}</td><td>${fmtNum(p.qty)}</td><td>${fmtPct(grandTotalSales > 0 ? (p.sales / grandTotalSales) * 100 : 0)}</td></tr>`).join('') : '<tr><td colspan="5" class="empty-row">Tidak ada kode barang yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagHtml = makePagBtns('pagTopProducts', topProductsTablePage, totalPages, p => { topProductsTablePage = p; render(); });
    const pagEl = document.getElementById('pagTopProducts');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagTopProducts', p => { topProductsTablePage = p; render(); }); }

    document.querySelectorAll('#tblTopProducts tbody tr[data-kode]').forEach(tr => {
      tr.addEventListener('click', () => showKodeBarangDrilldown(tr.dataset.kode, kodeBarangMonthlyAgg));
    });

    if (kodeBarangDrillSelected && shown.some(p => p.kode === kodeBarangDrillSelected)) {
      showKodeBarangDrilldown(kodeBarangDrillSelected, kodeBarangMonthlyAgg);
    } else if (kodeBarangDrillSelected) {
      document.getElementById('kodeBarangDrillPanel').classList.add('hidden');
      kodeBarangDrillSelected = null;
    }
  };
  render();
}

function showKodeBarangDrilldown(kode, kodeBarangMonthlyAgg) {
  kodeBarangDrillSelected = kode;
  const monthly = kodeBarangMonthlyAgg.byKey[kode] || Array.from({ length: 12 }, () => ({ sales: 0, qty: 0, invoiceUnik: 0 }));

  document.querySelectorAll('#tblTopProducts tbody tr[data-kode]').forEach(tr => {
    tr.classList.toggle('row-selected', tr.dataset.kode === kode);
  });

  const panel = document.getElementById('kodeBarangDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('kodeBarangDrillTitle').textContent = `Tren Penjualan Bulanan — ${kode}`;
  document.getElementById('kodeBarangDrillNote').textContent = 'Klik salah satu titik/batang grafik untuk melihat persentase kontribusi kode barang ini pada bulan tersebut.';
  document.getElementById('kodeBarangDrillContribution').classList.add('hidden');

  makeChart('chartKodeBarangDrillSales', {
    type: 'bar',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Sales', data: monthly.map(mo => mo.sales), backgroundColor: PALETTE.amber, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showKodeBarangMonthContribution(kode, els[0].index, kodeBarangMonthlyAgg); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  makeChart('chartKodeBarangDrillQty', {
    type: 'line',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Quantity', data: monthly.map(mo => mo.qty), borderColor: PALETTE.sage, backgroundColor: PALETTE.sage, tension: 0.3 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showKodeBarangMonthContribution(kode, els[0].index, kodeBarangMonthlyAgg); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtNum(ctx.parsed.y) + ' unit' } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function showKodeBarangMonthContribution(kode, monthIdx, kodeBarangMonthlyAgg) {
  const monthly = kodeBarangMonthlyAgg.byKey[kode];
  const salesInMonth = monthly ? monthly[monthIdx].sales : 0;
  const totalInMonth = kodeBarangMonthlyAgg.totalsByMonth[monthIdx].sales;
  const pct = totalInMonth > 0 ? (salesInMonth / totalInMonth) * 100 : 0;
  document.getElementById('kodeBarangDrillContribLabel').textContent = `Kontribusi ${kode} — ${MONTH_NAMES_ID[monthIdx]} 2027`;
  document.getElementById('kodeBarangDrillContribValue').textContent = `${fmtPct(pct)}  (${fmtRupiah(salesInMonth)} dari ${fmtRupiah(totalInMonth)} total sales seluruh kode barang)`;
  document.getElementById('kodeBarangDrillContribution').classList.remove('hidden');
}

/* ==========================================================================
   SECTION 06 — STOCK GUDANG & PO GUDANG
   ========================================================================== */
function renderStockSection(m) {
  const st = m.stock;
  const po = m.poGudang;

  const html = `
    <div class="section-head">
      <div class="eyebrow">08 &mdash; Gudang</div>
      <h2>Stock Barang &amp; PO Gudang</h2>
      <p class="lede">Stock tersedia hari ini dari sheet Stock GD MKS (kolom Total Stock by Company), serta analisis PO Gudang yang datanya mulai tersedia sejak Maret 2027.</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Stock Gudang Hari Ini</div>
        <div class="kpi-value">${fmtNum(st.totalStockAll)} unit</div>
        <div class="kpi-sub">${fmtNum(st.itemCount)} jenis barang</div>
      </div>
      <div class="kpi-card company-mki">
        <div class="kpi-label">Stock MKI</div>
        <div class="kpi-value">${fmtNum(st.totalStockMKI)} unit</div>
        <div class="kpi-sub">Nilai stok: <strong>${fmtRupiah(st.nilaiStockMKI)}</strong></div>
      </div>
      <div class="kpi-card company-cfn">
        <div class="kpi-label">Stock CFN</div>
        <div class="kpi-value">${fmtNum(st.totalStockCFN)} unit</div>
        <div class="kpi-sub">Nilai stok: <strong>${fmtRupiah(st.nilaiStockCFN)}</strong></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Barang Stock Tidak Bergerak</div>
        <div class="kpi-value">${fmtNum(st.stockTidakTerjual.length)}</div>
        <div class="kpi-sub">Ada stock, belum pernah terjual 2027</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Nilai Stock Gudang</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(st.totalNilaiStockGD)}</div>
        <div class="kpi-sub">MKI + CFN (harga satuan &times; stock)</div>
      </div>
    </div>

    <div class="panel">
      <h3>Distribusi Stock by Company</h3>
      <div class="chart-wrap chart-wrap-sm"><canvas id="chartStock"></canvas></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Stock Gudang Makassar</h3>
        <button class="wa-share-btn" id="btnWaShareStock">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
          Bagikan via WhatsApp
        </button>
      </div>
      <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
        <div class="filter-field">
          <label for="stockCompanyToggle">Filter Company</label>
          <div class="toggle-group" id="stockCompanyToggle">
            <button class="toggle-btn active" data-company="all">Semua</button>
            <button class="toggle-btn" data-company="MKI">MKI</button>
            <button class="toggle-btn" data-company="CFN">CFN</button>
          </div>
        </div>
        <div class="filter-field">
          <label>&nbsp;</label>
          <button type="button" class="toggle-btn stock-empty-btn" id="stockShowEmpty" style="display:none"></button>
        </div>
        <div class="filter-field filter-field-grow">
          <label for="stockSearch">Cari Kode / Deskripsi Barang</label>
          <input type="text" id="stockSearch" class="text-input" placeholder="Ketik kode atau deskripsi barang&hellip;" />
        </div>
      </div>
      <table class="data-table" id="tblStock"></table>
    </div>

    <div class="panel">
      <h3>Analisis PO Gudang</h3>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartPoGudang"></canvas></div>
        <div class="company-cards">
          ${Object.entries(po.byCompany).map(([co, d]) => `
            <div class="company-card company-${co.toLowerCase()}">
              <div class="company-card-head"><span class="company-badge company-badge-${co.toLowerCase()}">${co}</span></div>
              <div class="company-card-row"><span>Jumlah PO</span><strong>${fmtNum(d.count)}</strong></div>
              <div class="company-card-row"><span>Qty Dipesan</span><strong>${fmtNum(d.qty)} unit</strong></div>
              <div class="company-card-row"><span>Qty Diterima di Gudang</span><strong>${fmtNum(d.qtyDiterima)} unit</strong></div>
              <div class="company-card-row"><span>Qty Masih Ditunggu</span><strong>${fmtNum(d.qtyDitunggu)} unit</strong></div>
            </div>
          `).join('')}
        </div>
      </div>
      <p class="panel-note panel-note-hint">Klik salah satu batang grafik untuk melihat daftar PO yang dipesan pada bulan tersebut.</p>
      <div id="poGudangMonthDetail" class="po-month-detail hidden"></div>
    </div>
  `;
  document.getElementById('s6').innerHTML = html;

  renderStockChart(st);
  renderStockTable(st);
  renderPoGudangChart(po);
}

function renderStockChart(st) {
  makeChart('chartStock', {
    type: 'doughnut',
    data: { labels: ['MKI', 'CFN'], datasets: [{ data: [st.totalStockMKI, st.totalStockCFN], backgroundColor: [COMPANY_COLORS.MKI, COMPANY_COLORS.CFN], borderWidth: 0 }] }, // label & data sudah manual sinkron MKI lalu CFN
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtNum(ctx.parsed)} unit` } } } },
  });
}

// Pencarian multi-kata: setiap kata di query harus muncul di suatu tempat pada
// teks (kode+deskripsi digabung), tidak harus berurutan/bersambungan. Kasus
// khusus: pasangan "<angka> core" (mis. "12 core") dicocokkan sebagai satu
// kesatuan jumlah core yang SPESIFIK — tidak boleh ke-substring oleh jumlah
// core lain (12 vs 1/6/4/24) atau oleh kode barang yang kebetulan mengandung
// angka yang sama.
function matchesSearchTokens(haystack, query) {
  const tokens = query.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const text = haystack.toUpperCase();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (/^\d+$/.test(tok) && tokens[i + 1] === 'CORE') {
      const re = new RegExp('(?<!\\d)' + tok + '(?!\\d)\\s*CORE');
      if (!re.test(text)) return false;
      i++; // token 'CORE' sudah diproses bersama pasangannya, lewati
      continue;
    }
    if (!text.includes(tok)) return false;
  }
  return true;
}

function renderStockTable(st) {
  const PAGE = 15;
  let page = 1;
  let search = '';
  let company = 'all';
  let showEmpty = false;
  const allItems = st.items.slice().sort((a, b) => a.kode.localeCompare(b.kode));

  const stkCell = v => v > 0 ? fmtNum(v) : '<span style="color:#d64550;font-weight:700">KOSONG</span>';
  const render = () => {
    const q = search.trim();
    let items = allItems;
    const stockOf = i => company === 'MKI' ? i.stockMKI : (company === 'CFN' ? i.stockCFN : i.stockTotal);
    let emptyCount = 0;
    if (company !== 'all') {
      // Filter MKI/CFN: tampilkan hanya yang ada stock (urut A-Z kode barang);
      // yang kosong baru muncul (di bawahnya) setelah tombol "Tampilkan barang kosong" ditekan.
      const withStock = allItems.filter(i => stockOf(i) > 0);
      const empty = allItems.filter(i => !(stockOf(i) > 0));
      emptyCount = empty.length;
      items = showEmpty ? withStock.concat(empty) : withStock;
    }
    if (q) items = items.filter(i => matchesSearchTokens(`${i.kode} ${i.deskripsi || ''}`, q));
    const emptyBtn = document.getElementById('stockShowEmpty');
    if (emptyBtn) {
      emptyBtn.style.display = company === 'all' ? 'none' : '';
      emptyBtn.textContent = showEmpty ? 'Sembunyikan barang kosong' : 'Tampilkan barang kosong (' + fmtNum(emptyCount) + ')';
    }
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (page > totalPages) page = totalPages;
    const shown = items.slice((page-1)*PAGE, page*PAGE);
    const pagHtml = makePagBtns('pagStock', page, totalPages, p => { page = p; render(); });
    document.getElementById('tblStock').outerHTML = `<table class="data-table" id="tblStock">
      <thead><tr><th>Kode Barang</th><th>Deskripsi</th><th>Harga Satuan</th><th>Total</th><th>Stock MKI</th><th>Stock CFN</th><th>Nilai Stock</th></tr></thead>
      <tbody>${shown.length ? shown.map(i => `<tr><td>${escapeHtml(i.kode)}</td><td>${escapeHtml(i.deskripsi)}</td><td>${fmtRupiah(i.harga)}</td><td><strong>${stkCell(i.stockTotal)}</strong></td><td>${stkCell(i.stockMKI)}</td><td>${stkCell(i.stockCFN)}</td><td>${fmtRupiah(i.nilaiStockGD)}</td></tr>`).join('') : '<tr><td colspan="7" class="empty-row">Tidak ada barang yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagEl = document.getElementById('pagStock');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagStock', p => { page = p; render(); }); }
    else {
      const wrap = document.createElement('div');
      wrap.id = 'pagStock';
      wrap.className = 'pagination';
      wrap.innerHTML = pagHtml;
      document.getElementById('tblStock').insertAdjacentElement('afterend', wrap);
      attachPagBtns('pagStock', p => { page = p; render(); });
    }
  };
  render();

  const searchEl = document.getElementById('stockSearch');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      search = e.target.value;
      page = 1;
      render();
    });
  }

  const companyToggle = document.getElementById('stockCompanyToggle');
  if (companyToggle) {
    companyToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('.toggle-btn');
      if (!btn) return;
      company = btn.dataset.company;
      showEmpty = false;
      page = 1;
      companyToggle.querySelectorAll('.toggle-btn').forEach(b => b.classList.toggle('active', b === btn));
      render();
    });
  }

  const emptyBtnEl = document.getElementById('stockShowEmpty');
  if (emptyBtnEl) emptyBtnEl.addEventListener('click', () => { showEmpty = !showEmpty; page = 1; render(); });

  const waBtn = document.getElementById('btnWaShareStock');
  if (waBtn) {
    waBtn.addEventListener('click', () => {
      const params = new URLSearchParams();
      if (company !== 'all') params.set('company', company);
      if (search.trim()) params.set('q', search.trim());
      params.set('_', Date.now());
      const qs = params.toString();
      window.open('stock-share.html?' + qs, '_blank');
    });
  }
}

function renderPoGudangChart(po) {
  makeChart('chartPoGudang', {
    type: 'bar',
    data: { labels: po.monthly.map(x => x.label), datasets: [{ label: 'Qty PO', data: po.monthly.map(x => x.qty), backgroundColor: PALETTE.slate, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
      onClick: (evt, elements) => {
        if (!elements || elements.length === 0) return;
        const idx = elements[0].index;
        renderPoMonthDetail(po.monthly[idx]);
      },
      onHover: (evt, elements) => {
        evt.native.target.style.cursor = elements && elements.length > 0 ? 'pointer' : 'default';
      },
    },
  });
}

function renderPoMonthDetail(monthData) {
  const panel = document.getElementById('poGudangMonthDetail');
  if (!monthData || !monthData.items || monthData.items.length === 0) {
    panel.classList.remove('hidden');
    panel.innerHTML = `<p class="empty-row">Tidak ada PO pada bulan ini.</p>`;
    return;
  }
  const rows = monthData.items
    .sort((a, b) => (a.orderDate && b.orderDate) ? a.orderDate - b.orderDate : 0)
    .map(p => `
      <tr>
        <td>${fmtDateShort(p.orderDate)}</td>
        <td>${escapeHtml(p.noPO)}</td>
        <td>${escapeHtml(p.company)}</td>
        <td>${escapeHtml(p.kodeBarang)}</td>
        <td>${fmtNum(p.qty)}</td>
        <td>${fmtNum(p.qtyDiterimaReal)}</td>
        <td>${escapeHtml(p.noSuratJalan) || '&ndash;'}</td>
        <td>${zonePillHtml(p.statusBarang === 'diterima' ? 'hijau' : p.statusBarang === 'retur' ? 'merah' : 'kuning')} ${escapeHtml(p.statusBarang === 'diterima' ? 'Diterima' : p.statusBarang === 'retur' ? 'Retur' : 'Ditunggu')}</td>
      </tr>
    `).join('');
  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="po-month-detail-head">
      <h4>Daftar PO &mdash; ${monthData.label} 2027</h4>
      <span class="po-month-detail-count">${fmtNum(monthData.items.length)} PO, total ${fmtNum(monthData.qty)} unit dipesan</span>
    </div>
    <div class="table-scroll">
      <table class="data-table data-table-compact">
        <thead><tr><th>Tanggal</th><th>No PO</th><th>Company</th><th>Kode Barang</th><th>Qty Dipesan</th><th>Qty Diterima</th><th>No Surat Jalan</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

/* ==========================================================================
   SECTION 07 — DELIVERY & EKSPEDISI
   ========================================================================== */
function renderDeliverySection(m) {
  const d = m.delivery;

  const html = `
    <div class="section-head">
      <div class="eyebrow">09 &mdash; Pengiriman</div>
      <h2>Delivery Same Day &amp; Cut Off, serta Ekspedisi</h2>
      <p class="lede">Seluruh data pengiriman bersumber dari sheet Grand Data 2027: status pengiriman (Same Day/Cut Off) dan jalur ekspedisi yang digunakan.</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Transaksi 2027</div>
        <div class="kpi-value">${fmtNum(d.total)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Same Day</div>
        <div class="kpi-value">${fmtPct(d.deliveryStatus.sameDay.pct)}</div>
        <div class="kpi-sub">${fmtNum(d.deliveryStatus.sameDay.count)} transaksi</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Cut Off</div>
        <div class="kpi-value">${fmtPct(d.deliveryStatus.cutOff.pct)}</div>
        <div class="kpi-sub">${fmtNum(d.deliveryStatus.cutOff.count)} transaksi</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Unit Terkirim</div>
        <div class="kpi-value">${fmtNum(d.totalQty)}</div>
        <div class="kpi-sub">${fmtNum(d.totalKoli)} koli</div>
      </div>
    </div>

    <div class="panel">
      <h3>Status Pengiriman: Same Day vs Cut Off</h3>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartDeliveryStatus"></canvas></div>
        <table class="data-table">
          <thead><tr><th>Status</th><th>Persentase</th><th>Quantity</th><th>Koli</th></tr></thead>
          <tbody>
            <tr><td>Same Day</td><td>${fmtPct(d.deliveryStatus.sameDay.pct)}</td><td>${fmtNum(d.deliveryStatus.sameDay.qty)}</td><td>${fmtNum(d.deliveryStatus.sameDay.koli)}</td></tr>
            <tr><td>Cut Off</td><td>${fmtPct(d.deliveryStatus.cutOff.pct)}</td><td>${fmtNum(d.deliveryStatus.cutOff.qty)}</td><td>${fmtNum(d.deliveryStatus.cutOff.koli)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="panel">
      <h3>Penggunaan Jalur Ekspedisi</h3>
      <p class="panel-note">Hand Carry: <strong>${fmtPct(d.handCarry.pct)}</strong> (${fmtNum(d.handCarry.count)} transaksi) &mdash; Ekspedisi Pihak Ketiga: <strong>${fmtPct(d.ekspedisiLuar.pct)}</strong> (${fmtNum(d.ekspedisiLuar.count)} transaksi)</p>
      <div class="chart-wrap"><canvas id="chartEkspedisi"></canvas></div>
      <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
        <div class="filter-field filter-field-grow">
          <label for="ekspedisiSearch">Cari Jalur Ekspedisi</label>
          <input type="text" id="ekspedisiSearch" class="text-input" placeholder="Ketik nama jalur ekspedisi&hellip;" />
        </div>
      </div>
      <p class="panel-note">Klik nama jalur ekspedisi untuk melihat tren bulanannya.</p>
      <table class="data-table" id="tblEkspedisi"></table>
      <div id="ekspedisiDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="ekspedisiDrillTitle"></h4>
        <div class="two-col">
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartEkspedisiDrillAmount"></canvas></div>
          <div class="chart-wrap chart-wrap-sm"><canvas id="chartEkspedisiDrillCount"></canvas></div>
        </div>
      </div>
    </div>
  `;
  document.getElementById('s7').innerHTML = html;

  renderDeliveryStatusChart(d);
  renderEkspedisiChart(d);
  renderEkspedisiTable(d);

  const ekspedisiSearchEl = document.getElementById('ekspedisiSearch');
  if (ekspedisiSearchEl) {
    ekspedisiSearchEl.value = ekspedisiSearch;
    ekspedisiSearchEl.addEventListener('input', (e) => {
      ekspedisiSearch = e.target.value;
      renderEkspedisiTable(d);
    });
  }
}

function renderDeliveryStatusChart(d) {
  makeChart('chartDeliveryStatus', {
    type: 'doughnut',
    data: { labels: ['Same Day', 'Cut Off'], datasets: [{ data: [d.deliveryStatus.sameDay.count, d.deliveryStatus.cutOff.count], backgroundColor: [PALETTE.sage, PALETTE.terra], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom' } } },
  });
}

function renderEkspedisiChart(d) {
  const top = d.byEkspedisi.slice(0, 10);
  makeChart('chartEkspedisi', {
    type: 'bar',
    data: { labels: top.map(e => e.nama), datasets: [{ label: 'Jumlah Transaksi', data: top.map(e => e.count), backgroundColor: PALETTE.slate, borderRadius: 4 }] },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, y: { grid: { display: false } } },
    },
  });
}

let ekspedisiSearch = '';
let ekspedisiDrillSelected = null;

function renderEkspedisiTable(d) {
  const PAGE = 15;
  let page = 1;
  const items = ekspedisiSearch.trim()
    ? d.byEkspedisi.filter(e => e.nama.toUpperCase().includes(ekspedisiSearch.trim().toUpperCase()))
    : d.byEkspedisi;

  const render = () => {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (page > totalPages) page = totalPages;
    const shown = items.slice((page-1)*PAGE, page*PAGE);
    const pagHtml = makePagBtns('pagEkspedisi', page, totalPages, p => { page = p; render(); });
    document.getElementById('tblEkspedisi').outerHTML = `<table class="data-table" id="tblEkspedisi">
      <thead><tr><th>Jalur Ekspedisi</th><th>Jumlah</th><th>Persentase</th><th>Quantity</th><th>Koli</th></tr></thead>
      <tbody>${shown.length ? shown.map(e => `<tr class="clickable-row${e.nama === ekspedisiDrillSelected ? ' row-selected' : ''}" data-ekspedisi="${escapeHtml(e.nama)}"><td>${escapeHtml(e.nama)}</td><td>${fmtNum(e.count)}</td><td>${fmtPct(e.pct)}</td><td>${fmtNum(e.qty)}</td><td>${fmtNum(e.koli)}</td></tr>`).join('') : '<tr><td colspan="5" class="empty-row">Tidak ada jalur ekspedisi yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagEl = document.getElementById('pagEkspedisi');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagEkspedisi', p => { page = p; render(); }); }
    else {
      const wrap = document.createElement('div');
      wrap.id = 'pagEkspedisi';
      wrap.className = 'pagination';
      wrap.innerHTML = pagHtml;
      document.getElementById('tblEkspedisi').insertAdjacentElement('afterend', wrap);
      attachPagBtns('pagEkspedisi', p => { page = p; render(); });
    }

    document.querySelectorAll('#tblEkspedisi tbody tr[data-ekspedisi]').forEach(tr => {
      tr.addEventListener('click', () => showEkspedisiDrilldown(d, tr.dataset.ekspedisi));
    });

    if (ekspedisiDrillSelected && !items.some(e => e.nama === ekspedisiDrillSelected)) {
      document.getElementById('ekspedisiDrillPanel').classList.add('hidden');
      ekspedisiDrillSelected = null;
    }
  };
  render();
}

function showEkspedisiDrilldown(d, nama) {
  ekspedisiDrillSelected = nama;
  const eks = d.byEkspedisi.find(e => e.nama === nama);
  if (!eks) return;

  document.querySelectorAll('#tblEkspedisi tbody tr[data-ekspedisi]').forEach(tr => {
    tr.classList.toggle('row-selected', tr.dataset.ekspedisi === nama);
  });

  const panel = document.getElementById('ekspedisiDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('ekspedisiDrillTitle').textContent = `Tren Bulanan — ${nama}`;

  makeChart('chartEkspedisiDrillAmount', {
    type: 'bar',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Nilai Kiriman', data: eks.monthly.map(mo => mo.amount), backgroundColor: PALETTE.terra, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  makeChart('chartEkspedisiDrillCount', {
    type: 'line',
    data: {
      labels: MONTH_NAMES_SHORT_ID,
      datasets: [{ label: 'Jumlah Kiriman', data: eks.monthly.map(mo => mo.count), borderColor: PALETTE.sage, backgroundColor: PALETTE.sage, tension: 0.3 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtNum(ctx.parsed.y) + ' kiriman' } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ==========================================================================
   SECTION 08 — PIUTANG (AR) 2027
   ========================================================================== */
function renderARSection(m) {
  const ar = m.ar;

  const html = `
    <div class="section-head">
      <div class="eyebrow">10 &mdash; Piutang</div>
      <h2>Piutang (AR) &amp; Sisa Saldo Piutang 2027</h2>
      <p class="lede">Sumber data: sheet AR 2027. Rasio AR mengukur seberapa besar nilai sales yang masih belum tertagih.</p>
    </div>

    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">Total Nilai Faktur 2027</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(ar.totalNilaiFaktur)}</div>
      </div>
      <div class="kpi-card kpi-card-accent">
        <div class="kpi-label">Sisa Saldo Piutang <span class="kpi-label-note">(per tanggal berjalan)</span></div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(ar.totalSisaSaldo)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rasio AR terhadap Sales</div>
        <div class="kpi-value">${fmtPct(ar.ratioARtoSales)}</div>
        <div class="kpi-sub" style="font-size:12px; color:var(--ink-soft); margin-top:4px;">Sisa Saldo Piutang ÷ Total Sales 2027</div>
      </div>
    </div>

    <div class="panel">
      <h3>Umur Piutang</h3>
      <p class="panel-note">Total <strong>${fmtNum(ar.piutangDiatas60Hari.length)}</strong> faktur dengan sisa saldo piutang diatas 60 hari, senilai <strong>${fmtRupiah(ar.totalPiutangDiatas60Hari)}</strong>. Klik salah satu batang untuk melihat daftar customer belum lunas di kategori aging tersebut.</p>
      <div class="chart-wrap"><canvas id="chartAging"></canvas></div>
      <div id="agingDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="agingDrillTitle"></h4>
        <table class="data-table" id="tblAgingDrill"></table>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Piutang by Company &mdash; MKI vs CFN</h3>
        <button class="wa-share-btn" id="btnWaSharePiutang">
          <svg viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/><path d="M12 0C5.374 0 0 5.373 0 12c0 2.117.554 4.103 1.523 5.83L.057 23.997l6.334-1.648A11.945 11.945 0 0012 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 21.818a9.818 9.818 0 01-4.976-1.352l-.357-.211-3.68.957.984-3.57-.232-.368A9.818 9.818 0 012.182 12C2.182 6.566 6.566 2.182 12 2.182S21.818 6.566 21.818 12 17.434 21.818 12 21.818z"/></svg>
          Bagikan via WhatsApp
        </button>
      </div>
      <p class="panel-note">Klik salah satu cardbox untuk melihat rincian piutang company tersebut. Tombol WhatsApp mengikuti company &amp; pencarian yang sedang dipilih.</p>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartARByCompany"></canvas></div>
        <div class="company-cards">
          ${(() => {
            const totalSisaSaldo = Object.values(ar.byCompany).reduce((s, d) => s + d.sisaSaldo, 0);
            const belumLunas = ar.items.filter(i => i.sisaSaldo > 0);
            return Object.entries(ar.byCompany).map(([co, d]) => {
              const pct = totalSisaSaldo > 0 ? (d.sisaSaldo / totalSisaSaldo) * 100 : 0;
              const invUnikCo = new Set(belumLunas.filter(i => i.company === co).map(i => i.noFaktur)).size;
              return `
                <div class="company-card company-${co.toLowerCase()} clickable-row" data-company="${co}">
                  <div class="company-card-head">
                    <span class="company-badge company-badge-${co.toLowerCase()}">${co}</span>
                    <span style="font-size:12px; font-weight:600; color:var(--ink-soft); margin-left:auto;">${fmtPct(pct)} dari total piutang</span>
                  </div>
                  <div class="company-card-row"><span>Nilai Faktur</span><strong>${fmtRupiah(d.nilaiFaktur)}</strong></div>
                  <div class="company-card-row"><span>Sisa Saldo Piutang</span><strong>${fmtRupiah(d.sisaSaldo)}</strong></div>
                  <div class="company-card-row"><span>Invoice Unik Belum Lunas</span><strong>${fmtNum(invUnikCo)} invoice</strong></div>
                </div>
              `;
            }).join('');
          })()}
        </div>
      </div>
      <div id="arCompanyDrillPanel" class="drill-panel hidden">
        <button type="button" class="drill-close-btn" id="arCompanyDrillClose" aria-label="Tutup rincian piutang company" title="Tutup — kembali ke total semua company">&times;</button>
        <h4 class="sub-heading" id="arCompanyDrillTitle"></h4>
        <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
          <div class="filter-field filter-field-grow">
            <label for="arCompanyDrillSearch">Cari Customer / No Invoice</label>
            <input type="text" id="arCompanyDrillSearch" class="text-input" placeholder="Ketik nama customer atau no invoice&hellip;" />
          </div>
        </div>
        <table class="data-table" id="tblARCompanyDrill"></table>
        <div class="pagination" id="pagARCompanyDrill"></div>
      </div>
    </div>

    <div class="panel">
      <h3>Sisa Piutang Belum Lunas per Bulan Faktur (${CURRENT_YEAR})</h3>
      <p class="panel-note">Menunjukkan sisa saldo piutang yang masih belum lunas, dikelompokkan per bulan tanggal faktur. Klik salah satu batang untuk memfilter tabel di bawah ke bulan tersebut.</p>
      <div class="chart-wrap"><canvas id="chartARMonthly"></canvas></div>
    </div>

    <div class="panel">
      <h3>Daftar Piutang Belum Lunas (diurutkan dari Aging tertinggi)</h3>
      <p class="panel-note" id="arTableNote"></p>
      <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
        <div class="filter-field">
          <label for="arMonthFilter">Bulan Faktur</label>
          <select id="arMonthFilter" class="select-input">
            <option value="semua" ${arMonthFilter === 'semua' ? 'selected' : ''}>Semua Bulan</option>
            ${MONTH_NAMES_ID.map((mo, i) => `<option value="${i}" ${String(i) === String(arMonthFilter) ? 'selected' : ''}>${mo} ${CURRENT_YEAR}</option>`).join('')}
          </select>
        </div>
        <div class="filter-field filter-field-grow">
          <label for="arSearch">Cari Customer / No Invoice</label>
          <input type="text" id="arSearch" class="text-input" placeholder="Ketik nama customer atau no invoice&hellip;" />
        </div>
      </div>
      <table class="data-table" id="tblAR"></table>
    </div>
  `;
  document.getElementById('s8').innerHTML = html;

  renderAgingChart(ar);
  renderARByCompanyChart(ar);
  renderARMonthlyChart(ar);
  renderARTable(ar);

  document.querySelectorAll('.company-card[data-company]').forEach(card => {
    card.addEventListener('click', () => showARCompanyDrilldown(ar, card.dataset.company));
  });

  if (arCompanyDrillSelected) {
    showARCompanyDrilldown(ar, arCompanyDrillSelected);
  }

  // Share WhatsApp piutang — mengikuti company yang sedang dibuka drill-down-nya
  // dan kata kunci pencarian yang sedang aktif (pola sama dengan share Stock).
  const waPiutangBtn = document.getElementById('btnWaSharePiutang');
  if (waPiutangBtn) {
    waPiutangBtn.addEventListener('click', () => {
      const params = new URLSearchParams();
      if (arCompanyDrillSelected) params.set('company', arCompanyDrillSelected);
      const q = (arCompanyDrillSelected ? arCompanyDrillSearch : arSearch).trim();
      if (q) params.set('q', q);
      params.set('_', Date.now());
      window.open('piutang-share.html?' + params.toString(), '_blank');
    });
  }

  const arMonthFilterEl = document.getElementById('arMonthFilter');
  if (arMonthFilterEl) arMonthFilterEl.addEventListener('change', (e) => setARMonthFilter(ar, e.target.value));

  const arSearchEl = document.getElementById('arSearch');
  if (arSearchEl) {
    arSearchEl.value = arSearch;
    arSearchEl.addEventListener('input', (e) => {
      arSearch = e.target.value;
      renderARTable(ar);
    });
  }
}

function renderAgingChart(ar) {
  const sorted = [...ar.agingBuckets].sort((a, b) => b.sisaSaldo - a.sisaSaldo);
  const totalAging = sum(sorted, b => b.sisaSaldo);
  const pctOf = v => totalAging > 0 ? (v / totalAging) * 100 : 0;
  makeChart('chartAging', {
    type: 'bar',
    data: { labels: sorted.map(b => b.kategori), datasets: [{ label: 'Sisa Saldo Piutang', data: sorted.map(b => b.sisaSaldo), backgroundColor: PALETTE.red, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showAgingDrilldown(ar, sorted[els[0].index].kategori); },
      layout: { padding: { top: 24 } },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${fmtRupiah(ctx.parsed.y)} (${fmtPct(pctOf(ctx.parsed.y))})` } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
    plugins: [{
      id: 'agingPctLabels',
      afterDatasetsDraw(chart) {
        const { ctx } = chart;
        const meta = chart.getDatasetMeta(0);
        ctx.save();
        ctx.fillStyle = '#1d2230';
        ctx.font = '600 12px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        chart.data.datasets[0].data.forEach((val, i) => {
          const bar = meta.data[i];
          if (!bar) return;
          ctx.fillText(fmtPct(pctOf(val)), bar.x, bar.y - 6);
        });
        ctx.restore();
      },
    }],
  });
}

function showAgingDrilldown(ar, kategori) {
  const items = ar.items
    .filter(i => i.kategori === kategori && i.sisaSaldo > 0)
    .sort((a, b) => b.sisaSaldo - a.sisaSaldo);

  const panel = document.getElementById('agingDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('agingDrillTitle').textContent = `Customer Belum Lunas — Aging ${kategori} (${fmtNum(items.length)} faktur)`;

  const rows = items.map(i => `<tr>
    <td>${i.tanggal ? fmtDateShort(i.tanggal) : '-'}</td>
    <td>${escapeHtml(i.noFaktur)}</td>
    <td>${escapeHtml(i.kodePelanggan)}</td>
    <td>${escapeHtml(i.customer)}</td>
    <td>${fmtRupiah(i.sisaSaldo)}</td>
    <td>${escapeHtml(i.company)}</td>
  </tr>`).join('');
  document.getElementById('tblAgingDrill').innerHTML = `
    <thead><tr><th>Tanggal Faktur</th><th>No Faktur</th><th>Kode Pelanggan</th><th>Nama Customer</th><th>Sisa Saldo Piutang</th><th>Company</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="empty-row">Tidak ada faktur belum lunas pada kategori ini.</td></tr>'}</tbody>
  `;
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Breakdown sisa piutang belum lunas per bulan tanggal faktur (Januari..Desember)
function computeARMonthlyBreakdown(ar) {
  const belumLunas = ar.items.filter(i => i.sisaSaldo > 0 && i.tanggal && i.tanggal.getFullYear() === CURRENT_YEAR);
  return MONTH_NAMES_ID.map((label, idx) => {
    const rows = belumLunas.filter(i => i.tanggal.getMonth() === idx);
    return {
      monthIdx: idx,
      label,
      count: rows.length,
      invoiceUnik: new Set(rows.map(i => i.noFaktur)).size,
      sisaSaldo: sum(rows, i => i.sisaSaldo),
    };
  });
}

function renderARMonthlyChart(ar) {
  const data = computeARMonthlyBreakdown(ar);
  const totalAll = sum(data, d => d.sisaSaldo);
  const pctOf = v => totalAll > 0 ? (v / totalAll) * 100 : 0;
  makeChart('chartARMonthly', {
    type: 'bar',
    data: {
      labels: data.map(d => MONTH_NAMES_SHORT_ID[d.monthIdx]),
      datasets: [{ label: 'Sisa Saldo Piutang', data: data.map(d => d.sisaSaldo), backgroundColor: PALETTE.red, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) setARMonthFilter(ar, String(data[els[0].index].monthIdx)); },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => `${fmtRupiah(ctx.parsed.y)} (${fmtNum(data[ctx.dataIndex].invoiceUnik)} invoice, ${fmtPct(pctOf(ctx.parsed.y))})` } },
      },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

// Set filter bulan (dipicu dari klik chart ATAU dari dropdown) lalu render ulang tabel
function setARMonthFilter(ar, val) {
  arMonthFilter = val;
  const sel = document.getElementById('arMonthFilter');
  if (sel) sel.value = val;
  renderARTable(ar);
  const table = document.getElementById('tblAR');
  if (table) table.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderARByCompanyChart(ar) {
  const cos = Object.keys(ar.byCompany);
  const colorMap = COMPANY_COLORS;
  makeChart('chartARByCompany', {
    type: 'doughnut',
    data: { labels: cos, datasets: [{ data: cos.map(c => ar.byCompany[c].sisaSaldo), backgroundColor: cos.map(c => colorMap[c] || PALETTE.slate), borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtRupiah(ctx.parsed)}` } } } },
  });
}

let arSearch = '';
let arMonthFilter = 'semua';

let arCompanyDrillSelected = null;
let arCompanyDrillPage = 1;
let arCompanyDrillSearch = '';
const AR_COMPANY_DRILL_PAGE_SIZE = 15;

function showARCompanyDrilldown(ar, company) {
  arCompanyDrillSelected = company;
  arCompanyDrillPage = 1;
  arCompanyDrillSearch = '';

  document.querySelectorAll('.company-card[data-company]').forEach(card => {
    card.classList.toggle('row-selected', card.dataset.company === company);
  });

  document.getElementById('arCompanyDrillPanel').classList.remove('hidden');
  const closeBtn = document.getElementById('arCompanyDrillClose');
  if (closeBtn) closeBtn.onclick = closeARCompanyDrilldown;
  const searchEl = document.getElementById('arCompanyDrillSearch');
  if (searchEl) {
    searchEl.value = '';
    searchEl.oninput = (e) => {
      arCompanyDrillSearch = e.target.value;
      arCompanyDrillPage = 1;
      renderARCompanyDrillTable(ar);
    };
  }
  renderARCompanyDrillTable(ar);
  document.getElementById('arCompanyDrillPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Tutup rincian company: share WhatsApp kembali membagikan total piutang SEMUA company.
function closeARCompanyDrilldown() {
  arCompanyDrillSelected = null;
  arCompanyDrillSearch = '';
  const panel = document.getElementById('arCompanyDrillPanel');
  if (panel) panel.classList.add('hidden');
  document.querySelectorAll('.company-card[data-company]').forEach(card => card.classList.remove('row-selected'));
}

function renderARCompanyDrillTable(ar) {
  const PAGE = AR_COMPANY_DRILL_PAGE_SIZE;
  const parseAgingDays = (aging) => { const m = String(aging).match(/\d+/); return m ? parseInt(m[0], 10) : 0; };
  let items = ar.items.filter(i => i.company === arCompanyDrillSelected)
    .sort((a, b) => parseAgingDays(b.aging) - parseAgingDays(a.aging));

  const q = arCompanyDrillSearch.trim().toUpperCase();
  if (q) items = items.filter(i => (i.customer || '').toUpperCase().includes(q) || (i.noFaktur || '').toUpperCase().includes(q));

  document.getElementById('arCompanyDrillTitle').textContent = `Rincian Piutang — ${arCompanyDrillSelected} (${fmtNum(items.length)} faktur${q ? ', hasil pencarian' : ''})`;

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE));
  if (arCompanyDrillPage > totalPages) arCompanyDrillPage = totalPages;
  const shown = items.slice((arCompanyDrillPage - 1) * PAGE, arCompanyDrillPage * PAGE);

  const rows = shown.map(i => `<tr>
    <td>${i.tanggal ? fmtDateShort(i.tanggal) : '-'}</td>
    <td>${escapeHtml(i.noFaktur)}</td>
    <td>${escapeHtml(i.kodePelanggan)}</td>
    <td>${escapeHtml(i.customer)}</td>
    <td>${fmtRupiah(i.nilaiFaktur)}</td>
    <td>${fmtRupiah(i.sisaSaldo)}</td>
    <td>${escapeHtml(i.aging)}</td>
  </tr>`).join('');

  document.getElementById('tblARCompanyDrill').innerHTML = `
    <thead><tr><th>Tanggal Faktur</th><th>No Faktur</th><th>Kode Pelanggan</th><th>Nama Customer</th><th>Nilai Faktur</th><th>Sisa Saldo Piutang</th><th>Aging</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="7" class="empty-row">${q ? 'Tidak ada faktur yang cocok.' : 'Tidak ada data faktur.'}</td></tr>`}</tbody>
  `;

  const pagHtml = makePagBtns('pagARCompanyDrill', arCompanyDrillPage, totalPages, p => { arCompanyDrillPage = p; renderARCompanyDrillTable(ar); });
  document.getElementById('pagARCompanyDrill').innerHTML = pagHtml;
  attachPagBtns('pagARCompanyDrill', p => { arCompanyDrillPage = p; renderARCompanyDrillTable(ar); });
}

function renderARTable(ar) {
  const PAGE = 15;
  let page = 1;
  const parseAgingDays = (aging) => { const m = String(aging).match(/\d+/); return m ? parseInt(m[0], 10) : 0; };
  let belumLunas = ar.items.filter(i => i.sisaSaldo > 0).sort((a, b) => parseAgingDays(b.aging) - parseAgingDays(a.aging));
  // Filter bulan faktur — hanya piutang dengan tanggal faktur pada bulan terpilih
  if (arMonthFilter !== 'semua') {
    const monthIdx = parseInt(arMonthFilter, 10);
    belumLunas = belumLunas.filter(i => i.tanggal && i.tanggal.getFullYear() === CURRENT_YEAR && i.tanggal.getMonth() === monthIdx);
  }

  const invoiceUnikBelumLunas = new Set(belumLunas.map(i => i.noFaktur)).size;
  const akumulasiSisaSaldo = sum(belumLunas, i => i.sisaSaldo);

  const q = arSearch.trim().toUpperCase();
  if (q) belumLunas = belumLunas.filter(i => (i.customer || '').toUpperCase().includes(q) || (i.noFaktur || '').toUpperCase().includes(q));

  // Tampilkan ringkasan invoice unik di panel note
  const noteEl = document.getElementById('arTableNote');
  if (noteEl) {
    const periodLabel = arMonthFilter === 'semua' ? '' : ` pada <strong>${MONTH_NAMES_ID[parseInt(arMonthFilter, 10)]} ${CURRENT_YEAR}</strong>`;
    noteEl.innerHTML = `Akumulasi piutang belum lunas${periodLabel}: <strong>${fmtRupiah(akumulasiSisaSaldo)}</strong>, dari <strong>${fmtNum(invoiceUnikBelumLunas)}</strong> invoice unik (${fmtNum(belumLunas.length)} baris).`;
  }

  const render = () => {
    const total = belumLunas.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (page > totalPages) page = totalPages;
    const shown = belumLunas.slice((page-1)*PAGE, page*PAGE);
    const pagHtml = makePagBtns('pagAR', page, totalPages, p => { page = p; render(); });
    document.getElementById('tblAR').outerHTML = `<table class="data-table" id="tblAR">
      <thead><tr><th>No Faktur</th><th>Kode Pelanggan</th><th>Customer</th><th>Company</th><th>Nilai Faktur</th><th>Sisa Saldo</th><th>Aging</th><th>Kategori</th></tr></thead>
      <tbody>${shown.length ? shown.map(i => `<tr><td>${escapeHtml(i.noFaktur)}</td><td>${escapeHtml(i.kodePelanggan)}</td><td>${escapeHtml(i.customer)}</td><td>${escapeHtml(i.company)}</td><td>${fmtRupiah(i.nilaiFaktur)}</td><td>${fmtRupiah(i.sisaSaldo)}</td><td>${escapeHtml(i.aging)}</td><td>${escapeHtml(i.kategori)}</td></tr>`).join('') : '<tr><td colspan="8" class="empty-row">Tidak ada piutang yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagEl = document.getElementById('pagAR');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagAR', p => { page = p; render(); }); }
    else {
      const wrap = document.createElement('div');
      wrap.id = 'pagAR';
      wrap.className = 'pagination';
      wrap.innerHTML = pagHtml;
      document.getElementById('tblAR').insertAdjacentElement('afterend', wrap);
      attachPagBtns('pagAR', p => { page = p; render(); });
    }
  };
  render();
}

/* ==========================================================================
   SECTION 09 — FREKUENSI CUSTOMER
   ========================================================================== */
let custFreqUnikMode = 'bulanan';
let custFreqMetric = 'frequency'; // frequency | sales

function renderCustFreqSection(m) {
  const cf = m.customerFrequency;
  const custTrend = m.customerUnikTrend;
  const tx2027ForCustUnik = filterYear(m.transactions, CURRENT_YEAR);

  const html = `
    <div class="section-head">
      <div class="eyebrow">11 &mdash; Customer</div>
      <h2>Frekuensi Pembelanjaan Customer</h2>
      <p class="lede">Analisis frekuensi transaksi (jumlah invoice unik) dan nominal pembelanjaan per customer sepanjang tahun 2027, termasuk identifikasi customer yang sudah tidak aktif.</p>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Customer Unik 2027</div>
        <div class="kpi-value">${fmtNum(cf.totalCustomer)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rata-rata Frekuensi Transaksi</div>
        <div class="kpi-value">${cf.avgFrequency.toFixed(1)}x</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rata-rata Sales per Customer</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(cf.avgSalesPerCustomer)}</div>
      </div>
      <div class="kpi-card kpi-card-accent">
        <div class="kpi-label">Customer Tidak Aktif &ge;2 Bulan</div>
        <div class="kpi-value">${fmtNum(cf.churnedCustomers.length)}</div>
        <div class="kpi-sub">Sejak pembelian terakhir</div>
      </div>
    </div>

    <div class="panel">
      <h3>Customer Unik per Bulan</h3>
      <div class="panel-head">
        <p class="panel-note">Jumlah customer unik yang bertransaksi pada periode tersebut. Klik salah satu batang untuk lihat daftar customernya.</p>
        <div class="toggle-group" id="custFreqUnikToggle">
          <button class="toggle-btn active" data-mode="bulanan">Per Bulan</button>
          <button class="toggle-btn" data-mode="kuartal">Per Kuartal</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartCustFreqUnik"></canvas></div>
      <div id="custFreqUnikDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="custFreqUnikDrillTitle"></h4>
        <table class="data-table" id="tblCustFreqUnikDrill"></table>
        <div class="pagination" id="pagCustFreqUnikDrill"></div>
      </div>
    </div>

    <div class="panel">
      <h3>Distribusi Customer berdasarkan Frekuensi Transaksi</h3>
      <p class="panel-note">Pembagian jumlah customer unik dan total nominal pembelanjaan berdasarkan seberapa sering mereka bertransaksi sepanjang 2027. Klik salah satu baris frekuensi untuk melihat daftar customernya.</p>
      <div class="two-col">
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartFreqDist"></canvas></div>
        <div class="chart-wrap chart-wrap-sm"><canvas id="chartFreqDistSales"></canvas></div>
      </div>
      <table class="data-table" id="tblFreqDist"></table>
      <div id="freqDistDrillPanel" class="drill-panel hidden">
        <h4 class="sub-heading" id="freqDistDrillTitle"></h4>
        <p class="panel-note" id="freqDistDrillNote"></p>
        <table class="data-table" id="tblFreqDistCustomers"></table>
        <div class="pagination" id="pagFreqDistCustomers"></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Top 10 Customer Paling Sering Berbelanja</h3>
        <div class="toggle-group" id="custFreqMetricToggle">
          <button class="toggle-btn active" data-metric="frequency">By Frekuensi</button>
          <button class="toggle-btn" data-metric="sales">By Total Sales</button>
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartTop10Customer"></canvas></div>
      <div class="panel-head daily-perf-controls" style="margin:12px 0;">
        <div class="filter-field filter-field-grow">
          <label for="top10CustomerSearch">Cari Customer</label>
          <input type="text" id="top10CustomerSearch" class="text-input" placeholder="Ketik nama customer&hellip;" />
        </div>
      </div>
      <table class="data-table" id="tblTop10Customer"></table>
      <div class="pagination" id="pagTop10Customer"></div>
    </div>

    <div class="panel">
      <h3>Customer Tidak Berbelanja Lagi (&ge;60 Hari sejak Transaksi Terakhir)</h3>
      <p class="panel-note">Total ${fmtNum(cf.churnedCustomers.length)} customer berpotensi tidak aktif. Diurutkan dari yang paling lama tidak bertransaksi.</p>
      <div class="panel-head daily-perf-controls" style="margin-bottom:12px;">
        <div class="filter-field filter-field-grow">
          <label for="churnedSearch">Cari Customer</label>
          <input type="text" id="churnedSearch" class="text-input" placeholder="Ketik nama customer&hellip;" />
        </div>
      </div>
      <table class="data-table" id="tblChurned"></table>
    </div>
  `;
  document.getElementById('s9').innerHTML = html;

  renderCustFreqUnikChart(custTrend, custFreqUnikMode, tx2027ForCustUnik);
  renderFreqDistCharts(cf.frequencyDistribution);
  renderTop10CustomerChart(cf, custFreqMetric);
  renderChurnedTable(cf);

  document.querySelectorAll('#custFreqUnikToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#custFreqUnikToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      custFreqUnikMode = btn.dataset.mode;
      renderCustFreqUnikChart(custTrend, custFreqUnikMode, tx2027ForCustUnik);
    });
  });

  document.querySelectorAll('#custFreqMetricToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#custFreqMetricToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      custFreqMetric = btn.dataset.metric;
      top10CustomerTablePage = 1;
      renderTop10CustomerChart(cf, custFreqMetric);
    });
  });

  const top10CustomerSearchEl = document.getElementById('top10CustomerSearch');
  if (top10CustomerSearchEl) {
    top10CustomerSearchEl.value = top10CustomerSearch;
    top10CustomerSearchEl.addEventListener('input', (e) => {
      top10CustomerSearch = e.target.value;
      top10CustomerTablePage = 1;
      renderTop10CustomerTable(custFreqMetric === 'frequency' ? cf.allByFrequency : cf.allBySales);
    });
  }

  const churnedSearchEl = document.getElementById('churnedSearch');
  if (churnedSearchEl) {
    churnedSearchEl.value = churnedSearch;
    churnedSearchEl.addEventListener('input', (e) => {
      churnedSearch = e.target.value;
      renderChurnedTable(cf);
    });
  }
}

function renderCustFreqUnikChart(custTrend, mode, tx2027) {
  const data = mode === 'bulanan'
    ? custTrend.perBulan.map(x => ({ label: MONTH_NAMES_SHORT_ID[x.monthIdx], ...x }))
    : custTrend.perKuartal;
  makeChart('chartCustFreqUnik', {
    type: 'bar',
    data: { labels: data.map(x => x.label), datasets: [{ label: 'Customer Unik', data: data.map(x => x.customerUnik), backgroundColor: PALETTE.terra, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      onClick: (evt, els) => { if (els.length) showCustFreqUnikDrilldown(tx2027, mode, els[0].index); },
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => fmtNum(ctx.parsed.y) + ' customer' } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
  document.getElementById('custFreqUnikDrillPanel').classList.add('hidden');
}

let custFreqUnikDrillRows = [];
let custFreqUnikDrillPage = 1;
const CUST_FREQ_UNIK_DRILL_PAGE_SIZE = 15;

function showCustFreqUnikDrilldown(tx2027, mode, index) {
  const panel = document.getElementById('custFreqUnikDrillPanel');
  let monthIdxs, periodLabel;
  if (mode === 'bulanan') {
    monthIdxs = [index];
    periodLabel = MONTH_NAMES_ID[index];
  } else {
    const q = index + 1;
    monthIdxs = [0,1,2,3,4,5,6,7,8,9,10,11].filter(mi => QUARTER_OF_MONTH[mi] === q);
    periodLabel = `Kuartal ${q}`;
  }
  const rowsInPeriod = tx2027.filter(t => t.orderDate && monthIdxs.includes(t.orderDate.getMonth()));

  const byCustomer = {};
  rowsInPeriod.forEach(t => {
    if (!t.customer) return;
    if (!byCustomer[t.customer]) byCustomer[t.customer] = { customer: t.customer, invoiceSet: new Set(), totalSales: 0 };
    if (t.noInvoice) byCustomer[t.customer].invoiceSet.add(t.noInvoice);
    byCustomer[t.customer].totalSales += t.amount || 0;
  });
  custFreqUnikDrillRows = Object.values(byCustomer)
    .map(c => ({ customer: c.customer, invoiceUnik: c.invoiceSet.size, totalSales: c.totalSales }))
    .sort((a, b) => b.totalSales - a.totalSales);
  custFreqUnikDrillPage = 1;

  panel.classList.remove('hidden');
  document.getElementById('custFreqUnikDrillTitle').textContent = `Daftar Customer — ${periodLabel} ${CURRENT_YEAR} (${fmtNum(custFreqUnikDrillRows.length)} customer)`;
  renderCustFreqUnikDrillTable();
  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderCustFreqUnikDrillTable() {
  const PAGE = CUST_FREQ_UNIK_DRILL_PAGE_SIZE;
  const rows = custFreqUnikDrillRows;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE));
  if (custFreqUnikDrillPage > totalPages) custFreqUnikDrillPage = totalPages;
  const shown = rows.slice((custFreqUnikDrillPage - 1) * PAGE, custFreqUnikDrillPage * PAGE);

  document.getElementById('tblCustFreqUnikDrill').innerHTML = `
    <thead><tr><th>Nama Customer</th><th>Frekuensi Invoice</th><th>Total Sales</th></tr></thead>
    <tbody>${shown.length ? shown.map(c => `<tr><td>${escapeHtml(c.customer)}</td><td>${fmtNum(c.invoiceUnik)}</td><td>${fmtRupiah(c.totalSales)}</td></tr>`).join('') : '<tr><td colspan="3" class="empty-row">Tidak ada customer pada periode ini.</td></tr>'}</tbody>
  `;
  const pagHtml = makePagBtns('pagCustFreqUnikDrill', custFreqUnikDrillPage, totalPages, p => { custFreqUnikDrillPage = p; renderCustFreqUnikDrillTable(); });
  document.getElementById('pagCustFreqUnikDrill').innerHTML = pagHtml;
  attachPagBtns('pagCustFreqUnikDrill', p => { custFreqUnikDrillPage = p; renderCustFreqUnikDrillTable(); });
}

function renderFreqDistCharts(dist) {
  makeChart('chartFreqDist', {
    type: 'doughnut',
    data: {
      labels: dist.map(d => d.label),
      datasets: [{
        data: dist.map(d => d.customerCount),
        backgroundColor: ['#e53935', '#fb8c00', '#fdd835', '#9ccc3c', '#0b8f4d'],
        borderWidth: 0,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '58%',
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtNum(ctx.parsed)} customer (${fmtPct(dist[ctx.dataIndex].pct)})` } },
        title: { display: true, text: 'Jumlah Customer Unik', font: { size: 12.5, weight: '600' }, color: '#596175', padding: { bottom: 8 } },
      },
    },
  });

  makeChart('chartFreqDistSales', {
    type: 'bar',
    data: {
      labels: dist.map(d => d.label),
      datasets: [{ label: 'Total Sales', data: dist.map(d => d.totalSales), backgroundColor: ['#e53935', '#fb8c00', '#fdd835', '#9ccc3c', '#0b8f4d'], borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } },
        title: { display: true, text: 'Total Nominal Pembelanjaan', font: { size: 12.5, weight: '600' }, color: '#596175', padding: { bottom: 8 } },
      },
      scales: {
        y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } },
        x: { grid: { display: false }, ticks: { font: { size: 10.5 } } },
      },
    },
  });

  document.getElementById('tblFreqDist').innerHTML = `
    <thead><tr><th>Frekuensi Belanja</th><th>Jumlah Customer</th><th>Persentase</th><th>Total Nominal</th></tr></thead>
    <tbody>${dist.map(d => `<tr class="clickable-row" data-bucket="${escapeHtml(d.key)}"><td>${escapeHtml(d.label)}</td><td>${fmtNum(d.customerCount)}</td><td>${fmtPct(d.pct)}</td><td>${fmtRupiah(d.totalSales)}</td></tr>`).join('')}</tbody>
  `;

  document.querySelectorAll('#tblFreqDist tbody tr[data-bucket]').forEach(tr => {
    tr.addEventListener('click', () => {
      freqDistDrillPage = 1;
      showFreqDistDrilldown(dist, tr.dataset.bucket);
    });
  });

  if (freqDistDrillSelected && dist.some(d => d.key === freqDistDrillSelected)) {
    showFreqDistDrilldown(dist, freqDistDrillSelected);
  }
}

let freqDistDrillSelected = null;
let freqDistDrillPage = 1;
const FREQ_DIST_DRILL_PAGE_SIZE = 15;

function showFreqDistDrilldown(dist, bucketKey) {
  freqDistDrillSelected = bucketKey;
  const bucket = dist.find(d => d.key === bucketKey);
  if (!bucket) return;

  document.querySelectorAll('#tblFreqDist tbody tr[data-bucket]').forEach(tr => {
    tr.classList.toggle('row-selected', tr.dataset.bucket === bucketKey);
  });

  const panel = document.getElementById('freqDistDrillPanel');
  panel.classList.remove('hidden');
  document.getElementById('freqDistDrillTitle').textContent = `Daftar Customer — ${bucket.label}`;
  document.getElementById('freqDistDrillNote').textContent = `${fmtNum(bucket.customerCount)} customer dalam kategori ini.`;

  const isSingle = bucketKey === 'b1';
  const PAGE = FREQ_DIST_DRILL_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(bucket.customers.length / PAGE));
  if (freqDistDrillPage > totalPages) freqDistDrillPage = totalPages;
  const shown = bucket.customers.slice((freqDistDrillPage - 1) * PAGE, freqDistDrillPage * PAGE);

  const headCols = isSingle
    ? '<th>Nama Customer</th><th>Total Sales</th><th>Tanggal Terakhir Berbelanja</th>'
    : '<th>Nama Customer</th><th>Total Invoice Unik</th><th>Total Nilai Sales</th>';
  const rowsHtml = shown.length ? shown.map(c => isSingle
    ? `<tr><td>${escapeHtml(c.customer)}</td><td>${fmtRupiah(c.totalSales)}</td><td>${c.lastPurchase ? fmtDateShort(c.lastPurchase) : '-'}</td></tr>`
    : `<tr><td>${escapeHtml(c.customer)}</td><td>${fmtNum(c.invoiceUnik)}</td><td>${fmtRupiah(c.totalSales)}</td></tr>`
  ).join('') : `<tr><td colspan="3" class="empty-row">Tidak ada customer.</td></tr>`;

  document.getElementById('tblFreqDistCustomers').innerHTML = `<thead><tr>${headCols}</tr></thead><tbody>${rowsHtml}</tbody>`;

  const pagHtml = makePagBtns('pagFreqDistCustomers', freqDistDrillPage, totalPages, p => { freqDistDrillPage = p; showFreqDistDrilldown(dist, bucketKey); });
  document.getElementById('pagFreqDistCustomers').innerHTML = pagHtml;
  attachPagBtns('pagFreqDistCustomers', p => { freqDistDrillPage = p; showFreqDistDrilldown(dist, bucketKey); });

  panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

let top10CustomerTablePage = 1;
let top10CustomerSearch = '';

function renderTop10CustomerChart(cf, metric) {
  const data = metric === 'frequency' ? cf.top10ByFrequency : cf.top10BySales;
  makeChart('chartTop10Customer', {
    type: 'bar',
    data: {
      labels: data.map(c => c.customer),
      datasets: [{
        label: metric === 'frequency' ? 'Invoice Unik' : 'Total Sales',
        data: data.map(c => metric === 'frequency' ? c.invoiceUnik : c.totalSales),
        backgroundColor: PALETTE.terra, borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => metric === 'frequency' ? `${fmtNum(ctx.parsed.x)} invoice` : fmtRupiah(ctx.parsed.x) } } },
      scales: { x: { beginAtZero: true, ticks: { callback: v => metric === 'sales' ? fmtRupiahShort(v) : fmtNum(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, y: { grid: { display: false } } },
    },
  });

  const fullData = metric === 'frequency' ? cf.allByFrequency : cf.allBySales;
  renderTop10CustomerTable(fullData);
}

function renderTop10CustomerTable(fullData) {
  const PAGE = 10;
  const render = () => {
    const q = top10CustomerSearch.trim().toUpperCase();
    const data = q ? fullData.filter(c => (c.customer || '').toUpperCase().includes(q)) : fullData;
    const total = data.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (top10CustomerTablePage > totalPages) top10CustomerTablePage = totalPages;
    const shown = data.slice((top10CustomerTablePage - 1) * PAGE, top10CustomerTablePage * PAGE);
    document.getElementById('tblTop10Customer').outerHTML = `<table class="data-table" id="tblTop10Customer">
      <thead><tr><th>Peringkat</th><th>Customer</th><th>Frekuensi (Invoice Unik)</th><th>Total Sales</th></tr></thead>
      <tbody>${shown.length ? shown.map((c, i) => `<tr><td>${(top10CustomerTablePage - 1) * PAGE + i + 1}</td><td>${escapeHtml(c.customer)}</td><td>${fmtNum(c.invoiceUnik)}</td><td>${fmtRupiah(c.totalSales)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-row">Tidak ada customer yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagHtml = makePagBtns('pagTop10Customer', top10CustomerTablePage, totalPages, p => { top10CustomerTablePage = p; render(); });
    const pagEl = document.getElementById('pagTop10Customer');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagTop10Customer', p => { top10CustomerTablePage = p; render(); }); }
  };
  render();
}

let churnedSearch = '';

function renderChurnedTable(cf) {
  const PAGE = 10;
  let page = 1;
  const q = churnedSearch.trim().toUpperCase();
  const items = q ? cf.churnedCustomers.filter(c => (c.customer || '').toUpperCase().includes(q)) : cf.churnedCustomers;

  const render = () => {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE));
    if (page > totalPages) page = totalPages;
    const shown = items.slice((page-1)*PAGE, page*PAGE);
    const pagHtml = makePagBtns('pagChurned', page, totalPages, p => { page = p; render(); });
    document.getElementById('tblChurned').outerHTML = `<table class="data-table" id="tblChurned">
      <thead><tr><th>Customer</th><th>Transaksi Terakhir</th><th>Hari Tidak Aktif</th><th>Total Sales 2027</th></tr></thead>
      <tbody>${shown.length ? shown.map(c => `<tr><td>${escapeHtml(c.customer)}</td><td>${fmtDateShort(c.lastPurchase)}</td><td>${fmtNum(c.daysSinceLastPurchase)} hari</td><td>${fmtRupiah(c.totalSales)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-row">Tidak ada customer yang cocok.</td></tr>'}</tbody>
    </table>`;
    const pagEl = document.getElementById('pagChurned');
    if (pagEl) { pagEl.innerHTML = pagHtml; attachPagBtns('pagChurned', p => { page = p; render(); }); }
    else {
      const wrap = document.createElement('div');
      wrap.id = 'pagChurned';
      wrap.className = 'pagination';
      wrap.innerHTML = pagHtml;
      document.getElementById('tblChurned').insertAdjacentElement('afterend', wrap);
      attachPagBtns('pagChurned', p => { page = p; render(); });
    }
  };
  render();
}

/* ==========================================================================
   SECTION 10 — TREN KABEL FIBER OPTIC 1-CORE
   ========================================================================== */
let fo1coreKodeFilter = 'semua';

function renderFiberOpticSection(m) {
  const fo = m.fiberOptic1Core;

  const html = `
    <div class="section-head">
      <div class="eyebrow">12 &mdash; Fiber Optic</div>
      <h2>Tren Kabel Fiber Optic 1-Core</h2>
      <p class="lede">Khusus 5 kode barang: KSFO028, KSFO108, KSFO132, KSFO113, dan KSFO128, dari sheet Grand Data 2027.</p>
    </div>

    <div class="kpi-grid kpi-grid-3">
      <div class="kpi-card">
        <div class="kpi-label">Total Sales FO 1-Core 2027</div>
        <div class="kpi-value kpi-value-rupiah">${fmtRupiah(fo.totalSales)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Quantity Terjual</div>
        <div class="kpi-value">${fmtNum(fo.totalQty)} unit</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Kontribusi by Company</div>
        <div class="kpi-value-split">
          <span>MKI: ${fmtRupiah(fo.byCompany.MKI.sales)}</span>
          <span>CFN: ${fmtRupiah(fo.byCompany.CFN.sales)}</span>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Tren Bulanan Total Kelima Kode Barang</h3>
      <div class="chart-wrap"><canvas id="chartFOTrend"></canvas></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h3>Detail per Kode Barang</h3>
        <div class="toggle-group" id="fo1coreToggle">
          <button class="toggle-btn active" data-kode="semua">Semua Kode</button>
          ${FO_1CORE_CODES.map(k => `<button class="toggle-btn" data-kode="${k}">${k}</button>`).join('')}
        </div>
      </div>
      <div class="chart-wrap"><canvas id="chartFOByKode"></canvas></div>
      <table class="data-table" id="tblFOByKode"></table>
    </div>

    <div class="panel">
      <h3>Total Sales per Bulan per Kode Barang</h3>
      <p class="panel-note">Rincian nilai penjualan setiap bulan untuk masing-masing kode barang FO 1-Core sepanjang tahun 2027.</p>
      <div class="table-scroll"><table class="data-table data-table-compact" id="tblFOSalesMatrix"></table></div>
    </div>

    <div class="panel">
      <h3>Total Quantity per Bulan per Kode Barang</h3>
      <p class="panel-note">Rincian unit terjual setiap bulan untuk masing-masing kode barang FO 1-Core sepanjang tahun 2027.</p>
      <div class="table-scroll"><table class="data-table data-table-compact" id="tblFOQtyMatrix"></table></div>
    </div>

    <div class="panel">
      <h3>Pembagian by Company</h3>
      <div class="chart-wrap chart-wrap-sm"><canvas id="chartFOByCompany"></canvas></div>
    </div>
  `;
  document.getElementById('s10').innerHTML = html;

  renderFOTrendChart(fo);
  renderFOByKodeChart(fo, fo1coreKodeFilter);
  renderFOByCompanyChart(fo);
  renderFOSummaryTable(fo, m.invoiceCustomerSummary.totalSales);
  renderFOSalesMatrixTable(fo);
  renderFOQtyMatrixTable(fo);

  document.querySelectorAll('#fo1coreToggle .toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#fo1coreToggle .toggle-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      fo1coreKodeFilter = btn.dataset.kode;
      renderFOByKodeChart(fo, fo1coreKodeFilter);
    });
  });
}

function renderFOTrendChart(fo) {
  makeChart('chartFOTrend', {
    type: 'line',
    data: {
      labels: fo.monthly.map(x => MONTH_NAMES_SHORT_ID[x.monthIdx]),
      datasets: [{ label: 'Sales FO 1-Core', data: fo.monthly.map(x => x.sales), borderColor: PALETTE.amber, backgroundColor: 'rgba(224,160,48,0.14)', fill: true, tension: 0.35, pointRadius: 5, pointHoverRadius: 8, pointHitRadius: 22, pointBackgroundColor: PALETTE.amber, borderWidth: 2.5 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { mode: 'index', intersect: false, callbacks: { label: ctx => fmtRupiah(ctx.parsed.y) } } },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderFOByKodeChart(fo, kodeFilter) {
  let datasets;
  if (kodeFilter === 'semua') {
    datasets = fo.byKode.map((k, idx) => ({
      label: k.kode, data: k.monthly.map(m => m.sales),
      borderColor: [PALETTE.terra, PALETTE.sage, PALETTE.amber, PALETTE.slate, PALETTE.red][idx % 5],
      backgroundColor: 'transparent', tension: 0.3, pointRadius: 4, pointHoverRadius: 7, pointHitRadius: 18, borderWidth: 2,
    }));
  } else {
    const k = fo.byKode.find(x => x.kode === kodeFilter);
    datasets = [{ label: k.kode, data: k.monthly.map(m => m.sales), borderColor: PALETTE.terra, backgroundColor: 'rgba(61,74,99,0.12)', fill: true, tension: 0.35, pointRadius: 5, pointHoverRadius: 8, pointHitRadius: 22, borderWidth: 2.5 }];
  }

  makeChart('chartFOByKode', {
    type: 'line',
    data: { labels: MONTH_NAMES_SHORT_ID, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        tooltip: { mode: 'index', intersect: false, callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtRupiah(ctx.parsed.y)}` } },
      },
      scales: { y: { ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
}

function renderFOByCompanyChart(fo) {
  const coTotal = fo.byCompany.MKI.sales + fo.byCompany.CFN.sales;
  const coPct = {
    MKI: coTotal > 0 ? (fo.byCompany.MKI.sales / coTotal) * 100 : 0,
    CFN: coTotal > 0 ? (fo.byCompany.CFN.sales / coTotal) * 100 : 0,
  };
  makeChart('chartFOByCompany', {
    type: 'doughnut',
    data: { labels: ['MKI', 'CFN'], datasets: [{ data: [fo.byCompany.MKI.sales, fo.byCompany.CFN.sales], backgroundColor: [COMPANY_COLORS.MKI, COMPANY_COLORS.CFN], borderWidth: 0 }] },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '60%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            generateLabels: chart => chart.data.labels.map((label, i) => ({
              text: `${label}: ${fmtPct(coPct[label])}`,
              fillStyle: chart.data.datasets[0].backgroundColor[i],
              strokeStyle: chart.data.datasets[0].backgroundColor[i],
              index: i,
            })),
          },
        },
        tooltip: { callbacks: { label: ctx => `${ctx.label}: ${fmtRupiah(ctx.parsed)} (${fmtPct(coPct[ctx.label])})` } },
      },
    },
  });
}

function renderFOSummaryTable(fo, grandTotalSales) {
  document.getElementById('tblFOByKode').innerHTML = `
    <thead><tr><th>Kode Barang</th><th>Total Sales</th><th>Total Quantity</th><th>Kontribusi by Total Sales</th></tr></thead>
    <tbody>${fo.byKode.map(k => `<tr><td>${escapeHtml(k.kode)}</td><td>${fmtRupiah(k.sales)}</td><td>${fmtNum(k.qty)}</td><td>${fmtPct(grandTotalSales > 0 ? (k.sales / grandTotalSales) * 100 : 0)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td>${fmtRupiah(fo.totalSales)}</td><td>${fmtNum(fo.totalQty)}</td><td>${fmtPct(grandTotalSales > 0 ? (fo.totalSales / grandTotalSales) * 100 : 0)}</td></tr></tfoot>
  `;
}

function renderFOSalesMatrixTable(fo) {
  // Sama seperti renderFOQtyMatrixTable, tapi sel-nya nilai Sales (Rupiah)
  // bukan Quantity. Baris = kode barang, kolom = bulan.
  const monthHeaders = MONTH_NAMES_SHORT_ID.map(m => `<th>${m}</th>`).join('');
  const rows = fo.byKode.map(k => {
    const cells = k.monthly.map(mo => `<td>${mo.sales > 0 ? fmtRupiah(mo.sales) : '&ndash;'}</td>`).join('');
    return `<tr><td>${escapeHtml(k.kode)}</td>${cells}<td><strong>${fmtRupiah(k.sales)}</strong></td></tr>`;
  }).join('');

  const totalPerBulan = MONTH_NAMES_ID.map((_, idx) => sum(fo.byKode, k => k.monthly[idx].sales));
  const totalCells = totalPerBulan.map(s => `<td>${s > 0 ? fmtRupiah(s) : '&ndash;'}</td>`).join('');

  document.getElementById('tblFOSalesMatrix').innerHTML = `
    <thead><tr><th>Kode Barang</th>${monthHeaders}<th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>Total</td>${totalCells}<td><strong>${fmtRupiah(fo.totalSales)}</strong></td></tr></tfoot>
  `;
}

function renderFOQtyMatrixTable(fo) {
  // fo.byKode[].monthly sudah terurut monthIdx 0-11 (Jan-Des). Tabel ini
  // menampilkan matriks: baris = kode barang, kolom = bulan, sel = quantity.
  const monthHeaders = MONTH_NAMES_SHORT_ID.map(m => `<th>${m}</th>`).join('');
  const rows = fo.byKode.map(k => {
    const cells = k.monthly.map(mo => `<td>${mo.qty > 0 ? fmtNum(mo.qty) : '&ndash;'}</td>`).join('');
    return `<tr><td>${escapeHtml(k.kode)}</td>${cells}<td><strong>${fmtNum(k.qty)}</strong></td></tr>`;
  }).join('');

  // Baris total per bulan (jumlah seluruh kode barang untuk bulan tersebut)
  const totalPerBulan = MONTH_NAMES_ID.map((_, idx) => sum(fo.byKode, k => k.monthly[idx].qty));
  const totalCells = totalPerBulan.map(q => `<td>${q > 0 ? fmtNum(q) : '&ndash;'}</td>`).join('');

  document.getElementById('tblFOQtyMatrix').innerHTML = `
    <thead><tr><th>Kode Barang</th>${monthHeaders}<th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>Total</td>${totalCells}<td><strong>${fmtNum(fo.totalQty)}</strong></td></tr></tfoot>
  `;
}

/* ==========================================================================
   SECTION 05 — RETURN & COMPLAINT
   Sumber: sheet FORM RETUR (Return) + logbook complaint (ringkasan anonim).
   ========================================================================== */
const RC_PAGE_SIZE = 10;
let rcReturState = { search: '', page: 1 };

function rcBreakdownTable(rows, labelHead, withValue, totalCount, totalValue) {
  if (!rows.length) return '<p class="panel-note">Belum ada data.</p>';
  // Persentase dihitung terhadap TOTAL seluruh data (bukan hanya baris yang tampil, mis. Top 10).
  const tc = totalCount > 0 ? totalCount : sum(rows, r => r.count);
  const pc = r => fmtPct(tc > 0 ? (r.count / tc) * 100 : 0);
  return `<table class="data-table data-table-compact">
    <thead><tr><th>${labelHead}</th><th>Jumlah</th><th>%</th>${withValue ? '<th>Nilai</th>' : ''}</tr></thead>
    <tbody>${rows.map(r => `<tr><td>${escapeHtml(r.label)}</td><td>${fmtNum(r.count)}</td><td>${pc(r)}</td>${withValue ? `<td>${fmtRupiah(r.value)}</td>` : ''}</tr>`).join('')}</tbody>
  </table>`;
}

function renderReturnComplaintSection(m) {
  const rc = m.returnComplaint;
  const rt = rc.retur, cp = rc.complaint;

  const complaintNote = cp.available
    ? (cp.totalCount === 0 ? `<p class="panel-note">Belum ada complaint tercatat pada tahun ${CURRENT_YEAR}.</p>` : '')
    : `<div class="info-box" style="margin-bottom:16px;">Data logbook complaint belum bisa dibaca. Endpoint ringkasan di Apps Script belum dipasang atau sedang tidak bisa diakses.</div>`;

  const html = `
    <div class="section-head">
      <div class="eyebrow">05 &mdash; Return &amp; Complaint</div>
      <h2>Return &amp; Complaint ${CURRENT_YEAR}</h2>
      <p class="lede">Return bersumber dari sheet FORM RETUR. Complaint bersumber dari logbook complaint cabang (ringkasan tanpa nama dan kontak pelanggan).</p>
    </div>

    <h3 class="rc-sub">Return</h3>
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card"><div class="kpi-label">Total Baris Return</div><div class="kpi-value">${fmtNum(rt.totalCount)}</div><div class="kpi-sub">${fmtNum(rt.invoiceUnik)} invoice &middot; ${fmtNum(rt.customerUnik)} customer</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Quantity Return</div><div class="kpi-value">${fmtNum(rt.totalQty)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Nilai Return</div><div class="kpi-value kpi-value-rupiah">${fmtRupiah(rt.totalAmount)}</div></div>
      <div class="kpi-card kpi-card-accent"><div class="kpi-label">Return / Sales</div><div class="kpi-value">${fmtPct(rt.ratioToSales)}</div><div class="kpi-sub">Nilai return &divide; total sales ${CURRENT_YEAR}</div></div>
    </div>

    <div class="panel">
      <h3>Nilai Return per Bulan</h3>
      <div class="chart-wrap"><canvas id="chartReturBulan"></canvas></div>
    </div>

    <div class="rc-grid">
      <div class="panel"><h3>Return per Alasan</h3>${rcBreakdownTable(rt.byAlasan, 'Alasan Retur', true, rt.totalCount, rt.totalAmount)}</div>
      <div class="panel"><h3>Return per Company</h3>${rcBreakdownTable(rt.byCompany, 'Company', true, rt.totalCount, rt.totalAmount)}</div>
      <div class="panel"><h3>Return per Kode Barang (Top 10)</h3>${rcBreakdownTable(rt.byKodeBarang, 'Kode Barang', true, rt.totalCount, rt.totalAmount)}</div>
    </div>

    <div class="panel">
      <h3>Rincian Return</h3>
      <div class="panel-head daily-perf-controls">
        <div class="filter-field filter-field-grow">
          <label for="rcReturSearch">Cari Customer / Kode Pelanggan / No Invoice</label>
          <input type="text" id="rcReturSearch" class="text-input" placeholder="Ketik nama customer, kode pelanggan, atau no invoice&hellip;" />
        </div>
      </div>
      <p class="panel-note" id="rcReturCount"></p>
      <div class="table-scroll">
        <table class="data-table data-table-compact" id="rcReturTable">
          <thead><tr>
            <th>Order Date</th><th>No Invoice</th><th>Kode Pelanggan</th><th>Customer</th><th>Kode Barang</th>
            <th>Qty</th><th>Amount</th><th>Payment</th><th>Company</th><th>Alasan Retur</th><th>Lokasi</th><th>Tgl Terima Retur</th>
          </tr></thead>
          <tbody></tbody>
        </table>
      </div>
      <div class="pagination" id="rcReturPagination"></div>
    </div>

    <h3 class="rc-sub" style="margin-top:36px;">Complaint</h3>
    ${complaintNote}
    <div class="kpi-grid kpi-grid-4">
      <div class="kpi-card"><div class="kpi-label">Total Complaint</div><div class="kpi-value">${fmtNum(cp.totalCount)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Belum Selesai</div><div class="kpi-value">${fmtNum(cp.belumSelesai)}</div><div class="kpi-sub">Status selain Selesai / Ditolak</div></div>
      <div class="kpi-card"><div class="kpi-label">Selesai</div><div class="kpi-value">${fmtNum(cp.selesai)}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Roll Terkait</div><div class="kpi-value">${fmtNum(cp.totalRoll)}</div></div>
    </div>

    <div class="panel">
      <h3>Complaint per Bulan</h3>
      <div class="chart-wrap"><canvas id="chartComplaintBulan"></canvas></div>
    </div>

    <div class="rc-grid">
      <div class="panel"><h3>Complaint per Status</h3>${rcBreakdownTable(cp.byStatus, 'Status', false, cp.totalCount)}</div>
      <div class="panel"><h3>Keputusan / Tindak Lanjut</h3>${rcBreakdownTable(cp.byKeputusan, 'Keputusan', false, cp.totalCount)}</div>
      <div class="panel"><h3>Bentuk Kerusakan</h3>${rcBreakdownTable(cp.byBentuk, 'Bentuk Kerusakan', false, cp.totalCount)}</div>
      <div class="panel"><h3>Complaint per Kode Barang (Top 10)</h3>${rcBreakdownTable(cp.byKodeBarang, 'Kode Barang', false, cp.totalCount)}</div>
    </div>
  `;
  document.getElementById('s12').innerHTML = html;

  makeChart('chartReturBulan', {
    type: 'bar',
    data: {
      labels: rt.monthly.map(x => x.label),
      datasets: [{ label: 'Nilai Return', data: rt.monthly.map(x => x.amount), backgroundColor: PALETTE.terraLight, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `Nilai Return: ${fmtRupiah(ctx.parsed.y)} (${fmtNum(rt.monthly[ctx.dataIndex].count)} baris)` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => fmtRupiahShort(v) }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });
  makeChart('chartComplaintBulan', {
    type: 'bar',
    data: {
      labels: cp.monthly.map(x => x.label),
      datasets: [{ label: 'Jumlah Complaint', data: cp.monthly.map(x => x.count), backgroundColor: PALETTE.amberLight, borderRadius: 4 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: 'rgba(70,60,75,0.10)' } }, x: { grid: { display: false } } },
    },
  });

  const renderReturTable = () => {
    const state = rcReturState;
    const q = state.search.trim().toUpperCase();
    let rows = rt.items;
    if (q) rows = rows.filter(r => r.customer.includes(q) || r.kodePelanggan.toUpperCase().includes(q) || r.noInvoice.toUpperCase().includes(q));
    rows = [...rows].sort((a, b) => (a.tanggal?.getTime() || 0) - (b.tanggal?.getTime() || 0));
    const totalRows = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / RC_PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const startIdx = (state.page - 1) * RC_PAGE_SIZE;
    const shown = rows.slice(startIdx, startIdx + RC_PAGE_SIZE);

    document.getElementById('rcReturCount').innerHTML = `Menampilkan <strong>${dpRangeLabel(totalRows, startIdx, shown.length)}</strong> baris return.`;
    document.querySelector('#rcReturTable tbody').innerHTML = shown.length
      ? shown.map(r => `
        <tr>
          <td>${r.orderDate ? fmtDateShort(r.orderDate) : '-'}</td>
          <td>${escapeHtml(r.noInvoice)}</td>
          <td>${escapeHtml(r.kodePelanggan)}</td>
          <td>${escapeHtml(r.customer)}</td>
          <td>${escapeHtml(r.kodeBarang)}</td>
          <td>${fmtNum(r.qty)}</td>
          <td>${fmtRupiah(r.amount)}</td>
          <td>${escapeHtml(r.payment)}</td>
          <td>${escapeHtml(r.company)}</td>
          <td>${escapeHtml(r.alasan)}</td>
          <td>${escapeHtml(r.lokasi)}</td>
          <td>${r.tglTerima ? fmtDateShort(r.tglTerima) : '-'}</td>
        </tr>`).join('')
      : `<tr><td colspan="12" class="empty-row">Belum ada data return.</td></tr>`;
    renderDpPagination('rcReturPagination', state, totalPages, renderReturTable);
  };
  renderReturTable();
  document.getElementById('rcReturSearch').addEventListener('input', (e) => {
    rcReturState.search = e.target.value; rcReturState.page = 1; renderReturTable();
  });
}

/* ==========================================================================
   ORKESTRASI RENDER — Memanggil seluruh render section secara berurutan
   ========================================================================== */
// Peta section id -> fungsi render-nya. Dipakai untuk render "malas" (lazy):
// section HANYA benar-benar dirender (bangun HTML + bikin chart) begitu
// pertama kali dibuka usernya, bukan semua sekaligus saat load — supaya buka
// dashboard, refresh, dan pindah-pindah section terasa jauh lebih ringan.
const SECTION_RENDER_MAP = {
  s0: renderDailyPerformanceSection,
  s1: renderSalesSection,
  s2: renderRevenueSection,
  s3: renderRatioSection,
  s12: renderReturnComplaintSection,
  s4: renderZonaSection,
  s5: renderTopProductsSection,
  s6: renderStockSection,
  s7: renderDeliverySection,
  s8: renderARSection,
  s9: renderCustFreqSection,
  s10: renderFiberOpticSection,
  s11: renderKpiPersonelSection,
};
let renderedSectionIds = new Set(); // section yang sudah pernah benar-benar dirender
let latestMetrics = null;

function renderDashboard(metrics) {
  applyChartDefaults();
  latestMetrics = metrics;

  document.getElementById('lastUpdated').textContent = metrics.generatedAt.toLocaleString('id-ID', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  if (renderedSectionIds.size === 0) {
    // Load pertama kali: cukup render Section 01 (Daily Performance, tampilan
    // default setelah cover) supaya dashboard langsung terasa siap. Section
    // lainnya baru dirender saat pertama kali dibuka (lihat ensureSectionRendered).
    safeRenderSection('s0', metrics);
    renderedSectionIds.add('s0');
  } else {
    // Update data (auto-refresh): render ulang HANYA section yang memang
    // sudah pernah dibuka user, supaya datanya tetap ter-update — section
    // yang belum pernah dibuka akan otomatis dapat data terbaru saat nanti
    // pertama kali dibuka (ensureSectionRendered selalu pakai latestMetrics).
    renderedSectionIds.forEach(id => { safeRenderSection(id, metrics); });
  }

  wrapTablesForMobileScroll();

  document.getElementById('loadingOverlay').classList.add('hidden');
  document.getElementById('mainContent').classList.add('visible');
}

// Membungkus pemanggilan render tiap section dengan try/catch — kalau SATU
// section error, section lain tetap bisa dibuka/dinavigasi seperti biasa
// (sebelumnya, error di satu section bisa bikin navigasi ke section
// manapun ikut macet karena error tsb menghentikan showSlide()).
function safeRenderSection(sectionId, metrics) {
  try {
    SECTION_RENDER_MAP[sectionId](metrics);
  } catch (err) {
    console.error(`Gagal merender section ${sectionId}:`, err);
    const container = document.getElementById(sectionId);
    if (container) {
      container.innerHTML = `
        <div class="section-head">
          <div class="eyebrow">Terjadi Kesalahan</div>
          <h2>Section Ini Gagal Dimuat</h2>
          <p class="lede">${escapeHtml(err.message || 'Kesalahan tidak diketahui.')}</p>
          <p class="lede">Coba muat ulang halaman. Kalau masih terjadi, laporkan ke pengembang dashboard.</p>
        </div>`;
    }
  }
}

// Dipanggil dari index.html setiap kali user pindah ke section tertentu.
// Kalau section itu belum pernah dirender, render sekarang (pakai data
// terbaru yang sudah ada); kalau sudah pernah, tidak melakukan apa-apa
// (hindari kerja render ulang yang tidak perlu).
function ensureSectionRendered(sectionId) {
  if (!sectionId || renderedSectionIds.has(sectionId) || !SECTION_RENDER_MAP[sectionId] || !latestMetrics) return;
  safeRenderSection(sectionId, latestMetrics);
  renderedSectionIds.add(sectionId);
  wrapTablesForMobileScroll();
}
window.ensureSectionRendered = ensureSectionRendered;

// Membungkus setiap <table class="data-table"> yang belum punya wrapper
// scroll (.table-scroll) dengan div pembungkus baru, agar di layar mobile
// tabel bisa digeser horizontal tanpa kolomnya menyempit/wrap. Dipanggil
// sekali setelah seluruh section selesai dirender.
function wrapTablesForMobileScroll() {
  document.querySelectorAll('table.data-table').forEach(table => {
    if (table.closest('.table-scroll') || table.closest('.data-table-scroll-wrap')) return;
    const wrap = document.createElement('div');
    wrap.className = 'data-table-scroll-wrap';
    table.parentNode.insertBefore(wrap, table);
    wrap.appendChild(table);
  });
}

function renderErrorPanel(errors) {
  const panel = document.getElementById('errorPanel');
  if (!errors || errors.length === 0) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  panel.innerHTML = `
    <div class="error-box">
      <strong>Beberapa data gagal dimuat dari Google Sheets:</strong>
      <ul>${errors.map(e => `<li>${escapeHtml(e.sheetName)}: ${escapeHtml(e.message)}</li>`).join('')}</ul>
      <p>Dashboard tetap menampilkan data yang berhasil dimuat. Coba muat ulang halaman, atau periksa apakah sheet sudah dibagikan secara publik.</p>
    </div>
  `;
}
