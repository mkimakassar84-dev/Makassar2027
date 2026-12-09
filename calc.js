/* ==========================================================================
   CALC — Logika perhitungan & transformasi data menjadi metrik siap-tampil.
   Semua fungsi di sini murni (pure function): menerima data mentah,
   mengembalikan struktur metrik. Tidak ada manipulasi DOM di sini.
   ========================================================================== */

const TODAY = new Date();
const CURRENT_YEAR = 2027;
const MONTH_NAMES_ID = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const MONTH_NAMES_SHORT_ID = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
const QUARTER_OF_MONTH = [1,1,1,2,2,2,3,3,3,4,4,4];
const FO_1CORE_CODES = ['KSFO028','KSFO108','KSFO132','KSFO113','KSFO128'];

// -------------------- Helper konversi tipe --------------------
function toNumber(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  const cleaned = String(v).replace(/[^0-9\-,.]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function toStr(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function monthKey(date) {
  if (!date) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function monthIndexFromKey(key) {
  return parseInt(key.split('-')[1], 10) - 1;
}

// -------------------- Formatter tampilan --------------------
// Rupiah selalu ditulis penuh, tidak disingkat (sesuai permintaan).
function fmtRupiah(n, opts = {}) {
  const neg = n < 0;
  const abs = Math.round(Math.abs(n));
  const str = abs.toLocaleString('id-ID');
  return `${neg ? '-' : ''}Rp${str}`;
}

function fmtNum(n) {
  return Math.round(n).toLocaleString('id-ID');
}

function fmtPct(n, digits = 1) {
  if (!isFinite(n)) return '0%';
  return `${n.toFixed(digits)}%`;
}

function fmtDate(d) {
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtDateShort(d) {
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

function toIsoLocal(d) {
  if (!d) return '';
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

function isSameLocalDay(d, ref = TODAY) {
  if (!d) return false;
  return toIsoLocal(d) === toIsoLocal(ref);
}

// -------------------- Helper agregasi --------------------
function sum(arr, fn) {
  return arr.reduce((acc, item) => acc + (fn ? fn(item) : item), 0);
}

function groupBy(arr, keyFn) {
  const map = new Map();
  arr.forEach(item => {
    const k = keyFn(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  });
  return map;
}

function uniqueCount(arr, keyFn) {
  const set = new Set();
  arr.forEach(item => {
    const k = keyFn(item);
    if (k !== null && k !== undefined && k !== '') set.add(k);
  });
  return set.size;
}

function growthPct(curr, prev) {
  if (prev === 0) return curr === 0 ? 0 : 100;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

// Palet warna konsisten untuk seluruh chart.
// ATURAN: merah = MKI, biru = CFN (lihat COMPANY_COLORS). Warna lain (graphite, teal, amber)
// dipakai untuk data gabungan agar tidak tertukar dengan MKI/CFN.
const COMPANY_COLORS = { MKI: '#d11920', CFN: '#2f6fe0' };
const PALETTE = {
  sage: '#1f9d8a',
  sageLight: '#8fd3c7',
  terra: '#3d4a63',
  terraLight: '#a9b3c6',
  amber: '#e0a030',
  amberLight: '#f0cd82',
  slate: '#6b7787',
  slateLight: '#a3aebb',
  ink: '#1d2230',
  cream: '#f3f5f9',
  red: '#d64550',
  yellow: '#d9a22b',
  green: '#1fa971',
};

/* ==========================================================================
   NORMALISASI DATA TRANSAKSI (Grand Data 2027)
   ========================================================================== */
function normalizeGrandData(rows) {
  return rows.map(r => ({
    orderDate: toDate(r['Order Date']),
    noInvoice: toStr(r['No Invoice']),
    payment: toStr(r['Payment']),
    kodePelanggan: toStr(r['Kode Pelanggan']),
    customer: toStr(r['Customer']).toUpperCase(),
    kodeBarang: toStr(r['Kode Barang']).toUpperCase(),
    qty: toNumber(r['Quantity']),
    amount: toNumber(r['Amount']),
    statusKirim: toStr(r['Status']), // Same Day / Cut Off
    company: toStr(r['Company']).toUpperCase(),
    koli: toNumber(r['Koli']),
    stage: toStr(r['Stage']),
    statusEkspedisi: toStr(r['Status (Ekspedisi)']) || toStr(r['Status (Ekspedisi)  ']),
    lokasi: toStr(r['Lokasi']).toUpperCase(),
    tglTerkirim: toDate(r['Tanggal Terkirim']),
    // Baris retur (No Invoice berprefix "R-") tercatat dengan Amount/Quantity
    // negatif di sheet. Baris ini TETAP DIIKUTSERTAKAN dalam perhitungan
    // (bukan dibuang) karena retur memang harus mengurangi total sales —
    // inilah cara nilai dashboard bisa cocok dengan total di Sales SUM.
    isRetur: /^R[-\/]/i.test(toStr(r['No Invoice'])) || toNumber(r['Amount']) < 0,
  })).filter(t => t.orderDate);
}

function filterYear(transactions, year) {
  return transactions.filter(t => t.orderDate && t.orderDate.getFullYear() === year);
}

/* ==========================================================================
   POIN 1 & 2 — TREN SALES & REVENUE BULANAN/KUARTAL/SEMESTER
   ========================================================================== */
function buildPeriodTrend(transactions, valueFn) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const monthly = {};
  for (let m = 0; m < 12; m++) {
    const key = `${CURRENT_YEAR}-${String(m + 1).padStart(2, '0')}`;
    monthly[key] = { key, monthIdx: m, label: MONTH_NAMES_ID[m], value: 0, qty: 0, count: 0 };
  }
  tx2027.forEach(t => {
    const key = monthKey(t.orderDate);
    if (monthly[key]) {
      monthly[key].value += valueFn(t);
      monthly[key].qty += t.qty;
      monthly[key].count += 1;
    }
  });
  const monthsArr = Object.values(monthly);

  const quarters = [1,2,3,4].map(q => {
    const ms = monthsArr.filter(m => QUARTER_OF_MONTH[m.monthIdx] === q);
    return { quarter: q, label: `Kuartal ${q}`, value: sum(ms, m => m.value), qty: sum(ms, m => m.qty), count: sum(ms, m => m.count) };
  });

  const semesters = [1,2].map(s => {
    const ms = monthsArr.filter(m => (s === 1 ? m.monthIdx < 6 : m.monthIdx >= 6));
    return { semester: s, label: `Semester ${s === 1 ? 'I' : 'II'}`, value: sum(ms, m => m.value), qty: sum(ms, m => m.qty), count: sum(ms, m => m.count) };
  });

  return { monthly: monthsArr, quarters, semesters, total: sum(monthsArr, m => m.value), totalQty: sum(monthsArr, m => m.qty) };
}

/* ==========================================================================
   POIN 1 — ANALISIS INVOICE UNIK & CUSTOMER UNIK (Grand Data 2027, s/d hari ini)
   ========================================================================== */
function buildInvoiceCustomerSummary(transactions) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const totalInvoiceUnik = uniqueCount(tx2027, t => t.noInvoice);
  const totalCustomerUnik = uniqueCount(tx2027, t => t.customer);
  const totalSales = sum(tx2027, t => t.amount);
  const totalQty = sum(tx2027, t => t.qty);

  const byCompany = {};
  ['MKI', 'CFN'].forEach(co => {
    const txCo = tx2027.filter(t => t.company === co);
    byCompany[co] = {
      invoiceUnik: uniqueCount(txCo, t => t.noInvoice),
      customerUnik: uniqueCount(txCo, t => t.customer),
      sales: sum(txCo, t => t.amount),
      qty: sum(txCo, t => t.qty),
    };
  });

  return { totalInvoiceUnik, totalCustomerUnik, totalSales, totalQty, byCompany, asOf: TODAY };
}

/* ==========================================================================
   POIN 1 & 2 — KOMPARASI 2026 vs 2027 (dari sheet Sales SUM, kolom AS-BB)
   ========================================================================== */
function buildYoyComparison(salesSumPrevRows, salesTrend, revTrend, salesSum2027Rows) {
  // 2027 dihitung langsung dari data (Grand Data 2027 & Rev SUM 2027).
  // 2026 (tahun pembanding) diambil dari ringkasan Sales SUM sheet 2026,
  // kolom AS-BB: AV/AX = Rev, AZ/BB = Sales. Index 0-based.
  // Layout Sales SUM sheet 2027: AM/AN = target (idx 38/39, "January"), AO/AP = Rev 2026 (40/41, "January 2026"),
  // AQ/AR = Rev 2027 (42/43), AS/AT = Sales 2026 (44/45), AU/AV = Sales 2027 (46/47).
  const MONTH_NAMES_EN = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const findRow = (rows, col, name) => (rows || []).find(r => r.__row && toStr(r.__row[col]).trim().toLowerCase().startsWith(name.toLowerCase()));
  const allRows = (salesSum2027Rows && salesSum2027Rows.length) ? salesSum2027Rows : (salesSumPrevRows || []);

  const months = [];
  for (let m = 0; m < 12; m++) {
    const tg = findRow(allRows, 38, MONTH_NAMES_EN[m]);
    const r26 = findRow(allRows, 40, MONTH_NAMES_EN[m] + ' 2026');
    const s26 = findRow(allRows, 44, MONTH_NAMES_EN[m] + ' 2026');
    months.push({
      monthIdx: m,
      label: MONTH_NAMES_ID[m],
      targetSalesRevenue: tg ? toNumber(tg.__row[39]) : 0,
      rev2026: r26 ? toNumber(r26.__row[41]) : 0,
      sales2026: s26 ? toNumber(s26.__row[45]) : 0,
      rev2027: (revTrend.monthly[m] || {}).value || 0,
      sales2027: (salesTrend.monthly[m] || {}).value || 0,
    });
  }

  const totalSales2026 = sum(months, m => m.sales2026);
  const totalSales2027 = sum(months, m => m.sales2027);
  const totalRev2026 = sum(months, m => m.rev2026);
  const totalRev2027 = sum(months, m => m.rev2027);
  const totalTarget = sum(months, m => m.targetSalesRevenue);

  const quarters = [1,2,3,4].map(q => {
    const ms = months.filter(m => QUARTER_OF_MONTH[m.monthIdx] === q);
    return {
      quarter: q, label: `Kuartal ${q}`,
      sales2026: sum(ms, m => m.sales2026), sales2027: sum(ms, m => m.sales2027),
      rev2026: sum(ms, m => m.rev2026), rev2027: sum(ms, m => m.rev2027),
      target: sum(ms, m => m.targetSalesRevenue),
    };
  });

  const semesters = [1,2].map(s => {
    const ms = months.filter(m => (s === 1 ? m.monthIdx < 6 : m.monthIdx >= 6));
    return {
      semester: s, label: `Semester ${s === 1 ? 'I' : 'II'}`,
      sales2026: sum(ms, m => m.sales2026), sales2027: sum(ms, m => m.sales2027),
      rev2026: sum(ms, m => m.rev2026), rev2027: sum(ms, m => m.rev2027),
      target: sum(ms, m => m.targetSalesRevenue),
    };
  });

  return {
    months, quarters, semesters,
    totalSales2026, totalSales2027, totalRev2026, totalRev2027, totalTarget,
    growthSales: growthPct(totalSales2027, totalSales2026),
    growthRev: growthPct(totalRev2027, totalRev2026),
    achievementSales: totalTarget > 0 ? (totalSales2027 / totalTarget) * 100 : 0,
    achievementRev: totalTarget > 0 ? (totalRev2027 / totalTarget) * 100 : 0,
  };
}

/* ==========================================================================
   POIN 3 — RASIO SALES TO REVENUE (per bulan, kuartal, semester)
   Sales: Grand Data 2027 (Amount). Revenue: Rev SUM (Pelunasan).
   ========================================================================== */
function buildSalesToRevenueRatio(salesTrendMonthly, revTrendMonthly) {
  const monthly = salesTrendMonthly.map(s => {
    const r = revTrendMonthly.find(x => x.monthIdx === s.monthIdx) || { value: 0 };
    const ratio = s.value > 0 ? (r.value / s.value) * 100 : 0;
    return { monthIdx: s.monthIdx, label: s.label, sales: s.value, revenue: r.value, ratio };
  });

  const quarters = [1,2,3,4].map(q => {
    const ms = monthly.filter(m => QUARTER_OF_MONTH[m.monthIdx] === q);
    const sales = sum(ms, m => m.sales), revenue = sum(ms, m => m.revenue);
    return { quarter: q, label: `Kuartal ${q}`, sales, revenue, ratio: sales > 0 ? (revenue / sales) * 100 : 0 };
  });

  const semesters = [1,2].map(s => {
    const ms = monthly.filter(m => (s === 1 ? m.monthIdx < 6 : m.monthIdx >= 6));
    const sales = sum(ms, m => m.sales), revenue = sum(ms, m => m.revenue);
    return { semester: s, label: `Semester ${s === 1 ? 'I' : 'II'}`, sales, revenue, ratio: sales > 0 ? (revenue / sales) * 100 : 0 };
  });

  const totalSales = sum(monthly, m => m.sales);
  const totalRevenue = sum(monthly, m => m.revenue);

  return { monthly, quarters, semesters, totalSales, totalRevenue, totalRatio: totalSales > 0 ? (totalRevenue / totalSales) * 100 : 0 };
}

/* ==========================================================================
   POIN 4 — ZONA WILAYAH KABUPATEN/KOTA (dari KPI MONITORING kolom M-Z)
   Definisi zona berdasarkan total invoice unik 2027 (kolom Z / Total):
   Merah: 0-20 | Kuning: 20-50 | Hijau: >50
   ========================================================================== */
function zoneOf(totalInvoice) {
  if (totalInvoice > 50) return 'hijau';
  if (totalInvoice >= 20) return 'kuning';
  return 'merah';
}

/* ==========================================================================
   PETA INDONESIA — mapping nama Kabupaten/Kota (dari sheet KPI Monitoring) ke
   kode provinsi ISO 3166-2:ID (dipakai peta SVG dari simplemaps.com). Dipakai
   untuk Section 05 "Distribusi Zona Wilayah" — mewarnai tiap provinsi sesuai
   agregat zona (hijau/kuning/merah) dari kabupaten/kota di dalamnya.
   ========================================================================== */
const WILAYAH_TO_PROVINCE = {
  // Sulawesi Selatan
  'MAKASSAR':'IDSN','BONE':'IDSN','SIDRAP':'IDSN','GOWA':'IDSN','PALOPO':'IDSN','BULUKUMBA':'IDSN',
  'JENEPONTO':'IDSN','SENGKANG':'IDSN','BELOPA':'IDSN','PANGKEP':'IDSN','ENREKANG':'IDSN','PINRANG':'IDSN',
  'BARRU':'IDSN','SOPPENG':'IDSN','TAKALAR':'IDSN','MALILI':'IDSN','SINJAI':'IDSN','PARE-PARE':'IDSN',
  'LUWU TIMUR':'IDSN','MANGKUTANA':'IDSN','MASAMBA':'IDSN','LUWU':'IDSN','BANTAENG':'IDSN','SUKAMAJU':'IDSN',
  'LUWU UTARA':'IDSN','MAROS':'IDSN','SOROWAKO':'IDSN','BONE-BONE':'IDSN','WAJO':'IDSN','WAWONDULA':'IDSN',
  'SELAYAR':'IDSN','TORAJA':'IDSN','LAROMPONG':'IDSN','SIWA':'IDSN','TOMONI':'IDSN','WASUPONDA':'IDSN',
  'TANAMONI':'IDSN','WOWONDULA':'IDSN','WALENRANG':'IDSN','RANTEPAO':'IDSN','BELAWA WAJO':'IDSN',
  'BAEBUNTA':'IDSN','LAPAI':'IDSN','TOWUTI':'IDSN',
  // Sulawesi Tenggara
  'KENDARI':'IDSG','BAU-BAU':'IDSG','KOLAKA':'IDSG','KONAWE':'IDSG','MUNA':'IDSG','KOLAKA UTARA':'IDSG',
  'BOMBANA':'IDSG','RAHA':'IDSG','BUTON':'IDSG','LASUSUA':'IDSG','KOLAKA TIMUR':'IDSG','UNAHA':'IDSG',
  'BUTON TENGAH':'IDSG','WAKATOBI':'IDSG','BAU BAU':'IDSG',
  // Sulawesi Tengah
  'PALU':'IDST','BANGGAI':'IDST','TOLI-TOLI':'IDST','MOROWALI':'IDST','POSO':'IDST','BETELEME':'IDST',
  'KOLONEDALLE':'IDST','PARIGI':'IDST','LUWUK BANGGAI':'IDST','BURIKO':'IDST','MOROWALI UTARA':'IDST',
  'TENTENA':'IDST','LUMBEWE':'IDST','BUNGKU':'IDST','PARIGI MOUTONG':'IDST','DONGGALA':'IDST',
  'TOJO UNA-UNA':'IDST','SIGI':'IDST','PENDOLO':'IDST','TARAELU':'IDST','LAMBARESE':'IDST','BUOL':'IDST',
  // Sulawesi Barat
  'MAJENE':'IDSR','PASANGKAYU':'IDSR','MAMUJU':'IDSR','MAMASA':'IDSR','POLEWALI':'IDSR','POLMAN':'IDSR','TOPOYO':'IDSR',
  // Sulawesi Utara
  'MANADO':'IDSA','KOTAMOBAGU':'IDSA','MINAHASA':'IDSA','BOLAANG MONGODOW':'IDSA','KEPULAUAN SANGIHE':'IDSA',
  'SIAU TAGULANDANG BIARO':'IDSA','KEPULAUAN TALAUD':'IDSA','BITUNG':'IDSA','TOMOHON':'IDSA',
  // Gorontalo
  'GORONTALO':'IDGO','BOALEMO':'IDGO','BONE BOLANGO':'IDGO','POHUWATU':'IDGO',
  // Maluku
  'AMBON':'IDMA','MALUKU':'IDMA','SAUMLAKI':'IDMA','BANDA':'IDMA','NAMLEA':'IDMA',
  // Maluku Utara
  'TERNATE':'IDMU','HALMAHERA':'IDMU','MALUKU UTARA':'IDMU',
  // Papua & Papua Barat
  'PAPUA':'IDPA','NABIRE':'IDPA','JAYAPURA':'IDPA','WAMENA':'IDPA',
  'BINTUNI':'IDPB','MANOKWARI':'IDPB',
  // Provinsi lain (kiriman sesekali di luar wilayah utama)
  'JAKARTA':'IDJK','SURABAYA':'IDJI','SAMARINDA':'IDKI','BALIKPAPAN':'IDKI','BERAU':'IDKI','BELITUNG':'IDBB',
};

// Daftar lengkap kabupaten/kota dari sheet Cust Analysis kolom G (KABUPATEN), dikelompokkan per provinsi.
// Papua Barat Daya / Papua Selatan / Tengah / Pegunungan digabung ke peta induknya (IDPB / IDPA) karena peta SVG hanya punya 34 provinsi lama.
Object.assign(WILAYAH_TO_PROVINCE, {
  'BOLAANG MONGONDOW':'IDSA',
  'BOLAANG MONGONDOW SELATAN':'IDSA',
  'BOLAANG MONGONDOW TIMUR':'IDSA',
  'BOLAANG MONGONDOW UTARA':'IDSA',
  'KEPULAUAN SANGIHE':'IDSA',
  'KEPULAUAN SIAU TAGULANDANG BIARO':'IDSA',
  'KEPULAUAN TALAUD':'IDSA',
  'MINAHASA':'IDSA',
  'MINAHASA SELATAN':'IDSA',
  'MINAHASA TENGGARA':'IDSA',
  'MINAHASA UTARA':'IDSA',
  'BITUNG':'IDSA',
  'KOTAMOBAGU':'IDSA',
  'MANADO':'IDSA',
  'TOMOHON':'IDSA',
  'BOALEMO':'IDGO',
  'BONE BOLANGO':'IDGO',
  'GORONTALO':'IDGO',
  'GORONTALO UTARA':'IDGO',
  'POHUWATO':'IDGO',
  'BANGGAI':'IDST',
  'BANGGAI KEPULAUAN':'IDST',
  'BANGGAI LAUT':'IDST',
  'BUOL':'IDST',
  'DONGGALA':'IDST',
  'MOROWALI':'IDST',
  'MOROWALI UTARA':'IDST',
  'PARIGI MOUTONG':'IDST',
  'POSO':'IDST',
  'SIGI':'IDST',
  'TOJO UNA-UNA':'IDST',
  'TOLI-TOLI':'IDST',
  'PALU':'IDST',
  'MAJENE':'IDSR',
  'MAMASA':'IDSR',
  'MAMUJU':'IDSR',
  'MAMUJU TENGAH':'IDSR',
  'PASANGKAYU':'IDSR',
  'POLEWALI MANDAR':'IDSR',
  'BANTAENG':'IDSN',
  'BARRU':'IDSN',
  'BONE':'IDSN',
  'BULUKUMBA':'IDSN',
  'ENREKANG':'IDSN',
  'GOWA':'IDSN',
  'JENEPONTO':'IDSN',
  'KEPULAUAN SELAYAR':'IDSN',
  'LUWU':'IDSN',
  'LUWU TIMUR':'IDSN',
  'LUWU UTARA':'IDSN',
  'MAROS':'IDSN',
  'PANGKEP':'IDSN',
  'PINRANG':'IDSN',
  'SIDRAP':'IDSN',
  'SINJAI':'IDSN',
  'SOPPENG':'IDSN',
  'TAKALAR':'IDSN',
  'TANA TORAJA':'IDSN',
  'TORAJA UTARA':'IDSN',
  'WAJO':'IDSN',
  'MAKASSAR':'IDSN',
  'PALOPO':'IDSN',
  'PARE-PARE':'IDSN',
  'BOMBANA':'IDSG',
  'BUTON':'IDSG',
  'BUTON SELATAN':'IDSG',
  'BUTON TENGAH':'IDSG',
  'BUTON UTARA':'IDSG',
  'KOLAKA':'IDSG',
  'KOLAKA TIMUR':'IDSG',
  'KOLAKA UTARA':'IDSG',
  'KONAWE':'IDSG',
  'KONAWE KEPULAUAN':'IDSG',
  'KONAWE SELATAN':'IDSG',
  'KONAWE UTARA':'IDSG',
  'MUNA':'IDSG',
  'MUNA BARAT':'IDSG',
  'WAKATOBI':'IDSG',
  'BAUBAU':'IDSG',
  'KENDARI':'IDSG',
  'BURU':'IDMA',
  'BURU SELATAN':'IDMA',
  'KEPULAUAN ARU':'IDMA',
  'KEPULAUAN TANIMBAR':'IDMA',
  'MALUKU BARAT DAYA':'IDMA',
  'MALUKU TENGAH':'IDMA',
  'MALUKU TENGGARA':'IDMA',
  'SERAM BAGIAN BARAT':'IDMA',
  'SERAM BAGIAN TIMUR':'IDMA',
  'AMBON':'IDMA',
  'TUAL':'IDMA',
  'HALMAHERA BARAT':'IDMU',
  'HALMAHERA SELATAN':'IDMU',
  'HALMAHERA TENGAH':'IDMU',
  'HALMAHERA TIMUR':'IDMU',
  'HALMAHERA UTARA':'IDMU',
  'KEPULAUAN SULA':'IDMU',
  'PULAU MOROTAI':'IDMU',
  'PULAU TALIABU':'IDMU',
  'TERNATE':'IDMU',
  'TIDORE KEPULAUAN':'IDMU',
  'BIAK NUMFOR':'IDPA',
  'JAYAPURA':'IDPA',
  'KEEROM':'IDPA',
  'KEPULAUAN YAPEN':'IDPA',
  'MAMBERAMO RAYA':'IDPA',
  'SARMI':'IDPA',
  'SUPIORI':'IDPA',
  'WAROPEN':'IDPA',
  'FAKFAK':'IDPB',
  'KAIMANA':'IDPB',
  'MANOKWARI':'IDPB',
  'MANOKWARI SELATAN':'IDPB',
  'PEGUNUNGAN ARFAK':'IDPB',
  'TELUK BINTUNI':'IDPB',
  'TELUK WONDAMA':'IDPB',
  'MAYBRAT':'IDPB',
  'RAJA AMPAT':'IDPB',
  'SORONG':'IDPB',
  'SORONG SELATAN':'IDPB',
  'TAMBRAUW':'IDPB',
  'ASMAT':'IDPA',
  'BOVEN DIGOEL':'IDPA',
  'MAPPI':'IDPA',
  'MERAUKE':'IDPA',
  'DEIYAI':'IDPA',
  'DOGIYAI':'IDPA',
  'INTAN JAYA':'IDPA',
  'MIMIKA':'IDPA',
  'NABIRE':'IDPA',
  'PANIAI':'IDPA',
  'PUNCAK':'IDPA',
  'PUNCAK JAYA':'IDPA',
  'JAYAWIJAYA':'IDPA',
  'LANNY JAYA':'IDPA',
  'MAMBERAMO TENGAH':'IDPA',
  'NDUGA':'IDPA',
  'PEGUNUNGAN BINTANG':'IDPA',
  'TOLIKARA':'IDPA',
  'YAHUKIMO':'IDPA',
  'YALIMO':'IDPA'
});

/**
 * Mengagregasi data zona per Kabupaten/Kota (wilayahData) ke tingkat provinsi
 * untuk ditampilkan di peta Indonesia. Total invoice tiap provinsi = jumlah
 * total invoice seluruh kabupaten/kota yang match, lalu diklasifikasi zona
 * pakai threshold yang SAMA dengan zoneOf() supaya konsisten.
 */
function buildProvinceZones(wilayahData, kabupatenMaster) {
  const byProvince = {};
  // Semua kabupaten di sheet Cust Analysis kolom G ikut dihitung di provinsinya,
  // walau belum ada invoice (total 0) — supaya peta menampilkan seluruh wilayah cakupan.
  const present = new Set(wilayahData.map(w => w.nama));
  const wilayahAll = wilayahData.slice();
  (kabupatenMaster || []).forEach(nama => {
    if (nama && !present.has(nama) && WILAYAH_TO_PROVINCE[nama]) { present.add(nama); wilayahAll.push({ nama, total: 0 }); }
  });
  wilayahAll.forEach(w => {
    const code = WILAYAH_TO_PROVINCE[w.nama];
    if (!code) return;
    if (!byProvince[code]) byProvince[code] = { code, total: 0, wilayahCount: 0, wilayahList: [] };
    byProvince[code].total += w.total;
    byProvince[code].wilayahCount += 1;
    byProvince[code].wilayahList.push({ nama: w.nama, total: w.total });
  });
  Object.values(byProvince).forEach(p => {
    p.zone = zoneOf(p.total);
    p.wilayahList.sort((a, b) => b.total - a.total);
  });
  return byProvince;
}


function buildZonaWilayah(kpiRows, transactions) {
  // PENTING: Google gviz mendeteksi kolom N..Z (Jan..Des, Total) sebagai tipe
  // "number" sehingga label header teks ("Jan", "Feb", dst) tidak pernah
  // muncul sebagai nama kolom object — hanya kolom M (Kabupaten/Kota, tipe
  // string) yang headernya terbaca normal. Karena itu seluruh kolom M..Z
  // diakses berdasarkan index posisi pada __row, bukan nama header.
  // Index 0-based dalam __row: M=12 (nama wilayah), N..Y=13..24 (Jan..Des), Z=25 (Total).
  const NAMA_IDX = 12;
  const MONTH_START_IDX = 13;
  const TOTAL_IDX = 25;

  // Invoice unik per kabupaten per bulan DIHITUNG LANGSUNG dari Grand Data (kolom Lokasi),
  // bukan dari rumus sheet KPI MONITORING — rumus di sheet bisa meleset kalau kolom Grand Data bergeser.
  const invSets = {};
  filterYear(transactions, CURRENT_YEAR).forEach(t => {
    if (t.isRetur || !t.lokasi || !t.noInvoice || !t.orderDate) return;
    const key = toStr(t.lokasi).toUpperCase().trim();
    if (!invSets[key]) invSets[key] = Array.from({ length: 12 }, () => new Set());
    invSets[key][t.orderDate.getMonth()].add(t.noInvoice);
  });
  const names = [];
  kpiRows.forEach(r => { const n = toStr((r.__row || [])[NAMA_IDX]).toUpperCase().trim(); if (n && !names.includes(n)) names.push(n); });
  Object.keys(invSets).forEach(n => { if (!names.includes(n)) names.push(n); });

  const wilayahData = names
    .map(nama => {
      const monthly = MONTH_NAMES_ID.map((label, idx) => ({ monthIdx: idx, label, invoice: invSets[nama] ? invSets[nama][idx].size : 0 }));
      const total = sum(monthly, m => m.invoice);
      return { nama, monthly, total, zone: zoneOf(total) };
    })
    .sort((a, b) => b.total - a.total);

  // Wilayah tanpa pembelanjaan sejak Januari = total invoice 0 sepanjang tahun
  const wilayahTanpaPembelanjaan = wilayahData.filter(w => w.total === 0);
  const wilayahAktif = wilayahData.filter(w => w.total > 0);

  const zoneCounts = {
    hijau: wilayahData.filter(w => w.zone === 'hijau').length,
    kuning: wilayahData.filter(w => w.zone === 'kuning').length,
    merah: wilayahData.filter(w => w.zone === 'merah').length,
  };

  // Coverage area by invoice per bulan: jumlah wilayah yang punya invoice > 0 di bulan tsb
  const coveragePerBulan = MONTH_NAMES_ID.map((label, idx) => ({
    monthIdx: idx, label,
    coverage: wilayahData.filter(w => w.monthly[idx].invoice > 0).length,
    totalInvoice: sum(wilayahData, w => w.monthly[idx].invoice),
  }));

  const coveragePerKuartal = [1,2,3,4].map(q => {
    const monthIdxs = [0,1,2,3,4,5,6,7,8,9,10,11].filter(m => QUARTER_OF_MONTH[m] === q);
    const coverage = wilayahData.filter(w => monthIdxs.some(mi => w.monthly[mi].invoice > 0)).length;
    return { quarter: q, label: `Kuartal ${q}`, coverage, totalInvoice: sum(coveragePerBulan.filter(c => monthIdxs.includes(c.monthIdx)), c => c.totalInvoice) };
  });

  // Sales per wilayah (dari Grand Data 2027, untuk melengkapi "performa wilayah by sales")
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const salesByWilayah = Array.from(groupBy(tx2027, t => t.lokasi).entries())
    .map(([lokasi, items]) => ({ lokasi, sales: sum(items, i => i.amount), invoiceUnik: uniqueCount(items, i => i.noInvoice) }))
    .sort((a, b) => b.sales - a.sales);

  // Ranking customer per wilayah (untuk drill-down "Coverage Area" — customer dengan
  // pembelanjaan terbesar di suatu kabupaten/kota), di-key oleh nama wilayah (huruf besar).
  const customersByWilayah = {};
  Array.from(groupBy(tx2027, t => t.lokasi).entries()).forEach(([lokasi, items]) => {
    if (!lokasi) return;
    const byCustomer = Array.from(groupBy(items, t => t.customer).entries())
      .filter(([customer]) => customer)
      .map(([customer, custItems]) => ({
        customer,
        sales: sum(custItems, i => i.amount),
        qty: sum(custItems, i => i.qty),
        invoiceUnik: uniqueCount(custItems, i => i.noInvoice),
      }))
      .sort((a, b) => b.sales - a.sales);
    customersByWilayah[lokasi] = byCustomer;
  });

  return {
    wilayahData, wilayahAktif, wilayahTanpaPembelanjaan, zoneCounts,
    coveragePerBulan, coveragePerKuartal, salesByWilayah, customersByWilayah,
    totalWilayah: wilayahData.length,
  };
}

/* ==========================================================================
   TARGET INVOICE BULANAN (dari sheet KPI MONITORING, area "MONTHLY KPI
   MEASUREMENT" yang formatnya bukan tabel kolom biasa, melainkan layout
   custom per baris). Diambil berdasarkan POSISI BARIS ABSOLUT di sheet asli
   (bukan nama header), karena area ini adalah blok ringkasan KPI, bukan
   tabel data tabular:
   - Baris 22 kolom B = label bulan aktif (mis. "JUNI"), diisi & diganti
     MANUAL oleh user setiap pergantian bulan — bukan formula otomatis.
   - Baris 32 kolom C = Target Invoice Bulanan (TOTAL INVOICE 1 BULAN),
     nilai tetap yang juga diisi manual oleh user.
   Karena headerRow sheet ini = 1, baris ke-N pada sheet asli berada pada
   index (N - 2) di kpiRows (index 0-based, setelah baris header dibuang).
   Maka baris 22 -> kpiRows[20], baris 32 -> kpiRows[30].
   ========================================================================== */
function buildInvoiceTargetFromKpiSheet(kpiRows) {
  const ROW22_IDX = 20; // baris 22 di sheet -> index 20 di kpiRows
  const ROW32_IDX = 30; // baris 32 di sheet -> index 30 di kpiRows

  const row22 = kpiRows[ROW22_IDX] ? kpiRows[ROW22_IDX].__row || [] : [];
  const row32 = kpiRows[ROW32_IDX] ? kpiRows[ROW32_IDX].__row || [] : [];

  const activeMonthLabel = toStr(row22[1]).toUpperCase(); // kolom B, mis. "JUNI"
  const monthlyInvoiceTarget = toNumber(row32[2]); // kolom C

  return { activeMonthLabel, monthlyInvoiceTarget };
}

/* ==========================================================================
   POIN 5 — KODE BARANG TERLARIS 2027 (by sales & quantity), by company
   ========================================================================== */
function buildTopProducts(transactions) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);

  const byProduct = Array.from(groupBy(tx2027, t => t.kodeBarang).entries())
    .filter(([kode]) => kode)
    .map(([kode, items]) => ({
      kode,
      sales: sum(items, i => i.amount),
      qty: sum(items, i => i.qty),
      invoiceUnik: uniqueCount(items, i => i.noInvoice),
    }));

  const topBySales = [...byProduct].sort((a, b) => b.sales - a.sales);
  const topByQty = [...byProduct].sort((a, b) => b.qty - a.qty);

  const byCompany = {};
  ['MKI', 'CFN'].forEach(co => {
    const txCo = tx2027.filter(t => t.company === co);
    const prodCo = Array.from(groupBy(txCo, t => t.kodeBarang).entries())
      .filter(([kode]) => kode)
      .map(([kode, items]) => ({ kode, sales: sum(items, i => i.amount), qty: sum(items, i => i.qty) }));
    byCompany[co] = {
      topBySales: [...prodCo].sort((a, b) => b.sales - a.sales),
      topByQty: [...prodCo].sort((a, b) => b.qty - a.qty),
    };
  });

  return { topBySales, topByQty, byCompany, totalProductCount: byProduct.length };
}

/* ==========================================================================
   POIN 6 — STOCK GUDANG & PO GUDANG
   ========================================================================== */
function buildStock(stockRows, transactions) {
  // Header sheet Stock GD MKS direstrukturisasi 3-Jul-2027. Baris 1 berisi
  // tanggal merged-cell sehingga label kolom tidak terbaca gviz sebagai nama
  // kolom. Maka kolom stock diakses berdasarkan index posisi (__row), sesuai
  // struktur baru: A=0 Kode Barang, B=1 Deskripsi, C=2 Harga Satuan,
  // D=3 Nilai Stock GD, E=4 MKI Turnover, F=5 CFN Turnover, G=6 MKI&CFN Turnover,
  // H=7 Stock MKI, I=8 Stock CFN, J=9 Stock MKI&CFN, K=10 (kosong/spacer),
  // L=11 GD MKI (base stock), M=12 GD CFN (base stock).
  const items = stockRows
    .map(r => {
      const row = r.__row || [];
      const harga = toNumber(row[2]);
      const stockTotal = toNumber(row[9]);
      return {
        kode: toStr(row[0]).toUpperCase(),
        deskripsi: toStr(row[1]),
        harga,
        nilaiStockGD: toNumber(row[3]) || (harga * stockTotal),
        stockMKI: toNumber(row[7]),
        stockCFN: toNumber(row[8]),
        stockTotal,
      };
    })
    .filter(r => r.kode);

  const totalStockMKI = sum(items, i => i.stockMKI);
  const totalStockCFN = sum(items, i => i.stockCFN);
  const totalStockAll = sum(items, i => i.stockTotal);
  const totalNilaiStockGD = sum(items, i => i.nilaiStockGD);
  const nilaiStockMKI = sum(items, i => i.harga * i.stockMKI);
  const nilaiStockCFN = sum(items, i => i.harga * i.stockCFN);

  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const salesByKode = new Map();
  tx2027.forEach(t => {
    if (!t.kodeBarang) return;
    salesByKode.set(t.kodeBarang, (salesByKode.get(t.kodeBarang) || 0) + t.qty);
  });

  const stockTidakTerjual = items.filter(i => i.stockTotal > 0 && !salesByKode.has(i.kode));
  const stockTerjualDibawah5 = items.filter(i => i.stockTotal > 0 && salesByKode.has(i.kode) && salesByKode.get(i.kode) < 5)
    .map(i => ({ ...i, qtyTerjual: salesByKode.get(i.kode) }));

  return {
    items, totalStockMKI, totalStockCFN, totalStockAll, totalNilaiStockGD, nilaiStockMKI, nilaiStockCFN,
    itemCount: items.length,
    stockTidakTerjual, stockTerjualDibawah5,
  };
}

function buildPoGudang(poRows) {
  const items = poRows.map(r => {
    const stage = toStr(r['Stage']);
    const noSuratJalan = toStr(r['NO Surat Jalan']);
    const statusEkspedisi = toStr(r['Status (Ekspedisi)']);
    const qty = toNumber(r['Quantity']);
    // Kolom J ("Quantity Diterima (GD MKS)") berisi ANGKA REAL barang yang
    // benar-benar masuk ke gudang Makassar — bisa berbeda dari Quantity
    // yang dipesan (kelebihan/kekurangan kiriman). Diakses via INDEX POSISI
    // (index 9 = kolom J: A=0,B=1,...,J=9), bukan nama header, karena nama
    // kolom ini terbukti tidak stabil dari gviz (kapitalisasi "Diterima"
    // vs "DIterima" berubah-ubah antar pemanggilan terhadap sheet yang sama).
    const qtyDiterimaReal = toNumber((r.__row || [])[9]);

    // Status barang (untuk pengelompokan & narasi) ditentukan dari Stage /
    // No Surat Jalan / Status Ekspedisi:
    // - Stage "Complete"   -> barang sudah diterima di gudang Makassar
    // - Stage "Return"     -> barang TIDAK diterima (retur, stock pusat kosong)
    // - Stage/No Surat Jalan/Status Ekspedisi semua kosong -> masih ditunggu
    //   (No Surat Jalan dari kantor pusat belum diterima)
    let statusBarang;
    if (stage.toLowerCase() === 'complete') statusBarang = 'diterima';
    else if (stage.toLowerCase() === 'return') statusBarang = 'retur';
    else if (!stage && !noSuratJalan && !statusEkspedisi) statusBarang = 'ditunggu';
    else statusBarang = 'lainnya';

    return {
      no: toStr(r['NO']),
      orderDate: toDate(r['Order Date']),
      noPO: toStr(r['NO PO']),
      company: toStr(r['COMPANY']).toUpperCase(),
      kodeBarang: toStr(r['Kode Barang']).toUpperCase(),
      qty,
      qtyDiterimaReal,
      noSuratJalan,
      statusEkspedisi,
      stage,
      statusBarang,
      tglMasukGudang: toDate(r['Tanggal Masuk GD MKS']),
    };
  }).filter(p => p.orderDate);

  const totalPO = items.length;
  const totalQtyPO = sum(items, i => i.qty); // indikator pemesanan
  const itemsDiterima = items.filter(i => i.statusBarang === 'diterima');
  const itemsRetur = items.filter(i => i.statusBarang === 'retur');
  const itemsDitunggu = items.filter(i => i.statusBarang === 'ditunggu');
  const totalQtyDiterima = sum(itemsDiterima, i => i.qtyDiterimaReal); // angka real dari kolom J
  const totalQtyRetur = sum(itemsRetur, i => i.qtyDiterimaReal);
  const totalQtyDipesanRetur = sum(itemsRetur, i => i.qty); // qty yang dipesan tapi tidak sampai (diretur)
  const totalQtyDitunggu = sum(itemsDitunggu, i => i.qty); // belum ada qty diterima karena masih ditunggu
  const completeCount = itemsDiterima.length;

  const byCompany = {};
  ['MKI', 'CFN'].forEach(co => {
    const itemsCo = items.filter(i => i.company === co);
    byCompany[co] = {
      count: itemsCo.length,
      qty: sum(itemsCo, i => i.qty),
      qtyDiterima: sum(itemsCo.filter(i => i.statusBarang === 'diterima'), i => i.qtyDiterimaReal),
      qtyRetur: sum(itemsCo.filter(i => i.statusBarang === 'retur'), i => i.qtyDiterimaReal),
      qtyDitunggu: sum(itemsCo.filter(i => i.statusBarang === 'ditunggu'), i => i.qty),
    };
  });

  const monthly = {};
  items.forEach(p => {
    const key = monthKey(p.orderDate);
    if (!key) return;
    if (!monthly[key]) monthly[key] = { key, label: MONTH_NAMES_ID[p.orderDate.getMonth()], count: 0, qty: 0, items: [] };
    monthly[key].count += 1;
    monthly[key].qty += p.qty;
    monthly[key].items.push(p);
  });

  return {
    items, totalPO, totalQtyPO, totalQtyDiterima, totalQtyRetur, totalQtyDitunggu, totalQtyDipesanRetur,
    completeCount, byCompany, monthly: Object.values(monthly).sort((a,b)=>a.key.localeCompare(b.key)),
  };
}

/* ==========================================================================
   POIN 7 — DELIVERY (Same Day/Cut Off) & EKSPEDISI (dari Grand Data 2027)
   ========================================================================== */
function buildDelivery(transactions) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const total = tx2027.length;

  const sameDay = tx2027.filter(t => t.statusKirim.toLowerCase().includes('same'));
  const cutOff = tx2027.filter(t => t.statusKirim.toLowerCase().includes('cut'));

  const deliveryStatus = {
    sameDay: { count: sameDay.length, pct: total > 0 ? (sameDay.length / total) * 100 : 0, qty: sum(sameDay, t => t.qty), koli: sum(sameDay, t => t.koli) },
    cutOff: { count: cutOff.length, pct: total > 0 ? (cutOff.length / total) * 100 : 0, qty: sum(cutOff, t => t.qty), koli: sum(cutOff, t => t.koli) },
  };

  const byEkspedisi = Array.from(groupBy(tx2027, t => t.statusEkspedisi || 'TIDAK TERCATAT').entries())
    .map(([nama, items]) => {
      const monthly = MONTH_NAMES_ID.map((label, idx) => {
        const monthItems = items.filter(i => i.orderDate && i.orderDate.getMonth() === idx);
        return { monthIdx: idx, label, amount: sum(monthItems, i => i.amount), count: monthItems.length };
      });
      return {
        nama, count: items.length,
        pct: total > 0 ? (items.length / total) * 100 : 0,
        qty: sum(items, i => i.qty), koli: sum(items, i => i.koli),
        monthly,
      };
    })
    .sort((a, b) => b.count - a.count);

  const handCarryCount = tx2027.filter(t => t.statusEkspedisi.toUpperCase().includes('HAND CARRY')).length;
  const ekspedisiLuarCount = total - handCarryCount;

  return {
    total, deliveryStatus, byEkspedisi,
    handCarry: { count: handCarryCount, pct: total > 0 ? (handCarryCount / total) * 100 : 0 },
    ekspedisiLuar: { count: ekspedisiLuarCount, pct: total > 0 ? (ekspedisiLuarCount / total) * 100 : 0 },
    totalQty: sum(tx2027, t => t.qty), totalKoli: sum(tx2027, t => t.koli),
  };
}

/* ==========================================================================
   POIN 1 & 2 — SALES/REVENUE BY COMPANY (MKI vs CFN)
   ========================================================================== */
// Pecah sales per metode pembayaran (kolom Payment di Grand Data): Cash / Credit / lainnya.
function paymentSplit_(items) {
  const r = { cash: 0, credit: 0, lain: 0, cashInv: new Set(), creditInv: new Set() };
  items.forEach(t => {
    const p = toStr(t.payment).toLowerCase();
    if (p.includes('cash') || p.includes('tunai')) { r.cash += t.amount; r.cashInv.add(t.noInvoice); }
    else if (p.includes('credit') || p.includes('kredit') || p.includes('tempo')) { r.credit += t.amount; r.creditInv.add(t.noInvoice); }
    else r.lain += t.amount;
  });
  const total = r.cash + r.credit + r.lain;
  return {
    cash: r.cash, credit: r.credit, lain: r.lain, total,
    cashPct: total > 0 ? (r.cash / total) * 100 : 0,
    creditPct: total > 0 ? (r.credit / total) * 100 : 0,
    cashInvoice: r.cashInv.size, creditInvoice: r.creditInv.size,
  };
}

function buildSalesByCompany(transactions) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const totalSales = sum(tx2027, t => t.amount);

  const companies = ['MKI', 'CFN'].map(co => {
    const txCo = tx2027.filter(t => t.company === co);
    const sales = sum(txCo, t => t.amount);
    const qty = sum(txCo, t => t.qty);

    const byProduct = Array.from(groupBy(txCo, t => t.kodeBarang).entries())
      .map(([kode, items]) => ({
        kode, sales: sum(items, i => i.amount), qty: sum(items, i => i.qty), invoiceCount: uniqueCount(items, i => i.noInvoice),
      }))
      .sort((a, b) => b.sales - a.sales);

    return {
      company: co, sales, qty,
      pct: totalSales > 0 ? (sales / totalSales) * 100 : 0,
      invoiceUnik: uniqueCount(txCo, t => t.noInvoice),
      customerUnik: uniqueCount(txCo, t => t.customer),
      topProducts: byProduct.slice(0, 10),
      productCount: byProduct.length,
      payment: paymentSplit_(txCo),
    };
  });

  return { companies, totalSales, payment: paymentSplit_(tx2027), totalQty: sum(tx2027, t => t.qty), invoiceUnik: uniqueCount(tx2027, t => t.noInvoice), customerUnik: uniqueCount(tx2027, t => t.customer) };
}

// PENTING: Sheet "Rev SUM" memiliki kolom dengan NAMA yang sama persis
// berulang beberapa kali secara horizontal (Payment Date/No Faktur/
// Customer/Pelunasan/Company muncul lagi di kolom G-K sebagai blok kedua,
// lalu ada blok rekap "MKI"/"Total Revenue" dan "CFN" di kolom berikutnya).
// Karena nama header duplikat, pemetaan berbasis nama akan saling menimpa
// nilai. Maka tabel transaksi Rev SUM HARUS diakses melalui index posisi
// kolom yang sebenarnya (blok pertama, A-E / index 0-4), bukan nama header.
function normalizeRevSum(revRows) {
  return revRows.map(r => {
    const row = r.__row || [];
    return {
      paymentDate: toDate(row[0]),
      noFaktur: toStr(row[1]),
      kodePelanggan: toStr(row[2]),
      customer: toStr(row[3]).toUpperCase(),
      pelunasan: toNumber(row[4]),
      company: toStr(row[5]).toUpperCase(),
    };
  }).filter(r => r.paymentDate);
}

function buildRevenueByCompany(revRows) {
  const revAll = normalizeRevSum(revRows);
  const rev2027 = revAll.filter(r => r.paymentDate.getFullYear() === CURRENT_YEAR);

  const totalRevenue = sum(rev2027, r => r.pelunasan);

  const companies = ['MKI', 'CFN'].map(co => {
    const items = rev2027.filter(r => r.company === co);
    const revenue = sum(items, i => i.pelunasan);
    return {
      company: co, revenue,
      pct: totalRevenue > 0 ? (revenue / totalRevenue) * 100 : 0,
      invoiceUnik: uniqueCount(items, i => i.noFaktur),
      customerUnik: uniqueCount(items, i => i.customer),
    };
  });

  return { companies, totalRevenue, rev2027 };
}

function buildRevenueTrend(revRows) {
  const revAll = normalizeRevSum(revRows);
  const rev2027 = revAll.filter(r => r.paymentDate.getFullYear() === CURRENT_YEAR);

  const monthly = {};
  for (let m = 0; m < 12; m++) {
    const key = `${CURRENT_YEAR}-${String(m + 1).padStart(2, '0')}`;
    monthly[key] = { key, monthIdx: m, label: MONTH_NAMES_ID[m], value: 0, count: 0 };
  }
  rev2027.forEach(r => {
    const key = monthKey(r.paymentDate);
    if (monthly[key]) { monthly[key].value += r.pelunasan; monthly[key].count += 1; }
  });
  const monthsArr = Object.values(monthly);

  const quarters = [1,2,3,4].map(q => {
    const ms = monthsArr.filter(m => QUARTER_OF_MONTH[m.monthIdx] === q);
    return { quarter: q, label: `Kuartal ${q}`, value: sum(ms, m => m.value) };
  });
  const semesters = [1,2].map(s => {
    const ms = monthsArr.filter(m => (s === 1 ? m.monthIdx < 6 : m.monthIdx >= 6));
    return { semester: s, label: `Semester ${s === 1 ? 'I' : 'II'}`, value: sum(ms, m => m.value) };
  });

  return {
    monthly: monthsArr, quarters, semesters,
    total: sum(monthsArr, m => m.value),
    invoiceUnik: uniqueCount(rev2027, r => r.noFaktur),
    customerUnik: uniqueCount(rev2027, r => r.customer),
  };
}

/* ==========================================================================
   POIN 8 — PIUTANG (AR) 2027, RASIO AR thd SALES, BY COMPANY
   ========================================================================== */
function buildAR(arRows, totalSales2027) {
  // Sesuai instruksi: data piutang diambil dari sheet AR 2027 KOLOM L-S saja.
  // Pada representasi gviz, kolom L-S berada di index 11-18 (0-based: A=0,
  // jadi L=11). Blok ini TIDAK menyertakan kolom "Paid Amount" maupun
  // "Status" secara eksplisit, sehingga:
  // - paidAmount diturunkan dari (Nilai Faktur - Sisa Saldo Piutang)
  // - status ditentukan dari Sisa Saldo Piutang (0 berarti Lunas)
  const items = arRows.map(r => {
    const row = r.__row || [];
    const nilaiFaktur = toNumber(row[4]);
    const sisaSaldo = toNumber(row[5]);
    return {
      tanggal: toDate(row[0]),
      noFaktur: toStr(row[1]),
      kodePelanggan: toStr(row[2]),
      customer: toStr(row[3]).toUpperCase(),
      nilaiFaktur,
      sisaSaldo,
      paidAmount: nilaiFaktur - sisaSaldo,
      aging: toStr(row[7]),
      kategori: toStr(row[8]),
      status: sisaSaldo <= 0 ? 'Lunas' : 'Belum Lunas',
      company: toStr(row[10]).toUpperCase(),
    };
  }).filter(a => a.noFaktur);

  const totalNilaiFaktur = sum(items, i => i.nilaiFaktur);
  const totalSisaSaldo = sum(items, i => i.sisaSaldo);
  const totalPaid = sum(items, i => i.paidAmount);
  const belumLunasCount = items.filter(i => i.status.toLowerCase().includes('belum')).length;
  const lunasCount = items.filter(i => i.status.toLowerCase().includes('lunas') && !i.status.toLowerCase().includes('belum')).length;

  // Piutang diatas 60 hari (kategori biasanya "> 60 Hari")
  const piutangDiatas60Hari = items.filter(i => i.kategori.includes('60') && i.sisaSaldo > 0);
  const totalPiutangDiatas60Hari = sum(piutangDiatas60Hari, i => i.sisaSaldo);

  const byCompany = {};
  ['MKI', 'CFN'].forEach(co => {
    const itemsCo = items.filter(i => i.company === co);
    byCompany[co] = {
      nilaiFaktur: sum(itemsCo, i => i.nilaiFaktur),
      sisaSaldo: sum(itemsCo, i => i.sisaSaldo),
      paidAmount: sum(itemsCo, i => i.paidAmount),
      count: itemsCo.length,
    };
  });

  const ratioARtoSales = totalSales2027 > 0 ? (totalSisaSaldo / totalSales2027) * 100 : 0;

  // Distribusi aging untuk chart
  const agingBuckets = Array.from(groupBy(items.filter(i => i.sisaSaldo > 0), i => i.kategori || 'Lainnya').entries())
    .map(([kategori, arr]) => ({ kategori, count: arr.length, sisaSaldo: sum(arr, a => a.sisaSaldo) }));

  return {
    items, totalNilaiFaktur, totalSisaSaldo, totalPaid,
    belumLunasCount, lunasCount, byCompany, ratioARtoSales,
    piutangDiatas60Hari, totalPiutangDiatas60Hari, agingBuckets,
  };
}

/* ==========================================================================
   POIN 9 — FREKUENSI CUSTOMER, CHURN 2 BULAN, TOP 10 CUSTOMER
   ========================================================================== */
// Jumlah CUSTOMER UNIK (bukan invoice) yang bertransaksi per bulan/kuartal —
// dipakai Section 06 (Performa Wilayah, seluruh wilayah) dan Section 10
// (Frekuensi Customer). Satu customer yang beli di beberapa bulan dihitung
// unik di TIAP bulan tersebut (bukan cuma sekali di bulan pertama), karena
// yang diukur adalah "berapa customer aktif bulan ini", bukan customer baru.
function buildCustomerUnikTrend(transactions) {
  const tx2026 = filterYear(transactions, CURRENT_YEAR);
  const perBulan = MONTH_NAMES_ID.map((label, idx) => {
    const custSet = new Set();
    tx2026.forEach(t => {
      if (t.customer && t.orderDate && t.orderDate.getMonth() === idx) custSet.add(t.customer);
    });
    return { monthIdx: idx, label, customerUnik: custSet.size };
  });
  const perKuartal = [1, 2, 3, 4].map(q => {
    const monthIdxs = [0,1,2,3,4,5,6,7,8,9,10,11].filter(mi => QUARTER_OF_MONTH[mi] === q);
    const custSet = new Set();
    tx2026.forEach(t => {
      if (t.customer && t.orderDate && monthIdxs.includes(t.orderDate.getMonth())) custSet.add(t.customer);
    });
    return { quarter: q, label: `Kuartal ${q}`, customerUnik: custSet.size };
  });
  return { perBulan, perKuartal };
}

function buildCustomerFrequency(transactions, asOfDate = TODAY) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);

  const byCustomer = Array.from(groupBy(tx2027, t => t.customer).entries())
    .filter(([cust]) => cust)
    .map(([customer, items]) => {
      const invoiceUnik = uniqueCount(items, i => i.noInvoice);
      const totalSales = sum(items, i => i.amount);
      const lastPurchase = items.reduce((max, i) => (!max || (i.orderDate && i.orderDate > max)) ? i.orderDate : max, null);
      const daysSinceLastPurchase = lastPurchase ? Math.floor((asOfDate - lastPurchase) / (1000 * 60 * 60 * 24)) : null;
      return { customer, invoiceUnik, totalSales, frequency: items.length, lastPurchase, daysSinceLastPurchase };
    });

  const allByFrequency = [...byCustomer].sort((a, b) => b.invoiceUnik - a.invoiceUnik);
  const allBySales = [...byCustomer].sort((a, b) => b.totalSales - a.totalSales);
  const top10ByFrequency = allByFrequency.slice(0, 10);
  const top10BySales = allBySales.slice(0, 10);

  // Customer yang tidak belanja lagi >= 60 hari sejak pembelian terakhir
  const churnedCustomers = byCustomer
    .filter(c => c.daysSinceLastPurchase !== null && c.daysSinceLastPurchase >= 60)
    .sort((a, b) => b.daysSinceLastPurchase - a.daysSinceLastPurchase);

  const avgFrequency = byCustomer.length > 0 ? sum(byCustomer, c => c.invoiceUnik) / byCustomer.length : 0;
  const avgSalesPerCustomer = byCustomer.length > 0 ? sum(byCustomer, c => c.totalSales) / byCustomer.length : 0;

  // Distribusi customer berdasarkan frekuensi transaksi (jumlah invoice unik):
  // 1x, 2x, 3-5x, 5-10x, dan di atas 10x belanja.
  const FREQ_BUCKETS = [
    { key: 'b1',    label: '1x Belanja',        test: n => n === 1 },
    { key: 'b2',    label: '2x Belanja',        test: n => n === 2 },
    { key: 'b3_5',  label: '3-5x Belanja',      test: n => n >= 3 && n <= 5 },
    { key: 'b5_10', label: '5-10x Belanja',     test: n => n > 5 && n <= 10 },
    { key: 'b10p',  label: '>10x Belanja',      test: n => n > 10 },
  ];
  const totalCustomerForDist = byCustomer.length;
  const frequencyDistribution = FREQ_BUCKETS.map(b => {
    const custs = byCustomer.filter(c => b.test(c.invoiceUnik)).sort((a, b2) => b2.totalSales - a.totalSales);
    return {
      key: b.key,
      label: b.label,
      customerCount: custs.length,
      pct: totalCustomerForDist > 0 ? (custs.length / totalCustomerForDist) * 100 : 0,
      totalSales: sum(custs, c => c.totalSales),
      customers: custs,
    };
  });

  return {
    byCustomer, top10ByFrequency, top10BySales, allByFrequency, allBySales, churnedCustomers,
    totalCustomer: byCustomer.length, avgFrequency, avgSalesPerCustomer, frequencyDistribution,
  };
}

/* ==========================================================================
   POIN 10 — TREN KABEL FIBER OPTIC 1-CORE (5 kode tertentu), by company
   ========================================================================== */
function buildFiberOptic1Core(transactions) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR).filter(t => FO_1CORE_CODES.includes(t.kodeBarang));

  const totalSales = sum(tx2027, t => t.amount);
  const totalQty = sum(tx2027, t => t.qty);

  const monthly = {};
  for (let m = 0; m < 12; m++) {
    const key = `${CURRENT_YEAR}-${String(m + 1).padStart(2, '0')}`;
    monthly[key] = { key, monthIdx: m, label: MONTH_NAMES_ID[m], sales: 0, qty: 0 };
  }
  tx2027.forEach(t => {
    const key = monthKey(t.orderDate);
    if (monthly[key]) { monthly[key].sales += t.amount; monthly[key].qty += t.qty; }
  });
  const monthsArr = Object.values(monthly);

  const byKode = FO_1CORE_CODES.map(kode => {
    const items = tx2027.filter(t => t.kodeBarang === kode);
    const monthlyKode = [];
    for (let m = 0; m < 12; m++) {
      const itemsM = items.filter(t => t.orderDate.getMonth() === m);
      monthlyKode.push({ monthIdx: m, label: MONTH_NAMES_ID[m], sales: sum(itemsM, i => i.amount), qty: sum(itemsM, i => i.qty) });
    }
    return { kode, sales: sum(items, i => i.amount), qty: sum(items, i => i.qty), monthly: monthlyKode };
  }).sort((a, b) => b.sales - a.sales);

  const byCompany = {};
  ['MKI', 'CFN'].forEach(co => {
    const items = tx2027.filter(t => t.company === co);
    byCompany[co] = { sales: sum(items, i => i.amount), qty: sum(items, i => i.qty) };
  });

  return { monthly: monthsArr, byKode, byCompany, totalSales, totalQty };
}

