// Gaby's Fashion — genera fondos para el editor de imágenes del panel.
// Llama a Cloudflare Workers AI (modelo FLUX.1-schnell) con la cuota diaria gratis.
// Las claves NO están en el código (el repositorio es público): se configuran
// en Netlify → Site configuration → Environment variables:
//   CF_ACCOUNT_ID    = id de la cuenta de Cloudflare
//   CF_API_TOKEN     = token con permiso "Workers AI: Read"
//   GF_FONDOS_CLAVE  = clave que se escribe una vez en el editor (protege la cuota)

const MODELO = '@cf/black-forest-labs/flux-1-schnell';

const resp = (status, obj) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

// Comparación en tiempo constante para la clave
function igual(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default async (req) => {
  if (req.method !== 'POST') return resp(405, { error: 'Usá POST.' });
  const { CF_ACCOUNT_ID, CF_API_TOKEN, GF_FONDOS_CLAVE } = process.env;
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN || !GF_FONDOS_CLAVE) {
    return resp(503, { error: 'Los fondos con IA todavía no están configurados en Netlify.', codigo: 'sin-configurar' });
  }
  if (!igual(req.headers.get('x-gf-clave'), GF_FONDOS_CLAVE)) {
    return resp(401, { error: 'La clave de fondos con IA no es correcta.', codigo: 'clave' });
  }
  let cuerpo;
  try { cuerpo = await req.json(); } catch { return resp(400, { error: 'Pedido inválido.' }); }
  const prompt = String(cuerpo.prompt || '').trim().slice(0, 2000);
  if (prompt.length < 3) return resp(400, { error: 'Falta la descripción del fondo.' });
  const steps = Math.min(8, Math.max(1, parseInt(cuerpo.steps, 10) || 6));

  let r;
  try {
    r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(CF_ACCOUNT_ID)}/ai/run/${MODELO}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, steps })
    });
  } catch (e) {
    return resp(502, { error: 'No se pudo contactar a Cloudflare.' });
  }
  let datos = null;
  try { datos = await r.json(); } catch { /* respuesta sin JSON */ }
  if (!r.ok || !datos || !datos.result || !datos.result.image) {
    const msg = datos && datos.errors && datos.errors[0] && datos.errors[0].message || `Cloudflare respondió ${r.status}`;
    const cuota = r.status === 429 || /neuron|limit|quota|capacity/i.test(msg);
    return resp(cuota ? 429 : 502, { error: cuota ? 'Se acabó la cuota gratis de hoy (se renueva cada día a las 6 p. m. de Honduras).' : 'La IA no pudo generar el fondo: ' + msg, codigo: cuota ? 'cuota' : 'ia' });
  }
  return resp(200, { image: datos.result.image });
};

