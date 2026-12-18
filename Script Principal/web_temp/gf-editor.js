/* ============================================================
   GABY'S FASHION - Editor de imagenes promocionales (panel)

   Editor tipo Photoshop basico para armar imagenes de ofertas,
   cupones y promociones con foto, nombre y precio del producto.
   Todo queda editable: cada texto, foto y forma es una capa.

   Los disenos se guardan SOLO en este navegador (IndexedDB), no
   en ninguna base de datos. Para pasarlos a otro equipo: "Mis
   disenos" -> Exportar / Importar archivo.

   Usa Fabric.js 5.3 (se carga del CDN la primera vez que se abre).
   Entrada desde el panel:  abrirEditor({ plantilla, productos, cupon, pct })
   ============================================================ */
(function () {
'use strict';

const FABRIC_URL = 'https://cdnjs.cloudflare.com/ajax/libs/fabric.js/5.3.0/fabric.min.js';
const FUENTES = ['Playfair Display', 'Cormorant Garamond', 'Inter', 'Montserrat', 'Poppins', 'Bebas Neue', 'Anton', 'Oswald', 'Great Vibes', 'Dancing Script', 'Lato'];
const FUENTES_CSS = 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,700;0,900;1,400;1,700&family=Cormorant+Garamond:ital,wght@0,400;0,600;0,700;1,400&family=Inter:wght@400;600;800&family=Montserrat:wght@400;600;800;900&family=Poppins:wght@400;600;800&family=Bebas+Neue&family=Anton&family=Oswald:wght@400;600;700&family=Great+Vibes&family=Dancing+Script:wght@400;700&family=Lato:wght@400;700;900&display=swap';
const PALETA = ['#C9A84C', '#E8CC7A', '#0A0A0A', '#1E1E1E', '#F0EAD6', '#FFFFFF', '#F6F1E7', '#D8544F', '#B0302B', '#4CAF7A', '#1F6FB2', '#E89AB0', '#7A4FA0', '#000000'];
const TAMANOS = [
  { id: 'post', n: 'Post cuadrado', w: 1080, h: 1080 },
  { id: 'vertical', n: 'Post vertical (4:5)', w: 1080, h: 1350 },
  { id: 'historia', n: 'Historia / Estado WhatsApp', w: 1080, h: 1920 },
  { id: 'facebook', n: 'Facebook horizontal', w: 1200, h: 630 },
  { id: 'banner', n: 'Banner de la página', w: 1920, h: 700 }
];
// Propiedades propias que se guardan con cada capa
const PROPS = ['gfName', 'gfRole', 'gfFx', 'gfCrop', 'gfClip', 'gfGrad', 'gfLocked', 'gfSrcOrig', 'selectable', 'evented', 'lockMovementX', 'lockMovementY', 'lockScalingX', 'lockScalingY', 'lockRotation', 'hasControls', 'crossOrigin'];

let cv = null;              // fabric.Canvas
let W = 1080, H = 1080, Z = 0.5;
let D = null;               // diseno actual { id, nombre, w, h, ... }
let hist = [], hi = -1, cargando = false, tSnap = null, tGuardar = null;
let tab = 'plantillas';
let elegidos = [];          // productos elegidos para las plantillas
let cuponSel = null, pctPromo = null;
let portapapeles = null;
let guias = { v: false, h: false };
let abierto = false;

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtL = n => 'L. ' + Math.round(n).toLocaleString('en-US');
const nuevoId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sinTildes = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
let tAviso = null;
function aviso(m, t) {
  const el = document.getElementById('gedToast');
  if (el && abierto) {
    el.textContent = m; el.className = 'ged-toast on ' + (t || 'success');
    clearTimeout(tAviso); if (t !== 'loading') tAviso = setTimeout(() => el.classList.remove('on'), t === 'error' ? 6000 : 3000);
  } else if (typeof setStatus === 'function') setStatus(m, t || 'success');
}

// ── Almacen local (IndexedDB) ─────────────────────────────────
const DB = {
  db: null,
  abrir() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('gf-editor', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('disenos', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(modo, fn) {
    const db = await this.abrir();
    return new Promise((res, rej) => {
      const t = db.transaction('disenos', modo), req = fn(t.objectStore('disenos'));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  },
  todos() { return this.tx('readonly', s => s.getAll()); },
  uno(id) { return this.tx('readonly', s => s.get(id)); },
  guardar(d) { return this.tx('readwrite', s => s.put(d)); },
  borrar(id) { return this.tx('readwrite', s => s.delete(id)); }
};

// ── Carga de librerias y fuentes ──────────────────────────────
function cargarScript(src) {
  return new Promise((res, rej) => {
    if (window.fabric) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar el editor (revisá la conexión).'));
    document.head.appendChild(s);
  });
}
let fuentesListas = null;
function cargarFuentes() {
  if (fuentesListas) return fuentesListas;
  if (!document.querySelector('link[data-gfed-fuentes]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = FUENTES_CSS; l.setAttribute('data-gfed-fuentes', '1');
    document.head.appendChild(l);
  }
  const todas = Promise.all(FUENTES.flatMap(f => [document.fonts.load(`400 40px "${f}"`), document.fonts.load(`700 40px "${f}"`)])).catch(() => {});
  // Si alguna fuente llegó tarde, los textos se vuelven a medir con la buena
  todas.then(() => {
    if (!cv || !window.fabric) return;
    FUENTES.forEach(f => fabric.util.clearFabricFontCache && fabric.util.clearFabricFontCache(f));
    cv.getObjects().forEach(o => { if (o.initDimensions) { o.initDimensions(); o.setCoords(); } });
    cv.requestRenderAll();
  });
  fuentesListas = Promise.race([todas, new Promise(r => setTimeout(r, 4000))]);
  return fuentesListas;
}
async function asegurarFuente(f) {
  try { await Promise.race([Promise.all([document.fonts.load(`400 40px "${f}"`), document.fonts.load(`700 40px "${f}"`)]), new Promise(r => setTimeout(r, 3000))]); } catch (e) {}
  if (fabric.util.clearFabricFontCache) fabric.util.clearFabricFontCache(f);
}

// ── Datos del panel (productos, descuentos, cupones) ──────────
function productosPanel() { try { return Array.isArray(allProducts) ? allProducts : []; } catch (e) { return []; } }
function cfgPanel() { try { return CFG_HOJA || {}; } catch (e) { return {}; } }
// "L. 1,950.00" -> 1950 (el punto de "L." no cuenta como decimal)
function precioNum(s) { const m = String(s || '').match(/\d[\d,]*(\.\d+)?/); const n = m ? parseFloat(m[0].replace(/,/g, '')) : NaN; return isNaN(n) ? 0 : n; }
function pctWebActivo() {
  const c = cfgPanel();
  if (/^(false|no)$/i.test(String(c.promoWebActiva || ''))) return 0;
  return parseFloat(c.promoWebPct) || 0;
}
// El mismo descuento que ve el cliente en la página: el mayor entre el del
// producto (liquidación), el de su categoría y el descuento web.
function descuentoDe(p) {
  let pct = 0;
  try { pct = Math.max(pct, LIQ.get(liqKey(p.nombre)) || 0); } catch (e) {}
  try {
    const dc = (typeof DESC_CATS !== 'undefined' && Object.keys(DESC_CATS).length) ? DESC_CATS : (JSON.parse(cfgPanel().descCategorias || '{}') || {});
    const k = Object.keys(dc).find(x => sinTildes(x) === sinTildes(p.categoria));
    if (k) pct = Math.max(pct, parseFloat(dc[k]) || 0);
  } catch (e) {}
  pct = Math.max(pct, pctWebActivo());
  return pct;
}
function datosProducto(p, pctForzado) {
  const base = precioNum(p.precio);
  const pct = pctForzado != null ? pctForzado : descuentoDe(p);
  return {
    nombre: String(p.nombre || '').trim(), imagen: p.imagen || '', categoria: p.categoria || '',
    base, pct, final: base > 0 ? Math.round(base * (1 - pct / 100)) : 0
  };
}
function fotoGrande(url) {
  const u = String(url || '').trim();
  const m = u.match(/^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/);
  if (!m || /^[a-z]{1,3}_[^/]*\//.test(m[2])) return u;
  return m[1] + 'f_png,q_auto,c_limit,w_1400/' + m[2];
}
function whatsappTienda() {
  const n = String(cfgPanel().storeWA || '').replace(/\D/g, '');
  if (n.length === 11 && n.startsWith('504')) return n.slice(3, 7) + '-' + n.slice(7);
  return n;
}

// ── Imagenes ──────────────────────────────────────────────────
// Se piden con CORS para poder descargar el diseño. Si el sitio de la foto no
// lo permite, se pide por wsrv.nl (proxy público de imágenes).
function imagenDesdeURL(url) {
  return new Promise(res => {
    if (!url) return res(null);
    const ok = (img, err) => img && !err && img.width > 0;
    fabric.Image.fromURL(url, (img, err) => {
      if (ok(img, err)) return res(img);
      if (/^data:/.test(url)) return res(null);
      const prox = 'https://wsrv.nl/?url=' + encodeURIComponent(url.replace(/^https?:\/\//, '')) + '&w=1400&output=png';
      fabric.Image.fromURL(prox, (i2, e2) => res(ok(i2, e2) ? i2 : null), { crossOrigin: 'anonymous' });
    }, { crossOrigin: 'anonymous' });
  });
}
// Achica lo que se sube desde el equipo para que el diseño no pese de más.
function leerArchivo(file, max) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, (max || 1800) / Math.max(im.width, im.height));
        if (k >= 1 && file.size < 1.5e6) return res(fr.result);
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL(/png|webp|gif/i.test(file.type) ? 'image/png' : 'image/jpeg', 0.9));
      };
      im.onerror = () => rej(new Error('No es una imagen válida.'));
      im.src = fr.result;
    };
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(file);
  });
}
function encajar(obj, x, y, w, h, cubrir) {
  const k = (cubrir ? Math.max : Math.min)(w / obj.width, h / obj.height);
  obj.set({ scaleX: k, scaleY: k, originX: 'center', originY: 'center', left: x + w / 2, top: y + h / 2 });
  return obj;
}

// ── Objetos base ──────────────────────────────────────────────
function texto(t, o) {
  return new fabric.Textbox(t, Object.assign({
    fontFamily: 'Inter', fontSize: Math.round(W * 0.04), fill: '#F0EAD6', textAlign: 'center',
    originX: 'center', originY: 'top', left: W / 2, top: 0, width: W * 0.8, lineHeight: 1.1, splitByGrapheme: false
  }, o || {}));
}
function rect(o) { return new fabric.Rect(Object.assign({ left: 0, top: 0, width: 200, height: 200, fill: '#C9A84C', strokeWidth: 0 }, o || {})); }
function fondo(fill) {
  return rect({ left: 0, top: 0, width: W, height: H, fill: fill || '#0A0A0A', gfRole: 'fondo', gfName: 'Fondo', selectable: false, evented: false, gfLocked: true, hoverCursor: 'default' });
}
function gradiente(o, c1, c2, ang) {
  const a = (ang || 0) * Math.PI / 180, w = o.width, h = o.height;
  const cx = w / 2, cy = h / 2, r = Math.abs(w / 2 * Math.cos(a)) + Math.abs(h / 2 * Math.sin(a));
  return new fabric.Gradient({
    type: 'linear', gradientUnits: 'pixels',
    coords: { x1: cx - Math.cos(a) * r, y1: cy - Math.sin(a) * r, x2: cx + Math.cos(a) * r, y2: cy + Math.sin(a) * r },
    colorStops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }]
  });
}
function ponerGradiente(o, c1, c2, ang) { o.set({ fill: gradiente(o, c1, c2, ang), gfGrad: { c1, c2, ang: ang || 0 } }); }
function estrellaPts(puntas, rExt, rInt) {
  const pts = [];
  for (let i = 0; i < puntas * 2; i++) {
    const r = i % 2 ? rInt : rExt, a = Math.PI / puntas * i - Math.PI / 2;
    pts.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
  }
  return pts;
}
const sombraSuave = () => new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: 30, offsetX: 0, offsetY: 12 });

// ── Plantillas ────────────────────────────────────────────────
const marca = (o) => texto("GABY'S FASHION", Object.assign({ fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(W * 0.042), charSpacing: 300, fill: '#C9A84C', gfName: 'Marca' }, o || {}));
const pie = (o) => texto(`Pedí por WhatsApp ${whatsappTienda() ? '· ' + whatsappTienda() + ' ' : ''}· gabysfashion.netlify.app`, Object.assign({ fontSize: Math.round(W * 0.024), fill: '#9A8E7A', gfName: 'Contacto', width: W * 0.9 }, o || {}));

async function tarjetaProducto(p, x, y, w, h, o) {
  o = o || {};
  const capas = [];
  capas.push(rect({ left: x, top: y, width: w, height: h, rx: Math.round(w * 0.04), ry: Math.round(w * 0.04), fill: o.cardFill || '#FFFFFF', shadow: o.sombra === false ? null : sombraSuave(), gfName: 'Tarjeta foto' }));
  const img = await imagenDesdeURL(fotoGrande(p.imagen));
  if (img) { encajar(img, x + w * 0.07, y + h * 0.07, w * 0.86, h * 0.86); img.set({ gfName: 'Foto ' + p.nombre.slice(0, 24) }); capas.push(img); }
  else capas.push(texto('(sin foto — subí una en Imágenes)', { left: x + w / 2, top: y + h / 2 - W * 0.02, width: w * 0.8, fontSize: Math.round(W * 0.025), fill: '#9A8E7A', gfName: 'Aviso foto' }));
  return capas;
}
function etiquetaPct(pct, cx, cy, r, o) {
  o = o || {};
  const sello = new fabric.Polygon(estrellaPts(16, r, r * 0.86), { left: cx, top: cy, originX: 'center', originY: 'center', fill: o.fill || '#D8544F', angle: -8, gfName: 'Sello descuento', shadow: sombraSuave() });
  const t = texto(`-${pct}%`, { left: cx, top: cy, originY: 'center', width: r * 1.8, fontFamily: 'Anton', fontSize: Math.round(r * 0.62), fill: '#FFFFFF', angle: -8, gfName: 'Texto descuento' });
  return [sello, t];
}

const PLANTILLAS = [
  { id: 'oferta', n: 'Producto en oferta', d: 'Foto, nombre, precio antes y ahora, sello de descuento', necesita: 'producto' },
  { id: 'claro', n: 'Producto elegante claro', d: 'Fondo crema, estilo boutique', necesita: 'producto' },
  { id: 'nuevo', n: 'Recién llegado', d: 'Para novedades, sin descuento', necesita: 'producto' },
  { id: 'varios', n: 'Varios productos', d: 'Hasta 6 productos con su precio', necesita: 'productos' },
  { id: 'cupon', n: 'Cupón', d: 'Código grande, valor y condiciones' },
  { id: 'promo', n: 'Promoción general', d: 'El % de descuento de toda la tienda' },
  { id: 'blanco', n: 'En blanco', d: 'Solo el fondo' }
];