/* ==========================================================================
   ORKESTRASI — Menyatukan seluruh perhitungan menjadi satu objek metrics
   ========================================================================== */
/**
 * Agregasi transaksi 2027 per KEY (mis. nama wilayah / kode barang) DAN per
 * bulan sekaligus — dipakai untuk fitur drill-down "klik baris tabel, lihat
 * tren bulanan" di Section 05 (Wilayah) & Section 06 (Kode Barang).
 * Mengembalikan:
 *   byKey: { [key]: [ {sales, qty, invoiceUnik} x 12 bulan ] }
 *   totalsByMonth: [ {sales, qty, invoiceUnik} x 12 bulan ] (semua key digabung,
 *     dipakai untuk menghitung persentase kontribusi per bulan)
 */
function buildMonthlyAggByKey(transactions, keyFn) {
  const tx2027 = filterYear(transactions, CURRENT_YEAR);
  const byKeyRaw = {};
  const totalsByMonthRaw = Array.from({ length: 12 }, () => ({ sales: 0, qty: 0, invSet: new Set() }));

  tx2027.forEach(t => {
    const key = keyFn(t);
    if (!key) return;
    const mi = t.orderDate.getMonth();
    if (!byKeyRaw[key]) byKeyRaw[key] = Array.from({ length: 12 }, () => ({ sales: 0, qty: 0, invSet: new Set() }));
    const bucket = byKeyRaw[key][mi];
    bucket.sales += t.amount;
    bucket.qty += t.qty;
    bucket.invSet.add(t.noInvoice);
    const totalBucket = totalsByMonthRaw[mi];
    totalBucket.sales += t.amount;
    totalBucket.qty += t.qty;
    totalBucket.invSet.add(t.noInvoice);
  });

  const finalize = arr => arr.map(b => ({ sales: b.sales, qty: b.qty, invoiceUnik: b.invSet.size }));
  const byKey = {};
  Object.keys(byKeyRaw).forEach(key => { byKey[key] = finalize(byKeyRaw[key]); });
  const totalsByMonth = finalize(totalsByMonthRaw);

  return { byKey, totalsByMonth };
}

