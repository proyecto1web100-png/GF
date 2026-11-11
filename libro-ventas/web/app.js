// Libro de Ventas - interfaz local
const $ = (s) => document.querySelector(s);
let CFG = { empresa: {}, impuestos: {} };
let FILAS = [];
let RESUMEN = null;
let SEL = new Set();
let orden = { campo: 'fecha', asc: true };

const fmt = (n) => (Number(n) || 0).toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n) => `${CFG.empresa.moneda || 'L.'} ${fmt(n)}`;
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function aviso(msg, err) {
  $('#avisos').innerHTML = msg ? `<div class="aviso${err ? ' err' : ''}">${msg}</div>` : '';
}

function rango(tipo) {
  const h = new Date();
  let a = new Date(h), b = new Date(h);
  if (tipo === 'semana') { a.setDate(h.getDate() - h.getDay()); }
  else if (tipo === 'mes') { a = new Date(h.getFullYear(), h.getMonth(), 1); }
  else if (tipo === 'mesAnterior') { a = new Date(h.getFullYear(), h.getMonth() - 1, 1); b = new Date(h.getFullYear(), h.getMonth(), 0); }
  else if (tipo === 'anio') { a = new Date(h.getFullYear(), 0, 1); }
  $('#desde').value = iso(a);
  $('#hasta').value = iso(b);
}

async function cargarConfig() {
  const r = await fetch('/api/config');
  CFG = await r.json();
  const e = CFG.empresa || {};
  $('#tituloEmpresa').textContent = `Libro de Ventas - ${e.nombre || 'Sin nombre'}`;
  $('#subEmpresa').textContent = `RTN: ${e.rtn || 'sin configurar'} | Datos de Microsoft RMS (solo lectura)`;
  const f = $('#formConfig');
  for (const k of ['nombre', 'rtn', 'direccion', 'telefono', 'cai', 'rangoDesde', 'rangoHasta', 'moneda']) {
    if (f[k]) f[k].value = e[k] || '';
  }
  f.tasaPorDefecto.value = CFG.impuestos?.tasaPorDefecto ?? 15;
  f.preciosIncluyenImpuesto.value = String(CFG.impuestos?.preciosIncluyenImpuesto !== false);
  f.tasas.value = (CFG.impuestos?.tasas || []).map((t) => `${t.codigo} | ${t.nombre} | ${t.tasa}`).join('\n');
}

function visibles() {
  const q = $('#buscar').value.trim().toLowerCase();
  const est = $('#filtroEstado').value;
  let out = FILAS.filter((f) => {
    if (est === 'validas' && f.estado !== 'valida') return false;
    if (est !== 'validas' && est !== 'todas' && f.estado !== est) return false;
    if (!q) return true;
    return `${f.factura} ${f.cliente} ${f.rtn} ${f.total}`.toLowerCase().includes(q);
  });
  const c = orden.campo;
  out.sort((a, b) => {
    const x = a[c], y = b[c];
    const v = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
    return orden.asc ? v : -v;
  });
  return out;
}

function pintarTarjetas() {
  const sel = FILAS.filter((f) => SEL.has(f.clave));
  const base = sel.length ? sel : visibles();
  const t = base.reduce((a, f) => ({
    reg: a.reg + 1,
    base: a.base + f.baseGravada,
    imp: a.imp + f.impuesto,
    exe: a.exe + f.exento + f.baseExonerada,
    tot: a.tot + f.total,
  }), { reg: 0, base: 0, imp: 0, exe: 0, tot: 0 });
  const etiqueta = sel.length ? 'seleccionadas' : 'en pantalla';
  $('#tarjetas').innerHTML = `
    <div class="t"><div class="k">Facturas ${etiqueta}</div><div class="v">${t.reg}</div></div>
    <div class="t"><div class="k">Base gravada</div><div class="v">${money(t.base)}</div></div>
    <div class="t imp"><div class="k">Impuesto a declarar</div><div class="v">${money(t.imp)}</div></div>
    <div class="t"><div class="k">Exento / exonerado</div><div class="v">${money(t.exe)}</div></div>
    <div class="t"><div class="k">Total facturado</div><div class="v">${money(t.tot)}</div></div>`;
}