async function construirPlantilla(id) {
  const capas = [];
  const vertical = H / W > 1.15, apaisado = W / H > 1.4;
  const s = W / 1080;
  const prods = elegidos.length ? elegidos : [];
  const p = prods[0] || { nombre: 'Nombre del producto', imagen: '', base: 1000, pct: pctPromo != null ? pctPromo : 20, final: 800 };
  if (pctPromo != null && prods[0]) { p.pct = pctPromo; p.final = Math.round(p.base * (1 - pctPromo / 100)); }

  if (id === 'blanco') { capas.push(fondo('#FFFFFF')); return capas; }

  if (id === 'oferta' || id === 'nuevo' || id === 'claro') {
    const claro = id === 'claro';
    const bg = fondo(); ponerGradiente(bg, claro ? '#FBF8F1' : '#16130D', claro ? '#EFE6D2' : '#050505', 90); capas.push(bg);
    capas.push(rect({ left: 28 * s, top: 28 * s, width: W - 56 * s, height: H - 56 * s, fill: 'transparent', stroke: claro ? '#B08D3C' : '#C9A84C', strokeWidth: 2 * s, gfName: 'Marco' }));
    if (apaisado) {
      const cw = H * 0.78, x0 = W * 0.06, y0 = (H - cw) / 2;
      capas.push(...await tarjetaProducto(p, x0, y0, cw, cw));
      const tx = x0 + cw + W * 0.05, tw = W - tx - W * 0.06, cx = tx + tw / 2;
      capas.push(marca({ left: cx, top: H * 0.12, width: tw, fill: claro ? '#B08D3C' : '#C9A84C' }));
      if (id === 'nuevo') capas.push(texto('RECIÉN LLEGADO', { left: cx, top: H * 0.25, width: tw, fontFamily: 'Montserrat', fontWeight: 800, charSpacing: 250, fontSize: Math.round(H * 0.05), fill: claro ? '#1A1A1A' : '#F0EAD6', gfName: 'Título' }));
      capas.push(texto(p.nombre, { left: cx, top: H * 0.36, width: tw, fontFamily: 'Cormorant Garamond', fontWeight: 600, fontSize: Math.round(H * 0.075), fill: claro ? '#1A1A1A' : '#F0EAD6', gfName: 'Nombre' }));
      if (p.pct > 0 && id !== 'nuevo') capas.push(texto('Antes ' + fmtL(p.base), { left: cx, top: H * 0.58, width: tw, fontSize: Math.round(H * 0.045), fill: '#9A8E7A', linethrough: true, gfName: 'Precio antes' }));
      capas.push(texto(fmtL(id === 'nuevo' ? p.base : p.final), { left: cx, top: H * 0.65, width: tw, fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(H * 0.13), fill: claro ? '#B08D3C' : '#E8CC7A', gfName: 'Precio' }));
      if (p.pct > 0 && id !== 'nuevo') capas.push(...etiquetaPct(p.pct, x0 + cw - H * 0.04, y0 + H * 0.06, H * 0.11));
      return capas;
    }
    capas.push(marca({ top: H * (vertical ? 0.06 : 0.055), fill: claro ? '#B08D3C' : '#C9A84C' }));
    let y = H * (vertical ? 0.12 : 0.115);
    if (id === 'nuevo') {
      capas.push(texto('RECIÉN LLEGADO', { top: y, fontFamily: 'Montserrat', fontWeight: 800, charSpacing: 300, fontSize: Math.round(W * 0.05), fill: claro ? '#1A1A1A' : '#F0EAD6', gfName: 'Título' }));
      y += W * 0.08;
    }
    const cw = vertical ? W * 0.78 : W * 0.56, ch = vertical ? Math.min(H * 0.5, W * 0.85) : H * 0.47;
    const cx0 = (W - cw) / 2;
    capas.push(...await tarjetaProducto(p, cx0, y, cw, ch));
    y += ch + H * (vertical ? 0.035 : 0.03);
    capas.push(texto(p.nombre, { top: y, fontFamily: 'Cormorant Garamond', fontWeight: 600, fontSize: Math.round(W * 0.058), fill: claro ? '#1A1A1A' : '#F0EAD6', width: W * 0.84, gfName: 'Nombre' }));
    y += W * 0.075 * (p.nombre.length > 32 ? 2 : 1) + H * 0.01;
    if (p.pct > 0 && id !== 'nuevo') {
      capas.push(texto('Antes ' + fmtL(p.base), { top: y, fontSize: Math.round(W * 0.036), fill: '#9A8E7A', linethrough: true, gfName: 'Precio antes' }));
      y += W * 0.05;
    }
    capas.push(texto(fmtL(id === 'nuevo' ? p.base : p.final), { top: y, fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(W * 0.1), fill: claro ? '#B08D3C' : '#E8CC7A', gfName: 'Precio' }));
    if (p.pct > 0 && id !== 'nuevo') capas.push(...etiquetaPct(p.pct, cx0 + cw - W * 0.03, H * (vertical ? 0.12 : 0.115) + (id === 'nuevo' ? W * 0.08 : 0) + W * 0.1, W * 0.095));
    if (id === 'nuevo') capas.push(...(() => { const r = rect({ left: cx0 + cw * 0.06, top: H * 0.12 + W * 0.08 + cw * 0.05, width: W * 0.17, height: W * 0.06, rx: W * 0.03, ry: W * 0.03, fill: '#C9A84C', gfName: 'Etiqueta Nuevo' }); return [r, texto('NUEVO', { left: r.left + r.width / 2, top: r.top + W * 0.012, width: r.width, fontFamily: 'Montserrat', fontWeight: 800, charSpacing: 200, fontSize: Math.round(W * 0.03), fill: '#0A0A0A', gfName: 'Texto Nuevo' })]; })());
    capas.push(pie({ top: H - 28 * s - H * 0.06, fill: claro ? '#6B5E48' : '#9A8E7A' }));
    return capas;
  }

  if (id === 'varios') {
    const lista = (prods.length ? prods : [p, p, p, p]).slice(0, 6);
    const bg = fondo(); ponerGradiente(bg, '#16130D', '#050505', 90); capas.push(bg);
    capas.push(marca({ top: H * 0.045 }));
    const pctMax = Math.max(0, ...lista.map(x => x.pct || 0));
    capas.push(texto(pctMax ? `HASTA -${pctMax}%` : 'NUESTRA SELECCIÓN', { top: H * 0.045 + W * 0.065, width: W * 0.92, fontFamily: 'Anton', fontSize: Math.round(W * 0.075), fill: '#F0EAD6', charSpacing: 40, gfName: 'Título' }));
    const n = lista.length, cols = apaisado ? Math.min(n, 4) : n <= 2 ? n : n <= 4 ? 2 : 3, filas = Math.ceil(n / cols);
    const top = H * 0.045 + W * 0.2, bottom = H - H * 0.08, gx = W * 0.035;
    const cwid = (W - gx * (cols + 1)) / cols, chei = (bottom - top) / filas;
    for (let i = 0; i < n; i++) {
      const q = lista[i], c = i % cols, f = Math.floor(i / cols);
      const x = gx + c * (cwid + gx), y = top + f * chei;
      const fh = chei * 0.62;
      capas.push(...await tarjetaProducto(q, x, y, cwid, fh));
      capas.push(texto(q.nombre, { left: x + cwid / 2, top: y + fh + chei * 0.03, width: cwid, fontSize: Math.round(Math.min(W * 0.03, cwid * 0.075)), fill: '#F0EAD6', gfName: 'Nombre ' + (i + 1) }));
      capas.push(texto(fmtL(q.final || q.base) + (q.pct ? `  ·  -${q.pct}%` : ''), { left: x + cwid / 2, top: y + fh + chei * 0.17, width: cwid, fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(Math.min(W * 0.045, cwid * 0.11)), fill: '#E8CC7A', gfName: 'Precio ' + (i + 1) }));
    }
    capas.push(pie({ top: H - H * 0.055 }));
    return capas;
  }

  if (id === 'cupon') {
    let c = cuponSel;
    if (!c) { try { c = (CUPONES || []).find(x => x.activo !== 'no'); } catch (e) {} }
    c = c || { codigo: 'CODIGO', tipo: 'pct', valor: 10, minimo: 0, hasta: '' };
    const valor = c.tipo === 'monto' ? fmtL(c.valor) : (+c.valor) + '%';
    const bg = fondo(); ponerGradiente(bg, '#1C170C', '#070707', 120); capas.push(bg);
    const tw = W * 0.82, th = Math.min(H * 0.62, W * 0.82), tx = (W - tw) / 2, ty = (H - th) / 2;
    capas.push(rect({ left: tx, top: ty, width: tw, height: th, rx: 24 * s, ry: 24 * s, fill: '#141414', stroke: '#C9A84C', strokeWidth: 3 * s, strokeDashArray: [18 * s, 12 * s], gfName: 'Ticket' }));
    capas.push(marca({ top: ty - W * 0.09 }));
    capas.push(texto('CUPÓN DE DESCUENTO', { top: ty + th * 0.08, fontFamily: 'Montserrat', fontWeight: 600, charSpacing: 400, fontSize: Math.round(W * 0.03), fill: '#C9A84C', gfName: 'Título' }));
    capas.push(texto(valor, { top: ty + th * 0.17, fontFamily: 'Anton', fontSize: Math.round(W * 0.2), fill: '#F0EAD6', gfName: 'Valor' }));
    capas.push(texto('de descuento en tu compra por la página', { top: ty + th * 0.47, fontSize: Math.round(W * 0.03), fill: '#9A8E7A', gfName: 'Detalle' }));
    const bw = tw * 0.66, bh = W * 0.11, bx = (W - bw) / 2, by = ty + th * 0.6;
    capas.push(rect({ left: bx, top: by, width: bw, height: bh, rx: 12 * s, ry: 12 * s, fill: '#C9A84C', gfName: 'Caja código' }));
    capas.push(texto(String(c.codigo || '').toUpperCase(), { top: by + bh * 0.16, width: bw, fontFamily: 'Bebas Neue', fontSize: Math.round(bh * 0.72), charSpacing: 250, fill: '#0A0A0A', gfName: 'Código' }));
    const cond = [];
    if (+c.minimo > 0) cond.push('En compras desde ' + fmtL(+c.minimo));
    if (c.hasta) cond.push('Válido hasta el ' + c.hasta.split('-').reverse().join('/'));
    capas.push(texto(cond.join(' · ') || 'Escribí el código en el carrito de la página', { top: ty + th * 0.85, width: tw * 0.9, fontSize: Math.round(W * 0.026), fill: '#9A8E7A', gfName: 'Condiciones' }));
    capas.push(pie({ top: ty + th + W * 0.05 }));
    return capas;
  }

  if (id === 'promo') {
    const pct = pctPromo != null ? pctPromo : (pctWebActivo() || 20);
    const bg = fondo(); ponerGradiente(bg, '#C9A84C', '#7A5E1E', 135); capas.push(bg);
    capas.push(new fabric.Circle({ left: W * 0.82, top: H * 0.12, radius: W * 0.28, originX: 'center', originY: 'center', fill: 'rgba(255,255,255,0.08)', gfName: 'Círculo decorativo' }));
    capas.push(new fabric.Circle({ left: W * 0.1, top: H * 0.92, radius: W * 0.22, originX: 'center', originY: 'center', fill: 'rgba(0,0,0,0.12)', gfName: 'Círculo decorativo 2' }));
    capas.push(marca({ top: H * 0.08, fill: '#0A0A0A' }));
    capas.push(texto(pct + '%', { top: H * (vertical ? 0.25 : 0.2), fontFamily: 'Anton', fontSize: Math.round(W * 0.33), fill: '#0A0A0A', gfName: 'Porcentaje' }));
    capas.push(texto('DE DESCUENTO', { top: H * (vertical ? 0.25 : 0.2) + W * 0.38, fontFamily: 'Montserrat', fontWeight: 800, charSpacing: 300, fontSize: Math.round(W * 0.06), fill: '#0A0A0A', gfName: 'Subtítulo' }));
    capas.push(texto('en toda la tienda, comprando desde la página web', { top: H * (vertical ? 0.25 : 0.2) + W * 0.47, fontFamily: 'Cormorant Garamond', fontStyle: 'italic', fontWeight: 600, fontSize: Math.round(W * 0.045), fill: '#1A1A1A', gfName: 'Detalle' }));
    const c = cfgPanel(), fechas = [];
    if (c.promoWebHasta) fechas.push('Hasta el ' + String(c.promoWebHasta).split('-').reverse().join('/'));
    capas.push(texto(fechas.join('') || 'Por tiempo limitado', { top: H * 0.82, fontSize: Math.round(W * 0.03), fill: '#0A0A0A', fontWeight: 600, gfName: 'Vigencia' }));
    capas.push(pie({ top: H * 0.88, fill: '#1A1A1A' }));
    return capas;
  }
  return [fondo()];
}

async function aplicarPlantilla(id) {
  if (cv.getObjects().length > 1 && !confirm('La plantilla reemplaza lo que hay en el diseño actual. ¿Seguir? (Si querés conservarlo, primero "Guardar copia".)')) return;
  cerrarCajonMovil();
  aviso('Armando la plantilla…', 'loading');
  await cargarFuentes();
  const capas = await construirPlantilla(id);
  cargando = true;
  cv.clear(); cv.backgroundColor = '#FFFFFF';
  capas.forEach(o => cv.add(o));
  cargando = false;
  aplicarBloqueos();
  cv.discardActiveObject(); cv.requestRenderAll();
  if (D && (!D.nombre || /^Diseño/.test(D.nombre))) { D.nombre = (PLANTILLAS.find(x => x.id === id) || {}).n + (elegidos[0] ? ' · ' + elegidos[0].nombre.slice(0, 30) : ''); $('gedNombre').value = D.nombre; }
  snap(true);
  const faltan = capas.filter(o => o.gfName === 'Aviso foto').length;
  aviso(faltan ? `Listo. ${faltan} foto(s) no se pudieron traer: subilas desde Imágenes.` : 'Plantilla lista: tocá cualquier texto o foto para editarlo.', faltan ? 'error' : 'success');
}