/* ==========================================================================
   KPI PERSONEL — Kepatuhan absensi & kinerja harian staf cabang.
   Sumber: sheet DATA_ARCHIVE milik sistem KPI Personel (spreadsheet
   terpisah). Setiap baris = 1 orang x 1 bulan, berisi 31 hari data
   dipisahkan koma per kolom indikator (Row13..Row22 = 10 indikator,
   sudah berupa flag '1'/'0' yang DIHITUNG oleh sistem KPI Personel saat
   data disimpan — termasuk aturan khusus hari Sabtu — jadi di sini kita
   tinggal menjumlahkan, tidak perlu menghitung ulang aturan jam kerja.
   ========================================================================== */
const KPI_PERSONEL_LIST = ['ASTRID','ADI','REZA','PUTRI','BURHAMIN','ZUL','ASPAR','TAUFIK'];
const KPI_PERSONEL_INDICATOR_KEYS = ['Row13','Row14','Row15','Row16','Row17','Row18','Row19','Row20','Row21','Row22'];
const KPI_PERSONEL_EVID_KEYS = ['Evid13','Evid14','Evid15','Evid16','Evid17','Evid18','Evid19','Evid20','Evid21','Evid22'];
const KPI_PERSONEL_SEP = '\u001F'; // pemisah antar-hari di kolom Evid — sama seperti yang dipakai sistem input KPI Personel

