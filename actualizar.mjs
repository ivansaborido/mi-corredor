// Descarga los precios de cada sesión y los guarda en precios.json. No opera ni toca dinero.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const VALORES = { 'SAN.MC': 'Santander', 'BBVA.MC': 'BBVA', 'ITX.MC': 'Inditex', 'IBE.MC': 'Iberdrola', 'ASML.AS': 'ASML',
  'SAP.DE': 'SAP', 'SIE.DE': 'Siemens', 'ENEL.MI': 'Enel', 'EXW1.DE': 'Fondo Euro Stoxx 50', 'EXS1.DE': 'Fondo DAX', 'EUNL.DE': 'Fondo mundial' };
const FICH = 'precios.json', MAX = 250;
const base = process.env.URL_PRECIOS || 'https://query1.finance.yahoo.com/v8/finance/chart/';
const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
const local = ms => { const [f, h] = fmt.format(ms).split(' '); const [a, b] = h.split(':').map(Number); return [f, a * 60 + b]; };

export function convertir(j, ahora = Date.now()) {
  const r = j?.chart?.result?.[0]; if (!r?.timestamp) throw Error(j?.chart?.error?.description || 'sin datos');
  if (r.meta.currency !== 'EUR') throw Error('no cotiza en euros');
  const q = r.indicators.quote[0], d = {}, [hoy, min] = local(ahora);
  r.timestamp.forEach((t, i) => {
    const [f, m] = local(t * 1000), v = [q.open[i], q.high[i], q.low[i], q.close[i]];
    if (m < 540 || m > 1035 || m % 15 || v.some(x => !(x > 0))) return;
    if (f === hoy && min < 1070) return; // la sesión de hoy solo entra cuando ha cerrado
    (d[f] ??= []).push([m, ...v.map(x => +x.toFixed(4))]);
  });
  return d;
}

async function pedir(t, rango, inter = '15m', conv = convertir) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(`${base}${encodeURIComponent(t)}?interval=${inter}&range=${rango}`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw Error('HTTP ' + r.status);
      return conv(await r.json());
    } catch (e) { if (k >= 3) throw e; await new Promise(s => setTimeout(s, 4000 * 2 ** k)); }
  }
}

// Lista del robot paciente: velas diarias de 6 años, ajustadas por dividendos.
const DIARIOS = {
  'SAN.MC': ['Santander', 'Banca'], 'BBVA.MC': ['BBVA', 'Banca'], 'CABK.MC': ['CaixaBank', 'Banca'], 'ITX.MC': ['Inditex', 'Consumo'], 'IBE.MC': ['Iberdrola', 'Energía'],
  'REP.MC': ['Repsol', 'Energía'], 'TEF.MC': ['Telefónica', 'Telecos'], 'AENA.MC': ['Aena', 'Transporte'], 'FER.MC': ['Ferrovial', 'Construcción'], 'AMS.MC': ['Amadeus', 'Tecnología'],
  'ASML.AS': ['ASML', 'Tecnología'], 'SAP.DE': ['SAP', 'Tecnología'], 'SIE.DE': ['Siemens', 'Industria'], 'ALV.DE': ['Allianz', 'Seguros'], 'DTE.DE': ['Deutsche Telekom', 'Telecos'],
  'DHL.DE': ['DHL', 'Transporte'], 'BMW.DE': ['BMW', 'Automóvil'], 'BAYN.DE': ['Bayer', 'Salud'], 'MC.PA': ['LVMH', 'Consumo'], 'AIR.PA': ['Airbus', 'Industria'], 'TTE.PA': ['TotalEnergies', 'Energía'],
  'SU.PA': ['Schneider', 'Industria'], 'SAN.PA': ['Sanofi', 'Salud'], 'ENEL.MI': ['Enel', 'Energía'], 'ISP.MI': ['Intesa Sanpaolo', 'Banca'], 'RACE.MI': ['Ferrari', 'Automóvil'],
  'SXR8.DE': ['Fondo EE. UU. 500', 'Fondo'], 'SXRV.DE': ['Fondo Nasdaq 100', 'Fondo'], 'EXW1.DE': ['Fondo Euro Stoxx 50', 'Fondo'], 'EXS1.DE': ['Fondo DAX', 'Fondo'], 'IS3N.DE': ['Fondo emergentes', 'Fondo'],
  '4GLD.DE': ['Oro', 'Fondo'], 'EUNH.DE': ['Bonos de la zona euro', 'Fondo'], 'EUNL.DE': ['Fondo mundial', 'Fondo'] };

export function convertirDia(j, ahora = Date.now()) {
  const r = j?.chart?.result?.[0]; if (!r?.timestamp) throw Error(j?.chart?.error?.description || 'sin datos');
  if (r.meta.currency !== 'EUR') throw Error('no cotiza en euros');
  const q = r.indicators.quote[0], adj = r.indicators.adjclose?.[0]?.adjclose || q.close, d = {}, [hoy, min] = local(ahora);
  r.timestamp.forEach((t, i) => {
    const [f] = local(t * 1000), v = [q.open[i], q.high[i], q.low[i], q.close[i]];
    if (v.some(x => !(x > 0)) || !(adj[i] > 0) || (f === hoy && min < 1070)) return;
    const k = adj[i] / q.close[i], [o, h, l, c] = v;
    d[f] = [o, Math.max(h, o, c), Math.min(l, o, c), c].map(x => +(x * k).toPrecision(6));
  });
  return d;
}

if (process.argv[1]?.endsWith('actualizar.mjs')) {
  const datos = existsSync(FICH) ? JSON.parse(readFileSync(FICH, 'utf8')) : { v: 1, valores: {} };
  let fallos = 0; const antes = JSON.stringify(datos.valores);
  for (const [t, n] of Object.entries(VALORES)) {
    const v = (datos.valores[t] ??= { n, d: {} }); v.n = n;
    try {
      Object.assign(v.d, await pedir(t, Object.keys(v.d).length ? '5d' : '60d'));
      v.d = Object.fromEntries(Object.entries(v.d).sort(([a], [b]) => a < b ? -1 : 1).slice(-MAX));
      console.log(t, Object.keys(v.d).length, 'sesiones');
    } catch (e) { fallos++; console.error(t, e.message); }
  }
  if (JSON.stringify(datos.valores) !== antes) { datos.actualizado = new Date().toISOString(); writeFileSync(FICH, JSON.stringify(datos)); }

  const FD = 'diarios.json', viejo = existsSync(FD) ? JSON.parse(readFileSync(FD, 'utf8')) : { valores: {} }, nuevo = {};
  for (const [t, [n, s]] of Object.entries(DIARIOS)) {
    try {
      const d = Object.fromEntries(Object.entries(await pedir(t, '10y', '1d', convertirDia)).slice(-1550)), a = viejo.valores[t];
      if (a && Object.keys(d).length < Object.keys(a.d).length * 0.9) throw Error('ha llegado incompleto');
      nuevo[t] = { n, s, d }; console.log(t, Object.keys(d).length, 'días');
    } catch (e) { fallos++; console.error(t, e.message); if (viejo.valores[t]) nuevo[t] = viejo.valores[t]; }
  }
  if (JSON.stringify(nuevo) !== JSON.stringify(viejo.valores)) // una línea por valor, para que GitHub guarde solo lo que cambia
    writeFileSync(FD, `{"v":1,"actualizado":"${new Date().toISOString()}","valores":{\n` + Object.entries(nuevo).map(([t, v]) => JSON.stringify(t) + ':' + JSON.stringify(v)).join(',\n') + '\n}}');
  if (fallos > 6) process.exit(1); // GitHub avisa por correo si falla de verdad
}