// ── Lienzo ────────────────────────────────────────────────────
function crearLienzo() {
  fabric.textureSize = 4096;
  fabric.Object.prototype.set({ transparentCorners: false, cornerColor: '#C9A84C', cornerStrokeColor: '#0A0A0A', borderColor: '#C9A84C', cornerSize: 12, cornerStyle: 'circle', borderScaleFactor: 1.5, padding: 4 });
  cv = new fabric.Canvas('gedCanvas', { preserveObjectStacking: true, backgroundColor: '#FFFFFF', stopContextMenu: true, fireRightClick: false, enableRetinaScaling: true });
  const cambio = () => { if (!cargando) snapDeb(); };
  cv.on('object:added', cambio); cv.on('object:removed', cambio); cv.on('object:modified', cambio);
  cv.on('text:changed', () => { snapDeb(); pintarCapas(); });
  cv.on('selection:created', () => { pintarProps(); pintarCapas(); });
  cv.on('selection:updated', () => { pintarProps(); pintarCapas(); });
  cv.on('selection:cleared', () => { pintarProps(); pintarCapas(); });
  cv.on('object:scaling', e => { if (e.target && e.target.gfClip) {} });
  cv.on('object:moving', e => {
    const o = e.target, c = o.getCenterPoint(), t = 8 / Z;
    guias.v = Math.abs(c.x - W / 2) < t; guias.h = Math.abs(c.y - H / 2) < t;
    if (guias.v || guias.h) o.setPositionByOrigin(new fabric.Point(guias.v ? W / 2 : c.x, guias.h ? H / 2 : c.y), 'center', 'center');
  });
  cv.on('mouse:up', () => { if (guias.v || guias.h) { guias = { v: false, h: false }; cv.requestRenderAll(); } });
  cv.on('after:render', () => {
    if (!guias.v && !guias.h) return;
    const ctx = cv.getContext(); ctx.save(); ctx.strokeStyle = '#ff3ea5'; ctx.lineWidth = 1; ctx.setLineDash([6, 4]);
    if (guias.v) { ctx.beginPath(); ctx.moveTo(W * Z / 2, 0); ctx.lineTo(W * Z / 2, H * Z); ctx.stroke(); }
    if (guias.h) { ctx.beginPath(); ctx.moveTo(0, H * Z / 2); ctx.lineTo(W * Z, H * Z / 2); ctx.stroke(); }
    ctx.restore();
  });
}
function tamano(w, h) {
  W = w; H = h;
  ajustar();
}
function ponerZoom(z) {
  Z = Math.max(0.05, Math.min(3, z));
  cv.setDimensions({ width: Math.round(W * Z), height: Math.round(H * Z) });
  cv.setZoom(Z);
  $('gedZoom').textContent = Math.round(Z * 100) + '%';
  cv.requestRenderAll();
}
function ajustar() {
  const st = $('gedStage');
  const z = Math.min((st.clientWidth - 48) / W, (st.clientHeight - 48) / H);
  ponerZoom(z > 0 ? z : 0.4);
}
function aplicarBloqueos() {
  cv.getObjects().forEach(o => {
    const b = !!o.gfLocked;
    o.set({ selectable: !b, evented: !b, lockMovementX: b, lockMovementY: b, lockScalingX: b, lockScalingY: b, lockRotation: b, hasControls: !b });
  });
}

// ── Historial y guardado ──────────────────────────────────────
function jsonActual() { return JSON.stringify(cv.toJSON(PROPS)); }
function snapDeb() { clearTimeout(tSnap); tSnap = setTimeout(() => snap(), 250); }
function snap(forzar) {
  if (cargando || !cv) return;
  const j = jsonActual();
  if (!forzar && hist[hi] === j) return;
  hist = hist.slice(0, hi + 1); hist.push(j);
  if (hist.length > 40) hist.shift();
  hi = hist.length - 1;
  pintarCapas();
  programarGuardado();
}
function cargarJSON(j) {
  return new Promise(res => {
    cargando = true;
    cv.loadFromJSON(j, () => {
      cargando = false; aplicarBloqueos(); cv.requestRenderAll(); pintarCapas(); pintarProps(); res();
    });
  });
}
function deshacer() { if (hi > 0) { hi--; cargarJSON(hist[hi]).then(programarGuardado); } }
function rehacer() { if (hi < hist.length - 1) { hi++; cargarJSON(hist[hi]).then(programarGuardado); } }
function programarGuardado() {
  $('gedGuardado').textContent = 'sin guardar…';
  clearTimeout(tGuardar); tGuardar = setTimeout(guardarAhora, 1200);
}
async function guardarAhora() {
  clearTimeout(tGuardar);
  if (!D || !cv) return;
  try {
    D.nombre = ($('gedNombre').value || 'Diseño sin nombre').trim();
    D.w = W; D.h = H; D.json = jsonActual(); D.fecha = Date.now();
    try { D.thumb = cv.toDataURL({ format: 'jpeg', quality: 0.7, multiplier: 260 / Math.max(W, H) / Z }); } catch (e) { D.thumb = ''; }
    await DB.guardar(D);
    localStorage.setItem('gf_ed_ultimo', D.id);
    $('gedGuardado').textContent = 'guardado en este equipo';
  } catch (e) { $('gedGuardado').textContent = 'no se pudo guardar: ' + e.message; }
}

// ── Disenos ───────────────────────────────────────────────────
async function nuevoDiseno(t, plantilla) {
  if (D) await guardarAhora();
  const tm = t || TAMANOS[0];
  D = { id: nuevoId(), nombre: 'Diseño sin nombre', w: tm.w, h: tm.h, json: null, fecha: Date.now() };
  $('gedNombre').value = D.nombre;
  cargando = true; cv.clear(); cargando = false;
  tamano(tm.w, tm.h);
  hist = []; hi = -1;
  if (plantilla) await aplicarPlantilla(plantilla);
  else { cv.add(fondo('#FFFFFF')); aplicarBloqueos(); snap(true); }
}
async function abrirDiseno(id) {
  const d = await DB.uno(id);
  if (!d) return nuevoDiseno();
  if (D && D.id !== id) await guardarAhora();
  D = d; $('gedNombre').value = d.nombre;
  await cargarFuentes();
  tamano(d.w, d.h);
  hist = []; hi = -1;
  await cargarJSON(d.json);
  snap(true);
  $('gedGuardado').textContent = 'guardado en este equipo';
}
async function guardarCopia() {
  await guardarAhora();
  D = Object.assign({}, D, { id: nuevoId(), nombre: D.nombre + ' (copia)' });
  $('gedNombre').value = D.nombre;
  await guardarAhora();
  aviso('Copia guardada. Ahora estás editando la copia.');
}
async function verDisenos() {
  await guardarAhora();
  const lista = (await DB.todos()).sort((a, b) => b.fecha - a.fecha);
  modal(`<div class="ged-mh"><b>Mis diseños</b><span>Se guardan solo en este navegador. Para pasarlos a otro equipo, exportalos.</span></div>
    <div class="ged-mtools"><button data-a="exportarTodos">⇩ Exportar todos</button><label class="ged-btnlike">⇧ Importar<input type="file" accept=".json,application/json" hidden onchange="GFED.importar(this.files[0])"></label></div>
    <div class="ged-galeria">${lista.map(d => `<div class="ged-gal ${D && d.id === D.id ? 'act' : ''}">
      <div class="ged-th" onclick="GFED.abrirDiseno('${d.id}');GFED.cerrarModal()">${d.thumb ? `<img src="${d.thumb}">` : ''}</div>
      <div class="ged-gn" title="${esc(d.nombre)}">${esc(d.nombre)}</div>
      <div class="ged-gm">${d.w}×${d.h} · ${new Date(d.fecha).toLocaleDateString('es-HN')}</div>
      <div class="ged-ga"><button onclick="GFED.abrirDiseno('${d.id}');GFED.cerrarModal()">Abrir</button><button onclick="GFED.exportarUno('${d.id}')">⇩</button><button class="del" onclick="GFED.borrarDiseno('${d.id}')">✕</button></div>
    </div>`).join('') || '<p class="ged-vacio">Todavía no hay diseños guardados.</p>'}</div>`);
}
async function borrarDiseno(id) {
  if (!confirm('¿Borrar este diseño de este equipo? No se puede recuperar.')) return;
  await DB.borrar(id);
  if (D && D.id === id) { D = null; await nuevoDiseno(); }
  verDisenos();
}
function bajarArchivo(nombre, contenido, tipo) {
  const a = document.createElement('a');
  a.href = typeof contenido === 'string' && contenido.startsWith('data:') ? contenido : URL.createObjectURL(new Blob([contenido], { type: tipo || 'application/json' }));
  a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
}
const slug = s => sinTildes(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'diseno';
async function exportarUno(id) { const d = await DB.uno(id); bajarArchivo(slug(d.nombre) + '.gfdiseno.json', JSON.stringify({ gfEditor: 1, disenos: [d] })); }
async function exportarTodos() { const l = await DB.todos(); bajarArchivo('disenos-gabys-fashion.json', JSON.stringify({ gfEditor: 1, disenos: l })); }
async function importar(file) {
  if (!file) return;
  try {
    const o = JSON.parse(await file.text());
    const l = (o && o.disenos) || [];
    for (const d of l) { if (d && d.json) await DB.guardar(Object.assign({}, d, { id: d.id || nuevoId() })); }
    aviso(`${l.length} diseño(s) importados.`);
    verDisenos();
  } catch (e) { aviso('Ese archivo no es un diseño del editor.', 'error'); }
}

// ── Exportar imagen ───────────────────────────────────────────
function descargar() {
  modal(`<div class="ged-mh"><b>Descargar imagen</b><span>${W} × ${H} px</span></div>
    <div class="ged-form">
      <label>Formato <select id="gedFmt"><option value="png">PNG (mejor calidad)</option><option value="jpeg">JPG (más liviano, ideal WhatsApp)</option></select></label>
      <label>Tamaño <select id="gedMul"><option value="1">Completo (${W}×${H})</option><option value="0.5">Mitad (${Math.round(W / 2)}×${Math.round(H / 2)})</option><option value="2">Doble (${W * 2}×${H * 2})</option></select></label>
    </div>
    <div class="ged-mtools"><button class="prim" data-a="bajarImagen">⇩ Descargar</button>${navigator.canShare ? '<button data-a="compartir">Compartir…</button>' : ''}${window.ClipboardItem ? '<button data-a="copiarImagen">Copiar</button>' : ''}</div>`);
}
function imagenFinal(fmt, mul) {
  cv.discardActiveObject(); cv.requestRenderAll();
  return cv.toDataURL({ format: fmt, quality: 0.92, multiplier: mul / Z, enableRetinaScaling: false });
}
function exportarConAviso(fn) {
  try { return fn(); }
  catch (e) { aviso('No se puede descargar: alguna foto viene de un sitio que no lo permite. Subila desde tu equipo en "Imágenes" y volvé a intentar.', 'error'); return null; }
}
function bajarImagen() {
  const fmt = $('gedFmt').value, mul = parseFloat($('gedMul').value);
  const url = exportarConAviso(() => imagenFinal(fmt, mul));
  if (!url) return;
  bajarArchivo(slug($('gedNombre').value) + (fmt === 'png' ? '.png' : '.jpg'), url);
  cerrarModal(); guardarAhora();
}
async function blobFinal(fmt) {
  const url = exportarConAviso(() => imagenFinal(fmt, parseFloat(($('gedMul') || {}).value || 1)));
  if (!url) return null;
  return (await fetch(url)).blob();
}
async function compartir() {
  const b = await blobFinal('jpeg'); if (!b) return;
  const f = new File([b], slug($('gedNombre').value) + '.jpg', { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: $('gedNombre').value }); } catch (e) {} }
  else aviso('Este navegador no deja compartir imágenes; usá Descargar.', 'error');
}
async function copiarImagen() {
  const b = await blobFinal('png'); if (!b) return;
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); aviso('Imagen copiada: pegala en WhatsApp o donde quieras.'); cerrarModal(); }
  catch (e) { aviso('No se pudo copiar; usá Descargar.', 'error'); }
}

