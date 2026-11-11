import express from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizar, resumir } from './calculo.js';
import { aCSV, aXLSX } from './exportar.js';

const aquí = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(aquí, '..');
const RUTA_CFG = path.join(raiz, 'config.json');
const CACHE = path.join(raiz, 'cache');
const REPORTES = path.join(raiz, 'reportes');
for (const d of [CACHE, REPORTES]) if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });

const leerJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const cfg = () => leerJSON(RUTA_CFG);

function extraer(desde, hasta) {
  return new Promise((resolve, reject) => {
    const salida = path.join(CACHE, `ventas_${desde}_${hasta}.json`);
    const ps = spawn('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(aquí, 'rms-ventas.ps1'),
      '-Desde', desde, '-Hasta', hasta, '-Salida', salida,
    ], { windowsHide: true });
    let err = '';
    ps.stderr.on('data', (d) => { err += d.toString(); });
    ps.stdout.on('data', (d) => process.stdout.write(`[rms] ${d}`));
    ps.on('error', reject);
    ps.on('close', (code) => {
      if (code !== 0 || !fs.existsSync(salida)) {
        return reject(new Error(err.trim() || `El extractor de RMS termino con codigo ${code}`));
      }
      resolve(leerJSON(salida));
    });
  });
}

const fechaOK = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(raiz, 'web')));

app.get('/api/config', (_req, res) => {
  const c = cfg();
  res.json({ empresa: c.empresa, impuestos: c.impuestos, sql: { server: c.sql.server, database: c.sql.database } });
});

app.put('/api/config', (req, res) => {
  try {
    const c = cfg();
    if (req.body.empresa) c.empresa = { ...c.empresa, ...req.body.empresa };
    if (req.body.impuestos) c.impuestos = { ...c.impuestos, ...req.body.impuestos };
    fs.writeFileSync(RUTA_CFG, JSON.stringify(c, null, 2), 'utf8');
    res.json({ ok: true, empresa: c.empresa, impuestos: c.impuestos });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/ventas', async (req, res) => {
  const { desde, hasta } = req.query;
  if (!fechaOK(desde) || !fechaOK(hasta)) return res.status(400).json({ error: 'Fechas invalidas (use AAAA-MM-DD)' });
  try {
    const c = cfg();
    const datos = await extraer(desde, hasta);
    const filas = normalizar(datos, c);
    res.json({ desde, hasta, generado: datos.generado, filas, resumen: resumir(filas, c) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/exportar', async (req, res) => {
  const { desde, hasta, formato = 'xlsx', claves } = req.body || {};
  if (!fechaOK(desde) || !fechaOK(hasta)) return res.status(400).json({ error: 'Fechas invalidas' });
  try {
    const c = cfg();
    const datos = await extraer(desde, hasta);
    let filas = normalizar(datos, c);
    if (Array.isArray(claves) && claves.length) {
      const set = new Set(claves);
      filas = filas.filter((f) => set.has(f.clave));
    }
    if (!filas.length) return res.status(400).json({ error: 'No hay ventas seleccionadas' });
    const base = `libro_ventas_${desde}_a_${hasta}${Array.isArray(claves) && claves.length ? `_sel${filas.length}` : ''}`;
    if (formato === 'csv') {
      const texto = aCSV(filas, c);
      const archivo = path.join(REPORTES, `${base}.csv`);
      fs.writeFileSync(archivo, texto, 'utf8');
      res.setHeader('X-Archivo-Local', archivo);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`);
      return res.send(texto);
    }
    const buf = await aXLSX(filas, c, { desde, hasta });
    const archivo = path.join(REPORTES, `${base}.xlsx`);
    fs.writeFileSync(archivo, Buffer.from(buf));
    res.setHeader('X-Archivo-Local', archivo);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    res.send(Buffer.from(buf));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const puerto = cfg().servidor?.puerto || 4100;
app.listen(puerto, '127.0.0.1', () => {
  console.log(`Libro de Ventas escuchando en http://localhost:${puerto}`);
});
