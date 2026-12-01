/* =========================================================
   ESTADO GLOBAL Y PERSISTENCIA
   ========================================================= */
const STORAGE_KEY_SALES = 'bios_sales_data_v3';
const STORAGE_KEY_CLIENTS = 'bios_clients_master_v3';
const STORAGE_KEY_CONFIG = 'bios_ui_config_v3';
const STORAGE_KEY_PROJECTION = 'bios_projection_v3';

let appState = {
  fileName: 'Sin archivo cargado',
  omittedRowsCount: 0,
  salesData: [],
  clientsData: [],
  clientsPurchaseFilter: 'ALL', // 'ALL' | 'WITH_PURCHASES' | 'NO_PURCHASES'
  clientsSort: {
    field: 'nombre',
    direction: 'asc'
  },
  categories: [],
  latestMetrics: {},
  projection: {
    selectedMonth: '',
    diasTotales: 24,
    diasTranscurridos: 14,
    budgets: {
      'POLLO': { kilos: 7418, dinero: 116700083 },
      'CARNES FRIAS': { kilos: 4500, dinero: 65000000 }
    }
  },
  config: {
    companyTitle: 'Control +BIOS',
    themeMode: 'light',
    accentColor: '#1D4ED8',
    compactTable: false,
    sidebarCollapsed: false,
    customLogo: ''
  }
};

const MONTH_NAMES_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const formatCOP = (val) => new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0
}).format(val || 0);

const formatNumber = (val, decimals = 1) => new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: decimals,
  maximumFractionDigits: decimals
}).format(val || 0);