// ── Agregar elementos ─────────────────────────────────────────
// En el celular el panel lateral tapa el lienzo: se cierra al agregar algo
function cerrarCajonMovil() { const e = $('gfEd'); if (e && window.innerWidth < 900) e.classList.remove('side-on'); }
function agregar(o, centrar) {
  cerrarCajonMovil();
  if (centrar !== false) { o.set({ originX: 'center', originY: 'center' }); o.setPositionByOrigin(new fabric.Point(W / 2, H / 2), 'center', 'center'); }
  cv.add(o); cv.setActiveObject(o); cv.requestRenderAll();
}
const TEXTOS = {
  titulo: () => texto('Título', { fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(W * 0.08), gfName: 'Título' }),
  subtitulo: () => texto('Subtítulo', { fontFamily: 'Montserrat', fontWeight: 600, charSpacing: 200, fontSize: Math.round(W * 0.04), gfName: 'Subtítulo' }),
  parrafo: () => texto('Escribí aquí tu texto', { fontSize: Math.round(W * 0.03), width: W * 0.6, gfName: 'Texto' }),
  precio: () => texto('L. 999', { fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(W * 0.1), fill: '#E8CC7A', gfName: 'Precio' }),
  tachado: () => texto('Antes L. 1,299', { fontSize: Math.round(W * 0.035), fill: '#9A8E7A', linethrough: true, gfName: 'Precio antes' }),
  oferta: () => texto(' OFERTA ', { fontFamily: 'Anton', fontSize: Math.round(W * 0.06), fill: '#FFFFFF', textBackgroundColor: '#D8544F', width: W * 0.35, charSpacing: 100, gfName: 'Etiqueta OFERTA' }),
  script: () => texto('Especial para vos', { fontFamily: 'Great Vibes', fontSize: Math.round(W * 0.07), fill: '#C9A84C', gfName: 'Texto script' }),
  marca: () => marca({ gfName: 'Marca' }),
  contacto: () => pie({ gfName: 'Contacto' })
};
const FORMAS = {
  rect: () => rect({ width: W * 0.4, height: W * 0.25, fill: '#C9A84C', gfName: 'Rectángulo' }),
  redondeado: () => rect({ width: W * 0.4, height: W * 0.25, rx: W * 0.03, ry: W * 0.03, fill: '#C9A84C', gfName: 'Rectángulo redondeado' }),
  pildora: () => rect({ width: W * 0.4, height: W * 0.09, rx: W * 0.045, ry: W * 0.045, fill: '#D8544F', gfName: 'Píldora' }),
  circulo: () => new fabric.Circle({ radius: W * 0.14, fill: '#C9A84C', gfName: 'Círculo' }),
  triangulo: () => new fabric.Triangle({ width: W * 0.25, height: W * 0.22, fill: '#C9A84C', gfName: 'Triángulo' }),
  estrella: () => new fabric.Polygon(estrellaPts(5, W * 0.13, W * 0.055), { fill: '#E8CC7A', gfName: 'Estrella' }),
  sello: () => new fabric.Polygon(estrellaPts(16, W * 0.14, W * 0.12), { fill: '#D8544F', gfName: 'Sello' }),
  linea: () => new fabric.Line([0, 0, W * 0.5, 0], { stroke: '#C9A84C', strokeWidth: Math.max(2, W * 0.004), gfName: 'Línea' }),
  marco: () => rect({ width: W * 0.6, height: W * 0.6, fill: 'transparent', stroke: '#C9A84C', strokeWidth: Math.max(2, W * 0.004), gfName: 'Marco' }),
  cinta: () => new fabric.Polygon([{ x: 0, y: 0 }, { x: W * 0.5, y: 0 }, { x: W * 0.46, y: W * 0.045 }, { x: W * 0.5, y: W * 0.09 }, { x: 0, y: W * 0.09 }, { x: W * 0.04, y: W * 0.045 }], { fill: '#C9A84C', gfName: 'Cinta' })
};
async function subirImagenes(files, comoFondo) {
  for (const f of Array.from(files || [])) {
    try {
      const url = await leerArchivo(f, comoFondo ? 2400 : 1800);
      const img = await imagenDesdeURL(url);
      if (!img) throw new Error('no se pudo leer');
      img.set({ gfName: comoFondo ? 'Imagen de fondo' : f.name.replace(/\.[^.]+$/, '').slice(0, 30) });
      cerrarCajonMovil();
      if (comoFondo) {
        encajar(img, 0, 0, W, H, true);
        cv.add(img);
        const fo = cv.getObjects().find(o => o.gfRole === 'fondo');
        cv.moveTo(img, fo ? 1 : 0);
        img.set({ gfLocked: true }); aplicarBloqueos(); cv.requestRenderAll(); snapDeb();
      } else {
        encajar(img, W * 0.2, H * 0.2, W * 0.6, H * 0.6);
        agregar(img, false);
      }
    } catch (e) { aviso('No se pudo abrir ' + f.name + ': ' + e.message, 'error'); }
  }
}
async function agregarProducto(i) {
  const p = resultados[i]; if (!p) return;
  cerrarCajonMovil();
  aviso('Trayendo la foto…', 'loading');
  const d = datosProducto(p, pctPromo);
  const img = await imagenDesdeURL(fotoGrande(d.imagen));
  const capas = [];
  if (img) { encajar(img, W * 0.25, H * 0.12, W * 0.5, H * 0.45); img.set({ gfName: 'Foto ' + d.nombre.slice(0, 24) }); capas.push(img); }
  capas.push(texto(d.nombre, { top: H * 0.6, fontFamily: 'Cormorant Garamond', fontWeight: 600, fontSize: Math.round(W * 0.05), fill: '#1A1A1A', gfName: 'Nombre' }));
  if (d.pct > 0) capas.push(texto('Antes ' + fmtL(d.base), { top: H * 0.68, fontSize: Math.round(W * 0.032), fill: '#9A8E7A', linethrough: true, gfName: 'Precio antes' }));
  capas.push(texto(fmtL(d.final || d.base), { top: H * 0.72, fontFamily: 'Playfair Display', fontWeight: 700, fontSize: Math.round(W * 0.08), fill: '#B08D3C', gfName: 'Precio' }));
  capas.forEach(o => cv.add(o));
  const sel = new fabric.ActiveSelection(capas, { canvas: cv });
  cv.setActiveObject(sel); cv.requestRenderAll();
  aviso(img ? 'Producto agregado: foto, nombre y precio son capas separadas.' : 'Producto agregado sin foto (el sitio de la foto no respondió): subila desde Imágenes.', img ? 'success' : 'error');
}

// ── Edicion de la seleccion ───────────────────────────────────
const activo = () => cv.getActiveObject();
function setProp(k, v, sinHist) {
  const o = activo(); if (!o) return;
  const objs = o.type === 'activeSelection' ? o.getObjects() : [o];
  objs.forEach(x => {
    if (k === 'fill' && x.gfGrad) x.set('gfGrad', null);
    if (k === 'shadowOn') x.set('shadow', v ? new fabric.Shadow({ color: 'rgba(0,0,0,0.45)', blur: 25, offsetX: 6, offsetY: 10 }) : null);
    else if (k.startsWith('shadow.')) { if (x.shadow) { x.shadow[k.slice(7)] = v; x.dirty = true; } }
    else if (k === 'mayus') x.set('text', v ? x.text.toUpperCase() : x.text.toLowerCase().replace(/(^|[.!?]\s+)([a-záéíóúñ])/g, (m, a, b) => a + b.toUpperCase()));
    else x.set(k, v);
    if (k === 'rx') x.set('ry', v);
    if (x.initDimensions && /font|charSpacing|lineHeight|text|width/.test(k)) x.initDimensions();
    x.setCoords();
  });
  if (k === 'fontFamily') asegurarFuente(v).then(() => { objs.forEach(x => x.initDimensions && x.initDimensions()); cv.requestRenderAll(); });
  cv.requestRenderAll();
  if (!sinHist) snapDeb();
}
function setGrad(on) {
  const o = activo(); if (!o) return;
  if (on) { const c1 = typeof o.fill === 'string' ? o.fill : '#C9A84C'; ponerGradiente(o, c1, '#0A0A0A', 90); }
  else o.set({ fill: (o.gfGrad && o.gfGrad.c1) || '#C9A84C', gfGrad: null });
  cv.requestRenderAll(); snapDeb(); pintarProps();
}
function setGradVal(k, v) {
  const o = activo(); if (!o || !o.gfGrad) return;
  const g = Object.assign({}, o.gfGrad, { [k]: k === 'ang' ? parseFloat(v) : v });
  ponerGradiente(o, g.c1, g.c2, g.ang); cv.requestRenderAll(); snapDeb();
}
function setFondo(k, v) {
  let fo = cv.getObjects().find(o => o.gfRole === 'fondo');
  if (!fo) { fo = fondo('#FFFFFF'); cv.add(fo); cv.moveTo(fo, 0); aplicarBloqueos(); }
  fo.set({ width: W, height: H, left: 0, top: 0 });
  if (k === 'color') fo.set({ fill: v, gfGrad: null });
  else if (k === 'grad') { const g = Object.assign({ c1: '#C9A84C', c2: '#0A0A0A', ang: 90 }, fo.gfGrad || {}, v); ponerGradiente(fo, g.c1, g.c2, g.ang); }
  cv.requestRenderAll(); snapDeb(); if (tab === 'fondo') pintarSide();
}
function cambiarTamano(w, h) {
  w = Math.max(100, Math.min(4000, Math.round(w))); h = Math.max(100, Math.min(4000, Math.round(h)));
  const k = Math.min(w / W, h / H), dx = (w - W * k) / 2, dy = (h - H * k) / 2;
  cv.discardActiveObject();
  cv.getObjects().forEach(o => {
    if (o.gfRole === 'fondo') { o.set({ width: w, height: h, left: 0, top: 0 }); if (o.gfGrad) ponerGradiente(o, o.gfGrad.c1, o.gfGrad.c2, o.gfGrad.ang); return; }
    o.set({ left: o.left * k + dx, top: o.top * k + dy, scaleX: o.scaleX * k, scaleY: o.scaleY * k }); o.setCoords();
  });
  tamano(w, h); snap(); pintarSide();
}
function filtros(o) {
  const F = fabric.Image.filters, fx = o.gfFx || {}, l = [];
  if (fx.quitar > 0 && F.RemoveColor) l.push(new F.RemoveColor({ color: fx.quitarColor || '#FFFFFF', distance: fx.quitar }));
  if (fx.brillo) l.push(new F.Brightness({ brightness: fx.brillo }));
  if (fx.contraste) l.push(new F.Contrast({ contrast: fx.contraste }));
  if (fx.saturacion) l.push(new F.Saturation({ saturation: fx.saturacion }));
  if (fx.tono && F.HueRotation) l.push(new F.HueRotation({ rotation: fx.tono }));
  if (fx.desenfoque) l.push(new F.Blur({ blur: fx.desenfoque }));
  if (fx.gris) l.push(new F.Grayscale());
  if (fx.sepia) l.push(new F.Sepia());
  o.filters = l; o.applyFilters();
}
function setFx(k, v) {
  const o = activo(); if (!o || o.type !== 'image') return;
  o.gfFx = Object.assign({}, o.gfFx || {}, { [k]: v });
  filtros(o); cv.requestRenderAll(); snapDeb();
}
function setRecorte(k, v) {
  const o = activo(); if (!o || o.type !== 'image') return;
  const el = o._originalElement || o.getElement();
  const ow = el.naturalWidth || el.width, oh = el.naturalHeight || el.height;
  const c = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, o.gfCrop || {}, { [k]: Math.min(0.45, Math.max(0, v)) });
  const centro = o.getCenterPoint();
  o.set({ gfCrop: c, cropX: c.l * ow, cropY: c.t * oh, width: ow * (1 - c.l - c.r), height: oh * (1 - c.t - c.b) });
  aplicarClip(o);
  o.setPositionByOrigin(centro, 'center', 'center'); o.setCoords();
  cv.requestRenderAll(); snapDeb();
}
function aplicarClip(o) {
  const c = o.gfClip || { forma: 'ninguno', r: 0 };
  if (c.forma === 'circulo') o.clipPath = new fabric.Circle({ radius: Math.min(o.width, o.height) / 2, originX: 'center', originY: 'center' });
  else if (c.forma === 'redondeado') o.clipPath = new fabric.Rect({ width: o.width, height: o.height, rx: c.r, ry: c.r, originX: 'center', originY: 'center' });
  else o.clipPath = null;
  o.dirty = true;
}
function setClip(k, v) {
  const o = activo(); if (!o || o.type !== 'image') return;
  o.gfClip = Object.assign({ forma: 'ninguno', r: Math.round(Math.min(o.width, o.height) * 0.08) }, o.gfClip || {}, { [k]: v });
  aplicarClip(o); cv.requestRenderAll(); snapDeb();
  if (k === 'forma') pintarProps();
}
function alinear(donde) {
  const o = activo(); if (!o) return;
  const b = o.getBoundingRect(true, true);
  let dx = 0, dy = 0;
  if (donde === 'izq') dx = -b.left; if (donde === 'der') dx = W - (b.left + b.width); if (donde === 'cx') dx = W / 2 - (b.left + b.width / 2);
  if (donde === 'arr') dy = -b.top; if (donde === 'aba') dy = H - (b.top + b.height); if (donde === 'cy') dy = H / 2 - (b.top + b.height / 2);
  o.set({ left: o.left + dx, top: o.top + dy }); o.setCoords(); cv.requestRenderAll(); snapDeb();
}
function orden(a) {
  const o = activo(); if (!o) return;
  if (a === 'subir') cv.bringForward(o); if (a === 'bajar') cv.sendBackwards(o);
  if (a === 'frente') cv.bringToFront(o); if (a === 'fondo') cv.sendToBack(o);
  // Nada queda debajo del fondo bloqueado
  const fo = cv.getObjects().find(x => x.gfRole === 'fondo');
  if (fo) cv.moveTo(fo, 0);
  cv.requestRenderAll(); snapDeb(); pintarCapas();
}
function duplicar() {
  const o = activo(); if (!o) return;
  o.clone(c => {
    cv.discardActiveObject();
    c.set({ left: c.left + 24, top: c.top + 24, evented: true });
    if (c.type === 'activeSelection') { c.canvas = cv; c.forEachObject(x => cv.add(x)); c.setCoords(); }
    else cv.add(c);
    cv.setActiveObject(c); cv.requestRenderAll();
  }, PROPS);
}
function copiar() { const o = activo(); if (o) o.clone(c => { portapapeles = c; }, PROPS); }
function pegar() {
  if (!portapapeles) return;
  portapapeles.clone(c => {
    cv.discardActiveObject();
    c.set({ left: c.left + 24, top: c.top + 24, evented: true });
    if (c.type === 'activeSelection') { c.canvas = cv; c.forEachObject(x => cv.add(x)); c.setCoords(); }
    else cv.add(c);
    portapapeles.top += 24; portapapeles.left += 24;
    cv.setActiveObject(c); cv.requestRenderAll();
  }, PROPS);
}
function borrar() {
  const o = activo(); if (!o || (o.isEditing)) return;
  (o.type === 'activeSelection' ? o.getObjects() : [o]).forEach(x => cv.remove(x));
  cv.discardActiveObject(); cv.requestRenderAll();
}
function agrupar() {
  const o = activo(); if (!o || o.type !== 'activeSelection') return;
  const g = o.toGroup(); g.set('gfName', 'Grupo'); cv.requestRenderAll(); snapDeb(); pintarProps();
}
function desagrupar() {
  const o = activo(); if (!o || o.type !== 'group') return;
  o.toActiveSelection(); cv.requestRenderAll(); snapDeb(); pintarProps();
}
function voltear(eje) { const o = activo(); if (!o) return; o.set(eje, !o[eje]); cv.requestRenderAll(); snapDeb(); }

