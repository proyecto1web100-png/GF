// Normaliza y calcula las cifras fiscales a partir de lo que entrega RMS.
// En RMS de Gaby's Fashion los precios YA incluyen el impuesto:
//   importe_gravado = base + impuesto  ->  base = importe_gravado - impuesto
export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function claveVenta(v) {
  return `${v.StoreID}-${v.TransactionNumber}`;
}

function estadoDe(v) {
  if (v.Status && Number(v.Status) !== 0) return 'anulada';
  if (Number(v.RecallType) !== 0) return 'suspendida';
  if (Number(v.Total) < 0) return 'devolucion';
  return 'valida';
}

export function normalizar(datos, cfg) {
  const incluyen = cfg?.impuestos?.preciosIncluyenImpuesto !== false;
  const ventas = Array.isArray(datos.ventas) ? datos.ventas : (datos.ventas ? [datos.ventas] : []);
  const desglose = Array.isArray(datos.desglose) ? datos.desglose : (datos.desglose ? [datos.desglose] : []);

  const porVenta = new Map();
  for (const d of desglose) {
    const k = `${d.StoreID}-${d.TransactionNumber}`;
    if (!porVenta.has(k)) porVenta.set(k, []);
    const impuesto = r2(d.impuesto);
    const importe = r2(d.importe);
    porVenta.get(k).push({
      codigo: d.codigo_tasa,
      nombre: d.nombre_tasa,
      porcentaje: Number(d.porcentaje) || 0,
      gravable: Number(d.gravable) === 1,
      importe,
      base: incluyen ? r2(importe - impuesto) : importe,
      impuesto,
    });
  }

  return ventas.map((v) => {
    const k = claveVenta(v);
    const tasas = porVenta.get(k) || [];
    const impuesto = r2(v.SalesTax ?? v.impuesto_detalle);
    const gravadoConImp = r2(v.importe_gravado);
    const exento = r2(v.importe_exento);
    const exonerado = v.exonerado === true || v.exonerado === 1;
    const base = incluyen ? r2(gravadoConImp - impuesto) : gravadoConImp;
    return {
      clave: k,
      tienda: v.StoreID,
      transaccion: v.TransactionNumber,
      factura: (v.ReferenceNumber && String(v.ReferenceNumber).trim()) || String(v.TransactionNumber),
      fecha: v.Time ? String(v.Time).slice(0, 10) : '',
      hora: v.Time ? String(v.Time).slice(11, 16) : '',
      cliente: (v.cliente || '').trim() || 'CLIENTE FINAL',
      rtn: (v.rtn_cliente || '').trim(),
      exonerado,
      cajero: v.cajero || '',
      articulos: Number(v.articulos) || 0,
      descuento: r2(v.descuento),
      baseGravada: exonerado ? 0 : base,
      baseExonerada: exonerado ? base : 0,
      exento,
      impuesto: exonerado ? 0 : impuesto,
      total: r2(v.Total),
      estado: estadoDe(v),
      tasas,
    };
  });
}

export function resumir(filas, cfg) {
  const tasas = new Map();
  const t = { registros: 0, baseGravada: 0, baseExonerada: 0, exento: 0, impuesto: 0, descuento: 0, total: 0 };
  for (const f of filas) {
    t.registros += 1;
    t.baseGravada += f.baseGravada;
    t.baseExonerada += f.baseExonerada;
    t.exento += f.exento;
    t.impuesto += f.impuesto;
    t.descuento += f.descuento;
    t.total += f.total;
    for (const x of f.tasas) {
      const key = x.codigo || 'SIN-TASA';
      if (!tasas.has(key)) tasas.set(key, { codigo: key, nombre: x.nombre, porcentaje: x.porcentaje, base: 0, impuesto: 0, importe: 0 });
      const a = tasas.get(key);
      a.base += f.exonerado ? 0 : x.base;
      a.impuesto += f.exonerado ? 0 : x.impuesto;
      a.importe += x.importe;
    }
  }
  for (const k of Object.keys(t)) if (k !== 'registros') t[k] = r2(t[k]);
  const porTasa = [...tasas.values()].map((a) => ({ ...a, base: r2(a.base), impuesto: r2(a.impuesto), importe: r2(a.importe) }));
  porTasa.sort((a, b) => b.porcentaje - a.porcentaje);
  return { totales: t, porTasa, moneda: cfg?.empresa?.moneda || 'L.' };
}