function escapeHTML(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCurrentMonthValue(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthStr) {
  if (!monthStr || !monthStr.includes('-')) return '';
  const [year, month] = monthStr.split('-').map(Number);
  return `${MONTH_NAMES_ES[month - 1]} ${year}`;
}

/* =========================================================
   UTILIDADES DE FECHAS Y CÁLCULO DE INACTIVIDAD ("HACE CUÁNTO")
   ========================================================= */
function parseExcelDateToISO(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') return '';

  // Número serial de Excel (días desde 1899-12-30)
  if (typeof rawVal === 'number' && rawVal > 20000 && rawVal < 80000) {
    const utcDays = Math.floor(rawVal - 25569);
    const dt = new Date(utcDays * 86400 * 1000);
    if (!isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const str = String(rawVal).trim();
  if (!str) return '';

  // YYYY-MM-DD o YYYY/MM/DD
  let match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY o DD-MM-YYYY
  match = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (match) {
    return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

function formatDisplayDate(isoStr) {
  if (!isoStr || !isoStr.includes('-')) return '';
  const [y, m, d] = isoStr.split('-');
  return `${d}/${m}/${y}`;
}

function getElapsedDaysFromISO(isoStr) {
  if (!isoStr || !isoStr.includes('-')) return null;
  const [y, m, d] = isoStr.split('-').map(Number);
  if (!y || !m || !d) return null;

  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = today.getTime() - target.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

function formatRelativeRecency(daysDiff, isoDate) {
  if (daysDiff === null || daysDiff === undefined) return 'Sin registro de fecha';
  const dateSuffix = isoDate ? ` (${formatDisplayDate(isoDate)})` : '';

  if (daysDiff <= 0) return `Hoy${dateSuffix}`;
  if (daysDiff === 1) return `Ayer${dateSuffix}`;
  if (daysDiff < 30) return `Hace ${daysDiff} días${dateSuffix}`;

  const months = Math.floor(daysDiff / 30);
  const remDays = daysDiff % 30;
  if (months < 12) {
    const mLabel = months === 1 ? '1 mes' : `${months} meses`;
    return remDays > 0
      ? `Hace ${mLabel} y ${remDays} d.${dateSuffix}`
      : `Hace ${mLabel}${dateSuffix}`;
  }

  const years = Math.floor(daysDiff / 365);
  const yLabel = years === 1 ? '1 año' : `${years} años`;
  return `Hace más de ${yLabel}${dateSuffix}`;
}

/* =========================================================
   CALENDARIO HÁBIL COLOMBIA (LUNES A SÁBADO SIN FESTIVOS)
   ========================================================= */
function getEasterDate(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

function nextMonday(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  if (day === 1) return d;
  const diff = day === 0 ? 1 : 8 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getColombianHolidays(year) {
  const holidays = new Set();
  const add = (dt) => holidays.add(toISODate(dt));

  add(new Date(year, 0, 1));   // Año Nuevo
  add(new Date(year, 4, 1));   // Día del Trabajo
  add(new Date(year, 6, 20));  // Independencia
  add(new Date(year, 7, 7));   // Batalla de Boyacá
  add(new Date(year, 11, 8));  // Inmaculada Concepción
  add(new Date(year, 11, 25)); // Navidad

  add(nextMonday(new Date(year, 0, 6)));   // Reyes Magos
  add(nextMonday(new Date(year, 2, 19)));  // San José
  add(nextMonday(new Date(year, 5, 29)));  // San Pedro y San Pablo
  add(nextMonday(new Date(year, 7, 15)));  // Asunción de la Virgen
  add(nextMonday(new Date(year, 9, 12)));  // Día de la Raza
  add(nextMonday(new Date(year, 10, 1)));  // Todos los Santos
  add(nextMonday(new Date(year, 10, 11))); // Independencia de Cartagena

  const easter = getEasterDate(year);
  add(addDays(easter, -3));              // Jueves Santo
  add(addDays(easter, -2));              // Viernes Santo
  add(nextMonday(addDays(easter, 39)));  // Ascensión del Señor
  add(nextMonday(addDays(easter, 60)));  // Corpus Christi
  add(nextMonday(addDays(easter, 68)));  // Sagrado Corazón

  return holidays;
}

function getBusinessDaysStats(monthStr) {
  const now = new Date();
  const currentYM = getCurrentMonthValue(now);
  const targetYM = monthStr || currentYM;
  const [year, monthNum] = targetYM.split('-').map(Number);
  const monthIndex = monthNum - 1;

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const holidays = getColombianHolidays(year);

  let totalHabiles = 0;
  let transcurridos = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const current = new Date(year, monthIndex, day);
    const isSunday = current.getDay() === 0;
    const isHoliday = holidays.has(toISODate(current));

    if (!isSunday && !isHoliday) {
      totalHabiles++;
      if (targetYM === currentYM && day <= now.getDate()) {
        transcurridos++;
      }
    }
  }

  if (targetYM < currentYM) {
    transcurridos = totalHabiles;
  } else if (targetYM > currentYM) {
    transcurridos = 1;
  } else {
    transcurridos = Math.max(1, transcurridos);
  }

  return {
    monthStr: targetYM,
    monthLabel: formatMonthLabel(targetYM),
    totalHabiles,
    transcurridos,
    faltantes: Math.max(0, totalHabiles - transcurridos)
  };
}

/* =========================================================
   NAVEGACIÓN Y MENÚ LATERAL (ESCRITORIO Y MÓVIL)
   ========================================================= */
function toggleSidebarMenu() {
  const isMobile = window.innerWidth <= 900;
  const sidebar = document.getElementById('mainSidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const shell = document.getElementById('appShell');

  if (isMobile) {
    if (sidebar) sidebar.classList.toggle('open');
    if (backdrop) backdrop.classList.toggle('active');
  } else {
    appState.config.sidebarCollapsed = !appState.config.sidebarCollapsed;
    if (shell) shell.classList.toggle('sidebar-collapsed', appState.config.sidebarCollapsed);
    saveConfigToStorage();
  }
}

function closeMobileMenu() {
  const sidebar = document.getElementById('mainSidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (sidebar) sidebar.classList.remove('open');
  if (backdrop) backdrop.classList.remove('active');
}

function switchView(viewId) {
  document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.remove('active'));

  const target = document.getElementById(viewId);
  if (target) target.classList.add('active');

  const activeBtn = document.querySelector(`.nav-item[data-view="${viewId}"]`);
  if (activeBtn) activeBtn.classList.add('active');

  closeMobileMenu();

  if (viewId === 'view-proyeccion') {
    renderProjectionCards();
    calculateProjection();
  }
  if (viewId === 'view-comision') {
    calculateProjection();
    syncProjectionToCommission();
  }
  if (viewId === 'view-analisis') {
    renderAnalysisView();
  }
  if (viewId === 'view-clientes') {
    populateClientsTypeFilter();
    renderClientsView();
  }
}

/* =========================================================
   UTILIDADES DE LECTURA EXCEL (COMPARTIDAS)
   ========================================================= */
function parseExcelNumber(raw) {
  if (typeof raw === 'number') return raw;
  if (!raw) return 0;
  let str = String(raw).replace(/[$\s]/g, '');
  if (str.includes(',') && str.includes('.')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  return parseFloat(str) || 0;
}

function normalizeHeaderKey(key) {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function normalizeDocId(rawId) {
  return String(rawId || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .replace(/^0+/, '')
    .toLowerCase();
}

function normalizeTextMatch(rawText) {
  return String(rawText || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getColValue(row, expectedNames) {
  const names = Array.isArray(expectedNames) ? expectedNames : [expectedNames];
  const keys = Object.keys(row);

  for (const expected of names) {
    const exactMatch = keys.find(k => k.trim().toLowerCase() === expected.trim().toLowerCase());
    if (exactMatch !== undefined) return row[exactMatch];
  }

  for (const expected of names) {
    const normExpected = normalizeHeaderKey(expected);
    const flexMatch = keys.find(k => normalizeHeaderKey(k) === normExpected);
    if (flexMatch !== undefined) return row[flexMatch];
  }

  return '';
}

/* =========================================================
   VISTA 1: IMPORTE DE EXCEL Y FILTRO ESTRICTO SEGMENTOS +BIOS
   ========================================================= */
function initImportListeners() {
  const fileInput = document.getElementById('excelFileInput');
  const dropZone = document.getElementById('dropZone');

  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) processExcelFile(e.target.files[0]);
    });
  }

  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files.length > 0) processExcelFile(e.dataTransfer.files[0]);
    });
  }
}

function hasValidSegmentoBios(value) {
  if (value === null || value === undefined) return false;
  const cleaned = String(value).trim();
  if (cleaned === '') return false;
  const invalidTokens = ['null', 'undefined', 'n/a', 'na', '-', 'sin segmento'];
  return !invalidTokens.includes(cleaned.toLowerCase());
}

function ingestRawRows(rawRows, sourceName) {
  let omitted = 0;
  const validRecords = [];

  rawRows.forEach(row => {
    const rawSegmento = getColValue(row, ['SEGMENTOS +BIOS', 'SEGMENTO +BIOS']);

    if (!hasValidSegmentoBios(rawSegmento)) {
      omitted++;
      return;
    }

    const rawFecha = getColValue(row, [
      'Fecha', 'Fecha factura', 'Fecha doc.', 'Fecha documento',
      'Fec. doc.', 'Fecha contabilizacion', 'Fecha contabilización', 'Date'
    ]);

    validRecords.push({
      cliente: String(getColValue(row, ['Cliente factura'])).trim(),
      razonSocial: String(getColValue(row, ['Razón social cliente factura', 'Razon social cliente factura'])).trim(),
      segmento: String(rawSegmento).trim(),
      centroOperacion: String(getColValue(row, ['Desc. C.O.', 'Desc CO'])).trim() || 'SIN C.O.',
      kilos: parseExcelNumber(getColValue(row, ['Peso en PKIL'])),
      subtotal: parseExcelNumber(getColValue(row, ['Valor subtotal local'])),
      fecha: parseExcelDateToISO(rawFecha)
    });
  });

  appState.salesData = validRecords;
  appState.omittedRowsCount = omitted;
  appState.fileName = sourceName;

  syncClientLastPurchaseDatesFromSales();
  saveSalesToStorage();
  refreshAllDataViews();

  const omittedText = omitted > 0
    ? ` Se excluyeron ${omitted} fila(s) sin dato en SEGMENTOS +BIOS.`
    : ' Todas las filas contenían SEGMENTOS +BIOS válido.';

  showImportFeedback(
    `Archivo "${sourceName}" procesado: ${validRecords.length} registros cargados.${omittedText}`,
    validRecords.length > 0 ? 'ok' : 'warn'
  );
}

function processExcelFile(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      if (rawRows.length === 0) {
        showImportFeedback('El archivo está vacío o no contiene filas legibles.', 'warn');
        return;
      }

      ingestRawRows(rawRows, file.name);
    } catch (err) {
      console.error(err);
      showImportFeedback('No se pudo leer el archivo. Verifica que sea un Excel válido sin contraseña.', 'warn');
    }
  };
  reader.readAsArrayBuffer(file);
}

function showImportFeedback(msg, type) {
  const banner = document.getElementById('importFeedback');
  banner.textContent = msg;
  banner.className = `feedback-banner ${type === 'ok' ? 'badge-ok' : 'badge-warn'}`;
}

function loadSampleData() {
  const todayISO = toISODate(new Date());
  const mockExcelRows = [
    { 'Cliente factura': '900123451', 'Razón social cliente factura': 'SUPERMERCADOS LA CANASTA S.A.', 'SEGMENTOS +BIOS': 'POLLO', 'Desc. C.O.': 'C.O. MEDELLIN', 'Peso en PKIL': 3250.5, 'Valor subtotal local': 39850000, 'Fecha': todayISO },
    { 'Cliente factura': '900887112', 'Razón social cliente factura': 'CARNICOS DEL VALLE LTDA', 'SEGMENTOS +BIOS': 'CARNES FRIAS', 'Desc. C.O.': 'C.O. ENVIGADO', 'Peso en PKIL': 1820.0, 'Valor subtotal local': 28900000, 'Fecha': todayISO },
    { 'Cliente factura': '800999111', 'Razón social cliente factura': 'CLIENTE SIN SEGMENTO S.A.S', 'SEGMENTOS +BIOS': '', 'Desc. C.O.': 'C.O. MEDELLIN', 'Peso en PKIL': 500.0, 'Valor subtotal local': 6500000 },
    { 'Cliente factura': '890441209', 'Razón social cliente factura': 'DISTRIBUIDORA EL PORVENIR', 'SEGMENTOS +BIOS': 'POLLO', 'Desc. C.O.': 'C.O. ITAGUI', 'Peso en PKIL': 2100.2, 'Valor subtotal local': 25200000, 'Fecha': todayISO },
    { 'Cliente factura': '901223998', 'Razón social cliente factura': 'RESTAURANTES SABOR PAISA', 'SEGMENTOS +BIOS': 'CARNES FRÍAS', 'Desc. C.O.': 'C.O. MEDELLIN', 'Peso en PKIL': 1140.0, 'Valor subtotal local': 18100000, 'Fecha': todayISO }
  ];

  ingestRawRows(mockExcelRows, 'Reporte_Ventas_BIOS_Demo.xlsx');
}

function clearSalesData() {
  appState.salesData = [];
  appState.omittedRowsCount = 0;
  appState.fileName = 'Sin archivo cargado';
  localStorage.removeItem(STORAGE_KEY_SALES);
  document.getElementById('importFeedback').classList.add('hidden');
  document.getElementById('excelFileInput').value = '';
  refreshAllDataViews();
}

function refreshAllDataViews() {
  updateSidebarStatus();
  renderImportKPIs();
  renderImportTable();
  populateAnalysisFilters();
  renderProjectionCards();
  calculateProjection();
  syncProjectionToCommission();
  renderAnalysisView();
  populateClientsTypeFilter();
  renderClientsView();
}

function updateSidebarStatus() {
  const dot = document.getElementById('statusDot');
  const countEl = document.getElementById('statusRowsCount');
  const fileEl = document.getElementById('statusFileName');
  const count = appState.salesData.length;

  dot.className = count > 0 ? 'status-dot loaded' : 'status-dot empty';
  countEl.textContent = `${count} registros activos`;
  fileEl.textContent = appState.fileName;
}

function renderImportKPIs() {
  const data = appState.salesData;
  const uniqueClients = new Set(data.map(d => d.cliente || d.razonSocial)).size;
  const totalKilos = data.reduce((acc, r) => acc + r.kilos, 0);
  const totalMoney = data.reduce((acc, r) => acc + r.subtotal, 0);

  document.getElementById('impTotalRows').textContent = data.length;
  document.getElementById('impOmittedRows').textContent = appState.omittedRowsCount;
  document.getElementById('impUniqueClients').textContent = uniqueClients;
  document.getElementById('impTotalKilos').textContent = `${formatNumber(totalKilos)} kg`;
  document.getElementById('impTotalMoney').textContent = formatCOP(totalMoney);
}

function renderImportTable() {
  const tbody = document.getElementById('importTableBody');
  const query = (document.getElementById('importSearchInput').value || '').toLowerCase();

  const filtered = appState.salesData.filter(r =>
    r.cliente.toLowerCase().includes(query) ||
    r.razonSocial.toLowerCase().includes(query) ||
    r.segmento.toLowerCase().includes(query) ||
    r.centroOperacion.toLowerCase().includes(query)
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No hay registros válidos para mostrar.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.slice(0, 120).map(r => `
    <tr>
      <td class="mono">${escapeHTML(r.cliente)}</td>
      <td><strong>${escapeHTML(r.razonSocial)}</strong></td>
      <td><span class="badge badge-ok">${escapeHTML(r.segmento)}</span></td>
      <td>${escapeHTML(r.centroOperacion)}</td>
      <td class="text-right mono">${formatNumber(r.kilos)}</td>
      <td class="text-right mono"><strong>${formatCOP(r.subtotal)}</strong></td>
    </tr>
  `).join('');
}

/* =========================================================
   VISTA 2: PROYECCIÓN AL DÍA POR SEGMENTO (KILOS, DINERO Y PRECIO)
   ========================================================= */
function normalizeSegmentKey(rawSeg) {
  const clean = String(rawSeg || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  if (clean.includes('POLLO')) return 'POLLO';
  if (clean.includes('CARNES') && clean.includes('FRIA')) return 'CARNES FRIAS';
  return clean;
}

function getSegmentDisplayLabel(segKey) {
  if (segKey === 'POLLO') return 'Pollo';
  if (segKey === 'CARNES FRIAS') return 'Carnes Frías';
  return segKey;
}

function updatePeriodBadges(diasHabilesMes, diasHabilesTranscurridos, diasHabilesFaltantes) {
  const monthInput = document.getElementById('projMonthSelector');
  const selectedMonth = (monthInput && monthInput.value) || appState.projection.selectedMonth || getCurrentMonthValue();
  const monthLabel = formatMonthLabel(selectedMonth);

  const monthBadge = document.getElementById('projMonthInfoBadge');
  if (monthBadge) {
    monthBadge.textContent = `${monthLabel} · ${diasHabilesMes} días hábiles`;
  }

  const summaryBadge = document.getElementById('projDaysSummaryBadge');
  if (summaryBadge) {
    summaryBadge.textContent = `${monthLabel} · Lun-Sáb: ${diasHabilesTranscurridos} de ${diasHabilesMes} días (${diasHabilesFaltantes} faltantes)`;
  }
}

function handleMonthChange() {
  const monthInput = document.getElementById('projMonthSelector');
  const stats = getBusinessDaysStats(monthInput ? monthInput.value : '');

  document.getElementById('projDiasTotales').value = stats.totalHabiles;
  document.getElementById('projDiasTranscurridos').value = stats.transcurridos;
  document.getElementById('projDiasFaltantes').value = stats.faltantes;

  appState.projection.selectedMonth = stats.monthStr;
  appState.projection.diasTotales = stats.totalHabiles;
  appState.projection.diasTranscurridos = stats.transcurridos;
  saveProjectionToStorage();

  calculateProjection();
  syncProjectionToCommission();
}

function handleDaysChange() {
  const totales = Math.max(1, parseInt(document.getElementById('projDiasTotales').value) || 1);
  const transcurridos = Math.max(1, parseInt(document.getElementById('projDiasTranscurridos').value) || 1);
  const faltantes = Math.max(0, totales - transcurridos);

  document.getElementById('projDiasFaltantes').value = faltantes;
  updatePeriodBadges(totales, transcurridos, faltantes);

  appState.projection.diasTotales = totales;
  appState.projection.diasTranscurridos = transcurridos;
  saveProjectionToStorage();

  calculateProjection();
  syncProjectionToCommission();
}

function updateSegmentBudget(segKey, field, rawVal) {
  if (!appState.projection.budgets[segKey]) {
    appState.projection.budgets[segKey] = { kilos: 0, dinero: 0 };
  }
  appState.projection.budgets[segKey][field] = parseFloat(rawVal) || 0;
  saveProjectionToStorage();
  calculateProjection();
  syncProjectionToCommission();
}

function renderProjectionCards() {
  const container = document.getElementById('segmentProjectionsContainer');
  const orderedKeys = ['POLLO', 'CARNES FRIAS'];

  appState.salesData.forEach(row => {
    const key = normalizeSegmentKey(row.segmento);
    if (key && !orderedKeys.includes(key)) {
      orderedKeys.push(key);
    }
  });

  container.innerHTML = orderedKeys.map((segKey, idx) => {
    const budget = appState.projection.budgets[segKey] || { kilos: 0, dinero: 0 };
    const label = getSegmentDisplayLabel(segKey);

    return `
      <div class="seg-proj-card">
        <div class="seg-proj-header">
          <div class="seg-proj-title">
            <span class="badge">SEGMENTO +BIOS</span>
            <h3>${escapeHTML(label)}</h3>
          </div>
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span id="segAccumSummary_${idx}" class="badge badge-ok mono">Acumulado: 0,0 kg | $0</span>
            <button type="button" class="btn-secondary" style="padding:5px 10px; font-size:12px;" onclick="sendToCommissionAndOpen()">
              Llevar a Comisiones →
            </button>
          </div>
        </div>

        <div class="seg-dual-grid">
          <!-- BLOQUE VOLUMEN (KILOS PKIL) -->
          <div class="metric-box">
            <div class="metric-box-header">
              <h4>Presupuesto y Proyección en Kilos (PKIL)</h4>
              <span id="segKilosBadge_${idx}" class="badge">Proy: 0.0%</span>
            </div>
            <div class="budget-input-row">
              <div class="field">
                <label>Presupuesto Manual Kilos - ${escapeHTML(label)} (sin puntos)</label>
                <input type="number" step="1" class="mono" value="${budget.kilos}"
                       oninput="updateSegmentBudget('${segKey}', 'kilos', this.value)">
              </div>
            </div>
            <div class="calc-results-grid">
              <div class="calc-stat">
                <span class="calc-stat-label">Acumulado Real (Excel)</span>
                <strong id="segKilosReal_${idx}" class="calc-stat-val mono">0,0 kg</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cumplimiento del Día (vs Faltantes)</span>
                <strong id="segKilosDia_${idx}" class="calc-stat-val mono">0,0 kg / día</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cumplimiento Porcentual del Día</span>
                <strong id="segKilosPctDia_${idx}" class="calc-stat-val mono">0.00%</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cierre Estimado Mes (Kilos)</span>
                <strong id="segKilosCierre_${idx}" class="calc-stat-val mono">0,0 kg</strong>
              </div>
              <div class="calc-stat full-span">
                <span class="calc-stat-label">Proyección del Mes (% sobre Presupuesto)</span>
                <strong id="segKilosProyMes_${idx}" class="calc-stat-val mono accent-text">0.00%</strong>
              </div>
            </div>
            <div class="progress-track">
              <div id="segKilosBar_${idx}" class="progress-fill" style="width: 0%"></div>
            </div>
          </div>

          <!-- BLOQUE INGRESOS (DINERO $ COP) -->
          <div class="metric-box">
            <div class="metric-box-header">
              <h4>Presupuesto y Proyección en Dinero ($ COP)</h4>
              <span id="segDineroBadge_${idx}" class="badge">Proy: 0.0%</span>
            </div>
            <div class="budget-input-row">
              <div class="field">
                <label>Presupuesto Manual Dinero - ${escapeHTML(label)} ($ COP sin puntos)</label>
                <input type="number" step="1000" class="mono" value="${budget.dinero}"
                       oninput="updateSegmentBudget('${segKey}', 'dinero', this.value)">
              </div>
            </div>
            <div class="calc-results-grid">
              <div class="calc-stat">
                <span class="calc-stat-label">Acumulado Real (Excel)</span>
                <strong id="segDineroReal_${idx}" class="calc-stat-val mono">$0</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cumplimiento del Día (vs Faltantes)</span>
                <strong id="segDineroDia_${idx}" class="calc-stat-val mono">$0 / día</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cumplimiento Porcentual del Día</span>
                <strong id="segDineroPctDia_${idx}" class="calc-stat-val mono">0.00%</strong>
              </div>
              <div class="calc-stat">
                <span class="calc-stat-label">Cierre Estimado Mes ($)</span>
                <strong id="segDineroCierre_${idx}" class="calc-stat-val mono">$0</strong>
              </div>
              <div class="calc-stat full-span">
                <span class="calc-stat-label">Proyección del Mes (% sobre Presupuesto)</span>
                <strong id="segDineroProyMes_${idx}" class="calc-stat-val mono accent-text">0.00%</strong>
              </div>
            </div>
            <div class="progress-track">
              <div id="segDineroBar_${idx}" class="progress-fill" style="width: 0%"></div>
            </div>
          </div>
        </div>

        <!-- BLOQUE PRECIO PROMEDIO ($/KG) AUTOMÁTICO -->
        <div class="metric-box" style="margin-top: 14px;">
          <div class="metric-box-header">
            <h4>Presupuesto y Cumplimiento en Precio Promedio ($ / kg)</h4>
            <span id="segPrecioBadge_${idx}" class="badge">Cumpl. Precio: 0.00%</span>
          </div>
          <div class="calc-results-grid" style="grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));">
            <div class="calc-stat">
              <span class="calc-stat-label">Precio Presupuestado ($ Ppto / Kg Ppto)</span>
              <strong id="segPrecioPpto_${idx}" class="calc-stat-val mono">$0 / kg</strong>
            </div>
            <div class="calc-stat">
              <span class="calc-stat-label">Precio Real / Proyectado ($ Real / Kg Real)</span>
              <strong id="segPrecioReal_${idx}" class="calc-stat-val mono">$0 / kg</strong>
            </div>
            <div class="calc-stat">
              <span class="calc-stat-label">Cumplimiento Precio (% para Comisión)</span>
              <strong id="segPrecioPct_${idx}" class="calc-stat-val mono accent-text">0.00%</strong>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  container.dataset.keys = JSON.stringify(orderedKeys);
}

function calculateProjection() {
  const container = document.getElementById('segmentProjectionsContainer');
  if (!container.dataset.keys) {
    renderProjectionCards();
  }

  const orderedKeys = JSON.parse(container.dataset.keys || '[]');
  const diasHabilesMes = Math.max(1, parseInt(document.getElementById('projDiasTotales').value) || 1);
  const diasHabilesTranscurridos = Math.max(1, parseInt(document.getElementById('projDiasTranscurridos').value) || 1);
  const diasHabilesFaltantes = Math.max(0, diasHabilesMes - diasHabilesTranscurridos);

  document.getElementById('projDiasFaltantes').value = diasHabilesFaltantes;
  updatePeriodBadges(diasHabilesMes, diasHabilesTranscurridos, diasHabilesFaltantes);

  const totalsBySeg = {};
  appState.salesData.forEach(row => {
    const key = normalizeSegmentKey(row.segmento);
    if (!totalsBySeg[key]) totalsBySeg[key] = { kilos: 0, dinero: 0 };
    totalsBySeg[key].kilos += row.kilos;
    totalsBySeg[key].dinero += row.subtotal;
  });

  appState.latestMetrics = {};

  orderedKeys.forEach((segKey, idx) => {
    const actual = totalsBySeg[segKey] || { kilos: 0, dinero: 0 };
    const budget = appState.projection.budgets[segKey] || { kilos: 0, dinero: 0 };

    const summaryEl = document.getElementById(`segAccumSummary_${idx}`);
    if (summaryEl) {
      summaryEl.textContent = `Acumulado: ${formatNumber(actual.kilos)} kg | ${formatCOP(actual.dinero)}`;
    }

    // --- KILOS ---
    const kCumplDia = diasHabilesFaltantes > 0
      ? (actual.kilos - budget.kilos) / diasHabilesFaltantes
      : (actual.kilos - budget.kilos);

    const kCumplPctDia = budget.kilos > 0 ? (actual.kilos / budget.kilos) * 100 : 0;
    const kCierreEstimadoMes = (actual.kilos / diasHabilesTranscurridos) * diasHabilesMes;
    const kProyMesPct = budget.kilos > 0 ? (kCierreEstimadoMes / budget.kilos) * 100 : 0;

    const kRealEl = document.getElementById(`segKilosReal_${idx}`);
    const kDiaEl = document.getElementById(`segKilosDia_${idx}`);
    const kPctDiaEl = document.getElementById(`segKilosPctDia_${idx}`);
    const kCierreEl = document.getElementById(`segKilosCierre_${idx}`);
    const kProyMesEl = document.getElementById(`segKilosProyMes_${idx}`);
    const kBarEl = document.getElementById(`segKilosBar_${idx}`);
    const kBadgeEl = document.getElementById(`segKilosBadge_${idx}`);

    if (kRealEl) kRealEl.textContent = `${formatNumber(actual.kilos)} kg`;
    if (kDiaEl) {
      kDiaEl.textContent = `${formatNumber(kCumplDia)} kg / día`;
      kDiaEl.className = `calc-stat-val mono ${kCumplDia >= 0 ? 'text-success' : 'text-danger'}`;
    }
    if (kPctDiaEl) kPctDiaEl.textContent = `${kCumplPctDia.toFixed(2)}%`;
    if (kCierreEl) kCierreEl.textContent = `${formatNumber(kCierreEstimadoMes)} kg`;
    if (kProyMesEl) kProyMesEl.textContent = `${kProyMesPct.toFixed(2)}%`;
    if (kBarEl) kBarEl.style.width = `${Math.min(100, Math.max(0, kCumplPctDia))}%`;
    if (kBadgeEl) {
      kBadgeEl.textContent = `Proy: ${kProyMesPct.toFixed(1)}%`;
      kBadgeEl.className = `badge ${kProyMesPct >= 100 ? 'badge-ok' : 'badge-warn'}`;
    }

    // --- DINERO ($ COP) ---
    const dCumplDia = diasHabilesFaltantes > 0
      ? (actual.dinero - budget.dinero) / diasHabilesFaltantes
      : (actual.dinero - budget.dinero);

    const dCumplPctDia = budget.dinero > 0 ? (actual.dinero / budget.dinero) * 100 : 0;
    const dCierreEstimadoMes = (actual.dinero / diasHabilesTranscurridos) * diasHabilesMes;
    const dProyMesPct = budget.dinero > 0 ? (dCierreEstimadoMes / budget.dinero) * 100 : 0;

    const dRealEl = document.getElementById(`segDineroReal_${idx}`);
    const dDiaEl = document.getElementById(`segDineroDia_${idx}`);
    const dPctDiaEl = document.getElementById(`segDineroPctDia_${idx}`);
    const dCierreEl = document.getElementById(`segDineroCierre_${idx}`);
    const dProyMesEl = document.getElementById(`segDineroProyMes_${idx}`);
    const dBarEl = document.getElementById(`segDineroBar_${idx}`);
    const dBadgeEl = document.getElementById(`segDineroBadge_${idx}`);

    if (dRealEl) dRealEl.textContent = formatCOP(actual.dinero);
    if (dDiaEl) {
      dDiaEl.textContent = `${formatCOP(dCumplDia)} / día`;
      dDiaEl.className = `calc-stat-val mono ${dCumplDia >= 0 ? 'text-success' : 'text-danger'}`;
    }
    if (dPctDiaEl) dPctDiaEl.textContent = `${dCumplPctDia.toFixed(2)}%`;
    if (dCierreEl) dCierreEl.textContent = formatCOP(dCierreEstimadoMes);
    if (dProyMesEl) dProyMesEl.textContent = `${dProyMesPct.toFixed(2)}%`;
    if (dBarEl) dBarEl.style.width = `${Math.min(100, Math.max(0, dCumplPctDia))}%`;
    if (dBadgeEl) {
      dBadgeEl.textContent = `Proy: ${dProyMesPct.toFixed(1)}%`;
      dBadgeEl.className = `badge ${dProyMesPct >= 100 ? 'badge-ok' : 'badge-warn'}`;
    }

    // --- PRECIO PROMEDIO ($/KG) ---
    const precioPresupuestado = budget.kilos > 0 ? (budget.dinero / budget.kilos) : 0;
    const precioReal = actual.kilos > 0 ? (actual.dinero / actual.kilos) : 0;
    const precioCumplPct = precioPresupuestado > 0 ? (precioReal / precioPresupuestado) * 100 : 0;

    const pPptoEl = document.getElementById(`segPrecioPpto_${idx}`);
    const pRealEl = document.getElementById(`segPrecioReal_${idx}`);
    const pPctEl = document.getElementById(`segPrecioPct_${idx}`);
    const pBadgeEl = document.getElementById(`segPrecioBadge_${idx}`);

    if (pPptoEl) pPptoEl.textContent = `${formatCOP(precioPresupuestado)} / kg`;
    if (pRealEl) pRealEl.textContent = `${formatCOP(precioReal)} / kg`;
    if (pPctEl) pPctEl.textContent = `${precioCumplPct.toFixed(2)}%`;
    if (pBadgeEl) {
      pBadgeEl.textContent = `Cumpl. Precio: ${precioCumplPct.toFixed(2)}%`;
      pBadgeEl.className = `badge ${precioCumplPct >= 100 ? 'badge-ok' : 'badge-warn'}`;
    }

    appState.latestMetrics[segKey] = {
      dineroPct: Number(dProyMesPct.toFixed(2)),
      kilosPct: Number(kProyMesPct.toFixed(2)),
      precioPct: Number(precioCumplPct.toFixed(2))
    };
  });
}

/* =========================================================
   PUENTE AUTOMÁTICO: PROYECCIÓN (VISTA 2) -> COMISIONES (VISTA 3)
   ========================================================= */
function syncProjectionToCommission() {
  if (!appState.categories || appState.categories.length === 0) return;

  let updatedAny = false;

  appState.categories.forEach(cat => {
    const catNorm = normalizeSegmentKey(cat.name);
    const metrics = appState.latestMetrics[catNorm];

    if (metrics) {
      cat.dinero = metrics.dineroPct;
      cat.kilos = metrics.kilosPct;
      cat.precio = metrics.precioPct;
      updatedAny = true;
    }
  });

  if (updatedAny) {
    renderCategories();
    calculateAll();
  }
}

function sendToCommissionAndOpen() {
  calculateProjection();
  syncProjectionToCommission();
  switchView('view-comision');
}

/* =========================================================
   VISTA 3: CÁLCULO DE COMISIÓN
   ========================================================= */
const defaultCategoryNames = [
  "Categoría 1 (Carnes Frías)",
  "Categoría 2 (Pollo)",
  "Categoría 3 (Pescados)",
  "Categoría 4 (Adicional)"
];

function setupCategories() {
  const count = parseInt(document.getElementById('categoryCount').value);
  const oldCategories = [...appState.categories];
  appState.categories = [];

  for (let i = 0; i < count; i++) {
    appState.categories.push({
      name: oldCategories[i] ? oldCategories[i].name : defaultCategoryNames[i],
      dinero: oldCategories[i] ? oldCategories[i].dinero : 100,
      kilos: oldCategories[i] ? oldCategories[i].kilos : 100,
      precio: oldCategories[i] ? oldCategories[i].precio : 100
    });
  }
  syncProjectionToCommission();
  renderCategories();
  calculateAll();
}

function renderCategories() {
  const container = document.getElementById('categoriesContainer');
  container.innerHTML = appState.categories.map((cat, index) => `
    <div class="cat-card">
      <div class="cat-card-header">
        <input type="text" class="cat-name-input" value="${escapeHTML(cat.name)}" oninput="updateCatName(${index}, this.value)">
        <span id="catBadge_${index}" class="badge">Logro: 0% | Pago: 0%</span>
      </div>
      <div class="cat-inputs">
        <div class="field">
          <label>Dinero (%)</label>
          <input type="number" step="0.01" class="mono" value="${cat.dinero}" oninput="updateCatField(${index}, 'dinero', this.value)">
        </div>
        <div class="field">
          <label>Kilos (%)</label>
          <input type="number" step="0.01" class="mono" value="${cat.kilos}" oninput="updateCatField(${index}, 'kilos', this.value)">
        </div>
        <div class="field">
          <label>Precio (%)</label>
          <input type="number" step="0.01" class="mono" value="${cat.precio}" oninput="updateCatField(${index}, 'precio', this.value)">
        </div>
      </div>
      <div class="cat-subtotal">
        Subtotal Categoría: <span id="catSubtotal_${index}" class="mono accent-text">$0</span>
      </div>
    </div>
  `).join('');
}

function updateCatName(index, val) {
  appState.categories[index].name = val;
  syncProjectionToCommission();
}

function updateCatField(index, field, val) {
  appState.categories[index][field] = parseFloat(val) || 0;
  calculateAll();
}

function getTable2Payout(fulfillment) {
  if (fulfillment < 80) return 0;
  if (fulfillment >= 120) return 130;
  if (fulfillment >= 110) return 125;
  if (fulfillment >= 105) return 115;
  if (fulfillment >= 100) return 105;
  if (fulfillment >= 85) return fulfillment;
  if (fulfillment >= 80) return 80;
  return fulfillment;
}

function calculateAll() {
  const baseSalary = parseFloat(document.getElementById('baseSalary').value) || 0;
  const count = appState.categories.length;
  const categoryWeight = 1 / count;

  const rawWD = parseFloat(document.getElementById('weightDinero').value) || 0;
  const rawWK = parseFloat(document.getElementById('weightKilos').value) || 0;
  const rawWP = parseFloat(document.getElementById('weightPrecio').value) || 0;

  const sumWeights = Math.round((rawWD + rawWK + rawWP) * 100) / 100;
  const warningEl = document.getElementById('weightWarning');
  if (sumWeights !== 100) {
    warningEl.textContent = `Suman ${sumWeights}% (deben sumar 100%)`;
    warningEl.classList.remove('hidden');
  } else {
    warningEl.classList.add('hidden');
  }

  const wDinero = rawWD / 100;
  const wKilos = rawWK / 100;
  const wPrecio = rawWP / 100;

  let totalWeightedFulfillment = 0;
  let totalWeightedPayout = 0;

  appState.categories.forEach((cat, index) => {
    const catFulfillment = (cat.dinero * wDinero) + (cat.kilos * wKilos) + (cat.precio * wPrecio);
    const catPayoutRate = getTable2Payout(catFulfillment);

    totalWeightedFulfillment += catFulfillment * categoryWeight;
    totalWeightedPayout += catPayoutRate * categoryWeight;

    const subtotalAmount = baseSalary * categoryWeight * (catPayoutRate / 100);

    const badge = document.getElementById(`catBadge_${index}`);
    if (badge) {
      badge.textContent = `Logro: ${catFulfillment.toFixed(1)}% | Pago: ${catPayoutRate.toFixed(1)}%`;
      badge.className = `badge ${catPayoutRate === 0 ? 'badge-warn' : (catPayoutRate >= 100 ? 'badge-ok' : '')}`;
    }

    const subtotalEl = document.getElementById(`catSubtotal_${index}`);
    if (subtotalEl) subtotalEl.textContent = formatCOP(subtotalAmount);
  });

  const finalAmount = baseSalary * (totalWeightedPayout / 100);
  const formattedMoney = formatCOP(finalAmount);

  document.getElementById('globalFulfillment').textContent = `${totalWeightedFulfillment.toFixed(2)}%`;
  document.getElementById('globalPayout').textContent = `${totalWeightedPayout.toFixed(2)}%`;
  document.getElementById('finalCommission').textContent = formattedMoney;
  document.getElementById('headerTotalAmount').textContent = formattedMoney;
}

/* =========================================================
   VISTA 4: ANÁLISIS DE VENTAS POR CLIENTE
   ========================================================= */
function populateAnalysisFilters() {
  const segSelect = document.getElementById('filterSegmento');
  const coSelect = document.getElementById('filterCO');

  const segmentos = [...new Set(appState.salesData.map(r => r.segmento))].sort();
  const cos = [...new Set(appState.salesData.map(r => r.centroOperacion))].sort();

  segSelect.innerHTML = '<option value="ALL">Todos los segmentos</option>' +
    segmentos.map(s => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');

  coSelect.innerHTML = '<option value="ALL">Todos los C.O.</option>' +
    cos.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
}

function getGroupedClients() {
  const segFilter = document.getElementById('filterSegmento').value;
  const coFilter = document.getElementById('filterCO').value;
  const sortBy = document.getElementById('sortAnalysisBy').value;

  const filtered = appState.salesData.filter(r =>
    (segFilter === 'ALL' || r.segmento === segFilter) &&
    (coFilter === 'ALL' || r.centroOperacion === coFilter)
  );

  const clientMap = {};
  filtered.forEach(r => {
    const key = r.cliente || r.razonSocial;
    if (!clientMap[key]) {
      clientMap[key] = {
        cliente: r.cliente,
        razonSocial: r.razonSocial,
        segmento: r.segmento,
        centroOperacion: r.centroOperacion,
        kilos: 0,
        subtotal: 0
      };
    }
    clientMap[key].kilos += r.kilos;
    clientMap[key].subtotal += r.subtotal;
  });

  const list = Object.values(clientMap).map(c => ({
    ...c,
    precioPromedio: c.kilos > 0 ? c.subtotal / c.kilos : 0
  }));

  list.sort((a, b) => b[sortBy] - a[sortBy]);
  return list;
}

function renderAnalysisView() {
  const clients = getGroupedClients();
  const totalMoney = clients.reduce((sum, c) => sum + c.subtotal, 0);

  document.getElementById('analysisClientCount').textContent = `${clients.length} clientes`;

  const segContainer = document.getElementById('segmentBarsContainer');
  if (clients.length === 0) {
    segContainer.innerHTML = `<p class="muted-text">No hay registros para los filtros seleccionados.</p>`;
  } else {
    const segTotals = {};
    clients.forEach(c => {
      segTotals[c.segmento] = (segTotals[c.segmento] || 0) + c.subtotal;
    });

    const sortedSegs = Object.entries(segTotals).sort((a, b) => b[1] - a[1]);
    segContainer.innerHTML = sortedSegs.map(([seg, val]) => {
      const pct = totalMoney > 0 ? (val / totalMoney) * 100 : 0;
      return `
        <div class="seg-bar-item">
          <strong>${escapeHTML(seg)}</strong>
          <div class="seg-bar-track">
            <div class="seg-bar-fill" style="width: ${pct}%"></div>
          </div>
          <span class="text-right mono">${formatCOP(val)} (${pct.toFixed(1)}%)</span>
        </div>
      `;
    }).join('');
  }

  const tbody = document.getElementById('analysisTableBody');
  if (clients.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="empty-cell">Sin registros para analizar.</td></tr>`;
    return;
  }

  tbody.innerHTML = clients.map((c, idx) => {
    const share = totalMoney > 0 ? (c.subtotal / totalMoney) * 100 : 0;
    return `
      <tr>
        <td class="mono">${idx + 1}</td>
        <td class="mono">${escapeHTML(c.cliente)}</td>
        <td><strong>${escapeHTML(c.razonSocial)}</strong></td>
        <td><span class="badge">${escapeHTML(c.segmento)}</span></td>
        <td>${escapeHTML(c.centroOperacion)}</td>
        <td class="text-right mono">${formatNumber(c.kilos)}</td>
        <td class="text-right mono">${formatCOP(c.precioPromedio)}</td>
        <td class="text-right mono"><strong>${formatCOP(c.subtotal)}</strong></td>
        <td class="text-right mono">${share.toFixed(1)}%</td>
      </tr>
    `;
  }).join('');
}

function exportAnalysisCSV() {
  const clients = getGroupedClients();
  if (clients.length === 0) {
    alert('No hay registros cargados para exportar.');
    return;
  }
  const headers = ['Cliente factura', 'Razon social', 'SEGMENTOS +BIOS', 'Desc. C.O.', 'Peso PKIL', 'Precio Promedio', 'Subtotal Local'];
  const rows = clients.map(c => [
    `"${c.cliente}"`,
    `"${c.razonSocial}"`,
    `"${c.segmento}"`,
    `"${c.centroOperacion}"`,
    c.kilos.toFixed(2),
    c.precioPromedio.toFixed(0),
    c.subtotal.toFixed(0)
  ]);

  const csvContent = "data:text/csv;charset=utf-8," + [headers.join(';'), ...rows.map(e => e.join(';'))].join('\n');
  const link = document.createElement('a');
  link.setAttribute('href', encodeURI(csvContent));
  link.setAttribute('download', 'Analisis_Clientes_BIOS.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/* =========================================================
   VISTA 5: BASE MAESTRA DE CLIENTES + FILTRO DE ACTIVIDAD Y RECENCIA
   ========================================================= */
function buildSalesLookupByClient() {
  const byDoc = {};
  const byName = {};

  appState.salesData.forEach(row => {
    const docKey = normalizeDocId(row.cliente);
    const nameKey = normalizeTextMatch(row.razonSocial);

    if (docKey) {
      if (!byDoc[docKey]) byDoc[docKey] = { kilos: 0, dinero: 0, lastDate: '' };
      byDoc[docKey].kilos += row.kilos;
      byDoc[docKey].dinero += row.subtotal;
      if (row.fecha && (!byDoc[docKey].lastDate || row.fecha > byDoc[docKey].lastDate)) {
        byDoc[docKey].lastDate = row.fecha;
      }
    }

    if (nameKey) {
      if (!byName[nameKey]) byName[nameKey] = { kilos: 0, dinero: 0, lastDate: '' };
      byName[nameKey].kilos += row.kilos;
      byName[nameKey].dinero += row.subtotal;
      if (row.fecha && (!byName[nameKey].lastDate || row.fecha > byName[nameKey].lastDate)) {
        byName[nameKey].lastDate = row.fecha;
      }
    }
  });

  return { byDoc, byName };
}

function syncClientLastPurchaseDatesFromSales() {
  if (!appState.clientsData || appState.clientsData.length === 0) return;
  const salesLookup = buildSalesLookupByClient();
  let changed = false;

  appState.clientsData.forEach(cli => {
    const docKey = normalizeDocId(cli.cedula);
    const nameKey = normalizeTextMatch(cli.nombre);
    const matched = (docKey && salesLookup.byDoc[docKey]) || (nameKey && salesLookup.byName[nameKey]);

    if (matched && matched.lastDate) {
      if (!cli.ultimaCompra || matched.lastDate > cli.ultimaCompra) {
        cli.ultimaCompra = matched.lastDate;
        changed = true;
      }
    }
  });

  if (changed) {
    saveClientsToStorage();
  }
}

function setClientsPurchaseFilter(filterMode, btnEl = null) {
  appState.clientsPurchaseFilter = filterMode;

  const container = document.getElementById('cliPurchaseQuickFilter');
  if (container) {
    container.querySelectorAll('.seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pfilter === filterMode);
    });
  } else if (btnEl) {
    btnEl.classList.add('active');
  }

  renderClientsView();
}

function initClientsListeners() {
  const fileInput = document.getElementById('clientsExcelInput');
  const dropZone = document.getElementById('clientsDropZone');

  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) processClientsExcelFile(e.target.files[0]);
    });
  }

  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files.length > 0) processClientsExcelFile(e.dataTransfer.files[0]);
    });
  }
}