// Label 10 indikator per personel (persis seperti di aplikasi input masing-masing) —
// disimpan di sini supaya detail per personel bisa dibangun instan dari data yang
// sudah dimuat, tanpa perlu memanggil server lagi setiap kali modal dibuka.
const KPI_PERSONEL_LABELS = {
  ASTRID: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Monitoring Sales Harian','Monitoring Revenue Harian','Monitoring Invoice harian','Monitoring Piutang (Dibawah 3 Bulan)','Verifikasi Diskon dan Plafon Customer','Evaluasi Kelengkapan Administrasi Penjualan','Evaluasi Kinerja dan Membimbing Sales','Pelaporan Kegiatan Operasional Harian'],
  ADI: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Call Customer Non-Aktif <30 Hari (Min 3 Customer)','Melayani Customer Offline/SPD','Melayani Customer online (WA/Telepon)','Pembuatan Faktur (Surat Jalan & Invoice)','Monitoring Piutang Customer Yang Dihandle','Monitoring Pergerakan Barang Customer','Handling Complaint Customer','Menjaga Kebersihan Space dan Ruang kerja'],
  REZA: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Call Customer Non-Aktif <60 Hari (Min 3 Customer)','Melayani Customer Offline/SPD','Melayani Customer online (WA/Telepon)','Mengarsip Dokumen Sales Harian','Menginput Data Sales Harian di Sistem Cabang','Final Check Surat Jalan Delivery','Handling Complaint Customer','Menjaga Kebersihan Space dan Ruang kerja'],
  PUTRI: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Mengelola administrasi dan Inventaris Kantor (Dokumen dan ATK Kantor)','Melakukan Pengecekan Server','Evaluasi Kas Operasional','Pengecekan Penunjang Operasional (PC, CCTV, Jaringan)','Menginput Laporan Revenue & AR','Report Harian Kinerja Cabang','Pelaporan Kegiatan Operasional Harian','Input dan Evaluasi Absensi Cabang'],
  BURHAMIN: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Delivery Harian Diatas 80%','Follow Up Piutang Customer (Min 3 Customer)','Mengawasi Proses Bongkar Muat','Mengarsip Dokumen Logistik Harian','Membuat Laporan Piutang','Membuat Laporan Turnover, Delivery & Return','Menyiapkan Barang Handcarry','Memberi laporan kegiatan harian Logistik'],
  ZUL: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Delivery Harian diatas 80%','Menyiapkan Barang Untuk Loading','Membuat Dokumentasi Barang di Ekspedisi','Membagi Surat Jalan Untuk Ritase Harian','Mengarsipkan Tanda Terima Ekspedisi','Menjaga Kebersihan dan Kerapian Gudang','Menginput Surat Jalan di Sistem Cabang','Melaporkan Evaluasi Ritase Harian'],
  ASPAR: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Delivery Harian diatas 80%','Mengemas Barang Yang Akan Dikirim','Final Check Barang Loading','Final Check Surat Jalan','Menjaga Alat Penunjang Logistik','Menjaga Kebersihan dan Kerapian Gudang','Memastikan Keamanan Buka/Tutup Kantor','Melaporkan Evaluasi Ritase Harian'],
  TAUFIK: ['Absen Datang dibawah 08.15','Absen Pulang Diatas 16.45','Delivery Harian diatas 80%','Memeriksa Kesiapan Kondisi Kendaraan Harian','Konfirmasi dan Navigasi Rute Harian','Mengatur Kubikasi Box Muatan','Menyiapkan Barang Untuk Loading','Menjaga Kebersihan dan Kerapian Gudang','Memastikan Keamanan Buka/Tutup Kantor','Melaporkan Evaluasi Ritase Harian'],
  MAKASSAR: ['Target Sales Harian Tercapai','Target Revenue Harian Tercapai','Target Invoice Harian Tercapai','Delivery Harian diatas 80%','Absen Datang Marketing Sebelum 08.15','Absen Pulang Marketing Setelah 16.45','Absen Datang Logistik Sebelum 08.15','Absen Pulang Logistik Setelah 16.45','Revenue & Sales Harian Tercapai Bersama','Report Harian (Marketing & Logistik)'],
};

