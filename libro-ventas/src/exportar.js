import ExcelJS from 'exceljs';
import { resumir } from './calculo.js';

const COLS = [
  { key: 'fecha', h: 'Fecha', w: 12 },
  { key: 'factura', h: 'No. Factura', w: 14 },
  { key: 'cliente', h: 'Cliente', w: 30 },
  { key: 'rtn', h: 'RTN', w: 18 },
  { key: 'baseGravada', h: 'Base gravada', w: 14, n: true },
  { key: 'impuesto', h: 'Impuesto', w: 13, n: true },
  { key: 'exento', h: 'Exento', w: 12, n: true },
  { key: 'baseExonerada', h: 'Exonerado', w: 13, n: true },
  { key: 'descuento', h: 'Descuento', w: 12, n: true },
  { key: 'total', h: 'Total', w: 14, n: true },
  { key: 'estado', h: 'Estado', w: 12 },
];

export function aCSV(filas, cfg) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const { totales } = resumir(filas, cfg);
  const lineas = [COLS.map((c) => c.h).join(',')];
  for (const f of filas) lineas.push(COLS.map((c) => esc(f[c.key])).join(','));
  lineas.push(COLS.map((c) => (c.key === 'fecha' ? 'TOTALES' : (c.n ? totales[c.key] ?? '' : ''))).join(','));
  return '﻿' + lineas.join('\r\n') + '\r\n';
}

export async function aXLSX(filas, cfg, meta) {
  const { totales, porTasa, moneda } = resumir(filas, cfg);
  const emp = cfg.empresa || {};
  const wb = new ExcelJS.Workbook();
  wb.creator = emp.nombre || 'Libro de Ventas';
  wb.created = new Date();

  const fmt = '#,##0.00';
  const titulo = (ws, texto, ancho) => {
    ws.mergeCells(1, 1, 1, ancho);
    const c = ws.getCell(1, 1);
    c.value = texto;
    c.font = { bold: true, size: 14 };
    c.alignment = { horizontal: 'center' };
  };

  // ---- Hoja 1: Libro de Ventas ----
  const ws = wb.addWorksheet('Libro de Ventas');
  titulo(ws, `${emp.nombre || ''} - LIBRO DE VENTAS`, COLS.length);
  ws.mergeCells(2, 1, 2, COLS.length);
  ws.getCell(2, 1).value = `RTN: ${emp.rtn || 'N/D'}   |   Periodo: ${meta.desde} al ${meta.hasta}   |   Moneda: ${moneda}`;
  ws.getCell(2, 1).alignment = { horizontal: 'center' };
  if (emp.cai) {
    ws.mergeCells(3, 1, 3, COLS.length);
    ws.getCell(3, 1).value = `CAI: ${emp.cai}   Rango autorizado: ${emp.rangoDesde || ''} - ${emp.rangoHasta || ''}`;
    ws.getCell(3, 1).alignment = { horizontal: 'center' };
  }
  const fila0 = emp.cai ? 5 : 4;
  COLS.forEach((c, i) => {
    const cell = ws.getCell(fila0, i + 1);
    cell.value = c.h;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
    cell.alignment = { horizontal: 'center', wrapText: true };
    ws.getColumn(i + 1).width = c.w;
  });
  filas.forEach((f, idx) => {
    const r = fila0 + 1 + idx;
    COLS.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.value = c.n ? Number(f[c.key] || 0) : f[c.key];
      if (c.n) cell.numFmt = fmt;
    });
  });
  const rTot = fila0 + 1 + filas.length;
  ws.getCell(rTot, 1).value = 'TOTALES';
  COLS.forEach((c, i) => {
    const cell = ws.getCell(rTot, i + 1);
    cell.font = { bold: true };
    cell.border = { top: { style: 'double' } };
    if (c.n) { cell.value = Number(totales[c.key] || 0); cell.numFmt = fmt; }
  });
  ws.views = [{ state: 'frozen', ySplit: fila0 }];
  ws.autoFilter = { from: { row: fila0, column: 1 }, to: { row: fila0, column: COLS.length } };

  // ---- Hoja 2: Reporte de Impuestos ----
  const wi = wb.addWorksheet('Reporte de Impuestos');
  wi.getColumn(1).width = 34; wi.getColumn(2).width = 16; wi.getColumn(3).width = 16; wi.getColumn(4).width = 16;
  titulo(wi, 'REPORTE DE IMPUESTOS', 4);
  let r = 3;
  const linea = (a, b, bold = false, num = true) => {
    wi.getCell(r, 1).value = a;
    const c = wi.getCell(r, 2);
    c.value = num ? Number(b || 0) : b;
    if (num) c.numFmt = fmt;
    if (bold) { wi.getCell(r, 1).font = { bold: true }; c.font = { bold: true }; }
    r += 1;
  };
  linea('Empresa', emp.nombre || '', true, false);
  linea('RTN', emp.rtn || 'N/D', false, false);
  linea('Periodo', `${meta.desde} al ${meta.hasta}`, false, false);
  linea('Facturas incluidas', filas.length, false, true);
  linea('Generado', new Date().toLocaleString('es-HN'), false, false);
  r += 1;
  wi.getCell(r, 1).value = 'DESGLOSE POR TASA';
  wi.getCell(r, 1).font = { bold: true };
  r += 1;
  ['Tasa', 'Base imponible', 'Impuesto', 'Importe con imp.'].forEach((h, i) => {
    const c = wi.getCell(r, i + 1);
    c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
  });
  r += 1;
  for (const t of porTasa) {
    wi.getCell(r, 1).value = `${t.nombre} (${t.porcentaje}%)`;
    [t.base, t.impuesto, t.importe].forEach((v, i) => {
      const c = wi.getCell(r, i + 2); c.value = Number(v || 0); c.numFmt = fmt;
    });
    r += 1;
  }
  r += 1;
  linea('Total base gravada', totales.baseGravada, true);
  linea('Total ventas exentas', totales.exento);
  linea('Total ventas exoneradas', totales.baseExonerada);
  linea('Total impuesto a declarar', totales.impuesto, true);
  linea('Total facturado', totales.total, true);

  // ---- Hoja 3: Detalle por tasa y factura ----
  const wd = wb.addWorksheet('Detalle por tasa');
  ['Fecha', 'No. Factura', 'Cliente', 'Tasa', '%', 'Base', 'Impuesto', 'Importe'].forEach((h, i) => {
    const c = wd.getCell(1, i + 1);
    c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3864' } };
    wd.getColumn(i + 1).width = i === 2 ? 30 : 15;
  });
  let rd = 2;
  for (const f of filas) {
    for (const t of f.tasas) {
      wd.getCell(rd, 1).value = f.fecha;
      wd.getCell(rd, 2).value = f.factura;
      wd.getCell(rd, 3).value = f.cliente;
      wd.getCell(rd, 4).value = t.nombre;
      wd.getCell(rd, 5).value = t.porcentaje;
      [t.base, t.impuesto, t.importe].forEach((v, i) => {
        const c = wd.getCell(rd, i + 6); c.value = Number(v || 0); c.numFmt = fmt;
      });
      rd += 1;
    }
  }
  return wb.xlsx.writeBuffer();
}