function processClientsExcelFile(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      if (rawRows.length === 0) {
        showClientsFeedback('El archivo de clientes está vacío o no tiene filas legibles.', 'warn');
        return;
      }

      ingestClientsRows(rawRows, file.name);
    } catch (err) {
      console.error(err);
      showClientsFeedback('No se pudo leer el Excel de clientes. Verifica que no tenga contraseña.', 'warn');
    }
  };
  reader.readAsArrayBuffer(file);
}

function ingestClientsRows(rawRows, sourceName) {
  let omitted = 0;
  let duplicatesFound = [];
  const existingKeys = new Set(
    appState.clientsData.map(c => (c.cedula || c.nombre).trim().toLowerCase())
  );

  const imported = [];

  rawRows.forEach(row => {
    const cedula = String(getColValue(row, ['CEDULA / NIT', 'CEDULA/NIT', 'CEDULA', 'NIT', 'DOCUMENTO', 'CLIENTE FACTURA'])).trim();
    const nombre = String(getColValue(row, ['NOMBRE', 'RAZON SOCIAL', 'RAZON SOCIAL CLIENTE FACTURA', 'CLIENTE'])).trim();
    const direccion = String(getColValue(row, ['DIRECCION', 'DIRECCIÓN'])).trim();
    const telefono = String(getColValue(row, ['TELEFONO', 'TELÉFONO', 'CELULAR'])).trim();
    const notas = String(getColValue(row, ['NOTAS', 'OBSERVACIONES', 'NOTA'])).trim();
    const tipoCliente = String(getColValue(row, ['TIPO DE CLIENTE', 'TIPO CLIENTE', 'TIPO'])).trim().toUpperCase() || 'POS';
    const rawUltimaCompra = getColValue(row, ['ULTIMA COMPRA', 'ÚLTIMA COMPRA', 'FECHA ULTIMA COMPRA', 'FECHA']);
    const ultimaCompra = parseExcelDateToISO(rawUltimaCompra);

    if (!nombre) {
      omitted++;
      return;
    }

    const uniqueKey = (cedula || nombre).toLowerCase();
    if (existingKeys.has(uniqueKey)) {
      duplicatesFound.push(cedula ? `${cedula} (${nombre})` : nombre);
      return;
    }

    existingKeys.add(uniqueKey);
    imported.push({
      cedula,
      nombre,
      direccion,
      telefono,
      notas,
      tipoCliente,
      ultimaCompra
    });
  });

  appState.clientsData = [...appState.clientsData, ...imported];
  syncClientLastPurchaseDatesFromSales();
  saveClientsToStorage();
  populateClientsTypeFilter();
  renderClientsView();

  const omittedText = omitted > 0 ? ` ${omitted} fila(s) sin NOMBRE omitidas.` : '';
  showClientsFeedback(
    `Archivo "${sourceName}": ${imported.length} cliente(s) nuevo(s) agregado(s).${omittedText}`,
    imported.length > 0 ? 'ok' : 'warn'
  );

  const dupBanner = document.getElementById('clientsDuplicateAlert');
  if (dupBanner) {
    if (duplicatesFound.length > 0) {
      const sample = duplicatesFound.slice(0, 5).join(', ');
      const extra = duplicatesFound.length > 5 ? ` y ${duplicatesFound.length - 5} más` : '';
      dupBanner.textContent = `Se omitieron ${duplicatesFound.length} registro(s) repetido(s): ${sample}${extra}.`;
      dupBanner.classList.remove('hidden');
    } else {
      dupBanner.classList.add('hidden');
    }
  }
}