// Uraikan 1 baris DATA_ARCHIVE (1 orang x 1 bulan) menjadi data per-hari (1..31):
// status submit, 10 nilai indikator (boolean), bukti/evidence per indikator,
// persentase harian, jam datang/pulang.
function buildKpiDailyDetail(row) {
  const splitArr = v => toStr(v).split(',');
  const submittedArr = splitArr(row['Submitted']);
  const jamDatangArr = splitArr(row['JamDatang']);
  const jamPulangArr = splitArr(row['JamPulang']);
  const indicatorArrs = KPI_PERSONEL_INDICATOR_KEYS.map(key => splitArr(row[key]));
  const evidenceArrs = KPI_PERSONEL_EVID_KEYS.map(key => toStr(row[key]).split(KPI_PERSONEL_SEP));

  const days = [];
  for (let day = 0; day < 31; day++) {
    const submitted = submittedArr[day] === '1';
    const values = indicatorArrs.map(arr => arr[day] === '1');
    const evidence = evidenceArrs.map(arr => arr[day] || '');
    const possibleCount = indicatorArrs.filter(arr => arr[day] === '1' || arr[day] === '0').length;
    const onCount = indicatorArrs.filter(arr => arr[day] === '1').length;
    days.push({
      day: day + 1,
      submitted,
      values,
      evidence,
      dailyPercent: submitted && possibleCount > 0 ? (onCount / possibleCount) * 100 : null,
      jamDatang: jamDatangArr[day] || '',
      jamPulang: jamPulangArr[day] || '',
    });
  }
  return days;
}