// ── Capas ─────────────────────────────────────────────────────
const svgI = d => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICO = {
  ojo: svgI('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>'),
  ojoNo: svgI('<path d="M17.9 17.9A10 10 0 0 1 12 19c-7 0-11-7-11-7a18 18 0 0 1 5-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 7 11 7a18 18 0 0 1-2.2 3.2"/><line x1="1" y1="1" x2="23" y2="23"/>'),
  candado: svgI('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  abierto: svgI('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.3"/>')
};
function nombreCapa(o) {
  if (o.gfName && !/^(Nombre|Precio|Título|Subtítulo|Texto|Código|Valor)/.test(o.gfName)) return o.gfName;
  if (o.text) return (o.gfName ? o.gfName + ': ' : '') + o.text.replace(/\s+/g, ' ').slice(0, 26);
  return o.gfName || ({ rect: 'Rectángulo', circle: 'Círculo', image: 'Imagen', textbox: 'Texto', group: 'Grupo', polygon: 'Forma', line: 'Línea', triangle: 'Triángulo' }[o.type] || o.type);
}
function pintarCapas() {
  const el = $('gedCapas'); if (!el || !cv) return;
  const objs = cv.getObjects(), act = cv.getActiveObjects();
  el.innerHTML = objs.map((o, i) => ({ o, i })).reverse().map(({ o, i }) => `<div class="ged-capa ${act.includes(o) ? 'act' : ''} ${o.visible === false ? 'oculta' : ''}" onclick="GFED.elegirCapa(${i})">
      <button title="Mostrar / ocultar" onclick="event.stopPropagation();GFED.capaVer(${i})">${o.visible === false ? ICO.ojoNo : ICO.ojo}</button>
      <span class="ged-cn">${esc(nombreCapa(o))}</span>
      <button class="${o.gfLocked ? 'bloq' : 'libre'}" title="${o.gfLocked ? 'Bloqueada: tocá para desbloquear' : 'Bloquear'}" onclick="event.stopPropagation();GFED.capaBloq(${i})">${o.gfLocked ? ICO.candado : ICO.abierto}</button>
    </div>`).join('');
}
function elegirCapa(i) { const o = cv.item(i); if (!o) return; if (o.gfLocked) { aviso('Esa capa está bloqueada: tocá el candado para editarla.', 'error'); return; } cv.setActiveObject(o); cv.requestRenderAll(); }
function capaVer(i) { const o = cv.item(i); if (!o) return; o.visible = o.visible === false; if (!o.visible && cv.getActiveObject() === o) cv.discardActiveObject(); cv.requestRenderAll(); snapDeb(); pintarCapas(); }
function capaBloq(i) { const o = cv.item(i); if (!o) return; o.gfLocked = !o.gfLocked; aplicarBloqueos(); if (o.gfLocked && cv.getActiveObject() === o) cv.discardActiveObject(); cv.requestRenderAll(); snapDeb(); pintarCapas(); }

// ── Panel de propiedades ──────────────────────────────────────
const num = (lbl, k, v, min, max, paso, extra) => `<label class="ged-f"><span>${lbl}</span><input type="number" value="${v}" min="${min}" max="${max}" step="${paso || 1}" onchange="GFED.setProp('${k}', parseFloat(this.value))" ${extra || ''}></label>`;
const rango = (lbl, fn, v, min, max, paso) => `<label class="ged-f"><span>${lbl}</span><input type="range" value="${v}" min="${min}" max="${max}" step="${paso}" oninput="${fn}(parseFloat(this.value))" onchange="GFED.snap()"></label>`;
function colorCtl(lbl, k, v, fnName) {
  const f = fnName || `GFED.setProp('${k}', `;
  const val = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : (typeof v === 'string' && /^#[0-9a-f]{3}$/i.test(v) ? '#' + v.slice(1).split('').map(c => c + c).join('') : '#000000');
  return `<div class="ged-f"><span>${lbl}</span><div class="ged-color"><input type="color" value="${val}" oninput="${f}this.value)">
    <div class="ged-sw">${PALETA.map(c => `<i style="background:${c}" title="${c}" onclick="${f}'${c}')"></i>`).join('')}</div></div></div>`;
}
function pintarProps() {
  const el = $('gedProps'); if (!el || !cv) return;
  const o = activo();
  if (!o) { el.innerHTML = '<p class="ged-vacio">Tocá un elemento del diseño para editarlo. Doble clic en un texto para escribir.<br><br><b>Atajos:</b> Ctrl+Z deshacer · Ctrl+Y rehacer · Ctrl+D duplicar · Ctrl+C / Ctrl+V · Supr borrar · flechas mover (Shift = 10).</p>'; return; }
  const multi = o.type === 'activeSelection', esTexto = o.type === 'textbox', esImg = o.type === 'image';
  let h = `<div class="ged-acc">
    <button onclick="GFED.duplicar()" title="Duplicar (Ctrl+D)">⧉ Duplicar</button>
    <button onclick="GFED.borrar()" class="del" title="Borrar (Supr)">✕ Borrar</button>
    ${multi ? '<button onclick="GFED.agrupar()">Agrupar</button>' : ''}${o.type === 'group' ? '<button onclick="GFED.desagrupar()">Desagrupar</button>' : ''}
  </div>
  <div class="ged-grp"><span>Alinear en el lienzo</span><div class="ged-btns">
    <button onclick="GFED.alinear('izq')" title="Izquierda">⇤</button><button onclick="GFED.alinear('cx')" title="Centro horizontal">↔</button><button onclick="GFED.alinear('der')" title="Derecha">⇥</button>
    <button onclick="GFED.alinear('arr')" title="Arriba">⤒</button><button onclick="GFED.alinear('cy')" title="Centro vertical">↕</button><button onclick="GFED.alinear('aba')" title="Abajo">⤓</button>
  </div></div>
  <div class="ged-grp"><span>Orden</span><div class="ged-btns">
    <button onclick="GFED.orden('frente')">Al frente</button><button onclick="GFED.orden('subir')">Subir</button><button onclick="GFED.orden('bajar')">Bajar</button><button onclick="GFED.orden('fondo')">Al fondo</button>
  </div></div>`;
  if (esTexto) {
    h += `<div class="ged-grp"><span>Texto</span>
      <label class="ged-f"><span>Fuente</span><select onchange="GFED.setProp('fontFamily', this.value)">${FUENTES.map(f => `<option ${o.fontFamily === f ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></label>
      <div class="ged-2">${num('Tamaño', 'fontSize', Math.round(o.fontSize), 6, 600)}${num('Ancho caja', 'width', Math.round(o.width), 20, 4000)}</div>
      <div class="ged-btns">
        <button class="${o.fontWeight === 700 || o.fontWeight === 'bold' || o.fontWeight >= 700 ? 'on' : ''}" onclick="GFED.setProp('fontWeight', ${o.fontWeight >= 700 || o.fontWeight === 'bold' ? 400 : 700});GFED.pintarProps()"><b>N</b></button>
        <button class="${o.fontStyle === 'italic' ? 'on' : ''}" onclick="GFED.setProp('fontStyle', '${o.fontStyle === 'italic' ? 'normal' : 'italic'}');GFED.pintarProps()"><i>K</i></button>
        <button class="${o.underline ? 'on' : ''}" onclick="GFED.setProp('underline', ${!o.underline});GFED.pintarProps()"><u>S</u></button>
        <button class="${o.linethrough ? 'on' : ''}" onclick="GFED.setProp('linethrough', ${!o.linethrough});GFED.pintarProps()" title="Tachado (precio antes)"><s>T</s></button>
        <button onclick="GFED.setProp('mayus', true)" title="MAYÚSCULAS">AA</button><button onclick="GFED.setProp('mayus', false)" title="minúsculas">Aa</button>
      </div>
      <div class="ged-btns">${['left', 'center', 'right', 'justify'].map(a => `<button class="${o.textAlign === a ? 'on' : ''}" onclick="GFED.setProp('textAlign','${a}');GFED.pintarProps()">${{ left: '⯇ Izq', center: 'Centro', right: 'Der ⯈', justify: 'Just.' }[a]}</button>`).join('')}</div>
      <div class="ged-2">${num('Espaciado letras', 'charSpacing', o.charSpacing || 0, -200, 1500, 10)}${num('Interlineado', 'lineHeight', o.lineHeight || 1.1, 0.5, 3, 0.05)}</div>
      ${colorCtl('Fondo del texto', 'textBackgroundColor', o.textBackgroundColor || '')}
      <button class="ged-link" onclick="GFED.setProp('textBackgroundColor', '')">sin fondo de texto</button>
    </div>`;
  }
  if (!esImg && !multi && o.type !== 'group') {
    const tieneGrad = !!o.gfGrad;
    h += `<div class="ged-grp"><span>Relleno</span>
      <label class="ged-chk"><input type="checkbox" ${tieneGrad ? 'checked' : ''} onchange="GFED.setGrad(this.checked)"> Degradado</label>
      ${tieneGrad
        ? colorCtl('Color 1', '', o.gfGrad.c1, "GFED.setGradVal('c1', ") + colorCtl('Color 2', '', o.gfGrad.c2, "GFED.setGradVal('c2', ") + rango('Ángulo', "GFED.setGradVal.bind(null,'ang')", o.gfGrad.ang, 0, 360, 5)
        : colorCtl('Color', 'fill', o.fill) + `<button class="ged-link" onclick="GFED.setProp('fill', 'transparent')">sin relleno</button>`}
    </div>
    <div class="ged-grp"><span>Borde</span>${colorCtl('Color', 'stroke', o.stroke || '#C9A84C')}
      <div class="ged-2">${num('Grosor', 'strokeWidth', o.strokeWidth || 0, 0, 200)}${o.type === 'rect' ? num('Esquinas', 'rx', Math.round(o.rx || 0), 0, 2000) : ''}</div>
      <label class="ged-chk"><input type="checkbox" ${o.strokeDashArray ? 'checked' : ''} onchange="GFED.setProp('strokeDashArray', this.checked ? [${Math.round(W * 0.016)}, ${Math.round(W * 0.011)}] : null)"> Línea punteada</label>
    </div>`;
  }
  if (esImg) {
    const fx = o.gfFx || {}, cr = o.gfCrop || {}, cl = o.gfClip || { forma: 'ninguno' };
    h += `<div class="ged-grp"><span>Foto</span>
      <div class="ged-btns"><button onclick="GFED.voltear('flipX')">⇋ Voltear</button><button onclick="GFED.voltear('flipY')">⇅ Voltear</button><button onclick="GFED.reemplazarFoto()">Cambiar foto</button></div>
      <div class="ged-fondoia">
        <button class="prim" onclick="GFED.quitarFondoIA()">✨ Quitar fondo (IA)</button>
        <button onclick="GFED.retocarFondo()">🖌 Retocar fondo</button>
        ${o.gfSrcOrig ? '<button class="ged-link" onclick="GFED.restaurarOriginal()">Volver a la foto original</button>' : ''}
      </div>
      ${rango('Quitar fondo blanco', "GFED.setFx.bind(null,'quitar')", fx.quitar || 0, 0, 0.5, 0.01)}
      ${colorCtl('Color a quitar', '', fx.quitarColor || '#FFFFFF', "GFED.setFx('quitarColor', ")}
      ${rango('Brillo', "GFED.setFx.bind(null,'brillo')", fx.brillo || 0, -0.6, 0.6, 0.02)}
      ${rango('Contraste', "GFED.setFx.bind(null,'contraste')", fx.contraste || 0, -0.6, 0.6, 0.02)}
      ${rango('Saturación', "GFED.setFx.bind(null,'saturacion')", fx.saturacion || 0, -1, 1, 0.02)}
      ${rango('Tono', "GFED.setFx.bind(null,'tono')", fx.tono || 0, -1, 1, 0.02)}
      ${rango('Desenfoque', "GFED.setFx.bind(null,'desenfoque')", fx.desenfoque || 0, 0, 0.5, 0.01)}
      <label class="ged-chk"><input type="checkbox" ${fx.gris ? 'checked' : ''} onchange="GFED.setFx('gris', this.checked)"> Blanco y negro</label>
      <label class="ged-chk"><input type="checkbox" ${fx.sepia ? 'checked' : ''} onchange="GFED.setFx('sepia', this.checked)"> Sepia</label>
    </div>
    <div class="ged-grp"><span>Recortar</span>
      <div class="ged-2">${rango('Izquierda', "GFED.setRecorte.bind(null,'l')", cr.l || 0, 0, 0.45, 0.01)}${rango('Derecha', "GFED.setRecorte.bind(null,'r')", cr.r || 0, 0, 0.45, 0.01)}</div>
      <div class="ged-2">${rango('Arriba', "GFED.setRecorte.bind(null,'t')", cr.t || 0, 0, 0.45, 0.01)}${rango('Abajo', "GFED.setRecorte.bind(null,'b')", cr.b || 0, 0, 0.45, 0.01)}</div>
      <label class="ged-f"><span>Forma</span><select onchange="GFED.setClip('forma', this.value)">${[['ninguno', 'Normal'], ['redondeado', 'Esquinas redondeadas'], ['circulo', 'Círculo']].map(([v, n]) => `<option value="${v}" ${cl.forma === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${cl.forma === 'redondeado' ? rango('Radio', "GFED.setClip.bind(null,'r')", cl.r || 40, 0, Math.round(Math.min(o.width, o.height) / 2), 1) : ''}
    </div>`;
  }
  const sh = o.shadow;
  h += `<div class="ged-grp"><span>Efectos</span>
    ${rango('Opacidad', "GFED.setProp.bind(null,'opacity')", o.opacity == null ? 1 : o.opacity, 0, 1, 0.01)}
    ${!multi ? num('Rotación', 'angle', Math.round(o.angle || 0), -360, 360) : ''}
    <label class="ged-chk"><input type="checkbox" ${sh ? 'checked' : ''} onchange="GFED.setProp('shadowOn', this.checked);GFED.pintarProps()"> Sombra</label>
    ${sh ? colorCtl('Color sombra', '', /^#/.test(sh.color) ? sh.color : '#000000', "GFED.setProp('shadow.color', ") + `<div class="ged-2">${rango('Difuminado', "GFED.setProp.bind(null,'shadow.blur')", sh.blur || 0, 0, 120, 1)}${rango('Distancia', "GFED.sombraDist", sh.offsetY || 0, -80, 80, 1)}</div>` : ''}
  </div>`;
  el.innerHTML = h;
}
function sombraDist(v) { const o = activo(); if (!o) return; (o.type === 'activeSelection' ? o.getObjects() : [o]).forEach(x => { if (x.shadow) { x.shadow.offsetY = v; x.shadow.offsetX = v * 0.5; } }); cv.requestRenderAll(); }
function reemplazarFoto() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const o = activo(); if (!o || o.type !== 'image' || !inp.files[0]) return;
    const url = await leerArchivo(inp.files[0], 1800);
    const w0 = o.getScaledWidth(), h0 = o.getScaledHeight(), c = o.getCenterPoint();
    o.setSrc(url, () => {
      o.set({ gfCrop: null, cropX: 0, cropY: 0 }); aplicarClip(o);
      const k = Math.min(w0 / o.width, h0 / o.height); o.set({ scaleX: k, scaleY: k });
      o.setPositionByOrigin(c, 'center', 'center'); o.setCoords();
      if (o.gfFx) filtros(o);
      cv.requestRenderAll(); snapDeb(); pintarProps();
    });
  };
  inp.click();
}

// ── Quitar fondo ──────────────────────────────────────────────
// IA: modelo ormbg (Apache 2.0) con Transformers.js, corre en el navegador;
// la foto no sale del equipo. El modelo (44 MB) se baja una vez y queda en
// la caché del navegador. Retoque manual: pincel borrar/restaurar y varita.
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const MODELO_FONDO = 'onnx-community/ormbg-ONNX';
let quitaFondo = null;
async function cargarQuitaFondo() {
  if (quitaFondo) return quitaFondo;
  aviso('Preparando la herramienta…', 'loading');
  const tf = await import(TRANSFORMERS_URL);
  const vistos = {};
  quitaFondo = await tf.pipeline('background-removal', MODELO_FONDO, {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status !== 'progress' || !p.total) return;
      vistos[p.file] = [p.loaded, p.total];
      const l = Object.values(vistos).reduce((a, x) => a + x[0], 0), t = Object.values(vistos).reduce((a, x) => a + x[1], 0);
      if (t > 2e6) aviso(`Descargando la herramienta de IA: ${Math.round(l / t * 100)}% (solo la primera vez en este equipo)`, 'loading');
    }
  });
  quitaFondo._tf = tf;
  return quitaFondo;
}
// Lienzo con la foto en su resolución original (máx. 1600 px de lado)
function lienzoDe(el, max) {
  const w0 = el.naturalWidth || el.width, h0 = el.naturalHeight || el.height;
  const k = Math.min(1, (max || 1600) / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
  return c;
}
function cargarImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('no se pudo leer la foto')); i.src = src; });
}
// Pone una nueva versión de la foto conservando tamaño en pantalla, centro,
// recorte, forma y filtros.
function reemplazarElemento(o, url) {
  return new Promise(res => {
    const el = o._originalElement || o.getElement();
    const anchoVisible = (el.naturalWidth || el.width) * o.scaleX;
    const centro = o.getCenterPoint();
    o.setSrc(url, () => {
      const e2 = o._originalElement || o.getElement(), ow = e2.naturalWidth || e2.width, oh = e2.naturalHeight || e2.height;
      const c = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, o.gfCrop || {});
      const k = anchoVisible / ow;
      o.set({ scaleX: k * Math.sign(o.scaleX || 1), scaleY: k, cropX: c.l * ow, cropY: c.t * oh, width: ow * (1 - c.l - c.r), height: oh * (1 - c.t - c.b) });
      aplicarClip(o);
      if (o.gfFx) filtros(o);
      o.setPositionByOrigin(centro, 'center', 'center'); o.setCoords();
      cv.requestRenderAll(); snapDeb(); pintarProps(); res();
    }, { crossOrigin: 'anonymous' });
  });
}
function fotoOriginal(o) {
  if (!o.gfSrcOrig) o.gfSrcOrig = o.getSrc();
  return o.gfSrcOrig;
}
async function quitarFondoIA() {
  const o = activo(); if (!o || o.type !== 'image') { aviso('Elegí una foto primero.', 'error'); return; }
  try {
    const seg = await cargarQuitaFondo();
    aviso('Quitando el fondo… (puede tardar unos segundos)', 'loading');
    const orig = await cargarImg(fotoOriginal(o));
    const c = lienzoDe(orig, 1600);
    const salida = await seg(seg._tf.RawImage.fromCanvas(c));
    const r = Array.isArray(salida) ? salida[0] : salida;
    const lc = r.toCanvas();
    // El resultado puede venir a otro tamaño: se lleva al de la foto
    const fin = document.createElement('canvas'); fin.width = c.width; fin.height = c.height;
    fin.getContext('2d').drawImage(lc, 0, 0, c.width, c.height);
    await reemplazarElemento(o, fin.toDataURL('image/png'));
    aviso('Fondo quitado. Si quedó algún borde, usá "Retocar fondo".');
  } catch (e) {
    console.error(e);
    aviso('No se pudo quitar el fondo: ' + (e.message || e) + '. Probá de nuevo o usá "Retocar fondo".', 'error');
  }
}
async function restaurarOriginal() {
  const o = activo(); if (!o || o.type !== 'image' || !o.gfSrcOrig) return;
  await reemplazarElemento(o, o.gfSrcOrig);
  aviso('Foto original restaurada.');
}

