/* Montevideo en movimiento · mapa 3D de transporte con datos abiertos de la Intendencia de Montevideo */
(() => {
'use strict';

// ---------------------------------------------------------------- configuración
const VISTA = { center: [-56.17, -34.86], zoom: 11.4, pitch: 58, bearing: -28 };
const esMovil = () => window.innerWidth <= 760;
const vista = (extra = {}) => esMovil()
  ? { ...VISTA, zoom: 10.6, padding: { top: 170, bottom: 150, left: 0, right: 40 }, ...extra }
  : { ...VISTA, padding: { top: 150, bottom: 90, left: 0, right: 380 }, ...extra };
const INICIO = { center: [-56.10, -34.80], zoom: 8.6, pitch: 0, bearing: 0 };
const GIRO_GRADOS_POR_SEG = 1.4;
const MIN_POR_SEG_REPRODUCIR = 12;     // al reproducir, un día entero dura 2 minutos
const ESTILOS = ['https://tiles.openfreemap.org/styles/dark', 'https://tiles.openfreemap.org/styles/positron'];
const ESTILO_RESPALDO = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: { osm: { type: 'raster', tileSize: 256, tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], attribution: '© OpenStreetMap' } },
  layers: [{ id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.8, 'raster-brightness-max': 0.45 } }],
};
const FUENTE_TXT = ['Noto Sans Regular'];
const FUENTE_TXT_B = ['Noto Sans Bold'];
const reducirMov = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// colores
const AMBAR = '#f6ad55', ROSA = '#f472b6', INDIGO = '#7f9cf5';
const VEL = { lento: '#dc3c3d', medio: '#f18a59', fluido: '#fbb315', rapido: '#0aac23', nd: '#6b7a90' };
const BICI = { Bicisenda: '#4fd1c5', 'Ciclovía': '#68d391', 'Calle 30': '#b794f4' };
const colorVel = v => v == null ? VEL.nd : v < 15 ? VEL.lento : v < 25 ? VEL.medio : v < 35 ? VEL.fluido : VEL.rapido;
const textoVel = v => v == null ? 'Sin dato' : v < 15 ? 'Lento' : v < 25 ? 'Moderado' : v < 35 ? 'Fluido' : 'Rápido';

// ---------------------------------------------------------------- utilidades
const $ = s => document.querySelector(s);
const num = (v, d = 0) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v))) ? '—'
  : Number(v).toLocaleString('es-UY', { minimumFractionDigits: d, maximumFractionDigits: d });