const KPI_SATURDAY_SHIFT_GROUP_A = ['ASTRID','BURHAMIN','ZUL','TAUFIK'];
const KPI_SATURDAY_SHIFT_GROUP_B = ['ASPAR','ADI','REZA','PUTRI'];
const KPI_SATURDAY_SHIFT_ANCHOR = '2026-08-01';

function getSaturdayShiftTeamJs_(d) {
  const anchor = new Date(KPI_SATURDAY_SHIFT_ANCHOR + 'T00:00:00');
  if (d.getTime() < anchor.getTime()) return null;
  const diffWeeks = Math.round((d.getTime() - anchor.getTime()) / (7*24*60*60*1000));
  const isGroupB = (((diffWeeks % 2) + 2) % 2) === 0;
  return isGroupB ? KPI_SATURDAY_SHIFT_GROUP_B : KPI_SATURDAY_SHIFT_GROUP_A;
}

const KPI_MONTH_ABBR = { Jan:0, Feb:1, Mar:2, Apr:3, May:4, Jun:5, Jul:6, Aug:7, Sep:8, Oct:9, Nov:10, Dec:11 };

// Parser tanggal dinas/cuti yang toleran terhadap beberapa kemungkinan format
// hasil export CSV publik Google Sheets (ISO "2027-07-22", "22-Jul-2027",
// "7/22/2027", dsb) — tergantung format tampilan sel di spreadsheet.
function parseDinasDateJs_(v) {
  const s = toStr(v).trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s](\d{4})/.exec(s);
  if (m) {
    const key = m[2].charAt(0).toUpperCase() + m[2].slice(1, 3).toLowerCase();
    if (KPI_MONTH_ABBR.hasOwnProperty(key)) return new Date(+m[3], KPI_MONTH_ABBR[key], +m[1]);
  }
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
  const d = new Date(s);
  if (!isNaN(d.getTime())) return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return null;
}

function buildDinasRanges_(dinasRows) {
  const ranges = [];
  (dinasRows || []).forEach(row => {
    const nama = toStr(row['Nama']).trim();
    if (!nama) return;
    const start = parseDinasDateJs_(row['TanggalMulai']);
    const end = parseDinasDateJs_(row['TanggalSelesai']);
    if (!start || !end) return;
    ranges.push({ nama, start, end });
  });
  return ranges;
}

function isDinasDayJs_(nama, dateObj, ranges) {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (r.nama === nama && dateObj.getTime() >= r.start.getTime() && dateObj.getTime() <= r.end.getTime()) return true;
  }
  return false;
}

// Hari Kerja Berjalan: dihitung murni dari kalender (Senin-Sabtu) + jadwal shift Sabtu,
// TIDAK bergantung pada apakah orangnya submit atau tidak — supaya rasio kelengkapan
// (hariSubmit / hariKerjaBerjalan) benar-benar mencerminkan kepatuhan, bukan hanya
// rata-rata dari hari yang dia pilih sendiri untuk disubmit. holidaySet (opsional):
// hari yang sudah dipastikan libur bersama (lihat getSharedHolidaySet_ di
// computeKpiPersonelMetrics) dikecualikan juga dari hitungan ini.
function computeHariKerjaBerjalan_(name, yearMonthKey, holidaySet) {
  const m = /^K(\d{4})-(\d{2})$/.exec(yearMonthKey || '');
  if (!m) return 0;
  const year = parseInt(m[1], 10), monthNum = parseInt(m[2], 10);
  const daysInMonth = new Date(year, monthNum, 0).getDate();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let count = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, monthNum - 1, day);
    if (dateObj > today) break;
    const wd = dateObj.getDay();
    if (wd === 0) continue; // Minggu selalu libur
    if (wd === 6 && name !== 'MAKASSAR') {
      const shiftTeam = getSaturdayShiftTeamJs_(dateObj);
      if (shiftTeam && shiftTeam.indexOf(name) === -1) continue; // Sabtu ini bukan giliran shift dia
    }
    if (holidaySet && holidaySet[day]) continue; // libur bersama (semua 8 personel kosong hari itu)
    count++;
  }
  return count;
}

/* ---- Normalisasi baris DATA_ARCHIVE (KPI Personel) ----
   Tujuan: data tetap terbaca walau format sel berubah/ada kolom disisipkan-dihapus.
   - Nama kolom dicocokkan tanpa peduli huruf besar/kecil & spasi (bukan posisi kolom).
   - YearMonth 'K2026.0-12', '2026-12', 'K2026-12 ' -> 'K2026-12'.
   - Nama personel di-trim & huruf besar.
   - Nilai harian: 1/TRUE/YA -> '1', 0/FALSE/TIDAK -> '0'; jam '8.12', '08:12:00' -> '8:12'.
   - Kalau ada baris ganda untuk orang+bulan yang sama, dipakai yang paling banyak terisi
     (baris sampah/kosong tidak menimpa data asli). */