function showClientsFeedback(msg, type) {
  const banner = document.getElementById('clientsImportFeedback');
  if (!banner) return;
  banner.textContent = msg;
  banner.className = `feedback-banner ${type === 'ok' ? 'badge-ok' : 'badge-warn'}`;
}

function loadSampleClients() {
  const now = new Date();
  const d18Ago = toISODate(addDays(now, -18));
  const d47Ago = toISODate(addDays(now, -47));

  const sample = [
    { 'CEDULA / NIT': '900123451', 'NOMBRE': 'SUPERMERCADOS LA CANASTA S.A.', 'DIRECCION': 'Cra 43A # 12-34, Medellín', 'TELEFONO': '300 451 8890', 'NOTAS': 'Recepción 7am - 11am', 'TIPO DE CLIENTE': 'CREDITO' },
    { 'CEDULA / NIT': '900887112', 'NOMBRE': 'CARNICOS DEL VALLE LTDA', 'DIRECCION': 'Calle 37 Sur # 45-10, Envigado', 'TELEFONO': '311 782 1120', 'NOTAS': 'Pide lunes y jueves', 'TIPO DE CLIENTE': 'POS ELECTRONICA' },
    { 'CEDULA / NIT': '71234567', 'NOMBRE': 'CARLOS ANDRES PEREZ', 'DIRECCION': 'Calle 50 # 65-20, Itagüí', 'TELEFONO': '320 998 4412', 'NOTAS': 'Descuento nómina', 'TIPO DE CLIENTE': 'EMPLEADO', 'ULTIMA COMPRA': d18Ago },
    { 'CEDULA / NIT': '900554321', 'NOMBRE': 'ASADERO EL FOGON PAISA', 'DIRECCION': 'Av. Las Vegas # 10-55, Sabaneta', 'TELEFONO': '315 660 2299', 'NOTAS': 'Llamar antes de despachar', 'TIPO DE CLIENTE': 'POS', 'ULTIMA COMPRA': d47Ago }
  ];
  ingestClientsRows(sample, 'Clientes_Ejemplo_BIOS.xlsx');
}