function pintarTabla() {
  const rows = visibles();
  const cuerpo = $('#cuerpo');
  if (!rows.length) {
    cuerpo.innerHTML = '<tr><td colspan="14" style="padding:22px;text-align:center;color:#64748b">Sin ventas para ese periodo o filtro.</td></tr>';
  } else {
    cuerpo.innerHTML = rows.map((f) => `
      <tr class="${SEL.has(f.clave) ? 'sel' : ''}" data-k="${f.clave}">
        <td><input type="checkbox" ${SEL.has(f.clave) ? 'checked' : ''}></td>
        <td>${f.fecha}</td><td>${f.hora}</td><td>${f.factura}</td>
        <td>${f.cliente}</td><td>${f.rtn || '-'}</td>
        <td class="n">${f.articulos}</td>
        <td class="n">${fmt(f.baseGravada)}</td>
        <td class="n">${fmt(f.impuesto)}</td>
        <td class="n">${fmt(f.exento)}</td>
        <td class="n">${fmt(f.baseExonerada)}</td>
        <td class="n">${fmt(f.descuento)}</td>
        <td class="n">${fmt(f.total)}</td>
        <td><span class="est ${f.estado}">${f.estado}</span></td>
      </tr>`).join('');
  }
  $('#conteoSel').textContent = `${SEL.size} ventas seleccionadas de ${rows.length} visibles`;
  pintarTarjetas();
}