const KPI_ARCHIVE_FIELDS_ = ['PersonSheet','YearMonth','Row13','Row14','Row15','Row16','Row17','Row18','Row19','Row20','Row21','Row22','JamDatang','JamPulang','Submitted','Evid13','Evid14','Evid15','Evid16','Evid17','Evid18','Evid19','Evid20','Evid21','Evid22','LastUpdated'];
function kpiNormalizeRows(rows) {
  const canon = {};
  KPI_ARCHIVE_FIELDS_.forEach(f => { canon[f.toLowerCase()] = f; });
  const ON = { '1':1, '1.0':1, 'TRUE':1, 'YA':1, 'Y':1, 'V':1, '\u2713':1 };
  const OFF = { '0':1, '0.0':1, 'FALSE':1, 'TIDAK':1, 'N':1 };
  const boolTok = t => { const u = String(t).trim().toUpperCase(); return ON[u] ? '1' : (OFF[u] ? '0' : ''); };
  const timeTok = t => {
    const m = /^\s*(\d{1,2})\s*[:.]\s*(\d{2})(?:\s*[:.]\s*\d{2})?\s*$/.exec(String(t));
    return m ? (parseInt(m[1], 10) + ':' + m[2]) : '';
  };
  const mapList = (v, fn) => String(v === undefined || v === null ? '' : v).split(',').map(fn).join(',');
  const best = {};
  (rows || []).forEach(raw => {
    const r = {};
    Object.keys(raw).forEach(k => {
      const ck = canon[String(k).replace(/\s+/g, '').toLowerCase()];
      if (ck) r[ck] = raw[k]; else if (!(k in r)) r[k] = raw[k];
    });
    const person = String(r.PersonSheet == null ? '' : r.PersonSheet).trim().toUpperCase();
    const ymm = /(\d{4})(?:\.\d+)?\s*[-\/. ]\s*(\d{1,2})/.exec(String(r.YearMonth == null ? '' : r.YearMonth));
    if (!person || !ymm) return;
    const mm = parseInt(ymm[2], 10);
    if (mm < 1 || mm > 12) return;
    r.PersonSheet = person;
    r.YearMonth = 'K' + ymm[1] + '-' + String(mm).padStart(2, '0');
    r.Submitted = mapList(r.Submitted, boolTok);
    for (let n = 13; n <= 22; n++) r['Row' + n] = mapList(r['Row' + n], boolTok);
    r.JamDatang = mapList(r.JamDatang, timeTok);
    r.JamPulang = mapList(r.JamPulang, timeTok);
    r._filled = r.Submitted.split(',').filter(x => x === '1').length;
    const key = person + '|' + r.YearMonth;
    if (!best[key] || r._filled >= best[key]._filled) best[key] = r;
  });
  return Object.keys(best).map(k => best[k]);
}

function computeKpiPersonelMetrics(rows, dinasRows) {
  rows = kpiNormalizeRows(rows);
  const splitArr = v => toStr(v).split(',');
  const dinasRanges = buildDinasRanges_(dinasRows);

  // Kumpulkan baris per (orang, bulan) lebih dulu — dibutuhkan oleh
  // getSharedHolidaySet_ di bawah sebelum computeOneRow dipanggil.
  const byPersonMonth = {};
  const monthsSet = new Set();
  rows.forEach(r => {
    const person = toStr(r['PersonSheet']);
    const ym = toStr(r['YearMonth']);
    if (!ym) return;
    if (KPI_PERSONEL_LIST.indexOf(person) === -1 && person !== 'MAKASSAR') return;
    if (!byPersonMonth[person]) byPersonMonth[person] = {};
    byPersonMonth[person][ym] = r;
    if (ym.indexOf('K' + CURRENT_YEAR + '-') === 0 && r._filled > 0) monthsSet.add(ym); // hanya bulan tahun berjalan yang sudah ada isinya
  });

  // Hari dianggap "libur bersama" kalau SEMUA 8 personel sama sekali tidak
  // submit hari itu (bukan cuma Minggu) — supaya tanggal merah nasional yang
  // jatuh di hari kerja tidak ikut menghukum rasio kelengkapan siapa pun.
  // Di-cache per bulan supaya tidak dihitung ulang untuk tiap orang.
  const sharedHolidayCache = {};
  function getSharedHolidaySet_(ym) {
    if (sharedHolidayCache[ym]) return sharedHolidayCache[ym];
    const holidaySet = {};
    const m = /^K(\d{4})-(\d{2})$/.exec(ym || '');
    if (m) {
      const year = parseInt(m[1], 10), monthNum = parseInt(m[2], 10);
      const daysInMonth = new Date(year, monthNum, 0).getDate();
      const anySubmit = new Array(daysInMonth + 1).fill(false);
      KPI_PERSONEL_LIST.forEach(name => {
        const r = byPersonMonth[name] && byPersonMonth[name][ym];
        if (!r) return;
        const submittedArr = splitArr(r['Submitted']);
        for (let day = 1; day <= daysInMonth; day++) {
          if (submittedArr[day - 1] === '1') anySubmit[day] = true;
        }
      });
      for (let day = 1; day <= daysInMonth; day++) {
        if (!anySubmit[day]) holidaySet[day] = true;
      }
    }
    sharedHolidayCache[ym] = holidaySet;
    return holidaySet;
  }

  function computeOneRow(name, r) {
    const ym = toStr(r['YearMonth']);
    const holidaySet = getSharedHolidaySet_(ym);
    const submittedArr = splitArr(r['Submitted']);
    const jamDatangArr = splitArr(r['JamDatang']);
    const jamPulangArr = splitArr(r['JamPulang']);
    const mYm = /^K(\d{4})-(\d{2})$/.exec(ym || '');
    const daysInThisMonth = mYm ? new Date(+mYm[1], +mYm[2], 0).getDate() : 31;

    let totalOn = 0, totalPossible = 0, hariSubmit = 0, totalMenitKerja = 0;
    for (let day = 0; day < 31; day++) {
      const dayNum = day + 1;
      const isSubmitted = submittedArr[day] === '1';
      // Hari dinas/cuti tercatat: seluruh indikator hari itu otomatis dinilai
      // YA (dihitung penuh bekerja), meski tidak sempat isi form di kantor.
      const isDinas = mYm && dayNum <= daysInThisMonth
        && isDinasDayJs_(name, new Date(+mYm[1], +mYm[2] - 1, dayNum), dinasRanges);
      if (!isSubmitted && !isDinas) continue;
      hariSubmit += 1;
      KPI_PERSONEL_INDICATOR_KEYS.forEach(key => {
        if (isDinas) { totalPossible += 1; totalOn += 1; return; }
        const arr = splitArr(r[key]);
        const v = arr[day];
        if (v === '1' || v === '0') {
          totalPossible += 1;
          if (v === '1') totalOn += 1;
        }
      });
      const jd = jamDatangArr[day], jp = jamPulangArr[day];
      if (/^\d{1,2}:\d{2}$/.test(jd) && /^\d{1,2}:\d{2}$/.test(jp)) {
        const [jdH, jdM] = jd.split(':').map(Number);
        const [jpH, jpM] = jp.split(':').map(Number);
        const diff = (jpH * 60 + jpM) - (jdH * 60 + jdM);
        if (diff > 0) totalMenitKerja += diff;
      }
    }

    const percentVal = totalPossible > 0 ? (totalOn / totalPossible) * 100 : 0;
    const hariKerjaBerjalan = computeHariKerjaBerjalan_(name, ym, holidaySet);
    const completionRatio = hariKerjaBerjalan > 0 ? Math.min(1, hariSubmit / hariKerjaBerjalan) : 0;
    const skorAkhir = Math.round(percentVal * completionRatio);

    return {
      name,
      hasData: hariSubmit > 0,
      percent: percentVal,
      totalJamKerja: totalMenitKerja / 60,
      hariSubmit,
      totalOn, totalPossible, totalMenitKerja,
      hariKerjaBerjalan, completionRatio, skorAkhir,
    };
  }

  // Gabungkan beberapa baris bulan (dipakai untuk opsi "Semua Bulan") — dijumlahkan
  // per hari-indikator (bukan rata-rata per bulan begitu saja) supaya bulan dengan
  // lebih banyak hari kerja tercatat memang lebih berpengaruh ke persentase akhir.
  function computeOneRowMulti(name, rowsArr) {
    if (!rowsArr.length) return { name, hasData: false, percent: 0, totalJamKerja: 0, hariSubmit: 0, hariKerjaBerjalan: 0, completionRatio: 0, skorAkhir: 0 };
    const parts = rowsArr.map(r => computeOneRow(name, r));
    const totalOn = parts.reduce((s, p) => s + p.totalOn, 0);
    const totalPossible = parts.reduce((s, p) => s + p.totalPossible, 0);
    const totalMenitKerja = parts.reduce((s, p) => s + p.totalMenitKerja, 0);
    const hariSubmit = parts.reduce((s, p) => s + p.hariSubmit, 0);
    const hariKerjaBerjalan = parts.reduce((s, p) => s + p.hariKerjaBerjalan, 0);
    const percentVal = totalPossible > 0 ? (totalOn / totalPossible) * 100 : 0;
    const completionRatio = hariKerjaBerjalan > 0 ? Math.min(1, hariSubmit / hariKerjaBerjalan) : 0;
    const skorAkhir = Math.round(percentVal * completionRatio);
    return {
      name,
      hasData: hariSubmit > 0,
      percent: percentVal,
      totalJamKerja: totalMenitKerja / 60,
      hariSubmit,
      hariKerjaBerjalan, completionRatio, skorAkhir,
    };
  }

  const dataMonths = Array.from(monthsSet).sort(); // "K2027-07" dst — bulan yang SUDAH ada datanya
  const latestMonth = dataMonths.length ? dataMonths[dataMonths.length - 1] : null;

  // Filter bulan menampilkan SEMUA 12 bulan tahun yang bersangkutan (bukan cuma
  // yang sudah ada datanya), supaya bisa langsung dicek begitu datanya mulai
  // terisi di bulan-bulan berikutnya tanpa perlu update kode lagi — plus 1 opsi
  // "Semua Bulan" (ALL) di paling atas untuk lihat akumulasi seluruh bulan yang
  // sudah ada datanya sekaligus.
  // Filter bulan: "Semua Bulan" + Januari s.d. Desember tahun berjalan (CURRENT_YEAR).
  const months = ['ALL'];
  for (let mm = 1; mm <= 12; mm++) months.push('K' + CURRENT_YEAR + '-' + String(mm).padStart(2, '0'));
  const defaultMonth = latestMonth || ('K' + CURRENT_YEAR + '-01');

  function computeForMonth(ym) {
    const people = KPI_PERSONEL_LIST.map(name => {
      if (ym === 'ALL') {
        const rowsArr = dataMonths.map(m => byPersonMonth[name] && byPersonMonth[name][m]).filter(Boolean);
        return computeOneRowMulti(name, rowsArr);
      }
      const r = byPersonMonth[name] && byPersonMonth[name][ym];
      return r ? computeOneRow(name, r) : { name, hasData: false, percent: 0, totalJamKerja: 0, hariSubmit: 0, hariKerjaBerjalan: 0, completionRatio: 0, skorAkhir: 0 };
    });
    const withData = people.filter(p => p.hasData);
    const avgPercent = withData.length ? withData.reduce((s, p) => s + p.percent, 0) / withData.length : 0;
    const totalJamTeam = people.reduce((s, p) => s + p.totalJamKerja, 0);
    const ranking = people.slice().sort((a, b) => {
      if ((b.skorAkhir||0) !== (a.skorAkhir||0)) return (b.skorAkhir||0) - (a.skorAkhir||0);
      return (b.percent||0) - (a.percent||0);
    });
    const MIN_COMPLETION_FOR_TERBAIK = 0.7; // syarat B: min 70% hari kerja berjalan harus disubmit utk jadi Personel Terbaik
    const eligible = withData.filter(p => (p.completionRatio||0) >= MIN_COMPLETION_FOR_TERBAIK);
    const bestPool = (eligible.length ? eligible : withData).slice().sort((a, b) => {
      if ((b.skorAkhir||0) !== (a.skorAkhir||0)) return (b.skorAkhir||0) - (a.skorAkhir||0);
      return (b.percent||0) - (a.percent||0);
    });
    const best = bestPool[0] || null;
    const mostHours = withData.slice().sort((a, b) => b.totalJamKerja - a.totalJamKerja)[0] || null;
    return { people: ranking, avgPercent, totalJamTeam, best, mostHours, yearMonth: ym };
  }

  const byMonth = {};
  months.forEach(ym => { byMonth[ym] = computeForMonth(ym); });

  const current = byMonth[defaultMonth] || { people: [], avgPercent: 0, totalJamTeam: 0, best: null, yearMonth: null };

  return {
    months,
    byMonth,
    byPersonMonth,
    currentMonthLabel: defaultMonth,
    people: current.people,
    avgPercent: current.avgPercent,
    totalJamTeam: current.totalJamTeam,
    best: current.best,
    mostHours: current.mostHours,
  };
}