function toggleClientForm(show, editIndex = -1) {
  const panel = document.getElementById('clientEditorPanel');
  const form = document.getElementById('clientForm');
  const titleEl = document.getElementById('clientEditorTitle');
  const idxInput = document.getElementById('cliEditIndex');

  if (!panel) return;

  if (!show) {
    panel.classList.add('hidden');
    if (form) form.reset();
    if (idxInput) idxInput.value = '-1';
    return;
  }

  panel.classList.remove('hidden');
  idxInput.value = String(editIndex);

  if (editIndex >= 0 && appState.clientsData[editIndex]) {
    const cli = appState.clientsData[editIndex];
    titleEl.textContent = 'Editar Cliente';
    document.getElementById('cliInputCedula').value = cli.cedula || '';
    document.getElementById('cliInputNombre').value = cli.nombre || '';
    document.getElementById('cliInputDireccion').value = cli.direccion || '';
    document.getElementById('cliInputTelefono').value = cli.telefono || '';
    document.getElementById('cliInputNotas').value = cli.notas || '';
    document.getElementById('cliInputTipo').value = cli.tipoCliente || '';
    const dateInput = document.getElementById('cliInputUltimaCompra');
    if (dateInput) dateInput.value = cli.ultimaCompra || '';
  } else {
    titleEl.textContent = 'Ingresar Cliente Nuevo';
    form.reset();
    idxInput.value = '-1';
  }
}