async function cargar() {
  const desde = $('#desde').value, hasta = $('#hasta').value;
  if (!desde || !hasta) return aviso('Elige el periodo (desde y hasta).', true);
  $('#btnCargar').disabled = true;
  aviso('Consultando RMS...');
  try {
    const r = await fetch(`/api/ventas?desde=${desde}&hasta=${hasta}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Error al consultar');
    FILAS = d.filas; RESUMEN = d.resumen; SEL = new Set();
    $('#chkAll').checked = false;
    aviso(`${FILAS.length} transacciones leidas de RMS (${desde} al ${hasta}).`);
    pintarTabla();
  } catch (e) {
    aviso(`No se pudo leer RMS: ${e.message}`, true);
  } finally {
    $('#btnCargar').disabled = false;
  }
}

async function exportar(formato) {
  const desde = $('#desde').value, hasta = $('#hasta').value;
  if (!FILAS.length) return aviso('Primero carga las ventas.', true);
  const claves = SEL.size ? [...SEL] : visibles().map((f) => f.clave);
  aviso('Generando archivo...');
  const r = await fetch('/api/exportar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ desde, hasta, formato, claves }),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    return aviso(`No se pudo exportar: ${d.error || r.statusText}`, true);
  }
  const local = r.headers.get('X-Archivo-Local');
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (r.headers.get('Content-Disposition') || '').match(/filename="(.+)"/)?.[1] || `libro.${formato}`;
  a.click();
  URL.revokeObjectURL(url);
  aviso(`Archivo generado con ${claves.length} facturas. Copia guardada en: ${local || 'carpeta reportes'}`);
}

function imprimir() {
  if (!FILAS.length) return aviso('Primero carga las ventas.', true);
  const sel = SEL.size ? FILAS.filter((f) => SEL.has(f.clave)) : visibles();
  const t = sel.reduce((a, f) => ({
    base: a.base + f.baseGravada, imp: a.imp + f.impuesto,
    exe: a.exe + f.exento, exo: a.exo + f.baseExonerada,
    desc: a.desc + f.descuento, tot: a.tot + f.total,
  }), { base: 0, imp: 0, exe: 0, exo: 0, desc: 0, tot: 0 });
  const porTasa = new Map();
  for (const f of sel) for (const x of f.tasas) {
    const k = x.codigo || 'SIN-TASA';
    if (!porTasa.has(k)) porTasa.set(k, { nombre: x.nombre, pct: x.porcentaje, base: 0, imp: 0 });
    const a = porTasa.get(k);
    a.base += f.exonerado ? 0 : x.base;
    a.imp += f.exonerado ? 0 : x.impuesto;
  }
  const e = CFG.empresa || {};
  $('#imprimible').innerHTML = `
    <h2>${e.nombre || ''} - LIBRO DE VENTAS</h2>
    <div class="meta">
      RTN: ${e.rtn || 'N/D'} &nbsp;|&nbsp; ${e.direccion || ''} &nbsp;|&nbsp; Tel: ${e.telefono || '-'}<br>
      Periodo: ${$('#desde').value} al ${$('#hasta').value} &nbsp;|&nbsp; ${sel.length} facturas
      ${e.cai ? `<br>CAI: ${e.cai} &nbsp;|&nbsp; Rango: ${e.rangoDesde || ''} - ${e.rangoHasta || ''}` : ''}
    </div>
    <table>
      <thead><tr>
        <th>Fecha</th><th>Factura</th><th>Cliente</th><th>RTN</th>
        <th class="n">Base gravada</th><th class="n">Impuesto</th><th class="n">Exento</th>
        <th class="n">Exonerado</th><th class="n">Descuento</th><th class="n">Total</th>
      </tr></thead>
      <tbody>${sel.map((f) => `<tr>
        <td>${f.fecha}</td><td>${f.factura}</td><td>${f.cliente}</td><td>${f.rtn || '-'}</td>
        <td class="n">${fmt(f.baseGravada)}</td><td class="n">${fmt(f.impuesto)}</td>
        <td class="n">${fmt(f.exento)}</td><td class="n">${fmt(f.baseExonerada)}</td>
        <td class="n">${fmt(f.descuento)}</td><td class="n">${fmt(f.total)}</td></tr>`).join('')}</tbody>
      <tfoot><tr>
        <td colspan="4">TOTALES</td>
        <td class="n">${fmt(t.base)}</td><td class="n">${fmt(t.imp)}</td><td class="n">${fmt(t.exe)}</td>
        <td class="n">${fmt(t.exo)}</td><td class="n">${fmt(t.desc)}</td><td class="n">${fmt(t.tot)}</td>
      </tr></tfoot>
    </table>
    <h2 style="margin-top:8mm;font-size:13pt">RESUMEN DE IMPUESTOS</h2>
    <table style="width:60%;margin:0 auto">
      <thead><tr><th>Tasa</th><th class="n">Base imponible</th><th class="n">Impuesto</th></tr></thead>
      <tbody>${[...porTasa.values()].map((x) => `<tr><td>${x.nombre} (${x.pct}%)</td><td class="n">${fmt(x.base)}</td><td class="n">${fmt(x.imp)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>TOTAL A DECLARAR</td><td class="n">${fmt(t.base)}</td><td class="n">${fmt(t.imp)}</td></tr></tfoot>
    </table>
    <div class="firmas"><div>Elaborado por</div><div>Revisado por</div></div>`;
  window.print();
}

// ---- eventos ----
$('#btnCargar').addEventListener('click', cargar);
$('#buscar').addEventListener('input', pintarTabla);
$('#filtroEstado').addEventListener('change', pintarTabla);
document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { rango(c.dataset.rango); cargar(); }));
document.querySelectorAll('th[data-ord]').forEach((th) => th.addEventListener('click', () => {
  const c = th.dataset.ord;
  orden = { campo: c, asc: orden.campo === c ? !orden.asc : true };
  pintarTabla();
}));
$('#cuerpo').addEventListener('click', (ev) => {
  const tr = ev.target.closest('tr[data-k]');
  if (!tr) return;
  const k = tr.dataset.k;
  if (SEL.has(k)) SEL.delete(k); else SEL.add(k);
  pintarTabla();
});
$('#chkAll').addEventListener('change', (ev) => {
  if (ev.target.checked) visibles().forEach((f) => SEL.add(f.clave)); else SEL.clear();
  pintarTabla();
});
$('#btnTodas').addEventListener('click', () => { visibles().forEach((f) => SEL.add(f.clave)); pintarTabla(); });
$('#btnNinguna').addEventListener('click', () => { SEL.clear(); $('#chkAll').checked = false; pintarTabla(); });
$('#btnExcel').addEventListener('click', () => exportar('xlsx'));
$('#btnCSV').addEventListener('click', () => exportar('csv'));
$('#btnPDF').addEventListener('click', imprimir);
$('#btnConfig').addEventListener('click', () => $('#dlgConfig').showModal());
$('#cerrarConfig').addEventListener('click', () => $('#dlgConfig').close());
$('#formConfig').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const tasas = f.tasas.value.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0])
    .map((p) => ({ codigo: p[0], nombre: p[1] || p[0], tasa: Number(p[2]) || 0 }));
  const cuerpo = {
    empresa: {
      nombre: f.nombre.value, rtn: f.rtn.value, direccion: f.direccion.value, telefono: f.telefono.value,
      cai: f.cai.value, rangoDesde: f.rangoDesde.value, rangoHasta: f.rangoHasta.value, moneda: f.moneda.value || 'L.',
    },
    impuestos: {
      tasaPorDefecto: Number(f.tasaPorDefecto.value) || 0,
      preciosIncluyenImpuesto: f.preciosIncluyenImpuesto.value === 'true',
      tasas,
    },
  };
  const r = await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  if (!r.ok) return aviso('No se pudo guardar la configuracion.', true);
  $('#dlgConfig').close();
  await cargarConfig();
  aviso('Configuracion guardada. Vuelve a cargar las ventas para aplicar los cambios de impuesto.');
  if (FILAS.length) cargar();
});

rango('mes');
cargarConfig();