// Ventana de retoque: máscara = canal alfa (blanco opaco = se ve)
let RT = null;
async function retocarFondo() {
  const o = activo(); if (!o || o.type !== 'image') { aviso('Elegí una foto primero.', 'error'); return; }
  let orig, actual;
  try { orig = await cargarImg(fotoOriginal(o)); actual = o._originalElement || o.getElement(); }
  catch (e) { aviso('No se pudo abrir la foto para retocar.', 'error'); return; }
  const base = lienzoDe(orig, 1600), W2 = base.width, H2 = base.height;
  const mask = document.createElement('canvas'); mask.width = W2; mask.height = H2;
  mask.getContext('2d').drawImage(actual, 0, 0, W2, H2);
  RT = { o, base, mask, W2, H2, modo: 'borrar', tam: Math.round(Math.max(W2, H2) * 0.04), dureza: 0.7, tol: 30, vista: 'cuadros', pila: [], pintando: false, ult: null, cursor: null,
         px: base.getContext('2d').getImageData(0, 0, W2, H2).data };
  const m = document.createElement('div'); m.id = 'gedRet'; m.className = 'ged-ret';
  m.innerHTML = `<div class="ged-rbar">
      <b>Retocar fondo</b>
      <div class="ged-btns" id="rtModos">
        <button data-m="borrar" title="Pincel que borra">🧽 Borrar</button>
        <button data-m="restaurar" title="Pincel que devuelve la foto original">🖌 Restaurar</button>
        <button data-m="varita" title="Toca un color: borra lo parecido que esté pegado">🪄 Varita</button>
      </div>
      <label>Pincel <input type="range" id="rtTam" min="2" max="${Math.round(Math.max(W2, H2) * 0.2)}" value="${RT.tam}"></label>
      <label>Dureza <input type="range" id="rtDur" min="0" max="1" step="0.05" value="${RT.dureza}"></label>
      <label>Tolerancia varita <input type="range" id="rtTol" min="2" max="120" value="${RT.tol}"></label>
      <select id="rtVista"><option value="cuadros">Ver sobre cuadros</option><option value="blanco">Ver sobre blanco</option><option value="negro">Ver sobre negro</option><option value="rojo">Ver sobre rojo</option></select>
      <div class="ged-sp"></div>
      <button id="rtIA">✨ IA de nuevo</button><button id="rtTodo" title="Volver a la foto completa">Todo visible</button>
      <button id="rtDeshacer">↶ Deshacer</button><button id="rtCancelar">Cancelar</button><button id="rtAplicar" class="prim">Aplicar</button>
    </div>
    <div class="ged-rstage" id="rtStage"><canvas id="rtVis"></canvas></div>
    <div class="ged-rayuda">Arrastrá sobre la foto para borrar o restaurar. Ctrl+Z deshace. La rueda del mouse cambia el tamaño del pincel.</div>`;
  $('gfEd').appendChild(m);
  const vis = $('rtVis');
  const st = $('rtStage');
  const z = Math.min((st.clientWidth - 30) / W2, (st.clientHeight - 30) / H2, 2);
  vis.width = Math.round(W2 * z); vis.height = Math.round(H2 * z); RT.z = z; RT.vis = vis;
  const modo = mm => { RT.modo = mm; m.querySelectorAll('#rtModos button').forEach(b => b.classList.toggle('on', b.dataset.m === mm)); vis.style.cursor = mm === 'varita' ? 'crosshair' : 'none'; };
  modo('borrar');
  m.querySelectorAll('#rtModos button').forEach(b => b.onclick = () => modo(b.dataset.m));
  $('rtTam').oninput = e => { RT.tam = +e.target.value; pintarRet(); };
  $('rtDur').oninput = e => { RT.dureza = +e.target.value; };
  $('rtTol').oninput = e => { RT.tol = +e.target.value; };
  $('rtVista').onchange = e => { RT.vista = e.target.value; pintarRet(); };
  $('rtDeshacer').onclick = deshacerRet;
  $('rtCancelar').onclick = cerrarRet;
  $('rtTodo').onclick = () => { guardarPaso(); const g = RT.mask.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, W2, H2); pintarRet(); };
  $('rtAplicar').onclick = aplicarRet;
  $('rtIA').onclick = async () => {
    try {
      const seg = await cargarQuitaFondo(); aviso('Quitando el fondo…', 'loading');
      const r = await seg(seg._tf.RawImage.fromCanvas(RT.base)); const lc = (Array.isArray(r) ? r[0] : r).toCanvas();
      guardarPaso();
      const g = RT.mask.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(lc, 0, 0, W2, H2); g.globalCompositeOperation = 'source-over';
      pintarRet(); aviso('Listo: retocá los bordes con el pincel si hace falta.');
    } catch (e) { aviso('No se pudo usar la IA: ' + (e.message || e), 'error'); }
  };
  const pos = e => { const r = vis.getBoundingClientRect(); return { x: (e.clientX - r.left) / RT.z, y: (e.clientY - r.top) / RT.z }; };
  vis.onpointerdown = e => {
    vis.setPointerCapture(e.pointerId);
    const p = pos(e); guardarPaso();
    if (RT.modo === 'varita') { varita(p.x, p.y); pintarRet(); return; }
    RT.pintando = true; RT.ult = p; pincel(p, p); pintarRet();
  };
  vis.onpointermove = e => {
    const p = pos(e); RT.cursor = p;
    if (RT.pintando) { pincel(RT.ult, p); RT.ult = p; }
    pintarRet();
  };
  vis.onpointerup = vis.onpointercancel = () => { RT.pintando = false; };
  vis.onpointerleave = () => { RT.cursor = null; pintarRet(); };
  vis.onwheel = e => { e.preventDefault(); RT.tam = Math.max(2, Math.round(RT.tam * (e.deltaY < 0 ? 1.15 : 0.87))); $('rtTam').value = RT.tam; pintarRet(); };
  pintarRet();
}
function guardarPaso() {
  RT.pila.push(RT.mask.getContext('2d').getImageData(0, 0, RT.W2, RT.H2));
  if (RT.pila.length > 20) RT.pila.shift();
}
function deshacerRet() { if (!RT || !RT.pila.length) return; RT.mask.getContext('2d').putImageData(RT.pila.pop(), 0, 0); pintarRet(); }
function pincel(a, b) {
  const g = RT.mask.getContext('2d'), r = RT.tam / 2;
  g.globalCompositeOperation = RT.modo === 'borrar' ? 'destination-out' : 'source-over';
  const d = Math.hypot(b.x - a.x, b.y - a.y), paso = Math.max(1, r / 4), n = Math.max(1, Math.ceil(d / paso));
  for (let i = 0; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n;
    const gr = g.createRadialGradient(x, y, r * RT.dureza * 0.98, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}
// Varita: borra los píxeles parecidos al tocado que estén conectados
function varita(x0, y0) {
  const { W2, H2, px } = RT; x0 = Math.floor(x0); y0 = Math.floor(y0);
  if (x0 < 0 || y0 < 0 || x0 >= W2 || y0 >= H2) return;
  const g = RT.mask.getContext('2d'), md = g.getImageData(0, 0, W2, H2), a = md.data;
  const i0 = (y0 * W2 + x0) * 4, r0 = px[i0], g0 = px[i0 + 1], b0 = px[i0 + 2];
  const tol = RT.tol * RT.tol * 3, visto = new Uint8Array(W2 * H2), pila = [y0 * W2 + x0];
  let n = 0;
  while (pila.length) {
    const k = pila.pop(); if (visto[k]) continue; visto[k] = 1;
    const j = k * 4, dr = px[j] - r0, dg = px[j + 1] - g0, db = px[j + 2] - b0;
    if (dr * dr + dg * dg + db * db > tol) continue;
    a[j + 3] = 0; n++;
    const x = k % W2, y = (k - x) / W2;
    if (x > 0) pila.push(k - 1); if (x < W2 - 1) pila.push(k + 1);
    if (y > 0) pila.push(k - W2); if (y < H2 - 1) pila.push(k + W2);
  }
  g.putImageData(md, 0, 0);
  if (!n) aviso('No había nada parecido para borrar ahí.', 'error');
}
let tmpRet = null;
function compuesto() {
  // foto original recortada por la máscara
  if (!tmpRet) tmpRet = document.createElement('canvas');
  tmpRet.width = RT.W2; tmpRet.height = RT.H2;
  const t = tmpRet.getContext('2d');
  t.globalCompositeOperation = 'source-over'; t.drawImage(RT.base, 0, 0);
  t.globalCompositeOperation = 'destination-in'; t.drawImage(RT.mask, 0, 0);
  t.globalCompositeOperation = 'source-over';
  return tmpRet;
}
function pintarRet() {
  if (!RT) return;
  const v = RT.vis, g = v.getContext('2d');
  g.clearRect(0, 0, v.width, v.height);
  if (RT.vista === 'cuadros') { const s = 12; for (let y = 0; y < v.height; y += s) for (let x = 0; x < v.width; x += s) { g.fillStyle = ((x + y) / s) % 2 ? '#d9d9d9' : '#ffffff'; g.fillRect(x, y, s, s); } }
  else { g.fillStyle = { blanco: '#ffffff', negro: '#000000', rojo: '#D8544F' }[RT.vista]; g.fillRect(0, 0, v.width, v.height); }
  // lo borrado se ve tenue para saber qué se puede restaurar
  if (RT.modo === 'restaurar') { g.globalAlpha = 0.18; g.drawImage(RT.base, 0, 0, v.width, v.height); g.globalAlpha = 1; }
  g.drawImage(compuesto(), 0, 0, v.width, v.height);
  if (RT.cursor && RT.modo !== 'varita') {
    g.beginPath(); g.arc(RT.cursor.x * RT.z, RT.cursor.y * RT.z, RT.tam / 2 * RT.z, 0, Math.PI * 2);
    g.strokeStyle = '#000'; g.lineWidth = 2.5; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
  }
}
async function aplicarRet() {
  const o = RT.o, url = compuesto().toDataURL('image/png');
  cerrarRet();
  await reemplazarElemento(o, url);
  aviso('Retoque aplicado.');
}
function cerrarRet() { const m = $('gedRet'); if (m) m.remove(); RT = null; }

// ── Panel lateral (pestanas) ──────────────────────────────────
let resultados = [];
function pintarSide() {
  const el = $('gedSide'); if (!el) return;
  document.querySelectorAll('.ged-tab').forEach(b => b.classList.toggle('act', b.dataset.t === tab));
  let h = '';
  if (tab === 'plantillas') {
    h = `<div class="ged-sh">Plantillas</div>
      <p class="ged-ayuda">Se arman con los productos elegidos y quedan 100% editables.</p>
      <div class="ged-sh2">Productos elegidos (${elegidos.length})</div>
      <div class="ged-chips">${elegidos.map((p, i) => `<span class="ged-chip">${esc(p.nombre.slice(0, 26))} <b>${p.pct ? '-' + p.pct + '% ' : ''}${fmtL(p.final || p.base)}</b><button onclick="GFED.quitarElegido(${i})">×</button></span>`).join('') || '<span class="ged-vacio">Ninguno: elegilos en la pestaña Productos.</span>'}</div>
      <label class="ged-f"><span>Descuento a mostrar</span><select onchange="GFED.setPctPromo(this.value)">
        <option value="">El de la página (${elegidos.length ? 'según cada producto' : 'automático'})</option>
        ${[0, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70].map(v => `<option value="${v}" ${pctPromo === v ? 'selected' : ''}>${v ? v + '%' : 'Sin descuento'}</option>`).join('')}
      </select></label>
      <div class="ged-plant">${PLANTILLAS.map(t => `<button onclick="GFED.aplicarPlantilla('${t.id}')"><b>${t.n}</b><span>${t.d}</span></button>`).join('')}</div>`;
  } else if (tab === 'productos') {
    h = `<div class="ged-sh">Productos</div>
      <input class="ged-in" id="gedBuscar" placeholder="Buscar en la tienda…" oninput="GFED.buscar(this.value)" autocomplete="off">
      <p class="ged-ayuda">"+ Diseño" pone foto, nombre y precio en el diseño actual. "Elegir" lo suma a las plantillas.</p>
      <div id="gedRes" class="ged-res"></div>`;
  } else if (tab === 'texto') {
    h = `<div class="ged-sh">Texto</div><div class="ged-lista">
      ${[['titulo', 'Título grande'], ['subtitulo', 'SUBTÍTULO'], ['parrafo', 'Texto normal'], ['precio', 'Precio L. 999'], ['tachado', 'Precio antes (tachado)'], ['oferta', 'Etiqueta OFERTA'], ['script', 'Texto manuscrito'], ['marca', "Marca GABY'S FASHION"], ['contacto', 'WhatsApp y página']].map(([k, n]) => `<button onclick="GFED.agregarTexto('${k}')">${n}</button>`).join('')}
    </div>`;
  } else if (tab === 'formas') {
    h = `<div class="ged-sh">Formas</div><div class="ged-grid">
      ${[['rect', '▬', 'Rectángulo'], ['redondeado', '▢', 'Redondeado'], ['pildora', '⬭', 'Píldora'], ['circulo', '●', 'Círculo'], ['triangulo', '▲', 'Triángulo'], ['estrella', '★', 'Estrella'], ['sello', '✹', 'Sello'], ['linea', '—', 'Línea'], ['marco', '☐', 'Marco'], ['cinta', '🎀', 'Cinta']].map(([k, i, n]) => `<button onclick="GFED.agregarForma('${k}')"><i>${i}</i><span>${n}</span></button>`).join('')}
    </div>`;
  } else if (tab === 'imagenes') {
    h = `<div class="ged-sh">Imágenes</div>
      <label class="ged-subir">⇧ Subir imagen o logo<input type="file" accept="image/*" multiple hidden onchange="GFED.subirImagenes(this.files);this.value=''"></label>
      <label class="ged-subir sec">⇧ Subir como fondo<input type="file" accept="image/*" hidden onchange="GFED.subirImagenes(this.files, true);this.value=''"></label>
      <p class="ged-ayuda">Las imágenes subidas quedan dentro del diseño, en este equipo. PNG con fondo transparente funciona perfecto para logos. Para fotos con fondo blanco, en Propiedades usá "Quitar fondo blanco".</p>`;
  } else if (tab === 'fondo') {
    const fo = cv.getObjects().find(o => o.gfRole === 'fondo');
    const g = fo && fo.gfGrad;
    const PRESETS = [['#0A0A0A', '#0A0A0A'], ['#16130D', '#050505'], ['#FBF8F1', '#EFE6D2'], ['#C9A84C', '#7A5E1E'], ['#E8CC7A', '#C9A84C'], ['#D8544F', '#7A1E1B'], ['#F4C6D3', '#E89AB0'], ['#1F2A44', '#0A0F1C'], ['#FFFFFF', '#FFFFFF']];
    h = `<div class="ged-sh">Fondo</div>
      <div class="ged-presets">${PRESETS.map(([a, b]) => `<i style="background:linear-gradient(180deg,${a},${b})" onclick="${a === b ? `GFED.setFondo('color','${a}')` : `GFED.setFondo('grad',{c1:'${a}',c2:'${b}',ang:90})`}"></i>`).join('')}</div>
      ${colorCtl('Color sólido', '', fo && typeof fo.fill === 'string' ? fo.fill : '#FFFFFF', "GFED.setFondo('color', ")}
      <div class="ged-sh2">Degradado</div>
      ${colorCtl('Color 1', '', (g && g.c1) || '#C9A84C', 'GFED.fondoC1(')}` +
      colorCtl('Color 2', '', (g && g.c2) || '#0A0A0A', 'GFED.fondoC2(') +
      rango('Ángulo', "GFED.fondoAng", (g && g.ang) || 90, 0, 360, 5) +
      `<label class="ged-subir sec">⇧ Imagen de fondo<input type="file" accept="image/*" hidden onchange="GFED.subirImagenes(this.files, true);this.value=''"></label>
      <div class="ged-sh2">Tamaño del diseño</div>
      <div class="ged-lista">${TAMANOS.map(t => `<button class="${t.w === W && t.h === H ? 'on' : ''}" onclick="GFED.cambiarTamano(${t.w},${t.h})">${t.n} <span>${t.w}×${t.h}</span></button>`).join('')}</div>
      <div class="ged-2"><label class="ged-f"><span>Ancho</span><input type="number" id="gedTw" value="${W}" min="100" max="4000"></label><label class="ged-f"><span>Alto</span><input type="number" id="gedTh" value="${H}" min="100" max="4000"></label></div>
      <button class="ged-link" onclick="GFED.cambiarTamano(+document.getElementById('gedTw').value, +document.getElementById('gedTh').value)">Aplicar tamaño personalizado</button>`;
  }
  el.innerHTML = h;
  if (tab === 'productos') buscar(($('gedBuscar') || {}).value || '');
}
function buscar(q) {
  const t = sinTildes(q), lista = productosPanel();
  const el = $('gedRes'); if (!el) return;
  if (!lista.length) { el.innerHTML = '<p class="ged-vacio">Los productos se están cargando… abrí Productos una vez y volvé.</p>'; return; }
  resultados = lista.filter(p => !t || t.split(/\s+/).every(w => sinTildes(p.nombre + ' ' + (p.categoria || '')).includes(w))).slice(0, 40);
  el.innerHTML = resultados.map((p, i) => {
    const d = datosProducto(p);
    return `<div class="ged-prod">${p.imagen ? `<img src="${esc(p.imagen)}" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ged-sf">sin foto</span>'}
      <div><div class="ged-pn">${esc(p.nombre)}</div><div class="ged-pp">${d.pct ? `<s>${fmtL(d.base)}</s> ` : ''}${fmtL(d.final || d.base)}${d.pct ? ` <em>-${d.pct}%</em>` : ''}</div>
      <div class="ged-pa"><button onclick="GFED.agregarProducto(${i})">+ Diseño</button><button onclick="GFED.elegir(${i})">Elegir</button></div></div></div>`;
  }).join('') || '<p class="ged-vacio">Sin resultados.</p>';
}
function elegir(i) {
  const p = resultados[i]; if (!p) return;
  if (elegidos.some(x => x.nombre === String(p.nombre).trim())) { aviso('Ya estaba elegido.'); return; }
  elegidos.push(datosProducto(p, pctPromo)); aviso(`Elegido (${elegidos.length}). Ahora tocá una plantilla.`);
  if (elegidos.length === 1) { tab = 'plantillas'; pintarSide(); }
}
function quitarElegido(i) { elegidos.splice(i, 1); pintarSide(); }
function setPctPromo(v) {
  pctPromo = v === '' ? null : parseFloat(v);
  elegidos = elegidos.map(p => Object.assign({}, p, pctPromo == null ? {} : { pct: pctPromo, final: Math.round(p.base * (1 - pctPromo / 100)) }));
  if (pctPromo == null) {
    const todos = productosPanel();
    elegidos = elegidos.map(p => { const q = todos.find(x => String(x.nombre).trim() === p.nombre); return q ? datosProducto(q) : p; });
  }
  pintarSide();
}

// ── Interfaz ──────────────────────────────────────────────────
function modal(html) { const m = $('gedModal'); m.innerHTML = `<div class="ged-mbox"><button class="ged-mx" onclick="GFED.cerrarModal()">✕</button>${html}</div>`; m.classList.add('on'); }
function cerrarModal() { $('gedModal').classList.remove('on'); }
function nuevoMenu() {
  modal(`<div class="ged-mh"><b>Nuevo diseño</b><span>Elegí el tamaño. Después podés poner una plantilla.</span></div>
    <div class="ged-lista">${TAMANOS.map((t, i) => `<button onclick="GFED.cerrarModal();GFED.nuevoTam(${i})">${t.n} <span>${t.w}×${t.h}</span></button>`).join('')}</div>`);
}
function construirUI() {
  if ($('gfEd')) return;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  const d = document.createElement('div');
  d.id = 'gfEd'; d.className = 'ged';
  d.innerHTML = `
  <div class="ged-top">
    <button class="ged-cerrar" data-a="cerrar" title="Volver al panel">←</button>
    <input id="gedNombre" class="ged-nombre" onchange="GFED.programarGuardado()">
    <span id="gedGuardado" class="ged-estado"></span>
    <div class="ged-sp"></div>
    <button data-a="deshacer" title="Deshacer (Ctrl+Z)">↶</button><button data-a="rehacer" title="Rehacer (Ctrl+Y)">↷</button>
    <span class="ged-sep"></span>
    <button data-a="zoomMenos">−</button><span id="gedZoom" class="ged-z">100%</span><button data-a="zoomMas">+</button><button data-a="ajustar" class="ged-hide-m">Ajustar</button>
    <span class="ged-sep"></span>
    <button data-a="nuevoMenu">Nuevo</button><button data-a="verDisenos">Mis diseños</button><button data-a="guardarCopia" class="ged-hide-m">Guardar copia</button>
    <button data-a="verProps" class="ged-only-m">Propiedades</button>
    <button class="prim" data-a="descargar">⇩ Descargar</button>
  </div>
  <div class="ged-body">
    <div class="ged-tabs">
      ${[['plantillas', '▦', 'Plantillas'], ['productos', '🛍', 'Productos'], ['texto', 'T', 'Texto'], ['formas', '◆', 'Formas'], ['imagenes', '🖼', 'Imágenes'], ['fondo', '◐', 'Fondo']].map(([k, i, n]) => `<button class="ged-tab" data-t="${k}"><i>${i}</i><span>${n}</span></button>`).join('')}
    </div>
    <div class="ged-side" id="gedSide"></div>
    <div class="ged-stage" id="gedStage"><div class="ged-cw"><canvas id="gedCanvas"></canvas></div></div>
    <div class="ged-right" id="gedRight"><div class="ged-h">Propiedades</div><div id="gedProps"></div><div class="ged-h">Capas</div><div id="gedCapas" class="ged-capas"></div></div>
  </div>
  <div id="gedModal" class="ged-modal"></div>
  <div id="gedToast" class="ged-toast"></div>`;
  document.body.appendChild(d);
  d.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (b && API[b.dataset.a]) { API[b.dataset.a](); return; }
    const t = e.target.closest('.ged-tab');
    if (t) { if (window.innerWidth < 900 && tab === t.dataset.t && d.classList.contains('side-on')) { d.classList.remove('side-on'); return; } tab = t.dataset.t; d.classList.add('side-on'); d.classList.remove('props-on'); pintarSide(); }
  });
  $('gedModal').addEventListener('click', e => { if (e.target.id === 'gedModal') cerrarModal(); });
  document.addEventListener('keydown', teclas);
  window.addEventListener('resize', () => { if (abierto) ajustar(); });
}
function teclas(e) {
  if (!abierto || !cv) return;
  if (RT) { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); deshacerRet(); } else if (e.key === 'Escape') cerrarRet(); return; }
  if (e.target.matches('input, textarea, select') || (activo() && activo().isEditing)) return;
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? rehacer() : deshacer(); }
  else if (ctrl && k === 'y') { e.preventDefault(); rehacer(); }
  else if (ctrl && k === 'd') { e.preventDefault(); duplicar(); }
  else if (ctrl && k === 'c') { copiar(); }
  else if (ctrl && k === 'v') { e.preventDefault(); pegar(); }
  else if (ctrl && k === 's') { e.preventDefault(); guardarAhora(); }
  else if (k === 'delete' || k === 'backspace') { if (activo()) { e.preventDefault(); borrar(); } }
  else if (k.startsWith('arrow') && activo()) {
    e.preventDefault();
    const o = activo(), p = e.shiftKey ? 10 : 1;
    if (k === 'arrowleft') o.left -= p; if (k === 'arrowright') o.left += p; if (k === 'arrowup') o.top -= p; if (k === 'arrowdown') o.top += p;
    o.setCoords(); cv.requestRenderAll(); snapDeb();
  } else if (k === 'escape') { if ($('gedModal').classList.contains('on')) cerrarModal(); else { cv.discardActiveObject(); cv.requestRenderAll(); } }
}

async function abrir(op) {
  op = op || {};
  construirUI();
  $('gfEd').classList.add('on'); document.body.style.overflow = 'hidden';
  abierto = true;
  if (!window.fabric) {
    $('gedProps').innerHTML = '<p class="ged-vacio">Cargando el editor…</p>';
    try { await cargarScript(FABRIC_URL); } catch (e) { aviso(e.message, 'error'); cerrar(); return; }
  }
  if (!cv) crearLienzo();
  cargarFuentes();
  if (op.productos && op.productos.length) { pctPromo = op.pct != null ? op.pct : null; elegidos = op.productos.map(p => datosProducto(p, pctPromo)); }
  if (op.cupon) cuponSel = op.cupon;
  if (op.pct != null && !op.productos) pctPromo = op.pct;
  tab = 'plantillas';
  pintarSide(); pintarProps();
  if (op.plantilla) {
    const tm = TAMANOS.find(t => t.id === op.tamano) || TAMANOS[0];
    await nuevoDiseno(tm);
    await aplicarPlantilla(op.plantilla);
  } else if (!D) {
    const ult = localStorage.getItem('gf_ed_ultimo');
    if (ult && await DB.uno(ult).catch(() => null)) await abrirDiseno(ult);
    else await nuevoDiseno();
  } else ajustar();
  if (window.innerWidth < 900) $('gfEd').classList.remove('side-on');
}
async function cerrar() {
  await guardarAhora();
  abierto = false;
  $('gfEd').classList.remove('on'); document.body.style.overflow = '';
}

const API = {
  abrir, cerrar, deshacer, rehacer, descargar, bajarImagen, compartir, copiarImagen, nuevoMenu, verDisenos, guardarCopia,
  abrirDiseno, borrarDiseno, exportarUno, exportarTodos, importar, cerrarModal, programarGuardado, snap: () => snap(),
  zoomMas: () => ponerZoom(Z * 1.2), zoomMenos: () => ponerZoom(Z / 1.2), ajustar,
  verProps: () => { $('gfEd').classList.toggle('props-on'); $('gfEd').classList.remove('side-on'); },
  nuevoTam: i => nuevoDiseno(TAMANOS[i]),
  aplicarPlantilla, setProp, setGrad, setGradVal, setFondo, fondoAng: v => setFondo('grad', { ang: v }), fondoC1: v => setFondo('grad', { c1: v }), fondoC2: v => setFondo('grad', { c2: v }), cambiarTamano,
  setFx, setRecorte, setClip, alinear, orden, duplicar, borrar, agrupar, desagrupar, voltear, sombraDist, reemplazarFoto, pintarProps,
  elegirCapa, capaVer, capaBloq, quitarFondoIA, retocarFondo, restaurarOriginal,
  agregarTexto: k => agregar(TEXTOS[k]()), agregarForma: k => agregar(FORMAS[k]()), subirImagenes,
  buscar, elegir, quitarElegido, setPctPromo, agregarProducto,
  _exportable: () => { try { return cv.toDataURL({ format: 'jpeg', multiplier: 0.2 }).length > 100; } catch (e) { return e.message; } },
  _estado: () => ({ W, H, Z, capas: cv ? cv.getObjects().map(o => o.gfName || o.type) : [], hist: hist.length, D: D && { id: D.id, nombre: D.nombre } })
};
window.GFED = API;
window.abrirEditor = abrir;

const CSS = `
.ged{position:fixed;inset:0;z-index:9000;background:#0d0d0d;color:var(--text,#F0EAD6);display:none;flex-direction:column;font-family:Inter,system-ui,sans-serif;font-size:13px}
.ged.on{display:flex}
.ged button{font:inherit;cursor:pointer}
.ged-top{display:flex;align-items:center;gap:.35rem;padding:.5rem .7rem;background:#141414;border-bottom:1px solid rgba(201,168,76,.18);flex-wrap:wrap}
.ged-top button{background:#1e1e1e;border:1px solid rgba(255,255,255,.08);color:#F0EAD6;padding:.42rem .7rem;border-radius:6px;font-size:.78rem}
.ged-top button:hover{border-color:rgba(201,168,76,.5)}
.ged-top button.prim,.ged .prim{background:#C9A84C;color:#0A0A0A;border-color:#C9A84C;font-weight:600}
.ged-cerrar{font-size:1rem!important}
.ged-nombre{background:transparent;border:1px solid transparent;color:#F0EAD6;font-size:.95rem;padding:.35rem .5rem;border-radius:6px;min-width:160px;max-width:340px;flex:0 1 300px}
.ged-nombre:hover,.ged-nombre:focus{border-color:rgba(201,168,76,.35);outline:none}
.ged-estado{font-size:.68rem;color:#9A8E7A;white-space:nowrap}
.ged-sp{flex:1}
.ged-sep{width:1px;height:22px;background:rgba(255,255,255,.1);margin:0 .2rem}
.ged-z{min-width:3.2rem;text-align:center;font-size:.75rem;color:#9A8E7A}
.ged-body{flex:1;display:grid;grid-template-columns:64px 270px 1fr 290px;min-height:0;position:relative}
.ged-tabs{background:#111;border-right:1px solid rgba(255,255,255,.06);display:flex;flex-direction:column;padding-top:.4rem}
.ged-tab{background:none;border:0;color:#9A8E7A;padding:.65rem 0;display:flex;flex-direction:column;align-items:center;gap:.2rem;font-size:.6rem!important;border-left:2px solid transparent}
.ged-tab i{font-style:normal;font-size:1.15rem}
.ged-tab.act,.ged-tab:hover{color:#C9A84C;border-left-color:#C9A84C;background:rgba(201,168,76,.06)}
.ged-side,.ged-right{background:#161616;overflow-y:auto;padding:.8rem;min-height:0}
.ged-side{border-right:1px solid rgba(255,255,255,.06)}
.ged-right{border-left:1px solid rgba(255,255,255,.06)}
.ged-stage{overflow:auto;display:flex;background:#0a0a0a radial-gradient(circle at 1px 1px,rgba(255,255,255,.06) 1px,transparent 0) 0 0/18px 18px;min-height:0}
.ged-cw{margin:auto;padding:24px}
.ged-cw .canvas-container{box-shadow:0 10px 40px rgba(0,0,0,.6)}
.ged-h,.ged-sh{font-family:'Cormorant Garamond',serif;color:#C9A84C;font-size:1.15rem;margin:.2rem 0 .6rem}
.ged-h:not(:first-child){margin-top:1.1rem;padding-top:.8rem;border-top:1px solid rgba(255,255,255,.06)}
.ged-sh2{font-size:.62rem;letter-spacing:.14em;text-transform:uppercase;color:#9A8E7A;margin:.9rem 0 .4rem}
.ged-ayuda{font-size:.7rem;color:#9A8E7A;line-height:1.5;margin:.2rem 0 .7rem}
.ged-vacio{font-size:.72rem;color:#7a7060;line-height:1.6}
.ged-in,.ged-f input[type=number],.ged-f select,.ged-form select{width:100%;background:#0f0f0f;border:1px solid rgba(255,255,255,.1);color:#F0EAD6;border-radius:6px;padding:.42rem .5rem;font-size:.78rem;box-sizing:border-box}
.ged-f{display:flex;flex-direction:column;gap:.25rem;margin:.45rem 0;font-size:.68rem;color:#9A8E7A}
.ged-f input[type=range]{width:100%;accent-color:#C9A84C}
.ged-2{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
.ged-grp{border-top:1px solid rgba(255,255,255,.06);padding-top:.6rem;margin-top:.6rem}
.ged-grp>span{display:block;font-size:.6rem;letter-spacing:.14em;text-transform:uppercase;color:#C9A84C;margin-bottom:.35rem}
.ged-btns,.ged-acc{display:flex;flex-wrap:wrap;gap:.3rem;margin:.3rem 0}
.ged-btns button,.ged-acc button,.ged-lista button,.ged-mtools button,.ged-ga button,.ged-pa button,.ged-btnlike{background:#1f1f1f;border:1px solid rgba(255,255,255,.1);color:#F0EAD6;padding:.35rem .55rem;border-radius:6px;font-size:.72rem}
.ged-btns button.on,.ged-lista button.on{border-color:#C9A84C;color:#C9A84C;background:rgba(201,168,76,.1)}
.ged-btns button:hover,.ged-acc button:hover,.ged-lista button:hover{border-color:rgba(201,168,76,.5)}
.ged .del{color:#ff8f8a!important}
.ged-chk{display:flex;align-items:center;gap:.4rem;font-size:.72rem;color:#c8bfa8;margin:.35rem 0}
.ged-chk input{accent-color:#C9A84C}
.ged-link{background:none!important;border:0!important;color:#C9A84C!important;font-size:.68rem!important;padding:.1rem 0!important;text-decoration:underline}
.ged-color{display:flex;flex-direction:column;gap:.3rem}
.ged-color input[type=color]{width:100%;height:30px;border:1px solid rgba(255,255,255,.12);background:none;border-radius:6px;padding:0 2px;cursor:pointer}
.ged-sw{display:flex;flex-wrap:wrap;gap:4px}
.ged-sw i{width:17px;height:17px;border-radius:50%;border:1px solid rgba(255,255,255,.2);cursor:pointer}
.ged-sw i:hover{transform:scale(1.15)}
.ged-lista{display:flex;flex-direction:column;gap:.35rem}
.ged-lista button{text-align:left;padding:.55rem .7rem;display:flex;justify-content:space-between;gap:.5rem}
.ged-lista button span{color:#9A8E7A;font-size:.65rem}
.ged-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.4rem}
.ged-grid button{background:#1f1f1f;border:1px solid rgba(255,255,255,.08);color:#C9A84C;border-radius:8px;padding:.7rem .2rem;display:flex;flex-direction:column;align-items:center;gap:.25rem}
.ged-grid i{font-style:normal;font-size:1.4rem}
.ged-grid span{font-size:.6rem;color:#9A8E7A}
.ged-plant{display:flex;flex-direction:column;gap:.45rem;margin-top:.8rem}
.ged-plant button{text-align:left;background:linear-gradient(135deg,#1f1b12,#151515);border:1px solid rgba(201,168,76,.25);border-radius:8px;padding:.7rem .8rem;color:#F0EAD6;display:flex;flex-direction:column;gap:.2rem}
.ged-plant button:hover{border-color:#C9A84C}
.ged-plant b{font-weight:600;font-size:.8rem}.ged-plant span{font-size:.66rem;color:#9A8E7A}
.ged-chips{display:flex;flex-wrap:wrap;gap:.3rem}
.ged-chip{background:#222;border:1px solid rgba(201,168,76,.3);border-radius:999px;padding:.2rem .3rem .2rem .6rem;font-size:.66rem;display:inline-flex;align-items:center;gap:.3rem}
.ged-chip b{color:#C9A84C;font-weight:500}
.ged-chip button{background:none;border:0;color:#ff8f8a;font-size:.85rem;padding:0 .2rem}
.ged-res{display:flex;flex-direction:column;gap:.45rem;margin-top:.4rem}
.ged-prod{display:grid;grid-template-columns:52px 1fr;gap:.55rem;background:#1b1b1b;border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:.45rem}
.ged-prod img{width:52px;height:52px;object-fit:contain;background:#fff;border-radius:6px}
.ged-sf{width:52px;height:52px;display:flex;align-items:center;justify-content:center;font-size:.55rem;color:#777;background:#111;border-radius:6px}
.ged-pn{font-size:.72rem;line-height:1.3}
.ged-pp{font-size:.7rem;color:#C9A84C;margin:.15rem 0}.ged-pp s{color:#777}.ged-pp em{color:#ff8f8a;font-style:normal}
.ged-pa{display:flex;gap:.3rem}
.ged-subir{display:block;text-align:center;background:#C9A84C;color:#0A0A0A;padding:.65rem;border-radius:8px;cursor:pointer;font-weight:600;font-size:.78rem;margin:.4rem 0}
.ged-subir.sec{background:#1f1f1f;color:#C9A84C;border:1px solid rgba(201,168,76,.4)}
.ged-presets{display:grid;grid-template-columns:repeat(5,1fr);gap:.35rem;margin-bottom:.6rem}
.ged-presets i{height:34px;border-radius:6px;border:1px solid rgba(255,255,255,.15);cursor:pointer}
.ged-capas{display:flex;flex-direction:column;gap:2px}
.ged-capa{display:flex;align-items:center;gap:.35rem;padding:.32rem .4rem;border-radius:5px;cursor:pointer;font-size:.72rem;border:1px solid transparent}
.ged-capa:hover{background:#1e1e1e}
.ged-capa.act{border-color:rgba(201,168,76,.5);background:rgba(201,168,76,.08)}
.ged-capa.oculta .ged-cn{opacity:.4}
.ged-capa button{background:none;border:0;color:#9A8E7A;font-size:.72rem;padding:0 .15rem;display:flex;align-items:center}
.ged-capa button.libre{opacity:.3}.ged-capa:hover button.libre{opacity:.8}
.ged-capa button.bloq{color:#C9A84C}
.ged-cn{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ged-modal{position:absolute;inset:0;background:rgba(0,0,0,.65);display:none;align-items:center;justify-content:center;z-index:5;padding:1rem}
.ged-modal.on{display:flex}
.ged-mbox{background:#161616;border:1px solid rgba(201,168,76,.3);border-radius:12px;padding:1.2rem;width:min(860px,100%);max-height:88vh;overflow:auto;position:relative}
.ged-mx{position:absolute;top:.6rem;right:.7rem;background:none;border:0;color:#9A8E7A;font-size:1rem}
.ged-mh{display:flex;flex-direction:column;gap:.2rem;margin-bottom:.9rem}
.ged-mh b{font-family:'Cormorant Garamond',serif;color:#C9A84C;font-size:1.35rem;font-weight:500}
.ged-mh span{font-size:.72rem;color:#9A8E7A}
.ged-mtools{display:flex;gap:.4rem;flex-wrap:wrap;margin:.8rem 0}
.ged-btnlike{cursor:pointer;display:inline-block}
.ged-form{display:grid;grid-template-columns:1fr 1fr;gap:.7rem}
.ged-form label{display:flex;flex-direction:column;gap:.3rem;font-size:.7rem;color:#9A8E7A}
.ged-galeria{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:.7rem}
.ged-gal{background:#1b1b1b;border:1px solid rgba(255,255,255,.07);border-radius:8px;padding:.5rem}
.ged-gal.act{border-color:#C9A84C}
.ged-th{height:150px;display:flex;align-items:center;justify-content:center;background:#0f0f0f;border-radius:6px;cursor:pointer;overflow:hidden}
.ged-th img{max-width:100%;max-height:100%}
.ged-gn{font-size:.74rem;margin-top:.4rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ged-gm{font-size:.62rem;color:#777;margin:.15rem 0 .35rem}
.ged-ga{display:flex;gap:.3rem}
.ged-only-m{display:none}
.ged-toast{position:absolute;left:50%;bottom:1.2rem;transform:translate(-50%,20px);background:#1e1e1e;border:1px solid rgba(201,168,76,.45);color:#F0EAD6;padding:.6rem 1rem;border-radius:8px;font-size:.78rem;opacity:0;pointer-events:none;transition:.25s;z-index:6;max-width:90vw;text-align:center}
.ged-toast.on{opacity:1;transform:translate(-50%,0)}
.ged-toast.error{border-color:#D8544F;color:#ffb3af}
.ged-toast.loading{border-color:#9A8E7A}
.ged-fondoia{display:flex;flex-wrap:wrap;gap:.35rem;margin:.5rem 0 .3rem}
.ged-fondoia button{padding:.45rem .65rem;border-radius:6px;font-size:.74rem;background:#1f1f1f;border:1px solid rgba(201,168,76,.4);color:#F0EAD6}
.ged-fondoia button.prim{background:#C9A84C;color:#0A0A0A;border-color:#C9A84C}
.ged-ret{position:absolute;inset:0;z-index:7;background:#0b0b0b;display:flex;flex-direction:column}
.ged-rbar{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .8rem;padding:.6rem .8rem;background:#141414;border-bottom:1px solid rgba(201,168,76,.2);font-size:.72rem;color:#9A8E7A}
.ged-rbar b{font-family:'Cormorant Garamond',serif;color:#C9A84C;font-size:1.15rem;font-weight:500}
.ged-rbar label{display:flex;align-items:center;gap:.35rem}
.ged-rbar input[type=range]{width:90px;accent-color:#C9A84C}
.ged-rbar select,.ged-rbar>button{background:#1f1f1f;border:1px solid rgba(255,255,255,.1);color:#F0EAD6;padding:.38rem .6rem;border-radius:6px;font-size:.72rem}
.ged-rbar>button.prim{background:#C9A84C;color:#0A0A0A;border-color:#C9A84C;font-weight:600}
.ged-rstage{flex:1;display:flex;align-items:center;justify-content:center;min-height:0;overflow:hidden}
.ged-rstage canvas{box-shadow:0 8px 30px rgba(0,0,0,.6);touch-action:none}
.ged-rayuda{font-size:.66rem;color:#7a7060;text-align:center;padding:.4rem}
@media (max-width:900px){
  .ged-body{grid-template-columns:56px 1fr}
  .ged-side,.ged-right{position:absolute;top:0;bottom:0;z-index:3;width:min(300px,85vw);display:none;box-shadow:0 0 30px rgba(0,0,0,.6)}
  .ged-side{left:56px}.ged-right{right:0}
  .ged.side-on .ged-side,.ged.props-on .ged-right{display:block}
  .ged-hide-m{display:none}.ged-only-m{display:inline-block}
  .ged-nombre{min-width:0;flex:1 1 120px}
  .ged-estado{display:none}
}`;
})();