function saveClientRecord(event) {
  event.preventDefault();

  const editIndex = parseInt(document.getElementById('cliEditIndex').value, 10);
  const cedula = document.getElementById('cliInputCedula').value.trim();
  const nombre = document.getElementById('cliInputNombre').value.trim();
  const direccion = document.getElementById('cliInputDireccion').value.trim();
  const telefono = document.getElementById('cliInputTelefono').value.trim();
  const notas = document.getElementById('cliInputNotas').value.trim();
  const tipoCliente = document.getElementById('cliInputTipo').value.trim().toUpperCase() || 'POS';
  const dateInput = document.getElementById('cliInputUltimaCompra');
  const ultimaCompra = dateInput ? dateInput.value.trim() : '';

  const duplicateIdx = appState.clientsData.findIndex((c, idx) =>
    idx !== editIndex &&
    cedula !== '' &&
    c.cedula.trim().toLowerCase() === cedula.toLowerCase()
  );

  const dupBanner = document.getElementById('clientsDuplicateAlert');
  if (duplicateIdx !== -1) {
    if (dupBanner) {
      dupBanner.textContent = `Ya existe un cliente registrado con la Cédula / NIT ${cedula} (${appState.clientsData[duplicateIdx].nombre}).`;
      dupBanner.classList.remove('hidden');
    }
    return;
  }

  if (dupBanner) dupBanner.classList.add('hidden');

  const record = { cedula, nombre, direccion, telefono, notas, tipoCliente, ultimaCompra };

  if (editIndex >= 0 && appState.clientsData[editIndex]) {
    appState.clientsData[editIndex] = record;
    showClientsFeedback(`Cliente "${nombre}" actualizado correctamente.`, 'ok');
  } else {
    appState.clientsData.unshift(record);
    showClientsFeedback(`Cliente "${nombre}" guardado en la base maestra.`, 'ok');
  }

  syncClientLastPurchaseDatesFromSales();
  saveClientsToStorage();
  populateClientsTypeFilter();
  renderClientsView();
  toggleClientForm(false);
}