// Bangun detail lengkap 1 personel x 1 bulan dari data yang SUDAH dimuat (tanpa fetch
// baru): tren harian, tren bulanan (semua bulan yang ada), indikator terkuat/terlemah,
// dan rincian per-tanggal untuk ditampilkan di modal detail.
function buildKpiPersonDetail(name, ym, byPersonMonth, months) {
  const labels = KPI_PERSONEL_LABELS[name] || [];
  const row = byPersonMonth[name] && byPersonMonth[name][ym];
  const days = row ? buildKpiDailyDetail(row) : [];

  const submittedDays = days.filter(d => d.submitted);
  const countedDays = submittedDays.length;
  const monthPercent = countedDays > 0
    ? submittedDays.reduce((s, d) => s + d.dailyPercent, 0) / countedDays
    : 0;

  const indicatorStats = labels.map((label, idx) => {
    const checked = submittedDays.filter(d => d.values[idx]).length;
    const possible = submittedDays.length;
    return { label, checked, possible, percent: possible > 0 ? Math.round((checked / possible) * 100) : 0 };
  });

  // Tie-break persis seperti aplikasi KPI REKAP: kalau persentase sama, bandingkan
  // akumulasi hari patuh (trueCount), lalu untuk indikator Absen Datang/Pulang
  // secara khusus, bandingkan seberapa lebar margin waktunya (bukan sekadar YA/TIDAK).
  const DATANG_CUTOFF = 8 * 60 + 15;
  const PULANG_CUTOFF = 16 * 60 + 45;
  const parseTimeToMinutes = (str) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(toStr(str));
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  };
  const datangMargins = [], pulangMargins = [];
  submittedDays.forEach(d => {
    const jd = parseTimeToMinutes(d.jamDatang);
    if (jd !== null) datangMargins.push(DATANG_CUTOFF - jd);
    const jp = parseTimeToMinutes(d.jamPulang);
    if (jp !== null) pulangMargins.push(jp - PULANG_CUTOFF);
  });
  const avg = (arr) => arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null;
  const datangAvg = avg(datangMargins), pulangAvg = avg(pulangMargins);

  const enriched = indicatorStats.map(s => {
    let marginScore = null;
    if (/absen datang/i.test(s.label)) marginScore = datangAvg;
    else if (/absen pulang/i.test(s.label)) marginScore = pulangAvg;
    return Object.assign({}, s, { marginScore });
  });

  let strongest = null, weakest = null;
  if (enriched.length) {
    const weakSorted = enriched.slice().sort((a, b) => {
      if (a.percent !== b.percent) return a.percent - b.percent;
      if (a.checked !== b.checked) return a.checked - b.checked;
      if (a.marginScore != null && b.marginScore != null && a.marginScore !== b.marginScore) return a.marginScore - b.marginScore;
      return 0;
    });
    const strongSorted = enriched.slice().sort((a, b) => {
      if (a.percent !== b.percent) return b.percent - a.percent;
      if (a.checked !== b.checked) return b.checked - a.checked;
      if (a.marginScore != null && b.marginScore != null && a.marginScore !== b.marginScore) return b.marginScore - a.marginScore;
      return 0;
    });
    weakest = weakSorted[0];
    strongest = strongSorted[0];
  }

  // Tren bulanan: hitung ulang persentase untuk SEMUA bulan yang ada datanya orang ini.
  const trend = months
    .filter(m => byPersonMonth[name] && byPersonMonth[name][m])
    .map(m => ({ month: m, mDays: buildKpiDailyDetail(byPersonMonth[name][m]).filter(d => d.submitted) }))
    .filter(t => t.mDays.length > 0)
    .map(t => {
      const pct = t.mDays.reduce((s, d) => s + d.dailyPercent, 0) / t.mDays.length;
      return { month: t.month, percent: Math.round(pct * 10) / 10 };
    });

  return { name, yearMonth: ym, days, countedDays, monthPercent, indicatorStats, strongest, weakest, trend };
}


/* ==========================================================================
   RETURN & COMPLAINT — FORM RETUR (sheet) + logbook complaint (Apps Script)
   ========================================================================== */
function parseIsoDate_(v) {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

function countBy_(items, keyFn, valFn) {
  const map = new Map();
  items.forEach(it => {
    const k = keyFn(it) || '(Tidak diisi)';
    const cur = map.get(k) || { label: k, count: 0, value: 0 };
    cur.count += 1; cur.value += valFn ? valFn(it) : 0;
    map.set(k, cur);
  });
  return Array.from(map.values()).sort((a, b) => b.count - a.count || b.value - a.value);
}

function buildReturnComplaint(returRows, complaint, totalSales) {
  const retur = (returRows || []).map(r => {
    const tglTerima = toDate(r['Tanggal Terima Retur']);
    const orderDate = toDate(r['Order Date']);
    return {
      tanggal: tglTerima || orderDate,
      orderDate, tglTerima,
      noInvoice: toStr(r['No Invoice']),
      kodePelanggan: toStr(r['Kode Pelanggan']),
      customer: toStr(r['Nama Customer']).toUpperCase(),
      kodeBarang: toStr(r['Kode Barang']).toUpperCase(),
      qty: Math.abs(toNumber(r['Quantity'])),
      amount: Math.abs(toNumber(r['Amount'])),
      payment: toStr(r['Payment']),
      company: toStr(r['Company']).toUpperCase(),
      alasan: toStr(r['Alasan Retur'] || r['ALasan Retur']),
      lokasi: toStr(r['Lokasi']).toUpperCase(),
    };
  }).filter(r => r.tanggal && r.tanggal.getFullYear() === CURRENT_YEAR && (r.noInvoice || r.customer || r.kodeBarang));

  const returMonthly = MONTH_NAMES_ID.map((label, idx) => {
    const ms = retur.filter(r => r.tanggal.getMonth() === idx);
    return { monthIdx: idx, label, count: ms.length, qty: sum(ms, r => r.qty), amount: sum(ms, r => r.amount) };
  });
  const returTotalAmount = sum(retur, r => r.amount);

  const comp = ((complaint && complaint.rows) || []).map(r => ({
    tanggal: parseIsoDate_(r.tgl),
    kode: toStr(r.kode).toUpperCase(),
    roll: toNumber(r.roll),
    bentuk: toStr(r.bentuk),
    kondisi: toStr(r.kondisi),
    status: toStr(r.status),
    keputusan: toStr(r.keputusan),
  })).filter(c => c.tanggal && c.tanggal.getFullYear() === CURRENT_YEAR);

  const complaintMonthly = MONTH_NAMES_ID.map((label, idx) => {
    const ms = comp.filter(c => c.tanggal.getMonth() === idx);
    return { monthIdx: idx, label, count: ms.length, roll: sum(ms, c => c.roll) };
  });
  const selesaiSet = ['selesai', 'ditolak'];

  return {
    retur: {
      items: retur,
      totalCount: retur.length,
      totalQty: sum(retur, r => r.qty),
      totalAmount: returTotalAmount,
      invoiceUnik: uniqueCount(retur.filter(r => r.noInvoice), r => r.noInvoice),
      customerUnik: uniqueCount(retur.filter(r => r.customer), r => r.customer),
      ratioToSales: totalSales > 0 ? (returTotalAmount / totalSales) * 100 : 0,
      monthly: returMonthly,
      byAlasan: countBy_(retur, r => r.alasan, r => r.amount),
      byCompany: countBy_(retur, r => r.company, r => r.amount),
      byKodeBarang: countBy_(retur, r => r.kodeBarang, r => r.amount).slice(0, 10),
    },
    complaint: {
      available: !!(complaint && complaint.available),
      items: comp,
      totalCount: comp.length,
      totalRoll: sum(comp, c => c.roll),
      belumSelesai: comp.filter(c => !selesaiSet.includes(c.status.toLowerCase())).length,
      selesai: comp.filter(c => c.status.toLowerCase() === 'selesai').length,
      monthly: complaintMonthly,
      byStatus: countBy_(comp, c => c.status),
      byKeputusan: countBy_(comp, c => c.keputusan),
      byBentuk: countBy_(comp, c => c.bentuk),
      byKodeBarang: countBy_(comp, c => c.kode).slice(0, 10),
    },
  };
}

function computeAllMetrics(sheetData) {

  const transactions = normalizeGrandData(sheetData.grandData.rows);
  const revRows = sheetData.revSum.rows;
  const salesSumRows = sheetData.salesSum.rows;
  const kpiRows = sheetData.kpiMonitor.rows;
  const stockRows = sheetData.stock.rows;
  const poRows = sheetData.poGudang.rows;
  const arRows = sheetData.ar.rows;

  const salesTrend = buildPeriodTrend(transactions, t => t.amount);
  const revTrend = buildRevenueTrend(revRows);
  // Disimpan terpisah agar render.js (sub-section Revenue di Daily
  // Performance) bisa menampilkan baris detail per transaksi tanpa
  // perlu mengulang proses normalisasi dari sheetData mentah.
  const revAllNormalized = normalizeRevSum(revRows);
  const invoiceCustomerSummary = buildInvoiceCustomerSummary(transactions);
  const yoyComparison = buildYoyComparison(sheetData.salesSumPrev ? sheetData.salesSumPrev.rows : [], salesTrend, revTrend, salesSumRows);
  const salesByCompany = buildSalesByCompany(transactions);
  const revenueByCompany = buildRevenueByCompany(revRows);
  const salesToRevenueRatio = buildSalesToRevenueRatio(salesTrend.monthly, revTrend.monthly);
  const zonaWilayah = buildZonaWilayah(kpiRows, transactions);
  const kabupatenMaster = ((sheetData.custAnalysis && sheetData.custAnalysis.rows) || [])
    .map(r => toStr((r.__row || [])[6]).trim().toUpperCase()).filter(Boolean);
  zonaWilayah.provinceZones = buildProvinceZones(zonaWilayah.wilayahData, kabupatenMaster);
  const topProducts = buildTopProducts(transactions);
  const stock = buildStock(stockRows, transactions);
  const poGudang = buildPoGudang(poRows);
  const delivery = buildDelivery(transactions);
  const ar = buildAR(arRows, invoiceCustomerSummary.totalSales);
  const returnComplaint = buildReturnComplaint(sheetData.retur ? sheetData.retur.rows : [], sheetData.complaint, invoiceCustomerSummary.totalSales);
  const customerFrequency = buildCustomerFrequency(transactions);
  const customerUnikTrend = buildCustomerUnikTrend(transactions);
  const fiberOptic1Core = buildFiberOptic1Core(transactions);
  const invoiceTargetKpi = buildInvoiceTargetFromKpiSheet(kpiRows);
  const kpiPersonel = computeKpiPersonelMetrics(
    sheetData.kpiPersonel ? sheetData.kpiPersonel.rows : [],
    sheetData.kpiDinas ? sheetData.kpiDinas.rows : []
  );

  return {
    transactions, salesTrend, revTrend, revAllNormalized, invoiceCustomerSummary, yoyComparison,
    salesByCompany, revenueByCompany, salesToRevenueRatio, zonaWilayah,
    topProducts, stock, poGudang, delivery, ar, customerFrequency, customerUnikTrend, fiberOptic1Core, invoiceTargetKpi,
    kpiPersonel, returnComplaint,
    generatedAt: new Date(),
  };
}
