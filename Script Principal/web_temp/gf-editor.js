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
const PROPS = ['gfName', 'gfRole', 'gfFx', 'gfCrop', 'gfClip', 'gfGrad', 'gfLocked', 'gfSrcOrig', 'gfRol', 'gfRolS', 'gfGradRol', 'gfRecorte', 'gfGlow', 'gfEscena', 'selectable', 'evented', 'lockMovementX', 'lockMovementY', 'lockScalingX', 'lockScalingY', 'lockRotation', 'hasControls', 'crossOrigin'];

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
      const r = indexedDB.open('gf-editor', 2);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('disenos')) db.createObjectStore('disenos', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('recortes')) db.createObjectStore('recortes');
      };
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(modo, fn, almacen) {
    const db = await this.abrir();
    return new Promise((res, rej) => {
      const al = almacen || 'disenos', t = db.transaction(al, modo), req = fn(t.objectStore(al));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  },
  todos() { return this.tx('readonly', s => s.getAll()); },
  uno(id) { return this.tx('readonly', s => s.get(id)); },
  guardar(d) { return this.tx('readwrite', s => s.put(d)); },
  borrar(id) { return this.tx('readwrite', s => s.delete(id)); },
  // Fotos de productos ya recortadas por la IA (para no repetir el trabajo)
  recorte(url) { return this.tx('readonly', s => s.get(url), 'recortes'); },
  guardarRecorte(url, d) { return this.tx('readwrite', s => s.put(d, url), 'recortes'); }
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
  // Primero tiene que llegar la hoja de estilos: antes de eso document.fonts.load
  // no conoce las familias y responde al instante, y los textos se miden con otra letra
  let l = document.querySelector('link[data-gfed-fuentes]');
  const hoja = new Promise(res => {
    if (l && l.sheet) return res();
    if (!l) { l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FUENTES_CSS; l.setAttribute('data-gfed-fuentes', '1'); document.head.appendChild(l); }
    l.addEventListener('load', () => res()); l.addEventListener('error', () => res()); setTimeout(res, 6000);
  });
  const limpiarCache = () => { if (window.fabric && fabric.util.clearFabricFontCache) FUENTES.forEach(f => fabric.util.clearFabricFontCache(f)); };
  const todas = hoja.then(() => Promise.all(FUENTES.flatMap(f => [400, 500, 600, 700, 800, 900].map(w => document.fonts.load(`${w} 40px "${f}"`))))).catch(() => {}).then(() => document.fonts.ready).then(limpiarCache);
  // Si alguna fuente llegó tarde, los textos se vuelven a medir con la buena
  todas.then(() => {
    if (!cv || !window.fabric) return;
    cv.getObjects().forEach(o => { if (o.initDimensions) { o.initDimensions(); o.setCoords(); } });
    cv.requestRenderAll();
  });
  fuentesListas = Promise.race([todas, new Promise(r => setTimeout(r, 9000))]);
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
  const est = ESTILOS.find(e => e.id === id);
  if (est && !temaManual && est.tema && TEMAS[est.tema]) { temaId = est.tema; localStorage.setItem('gf_ed_tema', temaId); }
  const capas = est ? await construirEstilo(id) : await construirPlantilla(id);
  cargando = true;
  cv.clear(); cv.backgroundColor = '#FFFFFF';
  capas.forEach(o => cv.add(o));
  cargando = false;
  aplicarBloqueos();
  cv.discardActiveObject(); cv.requestRenderAll();
  if (D && (!D.nombre || /^Diseño/.test(D.nombre))) { D.nombre = (PLANTILLAS.concat(ESTILOS).find(x => x.id === id) || {}).n + (elegidos[0] ? ' · ' + elegidos[0].nombre.slice(0, 30) : ''); $('gedNombre').value = D.nombre; }
  snap(true); if (est) pintarSide();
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
function jsonActual() { const o = cv.toJSON(PROPS); o.gfW = W; o.gfH = H; return JSON.stringify(o); }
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
  try { const o = typeof j === 'string' ? JSON.parse(j) : j; if (o && o.gfW && o.gfH && (o.gfW !== W || o.gfH !== H)) { tamano(o.gfW, o.gfH); if (tab === 'fondo') pintarSide(); } } catch (e) { /* JSON viejo sin tamaño */ }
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
function descargar(sinRevisar) {
  let rev = '';
  if (sinRevisar !== true) { try { const R = revisarCalidad(), n = R.lista.filter(x => x.nivel !== 'info').length; if (n) rev = `<div class="ged-revbar">⚠️ La revisión encontró ${n} detalle(s) para mejorar (${R.puntaje}/100). <button onclick="GFED.verRevision()">Ver</button></div>`; } catch (e) { console.warn(e); } }
  modal(`<div class="ged-mh"><b>Descargar imagen</b><span>${W} × ${H} px</span></div>${rev}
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
// Cambiar de formato. Siempre se calcula desde el diseño "original" (el de antes del primer
// cambio de una serie), así ir y volver entre formatos no lo va achicando cada vez.
// Las posiciones se reparten (a medias) en el formato nuevo y los tamaños usan la escala menor
// (nada queda cortado); los fondos se estiran o cubren el lienzo completo.
let baseTam = null;
async function cambiarTamano(w, h) {
  w = Math.max(100, Math.min(4000, Math.round(w))); h = Math.max(100, Math.min(4000, Math.round(h)));
  if (w === W && h === H) return;
  cv.discardActiveObject();
  // si se editó algo desde el último cambio de formato, ese pasa a ser el nuevo original
  if (!baseTam || hist[hi] !== baseTam.ultimo) baseTam = { w: W, h: H, json: jsonActual() };
  else if (baseTam.w === w && baseTam.h === h) { tamano(w, h); await cargarJSON(baseTam.json); snap(); pintarSide(); baseTam.ultimo = hist[hi]; return; }
  else await cargarJSON(baseTam.json);
  const W0 = baseTam.w, H0 = baseTam.h, kx = w / W0, ky = h / H0, k = Math.min(kx, ky);
  // reparto intermedio: ni todo amontonado en el centro ni separado de punta a punta
  const mx = Math.sqrt(k * kx), my = Math.sqrt(k * ky);
  cv.getObjects().forEach(o => {
    if (o.gfRole === 'fondo') { o.set({ width: w, height: h, left: 0, top: 0, scaleX: 1, scaleY: 1 }); if (o.gfGrad) ponerGradiente(o, o.gfGrad.c1, o.gfGrad.c2, o.gfGrad.ang); return; }
    const br = o.getBoundingRect(true, true);
    const cubre = br.width >= W0 * 0.9 && br.height >= H0 * 0.9;
    if (cubre && o.type === 'image') { encajar(o, 0, 0, w, h, true); o.setCoords(); return; }   // foto de fondo: cubre todo
    if (cubre) {                                                                                  // viñetas, capas de color: se estiran
      o.set({ left: o.left * kx, top: o.top * ky, scaleX: o.scaleX * kx, scaleY: o.scaleY * ky }); o.setCoords(); return;
    }
    const c = o.getCenterPoint();
    o.set({ scaleX: o.scaleX * k, scaleY: o.scaleY * k }); o.setCoords();
    o.setPositionByOrigin(new fabric.Point(w / 2 + (c.x - W0 / 2) * mx, h / 2 + (c.y - H0 / 2) * my), 'center', 'center');
    // que nada quede afuera
    const b = o.getBoundingRect(true, true);
    let dx = 0, dy = 0;
    if (b.width <= w) { if (b.left < 0) dx = -b.left; else if (b.left + b.width > w) dx = w - b.left - b.width; }
    if (b.height <= h) { if (b.top < 0) dy = -b.top; else if (b.top + b.height > h) dy = h - b.top - b.height; }
    if (dx || dy) o.set({ left: o.left + dx, top: o.top + dy });
    o.setCoords();
  });
  tamano(w, h); cv.requestRenderAll(); snap(); pintarSide();
  baseTam.ultimo = hist[hi];
  aviso('Formato cambiado. Si querés que el estilo se rearme para este tamaño, tocalo de nuevo en Plantillas. Ctrl+Z vuelve al anterior.');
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
        <button onclick="GFED.mejorarNitidez()" title="Agranda ×4 y define fotos chicas o borrosas">🔍 Mejorar nitidez</button>
        <button onclick="GFED.borradorMagico()" title="Pintá letras, etiquetas o manchas y la IA las quita">🪄 Borrador mágico</button>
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
// Con el aislamiento de origen (cabeceras COOP/COEP del panel en netlify.toml) la IA usa
// todos los núcleos del procesador; y corre en segundo plano para que la página no se trabe.
let tfListo = null;
function cargarTF() {
  if (!tfListo) tfListo = import(TRANSFORMERS_URL).then(tf => {
    const w = tf.env.backends.onnx.wasm;
    w.proxy = true;
    if (self.crossOriginIsolated) w.numThreads = Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
    return tf;
  }).catch(e => { tfListo = null; throw e; });
  return tfListo;
}
let quitaFondo = null;
async function cargarQuitaFondo() {
  if (quitaFondo) return quitaFondo;
  aviso('Preparando la herramienta…', 'loading');
  const tf = await cargarTF();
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
        <button data-m="tocar" title="Tocá el producto y la IA lo separa. Clic derecho marca lo que no es producto">👆 Tocar producto</button>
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
  const modo = mm => { RT.modo = mm; m.querySelectorAll('#rtModos button').forEach(b => b.classList.toggle('on', b.dataset.m === mm)); vis.style.cursor = mm === 'varita' || mm === 'tocar' ? 'crosshair' : 'none'; if (mm === 'tocar') prepararToque().catch(e => aviso('No se pudo preparar la selección: ' + (e.message || e), 'error')); };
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
  vis.oncontextmenu = e => e.preventDefault();
  vis.onpointerdown = e => {
    if (RT.modo === 'tocar') { const p = pos(e); tocarPunto(p.x, p.y, e.button !== 2); return; }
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
  if (RT.cursor && RT.modo !== 'varita' && RT.modo !== 'tocar') {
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

// ── ESTILOS PARA REDES ────────────────────────────────────────
// Plantillas al estilo de posts de producto profesionales: fondo de color
// o degradado, producto recortado con sombra de piso, títulos grandes,
// sellos de descuento, puntos y bandas, botón y barra de contacto.
// Cada color guarda su "rol" (fondo, acento, texto...) para que el tema
// se pueda cambiar después con un clic sin rehacer el diseño.
const TEMAS = {
  dorado:  { n: 'Dorado',      bg1: '#1A1610', bg2: '#050505', fuerte: '#A8862F', fuerte2: '#C9A84C', acento: '#C9A84C', acento2: '#E8CC7A', texto: '#F5EEDC', textoSec: '#A89A80', sobreAcento: '#0A0A0A', tarjeta: '#FFFFFF', sobreTarjeta: '#1A1A1A', claro: '#F7F2E8', oscuro: '#0A0A0A', sobreOscuro: '#F5EEDC' },
  verde:   { n: 'Verde natural', bg1: '#5E7E36', bg2: '#3B5620', fuerte: '#4A6B27', fuerte2: '#8DB04F', acento: '#FFFFFF', acento2: '#B7D27A', texto: '#FFFFFF', textoSec: '#DCE8C6', sobreAcento: '#34501C', tarjeta: '#FFFFFF', sobreTarjeta: '#26391A', claro: '#EEF3E5', oscuro: '#23361A', sobreOscuro: '#FFFFFF' },
  rojo:    { n: 'Rojo pasión', bg1: '#E5473C', bg2: '#B3231B', fuerte: '#D7322A', fuerte2: '#F28C28', acento: '#FFD43B', acento2: '#FF9A8F', texto: '#FFFFFF', textoSec: '#FFE0DC', sobreAcento: '#3A0D0A', tarjeta: '#FFFFFF', sobreTarjeta: '#3A0D0A', claro: '#FDEDEB', oscuro: '#2B0B08', sobreOscuro: '#FFFFFF' },
  azul:    { n: 'Azul tech',   bg1: '#1D46B8', bg2: '#0A1F5C', fuerte: '#1D46B8', fuerte2: '#3B8DE8', acento: '#6CB8FF', acento2: '#FFFFFF', texto: '#FFFFFF', textoSec: '#C9DBFF', sobreAcento: '#0A1F5C', tarjeta: '#FFFFFF', sobreTarjeta: '#0A1F5C', claro: '#EAF1FF', oscuro: '#0A1A4F', sobreOscuro: '#FFFFFF' },
  durazno: { n: 'Durazno',     bg1: '#FBE3D5', bg2: '#F4C7B0', fuerte: '#C27A3E', fuerte2: '#E9A27B', acento: '#C27A3E', acento2: '#E9A27B', texto: '#6E4122', textoSec: '#A5846C', sobreAcento: '#FFFFFF', tarjeta: '#FFFFFF', sobreTarjeta: '#5A3A22', claro: '#FFF5EE', oscuro: '#2A2523', sobreOscuro: '#FFFFFF' },
  rosa:    { n: 'Rosa',        bg1: '#FFE3EC', bg2: '#F7B9CE', fuerte: '#E0356E', fuerte2: '#F68FB2', acento: '#E0356E', acento2: '#F68FB2', texto: '#6B1E3B', textoSec: '#A0687E', sobreAcento: '#FFFFFF', tarjeta: '#FFFFFF', sobreTarjeta: '#4A1A2C', claro: '#FFF4F8', oscuro: '#3A1424', sobreOscuro: '#FFFFFF' },
  morado:  { n: 'Morado',      bg1: '#5B2BD6', bg2: '#251068', fuerte: '#5B2BD6', fuerte2: '#FF7A45', acento: '#22E5B5', acento2: '#FF7A45', texto: '#FFFFFF', textoSec: '#D6C9FF', sobreAcento: '#1B0B4D', tarjeta: '#FFFFFF', sobreTarjeta: '#1B0B4D', claro: '#F1EDFF', oscuro: '#160A3D', sobreOscuro: '#FFFFFF' },
  turquesa:{ n: 'Turquesa',    bg1: '#14A39A', bg2: '#0B5E66', fuerte: '#0E8C84', fuerte2: '#E0A100', acento: '#FFE066', acento2: '#9DF2E6', texto: '#FFFFFF', textoSec: '#CDF5EF', sobreAcento: '#073B40', tarjeta: '#FFFFFF', sobreTarjeta: '#073B40', claro: '#E8F8F6', oscuro: '#062E33', sobreOscuro: '#FFFFFF' },
  gris:    { n: 'Gris y verde', bg1: '#D6D8DB', bg2: '#BEC2C8', fuerte: '#1F7A4D', fuerte2: '#1E88E5', acento: '#1F7A4D', acento2: '#1E88E5', texto: '#1F2F27', textoSec: '#5F6B66', sobreAcento: '#FFFFFF', tarjeta: '#FFFFFF', sobreTarjeta: '#1F2F27', claro: '#F2F3F5', oscuro: '#14503A', sobreOscuro: '#FFFFFF' },
  minimal: { n: 'Minimal',     bg1: '#FFFFFF', bg2: '#ECECEC', fuerte: '#111111', fuerte2: '#8A8A8A', acento: '#111111', acento2: '#8A8A8A', texto: '#111111', textoSec: '#7A7A7A', sobreAcento: '#FFFFFF', tarjeta: '#FFFFFF', sobreTarjeta: '#111111', claro: '#FFFFFF', oscuro: '#111111', sobreOscuro: '#FFFFFF' }
};
// Colores para las tarjetas con pestaña y fondos neutros
Object.values(TEMAS).forEach(t => Object.entries({ neutro: '#E6E6E8', neutro2: '#D8D8DB', contraste: t.fuerte, claroTarjeta: '#F3F3F4', textoTarjeta: '#8A8A8F', botonOscuro: '#2E2E33', t1a: t.fuerte, t1b: t.fuerte2, t2a: t.fuerte2, t2b: t.fuerte, t3a: t.oscuro, t3b: t.fuerte }).forEach(([k, v]) => { if (!t[k]) t[k] = v; }));
TEMAS.rosa.contraste = '#45AEEA'; TEMAS.dorado.contraste = '#1A1610'; TEMAS.minimal.contraste = '#111111';
Object.assign(TEMAS.morado, { t1a: '#1FDDB4', t1b: '#22C3D9', t2a: '#9A33F2', t2b: '#6B2BE2', t3a: '#FF8C2B', t3b: '#FF5733' });
let temaId = localStorage.getItem('gf_ed_tema') || 'dorado';
let recorteAuto = localStorage.getItem('gf_ed_recorte') !== 'no';
const textosPl = { kicker: '', titulo: '', subtitulo: '', sello: '', boton: '' };
const tema = () => TEMAS[temaId] || TEMAS.dorado;

function rol(o, rf, rs) {
  const t = tema();
  if (rf) o.set({ fill: t[rf], gfRol: rf });
  if (rs) o.set({ stroke: t[rs], gfRolS: rs });
  return o;
}
function rolGrad(o, r1, r2, ang) { const t = tema(); ponerGradiente(o, t[r1], t[r2], ang); o.gfGradRol = [r1, r2, ang || 0]; return o; }
function aplicarTema(id) {
  if (!TEMAS[id]) return;
  temaId = id; localStorage.setItem('gf_ed_tema', id);
  const t = tema(); let n = 0;
  const recorrer = o => {
    if (o.gfGlow) { pintarLuz(o); n++; }
    else if (o.gfGradRol) { const [a, b, g] = o.gfGradRol; ponerGradiente(o, t[a], t[b], g); n++; }
    else if (o.gfRol && t[o.gfRol]) { o.set('fill', t[o.gfRol]); n++; }
    if (o.gfRolS && t[o.gfRolS]) { o.set('stroke', t[o.gfRolS]); n++; }
    if (o._objects) o._objects.forEach(recorrer);
    o.dirty = true;
  };
  if (cv) { cv.getObjects().forEach(recorrer); cv.requestRenderAll(); if (n) snapDeb(); }
  pintarSide();
  if (n) aviso('Colores cambiados a "' + t.n + '".');
}

// ── Kit de marca (solo en este navegador) ──
function marcaGuardada() { try { return JSON.parse(localStorage.getItem('gf_ed_marca') || '{}') || {}; } catch (e) { return {}; } }
function marcaKit() {
  const c = cfgPanel(), m = marcaGuardada();
  const handle = v => { const s = String(v || '').trim(); if (!s) return ''; const mm = s.match(/(?:instagram|facebook)\.com\/([^/?#]+)/i); if (!mm) return s; return /^(share|profile\.php|people|p|groups)$/i.test(mm[1]) ? (m.nombre || c.storeName || "Gaby's Fashion") : '@' + mm[1]; };
  return {
    nombre: m.nombre || c.storeName || "Gaby's Fashion", wa: m.wa || whatsappTienda(), web: m.web || 'gabysfashion.netlify.app',
    dir: m.dir != null ? m.dir : (c.storeAddress || ''), ig: handle(m.ig != null ? m.ig : c.storeIG), fb: handle(m.fb != null ? m.fb : c.storeFB), logo: m.logo || ''
  };
}
function guardarMarca(k, v) { const m = marcaGuardada(); m[k] = v; try { localStorage.setItem('gf_ed_marca', JSON.stringify(m)); } catch (e) { aviso('No se pudo guardar (¿logo muy pesado?).', 'error'); } }
async function subirLogo(file) {
  if (!file) return;
  try { const url = await leerArchivo(file, 700); guardarMarca('logo', url); aviso('Logo guardado en este equipo: las plantillas lo usan.'); pintarSide(); }
  catch (e) { aviso('No se pudo leer el logo: ' + e.message, 'error'); }
}
async function logoObj(x, y, w, h, rc, alinear) {
  const k = marcaKit();
  if (k.logo) {
    const im = await imagenDesdeURL(k.logo);
    if (im) {
      const f = Math.min(w / im.width, h / im.height);
      im.set({ scaleX: f, scaleY: f, originX: 'center', originY: 'center', top: y + h / 2, gfName: 'Logo' });
      im.set('left', alinear === 'centro' ? x + w / 2 : alinear === 'der' ? x + w - im.width * f / 2 : x + im.width * f / 2);
      return im;
    }
  }
  const t = new fabric.IText(k.nombre.toUpperCase(), { fontFamily: 'Playfair Display', fontWeight: 700, fontSize: h * 0.62, charSpacing: 220, originY: 'center', top: y + h / 2, gfName: 'Marca' });
  rol(t, rc || 'acento');
  if (t.width > w) t.set('fontSize', t.fontSize * w / t.width);
  t.initDimensions();
  t.set({ originX: alinear === 'centro' ? 'center' : alinear === 'der' ? 'right' : 'left', left: alinear === 'centro' ? x + w / 2 : alinear === 'der' ? x + w : x });
  return t;
}

// ── Íconos (24×24) ──
const ICONOS = {
  telefono: { n: 'Teléfono', m: 'f', d: 'M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02l-2.2 2.2z' },
  whatsapp: { n: 'WhatsApp', m: 's', d: 'M3.5 20.5l1.4-4.1A8.6 8.6 0 1 1 8.1 19.4zM9.2 8.3c-.4 0-.9.4-.9 1.3 0 1.6 1.9 4.5 4.8 5.6.9.3 1.6.1 2-.5l.3-.6-1.9-1-.8.8c-1-.4-2.1-1.4-2.6-2.5l.7-.8-.9-2c-.2-.3-.4-.3-.7-.3z' },
  web:      { n: 'Página web', m: 's', d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM2 12h20M12 2c2.8 2.9 4.2 6.2 4.2 10s-1.4 7.1-4.2 10M12 2C9.2 4.9 7.8 8.2 7.8 12s1.4 7.1 4.2 10' },
  ubicacion:{ n: 'Ubicación', m: 'f', d: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z' },
  instagram:{ n: 'Instagram', m: 's', d: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zM12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9zM17.5 6.3v.1' },
  facebook: { n: 'Facebook', m: 'f', d: 'M14 8h3V4h-3c-2.8 0-5 2.2-5 5v2H6v4h3v7h4v-7h3l1-4h-4V9c0-.6.4-1 1-1z' },
  corazon:  { n: 'Corazón', m: 'f', d: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z' },
  carrito:  { n: 'Carrito', m: 'f', d: 'M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zM1 2v2h2l3.6 7.59-1.35 2.45c-.16.28-.25.61-.25.96 0 1.1.9 2 2 2h12v-2H7.42c-.14 0-.25-.11-.25-.25l.03-.12.9-1.63h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49A1 1 0 0 0 20 4H5.21l-.94-2H1zm16 16c-1.1 0-1.99.9-1.99 2s.89 2 1.99 2 2-.9 2-2-.9-2-2-2z' },
  envio:    { n: 'Envío', m: 's', d: 'M1 5h13v10H1zM14 9h4.5L22 12.5V15h-8zM5.5 19.5a2 2 0 1 0 0-4a2 2 0 1 0 0 4zM17.5 19.5a2 2 0 1 0 0-4a2 2 0 1 0 0 4z' },
  reloj:    { n: 'Horario', m: 's', d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM12 6.5V12l3.5 2' },
  regalo:   { n: 'Regalo', m: 's', d: 'M3 9h18v4H3zM5 13h14v8H5zM12 9v12M12 9c-1.5-3-5-4.5-5.5-2.5S9 9 12 9zM12 9c1.5-3 5-4.5 5.5-2.5S15 9 12 9z' },
  estrella: { n: 'Estrella', m: 'f', d: 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z' },
  check:    { n: 'Check', m: 's', d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20zM7.5 12.5l3 3 6-6.5' }
};
function icono(nombre, tam, rc) {
  const ic = ICONOS[nombre];
  const p = new fabric.Path(ic.d, { originX: 'center', originY: 'center', strokeLineCap: 'round', strokeLineJoin: 'round', gfName: 'Ícono ' + ic.n });
  if (ic.m === 'f') rol(p, rc); else { p.set({ fill: 'transparent', strokeWidth: 1.9 }); rol(p, null, rc); }
  const k = tam / 24; p.set({ scaleX: k, scaleY: k });
  return p;
}

// ── Elementos decorativos ──
function puntos(x, y, cols, filas, paso, r, rc, op) {
  const arr = [];
  for (let i = 0; i < cols; i++) for (let j = 0; j < filas; j++) arr.push(rol(new fabric.Circle({ left: i * paso, top: j * paso, radius: r, originX: 'center', originY: 'center' }), rc));
  return new fabric.Group(arr, { left: x, top: y, opacity: op == null ? 0.55 : op, gfName: 'Puntos' });
}
function banda(cx, cy, largo, grosor, ang, rc, op) {
  return rol(rect({ left: cx, top: cy, width: largo, height: grosor, originX: 'center', originY: 'center', angle: ang, opacity: op == null ? 1 : op, gfName: 'Banda diagonal' }), rc);
}
function circulo(cx, cy, r, rc, op) { return rol(new fabric.Circle({ left: cx, top: cy, radius: r, originX: 'center', originY: 'center', opacity: op == null ? 1 : op, gfName: 'Círculo' }), rc); }
function anillo(cx, cy, r, g, rc, op) { return rol(new fabric.Circle({ left: cx, top: cy, radius: r, originX: 'center', originY: 'center', fill: 'transparent', strokeWidth: g, opacity: op == null ? 1 : op, gfName: 'Anillo' }), null, rc); }
function triangulitos(zonas, tam, rc, op) {
  const arr = zonas.map(([x, y, a], i) => { const t = tam * (1 + (i % 3) * 0.25), h = t * 0.87, q = t * 0.16; return rol(new fabric.Path(`M ${t / 2 - q} ${q * 0.6} Q ${t / 2} 0 ${t / 2 + q} ${q * 0.6} L ${t - q * 0.7} ${h - q} Q ${t} ${h} ${t - q * 1.4} ${h} L ${q * 1.4} ${h} Q 0 ${h} ${q * 0.7} ${h - q} Z`, { left: x, top: y, angle: a, originX: 'center', originY: 'center' }), rc); });
  return new fabric.Group(arr, { opacity: op == null ? 0.3 : op, gfName: 'Triángulos' });
}
function ola(y, alto, rc, op) {
  const d = `M 0 ${alto * 0.5} C ${W * 0.25} 0, ${W * 0.45} ${alto}, ${W * 0.7} ${alto * 0.45} S ${W} ${alto * 0.2}, ${W} ${alto * 0.2} L ${W} ${alto} L 0 ${alto} Z`;
  return rol(new fabric.Path(d, { left: 0, top: y, opacity: op == null ? 1 : op, gfName: 'Ola' }), rc);
}
function sombraPiso(cx, cy, ancho, op) {
  const r = ancho / 2;
  const c = new fabric.Circle({ left: cx, top: cy, radius: r, originX: 'center', originY: 'center', scaleY: 0.13, opacity: op == null ? 1 : op, gfName: 'Sombra de piso' });
  c.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: r, y1: r, r1: 0, x2: r, y2: r, r2: r }, colorStops: [{ offset: 0, color: 'rgba(0,0,0,0.55)' }, { offset: 0.55, color: 'rgba(0,0,0,0.22)' }, { offset: 1, color: 'rgba(0,0,0,0)' }] }));
  return c;
}
function podio(cx, cy, ancho, rc) {
  const h = ancho * 0.16, ry = ancho * 0.11;
  const cuerpo = rol(rect({ left: cx - ancho / 2, top: cy, width: ancho, height: h }), rc);
  const base = rol(new fabric.Ellipse({ left: cx, top: cy + h, rx: ancho / 2, ry, originX: 'center', originY: 'center' }), rc);
  const tapa = rol(new fabric.Ellipse({ left: cx, top: cy, rx: ancho / 2, ry, originX: 'center', originY: 'center', opacity: 1 }), 'tarjeta');
  base.set('opacity', 0.85);
  return new fabric.Group([base, cuerpo, tapa], { gfName: 'Podio' });
}
function esquinas(x, y, w, h, l, g, rc) {
  const d = `M ${x} ${y + l} V ${y} H ${x + l} M ${x + w - l} ${y} H ${x + w} V ${y + l} M ${x + w} ${y + h - l} V ${y + h} H ${x + w - l} M ${x + l} ${y + h} H ${x} V ${y + h - l}`;
  return rol(new fabric.Path(d, { fill: 'transparent', strokeWidth: g, strokeLineCap: 'round', strokeLineJoin: 'round', gfName: 'Esquinas' }), null, rc);
}
function sello(txt, cx, cy, r, rf, rt, puntas) {
  const p = rol(new fabric.Polygon(estrellaPts(puntas || 14, r, r * 0.84), { left: cx, top: cy, originX: 'center', originY: 'center', angle: -10, gfName: 'Sello', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.3)', blur: r * 0.35, offsetY: r * 0.1 }) }), rf);
  const t = rol(texto(txt, { left: cx, top: cy, originY: 'center', width: r * 1.5, fontFamily: 'Montserrat', fontWeight: 900, fontSize: r * (String(txt).length > 5 ? 0.36 : 0.5), lineHeight: 0.95, angle: -10, gfName: 'Texto sello' }), rt);
  ajustarTexto(t, r * 1.5, 2);
  return [p, t];
}
function boton(txt, cx, cy, h, rf, rt) {
  const t = rol(new fabric.IText(txt, { fontFamily: 'Montserrat', fontWeight: 800, fontSize: h * 0.36, charSpacing: 120, originX: 'center', originY: 'center', left: cx, top: cy, gfName: 'Texto botón' }), rt);
  const w = t.width + h * 1.3;
  const r = rol(rect({ left: cx, top: cy, width: w, height: h, rx: h / 2, ry: h / 2, originX: 'center', originY: 'center', gfName: 'Botón', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.22)', blur: h * 0.35, offsetY: h * 0.1 }) }), rf);
  return [r, t];
}
function precioBloque(p, x, y, tam, rcPrecio, rcAntes, alinear) {
  const capas = [], ox = alinear || 'left';
  if (p.pct > 0 && p.base) capas.push(rol(new fabric.IText('Antes ' + fmtL(p.base), { left: x, top: y, originX: ox, fontFamily: 'Montserrat', fontWeight: 600, fontSize: tam * 0.34, linethrough: true, gfName: 'Precio antes' }), rcAntes));
  capas.push(rol(new fabric.IText(fmtL(p.final || p.base), { left: x, top: y + (capas.length ? tam * 0.42 : 0), originX: ox, fontFamily: 'Montserrat', fontWeight: 900, fontSize: tam, gfName: 'Precio' }), rcPrecio));
  return capas;
}
// Achica el texto hasta que entre en el ancho y en las líneas pedidas
function ajustarTexto(o, ancho, lineas) {
  o.set('width', ancho); o.initDimensions();
  let n = 0;
  while ((o.textLines.length > lineas || o.calcTextWidth() > ancho + 1) && o.fontSize > 14 && n++ < 40) { o.set('fontSize', o.fontSize * 0.93); o.initDimensions(); }
  return o;
}
function barraContacto(y, h, rf, rt, items) {
  const k = marcaKit(), capas = [];
  if (rf) capas.push(rol(rect({ left: 0, top: y, width: W, height: h, gfName: 'Barra de contacto' }), rf));
  const datos = (items || ['wa', 'web', 'dir']).map(i => i === 'wa' ? ['whatsapp', k.wa] : i === 'web' ? ['web', k.web] : i === 'dir' ? ['ubicacion', k.dir] : i === 'ig' ? ['instagram', k.ig] : i === 'fb' ? ['facebook', k.fb] : null).filter(d => d && d[1]);
  const n = datos.length; if (!n) return capas;
  const colW = W / n, fs = Math.min(h * 0.3, 30 * Math.min(W, H) / 1080 * 1.05);
  datos.forEach(([ic, txt], i) => {
    const t = rol(new fabric.IText(String(txt), { fontFamily: 'Montserrat', fontWeight: 600, fontSize: fs, originY: 'center', top: y + h / 2, gfName: 'Contacto ' + ICONOS[ic].n }), rt);
    if (t.width > colW - fs * 3) t.set('fontSize', fs * (colW - fs * 3) / t.width);
    const ico = icono(ic, fs * 1.35, rt);
    const total = fs * 1.35 + fs * 0.5 + t.width;
    const x0 = colW * i + (colW - total) / 2;
    ico.set({ left: x0 + fs * 0.67, top: y + h / 2 });
    t.set({ left: x0 + fs * 1.85 });
    capas.push(ico, t);
    if (i > 0) capas.push(rol(rect({ left: colW * i, top: y + h * 0.25, width: Math.max(1, fs * 0.06), height: h * 0.5, opacity: 0.5, gfName: 'Separador' }), rt));
  });
  return capas;
}

// ── Foto del producto recortada (IA) con caché ──
const cacheRecortes = new Map();
// La IA deja semitransparentes los envases claros (se ve el fondo a través):
// se endurece la transparencia y solo quedan suaves los bordes
function solidificar(c) {
  const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), px = d.data;
  for (let i = 3; i < px.length; i += 4) { const a = px[i]; px[i] = a < 24 ? 0 : a > 150 ? 255 : Math.round((a - 24) * 255 / 126); }
  g.putImageData(d, 0, 0); return c;
}
function recortarTransparente(lc, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(lc, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 14) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return c;
  const pad = Math.round(Math.max(w, h) * 0.01);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}
async function fotoProducto(p, i, n) {
  const url = fotoGrande(p.imagen);
  if (!url) return null;
  const base = await imagenDesdeURL(url);
  if (!base) return null;
  if (!recorteAuto) return base;
  try {
    const clave = url + '|v2';
    let durl = cacheRecortes.get(clave) || await DB.recorte(clave);
    if (!durl) {
      const seg = await cargarQuitaFondo();
      aviso(n > 1 ? `Recortando foto ${i + 1} de ${n}…` : 'Recortando la foto del producto…', 'loading');
      const c = lienzoDe(base.getElement(), 1200);
      const out = await seg(seg._tf.RawImage.fromCanvas(c));
      durl = recortarTransparente(solidificar((Array.isArray(out) ? out[0] : out).toCanvas()), c.width, c.height).toDataURL('image/png');
      DB.guardarRecorte(clave, durl).catch(() => {});
    }
    cacheRecortes.set(clave, durl);
    const im = await imagenDesdeURL(durl);
    if (im) { im.set({ gfSrcOrig: base.getSrc(), gfRecorte: true }); return im; }
  } catch (e) { console.warn('recorte', e); }
  return base;
}
// Producto apoyado en el piso de la caja, con sombra; si no está recortado,
// se muestra como foto con esquinas redondeadas y sombra.
function colocarProducto(img, x, y, w, h, o) {
  o = o || {};
  const capas = [];
  const k = Math.min(w / img.width, h / img.height);
  const pw = img.width * k, ph = img.height * k;
  img.set({ scaleX: k, scaleY: k, originX: 'center', originY: 'center', left: x + w / 2, top: (o.centrar ? y + h / 2 : y + h - ph / 2) });
  if (img.gfRecorte) {
    if (o.sombra !== false) capas.push(sombraPiso(x + w / 2, (o.centrar ? y + h / 2 + ph / 2 : y + h) - ph * 0.01, pw * 1.05, o.opSombra));
  } else {
    img.gfClip = { forma: 'redondeado', r: Math.round(Math.min(img.width, img.height) * 0.06) }; aplicarClip(img);
    img.set('shadow', new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: 40, offsetX: 0, offsetY: 18 }));
  }
  capas.push(img);
  return capas;
}
function faltaFoto(x, y, w, h, rc) {
  return rol(texto('(sin foto: subí una en Imágenes)', { left: x + w / 2, top: y + h / 2, width: w * 0.8, originY: 'center', fontSize: Math.max(16, w * 0.05), gfName: 'Aviso foto' }), rc || 'textoSec');
}

// ── Plantillas de estilo ──
// Cada estilo copia la composición de un post profesional de referencia.
// Trae sus colores sugeridos; si el usuario tocó un tema, se respeta el suyo.
const ESTILOS = [
  { id: 'heroe', n: 'Producto protagonista', d: 'Título grande, nombre en caja, productos con reflejo y hojas, botón al pie', ic: '◉', tema: 'verde' },
  { id: 'circulo', n: 'Círculo destacado', d: 'Producto en un círculo, puntos, sello 50% OFF y WhatsApp', ic: '◍', tema: 'rojo' },
  { id: 'tech', n: 'Ola de luz', d: 'Degradado con onda de luz, título enorme, sello estrella y barra de contacto', ic: '≋', tema: 'azul' },
  { id: 'flyer', n: 'Flyer diagonal', d: 'Bandas diagonales, sello redondo y producto sobre la banda', ic: '◩', tema: 'gris' },
  { id: 'catalogo', n: 'Catálogo de ofertas', d: 'Título enorme, cuadrícula con "desde" y precio, franja con dirección', ic: '▦', tema: 'rosa' },
  { id: 'arco', n: 'Tarjetas con arco', d: '1 a 3 productos en tarjetas con arco, corazón y precio', ic: '⌓', tema: 'durazno' },
  { id: 'pestana', n: 'Tarjetas con precio', d: '1 a 3 tarjetas con pestaña de color, producto grande y botón', ic: '◳', tema: 'morado' },
  { id: 'minimal', n: 'Catálogo minimalista', d: 'Blanco, elegante: producto grande y otros abajo', ic: '▭', tema: 'minimal' }
];
let temaManual = false;
function autoTextos(id) {
  const ps = elegidos, pm = Math.max(0, ...ps.map(p => p.pct || 0), pctPromo || 0);
  const p0 = ps[0], cat = p0 && p0.categoria ? p0.categoria.toUpperCase() : '';
  const def = {
    heroe: { kicker: 'ALTA - CALIDAD', titulo: cat || 'NUEVA COLECCIÓN', subtitulo: p0 ? p0.nombre : 'Nombre del producto' },
    circulo: { kicker: 'NUESTRA MEJOR', titulo: 'COLECCIÓN', subtitulo: p0 ? p0.nombre : 'Nombre del producto' },
    tech: { kicker: 'Solo aquí encontrás', titulo: 'CALIDAD', subtitulo: cat || 'PRODUCTOS' },
    flyer: { kicker: 'Exclusivo &', titulo: cat || 'PRODUCTO', subtitulo: 'CALIDAD' },
    catalogo: { kicker: marcaKit().nombre.toUpperCase() + ' PRESENTA', titulo: pm ? 'GRAN VENTA DE OFERTAS' : 'NUESTRA SELECCIÓN', subtitulo: pm ? `AHORRÁ HASTA |${pm}%| ESTE MES!` : 'CALIDAD Y ESTILO |PARA VOS|' },
    arco: { kicker: 'CATÁLOGO', titulo: marcaKit().nombre, subtitulo: 'Pedí por WhatsApp o en la página' },
    pestana: { kicker: '', titulo: '', subtitulo: '' },
    minimal: { kicker: 'CATÁLOGO', titulo: '', subtitulo: '' }
  }[id] || {};
  return {
    kicker: textosPl.kicker || def.kicker || '', titulo: textosPl.titulo || def.titulo || '', subtitulo: textosPl.subtitulo || def.subtitulo || '',
    sello: textosPl.sello || (pm ? `-${pm}%` : 'NUEVO'), boton: textosPl.boton || 'PEDÍ AHORA', pm
  };
}
const PROD_DEMO = { nombre: 'Nombre del producto', imagen: '', base: 1000, pct: 20, final: 800, categoria: 'Categoría' };

// ── Efectos: luz, reflejo, hojas, ondas ──
function hexRgb(h) { const m = String(h || '').match(/^#?([0-9a-f]{6})$/i); const n = m ? parseInt(m[1], 16) : 0xffffff; return [n >> 16, n >> 8 & 255, n & 255]; }
function pintarLuz(o) {
  const g = o.gfGlow, [r, gg, b] = hexRgb(tema()[g.rol]), R = o.radius;
  o.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: R, y1: R, r1: 0, x2: R, y2: R, r2: R },
    colorStops: [{ offset: 0, color: `rgba(${r},${gg},${b},${g.op})` }, { offset: 0.45, color: `rgba(${r},${gg},${b},${g.op * 0.55})` }, { offset: 1, color: `rgba(${r},${gg},${b},0)` }] }));
  o.dirty = true;
}
function luz(cx, cy, r, rc, op, sy) {
  const c = new fabric.Circle({ left: cx, top: cy, radius: r, originX: 'center', originY: 'center', scaleY: sy || 1, gfName: 'Luz', gfGlow: { rol: rc, op: op == null ? 0.3 : op } });
  pintarLuz(c); return c;
}
// Reflejo en el piso: copia de la foto dada vuelta y desvanecida
function reflejo(img, op) {
  const el = img._originalElement || img.getElement(); if (!el) return null;
  const w = el.naturalWidth || el.width, h = el.naturalHeight || el.height, rh = Math.max(2, Math.round(h * 0.38));
  const c = document.createElement('canvas'); c.width = w; c.height = rh;
  const g = c.getContext('2d');
  g.save(); g.translate(0, h); g.scale(1, -1); g.drawImage(el, 0, 0, w, h); g.restore();
  g.globalCompositeOperation = 'destination-in';
  const gr = g.createLinearGradient(0, 0, 0, rh); gr.addColorStop(0, `rgba(0,0,0,${op == null ? 0.32 : op})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, rh);
  const r = new fabric.Image(c, { scaleX: img.scaleX, scaleY: img.scaleY, originX: 'center', originY: 'top', left: img.left, top: img.top + img.getScaledHeight() / 2 + 2, gfName: 'Reflejo' });
  return r;
}
// Hoja con volumen: cuerpo del color del tema, mitad en sombra (pliegue), nervio central y nervaduras
function hoja(L, rc) {
  const w = L * 0.34;
  const cuerpo = rol(new fabric.Path(`M 0 0 C ${L * 0.28} ${-w} ${L * 0.78} ${-w * 0.92} ${L} 0 C ${L * 0.78} ${w * 0.92} ${L * 0.28} ${w} 0 0 Z`), rc);
  const sombra = new fabric.Path(`M 0 0 L ${L} 0 C ${L * 0.78} ${w * 0.92} ${L * 0.28} ${w} 0 0 Z`, { fill: 'rgba(0,0,0,0.22)' });
  const brillo = new fabric.Path(`M ${L * 0.08} ${-w * 0.08} C ${L * 0.3} ${-w * 0.75} ${L * 0.7} ${-w * 0.7} ${L * 0.92} ${-w * 0.06} Z`, { fill: 'rgba(255,255,255,0.16)' });
  let d = `M ${L * 0.02} 0 Q ${L * 0.5} ${-w * 0.06} ${L * 0.97} 0`;
  for (let i = 1; i <= 4; i++) { const t = i * 0.19, x = L * t, sp = w * 0.55 * Math.sin(t * Math.PI); d += ` M ${x} ${-1} Q ${x + L * 0.07} ${-sp * 0.5} ${x + L * 0.13} ${-sp} M ${x} 1 Q ${x + L * 0.07} ${sp * 0.5} ${x + L * 0.13} ${sp}`; }
  const nervio = new fabric.Path(d, { fill: '', stroke: 'rgba(255,255,255,0.42)', strokeWidth: Math.max(1, L * 0.018), strokeLineCap: 'round' });
  return new fabric.Group([cuerpo, sombra, brillo, nervio], { originX: 'left', originY: 'center' });
}
// Aceitunas / bayas: esfera con sombra propia y brillo
function bayas(cx, cy, r, rc, n) {
  const arr = [];
  [[0, 0, 1], [r * 1.55, r * 0.35, 0.86], [r * 0.7, -r * 1.2, 0.78]].slice(0, n || 3).forEach(([dx, dy, k]) => {
    const R = r * k;
    arr.push(rol(new fabric.Circle({ left: cx + dx, top: cy + dy, radius: R, originX: 'center', originY: 'center' }), rc));
    const sh = new fabric.Circle({ left: cx + dx, top: cy + dy, radius: R, originX: 'center', originY: 'center' });
    sh.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: R * 0.7, y1: R * 0.6, r1: 0, x2: R, y2: R, r2: R }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0.55)' }, { offset: 0.35, color: 'rgba(255,255,255,0)' }, { offset: 0.75, color: 'rgba(0,0,0,0.12)' }, { offset: 1, color: 'rgba(0,0,0,0.45)' }] }));
    arr.push(sh);
  });
  return new fabric.Group(arr, { gfName: 'Aceitunas', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: 12, offsetY: 6 }) });
}
// Viñeta: oscurece suavemente las orillas, como una foto de estudio
function vineta(op) {
  const r = Math.hypot(W, H) / 2;
  const v = new fabric.Rect({ left: 0, top: 0, width: W, height: H, selectable: true, gfName: 'Viñeta' });
  v.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: W / 2, y1: H * 0.45, r1: 0, x2: W / 2, y2: H * 0.45, r2: r }, colorStops: [{ offset: 0.5, color: 'rgba(0,0,0,0)' }, { offset: 1, color: `rgba(0,0,0,${op == null ? 0.3 : op})` }] }));
  return v;
}
// Sombra de contacto: la franja oscura y nítida justo donde el producto toca el piso
function sombraContacto(cx, cy, ancho, op) {
  const r = ancho / 2;
  const c = new fabric.Circle({ left: cx, top: cy, radius: r, originX: 'center', originY: 'center', scaleY: 0.07, gfName: 'Sombra de contacto' });
  c.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: r, y1: r, r1: 0, x2: r, y2: r, r2: r }, colorStops: [{ offset: 0, color: `rgba(0,0,0,${op == null ? 0.6 : op})` }, { offset: 0.6, color: `rgba(0,0,0,${(op == null ? 0.6 : op) * 0.4})` }, { offset: 1, color: 'rgba(0,0,0,0)' }] }));
  return c;
}
const sombraTexto = (op, b) => new fabric.Shadow({ color: `rgba(0,0,0,${op == null ? 0.22 : op})`, blur: b || 14, offsetY: 4 });
// Rama con hojas alternadas (tam = largo de la rama)
function rama(x, y, tam, ang, rc1, rc2, op, espejo) {
  const arr = [rol(new fabric.Path(`M 0 0 Q ${tam * 0.5} ${-tam * 0.12} ${tam} ${-tam * 0.04}`, { fill: '', strokeWidth: Math.max(2, tam * 0.02), strokeLineCap: 'round' }), null, rc1)];
  for (let i = 0; i < 6; i++) {
    const t = 0.12 + i * 0.15, L = tam * (0.34 - i * 0.035), lado = i % 2 ? 1 : -1;
    const h = hoja(L, i % 3 === 1 ? rc2 : rc1);
    h.set({ left: tam * t, top: -tam * 0.12 * Math.sin(t * Math.PI) * 0.9, angle: lado * (38 - i * 3) });
    arr.push(h);
  }
  const g = new fabric.Group(arr, { left: x, top: y, originX: espejo ? 'right' : 'left', originY: 'bottom', flipX: !!espejo, angle: espejo ? -ang : ang, opacity: op == null ? 1 : op, gfName: 'Hojas', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.3)', blur: Math.max(6, tam * 0.04), offsetX: espejo ? -4 : 4, offsetY: 6 }) });
  return g;
}
// Piedras apiladas (accesorio de foto de producto)
function piedras(cx, piso, ancho) {
  const mk = (y, rx, ry, dx) => { const e = new fabric.Ellipse({ left: cx + dx, top: y, rx, ry, originX: 'center', originY: 'center' }); e.set('fill', new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: 0, y2: ry * 2 }, colorStops: [{ offset: 0, color: '#6b6b6b' }, { offset: 0.45, color: '#2c2c2c' }, { offset: 1, color: '#0d0d0d' }] })); return e; };
  const a = mk(piso - ancho * 0.13, ancho / 2, ancho * 0.15, 0), b = mk(piso - ancho * 0.4, ancho * 0.38, ancho * 0.13, ancho * 0.04);
  const brillo = (e) => { const rx = e.rx * 0.6, ry = e.ry * 0.45, h = new fabric.Ellipse({ left: e.left - e.rx * 0.15, top: e.top - e.ry * 0.38, rx, ry, originX: 'center', originY: 'center' }); h.set('fill', new fabric.Gradient({ type: 'radial', gradientUnits: 'pixels', coords: { x1: rx, y1: ry, r1: 0, x2: rx, y2: ry, r2: rx }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0.42)' }, { offset: 1, color: 'rgba(255,255,255,0)' }] })); return h; };
  return new fabric.Group([sombraContacto(cx, piso, ancho * 1.05, 0.7), a, brillo(a), b, brillo(b)], { gfName: 'Piedras', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.35)', blur: 14, offsetY: 6 }) });
}
function rayoLuz(d, ancho, op) {
  return rol(new fabric.Path(d, { fill: '', strokeWidth: ancho, strokeLineCap: 'round', opacity: op == null ? 0.85 : op, gfName: 'Rayo de luz', shadow: new fabric.Shadow({ color: 'rgba(255,255,255,0.9)', blur: 22 }) }), null, 'acento2');
}
// Productos agrupados (1 a 3) apoyados en el piso y + h
function grupo(fotos, x, y, w, h, o) {
  o = o || {};
  const fs = fotos.filter(Boolean), capas = [];
  if (!fs.length) return [faltaFoto(x, y, w, h, o.rcAviso)];
  const rel = [1, 0.8, 0.72].slice(0, fs.length);
  const orden = fs.length === 3 ? [1, 0, 2] : fs.length === 2 ? [0, 1] : [0];
  const anchos = fs.map((im, i) => im.width * h * rel[i] / im.height);
  const sol = o.solape != null ? o.solape : 0.1;
  let total = 0; orden.forEach((ix, j) => { total += anchos[ix] * (j === orden.length - 1 ? 1 : 1 - sol); });
  const k = Math.min(1, w / total);
  let cx = x + (w - total * k) / 2;
  const pos = [];
  orden.forEach((ix, j) => { const ancho = anchos[ix] * k; pos[ix] = cx + ancho / 2; cx += ancho * (j === orden.length - 1 ? 1 : 1 - sol); });
  const piso = y + h;
  if (o.sombra !== false) capas.push(sombraPiso(x + w / 2, piso - 2, Math.min(w * 1.05, total * k * 1.15), o.opSombra));
  const refl = [], imgs = [], contacto = [];
  fs.forEach((im, i) => {
    const alto = h * rel[i] * k, esc = alto / im.height;
    im.set({ scaleX: esc, scaleY: esc, originX: 'center', originY: 'center', left: pos[i], top: piso - alto / 2, gfName: 'Foto producto ' + (i + 1) });
    if (!im.gfRecorte) { im.gfClip = { forma: 'redondeado', r: Math.round(Math.min(im.width, im.height) * 0.05) }; aplicarClip(im); im.set('shadow', new fabric.Shadow({ color: 'rgba(0,0,0,0.3)', blur: 30, offsetY: 14 })); }
    else { if (o.reflejo) { const r = reflejo(im, o.opReflejo); if (r) refl.push(r); } contacto.push(sombraContacto(pos[i], piso - 1, im.width * esc * 0.86, o.opContacto)); }
    imgs[i] = im;
  });
  capas.push(...contacto, ...refl, ...imgs);
  return capas;
}
// Varias palabras en una línea con colores distintos ("NUESTRA" blanco + "MEJOR" amarillo)
function linea(partes, x, y, alinear, base) {
  const objs = partes.filter(p => p[0]).map(([t, r, op]) => rol(new fabric.IText(String(t).replace(/ /g, '\u00A0'), Object.assign({ fontFamily: 'Montserrat', fontWeight: 700, fontSize: 40, top: y, originX: 'left' }, base || {}, op || {}, { gfName: 'Texto: ' + String(t).trim().slice(0, 20) })), r));
  objs.forEach(o => o.initDimensions());
  const max = Math.max(...objs.map(o => o.fontSize));
  const total = objs.reduce((a, o) => a + o.width, 0);
  let cx = alinear === 'center' ? x - total / 2 : alinear === 'right' ? x - total : x;
  objs.forEach(o => { o.set({ left: cx, top: y + (max - o.fontSize) * 0.8 }); cx += o.width; });
  return objs;
}
// Reparte n tarjetas de proporción alto/ancho = ratio dentro de un área; devuelve tamaño y posiciones
function rejilla(n, ax, ay, aw, ah, ratio, gx, gy, cols, maxW) {
  const filas = Math.ceil(n / cols);
  let cw = Math.min((aw - gx * (cols - 1)) / cols, maxW || 1e9), ch = cw * ratio;
  const chMax = (ah - gy * (filas - 1)) / filas;
  if (ch > chMax) { ch = chMax; cw = ch / ratio; }
  const y0 = ay + (ah - (ch * filas + gy * (filas - 1))) / 2, pos = [];
  for (let i = 0; i < n; i++) {
    const f = Math.floor(i / cols), enFila = Math.min(cols, n - f * cols), c = i % cols;
    const x0 = ax + (aw - (cw * enFila + gx * (enFila - 1))) / 2;
    pos.push([x0 + c * (cw + gx), y0 + f * (ch + gy)]);
  }
  return { cw, ch, pos };
}
function parrafo(t, x, y, w, fs, rc, alinear, op) {
  return rol(texto(t, Object.assign({ left: x, top: y, width: w, originX: alinear === 'right' ? 'right' : alinear === 'center' ? 'center' : 'left', textAlign: alinear || 'left', fontFamily: 'Montserrat', fontSize: fs, lineHeight: 1.25 }, op || {})), rc);
}
const NATURALES = ['verde', 'durazno', 'rosa', 'turquesa', 'gris'];

async function construirEstilo(id) {
  const capas = [], add = (...o) => o.flat().forEach(x => x && capas.push(x));
  const s = Math.min(W, H) / 1080, vert = H / W > 1.15, horiz = W / H > 1.4;
  const X = f => W * f, Y = f => H * f;
  const tx = autoTextos(id), k = marcaKit();
  const prods = (elegidos.length ? elegidos : [PROD_DEMO]).map(p => {
    const q = Object.assign({}, p);
    if (pctPromo != null && q.base) { q.pct = pctPromo; q.final = Math.round(q.base * (1 - pctPromo / 100)); }
    return q;
  });
  const max = { heroe: 3, circulo: 1, tech: 3, flyer: 2, catalogo: 9, arco: 3, pestana: 3, minimal: 5 }[id] || 1;
  const lista = prods.slice(0, max);
  const fotos = [];
  for (let i = 0; i < lista.length; i++) fotos.push(lista[i].imagen ? await fotoProducto(lista[i], i, lista.length) : null);
  const T = (t, o, r) => rol(texto(t, Object.assign({ fontFamily: 'Montserrat' }, o)), r);
  const p = lista[0], f0 = fotos[0];
  const precioTxt = q => fmtL(q.final || q.base);
  const selloTxt = tx.sello.replace(/^-(\d+)%$/, '$1%\nOFF');

  // ── 1. Producto protagonista (cosméticos naturales) ──
  if (id === 'heroe') {
    add(rolGrad(fondo(), 'bg1', 'bg2', 90));
    add(luz(X(0.5), Y(0.52), Math.max(W, H) * 0.6, 'acento2', 0.32), vineta(0.34));
    add(await logoObj(X(0.045), Y(0.04), X(0.2), Y(0.05), 'texto', 'izq'));
    const colX = horiz ? X(0.27) : X(0.5), colW = horiz ? X(0.46) : X(0.86);
    let y = horiz ? Y(0.17) : Y(0.075);
    if (tx.kicker) { const t = T(tx.kicker, { left: colX, width: colW, top: y, fontWeight: 600, charSpacing: 380, fontSize: 30 * s, gfName: 'Frase chica' }, 'texto'); add(t); y += t.height + 2 * s; }
    const tt = ajustarTexto(T(tx.titulo, { left: colX, width: colW, top: y, fontWeight: 800, fontSize: 128 * s, lineHeight: 0.92, charSpacing: 20, gfName: 'Título' }, 'texto'), colW, 1); tt.set('shadow', sombraTexto(0.28, 18)); add(tt); y += tt.height + 8 * s;
    if (tx.subtitulo) {
      const st = rol(new fabric.IText(tx.subtitulo.toUpperCase(), { fontFamily: 'Montserrat', fontWeight: 700, fontSize: 46 * s, originX: 'center', left: colX, top: y + 8 * s, gfName: 'Subtítulo' }), 'sobreAcento');
      const capW = horiz ? colW * 0.9 : X(0.72); st.initDimensions(); if (st.width > capW) { st.set('fontSize', st.fontSize * capW / st.width); st.initDimensions(); }
      const bh = st.fontSize * 1.18 + 16 * s;
      add(rol(rect({ left: colX, top: y, originX: 'center', width: st.getScaledWidth() + 44 * s, height: bh, gfName: 'Caja subtítulo', shadow: sombraTexto(0.2, 16) }), 'acento'), st);
      y += bh;
    }
    if (!horiz) {
      add(linea([p.pct > 0 ? ['Antes ' + fmtL(p.base), 'textoSec', { fontWeight: 500, fontSize: 24 * s, linethrough: true }] : ['', ''], [p.pct > 0 ? '    ' : '', 'texto', { fontSize: 24 * s }], ['AHORA ', 'texto', { fontWeight: 600, fontSize: 26 * s }], [precioTxt(p), 'texto', { fontWeight: 800, fontSize: 40 * s }]], colX, y + 14 * s, 'center'));
      y += 62 * s;
    }
    let px, py, pw, ph;
    if (horiz) { px = X(0.52); py = Y(0.08); pw = X(0.44); ph = Y(0.72); }
    else { px = vert ? X(0.04) : X(0.14); py = y + Y(0.02); pw = vert ? X(0.92) : X(0.72); ph = Y(vert ? 0.8 : 0.875) - py; }
    const natural = !horiz && NATURALES.includes(temaId);
    if (!horiz) { const pz = new fabric.Rect({ left: 0, top: py + ph - Y(0.015), width: W, height: H - (py + ph) + Y(0.015), gfName: 'Superficie' }); pz.set('fill', new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: 0, y2: pz.height }, colorStops: [{ offset: 0, color: 'rgba(0,0,0,0)' }, { offset: 0.08, color: 'rgba(0,0,0,0.1)' }, { offset: 1, color: 'rgba(0,0,0,0.04)' }] })); add(pz); }
    if (natural) add(rama(X(0.36), py + ph + 2 * s, X(0.32), -16, 'fuerte2', 'fuerte', 1, true), rama(X(0.3), py + ph + 8 * s, X(0.2), -4, 'acento2', 'fuerte2', 0.95, true), rama(X(0.68), py + ph + 6 * s, X(0.27), -18, 'fuerte2', 'fuerte', 1), rama(X(0.74), py + ph + 10 * s, X(0.17), -2, 'acento2', 'fuerte2', 0.95));
    add(grupo(fotos, px, py, pw, ph, { reflejo: true, opReflejo: 0.42, rcAviso: 'textoSec', solape: vert ? 0.2 : 0.1 }));
    if (natural) add(piedras(X(0.25), py + ph + 2 * s, X(0.1)), bayas(X(0.11), py + ph - 16 * s, 21 * s, 'acento2'), bayas(X(0.86), py + ph - 12 * s, 16 * s, 'acento2', 2));
    if (horiz) {
      add(precioBloque(p, colX, y + Y(0.05), 70 * s, 'texto', 'textoSec', 'center'));
      if (p.pct > 0) add(sello(tx.sello, px + pw * 0.06, Y(0.22), 80 * s, 'acento', 'sobreAcento'));
      add(boton(tx.boton, colX, Y(0.8), 58 * s, 'acento', 'sobreAcento'));
      add(T(`${k.web}  ·  WhatsApp ${k.wa}`, { left: colX, width: colW, top: Y(0.88), fontWeight: 500, fontSize: 22 * s, gfName: 'Contacto' }, 'texto'));
      return capas;
    }
    if (p.pct > 0) add(sello(tx.sello, X(0.86), py + ph * 0.16, 64 * s, 'acento', 'sobreAcento'));
    const yb = Y(0.935);
    add(T(k.web, { left: X(0.045), top: yb - 13 * s, originX: 'left', textAlign: 'left', width: X(0.33), fontWeight: 500, fontSize: 23 * s, gfName: 'Página web' }, 'texto'));
    add(boton(tx.boton, X(0.5), yb, 56 * s, 'acento', 'sobreAcento'));
    add(T('WhatsApp ' + k.wa, { left: X(0.955), top: yb - 13 * s, originX: 'right', textAlign: 'right', width: X(0.33), fontWeight: 500, fontSize: 23 * s, gfName: 'WhatsApp' }, 'texto'));
    return capas;
  }

  // ── 2. Círculo destacado (reloj rojo) ──
  if (id === 'circulo') {
    add(rolGrad(fondo(), 'bg1', 'bg2', 120), vineta(0.3));
    const cx = horiz ? X(0.66) : X(0.52), cy = horiz ? Y(0.52) : Y(vert ? 0.5 : 0.52), R = Math.min(W, H) * (horiz ? 0.44 : 0.41);
    const circ = rolGrad(new fabric.Circle({ left: cx, top: cy, radius: R, originX: 'center', originY: 'center', gfName: 'Círculo', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.28)', blur: 60, offsetX: 18, offsetY: 24 }) }), 'bg1', 'bg2', 45);
    const bordeLuz = new fabric.Circle({ left: cx, top: cy, radius: R, originX: 'center', originY: 'center', fill: '', strokeWidth: Math.max(2, 3 * s), gfName: 'Borde de luz' });
    bordeLuz.set('stroke', new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: R * 2, y2: R * 2 }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0.35)' }, { offset: 0.5, color: 'rgba(255,255,255,0)' }, { offset: 1, color: 'rgba(0,0,0,0.12)' }] }));
    add(circ, luz(cx - R * 0.35, cy - R * 0.4, R * 0.9, 'texto', 0.1), bordeLuz);
    add(puntos(X(0.05), cy - R * 0.05, 4, 6, 27 * s, 6 * s, 'texto', 0.95), puntos(X(0.88), cy - R * 0.62, 5, 3, 27 * s, 6 * s, 'texto', 0.95));
    add(triangulitos([[X(0.64), Y(0.025), 20], [X(0.08), Y(0.33), -25], [X(0.86), Y(0.47), 40], [X(0.21), Y(0.78), 70], [X(0.76), Y(0.14), -30]], 34 * s, 'texto', 0.55));
    add(await logoObj(X(0.6), Y(0.085), X(0.34), Y(0.05), 'texto', 'der'));
    const fs = 54 * s, xt = X(0.065);
    add(linea([[tx.kicker.replace(/\s*\S+$/, '') + ' ', 'texto'], [(tx.kicker.match(/\S+$/) || [''])[0], 'oscuro']], xt, Y(0.065), 'left', { fontSize: fs, fontWeight: 600 }));
    add(linea([[tx.titulo, 'texto']], xt, Y(0.065) + fs * 1.12, 'left', { fontSize: fs, fontWeight: 600 }));
    if (f0) add(grupo([f0], cx - R * 0.72, cy - R * 0.7, R * 1.44, R * 1.42, { opSombra: 0.8 })); else add(faltaFoto(cx - R, cy - R, R * 2, R * 2, 'texto'));
    add(sello(selloTxt, cx + R * 0.88, cy + R * 0.62, 70 * s, 'oscuro', 'sobreOscuro', 8));
    const yb = Y(0.885);
    add(circulo(X(0.1), yb, 40 * s, 'tarjeta'), icono('whatsapp', 44 * s, 'bg2').set({ left: X(0.1), top: yb }));
    add(T('ESCRIBINOS AL', { left: X(0.165), top: yb - 30 * s, originX: 'left', textAlign: 'left', width: X(0.3), fontWeight: 600, fontSize: 15 * s, charSpacing: 100, gfName: 'Texto WhatsApp' }, 'texto'));
    add(rol(new fabric.IText(k.wa, { left: X(0.165), top: yb - 10 * s, fontFamily: 'Montserrat', fontWeight: 600, fontSize: 34 * s, gfName: 'Número WhatsApp' }), 'texto'));
    const nm = T(p.nombre.toUpperCase(), { left: X(0.94), top: yb - 34 * s, originX: 'right', textAlign: 'right', width: X(0.48), fontWeight: 800, fontSize: 26 * s, gfName: 'Nombre' }, 'texto');
    ajustarTexto(nm, X(0.48), 1); add(nm);
    add(linea([['AHORA ', 'texto'], [precioTxt(p), 'acento']], X(0.94), yb + 2 * s, 'right', { fontSize: 32 * s, fontWeight: 800 }));
    if (p.pct > 0) add(T('Antes ' + fmtL(p.base), { left: X(0.94), top: yb + 40 * s, originX: 'right', textAlign: 'right', width: X(0.4), fontWeight: 500, fontSize: 18 * s, linethrough: true, gfName: 'Precio antes' }, 'textoSec'));
    return capas;
  }

  // ── 3. Ola de luz (tecnología azul) ──
  if (id === 'tech') {
    add(rolGrad(fondo(), 'bg2', 'bg1', 25), vineta(0.28));
    add(luz(X(0.64), Y(0.42), Math.max(W, H) * 0.58, 'acento', 0.5));
    add(rayoLuz(`M ${X(-0.02)} ${Y(0.56)} C ${X(0.2)} ${Y(0.5)}, ${X(0.45)} ${Y(0.47)}, ${X(0.7)} ${Y(0.49)}`, 3 * s, 0.9));
    add(rayoLuz(`M ${X(-0.02)} ${Y(0.6)} C ${X(0.18)} ${Y(0.55)}, ${X(0.4)} ${Y(0.53)}, ${X(0.62)} ${Y(0.55)}`, 2 * s, 0.6));
    const ola1 = new fabric.Path(`M 0 ${Y(0.6)} C ${X(0.3)} ${Y(0.54)}, ${X(0.6)} ${Y(0.64)}, ${X(1)} ${Y(0.46)} L ${X(1)} ${Y(0.64)} C ${X(0.66)} ${Y(0.8)}, ${X(0.32)} ${Y(0.7)}, 0 ${Y(0.86)} Z`, { gfName: 'Onda de luz' });
    add(rolGrad(ola1, 'acento2', 'acento', 20).set({ opacity: 0.97, shadow: new fabric.Shadow({ color: 'rgba(255,255,255,0.6)', blur: 30 }) }));
    const ola2 = new fabric.Path(`M 0 ${Y(0.86)} C ${X(0.32)} ${Y(0.7)}, ${X(0.66)} ${Y(0.8)}, ${X(1)} ${Y(0.64)} L ${X(1)} ${Y(0.86)} L 0 ${Y(0.86)} Z`, { gfName: 'Onda inferior' });
    add(rolGrad(ola2, 'fuerte2', 'bg1', 0).set({ opacity: 0.85 }));
    const nombreMarca = rol(new fabric.IText(k.nombre.toUpperCase(), { left: X(0.1), top: Y(0.1), fontFamily: 'Montserrat', fontWeight: 800, fontSize: 64 * s, gfName: 'Marca' }), 'texto');
    if (nombreMarca.width > X(0.4)) nombreMarca.set('fontSize', nombreMarca.fontSize * X(0.4) / nombreMarca.width);
    if (k.logo) add(await logoObj(X(0.1), Y(0.08), X(0.3), Y(0.09), 'texto', 'izq')); else add(nombreMarca);
    add(rol(new fabric.IText('NUEVA COLECCIÓN', { left: X(0.1) + 2 * s, top: Y(0.1) + nombreMarca.fontSize * 1.05, fontFamily: 'Montserrat', fontWeight: 500, fontSize: 28 * s, gfName: 'Frase marca' }), 'texto'));
    const cX = X(horiz ? 0.74 : 0.7), cW = X(horiz ? 0.44 : 0.52);
    let y = Y(horiz ? 0.12 : 0.165);
    const l1 = T(tx.kicker, { left: cX, width: cW, top: y, fontWeight: 500, fontSize: 38 * s, gfName: 'Frase chica' }, 'texto'); add(l1); y += l1.height;
    const l2 = ajustarTexto(T(tx.titulo, { left: cX, width: cW, top: y, fontWeight: 800, fontSize: 108 * s, lineHeight: 0.95, gfName: 'Título' }, 'acento'), cW, 1); l2.set('shadow', sombraTexto(0.3, 18)); add(l2); y += l2.height - 4 * s;
    const l3 = ajustarTexto(T(tx.subtitulo, { left: cX, width: cW, top: y, fontWeight: 800, fontSize: 76 * s, lineHeight: 0.95, gfName: 'Subtítulo' }, 'acento'), cW, 1); add(l3); y += l3.height + 2 * s;
    add(T('al mejor precio para vos', { left: cX, width: cW, top: y, fontWeight: 500, fontSize: 34 * s, gfName: 'Frase final' }, 'texto'));
    add(luz(X(horiz ? 0.27 : 0.36), Y(horiz ? 0.75 : 0.8), X(0.36), 'tarjeta', 0.7, 0.2));
    add(grupo(fotos, X(0.02), Y(horiz ? 0.28 : 0.41), X(horiz ? 0.5 : 0.68), Y(horiz ? 0.47 : 0.42), { opSombra: 0.7, solape: 0.26, rcAviso: 'texto' }));
    const bx = X(horiz ? 0.6 : 0.8), by = Y(horiz ? 0.62 : 0.7), br = 132 * s;
    add(rol(new fabric.Polygon(estrellaPts(12, br, br * 0.86), { left: bx, top: by, originX: 'center', originY: 'center', gfName: 'Sello estrella' }), 'oscuro'));
    add(T(p.pct > 0 ? `Llevalo hoy\ncon ${p.pct}% menos` : 'Llevalo hoy\npor solo', { left: bx, top: by - 74 * s, width: br * 1.75, fontWeight: 600, fontSize: 24 * s, lineHeight: 1.05, gfName: 'Texto sello' }, 'acento'));
    const pr = T(precioTxt(p), { left: bx, top: by - 8 * s, width: br * 1.6, fontWeight: 800, fontSize: 42 * s, gfName: 'Precio' }, 'texto'); ajustarTexto(pr, br * 1.55, 1); add(pr);
    if (p.pct > 0) add(T('Antes ' + fmtL(p.base), { left: bx, top: by + 42 * s, width: br * 1.5, fontWeight: 500, fontSize: 19 * s, linethrough: true, gfName: 'Precio antes' }, 'textoSec'));
    add(barraContacto(Y(0.86), Y(0.08), 'oscuro', 'sobreOscuro', ['wa', 'web', k.dir ? 'dir' : 'ig']));
    add(rolGrad(rect({ left: 0, top: Y(0.94), width: W, height: Y(0.06), gfName: 'Franja de luz' }), 'acento2', 'acento', 0));
    return capas;
  }

  // ── 4. Flyer diagonal (crema verde) ──
  if (id === 'flyer') {
    add(rolGrad(fondo(), 'bg2', 'bg1', 0), luz(X(0.75), Y(0.42), X(0.4), 'tarjeta', 0.2));
    add(rolGrad(new fabric.Polygon([{ x: X(0.64), y: 0 }, { x: W, y: 0 }, { x: W, y: Y(0.22) }], { gfName: 'Esquina', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.25)', blur: 30, offsetX: -6, offsetY: 10 }) }), 'fuerte', 'oscuro', 45));
    add(rol(new fabric.Polygon([{ x: X(0.79), y: 0 }, { x: W, y: 0 }, { x: W, y: Y(0.125) }], { opacity: 0.16, gfName: 'Esquina clara' }), 'tarjeta'));
    add(rol(new fabric.Path(`M ${X(0.71)} 0 L ${W} ${Y(0.175)}`, { fill: '', strokeWidth: 3 * s, opacity: 0.85, gfName: 'Línea' }), null, 'tarjeta'));
    [0.8, 0.855, 0.91].forEach(fx => add(rol(new fabric.Circle({ left: X(fx), top: Y(0.045), radius: 12 * s, originX: 'center', originY: 'center', strokeWidth: 4 * s, gfName: 'Círculo' }), 'tarjeta', 'oscuro')));
    add(rolGrad(new fabric.Polygon([{ x: 0, y: Y(0.32) }, { x: W, y: Y(0.9) }, { x: W, y: H }, { x: 0, y: H }], { gfName: 'Banda grande', shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.22)', blur: 30, offsetY: -8 }) }), 'fuerte', 'oscuro', 90));
    add(rol(new fabric.Polygon([{ x: 0, y: Y(0.52) }, { x: X(0.92), y: H }, { x: 0, y: H }], { opacity: 0.13, gfName: 'Banda clara' }), 'tarjeta'));
    add(rol(new fabric.Path(`M 0 ${Y(0.6)} L ${X(0.78)} ${H}`, { fill: '', strokeWidth: 3 * s, opacity: 0.85, gfName: 'Línea' }), null, 'tarjeta'));
    add(puntos(X(0.25), Y(0.1), 4, 3, 20 * s, 3.8 * s, 'sobreTarjeta', 0.3), puntos(X(0.05), Y(0.56), 4, 4, 20 * s, 3.8 * s, 'tarjeta', 0.7), puntos(X(0.36), Y(0.68), 4, 3, 20 * s, 3.8 * s, 'tarjeta', 0.6), puntos(X(0.82), Y(0.64), 4, 4, 20 * s, 3.8 * s, 'fuerte', 0.7));
    add(await logoObj(X(0.06), Y(0.035), X(0.26), Y(0.045), 'sobreTarjeta', 'izq'));
    const bx = X(0.93);
    const l1 = linea([[tx.kicker + ' ', 'sobreTarjeta', { fontWeight: 500, fontSize: 28 * s }], [tx.subtitulo, 'fuerte2', { fontWeight: 800, fontSize: 44 * s }]], bx, Y(0.185), 'right');
    add(l1);
    const t = T(tx.titulo, { left: bx, top: Y(0.185) + 46 * s, originX: 'right', textAlign: 'right', width: X(0.6), fontWeight: 800, fontSize: 82 * s, lineHeight: 0.95, gfName: 'Título' }, 'fuerte');
    ajustarTexto(t, X(0.6), 1); add(t);
    const d = parrafo(p.nombre + (p.categoria ? ' · ' + p.categoria : ''), bx, t.top + t.height + 10 * s, X(0.5), 19 * s, 'sobreTarjeta', 'right', { opacity: 0.8, gfName: 'Descripción' });
    add(d);
    add(precioBloque(p, bx, d.top + d.height + 18 * s, 54 * s, 'fuerte', 'sobreTarjeta', 'right'));
    const sx = X(0.24), sy = Y(0.31), sr = 64 * s;
    add(rol(new fabric.Circle({ left: sx, top: sy, radius: sr, originX: 'center', originY: 'center', gfName: 'Sello redondo' }), 'fuerte'));
    add(rol(new fabric.Circle({ left: sx, top: sy, radius: sr * 0.86, originX: 'center', originY: 'center', fill: 'transparent', strokeWidth: 2.5 * s, gfName: 'Aro sello' }), null, 'tarjeta'));
    add(T(selloTxt, { left: sx, top: sy, originY: 'center', width: sr * 1.6, fontWeight: 700, fontSize: 28 * s, lineHeight: 1, gfName: 'Texto sello' }, 'tarjeta'));
    add(grupo(fotos, X(0.2), Y(0.4), X(0.58), Y(0.5), { reflejo: false, opSombra: 0.7, solape: 0.15 }));
    const yb = Y(0.95);
    add(circulo(X(0.07), yb, 20 * s, 'tarjeta'), icono('whatsapp', 22 * s, 'fuerte').set({ left: X(0.07), top: yb }));
    add(T('Pedidos por WhatsApp', { left: X(0.11), top: yb - 22 * s, originX: 'left', textAlign: 'left', width: X(0.4), fontWeight: 500, fontSize: 14 * s, gfName: 'Texto WhatsApp' }, 'tarjeta'));
    add(rol(new fabric.IText(k.wa, { left: X(0.11), top: yb - 4 * s, fontFamily: 'Montserrat', fontWeight: 700, fontSize: 20 * s, gfName: 'Número WhatsApp' }), 'tarjeta'));
    add(T(k.web, { left: X(0.94), top: yb - 10 * s, originX: 'right', textAlign: 'right', width: X(0.45), fontWeight: 600, fontSize: 19 * s, gfName: 'Página web' }, 'tarjeta'));
    return capas;
  }

  // ── 5. Catálogo de ofertas (San Valentín joyería) ──
  if (id === 'catalogo') {
    add(rol(fondo(), 'tarjeta'));
    let y = Y(0.03);
    add(T(tx.kicker, { top: y, fontWeight: 600, charSpacing: 260, fontSize: 21 * s, gfName: 'Frase chica' }, 'sobreTarjeta').set({ opacity: 0.75 })); y += 30 * s;
    const tt = ajustarTexto(T(tx.titulo, { top: y, fontWeight: 900, fontSize: 104 * s, lineHeight: 0.95, gfName: 'Título' }, 'fuerte'), X(0.94), 1); add(tt); y += tt.height + 2 * s;
    const sp = tx.subtitulo.split('|');
    add(linea([[sp[0], 'sobreTarjeta'], [sp[1] || '', 'fuerte'], [sp[2] || '', 'sobreTarjeta']], X(0.5), y, 'center', { fontSize: 38 * s, fontWeight: 800 })); y += 38 * s * 1.25 + Y(0.02);
    const pie = Y(horiz ? 0.17 : 0.15), n = lista.length;
    const cols = vert ? (n <= 4 ? Math.min(n, 2) : 2) : (n <= 2 ? n : n === 4 ? (horiz ? 4 : 2) : 3), filas = Math.ceil(n / cols);
    const gx = X(0.025), mx = X(0.035), gy = Y(0.02);
    const cw = (W - mx * 2 - gx * (cols - 1)) / cols, ch = (H - pie - y - gy * filas) / filas;
    for (let i = 0; i < n; i++) {
      const q = lista[i], c = i % cols, f = Math.floor(i / cols), x = mx + c * (cw + gx), yy = y + f * (ch + gy);
      add(rol(rect({ left: x, top: yy, width: cw, height: ch, opacity: 0.75, gfName: 'Celda ' + (i + 1) }), 'neutro'));
      const fs = Math.min(cw / 330, ch / 230);
      const tw = cw * 0.46;
      const nm = T(q.nombre.toUpperCase().replace(/\/(?=\S)/g, '/ '), { left: x + cw * 0.06, top: yy + ch * 0.12, originX: 'left', textAlign: 'left', width: tw, fontWeight: 700, fontSize: 21 * fs, lineHeight: 1.1, gfName: 'Nombre ' + (i + 1) }, 'sobreTarjeta');
      ajustarTexto(nm, tw, 3); add(nm);
      add(rol(new fabric.IText(q.pct ? 'AHORA SOLO' : 'DESDE', { left: x + cw * 0.06, top: nm.top + nm.height + 14 * fs, fontFamily: 'Montserrat', fontWeight: 600, fontSize: 14 * fs, charSpacing: 80, gfName: 'Etiqueta ' + (i + 1) }), 'fuerte'));
      const pr = rol(new fabric.IText(precioTxt(q), { left: x + cw * 0.06, top: nm.top + nm.height + 32 * fs, fontFamily: 'Montserrat', fontWeight: 800, fontSize: 40 * fs, gfName: 'Precio ' + (i + 1) }), 'fuerte');
      if (pr.width > tw) pr.set('fontSize', pr.fontSize * tw / pr.width);
      add(pr);
      if (q.pct > 0) add(rol(new fabric.IText('Antes ' + fmtL(q.base), { left: x + cw * 0.06, top: pr.top + pr.fontSize * 1.15, fontFamily: 'Montserrat', fontWeight: 500, fontSize: 13 * fs, linethrough: true, gfName: 'Antes ' + (i + 1) }), 'sobreTarjeta').set({ opacity: 0.6 }));
      add(grupo([fotos[i]], x + cw * 0.5, yy + ch * 0.08, cw * 0.46, ch * 0.84, { opSombra: 0.45 }));
    }
    const yb = H - pie, bx = X(horiz ? 0.38 : 0.36);
    add(rol(new fabric.Polygon([{ x: bx + pie * 0.35, y: yb + pie * 0.1 }, { x: W, y: yb + pie * 0.1 }, { x: W, y: H - pie * 0.06 }, { x: bx, y: H - pie * 0.06 }], { gfName: 'Franja dirección' }), 'contraste'));
    add(circulo(X(0.07), yb + pie / 2, pie * 0.28, 'oscuro'), icono('estrella', pie * 0.3, 'tarjeta').set({ left: X(0.07), top: yb + pie / 2 }));
    add(await logoObj(X(0.07) + pie * 0.36, yb + pie * 0.32, bx - X(0.1) - pie * 0.36, pie * 0.36, 'sobreTarjeta', 'izq'));
    const cxb = bx + (W - bx) / 2, wb = (W - bx) * 0.9;
    add(T('VISITANOS HOY EN', { left: cxb, top: yb + pie * 0.12, width: wb, fontWeight: 700, fontSize: 18 * s, charSpacing: 100, gfName: 'Frase dirección' }, 'tarjeta'));
    const dir = T((k.dir || k.web).toUpperCase(), { left: cxb, top: yb + pie * 0.3, width: wb, fontWeight: 900, fontSize: 40 * s, gfName: 'Dirección' }, 'tarjeta');
    ajustarTexto(dir, wb, 1); add(dir);
    add(T(`PEDÍ POR WHATSAPP ${k.wa}${k.dir ? ' · ' + k.web : ''}`.toUpperCase(), { left: cxb, top: yb + pie * 0.7, width: wb, fontWeight: 600, fontSize: 15 * s, gfName: 'Contacto' }, 'tarjeta'));
    return capas;
  }

  // ── 6. Tarjetas con arco (cosmética durazno) ──
  if (id === 'arco') {
    add(rol(fondo(), 'bg1'));
    add(rama(X(0.005), Y(0.66), Y(0.62), -72, 'fuerte2', 'fuerte2', 0.75), rama(X(0.995), Y(0.86), Y(0.4), -68, 'fuerte2', 'fuerte2', 0.7, true));
    add(rol(new fabric.Path(`M ${X(0.2)} ${Y(-0.02)} C ${X(0.35)} ${Y(0.12)}, ${X(0.55)} ${Y(-0.05)}, ${X(0.75)} ${Y(0.08)} S ${X(0.95)} ${Y(0.02)}, ${X(1.05)} ${Y(0.1)}`, { fill: '', strokeWidth: 2 * s, opacity: 0.35, gfName: 'Línea curva' }), null, 'fuerte2'));
    add(rol(new fabric.Path(`M ${X(0.55)} ${Y(0.72)} C ${X(0.7)} ${Y(0.62)}, ${X(0.8)} ${Y(0.8)}, ${X(1.05)} ${Y(0.66)}`, { fill: '', strokeWidth: 2 * s, opacity: 0.3, gfName: 'Línea curva' }), null, 'fuerte2'));
    const n = lista.length, pie = Y(horiz ? 0.16 : 0.14), top = Y(horiz ? 0.13 : 0.09);
    const gx = X(0.045), disp = H - pie - top - Y(0.04), cols = vert && n >= 3 ? 2 : n;
    const rj = rejilla(n, X(0.04), top + Y(0.02), W - X(0.08), disp, 1.52, gx, Y(0.05), cols, X(horiz ? 0.27 : 0.42)), cw = rj.cw, ch = rj.ch;
    for (let i = 0; i < n; i++) {
      const q = lista[i], [x, y] = rj.pos[i], fs = cw / 300;
      add(rol(new fabric.Path(arcoPath(cw, ch, 22 * fs), { left: x, top: y, shadow: new fabric.Shadow({ color: 'rgba(120,60,20,0.14)', blur: 30, offsetY: 10 }), gfName: 'Tarjeta arco ' + (i + 1) }), 'tarjeta'));
      const ih = ch * 0.64;
      const zona = new fabric.Path(arcoPath(cw, ih, 0), { left: x, top: y, gfName: 'Fondo foto ' + (i + 1) });
      add(rolGrad(zona, 'acento2', 'bg2', 90));
      add(luz(x + cw * 0.5, y + ih * 0.55, cw * 0.48, 'tarjeta', 0.6));
      add(grupo([fotos[i]], x + cw * 0.1, y + ih * 0.14, cw * 0.8, ih * 0.74, { opSombra: 0.55 }));
      add(rol(rect({ left: x, top: y + ih * 0.78, width: cw, height: ih * 0.22, gfName: 'Desvanecido ' + (i + 1) }), 'tarjeta').set({ fill: new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: 0, y2: ih * 0.22 }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0)' }, { offset: 1, color: 'rgba(255,255,255,1)' }] }), gfRol: null }));
      add(esquinas(x + cw * 0.27, y + ih * 0.34, cw * 0.46, ih * 0.42, cw * 0.09, 4 * fs, 'tarjeta'));
      add(circulo(x + cw * 0.86, y + ih * 0.24, 24 * fs, 'fuerte'), icono('corazon', 24 * fs, 'tarjeta').set({ left: x + cw * 0.86, top: y + ih * 0.24 }));
      if (q.pct > 0 || (n === 3 && i === 1) || n === 1) add(boton(q.pct > 0 ? `-${q.pct}%` : 'NUEVO', x + cw / 2, y - 2 * fs, 38 * fs, 'tarjeta', 'fuerte'));
      const nm = T(q.nombre, { left: x + cw / 2, top: y + ih + 4 * fs, width: cw * 0.9, fontFamily: 'Poppins', fontWeight: 700, fontSize: 27 * fs, lineHeight: 1, gfName: 'Nombre ' + (i + 1) }, 'fuerte');
      ajustarTexto(nm, cw * 0.9, 2); add(nm);
      const yp = Math.max(nm.top + nm.height + 26 * fs, y + ch * 0.83);
      add(rol(rect({ left: x + cw * 0.06, top: yp - 0.75 * fs, width: cw * 0.88, height: 1.5 * fs, opacity: 0.55, gfName: 'Línea' }), 'fuerte'));
      add(boton(precioTxt(q), x + cw / 2, yp, 40 * fs, 'oscuro', 'sobreOscuro'));
      add(T(q.pct > 0 ? `Antes ${fmtL(q.base)} · ${q.categoria || ''}` : (q.categoria || 'Pedí por WhatsApp'), { left: x + cw / 2, top: yp + 28 * fs, width: cw * 0.84, fontWeight: 500, fontSize: 14 * fs, gfName: 'Descripción ' + (i + 1) }, 'textoSec'));
    }
    add(rol(rect({ left: 0, top: H - pie, width: W, height: pie, gfName: 'Franja inferior' }), 'claro'));
    const ys = H - pie;
    add(T(tx.titulo, { left: X(0.04), top: ys + pie * 0.18, originX: 'left', textAlign: 'left', width: X(0.3), fontFamily: 'Playfair Display', fontWeight: 700, fontSize: (horiz ? 58 : 40) * s, gfName: 'Título' }, 'fuerte'));
    add(T(tx.kicker, { left: X(0.045), top: ys + pie * 0.64, originX: 'left', textAlign: 'left', width: X(0.3), fontWeight: 600, fontSize: 13 * s, charSpacing: 300, gfName: 'Frase chica' }, 'fuerte2'));
    add(rol(rect({ left: X(0.33), top: ys + pie * 0.18, width: 1.5 * s, height: pie * 0.64, gfName: 'Separador' }), 'fuerte2'));
    add(parrafo(`${tx.subtitulo}. WhatsApp ${k.wa} · ${k.web}${k.dir ? ' · ' + k.dir : ''}`, X(0.36), ys + pie * 0.22, X(0.36), 16 * s, 'textoSec', 'left', { gfName: 'Contacto' }));
    add(rol(rect({ left: X(0.75), top: ys + pie * 0.18, width: 1.5 * s, height: pie * 0.64, gfName: 'Separador' }), 'fuerte2'));
    add(circulo(X(0.82), ys + pie / 2, pie * 0.25, 'fuerte'), icono('whatsapp', pie * 0.28, 'tarjeta').set({ left: X(0.82), top: ys + pie / 2 }));
    add(await logoObj(X(0.86), ys + pie * 0.3, X(0.12), pie * 0.4, 'fuerte', 'izq'));
    return capas;
  }

  // ── 7. Tarjetas con pestaña de precio ──
  if (id === 'pestana') {
    add(rolGrad(fondo(), 'neutro', 'neutro2', 90));
    const n = lista.length, gx = X(0.05);
    const top = Y(horiz ? 0.17 : 0.12), disp = H - top - Y(0.1), cols = vert && n >= 3 ? 2 : n;
    const rj = rejilla(n, X(0.05), top, W - X(0.1), disp, 1.5, gx, Y(0.09), cols, X(horiz ? 0.28 : 0.4)), cw = rj.cw, ch = rj.ch;
    if (tx.titulo) add(T(tx.titulo, { top: Y(0.03), fontWeight: 800, fontSize: 60 * s, gfName: 'Título' }, 'sobreTarjeta'));
    for (let i = 0; i < n; i++) {
      const q = lista[i], [x, y] = rj.pos[i], fs = cw / 300, [r1, r2] = [['t1a', 't1b'], ['t2a', 't2b'], ['t3a', 't3b']][i % 3];
      add(rol(rect({ left: x + cw * 0.04, top: y + ch + 8 * fs, width: cw * 0.92, height: ch * 0.18, gfName: 'Reflejo tarjeta ' + (i + 1) }), 'tarjeta').set({ gfRol: null, fill: new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: 0, y2: ch * 0.18 }, colorStops: [{ offset: 0, color: 'rgba(255,255,255,0.6)' }, { offset: 1, color: 'rgba(255,255,255,0)' }] }) }));
      add(rol(rect({ left: x, top: y, width: cw, height: ch, rx: 16 * fs, ry: 16 * fs, shadow: new fabric.Shadow({ color: 'rgba(0,0,0,0.13)', blur: 36, offsetY: 16 }), gfName: 'Tarjeta ' + (i + 1) }), 'claroTarjeta'));
      const tpy = y - ch * 0.11;
      const tab = new fabric.Polygon([{ x: cw * 0.53, y: 0 }, { x: cw * 0.9, y: 0 }, { x: cw, y: ch * 0.05 }, { x: cw, y: ch * 0.73 }, { x: cw * 0.6, y: ch * 0.41 }], { left: x + cw * 0.53, top: tpy, gfName: 'Pestaña ' + (i + 1) });
      tab.set({ left: x + cw * 0.53, top: tpy }); rolGrad(tab, r1, r2, 90); add(tab);
      const pr = rol(new fabric.IText(precioTxt(q), { left: x + cw - 22 * fs, top: tpy + 22 * fs, originX: 'right', fontFamily: 'Poppins', fontWeight: 700, fontSize: 40 * fs, gfName: 'Precio ' + (i + 1) }), 'tarjeta');
      if (pr.width > cw * 0.32) pr.set('fontSize', pr.fontSize * cw * 0.32 / pr.width);
      add(pr);
      if (q.pct > 0) add(rol(new fabric.IText(`-${q.pct}%`, { left: x + cw - 22 * fs, top: tpy + 72 * fs, originX: 'right', fontFamily: 'Poppins', fontWeight: 600, fontSize: 20 * fs, gfName: 'Descuento ' + (i + 1) }), 'tarjeta'));
      add(grupo([fotos[i]], x + cw * 0.03, y - ch * 0.06, cw * 0.58, ch * 0.58, { opSombra: 0.5 }));
      const pal = q.nombre.trim().split(/\s+/), cort = Math.max(1, Math.ceil(pal.length / 3));
      const n1 = T(pal.slice(0, cort).join(' ').toUpperCase(), { left: x + cw * 0.09, top: y + ch * 0.6, originX: 'left', textAlign: 'left', width: cw * 0.84, fontFamily: 'Poppins', fontWeight: 700, fontSize: 27 * fs, lineHeight: 1, gfName: 'Nombre ' + (i + 1) }, r1);
      ajustarTexto(n1, cw * 0.84, 1); add(n1);
      const n2 = T(pal.slice(cort).join(' ').toUpperCase() || ' ', { left: x + cw * 0.09, top: n1.top + n1.height, originX: 'left', textAlign: 'left', width: cw * 0.84, fontFamily: 'Poppins', fontWeight: 400, fontSize: 24 * fs, lineHeight: 1, gfName: 'Nombre 2 ' + (i + 1) }, r1);
      ajustarTexto(n2, cw * 0.84, 1); add(n2);
      add(parrafo((q.categoria || '') + (q.pct > 0 ? `\nAntes ${fmtL(q.base)}, ahora ${q.pct}% menos.` : '\nPedilo por WhatsApp.'), x + cw * 0.09, n2.top + n2.height + 8 * fs, cw * 0.82, 12 * fs, 'textoTarjeta', 'left', { gfName: 'Descripción ' + (i + 1) }));
      add(boton(tx.boton === 'PEDÍ AHORA' ? 'PEDIR AHORA' : tx.boton, x + cw / 2, y + ch * 0.91, 30 * fs, 'botonOscuro', r1));
    }
    add(await logoObj(X(0.03), Y(0.03), X(0.22), Y(0.05), 'sobreTarjeta', 'izq'));
    add(T(`WhatsApp ${k.wa} · ${k.web}`, { top: Y(0.955), width: X(0.9), fontWeight: 500, fontSize: 18 * s, gfName: 'Contacto' }, 'textoTarjeta'));
    return capas;
  }

  // ── 8. Catálogo minimalista ──
  if (id === 'minimal') {
    add(rol(fondo(), 'tarjeta'));
    if (W / H > 1.2) {
      // Revista abierta: página izquierda con el producto, derecha con el % y dos más
      const Pg = X(0.5), m = X(0.035), serif = 'Playfair Display';
      add(rol(rect({ left: Pg - X(0.06), top: 0, width: X(0.12), height: H, gfName: 'Pliegue' }), 'tarjeta').set({ gfRol: null, fill: new fabric.Gradient({ type: 'linear', gradientUnits: 'pixels', coords: { x1: 0, y1: 0, x2: X(0.12), y2: 0 }, colorStops: [{ offset: 0, color: 'rgba(0,0,0,0)' }, { offset: 0.5, color: 'rgba(0,0,0,0.09)' }, { offset: 1, color: 'rgba(0,0,0,0)' }] }) }));
      const cab = (x0, x1, t1, t2) => [
        rol(new fabric.IText(t1, { left: x0, top: Y(0.035), fontFamily: 'Inter', fontWeight: 600, fontSize: 13 * s, charSpacing: 150, gfName: 'Cabecera' }), 'textoSec'),
        rol(new fabric.IText(t2, { left: x1, top: Y(0.035), originX: 'right', fontFamily: 'Inter', fontWeight: 400, fontSize: 13 * s, charSpacing: 150, gfName: 'Cabecera' }), 'textoSec'),
        rol(new fabric.IText(t1, { left: x0, top: Y(0.95), fontFamily: 'Inter', fontWeight: 400, fontSize: 12 * s, gfName: 'Pie de página' }), 'textoSec'),
        rol(new fabric.IText(t2, { left: x1, top: Y(0.95), originX: 'right', fontFamily: 'Inter', fontWeight: 400, fontSize: 12 * s, gfName: 'Pie de página' }), 'textoSec')];
      add(cab(m, Pg - m, '● ' + k.nombre.toUpperCase(), tx.kicker + '  01'), cab(Pg + m, W - m, 'WhatsApp ' + k.wa, k.web + '  02'));
      // Página izquierda
      const bw = Pg - m * 2, bh = Y(0.56);
      add(rol(rect({ left: m, top: Y(0.09), width: bw, height: bh, gfName: 'Bloque foto' }), 'bg2'));
      add(luz(m + bw * 0.4, Y(0.09) + bh * 0.4, bw * 0.5, 'tarjeta', 0.7));
      add(grupo([f0], m + bw * 0.15, Y(0.09) + bh * 0.08, bw * 0.7, bh * 0.82, { opSombra: 0.45 }));
      const et = rol(new fabric.IText((p.categoria || 'NUEVO').toUpperCase(), { fontFamily: 'Inter', fontWeight: 600, fontSize: 13 * s, charSpacing: 150, originX: 'center', left: Pg / 2, top: Y(0.69) + 6 * s, gfName: 'Etiqueta' }), 'tarjeta');
      add(rol(rect({ left: Pg / 2, top: Y(0.69), originX: 'center', width: et.width + 60 * s, height: 13 * s + 12 * s, rx: 12 * s, ry: 12 * s, gfName: 'Píldora' }), 'sobreTarjeta'), et);
      const nm = rol(texto(p.nombre, { left: Pg / 2, top: Y(0.735), width: bw * 0.9, fontFamily: serif, fontSize: 62 * s, lineHeight: 1, gfName: 'Nombre' }), 'sobreTarjeta');
      ajustarTexto(nm, bw * 0.9, 1); add(nm);
      add(rol(new fabric.IText(precioTxt(p) + (p.pct > 0 ? '  ·  antes ' + fmtL(p.base) : ''), { left: Pg / 2, top: nm.top + nm.height + 8 * s, originX: 'center', fontFamily: serif, fontSize: 36 * s, gfName: 'Precio' }), 'sobreTarjeta'));
      add(parrafo('Disponible en tienda y por WhatsApp. Pedí el tuyo hoy y recibilo en tu casa.', Pg / 2, Y(0.885), bw * 0.8, 15 * s, 'textoSec', 'center', { fontFamily: 'Inter', gfName: 'Descripción' }));
      // Página derecha
      const rx0 = Pg + m, rw = W - m - rx0, lineaH = (yy) => rol(rect({ left: rx0, top: yy, width: rw, height: 1.2 * s, gfName: 'Línea' }), 'textoSec');
      add(lineaH(Y(0.09)), lineaH(Y(0.22)), lineaH(Y(0.38)));
      const t2 = rol(texto(tx.titulo || (p.categoria || 'Selección'), { left: rx0 + rw / 2, top: Y(0.115), width: rw * 0.9, fontFamily: serif, fontSize: 60 * s, gfName: 'Título' }), 'sobreTarjeta');
      ajustarTexto(t2, rw * 0.9, 1); add(t2);
      add(rol(new fabric.IText(p.pct > 0 ? `-${p.pct}%` : 'Nuevo', { left: rx0 + rw / 2, top: Y(0.245), originX: 'center', fontFamily: serif, fontSize: 84 * s, gfName: 'Porcentaje' }), 'sobreTarjeta'));
      const otros = lista.slice(1, 3), g = X(0.02), tw = (rw - g) / 2, ty = Y(0.42), th = Y(0.33);
      (otros.length ? otros : [null, null]).slice(0, 2).forEach((q, i) => {
        const x = rx0 + i * (tw + g);
        add(rol(rect({ left: x, top: ty, width: tw, height: th, gfName: 'Bloque ' + (i + 2) }), 'bg2'));
        add(rol(new fabric.IText('0' + (i + 2), { left: x + 12 * s, top: ty + 10 * s, fontFamily: serif, fontSize: 20 * s, gfName: 'Número' }), 'textoSec'));
        if (q) add(grupo([fotos[i + 1]], x + tw * 0.15, ty + th * 0.12, tw * 0.7, th * 0.76, { opSombra: 0.4 }));
        add(rol(rect({ left: x, top: ty + th + Y(0.02), width: tw, height: Y(0.17), gfName: 'Ficha ' + (i + 2) }), 'neutro').set({ opacity: 0.45 }));
        add(rol(new fabric.IText(q ? precioTxt(q) : 'L. 000', { left: x + 12 * s, top: ty + th + Y(0.035), fontFamily: serif, fontSize: 40 * s, gfName: 'Precio ' + (i + 2) }), 'sobreTarjeta'));
        const d2 = parrafo(q ? q.nombre : 'Agregá otro producto', x + 12 * s, ty + th + Y(0.1), tw - 24 * s, 13 * s, 'textoSec', 'left', { fontFamily: 'Inter', gfName: 'Nombre ' + (i + 2) });
        ajustarTexto(d2, tw - 24 * s, 2); add(d2);
      });
      return capas;
    }
    const m = X(0.06);
    add(T(k.nombre.toUpperCase(), { left: m, top: Y(0.04), originX: 'left', textAlign: 'left', width: X(0.5), fontFamily: 'Inter', fontWeight: 600, charSpacing: 200, fontSize: 18 * s, gfName: 'Marca' }, 'sobreTarjeta'));
    add(T(tx.kicker, { left: W - m, top: Y(0.04), originX: 'right', textAlign: 'right', width: X(0.4), fontFamily: 'Inter', fontWeight: 400, charSpacing: 200, fontSize: 18 * s, gfName: 'Frase chica' }, 'textoSec'));
    add(rol(rect({ left: m, top: Y(0.085), width: W - m * 2, height: 1.2 * s, gfName: 'Línea' }), 'textoSec'));
    const otros = lista.slice(1, 5), alto = otros.length ? Y(0.62) : Y(0.86);
    const bx = m, by = Y(0.115), bw = (W - m * 2) * 0.56, bh = alto - by;
    add(rol(rect({ left: bx, top: by, width: bw, height: bh, gfName: 'Bloque foto' }), 'bg2'));
    add(grupo([f0], bx + bw * 0.12, by + bh * 0.1, bw * 0.76, bh * 0.78, { opSombra: 0.45 }));
    const rx = bx + bw + X(0.045), rw = W - m - rx;
    let ry = by + 6 * s;
    if (p.pct > 0) { const pc = rol(new fabric.IText(`-${p.pct}%`, { left: rx, top: ry, fontFamily: 'Playfair Display', fontWeight: 400, fontSize: 92 * s, gfName: 'Porcentaje' }), 'sobreTarjeta'); add(pc); ry += pc.height + 14 * s; }
    add(rol(rect({ left: rx, top: ry, width: rw * 0.62, height: 1.2 * s, gfName: 'Línea' }), 'textoSec')); ry += 26 * s;
    const et = rol(new fabric.IText((p.categoria || 'NUEVO').toUpperCase(), { fontFamily: 'Inter', fontWeight: 600, fontSize: 13 * s, charSpacing: 150, left: rx + 14 * s, top: ry + 7 * s, gfName: 'Etiqueta' }), 'tarjeta');
    add(rol(rect({ left: rx, top: ry, width: et.width + 28 * s, height: 13 * s + 14 * s, rx: 14 * s, ry: 14 * s, gfName: 'Píldora' }), 'sobreTarjeta'), et); ry += 44 * s;
    const nm = rol(texto(tx.titulo || p.nombre, { left: rx, top: ry, originX: 'left', textAlign: 'left', width: rw, fontFamily: 'Playfair Display', fontSize: 46 * s, lineHeight: 1.05, gfName: 'Nombre' }), 'sobreTarjeta');
    ajustarTexto(nm, rw, 3); add(nm); ry += nm.height + 16 * s;
    add(precioBloque(p, rx, ry, 50 * s, 'sobreTarjeta', 'textoSec')); ry += 100 * s;
    add(parrafo('Disponible en tienda y por WhatsApp. Pedí el tuyo hoy.', rx, ry, rw, 17 * s, 'textoSec', 'left', { fontFamily: 'Inter', gfName: 'Descripción' }));
    if (otros.length) {
      const y2 = alto + Y(0.035), n = otros.length, g = X(0.025), tw = (W - m * 2 - g * (n - 1)) / n, th = H - y2 - Y(0.1);
      otros.forEach((q, i) => {
        const x = m + i * (tw + g);
        add(rol(rect({ left: x, top: y2, width: tw, height: th * 0.68, gfName: 'Bloque ' + (i + 2) }), 'bg2'));
        add(grupo([fotos[i + 1]], x + tw * 0.14, y2 + th * 0.07, tw * 0.72, th * 0.55, { opSombra: 0.4 }));
        const t2 = parrafo(q.nombre, x, y2 + th * 0.73, tw, 16 * s, 'sobreTarjeta', 'left', { fontFamily: 'Inter', gfName: 'Nombre ' + (i + 2) });
        ajustarTexto(t2, tw, 2); add(t2);
        add(rol(new fabric.IText(precioTxt(q), { left: x, top: t2.top + t2.height + 4 * s, fontFamily: 'Playfair Display', fontWeight: 700, fontSize: 22 * s, gfName: 'Precio ' + (i + 2) }), 'sobreTarjeta'));
      });
    }
    add(rol(rect({ left: m, top: H - Y(0.06), width: W - m * 2, height: 1.2 * s, gfName: 'Línea' }), 'textoSec'));
    add(T(`WhatsApp ${k.wa}   ·   ${k.web}${k.ig ? '   ·   ' + k.ig : ''}`, { top: H - Y(0.045), width: W - m * 2, fontFamily: 'Inter', fontSize: 16 * s, gfName: 'Contacto' }, 'textoSec'));
    return capas;
  }
  return [fondo()];
}
function arcoPath(w, h, c) {
  const r = w / 2;
  return `M 0 ${r} A ${r} ${r} 0 0 1 ${w} ${r} L ${w} ${h - c} Q ${w} ${h} ${w - c} ${h} L ${c} ${h} Q 0 ${h} 0 ${h - c} Z`;
}

// Los adornos sueltos eligen el color según el fondo del diseño
function fondoOscuro() {
  const fo = cv && cv.getObjects().find(o => o.gfRole === 'fondo');
  let c = fo ? (typeof fo.fill === 'string' ? fo.fill : (fo.gfGrad && fo.gfGrad.c1)) : cv && cv.backgroundColor;
  const m = String(c || '#000').match(/^#?([0-9a-f]{6})$/i); if (!m) return true;
  const n = parseInt(m[1], 16), l = 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);
  return l < 150;
}
const ac = () => fondoOscuro() ? 'acento' : 'fuerte', ac2 = () => fondoOscuro() ? 'acento2' : 'fuerte2';
const sobreAc = () => fondoOscuro() ? 'sobreAcento' : 'tarjeta', sec = () => fondoOscuro() ? 'textoSec' : 'sobreTarjeta';
const DECO = {
  puntos: () => puntos(0, 0, 6, 5, 26 * W / 1080, 4.5 * W / 1080, ac(), 0.7),
  banda: () => banda(W / 2, H / 2, W * 1.1, W * 0.16, -38, ac()),
  bandaFina: () => banda(W / 2, H / 2, W * 1.1, W * 0.025, -38, ac2()),
  circulo: () => circulo(W / 2, H / 2, W * 0.32, ac(), 0.18),
  anillo: () => anillo(W / 2, H / 2, W * 0.3, W * 0.004, ac(), 0.6),
  ola: () => ola(H * 0.75, H * 0.25, ac()),
  triangulos: () => triangulitos([[W * 0.3, H * 0.3, 20], [W * 0.6, H * 0.25, -15], [W * 0.45, H * 0.5, 40], [W * 0.7, H * 0.6, 70]], 30 * W / 1080, ac(), 0.6),
  sombra: () => sombraPiso(W / 2, H * 0.8, W * 0.5),
  podio: () => podio(W / 2, H * 0.7, W * 0.5, ac()),
  esquinas: () => esquinas(W * 0.3, H * 0.3, W * 0.4, H * 0.4, W * 0.05, W * 0.006, ac())
};
const BLOQUES = {
  boton: () => boton(autoTextos('heroe').boton, W / 2, H * 0.85, 66 * Math.min(W, H) / 1080, ac(), sobreAc()),
  sello: () => sello(autoTextos('heroe').sello, W * 0.75, H * 0.3, 95 * Math.min(W, H) / 1080, ac(), sobreAc()),
  selloRedondo: () => { const r = 82 * Math.min(W, H) / 1080; return [rol(new fabric.Circle({ left: W * 0.25, top: H * 0.3, radius: r, originX: 'center', originY: 'center', strokeWidth: r * 0.085, gfName: 'Sello redondo' }), 'claro', 'fuerte'), rol(texto(autoTextos('flyer').sello.replace(/^-(\d+)%$/, '$1%\nOFF'), { left: W * 0.25, top: H * 0.3, originY: 'center', width: r * 1.6, fontFamily: 'Montserrat', fontWeight: 900, fontSize: r * 0.56, lineHeight: 0.95, gfName: 'Texto sello' }), 'fuerte')]; },
  precio: () => precioBloque(elegidos[0] || PROD_DEMO, W * 0.1, H * 0.7, 80 * Math.min(W, H) / 1080, ac(), sec()),
  contacto: () => barraContacto(H - 110 * Math.min(W, H) / 1080, 110 * Math.min(W, H) / 1080, 'oscuro', 'sobreOscuro', ['wa', 'web', 'dir']),
  redes: () => barraContacto(H * 0.85, 90 * Math.min(W, H) / 1080, null, fondoOscuro() ? 'texto' : 'sobreTarjeta', ['ig', 'fb', 'wa'])
};
async function agregarDeco(k) {
  const o = DECO[k](); agregar(o);
}
async function agregarBloque(k) {
  const capas = [].concat(BLOQUES[k]());
  cerrarCajonMovil();
  capas.forEach(o => cv.add(o));
  cv.setActiveObject(capas.length > 1 ? new fabric.ActiveSelection(capas, { canvas: cv }) : capas[0]); cv.requestRenderAll();
}
function agregarIcono(k) { const o = icono(k, 90 * Math.min(W, H) / 1080, ac()); agregar(o); }
async function agregarLogo() {
  const o = await logoObj(W * 0.3, H * 0.08, W * 0.4, H * 0.08, ac(), 'centro');
  agregar(o, false); cv.setActiveObject(o);
}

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
      <div class="ged-sh2">Colores del diseño</div>
      <div class="ged-temas">${Object.entries(TEMAS).map(([k, t]) => `<button class="${k === temaId ? 'on' : ''}" title="${t.n}" onclick="GFED.aplicarTema('${k}')"><i style="background:linear-gradient(135deg,${t.bg1},${t.bg2})"></i><i style="background:${t.acento}"></i><span>${t.n}</span></button>`).join('')}</div>
      <p class="ged-ayuda">${temaManual ? 'Las próximas plantillas usan estos colores. <a href="#" onclick="GFED.temaSugerido();return false">Volver a los sugeridos</a>' : 'Cada estilo trae sus colores sugeridos. Tocá un color para cambiar el diseño abierto.'}</p>
      <label class="ged-chk"><input type="checkbox" ${recorteAuto ? 'checked' : ''} onchange="GFED.setRecorteAuto(this.checked)"> Recortar el fondo de las fotos con IA (recomendado)</label>
      <details class="ged-det"><summary>Cambiar textos de la plantilla</summary>
        ${[['kicker', 'Frase chica de arriba', 'ALTA CALIDAD'], ['titulo', 'Título grande', 'automático'], ['subtitulo', 'Subtítulo', 'automático'], ['sello', 'Sello', 'automático (-20%)'], ['boton', 'Botón', 'PEDÍ AHORA']].map(([k, n, ph]) => `<label class="ged-f"><span>${n}</span><input class="ged-in" value="${esc(textosPl[k])}" placeholder="${ph}" oninput="GFED.setTextoPl('${k}', this.value)"></label>`).join('')}
        <p class="ged-ayuda">Vacío = automático según los productos. Después igual podés tocar cualquier texto en el diseño.</p>
      </details>
      <div class="ged-sh2">Estilos para redes</div>
      <div class="ged-plant est">${ESTILOS.map(t => `<button onclick="GFED.aplicarPlantilla('${t.id}')"><i>${t.ic}</i><b>${t.n}</b><span>${t.d}</span></button>`).join('')}</div>
      <div class="ged-sh2">Clásicas</div>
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
  } else if (tab === 'deco') {
    h = `<div class="ged-sh">Decoración</div>
      <p class="ged-ayuda">Salen con los colores del tema elegido (${esc(tema().n)}). Después se cambian como cualquier capa.</p>
      <div class="ged-sh2">Bloques listos</div>
      <div class="ged-lista">${[['boton', 'Botón "Pedí ahora"'], ['sello', 'Sello de descuento'], ['selloRedondo', 'Sello redondo 50% OFF'], ['precio', 'Precio antes y ahora'], ['contacto', 'Barra de contacto (WhatsApp, web, dirección)'], ['redes', 'Redes sociales']].map(([k, n]) => `<button onclick="GFED.agregarBloque('${k}')">${n}</button>`).join('')}
        <button onclick="GFED.agregarLogo()">Logo de la tienda</button></div>
      <div class="ged-sh2">Adornos</div>
      <div class="ged-grid">${[['puntos', '⁘', 'Puntos'], ['banda', '◢', 'Banda diagonal'], ['bandaFina', '⟋', 'Línea diagonal'], ['circulo', '●', 'Círculo suave'], ['anillo', '○', 'Anillo'], ['ola', '〰', 'Ola'], ['triangulos', '▴', 'Triángulos'], ['sombra', '⬬', 'Sombra de piso'], ['podio', '⏚', 'Podio'], ['esquinas', '⌜⌟', 'Esquinas']].map(([k, i, n]) => `<button onclick="GFED.agregarDeco('${k}')"><i>${i}</i><span>${n}</span></button>`).join('')}</div>
      <div class="ged-sh2">Íconos</div>
      <div class="ged-grid ico">${Object.entries(ICONOS).map(([k, ic]) => `<button onclick="GFED.agregarIcono('${k}')"><svg viewBox="0 0 24 24" width="22" height="22"><path d="${ic.d}" ${ic.m === 'f' ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"'}/></svg><span>${ic.n}</span></button>`).join('')}</div>`;
  } else if (tab === 'marca') {
    const k = marcaKit();
    h = `<div class="ged-sh">Mi marca</div>
      <p class="ged-ayuda">Las plantillas usan estos datos. Se guardan solo en este navegador; vacío = lo que está en Configuración de la tienda.</p>
      <div class="ged-logo">${k.logo ? `<img src="${k.logo}">` : '<span>Sin logo: se usa el nombre</span>'}</div>
      <label class="ged-subir">⇧ Subir logo (PNG transparente)<input type="file" accept="image/*" hidden onchange="GFED.subirLogo(this.files[0]);this.value=''"></label>
      ${k.logo ? '<button class="ged-link" onclick="GFED.guardarMarca(\'logo\',\'\');GFED.pintarSide()">Quitar logo</button>' : ''}
      ${[['nombre', 'Nombre'], ['wa', 'WhatsApp'], ['web', 'Página web'], ['dir', 'Dirección'], ['ig', 'Instagram'], ['fb', 'Facebook']].map(([c, n]) => `<label class="ged-f"><span>${n}</span><input class="ged-in" value="${esc(k[c])}" onchange="GFED.guardarMarca('${c}', this.value.trim())"></label>`).join('')}`;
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
      <div class="ged-sh2">Fondo con IA ✨</div>
      <p class="ged-nota">Crea una escena de foto de estudio detrás de tus productos (va debajo de todo, así los productos quedan encima). Usa la cuota gratis de Cloudflare.</p>
      <div class="ged-escenas">${ESCENAS.map((e, i) => `<button onclick="GFED.generarFondo(${i})">${e[0]}</button>`).join('')}</div>
      <label class="ged-f"><span>O describilo (mejor en inglés)</span><input id="gedFondoTxt" placeholder="ej: pink flowers on a white table"></label>
      <button class="ged-link" onclick="GFED.generarFondo(-1)">Generar con mi descripción</button>
      ${cv.getObjects().some(o => o.gfName === 'Fondo IA') ? '<button class="ged-subir sec ged-bajarfondo" onclick="GFED.descargarFondoIA()">⇩ Descargar este fondo</button>' : ''}
      ${localStorage.getItem('gf_ed_clave_ia') ? '<button class="ged-link" onclick="GFED.olvidarClaveIA()">Olvidar la clave en este equipo</button>' : ''}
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
    <button data-a="verRevision" title="Revisa textos, fotos y bordes antes de publicar">✓ Revisar</button>
    <button class="prim" data-a="descargar">⇩ Descargar</button>
  </div>
  <div class="ged-body">
    <div class="ged-tabs">
      ${[['plantillas', '▦', 'Plantillas'], ['productos', '🛍', 'Productos'], ['texto', 'T', 'Texto'], ['formas', '◆', 'Formas'], ['deco', '✦', 'Decorar'], ['imagenes', '🖼', 'Imágenes'], ['fondo', '◐', 'Fondo'], ['marca', '★', 'Marca']].map(([k, i, n]) => `<button class="ged-tab" data-t="${k}"><i>${i}</i><span>${n}</span></button>`).join('')}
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

// ══ Herramientas de IA extra ════════════════════════════════════
// Todas corren en el navegador (la foto no sale del equipo), salvo los
// fondos generados, que pasan por la función de Netlify /.netlify/functions/fondo-ia.
// Los modelos se bajan la primera vez y quedan en la caché del navegador.
const MODELO_NITIDEZ = 'Xenova/swin2SR-lightweight-x2-64';        // Apache 2.0
const MODELO_TOCAR = 'Xenova/slimsam-77-uniform';                  // Apache 2.0
const MODELO_BORRADOR = 'https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx'; // Apache 2.0
const ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const IA = {};

function progresoIA(nombre) {
  const vistos = {};
  return p => {
    if (p.status !== 'progress' || !p.total) return;
    vistos[p.file] = [p.loaded, p.total];
    const l = Object.values(vistos).reduce((a, x) => a + x[0], 0), t = Object.values(vistos).reduce((a, x) => a + x[1], 0);
    if (t > 2e6) aviso(`Descargando ${nombre}: ${Math.round(l / t * 100)}% (solo la primera vez en este equipo)`, 'loading');
  };
}
// Carga un modelo de Transformers.js: prueba con la tarjeta de video y si falla usa el procesador
async function pipelineIA(clave, tarea, modelo, nombre, opciones) {
  if (IA[clave]) return IA[clave];
  aviso(`Preparando ${nombre}…`, 'loading');
  const tf = await cargarTF();
  const intentos = [{ device: 'wasm', ...(opciones && opciones.cpu) }];
  let ult;
  for (const o of intentos) {
    try {
      const p = await tf.pipeline(tarea, modelo, { ...o, progress_callback: progresoIA(nombre) });
      p._tf = tf; p._device = o.device; IA[clave] = p; return p;
    } catch (e) { ult = e; console.warn(clave, o.device, e); }
  }
  throw ult;
}
function alfaDe(el, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(el, 0, 0, w, h); return c;
}
// Une RGB nuevo con la transparencia de la foto anterior (si tenía)
function conAlfa(rgb, el) {
  const out = document.createElement('canvas'); out.width = rgb.width; out.height = rgb.height;
  const g = out.getContext('2d'); g.drawImage(rgb, 0, 0);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(alfaDe(el, out.width, out.height), 0, 0);
  return out;
}
function tieneTransparencia(el) {
  const c = alfaDe(el, 64, 64), d = c.getContext('2d').getImageData(0, 0, 64, 64).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}

// ── 1. Mejorar nitidez (amplía ×4 fotos chicas o borrosas) ──
async function mejorarNitidez() {
  const o = activo(); if (!o || o.type !== 'image') { aviso('Elegí una foto primero.', 'error'); return; }
  const el = o._originalElement || o.getElement(), w0 = el.naturalWidth || el.width, h0 = el.naturalHeight || el.height;
  // La IA duplica el tamaño; con fotos de más de 700 px tardaría demasiado y ya se ven bien
  if (Math.max(w0, h0) > 700) { aviso(`Esta foto ya tiene buena resolución (${w0}×${h0} px). La mejora de nitidez es para fotos chicas, de menos de 700 px.`, 'error'); return; }
  try {
    const sr = await pipelineIA('nitidez', 'image-to-image', MODELO_NITIDEZ, 'la herramienta de nitidez');
    const ent = lienzoDe(el, 700), fondoBlanco = document.createElement('canvas');
    fondoBlanco.width = ent.width; fondoBlanco.height = ent.height;
    const gb = fondoBlanco.getContext('2d'); gb.fillStyle = '#FFFFFF'; gb.fillRect(0, 0, ent.width, ent.height); gb.drawImage(ent, 0, 0);
    aviso(`Mejorando la foto… (${Math.max(w0, h0) > 500 ? 'casi un minuto' : 'unos 30 segundos'}; podés seguir trabajando)`, 'loading');
    const t0 = performance.now();
    const r = await sr(sr._tf.RawImage.fromCanvas(fondoBlanco));
    const salida = (Array.isArray(r) ? r[0] : r).toCanvas();
    const fin = tieneTransparencia(el) ? conAlfa(salida, el) : salida;
    await reemplazarElemento(o, fin.toDataURL('image/png'));
    console.info('nitidez', Math.round(performance.now() - t0), 'ms', salida.width, 'x', salida.height);
    aviso(`Foto mejorada: ahora mide ${salida.width}×${salida.height} px.`);
  } catch (e) { console.error(e); aviso('No se pudo mejorar la foto: ' + (e.message || e), 'error'); }
}

// ── 2. Tocar el producto para separarlo (SlimSAM) ──
async function cargarTocar() {
  if (IA.tocar) return IA.tocar;
  aviso('Preparando la selección por toque…', 'loading');
  const tf = await cargarTF();
  const prog = progresoIA('la selección por toque');
  let modelo, ult;
  for (const device of ['wasm']) {
    try { modelo = await tf.SamModel.from_pretrained(MODELO_TOCAR, { device, dtype: 'q8', progress_callback: prog }); break; }
    catch (e) { ult = e; console.warn('tocar', device, e); }
  }
  if (!modelo) throw ult;
  const procesador = await tf.AutoProcessor.from_pretrained(MODELO_TOCAR);
  IA.tocar = { tf, modelo, procesador };
  return IA.tocar;
}
// Prepara la foto del retoque (se hace una vez por foto)
async function prepararToque() {
  const { tf, modelo, procesador } = await cargarTocar();
  if (RT.sam) return RT.sam;
  aviso('Analizando la foto…', 'loading');
  const ent = lienzoDe(RT.base, 1024);
  const inputs = await procesador(tf.RawImage.fromCanvas(ent));
  const emb = await modelo.get_image_embeddings(inputs);
  RT.sam = { inputs, emb, puntos: [], w: ent.width, h: ent.height };
  aviso('Listo: tocá el producto. Clic derecho marca lo que NO es producto.');
  return RT.sam;
}
async function tocarPunto(x, y, positivo) {
  try {
    const { tf, modelo, procesador } = IA.tocar || await cargarTocar();
    const S = await prepararToque();
    S.puntos.push([x / RT.W2, y / RT.H2, positivo ? 1 : 0]);
    const [rh, rw] = S.inputs.reshaped_input_sizes[0];
    const pts = new tf.Tensor('float32', S.puntos.flatMap(p => [p[0] * rw, p[1] * rh]), [1, 1, S.puntos.length, 2]);
    const lab = new tf.Tensor('int64', S.puntos.map(p => BigInt(p[2])), [1, 1, S.puntos.length]);
    const out = await modelo({ ...S.emb, input_points: pts, input_labels: lab });
    const masks = await procesador.post_process_masks(out.pred_masks, S.inputs.original_sizes, S.inputs.reshaped_input_sizes);
    const scores = out.iou_scores.data;
    let mejor = 0; for (let i = 1; i < scores.length; i++) if (scores[i] > scores[mejor]) mejor = i;
    const m = masks[0], [, , mh, mw] = m.dims, datos = m.data, area = mh * mw;
    const c = document.createElement('canvas'); c.width = mw; c.height = mh;
    const g = c.getContext('2d'), img = g.createImageData(mw, mh);
    for (let i = 0; i < area; i++) { const v = datos[mejor * area + i] ? 255 : 0; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = v; }
    g.putImageData(img, 0, 0);
    guardarPaso();
    const gm = RT.mask.getContext('2d');
    gm.globalCompositeOperation = 'copy'; gm.filter = 'blur(0.6px)'; gm.drawImage(c, 0, 0, RT.W2, RT.H2); gm.filter = 'none'; gm.globalCompositeOperation = 'source-over';
    pintarRet();
    aviso(S.puntos.length === 1 ? 'Seleccionado. Tocá otra parte para sumarla, o clic derecho para quitar una zona.' : `Selección con ${S.puntos.length} toques.`);
  } catch (e) { console.error(e); aviso('No se pudo seleccionar: ' + (e.message || e), 'error'); }
}

// ── 3. Borrador mágico (LaMa: quita letras, etiquetas, manchas y rellena) ──
async function bajarModelo(url, nombre) {
  let cache = null;
  try { cache = await caches.open('gf-modelos-v1'); const hit = await cache.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch (e) { cache = null; }
  const r = await fetch(url); if (!r.ok) throw new Error('no se pudo descargar ' + nombre);
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), partes = [];
  let n = 0, ultPct = -1;
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    partes.push(value); n += value.length;
    const pct = total ? Math.round(n / total * 100) : 0;
    if (pct !== ultPct) { ultPct = pct; aviso(`Descargando ${nombre}: ${total ? pct + '%' : Math.round(n / 1e6) + ' MB'} (solo la primera vez en este equipo)`, 'loading'); }
  }
  const buf = new Uint8Array(n); let o = 0; for (const p of partes) { buf.set(p, o); o += p.length; }
  try { if (cache) await cache.put(url, new Response(buf)); } catch (e) { /* sin espacio: se baja de nuevo la próxima vez */ }
  return buf;
}
async function cargarBorrador() {
  if (IA.borrador) return IA.borrador;
  const ort = await import(ORT_URL + 'ort.min.mjs');
  ort.env.wasm.wasmPaths = ORT_URL;
  ort.env.wasm.proxy = true;
  if (self.crossOriginIsolated) ort.env.wasm.numThreads = Math.min(8, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
  const buf = await bajarModelo(MODELO_BORRADOR, 'el borrador mágico');
  aviso('Preparando el borrador mágico…', 'loading');
  const sesion = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  IA.borrador = { ort, sesion };
  return IA.borrador;
}
let BM = null;
async function borradorMagico() {
  const o = activo(); if (!o || o.type !== 'image') { aviso('Elegí una foto primero.', 'error'); return; }
  const el = o._originalElement || o.getElement();
  const base = lienzoDe(el, 1600), W2 = base.width, H2 = base.height;
  const marca = document.createElement('canvas'); marca.width = W2; marca.height = H2;
  BM = { o, el, base, marca, W2, H2, tam: Math.round(Math.max(W2, H2) * 0.035), pila: [], pintando: false, ult: null, cursor: null, cambio: false };
  const m = document.createElement('div'); m.id = 'gedBorr'; m.className = 'ged-ret';
  m.innerHTML = `<div class="ged-rbar">
      <b>Borrador mágico</b>
      <label>Pincel <input type="range" id="bmTam" min="4" max="${Math.round(Math.max(W2, H2) * 0.15)}" value="${BM.tam}"></label>
      <div class="ged-sp"></div>
      <button id="bmLimpiar">Limpiar marcas</button><button id="bmDeshacer">↶ Deshacer</button>
      <button id="bmBorrar" class="prim">✨ Borrar lo marcado</button>
      <button id="bmCancelar">Cancelar</button><button id="bmAplicar">Aplicar</button>
    </div>
    <div class="ged-rstage" id="bmStage"><canvas id="bmVis"></canvas></div>
    <div class="ged-rayuda">Pintá encima de lo que querés quitar (letras, etiquetas, manchas, objetos) y tocá "Borrar lo marcado". La IA rellena con lo que hay alrededor. Podés repetirlo.</div>`;
  $('gfEd').appendChild(m);
  const vis = $('bmVis'), st = $('bmStage');
  const z = Math.min((st.clientWidth - 30) / W2, (st.clientHeight - 30) / H2, 2);
  vis.width = Math.round(W2 * z); vis.height = Math.round(H2 * z); BM.z = z; BM.vis = vis; vis.style.cursor = 'none';
  const cerrarBM = () => { m.remove(); BM = null; };
  $('bmTam').oninput = e => { BM.tam = +e.target.value; pintarBM(); };
  $('bmLimpiar').onclick = () => { BM.marca.getContext('2d').clearRect(0, 0, W2, H2); pintarBM(); };
  $('bmDeshacer').onclick = () => { if (!BM.pila.length) return; const p = BM.pila.pop(); BM.base = p.base; BM.marca.getContext('2d').putImageData(p.marca, 0, 0); pintarBM(); };
  $('bmCancelar').onclick = cerrarBM;
  $('bmAplicar').onclick = async () => {
    const { o, el, base, cambio } = BM; cerrarBM();
    if (!cambio) return;
    const fin = tieneTransparencia(el) ? conAlfa(base, el) : base;
    await reemplazarElemento(o, fin.toDataURL('image/png'));
    aviso('Listo: se borró lo marcado.');
  };
  $('bmBorrar').onclick = rellenarBM;
  const pos = e => { const r = vis.getBoundingClientRect(); return { x: (e.clientX - r.left) / BM.z, y: (e.clientY - r.top) / BM.z }; };
  const trazo = (a, b) => {
    const g = BM.marca.getContext('2d'); g.strokeStyle = 'rgba(255,40,60,1)'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = BM.tam;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x + 0.01, b.y); g.stroke();
  };
  vis.onpointerdown = e => { vis.setPointerCapture(e.pointerId); const p = pos(e); BM.pintando = true; BM.ult = p; trazo(p, p); pintarBM(); };
  vis.onpointermove = e => { const p = pos(e); BM.cursor = p; if (BM.pintando) { trazo(BM.ult, p); BM.ult = p; } pintarBM(); };
  vis.onpointerup = vis.onpointercancel = () => { BM.pintando = false; };
  vis.onpointerleave = () => { BM.cursor = null; pintarBM(); };
  vis.onwheel = e => { e.preventDefault(); BM.tam = Math.max(4, Math.round(BM.tam * (e.deltaY < 0 ? 1.15 : 0.87))); $('bmTam').value = BM.tam; pintarBM(); };
  pintarBM();
  // se empieza a bajar el modelo mientras se pinta
  cargarBorrador().then(() => aviso('Borrador listo: pintá lo que querés quitar.')).catch(e => aviso('No se pudo preparar el borrador: ' + (e.message || e), 'error'));
}
function pintarBM() {
  if (!BM) return;
  const v = BM.vis, g = v.getContext('2d');
  g.clearRect(0, 0, v.width, v.height);
  const s = 12; for (let y = 0; y < v.height; y += s) for (let x = 0; x < v.width; x += s) { g.fillStyle = ((x + y) / s) % 2 ? '#d9d9d9' : '#ffffff'; g.fillRect(x, y, s, s); }
  g.drawImage(BM.base, 0, 0, v.width, v.height);
  g.globalAlpha = 0.55; g.drawImage(BM.marca, 0, 0, v.width, v.height); g.globalAlpha = 1;
  if (BM.cursor) { g.beginPath(); g.arc(BM.cursor.x * BM.z, BM.cursor.y * BM.z, BM.tam / 2 * BM.z, 0, Math.PI * 2); g.strokeStyle = '#000'; g.lineWidth = 2.5; g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke(); }
}
async function rellenarBM() {
  if (!BM) return;
  const { W2, H2 } = BM, md = BM.marca.getContext('2d').getImageData(0, 0, W2, H2).data;
  let x0 = W2, y0 = H2, x1 = -1, y1 = -1;
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (md[(y * W2 + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) { aviso('Primero pintá lo que querés borrar.', 'error'); return; }
  try {
    const { ort, sesion } = await cargarBorrador();
    aviso('Borrando… (puede tardar unos segundos)', 'loading');
    // Zona cuadrada alrededor de lo marcado, con margen para que la IA vea el contexto
    const lado = Math.min(Math.max(W2, H2), Math.max(x1 - x0, y1 - y0) * 1.9 + 64);
    let cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const zw = Math.min(W2, lado), zh = Math.min(H2, lado);
    const zx = Math.round(Math.max(0, Math.min(W2 - zw, cx - zw / 2))), zy = Math.round(Math.max(0, Math.min(H2 - zh, cy - zh / 2)));
    const N = 512, ent = document.createElement('canvas'); ent.width = N; ent.height = N;
    const ge = ent.getContext('2d'); ge.fillStyle = '#FFFFFF'; ge.fillRect(0, 0, N, N); ge.drawImage(BM.base, zx, zy, zw, zh, 0, 0, N, N);
    const mc = document.createElement('canvas'); mc.width = N; mc.height = N;
    const gm = mc.getContext('2d'); gm.filter = 'blur(2px)'; gm.drawImage(BM.marca, zx, zy, zw, zh, 0, 0, N, N);
    const px = ge.getImageData(0, 0, N, N).data, mp = gm.getImageData(0, 0, N, N).data;
    const img = new Float32Array(3 * N * N), msk = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) { img[i] = px[i * 4] / 255; img[N * N + i] = px[i * 4 + 1] / 255; img[2 * N * N + i] = px[i * 4 + 2] / 255; msk[i] = mp[i * 4 + 3] > 10 ? 1 : 0; }
    const nombres = sesion.inputNames;
    const feeds = {};
    feeds[nombres.find(n => /image/i.test(n)) || nombres[0]] = new ort.Tensor('float32', img, [1, 3, N, N]);
    feeds[nombres.find(n => /mask/i.test(n)) || nombres[1]] = new ort.Tensor('float32', msk, [1, 1, N, N]);
    const t0 = performance.now();
    const res = await sesion.run(feeds);
    const out = res[sesion.outputNames[0]].data;
    let mx = 0; for (let i = 0; i < 3000; i++) if (out[i] > mx) mx = out[i];
    const k = mx > 2 ? 1 : 255; // algunas versiones devuelven 0..1 y otras 0..255
    const oc = document.createElement('canvas'); oc.width = N; oc.height = N;
    const go = oc.getContext('2d'), od = go.createImageData(N, N);
    for (let i = 0; i < N * N; i++) { od.data[i * 4] = out[i] * k; od.data[i * 4 + 1] = out[N * N + i] * k; od.data[i * 4 + 2] = out[2 * N * N + i] * k; od.data[i * 4 + 3] = 255; }
    go.putImageData(od, 0, 0);
    // Solo se pega lo marcado (con borde suave) sobre la foto
    const parche = document.createElement('canvas'); parche.width = zw; parche.height = zh;
    const gp = parche.getContext('2d'); gp.drawImage(oc, 0, 0, zw, zh);
    gp.globalCompositeOperation = 'destination-in'; gp.filter = 'blur(3px)'; gp.drawImage(BM.marca, zx, zy, zw, zh, 0, 0, zw, zh); gp.filter = 'none';
    const nueva = document.createElement('canvas'); nueva.width = W2; nueva.height = H2;
    const gn = nueva.getContext('2d'); gn.drawImage(BM.base, 0, 0); gn.drawImage(parche, zx, zy);
    BM.pila.push({ base: BM.base, marca: BM.marca.getContext('2d').getImageData(0, 0, W2, H2) }); if (BM.pila.length > 10) BM.pila.shift();
    BM.base = nueva; BM.cambio = true;
    BM.marca.getContext('2d').clearRect(0, 0, W2, H2);
    pintarBM();
    console.info('borrador', Math.round(performance.now() - t0), 'ms');
    aviso('Listo. Si quedó algo, marcalo de nuevo; si te gusta, tocá "Aplicar".');
  } catch (e) { console.error(e); aviso('No se pudo borrar: ' + (e.message || e), 'error'); }
}

// ── 4. Fondos generados con IA (FLUX.1-schnell vía Cloudflare, cuota gratis) ──
const ESCENAS = [
  ['Mármol blanco', 'white marble countertop with soft morning window light, bright clean bathroom softly blurred in the background'],
  ['Madera y hojas', 'light natural wooden table with fresh green tropical leaves and soft dappled sunlight, blurred garden background'],
  ['Podio pastel', 'empty pastel pink cylindrical podium pedestal in a minimal studio, soft shadows, pastel backdrop'],
  ['Spa', 'spa bathroom shelf with rolled white towels, eucalyptus branches and candles, warm soft light, blurred background'],
  ['Seda champán', 'champagne colored silk satin fabric with elegant soft folds, luxury jewelry display, soft light'],
  ['Lujo negro y oro', 'black velvet surface with subtle gold details and warm golden bokeh lights, luxury mood'],
  ['Navidad', 'festive christmas table with red ornaments, pine branches and warm golden bokeh lights, cozy'],
  ['Playa', 'smooth sand surface with soft blurred tropical beach and ocean, golden hour sunlight'],
  ['Tecnología azul', 'dark blue glossy reflective surface with soft neon blue light streaks, futuristic tech studio'],
  ['Estudio color del tema', '']
];
const SUFIJO_FONDO = ', empty surface in the center for product placement, no products, no people, no text, no letters, no logos, professional product photography background, photorealistic, high detail, shallow depth of field';
let generandoFondo = false;
function claveFondos(pedir) {
  let c = localStorage.getItem('gf_ed_clave_ia') || '';
  if (!c && pedir) { c = (prompt('Escribí la clave de fondos con IA (la que pusiste en Netlify como GF_FONDOS_CLAVE). Se guarda solo en este equipo.') || '').trim(); if (c) localStorage.setItem('gf_ed_clave_ia', c); }
  return c;
}
async function generarFondo(i) {
  if (generandoFondo) return;
  const libre = ($('gedFondoTxt') || {}).value || '';
  let desc, escena = i === -1 ? libre.trim().slice(0, 40) : ESCENAS[i][0];
  if (i === -1) { desc = libre.trim(); if (desc.length < 3) { aviso('Escribí cómo querés el fondo.', 'error'); return; } }
  else if (ESCENAS[i][1]) desc = ESCENAS[i][1];
  else { const t = tema(); desc = `seamless photo studio backdrop in ${t.bg1} and ${t.bg2} tones, soft spotlight on the floor, smooth gradient`; }
  const clave = claveFondos(true); if (!clave) return;
  generandoFondo = true;
  aviso('Generando el fondo con IA… (10 a 30 segundos)', 'loading');
  try {
    const r = await fetch('/.netlify/functions/fondo-ia', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-gf-clave': clave },
      body: JSON.stringify({ prompt: desc + SUFIJO_FONDO, steps: 6 })
    });
    let d = null; try { d = await r.json(); } catch (e) { /* sin JSON */ }
    if (!r.ok || !d || !d.image) {
      if (d && d.codigo === 'clave') localStorage.removeItem('gf_ed_clave_ia');
      throw new Error((d && d.error) || (r.status === 404 ? 'La función de fondos no está publicada (solo funciona en la página publicada, no en una copia local).' : 'error ' + r.status));
    }
    const img = await imagenDesdeURL('data:image/jpeg;base64,' + d.image);
    if (!img) throw new Error('la imagen no se pudo leer');
    img.set({ gfEscena: escena });
    ponerFondoIA(img);
    if (tab === 'fondo') pintarSide();
    let malos = 0; try { malos = revisarCalidad().lista.filter(x => /contraste/.test(x.txt)).length; } catch (e) { /* sin revisión */ }
    aviso(malos ? `Fondo listo, pero ${malos} texto(s) quedaron difíciles de leer sobre él: tocá "✓ Revisar" o cambiá el tema de color.` : 'Fondo listo. Si te gusta, guardalo con "⇩ Descargar este fondo". Podés generar otro para comparar (Ctrl+Z trae el anterior).', malos ? 'error' : undefined);
  } catch (e) { aviso('No se pudo generar el fondo: ' + (e.message || e), 'error'); }
  finally { generandoFondo = false; }
}
// Baja el fondo de IA solo (sin productos ni textos), a su resolución original, para reutilizarlo
function descargarFondoIA() {
  const o = cv.getObjects().find(x => x.gfName === 'Fondo IA');
  if (!o) { aviso('Todavía no hay un fondo generado con IA en este diseño.', 'error'); return; }
  const el = o._originalElement || o.getElement();
  let url = el.src || '';
  if (!/^data:image\//.test(url)) { const c = document.createElement('canvas'); c.width = el.naturalWidth || el.width; c.height = el.naturalHeight || el.height; c.getContext('2d').drawImage(el, 0, 0); url = c.toDataURL('image/jpeg', 0.95); }
  const f = new Date(), fecha = f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0') + '-' + String(f.getDate()).padStart(2, '0');
  bajarArchivo('fondo-ia-' + slug(o.gfEscena || 'escena') + '-' + fecha + (/^data:image\/png/.test(url) ? '.png' : '.jpg'), url);
  aviso('Fondo descargado. Para usarlo otra vez: pestaña Fondo → "⇧ Imagen de fondo".');
}
function ponerFondoIA(img) {
  const prev = cv.getObjects().find(o => o.gfName === 'Fondo IA'); if (prev) cv.remove(prev);
  encajar(img, 0, 0, W, H, true);
  img.set({ gfName: 'Fondo IA', gfLocked: true });
  cv.add(img);
  const fo = cv.getObjects().find(o => o.gfRole === 'fondo');
  cv.moveTo(img, fo ? cv.getObjects().indexOf(fo) + 1 : 0);
  aplicarBloqueos(); cv.requestRenderAll(); snap(); pintarCapas();
}

// ── 5. Revisión de calidad antes de publicar ──
let ultimaRevision = [];
function lumi(r, g, b) { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
function nitidezFoto(el) {
  // varianza del laplaciano sobre la foto chica (solo donde se ve)
  const c = lienzoDe(el, 320), w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const gr = new Float32Array(w * h), vis = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { gr[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; vis[i] = d[i * 4 + 3] > 200; }
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!vis[i] || !vis[i - 1] || !vis[i + 1] || !vis[i - w] || !vis[i + w]) continue;
    const l = 4 * gr[i] - gr[i - 1] - gr[i + 1] - gr[i - w] - gr[i + w]; s += l; s2 += l * l; n++;
  }
  return n > 500 ? s2 / n - (s / n) * (s / n) : null;
}
function revisarCalidad() {
  const L = [], objs = cv.getObjects().filter(o => o.visible !== false );
  const add = (nivel, txt, o, accion) => L.push({ nivel, txt, o, accion });
  const minLado = Math.min(W, H);
  let render = null, esc = 1;
  try { render = cv.toCanvasElement(0.5 / Z); esc = render.width / W; } catch (e) { render = null; }
  const rd = render && render.getContext('2d');
  const textos = objs.filter(o => /text/.test(o.type) && String(o.text || '').trim());
  textos.forEach(o => {
    const t = String(o.text).trim().replace(/\s+/g, ' ').slice(0, 28), br = o.getBoundingRect(true, true);
    const alto = o.fontSize * (o.scaleY || 1);
    if (alto < minLado * 0.014 && t.length > 3) add('aviso', `Texto muy chico, cuesta leerlo en el celular: "${t}"`, o);
    if (br.left < -2 || br.top < -2 || br.left + br.width > W + 2 || br.top + br.height > H + 2) add('error', `Texto cortado: se sale del diseño: "${t}"`, o);
    else if (br.left < W * 0.02 || br.top < H * 0.015 || br.left + br.width > W * 0.98 || br.top + br.height > H * 0.985) add('info', `Texto muy pegado al borde (las redes a veces recortan): "${t}"`, o);
    if (rd && typeof o.fill === 'string' && /^#|^rgb/.test(o.fill)) {
      const [fr, fg, fb] = o.fill[0] === '#' ? hexRgb(o.fill.length === 4 ? '#' + [...o.fill.slice(1)].map(ch => ch + ch).join('') : o.fill) : (o.fill.match(/\d+/g) || [0, 0, 0]).map(Number);
      const x = Math.max(0, Math.floor(br.left * esc)), y = Math.max(0, Math.floor(br.top * esc));
      const w = Math.min(render.width - x, Math.ceil(br.width * esc)), h = Math.min(render.height - y, Math.ceil(br.height * esc));
      if (w > 2 && h > 2) {
        const d = rd.getImageData(x, y, w, h).data, ls = [];
        for (let i = 0; i < d.length; i += 16) { const dr = d[i] - fr, dg = d[i + 1] - fg, db = d[i + 2] - fb; if (dr * dr + dg * dg + db * db > 2500) ls.push(lumi(d[i], d[i + 1], d[i + 2])); }
        if (ls.length > 10) {
          ls.sort((a, b) => a - b); const lf = ls[Math.floor(ls.length / 2)], lt = lumi(fr, fg, fb);
          const ratio = (Math.max(lf, lt) + 0.05) / (Math.min(lf, lt) + 0.05);
          if (ratio < 1.9) add('error', `Casi no se lee (contraste ${ratio.toFixed(1)}:1): "${t}"`, o);
          else if (ratio < 3 && alto < minLado * 0.05) add('aviso', `Poco contraste (${ratio.toFixed(1)}:1): "${t}"`, o);
        }
      }
    }
  });
  const fotos = objs.filter(o => o.type === 'image' && o.gfName !== 'Fondo IA' && o.gfName !== 'Imagen de fondo' && o.gfName !== 'Reflejo');
  fotos.forEach(o => {
    const el = o._originalElement || o.getElement(); if (!el) return;
    const nw = (el.naturalWidth || el.width) * (o.width / (el.naturalWidth || el.width || 1)), vis = o.getScaledWidth();
    const nombre = o.gfName || 'foto';
    const amp = vis / Math.max(1, nw), chica = Math.max(el.naturalWidth || el.width, el.naturalHeight || el.height) <= 700;
    if (amp > 1.6) add('aviso', `"${nombre}" está agrandada ${amp.toFixed(1)}× y se va a ver pixelada${chica ? '' : ': achicala un poco'}`, o, chica ? 'nitidez' : null);
    const n = nitidezFoto(el);
    if (n !== null && n < 25) add('aviso', `"${nombre}" se ve borrosa${chica ? '' : ' (conviene una foto mejor)'}`, o, chica ? 'nitidez' : null);
  });
  const prods = fotos.filter(o => o.gfRecorte || /Foto producto/.test(o.gfName || ''));
  if (prods.length) {
    const mayor = Math.max(...prods.map(o => o.getScaledWidth() * o.getScaledHeight())) / (W * H);
    if (mayor < 0.06) add('aviso', 'El producto se ve muy chico: agrandalo para que sea lo primero que se vea', prods[0]);
    if (!textos.some(o => /L\.?\s?\d|lps|\d+%/i.test(o.text))) add('info', 'No hay precio ni descuento visible: las publicaciones con precio venden más');
    prods.forEach(o => { const br = o.getBoundingRect(true, true); if (br.left < -br.width * 0.15 || br.top < -br.height * 0.15 || br.left + br.width * 0.85 > W || br.top + br.height * 0.85 > H) add('aviso', `"${o.gfName}" queda cortado por el borde`, o); });
  }
  if (!textos.some(o => /\d{4}-?\d{4}|whatsapp|netlify|@/i.test(o.text))) add('info', 'Falta un contacto (WhatsApp, página o Instagram)');
  const pts = L.reduce((a, x) => a - (x.nivel === 'error' ? 15 : x.nivel === 'aviso' ? 7 : 2), 100);
  ultimaRevision = L;
  return { puntaje: Math.max(0, pts), lista: L };
}
function verRevision() {
  const { puntaje, lista } = revisarCalidad();
  const ic = { error: '⛔', aviso: '⚠️', info: 'ℹ️' };
  modal(`<div class="ged-mh"><b>Revisión de calidad</b><span>${puntaje}/100</span></div>
    ${lista.length ? `<div class="ged-rev">${lista.map((x, i) => `<div class="ged-rev-i ${x.nivel}"><span>${ic[x.nivel]}</span><p>${x.txt.replace(/</g, '&lt;')}</p>
      ${x.o ? `<button onclick="GFED._irRevision(${i})">Ver</button>` : ''}${x.accion === 'nitidez' ? `<button class="prim" onclick="GFED._irRevision(${i}, true)">Mejorar</button>` : ''}</div>`).join('')}</div>`
      : '<p class="ged-ok">Todo bien: textos legibles, fotos nítidas y nada cortado.</p>'}
    <div class="ged-mtools"><button onclick="GFED.cerrarModal()">Cerrar</button><button class="prim" onclick="GFED.cerrarModal();GFED.descargar(true)">⇩ Descargar igual</button></div>`);
}
function irRevision(i, mejorar) {
  const x = ultimaRevision[i]; if (!x || !x.o) return;
  cerrarModal(); cv.setActiveObject(x.o); cv.requestRenderAll(); pintarProps();
  if (mejorar) mejorarNitidez();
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
  mejorarNitidez, borradorMagico, generarFondo, descargarFondoIA, verRevision, _irRevision: irRevision, _revisar: () => revisarCalidad(),
  olvidarClaveIA: () => { localStorage.removeItem('gf_ed_clave_ia'); aviso('Clave borrada de este equipo.'); pintarSide(); },
  aplicarTema: id => { temaManual = true; aplicarTema(id); }, temaSugerido: () => { temaManual = false; pintarSide(); aviso('Cada estilo va a usar sus colores sugeridos.'); }, setRecorteAuto: v => { recorteAuto = !!v; localStorage.setItem('gf_ed_recorte', v ? 'si' : 'no'); }, setTextoPl: (k, v) => { textosPl[k] = v; },
  agregarDeco, agregarBloque, agregarIcono, agregarLogo, guardarMarca, subirLogo, pintarSide: () => pintarSide(),
  agregarTexto: k => agregar(TEXTOS[k]()), agregarForma: k => agregar(FORMAS[k]()), subirImagenes,
  buscar, elegir, quitarElegido, setPctPromo, agregarProducto,
  _obj: n => { const o = cv.getObjects().find(x => x.gfName === n); return o && { left: o.left, top: o.top, w: o.width, fs: o.fontSize, ox: o.originX, br: o.getBoundingRect(true) }; },
  _cv: () => cv,
  _vista: m => cv.toDataURL({ format: 'jpeg', quality: 0.85, multiplier: m || 0.6 }),
  _exportable: () => { try { return cv.toDataURL({ format: 'jpeg', multiplier: 0.2 }).length > 100; } catch (e) { return e.message; } },
  _estado: () => ({ W, H, Z, capas: cv ? cv.getObjects().map(o => o.gfName || o.type) : [], hist: hist.length, D: D && { id: D.id, nombre: D.nombre } })
};
window.GFED = API;
window.abrirEditor = abrir;

const CSS = `
.ged-escenas{display:grid;grid-template-columns:1fr 1fr;gap:.3rem;margin:.3rem 0 .5rem}
.ged-escenas button{background:#1e1e1e;border:1px solid rgba(255,255,255,.08);color:#F0EAD6;padding:.45rem .4rem;border-radius:6px;font-size:.74rem;text-align:left}
.ged-escenas button:hover{border-color:rgba(201,168,76,.6)}
.ged-bajarfondo{width:100%;margin:.2rem 0 .4rem;cursor:pointer}
.ged-nota{font-size:.72rem;color:#9a9486;margin:.2rem 0 .3rem;line-height:1.35}
.ged-rev{display:flex;flex-direction:column;gap:.35rem;max-height:55vh;overflow:auto;margin:.6rem 0}
.ged-rev-i{display:flex;align-items:center;gap:.5rem;background:#1a1a1a;border-radius:8px;padding:.5rem .6rem;border-left:3px solid #666}
.ged-rev-i.error{border-left-color:#E5484D}.ged-rev-i.aviso{border-left-color:#E5B84C}.ged-rev-i.info{border-left-color:#5B8DEF}
.ged-rev-i p{flex:1;margin:0;font-size:.8rem;line-height:1.35}
.ged-rev-i button{background:#262626;border:1px solid rgba(255,255,255,.1);color:#F0EAD6;padding:.3rem .6rem;border-radius:6px;font-size:.74rem}
.ged-ok{color:#7fd18b;margin:.8rem 0}
.ged-revbar{background:rgba(229,184,76,.12);border:1px solid rgba(229,184,76,.35);border-radius:8px;padding:.45rem .6rem;margin:.5rem 0;font-size:.78rem}
.ged-revbar button{margin-left:.4rem;background:#262626;border:1px solid rgba(255,255,255,.12);color:#F0EAD6;padding:.2rem .55rem;border-radius:6px}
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
.ged-temas{display:grid;grid-template-columns:repeat(5,1fr);gap:.35rem}
.ged-temas button{background:#1a1a1a;border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:.3rem .15rem;display:flex;flex-direction:column;align-items:center;gap:.2rem;position:relative}
.ged-temas button i{display:block;width:100%;height:22px;border-radius:5px}
.ged-temas button i+i{position:absolute;width:12px;height:12px;border-radius:50%;top:.55rem;right:.45rem;border:1.5px solid #fff}
.ged-temas button span{font-size:.52rem;color:#9A8E7A;line-height:1.1;text-align:center}
.ged-temas button.on{border-color:#C9A84C;box-shadow:0 0 0 1px #C9A84C}
.ged-chk{display:flex;gap:.45rem;align-items:flex-start;font-size:.7rem;color:#D8D0BE;margin:.7rem 0 .3rem}
.ged-det{margin:.5rem 0;border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:.45rem .6rem}
.ged-det summary{cursor:pointer;font-size:.72rem;color:#C9A84C}
.ged-plant.est{display:grid;grid-template-columns:1fr 1fr;gap:.45rem}
.ged-plant.est button{padding:.6rem}
.ged-plant.est i{font-style:normal;font-size:1.3rem;color:#C9A84C;line-height:1}
.ged-grid.ico button{color:#E8CC7A}
.ged-logo{background:repeating-conic-gradient(#2a2a2a 0 25%,#1c1c1c 0 50%) 0 0/16px 16px;border-radius:8px;min-height:90px;display:flex;align-items:center;justify-content:center;margin-bottom:.5rem;padding:.6rem}
.ged-logo img{max-width:100%;max-height:110px}.ged-logo span{font-size:.7rem;color:#9A8E7A}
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