function editClientRecord(index) {
  toggleClientForm(true, index);
  const panel = document.getElementById('clientEditorPanel');
  if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function deleteClientRecord(index) {
  const target = appState.clientsData[index];
  if (!target) return;
  if (!confirm(`¿Eliminar el cliente "${target.nombre}" de la base maestra?`)) return;

  appState.clientsData.splice(index, 1);
  saveClientsToStorage();
  populateClientsTypeFilter();
  renderClientsView();
}

function clearClientsMaster() {
  if (appState.clientsData.length === 0) return;
  if (!confirm('¿Estás seguro de limpiar toda la base maestra de clientes?')) return;

  appState.clientsData = [];
  localStorage.removeItem(STORAGE_KEY_CLIENTS);

  const input = document.getElementById('clientsExcelInput');
  if (input) input.value = '';
  const fb = document.getElementById('clientsImportFeedback');
  if (fb) fb.classList.add('hidden');
  const dup = document.getElementById('clientsDuplicateAlert');
  if (dup) dup.classList.add('hidden');

  populateClientsTypeFilter();
  renderClientsView();
}

function populateClientsTypeFilter() {
  const select = document.getElementById('cliFilterTipo');
  if (!select) return;
  const currentVal = select.value || 'ALL';
  const types = [...new Set(appState.clientsData.map(c => c.tipoCliente).filter(Boolean))].sort();

  select.innerHTML = '<option value="ALL">Todos los tipos de cliente</option>' +
    types.map(t => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('');

  if (types.includes(currentVal)) {
    select.value = currentVal;
  }
}

function toggleClientsSort(field) {
  if (appState.clientsSort.field === field) {
    appState.clientsSort.direction = appState.clientsSort.direction === 'asc' ? 'desc' : 'asc';
  } else {
    appState.clientsSort.field = field;
    appState.clientsSort.direction = (field === 'diasSinCompra') ? 'desc' : 'asc';
  }
  renderClientsView();
}

function enrichClientsWithSalesAndRecency() {
  const salesLookup = buildSalesLookupByClient();
  const activePeriodLabel = formatMonthLabel(appState.projection.selectedMonth || getCurrentMonthValue());

  return appState.clientsData.map((cli, originalIndex) => {
    const docKey = normalizeDocId(cli.cedula);
    const nameKey = normalizeTextMatch(cli.nombre);
    const matchedSales = (docKey && salesLookup.byDoc[docKey])
      || (nameKey && salesLookup.byName[nameKey])
      || { kilos: 0, dinero: 0, lastDate: '' };

    const hasPurchases = matchedSales.dinero > 0 || matchedSales.kilos > 0;
    const effectiveLastDate = matchedSales.lastDate || cli.ultimaCompra || '';
    const elapsedDays = getElapsedDaysFromISO(effectiveLastDate);

    let recencyLabel = '';
    let recencyBadgeClass = '';
    let sortDaysValue = -1;

    if (hasPurchases) {
      if (matchedSales.lastDate && elapsedDays !== null) {
        recencyLabel = `En periodo · ${formatRelativeRecency(elapsedDays, matchedSales.lastDate)}`;
        sortDaysValue = elapsedDays;
      } else {
        recencyLabel = `Compró en el periodo (${activePeriodLabel})`;
        sortDaysValue = 0;
      }
      recencyBadgeClass = 'badge-ok';
    } else if (effectiveLastDate && elapsedDays !== null) {
      recencyLabel = formatRelativeRecency(elapsedDays, effectiveLastDate);
      recencyBadgeClass = elapsedDays > 30 ? 'badge-warn' : '';
      sortDaysValue = elapsedDays;
    } else {
      recencyLabel = 'Sin compras registradas';
      recencyBadgeClass = 'badge-warn';
      sortDaysValue = 999999; // Al ordenar descendente por inactividad, aparecen primero
    }

    return {
      ...cli,
      originalIndex,
      hasPurchases,
      effectiveLastDate,
      diasSinCompra: sortDaysValue,
      recencyLabel,
      recencyBadgeClass
    };
  });
}

function getFilteredAndSortedClients() {
  const searchInput = document.getElementById('cliSearchInput');
  const tipoSelect = document.getElementById('cliFilterTipo');

  const query = (searchInput ? searchInput.value : '').trim().toLowerCase();
  const tipoFilter = tipoSelect ? tipoSelect.value : 'ALL';
  const purchaseFilter = appState.clientsPurchaseFilter || 'ALL';

  const enriched = enrichClientsWithSalesAndRecency();

  // Actualizar contadores de los botones del filtro rápido (según búsqueda y tipo de cliente)
  const baseMatched = enriched.filter(c => {
    const matchesTipo = tipoFilter === 'ALL' || c.tipoCliente === tipoFilter;
    if (!matchesTipo) return false;
    if (!query) return true;
    return (
      (c.cedula || '').toLowerCase().includes(query) ||
      (c.nombre || '').toLowerCase().includes(query) ||
      (c.direccion || '').toLowerCase().includes(query) ||
      (c.telefono || '').toLowerCase().includes(query) ||
      (c.notas || '').toLowerCase().includes(query) ||
      (c.tipoCliente || '').toLowerCase().includes(query) ||
      (c.recencyLabel || '').toLowerCase().includes(query)
    );
  });

  const countAllEl = document.getElementById('countCliAll');
  const countWithEl = document.getElementById('countCliWith');
  const countWithoutEl = document.getElementById('countCliWithout');

  if (countAllEl) countAllEl.textContent = baseMatched.length;
  if (countWithEl) countWithEl.textContent = baseMatched.filter(c => c.hasPurchases).length;
  if (countWithoutEl) countWithoutEl.textContent = baseMatched.filter(c => !c.hasPurchases).length;

  const filtered = baseMatched.filter(c => {
    if (purchaseFilter === 'WITH_PURCHASES') return c.hasPurchases;
    if (purchaseFilter === 'NO_PURCHASES') return !c.hasPurchases;
    return true;
  });

  const { field, direction } = appState.clientsSort;
  const dir = direction === 'asc' ? 1 : -1;

  filtered.sort((a, b) => {
    if (field === 'diasSinCompra') {
      return (a[field] - b[field]) * dir;
    }
    const valA = String(a[field] || '').toLowerCase();
    const valB = String(b[field] || '').toLowerCase();
    return valA.localeCompare(valB, 'es', { numeric: true }) * dir;
  });

  return filtered;
}

function renderClientsView() {
  const tbody = document.getElementById('clientsTableBody');
  const totalBadge = document.getElementById('clientsTotalBadge');
  if (!tbody) return;

  const list = getFilteredAndSortedClients();
  if (totalBadge) {
    totalBadge.textContent = `${list.length} de ${appState.clientsData.length}`;
  }

  ['cedula', 'nombre', 'direccion', 'telefono', 'notas', 'tipoCliente', 'diasSinCompra'].forEach(col => {
    const icon = document.getElementById(`sortIcon_${col}`);
    if (!icon) return;
    if (appState.clientsSort.field === col) {
      icon.textContent = appState.clientsSort.direction === 'asc' ? '↑' : '↓';
    } else {
      icon.textContent = '↕';
    }
  });

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">No hay clientes para mostrar con los filtros actuales.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(c => `
    <tr>
      <td class="mono">${escapeHTML(c.cedula || '-')}</td>
      <td><strong>${escapeHTML(c.nombre)}</strong></td>
      <td>${escapeHTML(c.direccion || '-')}</td>
      <td class="mono">${escapeHTML(c.telefono || '-')}</td>
      <td>${escapeHTML(c.notas || '-')}</td>
      <td><span class="badge">${escapeHTML(c.tipoCliente)}</span></td>
      <td>
        <span class="badge ${c.recencyBadgeClass}">${escapeHTML(c.recencyLabel)}</span>
      </td>
      <td class="text-right" style="white-space: nowrap;">
        <button type="button" class="btn-secondary" style="padding: 4px 8px; font-size: 11px;" onclick="editClientRecord(${c.originalIndex})">Editar</button>
        <button type="button" class="btn-danger-outline" style="padding: 4px 8px; font-size: 11px;" onclick="deleteClientRecord(${c.originalIndex})">Borrar</button>
      </td>
    </tr>
  `).join('');
}

function exportClientsXLSX() {
  const list = getFilteredAndSortedClients();
  if (list.length === 0) {
    alert('No hay clientes para exportar.');
    return;
  }

  const rows = list.map(c => ({
    'CEDULA / NIT': c.cedula,
    'NOMBRE': c.nombre,
    'DIRECCION': c.direccion,
    'TELEFONO': c.telefono,
    'NOTAS': c.notas,
    'TIPO DE CLIENTE': c.tipoCliente,
    'ULTIMA COMPRA': c.effectiveLastDate || '',
    'ESTADO / HACE CUANTO': c.recencyLabel
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Clientes');
  XLSX.writeFile(workbook, 'Base_Maestra_Clientes_BIOS.xlsx');
}

function exportClientsCSV() {
  const list = getFilteredAndSortedClients();
  if (list.length === 0) {
    alert('No hay clientes para exportar.');
    return;
  }

  const headers = [
    'CEDULA / NIT', 'NOMBRE', 'DIRECCION', 'TELEFONO', 'NOTAS',
    'TIPO DE CLIENTE', 'ULTIMA COMPRA', 'ESTADO / HACE CUANTO'
  ];
  const rows = list.map(c => [
    `"${(c.cedula || '').replace(/"/g, '""')}"`,
    `"${(c.nombre || '').replace(/"/g, '""')}"`,
    `"${(c.direccion || '').replace(/"/g, '""')}"`,
    `"${(c.telefono || '').replace(/"/g, '""')}"`,
    `"${(c.notas || '').replace(/"/g, '""')}"`,
    `"${(c.tipoCliente || '').replace(/"/g, '""')}"`,
    `"${(c.effectiveLastDate || '').replace(/"/g, '""')}"`,
    `"${(c.recencyLabel || '').replace(/"/g, '""')}"`
  ]);

  const csvContent = "data:text/csv;charset=utf-8," + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
  const link = document.createElement('a');
  link.setAttribute('href', encodeURI(csvContent));
  link.setAttribute('download', 'Base_Maestra_Clientes_BIOS.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/* =========================================================
   VISTA 6: CONFIGURACIÓN, LOGO Y PERSISTENCIA
   ========================================================= */
function handleLogoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(e) {
    appState.config.customLogo = e.target.result;
    saveConfigToStorage();
    applyConfigToDOM();
  };
  reader.readAsDataURL(file);
}