const compacto = v => v == null ? '—' : v >= 1e6 ? num(v / 1e6, 2) + ' M' : v >= 1e4 ? num(v / 1e3, 0) + ' mil' : num(v);
const fechaLarga = s => { if (!s) return ''; const [a, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
const hhmm = m => { m = ((Math.floor(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const cargar = url => fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
const titulo = s => String(s || '').toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase())
  .replace(/\b(De|Del|La|Las|Los|Y|E|El)\b/g, w => w.toLowerCase());
const ico = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONOS = {
  bus: ico('<rect x="4" y="3" width="16" height="14" rx="3"/><path d="M4 11h16M8 21v-4M16 21v-4"/><circle cx="8" cy="14" r=".6"/><circle cx="16" cy="14" r=".6"/>'),
  parada: ico('<path d="M12 21v-9"/><rect x="7" y="3" width="10" height="9" rx="2"/><path d="M10 7h4"/>'),
  ruta: ico('<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h8a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h8"/>'),
  auto: ico('<path d="M5 16l1.5-5A2 2 0 0 1 8.4 9.5h7.2a2 2 0 0 1 1.9 1.5L19 16"/><rect x="3" y="15" width="18" height="4" rx="1.5"/><path d="M6 19v2M18 19v2"/>'),
  bici: ico('<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9L8.5 6H7M12 16l3-7"/>'),
  estac: ico('<path d="M4 20V8a4 4 0 0 1 8 0v12M12 20V8a4 4 0 0 1 8 0v12"/>'),
  alerta: ico('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
  tarjeta: ico('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>'),
  camion: ico('<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>'),
  limites: ico('<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>'),
};

// Hora y día de la semana en Montevideo, sea cual sea la zona del navegador
function ahoraMVD() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Montevideo', hour12: false,
    weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const min = (+p.hour % 24) * 60 + +p.minute + +p.second / 60;
  const tipo = p.weekday === 'Sat' ? 2 : p.weekday === 'Sun' ? 3 : 1;
  return { min, tipo };
}

// gráfico de barras chico en SVG
function barras(vals, { w = 240, h = 46, color = AMBAR, marca = null, max = null } = {}) {
  const v = vals.map(x => x == null ? 0 : +x), m = max || Math.max(1, ...v), bw = w / v.length;
  return `<svg class="mini" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${v.map((x, i) =>
    `<rect x="${(i * bw + 0.6).toFixed(1)}" y="${(h - (x / m) * (h - 2)).toFixed(1)}" width="${(bw - 1.2).toFixed(1)}" height="${((x / m) * (h - 2)).toFixed(1)}" rx="1.2" fill="${color}" opacity="${marca === i ? 1 : 0.55}"/>`).join('')}</svg>`;
}
const pieHoras = '<div class="mini-pie"><span>0 h</span><span>6</span><span>12</span><span>18</span><span>23 h</span></div>';

function animarNumero(el, valor, dec = 0, dur = 1200) {
  if (valor == null || Number.isNaN(valor)) { el.textContent = '—'; return; }
  if (reducirMov) { el.textContent = num(valor, dec); return; }
  const t0 = performance.now();
  const paso = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = num(valor * e, dec); if (k < 1) requestAnimationFrame(paso); };
  requestAnimationFrame(paso);
}

function popupHTML({ titulo: t, sub, valor, unidad, estado, filas = [], extra = '' }) {
  return `<div class="pop-tit">${t}</div>${sub ? `<div class="pop-sub">${sub}</div>` : ''}`
    + (valor !== undefined ? `<div class="pop-grande"><b>${valor}</b><small>${unidad || ''}</small></div>` : '')
    + (estado ? `<div class="pop-estado"><i style="background:${estado[0]}"></i>${estado[1]}</div>` : '')
    + (filas.length ? `<dl class="pop-filas">${filas.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : '') + extra;
}

// Hexágono (para las columnas 3D de las paradas)
function hexagono([lon, lat], radioM) {
  const r = radioM / 111320, rl = r / Math.cos(lat * Math.PI / 180), c = [];
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * 2 * Math.PI + Math.PI / 6; c.push([lon + rl * Math.cos(a), lat + r * Math.sin(a)]); }
  return [c];
}
function centroide(f) {
  const polis = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let mejor = null, area = -1;
  for (const p of polis) {
    const ring = p[0]; let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < ring.length - 1; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[i + 1], k = x1 * y2 - x2 * y1; a += k; cx += (x1 + x2) * k; cy += (y1 + y2) * k; }
    if (Math.abs(a) > area) { area = Math.abs(a); mejor = [cx / (3 * a), cy / (3 * a)]; }
  }
  return mejor;
}

// ---------------------------------------------------------------- estado
let mapa, popup, giroActivo = !reducirMov, en3D = true;
let meta = { capas: {} };
const capasMapa = {};              // capa -> ids de capas de MapLibre
const reloj = { min: 720, tipo: 1, vivo: true, reproduciendo: false };
const buses = { datos: {}, actual: null, n: 0, lineaSel: null };
let horaPintada = -1;

async function elegirEstilo() {
  for (const url of ESTILOS) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined }); if (r.ok) return url; } catch (e) { /* siguiente */ }
  }
  return ESTILO_RESPALDO;
}
const primeraCapaSimbolos = () => { const c = mapa.getStyle().layers.find(l => l.type === 'symbol'); return c ? c.id : undefined; };
const conTexto = () => !!mapa.getStyle().glyphs;

function agregarEdificios() {
  const st = mapa.getStyle();
  if (!st.sources.openmaptiles) return;
  if (st.layers.some(l => l.type === 'fill-extrusion')) {
    st.layers.filter(l => l.type === 'fill-extrusion').forEach(l => mapa.setPaintProperty(l.id, 'fill-extrusion-color', '#1b2236'));
    return;
  }
  mapa.addLayer({ id: 'edificios-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13.5,
    paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#181f33', 40, '#212a47', 120, '#2a3660'],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 15, ['coalesce', ['get', 'render_height'], 8]],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.8 } }, primeraCapaSimbolos());
}
function agregarCielo() {
  if (typeof mapa.setSky !== 'function') return;
  try { mapa.setSky({ 'sky-color': '#0b1220', 'horizon-color': '#3a2a4d', 'fog-color': '#0b1220', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.2 }); } catch (e) { /* */ }
}
function abrirPopup(lngLat, html) {
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ offset: 12, maxWidth: '320px' }).setLngLat(lngLat).setHTML(html).addTo(mapa);
  popup.on('close', () => { if (buses.lineaSel) resaltarLinea(null); });
  pausarGiro();
}
function cursorMano(id) {
  mapa.on('mouseenter', id, () => { mapa.getCanvas().style.cursor = 'pointer'; });
  mapa.on('mouseleave', id, () => { mapa.getCanvas().style.cursor = ''; });
}

// ---------------------------------------------------------------- capas
function capaMunicipios(gj) {
  mapa.addSource('municipios', { type: 'geojson', data: gj });
  mapa.addLayer({ id: 'mun-linea', type: 'line', source: 'municipios',
    paint: { 'line-color': '#a0aec0', 'line-width': 1, 'line-opacity': 0.35, 'line-dasharray': [3, 2] } });
  capasMapa.municipios = ['mun-linea'];
  if (conTexto()) {
    const et = { type: 'FeatureCollection', features: gj.features.map(f => ({ type: 'Feature', properties: { t: 'Municipio ' + f.properties.municipio }, geometry: { type: 'Point', coordinates: centroide(f) } })) };
    mapa.addSource('municipios-et', { type: 'geojson', data: et });
    mapa.addLayer({ id: 'mun-et', type: 'symbol', source: 'municipios-et', maxzoom: 12.5,
      layout: { 'text-field': ['get', 't'], 'text-font': FUENTE_TXT_B, 'text-size': 11.5, 'text-letter-spacing': 0.12, 'text-transform': 'uppercase' },
      paint: { 'text-color': 'rgba(203,213,224,.4)', 'text-halo-color': 'rgba(11,18,32,.8)', 'text-halo-width': 1.2 } });
    capasMapa.municipios.push('mun-et');
  }
}

function capaCargas(gj) {
  mapa.addSource('cargas', { type: 'geojson', data: gj });
  mapa.addLayer({ id: 'cargas-relleno', type: 'fill', source: 'cargas',
    paint: { 'fill-color': ['match', ['get', 'zona'], 'Zona A (Res. 1260/08)', '#e53e3e', 'Zona B (Res. 1260/08)', '#ed8936', 'Zona C (Res. 1260/08)', '#ecc94b', '#9f7aea'], 'fill-opacity': 0.1 } }, primeraCapaSimbolos());
  mapa.addLayer({ id: 'cargas-borde', type: 'line', source: 'cargas',
    paint: { 'line-color': ['match', ['get', 'zona'], 'Zona A (Res. 1260/08)', '#fc8181', 'Zona B (Res. 1260/08)', '#f6ad55', 'Zona C (Res. 1260/08)', '#faf089', '#b794f4'], 'line-width': 1.6, 'line-opacity': 0.7 } });
  capasMapa.cargas = ['cargas-relleno', 'cargas-borde'];
  mapa.on('click', 'cargas-relleno', e => {
    if (mapa.queryRenderedFeatures(e.point).some(f => !String(f.layer.id).startsWith('cargas') && capaDatos(f.layer.id))) return;
    abrirPopup(e.lngLat, popupHTML({ titulo: e.features[0].properties.zona, sub: 'Régimen de circulación de vehículos de carga' }));
  });
}
const capaDatos = id => Object.values(capasMapa).some(ls => ls.includes(id));

function capaRecorridos(gj) {
  mapa.addSource('recorridos', { type: 'geojson', data: gj });
  // grosor según salidas por día; la escala por zoom tiene que ser la expresión de más afuera
  const anchoK = k => ['interpolate', ['linear'], ['zoom'], 10, ['interpolate', ['linear'], ['coalesce', ['get', 'salidas'], 50], 20, 0.5 * k, 300, 1.6 * k],
    15, ['interpolate', ['linear'], ['coalesce', ['get', 'salidas'], 50], 20, 1.5 * k, 300, 5 * k]];
  const ancho = anchoK(1);
  mapa.addLayer({ id: 'rec-brillo', type: 'line', source: 'recorridos', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': INDIGO, 'line-width': anchoK(4), 'line-blur': 6, 'line-opacity': 0.08 } }, primeraCapaSimbolos());
  mapa.addLayer({ id: 'rec-linea', type: 'line', source: 'recorridos', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['interpolate', ['linear'], ['coalesce', ['get', 'boletos'], 0], 0, '#4c51bf', 8000, INDIGO, 25000, '#c3dafe'],
      'line-width': ancho, 'line-opacity': 0.42 } }, primeraCapaSimbolos());
  mapa.addLayer({ id: 'rec-sel', type: 'line', source: 'recorridos', filter: ['==', ['get', 'linea'], '__ninguna__'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': AMBAR, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 7], 'line-opacity': 0.95 } });
  capasMapa.recorridos = ['rec-brillo', 'rec-linea', 'rec-sel'];
  mapa.on('click', 'rec-linea', e => {
    if (mapa.queryRenderedFeatures(e.point, { layers: ['buses-pt', 'paradas-col', 'paradas-pt', 'transito-pt'].filter(l => mapa.getLayer(l)) }).length) return;
    mostrarLinea(e.features[0].properties, e.lngLat);
  });
  cursorMano('rec-linea');
}

function mostrarLinea(p, lngLat) {
  resaltarLinea(p.linea);
  const datos = (lineas[p.linea] || {});
  abrirPopup(lngLat, popupHTML({ titulo: `Línea ${p.linea}`, sub: titulo(p.sublinea || datos.sublinea || ''),
    valor: num(datos.boletos ?? p.boletos), unidad: 'boletos por día hábil',
    filas: [['Salidas por día hábil', num(datos.salidas ?? p.salidas)], ['Ómnibus ahora', num(contarLinea(p.linea))]] }));
}
function resaltarLinea(linea) {
  buses.lineaSel = linea;
  if (mapa.getLayer('rec-sel')) mapa.setFilter('rec-sel', ['==', ['get', 'linea'], linea || '__ninguna__']);
  if (mapa.getLayer('buses-pt')) {
    const sel = linea ? ['==', ['get', 'l'], linea] : true;
    mapa.setPaintProperty('buses-pt', 'circle-opacity', linea ? ['case', sel, 1, 0.18] : 1);
    mapa.setPaintProperty('buses-halo', 'circle-opacity', linea ? ['case', sel, 0.55, 0.05] : 0.35);
  }
}
const lineas = {};      // linea -> {salidas, boletos, sublinea}

function capaParadas(gj) {
  const conB = gj.features.filter(f => (f.properties.boletos || 0) > 0);
  const cols = { type: 'FeatureCollection', features: conB.map(f => ({ type: 'Feature', properties: f.properties,
    geometry: { type: 'Polygon', coordinates: hexagono(f.geometry.coordinates, 32) } })) };
  mapa.addSource('paradas', { type: 'geojson', data: gj });
  mapa.addSource('paradas-col', { type: 'geojson', data: cols });
  mapa.addLayer({ id: 'paradas-pt', type: 'circle', source: 'paradas', minzoom: 13,
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 1.6, 17, 5], 'circle-color': '#fbd38d',
      'circle-stroke-color': '#0b1220', 'circle-stroke-width': 1, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.6, 0.85] } });
  mapa.addLayer({ id: 'paradas-col', type: 'fill-extrusion', source: 'paradas-col',
    paint: { 'fill-extrusion-height': 0, 'fill-extrusion-color': ROSA, 'fill-extrusion-opacity': 0.88 } });
  capasMapa.paradas = ['paradas-pt', 'paradas-col'];
  const clic = e => {
    const p = e.features[0].properties, horas = typeof p.horas === 'string' ? JSON.parse(p.horas) : (p.horas || []);
    const h = Math.floor(reloj.min / 60) % 24;
    const ls = String(p.lineas || '').split(' ').filter(Boolean);
    abrirPopup(e.lngLat, popupHTML({ titulo: `${titulo(p.calle)}${p.esquina ? ' y ' + titulo(p.esquina) : ''}`, sub: `Parada ${p.cod} · promedio de un día hábil`,
      valor: num(horas[h] || 0), unidad: `boletos entre las ${h} y las ${h + 1} h`,
      filas: [['Boletos por día', num(p.boletos)], ['Ómnibus que pasan por día', num(p.salidas)]],
      extra: (horas.length ? barras(horas, { color: ROSA, marca: h }) + pieHoras : '')
        + (ls.length ? `<div class="pop-lineas">${ls.map(l => `<span>${l}</span>`).join('')}</div>` : '') }));
  };
  mapa.on('click', 'paradas-col', clic); mapa.on('click', 'paradas-pt', clic);
  cursorMano('paradas-col'); cursorMano('paradas-pt');
}

function capaTransito(gj) {
  mapa.addSource('transito', { type: 'geojson', data: gj });
  mapa.addLayer({ id: 'transito-halo', type: 'circle', source: 'transito',
    paint: { 'circle-radius': 12, 'circle-blur': 0.9, 'circle-opacity': 0.4, 'circle-color': VEL.nd } });
  mapa.addLayer({ id: 'transito-pt', type: 'circle', source: 'transito',
    paint: { 'circle-radius': 4, 'circle-color': VEL.nd, 'circle-stroke-color': '#0b1220', 'circle-stroke-width': 1.5 } });
  capasMapa.transito = ['transito-halo', 'transito-pt'];
  if (conTexto()) {
    mapa.addLayer({ id: 'transito-et', type: 'symbol', source: 'transito', minzoom: 14,
      layout: { 'text-field': '', 'text-font': FUENTE_TXT_B, 'text-size': 11, 'text-offset': [0, 1.3], 'text-anchor': 'top' },
      paint: { 'text-color': '#e8edf5', 'text-halo-color': '#0b1220', 'text-halo-width': 1.4 } });
    capasMapa.transito.push('transito-et');
  }
  mapa.on('click', 'transito-pt', e => {
    const p = e.features[0].properties, h = Math.floor(reloj.min / 60) % 24;
    const vel = typeof p.vel === 'string' ? JSON.parse(p.vel) : (p.vel || []), veh = typeof p.veh === 'string' ? JSON.parse(p.veh) : (p.veh || []);
    const v = vel[h];
    abrirPopup(e.lngLat, popupHTML({ titulo: titulo(p.avenida), sub: `de ${titulo(p.desde)} hacia ${titulo(p.hacia)} · día hábil`,
      valor: num(v), unidad: `km/h a las ${h} h`, estado: [colorVel(v), textoVel(v)],
      filas: [['Vehículos por hora', num(veh[h])], ['Vehículos por día', num(p.veh_dia)], ['Velocidad media (7 a 22 h)', num(p.vel_dia) + ' km/h']],
      extra: (vel.length ? barras(vel, { color: colorVel(p.vel_dia), marca: h }) + pieHoras : '') }));
  });
  cursorMano('transito-pt');
}

function capaBici(circ, estac) {
  if (circ) {
    mapa.addSource('bicicircuitos', { type: 'geojson', data: circ });
    const col = ['match', ['get', 'tipo'], 'Bicisenda', BICI.Bicisenda, 'Ciclovía', BICI['Ciclovía'], 'Calle 30', BICI['Calle 30'], '#a0aec0'];
    mapa.addLayer({ id: 'bici-brillo', type: 'line', source: 'bicicircuitos', filter: ['==', ['get', 'activo'], true],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': col, 'line-width': 9, 'line-blur': 7, 'line-opacity': 0.3 } }, primeraCapaSimbolos());
    mapa.addLayer({ id: 'bici-linea', type: 'line', source: 'bicicircuitos', filter: ['==', ['get', 'activo'], true],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': col, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.6, 15, 4] } });
    mapa.addLayer({ id: 'bici-plan', type: 'line', source: 'bicicircuitos', filter: ['!=', ['get', 'activo'], true],
      paint: { 'line-color': col, 'line-width': 2, 'line-dasharray': [1, 2], 'line-opacity': 0.7 } });
    capasMapa.bicicircuitos = ['bici-brillo', 'bici-linea', 'bici-plan'];
    mapa.on('click', 'bici-linea', e => abrirPopup(e.lngLat, popupHTML({ titulo: e.features[0].properties.tipo, sub: 'Bicicircuito de la Intendencia' })));
    cursorMano('bici-linea');
  }
  if (estac) {
    mapa.addSource('bicicletarios', { type: 'geojson', data: estac });
    mapa.addLayer({ id: 'bicicletarios-pt', type: 'circle', source: 'bicicletarios', minzoom: 11.5,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 6], 'circle-color': '#0b1220', 'circle-stroke-color': BICI['Ciclovía'], 'circle-stroke-width': 2 } });
    capasMapa.bicicletarios = ['bicicletarios-pt'];
    mapa.on('click', 'bicicletarios-pt', e => { const p = e.features[0].properties;
      abrirPopup(e.lngLat, popupHTML({ titulo: p.nombre || 'Bicicletario', sub: `Bicicletario · ${String(p.ubicacion || '').toLowerCase()}`,
        valor: num(p.modulos), unidad: 'módulos', filas: [['Estado', p.estado || '—']] })); });
    cursorMano('bicicletarios-pt');
  }
}

function capaSiniestros(gj) {
  mapa.addSource('siniestros', { type: 'geojson', data: gj });
  mapa.addLayer({ id: 'sin-calor', type: 'heatmap', source: 'siniestros', maxzoom: 15.5,
    paint: { 'heatmap-weight': ['case', ['==', ['get', 'grave'], 1], 1, 0.35],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 1.4],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 12, 12, 15, 22],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, 'rgba(251,179,21,.2)', 0.45, 'rgba(241,138,89,.5)', 0.7, 'rgba(220,60,61,.75)', 1, '#feb2b2'],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.75, 15.5, 0] } }, primeraCapaSimbolos());
  mapa.addLayer({ id: 'sin-pt', type: 'circle', source: 'siniestros', minzoom: 13.5,
    paint: { 'circle-radius': ['case', ['==', ['get', 'grave'], 1], 6, 3.5], 'circle-color': ['case', ['==', ['get', 'grave'], 1], '#dc3c3d', '#f18a59'],
      'circle-stroke-color': '#0b1220', 'circle-stroke-width': 1, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.3, 0.9] } },
    mapa.getLayer('buses-estela') ? 'buses-estela' : undefined);
  capasMapa.siniestros = ['sin-calor', 'sin-pt'];
  mapa.on('click', 'sin-pt', e => { const p = e.features[0].properties;
    abrirPopup(e.lngLat, popupHTML({ titulo: titulo(p.tipo), sub: `${p.fecha} · ${p.hora} h`, estado: [p.grave ? '#dc3c3d' : '#f18a59', titulo(p.resultado)],
      filas: [['Rol', titulo(p.rol)], ['Vehículo', titulo(p.vehiculo)]] })); });
  cursorMano('sin-pt');
}

function capaRecargas(gj) {
  mapa.addSource('recargas', { type: 'geojson', data: gj });
  mapa.addLayer({ id: 'recargas-pt', type: 'circle', source: 'recargas',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 16, 6], 'circle-color': '#63b3ed', 'circle-opacity': 0.8,
      'circle-stroke-color': '#0b1220', 'circle-stroke-width': 1 } }, mapa.getLayer('buses-estela') ? 'buses-estela' : undefined);
  capasMapa.recargas = ['recargas-pt'];
  mapa.on('click', 'recargas-pt', e => { const p = e.features[0].properties;
    abrirPopup(e.lngLat, popupHTML({ titulo: titulo(p.nombre), sub: p.direccion || '', filas: [['Servicios', p.servicios || '—'], ['Horario', String(p.horarios || '—').toLowerCase()]] })); });
  cursorMano('recargas-pt');
}

// ---------------------------------------------------------------- ómnibus animados
// Cada viaje: [variante, minuto de salida, duración]. Cada variante: secuencia de paradas.
// La posición se interpola sobre la línea que une las paradas, a velocidad constante.
function prepararBuses(d) {
  const P = d.paradas, vars = {};
  for (const [cod, v] of Object.entries(d.variantes)) {
    const pts = v.s.map(i => P[i]).filter(Boolean);
    if (pts.length < 2) continue;
    const acum = [0];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1], [x2, y2] = pts[i], kx = Math.cos(y1 * Math.PI / 180);
      acum.push(acum[i - 1] + Math.hypot((x2 - x1) * kx, y2 - y1));
    }
    vars[cod] = { l: v.l, pts, acum, largo: acum[acum.length - 1] || 1e-9 };
  }
  const viajes = d.viajes.filter(v => vars[v[0]]);
  return { vars, viajes };
}
function posicion(v, k) {
  const objetivo = k * v.largo, a = v.acum;
  let lo = 0, hi = a.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= objetivo) lo = m; else hi = m; }
  const seg = (a[hi] - a[lo]) || 1e-9, f = (objetivo - a[lo]) / seg, p = v.pts[lo], q = v.pts[hi];
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
}
const fBus = { type: 'FeatureCollection', features: [] }, fEstela = { type: 'FeatureCollection', features: [] };
function calcularBuses(t) {
  const b = buses.actual;
  if (!b) return 0;
  const feats = [], estelas = [], porLinea = {};
  for (const [cod, ini, dur] of b.viajes) {
    let k = -1;
    for (const tt of [t, t + 1440, t - 1440]) { if (tt >= ini && tt < ini + dur) { k = (tt - ini) / dur; break; } }
    if (k < 0) continue;
    const v = b.vars[cod];
    const pos = posicion(v, k), cola = posicion(v, Math.max(0, k - 1.6 / dur));
    feats.push({ type: 'Feature', properties: { l: v.l, c: cod }, geometry: { type: 'Point', coordinates: pos } });
    estelas.push({ type: 'Feature', properties: { l: v.l }, geometry: { type: 'LineString', coordinates: [cola, pos] } });
    porLinea[v.l] = (porLinea[v.l] || 0) + 1;
  }
  fBus.features = feats; fEstela.features = estelas; buses.porLinea = porLinea;
  return feats.length;
}
const contarLinea = l => (buses.porLinea || {})[l] || 0;
function capaBuses() {
  mapa.addSource('buses-estela', { type: 'geojson', data: fEstela });
  mapa.addSource('buses', { type: 'geojson', data: fBus });
  mapa.addLayer({ id: 'buses-estela', type: 'line', source: 'buses-estela', layout: { 'line-cap': 'round' },
    paint: { 'line-color': AMBAR, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 15, 4], 'line-opacity': 0.45, 'line-blur': 1 } });
  mapa.addLayer({ id: 'buses-halo', type: 'circle', source: 'buses',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 15, 14], 'circle-color': AMBAR, 'circle-blur': 1, 'circle-opacity': 0.35 } });
  mapa.addLayer({ id: 'buses-pt', type: 'circle', source: 'buses',
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 13, 3, 16, 6], 'circle-color': '#fffaf0',
      'circle-stroke-color': AMBAR, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 15, 2] } });
  capasMapa.buses = ['buses-estela', 'buses-halo', 'buses-pt'];
  if (conTexto()) {
    mapa.addLayer({ id: 'buses-et', type: 'symbol', source: 'buses', minzoom: 14.2,
      layout: { 'text-field': ['get', 'l'], 'text-font': FUENTE_TXT_B, 'text-size': 10.5, 'text-offset': [0, -1.2], 'text-allow-overlap': false },
      paint: { 'text-color': '#fbd38d', 'text-halo-color': '#0b1220', 'text-halo-width': 1.3 } });
    capasMapa.buses.push('buses-et');
  }
  mapa.on('click', 'buses-pt', e => {
    const p = e.features[0].properties;
    mostrarLinea({ linea: p.l }, e.features[0].geometry.coordinates);
  });
  cursorMano('buses-pt');
}
async function cargarBuses(tipo) {
  if (!buses.datos[tipo]) buses.datos[tipo] = cargar(`data/buses_${tipo}.json`).then(prepararBuses).catch(e => { console.warn(e); return null; });
  const d = await buses.datos[tipo];
  if (reloj.tipo === tipo) { buses.actual = d; pintarReloj(true); }
}

// ---------------------------------------------------------------- reloj del día
let ultimoCuadro = 0, ultimoT = null;
function bucle(t) {
  const dt = ultimoT == null ? 0 : Math.min(0.25, (t - ultimoT) / 1000);
  ultimoT = t;
  if (giroActivo && !mapa.isMoving()) mapa.setBearing(mapa.getBearing() - GIRO_GRADOS_POR_SEG * dt);
  if (reloj.vivo) { const a = ahoraMVD(); reloj.min = a.min; }
  else if (reloj.reproduciendo) reloj.min = (reloj.min + MIN_POR_SEG_REPRODUCIR * dt) % 1440;
  // los ómnibus se recalculan unas 25 veces por segundo
  if (t - ultimoCuadro > (reloj.reproduciendo ? 40 : 120)) { ultimoCuadro = t; pintarReloj(); }
  requestAnimationFrame(bucle);
}

function pintarReloj(forzar = false) {
  const m = reloj.min;
  $('#r-texto').textContent = hhmm(m);
  const r = $('#r-rango'); if (document.activeElement !== r) r.value = Math.floor(m);
  // ómnibus
  if (buses.actual && mapa.getSource('buses')) {
    buses.n = calcularBuses(m);
    mapa.getSource('buses').setData(fBus); mapa.getSource('buses-estela').setData(fEstela);
    $('#kpi-buses').textContent = num(buses.n);
  }
  // capas por hora: se interpola entre una hora y la siguiente para que el cambio sea suave
  const hf = m / 60, h0 = Math.floor(hf) % 24, h1 = (h0 + 1) % 24, f = hf - Math.floor(hf);
  const clave = Math.round(hf * 12);        // cada 5 minutos
  if (!forzar && clave === horaPintada) return;
  horaPintada = clave;
  const mezcla = prop => ['+', ['*', 1 - f, ['coalesce', ['at', h0, ['get', prop]], 0]], ['*', f, ['coalesce', ['at', h1, ['get', prop]], 0]]];
  const enDiaHabil = reloj.tipo === 1;
  if (mapa.getLayer('paradas-col')) {
    const b = mezcla('horas');
    mapa.setPaintProperty('paradas-col', 'fill-extrusion-height', ['*', enDiaHabil ? 1 : 0.55, ['*', 26, ['sqrt', b]]]);
    mapa.setPaintProperty('paradas-col', 'fill-extrusion-color', ['interpolate', ['linear'], b, 0, '#553c9a', 40, '#b83280', 150, ROSA, 400, '#fbd38d']);
  }
  if (mapa.getLayer('transito-pt')) {
    const v = ['at', h0, ['get', 'vel']], q = ['coalesce', ['at', h0, ['get', 'veh']], 0];
    const col = ['case', ['==', ['typeof', v], 'number'], ['step', v, VEL.lento, 15, VEL.medio, 25, VEL.fluido, 35, VEL.rapido], VEL.nd];
    const radK = k => ['interpolate', ['linear'], ['zoom'], 10, ['interpolate', ['linear'], q, 0, 2.5 * k, 1500, 6 * k], 15, ['interpolate', ['linear'], q, 0, 4 * k, 1500, 12 * k]];
    const rad = radK(1);
    mapa.setPaintProperty('transito-pt', 'circle-color', col); mapa.setPaintProperty('transito-pt', 'circle-radius', rad);
    mapa.setPaintProperty('transito-halo', 'circle-color', col);
    mapa.setPaintProperty('transito-halo', 'circle-radius', radK(2.6));
    if (mapa.getLayer('transito-et')) mapa.setLayoutProperty('transito-et', 'text-field',
      ['case', ['==', ['typeof', v], 'number'], ['concat', ['to-string', v], ' km/h'], '']);
  }
  // indicadores que dependen de la hora
  const vi = meta.capas.viajes || {}, tr = meta.capas.transito || {};
  if (vi.por_hora) {
    const b = vi.por_hora[h0] * (1 - f) + vi.por_hora[h1] * f;
    $('#kpi-boletos').textContent = compacto(b);
    $('#kpi-boletos-pie').textContent = enDiaHabil ? `${compacto(vi.boletos_dia)} por día hábil · ${vi.mes}` : `día hábil de ${vi.mes} (no hay datos por tipo de día)`;
  }
  if (tr.vel_red) {
    const a = tr.vel_red[h0], b = tr.vel_red[h1];
    $('#kpi-vel').textContent = a == null ? '—' : num(b == null ? a : a * (1 - f) + b * f, 1);
    $('#kpi-vel-pie').textContent = `día hábil · ${tr.mes || ''}`;
  }
}

function dibujarPerfil() {
  const ph = (meta.capas.viajes || {}).por_hora;
  if (!ph) return;
  const m = Math.max(...ph), w = 240 / 24;
  $('#r-perfil').innerHTML = `<defs><linearGradient id="gp" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${ROSA}" stop-opacity=".85"/><stop offset="1" stop-color="${AMBAR}" stop-opacity=".25"/></linearGradient></defs>`
    + ph.map((v, i) => `<rect x="${(i * w + 0.8).toFixed(1)}" y="${(32 - (v / m) * 30).toFixed(1)}" width="${(w - 1.6).toFixed(1)}" height="${((v / m) * 30).toFixed(1)}" rx="1.5" fill="url(#gp)"/>`).join('');
}

const ICO_PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
const ICO_PAUSA = '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>';
function estadoReloj() {
  $('#r-play').innerHTML = reloj.reproduciendo ? ICO_PAUSA : ICO_PLAY;
  $('#r-play').setAttribute('aria-label', reloj.reproduciendo ? 'Pausar' : 'Reproducir el día');
  $('#r-play').title = reloj.reproduciendo ? 'Pausar' : 'Reproducir el día (2 minutos)';
  $('#r-ahora').classList.toggle('vivo-on', reloj.vivo);
  $('#r-dia').value = String(reloj.tipo);
  document.body.classList.toggle('pasado', !reloj.vivo);
}
function armarReloj() {
  const a = ahoraMVD(); reloj.min = a.min; reloj.tipo = a.tipo;
  $('#r-play').addEventListener('click', () => {
    reloj.reproduciendo = !reloj.reproduciendo; reloj.vivo = false; estadoReloj();
  });
  $('#r-rango').addEventListener('input', e => { reloj.vivo = false; reloj.reproduciendo = false; reloj.min = +e.target.value; estadoReloj(); pintarReloj(); });
  $('#r-ahora').addEventListener('click', () => {
    const n = ahoraMVD(); reloj.vivo = true; reloj.reproduciendo = false;
    if (reloj.tipo !== n.tipo) { reloj.tipo = n.tipo; cargarBuses(n.tipo); }
    estadoReloj(); pintarReloj(true);
  });
  $('#r-dia').addEventListener('change', e => {
    reloj.tipo = +e.target.value; reloj.vivo = false; estadoReloj(); cargarBuses(reloj.tipo); pintarReloj(true);
  });
  estadoReloj();
}

// ---------------------------------------------------------------- panel de capas
const CAPAS = [
  { id: 'buses', nombre: 'Ómnibus', sub: 'Según el horario del día', ico: 'bus', color: AMBAR, on: true,
    desc: 'Cada punto es un ómnibus del STM ubicado según el horario teórico que publica la Intendencia (no es GPS). Tocá uno para ver su línea. Usá el reloj de abajo para recorrer el día.',
    leyenda: [[AMBAR, 'ómnibus en viaje']] },
  { id: 'paradas', nombre: 'Boletos por parada', sub: 'Ascensos por hora', ico: 'parada', color: ROSA, on: true,
    desc: 'La altura de cada columna es la cantidad de boletos que se cortan en esa parada a la hora del reloj, en un día hábil promedio del último mes publicado.',
    rampa: { colores: ['#553c9a', '#b83280', ROSA, '#fbd38d'], marcas: ['0', '40', '150', '400+ por hora'] } },
  { id: 'recorridos', nombre: 'Recorridos', sub: 'Líneas de ómnibus', ico: 'ruta', color: INDIGO, on: true,
    desc: 'El grosor de cada recorrido crece con las salidas por día y el color, con los boletos que vende la línea.',
    rampa: { colores: ['#4c51bf', INDIGO, '#c3dafe'], marcas: ['pocos boletos', '', 'muchos'] } },
  { id: 'transito', nombre: 'Tránsito en avenidas', sub: 'Velocidad a la hora del reloj', ico: 'auto', color: VEL.fluido, on: true,
    desc: 'Sensores de la Intendencia en las principales avenidas. El color es la velocidad promedio y el tamaño, los vehículos por hora, en días hábiles.',
    leyenda: [[VEL.lento, '< 15 km/h'], [VEL.medio, '15–25'], [VEL.fluido, '25–35'], [VEL.rapido, '> 35'], [VEL.nd, 'sin dato']] },
  { id: 'bicicircuitos', nombre: 'Bicicircuitos', sub: 'Bicisendas, ciclovías y calles 30', ico: 'bici', color: BICI['Ciclovía'], on: true,
    desc: 'Red para bicicletas de la Intendencia. En punteado, tramos planificados o en obra.',
    leyenda: Object.entries(BICI).map(([k, c]) => [c, k]) },
  { id: 'bicicletarios', nombre: 'Bicicletarios', sub: 'Estacionamiento de bicis', ico: 'estac', color: BICI['Ciclovía'], on: false,
    desc: 'Estacionamientos públicos para bicicletas. Aparecen al acercarte.', leyenda: [[BICI['Ciclovía'], 'bicicletario']] },
  { id: 'siniestros', nombre: 'Siniestros de tránsito', sub: 'Personas lesionadas', ico: 'alerta', color: '#f18a59', on: false,
    carga: 'data/siniestros.geojson', crear: gj => capaSiniestros(gj),
    desc: 'Mapa de calor de las personas lesionadas en siniestros de tránsito. Los casos graves y fatales pesan más. Al acercarte aparece cada caso.',
    leyenda: [['#f18a59', 'herido leve'], ['#dc3c3d', 'grave o fallecido']] },
  { id: 'recargas', nombre: 'Recarga STM', sub: 'Locales de recarga de la tarjeta', ico: 'tarjeta', color: '#63b3ed', on: false,
    carga: 'data/recargas.geojson', crear: gj => capaRecargas(gj),
    desc: 'Locales donde se puede recargar o tramitar la tarjeta STM.', leyenda: [['#63b3ed', 'local de recarga']] },
  { id: 'cargas', nombre: 'Circulación de carga', sub: 'Zonas con restricciones', ico: 'camion', color: '#f6ad55', on: false,
    desc: 'Zonas del régimen de circulación de vehículos de carga (resoluciones 1260/08 y 836/12).',
    leyenda: [['#fc8181', 'Zona A'], ['#f6ad55', 'Zona B'], ['#faf089', 'Zona C'], ['#b794f4', 'Subzona céntrica']] },
  { id: 'municipios', nombre: 'Municipios', sub: 'Límites', ico: 'limites', color: '#a0aec0', on: true,
    desc: 'Límites de los ocho municipios de Montevideo.', leyenda: [['#a0aec0', 'límite']] },
];

// las capas apagadas al inicio y pesadas se bajan recién cuando se encienden
const cargando = {};
function mostrarCapa(id, ver) {
  const def = CAPAS.find(c => c.id === id);
  if (ver && def && def.carga && !capasMapa[id]) {
    cargando[id] ??= cargar(def.carga).then(gj => { def.crear(gj); mostrarCapa(id, document.querySelector(`#capa-${id} input`)?.checked ?? true); })
      .catch(e => { console.warn(e); const c = document.querySelector(`#capa-${id} .capa-desc`); if (c) c.insertAdjacentHTML('afterend', '<p class="capa-error">No se pudo cargar esta capa.</p>'); });
    return;
  }
  (capasMapa[id] || []).forEach(l => mapa.getLayer(l) && mapa.setLayoutProperty(l, 'visibility', ver ? 'visible' : 'none'));
  const chk = document.querySelector(`#capa-${id} input`); if (chk) chk.checked = ver;
}

function extraCapa(id) {
  const c = meta.capas || {};
  if (id === 'paradas' && c.viajes && c.viajes.por_hora) {
    return `<p class="capa-dato"><b>${compacto(c.viajes.boletos_dia)}</b> boletos por día hábil en ${c.viajes.mes}</p>`
      + barras(c.viajes.por_hora, { color: ROSA }) + pieHoras;
  }
  if (id === 'transito' && c.transito && c.transito.vel_red) {
    return `<p class="capa-dato">Velocidad media de la red por hora · ${c.transito.mes || ''}</p>`
      + barras(c.transito.vel_red, { color: VEL.fluido }) + pieHoras;
  }
  if (id === 'bicicircuitos' && datosBici && datosBici.dias) {
    const d = datosBici.dias;
    return `<p class="capa-dato">Conteo de la ciclovía, últimos ${d.length} días con datos (hasta el ${fechaLarga(d[d.length - 1][0])})</p>`
      + barras(d.map(x => x[1] + x[2]), { color: BICI['Ciclovía'] })
      + `<div class="mini-pie"><span>${fechaLarga(d[0][0]).slice(0, 5)}</span><span>${fechaLarga(d[d.length - 1][0]).slice(0, 5)}</span></div>`;
  }
  if (id === 'siniestros' && c.siniestros) return `<p class="capa-dato">Datos de ${c.siniestros.anio}, el último año publicado.</p>`;
  return '';
}

function armarPanel(fallidas) {
  const cont = $('#capas');
  CAPAS.forEach((c, i) => {
    if (c.id !== 'buses' && !c.carga && !capasMapa[c.id]) return;
    const info = (meta.capas || {})[c.id] || {};
    const div = document.createElement('section');
    div.className = 'capa' + (i === 0 ? ' abierta' : ''); div.id = 'capa-' + c.id;
    const ley = c.rampa
      ? `<div class="leyenda rampa"><div class="barra" style="background:linear-gradient(90deg,${c.rampa.colores.join(',')})"></div><div class="marcas">${c.rampa.marcas.map(m => `<span>${m}</span>`).join('')}</div></div>`
      : `<div class="leyenda">${c.leyenda.map(([col, t]) => `<span><i style="background:${col}"></i>${t}</span>`).join('')}</div>`;
    div.innerHTML = `
      <div class="capa-cab">
        <span class="capa-ico" style="color:${c.color}">${ICONOS[c.ico]}</span>
        <span class="capa-tit">${c.nombre}<small>${c.sub}</small></span>
        <label class="interruptor" title="Mostrar u ocultar"><input type="checkbox" ${c.on ? 'checked' : ''} aria-label="Mostrar ${c.nombre}"><span></span></label>
      </div>
      <div class="capa-cuerpo"><div>
        <p class="capa-desc">${c.desc}</p>
        ${fallidas.has(c.id) || info.ok === false ? '<p class="capa-error">No se pudo actualizar en la última corrida.</p>' : ''}
        ${ley}
        ${extraCapa(c.id)}
      </div></div>`;
    div.querySelector('.capa-cab').addEventListener('click', ev => { if (!ev.target.closest('.interruptor')) div.classList.toggle('abierta'); });
    div.querySelector('input').addEventListener('change', ev => mostrarCapa(c.id, ev.target.checked));
    cont.appendChild(div);
    mostrarCapa(c.id, c.on);
  });
}

function armarKPIs() {
  const destinos = { buses: null, paradas: 'paradas', transito: 'transito', bicicircuitos: 'bicicircuitos' };
  document.querySelectorAll('.kpi').forEach(k => k.addEventListener('click', () => {
    const id = k.dataset.capa;
    mostrarCapa(id, true);
    document.querySelectorAll('.capa').forEach(c => c.classList.toggle('abierta', c.id === 'capa-' + id));
    document.getElementById('capa-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    pausarGiro();
    const fuente = destinos[id] && mapa.getSource(destinos[id]);
    if (id === 'buses' || !fuente) { mapa.flyTo(vista({ zoom: esMovil() ? 11.2 : 12.2, center: [-56.18, -34.89], pitch: en3D ? 60 : 0, duration: reducirMov ? 0 : 2200 })); return; }
    const gj = fuente._data || fuente.serialize().data;
    if (!gj || !gj.features) return;
    const b = new maplibregl.LngLatBounds();
    gj.features.forEach(f => { const g = f.geometry; (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : g.coordinates.flat()).forEach(c => b.extend(c)); });
    mapa.fitBounds(b, { padding: margenes(), maxZoom: 13.5, pitch: en3D ? 55 : 0, duration: reducirMov ? 0 : 2200 });
  }));
}
function margenes() {
  if (!esMovil()) return { top: 240, bottom: 110, left: 60, right: 400 };
  const cab = document.getElementById('cabecera').getBoundingClientRect();
  return { top: Math.round(cab.bottom) + 30, bottom: 150, left: 30, right: 70 };
}

// ---------------------------------------------------------------- cámara
function pausarGiro() { giroActivo = false; actualizarBotones(); }
function actualizarBotones() {
  $('#btn-giro').classList.toggle('activo', giroActivo); $('#btn-giro').setAttribute('aria-pressed', giroActivo);
  $('#btn-3d').classList.toggle('activo', en3D); $('#btn-3d').setAttribute('aria-pressed', en3D); $('#btn-3d').textContent = en3D ? '3D' : '2D';
}
function controlesCamara() {
  ['mousedown', 'touchstart', 'wheel', 'dragstart'].forEach(ev => mapa.on(ev, pausarGiro));
  $('#btn-giro').addEventListener('click', () => { giroActivo = !giroActivo; actualizarBotones(); });
  $('#btn-3d').addEventListener('click', () => { en3D = !en3D; actualizarBotones(); mapa.easeTo({ pitch: en3D ? VISTA.pitch : 0, bearing: en3D ? mapa.getBearing() : 0, duration: 1200 }); });
  $('#btn-centro').addEventListener('click', () => mapa.flyTo(vista({ pitch: en3D ? VISTA.pitch : 0, duration: reducirMov ? 0 : 2500 })));
  const tir = $('#panel-tirador');
  tir.addEventListener('click', () => {
    if (!esMovil()) return;
    const cerrado = $('#panel').classList.toggle('cerrado'); tir.setAttribute('aria-expanded', String(!cerrado));
    if (!cerrado) plegarCab(true);
  });
  if (esMovil()) { $('#panel').classList.add('cerrado'); tir.setAttribute('aria-expanded', 'false'); }
  const pleg = $('#cab-plegar');
  const plegarCab = c => { $('#cabecera').classList.toggle('compacta', c); pleg.setAttribute('aria-expanded', String(!c)); };
  pleg.addEventListener('click', () => plegarCab(!$('#cabecera').classList.contains('compacta')));
  if (esMovil()) plegarCab(true);
  actualizarBotones();
}

// ---------------------------------------------------------------- arranque
let datosBici = null;
async function iniciar() {
  armarReloj();
  const estilo = await elegirEstilo();
  mapa = new maplibregl.Map({ container: 'map', style: estilo, ...INICIO, maxPitch: 75, antialias: true,
    attributionControl: { compact: true, customAttribution: 'Datos: Intendencia de Montevideo' } });
  window.mapaMVD = mapa;
  window.movilidad = { reloj, buses, pintarReloj };      // para la consola y para grabar videos
  mapa.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'bottom-left');

  const archivos = { municipios: 'data/municipios.geojson', recorridos: 'data/recorridos.geojson', paradas: 'data/paradas.geojson',
    transito: 'data/transito.geojson', bicicircuitos: 'data/bicicircuitos.geojson', bicicletarios: 'data/bicicletarios.geojson',
    cargas: 'data/cargas.geojson', bici: 'data/bici.json' };
  const claves = Object.keys(archivos);
  const promDatos = Promise.allSettled(claves.map(k => cargar(archivos[k])));
  const promMeta = cargar('data/meta.json').catch(() => ({ capas: {} }));
  cargarBuses(reloj.tipo);
  await new Promise(r => { if (mapa.isStyleLoaded()) r(); else mapa.once('style.load', r); });
  agregarCielo(); agregarEdificios();
  const res = await promDatos; meta = await promMeta;
  const d = {}, fallidas = new Set();
  res.forEach((r, i) => { if (r.status === 'fulfilled') d[claves[i]] = r.value; else { fallidas.add(claves[i]); console.warn(r.reason); } });
  datosBici = d.bici || null;

  if (d.recorridos) d.recorridos.features.forEach(f => { const p = f.properties; if (!lineas[p.linea]) lineas[p.linea] = { salidas: p.salidas, boletos: p.boletos, sublinea: p.sublinea }; });
  if (d.cargas) capaCargas(d.cargas);
  if (d.municipios) capaMunicipios(d.municipios);
  if (d.recorridos) capaRecorridos(d.recorridos);
  if (d.bicicircuitos || d.bicicletarios) capaBici(d.bicicircuitos, d.bicicletarios);
  if (d.paradas) capaParadas(d.paradas);
  if (d.transito) capaTransito(d.transito);
  capaBuses();
  armarPanel(fallidas); armarKPIs(); controlesCamara(); dibujarPerfil();

  // textos fijos de la cabecera
  if (meta.actualizado) $('#actualizado').textContent = `Datos abiertos de la Intendencia · actualizado ${fechaLarga(meta.actualizado)}`;
  if (datosBici) { animarNumero($('#kpi-bici'), datosBici.promedio_habil); $('#kpi-bici-pie').textContent = `ciclovía, día hábil · hasta ${fechaLarga(meta.capas.bici?.fecha_datos || datosBici.dias.at(-1)[0])}`; }
  pintarReloj(true);

  document.getElementById('intro').classList.add('fuera');
  document.body.classList.add('listo');
  mapa.flyTo(vista({ duration: reducirMov ? 0 : 4200, essential: true, curve: 1.5 }));
  let enMarcha = false;
  const arrancar = () => { if (!enMarcha) { enMarcha = true; requestAnimationFrame(bucle); } };
  mapa.once('moveend', arrancar);
  setTimeout(arrancar, 5000);
}

iniciar().catch(e => { console.error(e); $('#intro p').textContent = 'No se pudo cargar el mapa. Probá recargar la página.'; });
})();