function resetCustomLogo() {
  appState.config.customLogo = '';
  const input = document.getElementById('cfgLogoInput');
  if (input) input.value = '';
  saveConfigToStorage();
  applyConfigToDOM();
}

function updateConfig(key, value, swatchBtn = null) {
  appState.config[key] = value;
  applyConfigToDOM();
  saveConfigToStorage();

  if (swatchBtn) {
    document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
    swatchBtn.classList.add('active');
  }
}

function applyConfigToDOM() {
  const cfg = appState.config;
  document.documentElement.setAttribute('data-theme', cfg.themeMode);
  document.documentElement.style.setProperty('--accent', cfg.accentColor);
  document.body.classList.toggle('compact-mode', cfg.compactTable);

  const shell = document.getElementById('appShell');
  if (shell) shell.classList.toggle('sidebar-collapsed', !!cfg.sidebarCollapsed);

  const titleText = cfg.companyTitle || 'Control +BIOS';
  document.getElementById('uiCompanyTitle').textContent = titleText;
  const mobileTitle = document.getElementById('mobileCompanyTitle');
  if (mobileTitle) mobileTitle.textContent = titleText;
  document.getElementById('cfgCompanyTitle').value = titleText;
  document.getElementById('cfgCompactTable').checked = !!cfg.compactTable;

  const logoSrc = cfg.customLogo || 'logo.jpg';
  const sidebarLogo = document.getElementById('sidebarLogoImg');
  const mobileLogo = document.getElementById('mobileLogoImg');
  const favicon = document.getElementById('dynamicFavicon');
  if (sidebarLogo) sidebarLogo.src = logoSrc;
  if (mobileLogo) mobileLogo.src = logoSrc;
  if (favicon) favicon.href = logoSrc;

  document.getElementById('btnThemeLight').classList.toggle('active', cfg.themeMode === 'light');
  document.getElementById('btnThemeDark').classList.toggle('active', cfg.themeMode === 'dark');
}

function resetAllSettings() {
  appState.config = {
    companyTitle: 'Control +BIOS',
    themeMode: 'light',
    accentColor: '#1D4ED8',
    compactTable: false,
    sidebarCollapsed: false,
    customLogo: ''
  };
  saveConfigToStorage();
  applyConfigToDOM();
}

function saveSalesToStorage() {
  const payload = {
    fileName: appState.fileName,
    omittedRowsCount: appState.omittedRowsCount,
    salesData: appState.salesData
  };
  localStorage.setItem(STORAGE_KEY_SALES, JSON.stringify(payload));
  if (window.BiosCloud) {
    window.BiosCloud.saveDoc('sales', payload);
  }
}

function saveClientsToStorage() {
  localStorage.setItem(STORAGE_KEY_CLIENTS, JSON.stringify(appState.clientsData));
  if (window.BiosCloud) {
    window.BiosCloud.saveDoc('clients', { clientsData: appState.clientsData });
  }
}

function saveProjectionToStorage() {
  localStorage.setItem(STORAGE_KEY_PROJECTION, JSON.stringify(appState.projection));
  if (window.BiosCloud) {
    window.BiosCloud.saveDoc('projection', { projection: appState.projection });
  }
}

function saveConfigToStorage() {
  saveConfigToStorage();
  if (window.BiosCloud) {
    window.BiosCloud.saveDoc('config', { config: appState.config });
  }
}

async function forceSyncToCloud() {
  if (!window.BiosCloud || !window.BiosCloud.isReady()) {
    alert('Firebase no está disponible en este momento.');
    return;
  }
  const ok1 = await window.BiosCloud.saveDoc('sales', {
    fileName: appState.fileName,
    omittedRowsCount: appState.omittedRowsCount,
    salesData: appState.salesData
  });
  const ok2 = await window.BiosCloud.saveDoc('clients', { clientsData: appState.clientsData });
  const ok3 = await window.BiosCloud.saveDoc('projection', { projection: appState.projection });
  const ok4 = await window.BiosCloud.saveDoc('config', { config: appState.config });

  if (ok1 && ok2 && ok3 && ok4) {
    alert('Todos los datos locales se subieron correctamente a Firebase.');
  } else {
    alert('Algunos datos no pudieron subirse. Revisa que Firestore esté habilitado en tu consola de Firebase.');
  }
}

async function loadFromCloudManual() {
  if (!window.BiosCloud || !window.BiosCloud.isReady()) return;
  const [salesDoc, clientsDoc, projDoc, cfgDoc] = await Promise.all([
    window.BiosCloud.loadDoc('sales'),
    window.BiosCloud.loadDoc('clients'),
    window.BiosCloud.loadDoc('projection'),
    window.BiosCloud.loadDoc('config')
  ]);
  applyRemoteDocs({ sales: salesDoc, clients: clientsDoc, projection: projDoc, config: cfgDoc });
  alert('Datos actualizados desde Firebase.');
}

function applyRemoteDocs(docsMap) {
  let changed = false;

  if (docsMap.config && docsMap.config.config) {
    appState.config = { ...appState.config, ...docsMap.config.config };
    saveConfigToStorage();
    applyConfigToDOM();
  }

  if (docsMap.projection && docsMap.projection.projection) {
    const p = docsMap.projection.projection;
    appState.projection = {
      ...appState.projection,
      ...p,
      budgets: { ...appState.projection.budgets, ...(p.budgets || {}) }
    };
    localStorage.setItem(STORAGE_KEY_PROJECTION, JSON.stringify(appState.projection));
    const monthSelector = document.getElementById('projMonthSelector');
    if (monthSelector && appState.projection.selectedMonth) {
      monthSelector.value = appState.projection.selectedMonth;
    }
    document.getElementById('projDiasTotales').value = appState.projection.diasTotales;
    document.getElementById('projDiasTranscurridos').value = appState.projection.diasTranscurridos;
    changed = true;
  }

  if (docsMap.sales && Array.isArray(docsMap.sales.salesData)) {
    appState.fileName = docsMap.sales.fileName || 'Sincronizado desde Firebase';
    appState.omittedRowsCount = docsMap.sales.omittedRowsCount || 0;
    appState.salesData = docsMap.sales.salesData;
    localStorage.setItem(STORAGE_KEY_SALES, JSON.stringify({
      fileName: appState.fileName,
      omittedRowsCount: appState.omittedRowsCount,
      salesData: appState.salesData
    }));
    changed = true;
  }

  if (docsMap.clients && Array.isArray(docsMap.clients.clientsData)) {
    appState.clientsData = docsMap.clients.clientsData;
    localStorage.setItem(STORAGE_KEY_CLIENTS, JSON.stringify(appState.clientsData));
    changed = true;
  }

  if (changed) {
    refreshAllDataViews();
  }
}

function loadFromStorage() {
  const savedConfig = localStorage.getItem(STORAGE_KEY_CONFIG);
  if (savedConfig) {
    appState.config = { ...appState.config, ...JSON.parse(savedConfig) };
  }
  applyConfigToDOM();

  const savedProj = localStorage.getItem(STORAGE_KEY_PROJECTION);
  if (savedProj) {
    const parsedProj = JSON.parse(savedProj);
    appState.projection = {
      ...appState.projection,
      ...parsedProj,
      budgets: { ...appState.projection.budgets, ...(parsedProj.budgets || {}) }
    };
  }

  const activeMonth = appState.projection.selectedMonth || getCurrentMonthValue();
  const autoStats = getBusinessDaysStats(activeMonth);

  appState.projection.selectedMonth = autoStats.monthStr;
  appState.projection.diasTotales = autoStats.totalHabiles;
  appState.projection.diasTranscurridos = autoStats.transcurridos;

  const monthSelector = document.getElementById('projMonthSelector');
  if (monthSelector) monthSelector.value = autoStats.monthStr;

  document.getElementById('projDiasTotales').value = autoStats.totalHabiles;
  document.getElementById('projDiasTranscurridos').value = autoStats.transcurridos;

  const savedSales = localStorage.getItem(STORAGE_KEY_SALES);
  if (savedSales) {
    const parsed = JSON.parse(savedSales);
    appState.fileName = parsed.fileName || 'Archivo guardado';
    appState.omittedRowsCount = parsed.omittedRowsCount || 0;
    appState.salesData = parsed.salesData || [];
  }

  const savedClients = localStorage.getItem(STORAGE_KEY_CLIENTS);
  if (savedClients) {
    appState.clientsData = JSON.parse(savedClients) || [];
  }
}

/* =========================================================
   INICIALIZACIÓN
   ========================================================= */
window.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  initImportListeners();
  initClientsListeners();
  setupCategories();
  refreshAllDataViews();

  if (window.BiosCloud && window.BiosCloud.isReady()) {
    window.BiosCloud.subscribeAll((docsMap) => {
      applyRemoteDocs(docsMap);
    });
  }
});
