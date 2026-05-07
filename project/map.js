/* ============================================================
   LA County Motorcycle Corridors — real-map renderer
   ============================================================ */

const CORRIDORS = [
  // Each corridor lists OSM 'ref' values to match relations/ways.
  // Color tier: 5 (deepest) -> 1 (lightest). Illustrative ranking;
  // swap with real SWITRS counts when available.
  { key: 'I-5',    refs: ['I 5'],   tier: 5, label: 'Interstate 5',       sub: 'Golden State Fwy',           shield: 'interstate', num: '5'   },
  { key: 'I-10',   refs: ['I 10'],  tier: 5, label: 'Interstate 10',      sub: 'Santa Monica / San Bernardino Fwy', shield: 'interstate', num: '10'  },
  { key: 'SR-1',   refs: ['SR 1','CA 1'],  tier: 4, label: 'Pacific Coast Highway', sub: 'State Route 1',          shield: 'state',      num: '1'   },
  { key: 'I-405',  refs: ['I 405'], tier: 4, label: 'Interstate 405',     sub: 'San Diego Fwy',              shield: 'interstate', num: '405' },
  { key: 'I-110',  refs: ['I 110'], tier: 3, label: 'Interstate 110',     sub: 'Harbor Fwy',                 shield: 'interstate', num: '110' },
  { key: 'I-210',  refs: ['I 210'], tier: 3, label: 'Interstate 210',    sub: 'Foothill Fwy',               shield: 'interstate', num: '210' },
  { key: 'SR-2',   refs: ['SR 2','CA 2'],  tier: 3, label: 'Angeles Crest Highway', sub: 'State Route 2',           shield: 'state',      num: '2'   },
  { key: 'SR-91',  refs: ['SR 91','CA 91'],tier: 2, label: 'State Route 91',  sub: 'Artesia / Riverside Fwy',    shield: 'state',      num: '91'  },
  { key: 'SR-14',  refs: ['SR 14','CA 14'],tier: 2, label: 'State Route 14',  sub: 'Antelope Valley Fwy',        shield: 'state',      num: '14'  },
  { key: 'SR-39',  refs: ['SR 39','CA 39'],tier: 1, label: 'State Route 39',  sub: 'San Gabriel Canyon Rd',      shield: 'state',      num: '39'  },
];

const TIER_COLOR = {
  1: '#F2C9C4',
  2: '#E8A39C',
  3: '#D97A72',
  4: '#C9554F',
  5: '#B8312F',
};
const TIER_WIDTH = { 1: 3, 2: 3.2, 3: 3.5, 4: 3.8, 5: 4.2 };

const CITIES = [
  { name: 'Los Angeles',   lat: 34.0522, lon: -118.2437, anchor: [10, -4] },
  { name: 'Santa Monica',  lat: 34.0195, lon: -118.4912, anchor: [10, -4] },
  { name: 'Long Beach',    lat: 33.7701, lon: -118.1937, anchor: [10, -4] },
  { name: 'Pasadena',      lat: 34.1478, lon: -118.1445, anchor: [10, -4] },
  { name: 'Santa Clarita', lat: 34.3917, lon: -118.5426, anchor: [10, -4] },
  { name: 'Northridge',    lat: 34.2283, lon: -118.5369, anchor: [-90, -4] },
  { name: 'Malibu',        lat: 34.0259, lon: -118.7798, anchor: [10, -4] },
  { name: 'Pomona',        lat: 34.0551, lon: -117.7525, anchor: [10, -4] },
  { name: 'Lancaster',     lat: 34.6868, lon: -118.1542, anchor: [10, -4] },
  { name: 'Palmdale',      lat: 34.5794, lon: -118.1165, anchor: [10, -4] },
];

const NEIGHBOR_LABELS = [
  { name: 'Kern County',          lat: 34.79,  lon: -118.50 },
  { name: 'Ventura County',       lat: 34.30,  lon: -118.93 },
  { name: 'San Bernardino County',lat: 34.20,  lon: -117.68 },
  { name: 'Orange County',        lat: 33.78,  lon: -117.85 },
];

/* ---------------------------------------------------------------
   Init Leaflet — locked framing, no controls, editorial basemap.
   --------------------------------------------------------------- */
const map = L.map('map', {
  zoomControl: false,
  attributionControl: false,
  scrollWheelZoom: false,
  doubleClickZoom: false,
  boxZoom: false,
  dragging: false,
  touchZoom: false,
  keyboard: false,
  zoomSnap: 0.05,
  zoomDelta: 0.05,
});

// CARTO Positron — light gray editorial basemap (free, no API key)
L.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', {
  subdomains: 'abcd',
  maxZoom: 18,
}).addTo(map);

// Frame on LA County. Bounds tuned so the county fills the 16:9 frame
// with the bottom-left legend / right stat-card areas clearing land.
const LA_BOUNDS = L.latLngBounds(
  [33.40, -119.10],   // SW
  [34.92, -117.55]    // NE
);
map.fitBounds(LA_BOUNDS, { padding: [0, 0], animate: false });

/* ---------------------------------------------------------------
   Fetch geography
   --------------------------------------------------------------- */
const COUNTY_URL = 'https://services.arcgis.com/RmCCgQtiZLDFtsAn/arcgis/rest/services/LA_County_Boundary/FeatureServer/2/query?where=1%3D1&outFields=*&outSR=4326&f=geojson';

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];

// Build Overpass QL for all corridor refs across LA County bbox.
function buildOverpassQuery() {
  const bbox = '33.40,-119.10,34.92,-117.55';
  const allRefs = CORRIDORS.flatMap(c => c.refs);
  // De-dup
  const refs = [...new Set(allRefs)];
  const refRegex = refs.map(r => r.replace(/ /g, '\\s')).join('|');
  return `
    [out:json][timeout:60];
    (
      way["highway"~"motorway|trunk|primary"]["ref"~"^(${refRegex})$"](${bbox});
      relation["type"="route"]["route"="road"]["ref"~"^(${refRegex})$"](${bbox});
    );
    out geom;
  `;
}

async function fetchOverpass() {
  const query = buildOverpassQuery();
  for (const url of OVERPASS_URLS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!r.ok) throw new Error('Overpass HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      console.warn('Overpass endpoint failed:', url, e);
    }
  }
  throw new Error('All Overpass endpoints failed');
}

async function fetchCounty() {
  // Try LA County GeoHub first
  const candidates = [
    COUNTY_URL,
    // Fallback: US Census TIGER county boundary for LA County (06037)
    'https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Counties_Generalized_Boundaries/FeatureServer/0/query?where=GEOID%3D%2706037%27&outFields=*&outSR=4326&f=geojson',
  ];
  for (const url of candidates) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('County HTTP ' + r.status);
      const j = await r.json();
      if (j && j.features && j.features.length) return j;
    } catch (e) {
      console.warn('County endpoint failed:', url, e);
    }
  }
  throw new Error('All county endpoints failed');
}

/* ---------------------------------------------------------------
   Render
   --------------------------------------------------------------- */
function whichCorridor(ref) {
  if (!ref) return null;
  const norm = ref.trim();
  for (const c of CORRIDORS) {
    if (c.refs.some(r => r === norm)) return c;
  }
  return null;
}

function overpassToFeatures(osm) {
  // Group ways by corridor key. Take only "way" elements with geometry;
  // relation members come back as ways too with out geom.
  const byKey = {};
  for (const c of CORRIDORS) byKey[c.key] = [];
  for (const el of osm.elements || []) {
    if (el.type !== 'way' || !el.geometry) continue;
    const ref = el.tags && el.tags.ref;
    const c = whichCorridor(ref);
    if (!c) continue;
    const coords = el.geometry.map(p => [p.lon, p.lat]);
    byKey[c.key].push(coords);
  }
  return byKey;
}

// Centroid-ish midpoint of the longest segment for label placement.
function pickLabelPoint(segments) {
  if (!segments || !segments.length) return null;
  let best = segments[0], bestLen = 0;
  for (const seg of segments) {
    let len = 0;
    for (let i = 1; i < seg.length; i++) {
      const dx = seg[i][0] - seg[i-1][0], dy = seg[i][1] - seg[i-1][1];
      len += Math.sqrt(dx*dx + dy*dy);
    }
    if (len > bestLen) { bestLen = len; best = seg; }
  }
  // Pick the midpoint by index (close enough at this scale)
  const mid = best[Math.floor(best.length / 2)];
  return [mid[1], mid[0]]; // -> lat/lon
}

function shieldIcon(corridor) {
  const cls = corridor.shield === 'interstate' ? 'shield interstate' : 'shield state';
  return `<div class="shield-label"><div class="${cls}">${corridor.num}</div><div><div class="fwy-label-text">${corridor.label}</div><div class="fwy-label-sub">${corridor.sub}</div></div></div>`;
}

async function render() {
  const loader = document.getElementById('loader');

  // Kick off fetches in parallel
  const [countyResult, osmResult] = await Promise.allSettled([
    fetchCounty(),
    fetchOverpass(),
  ]);

  // ---- County boundary ----
  if (countyResult.status === 'fulfilled') {
    L.geoJSON(countyResult.value, {
      style: {
        color: '#1F2A44',
        weight: 1.8,
        opacity: 0.65,
        dashArray: '4 3',
        fill: true,
        fillColor: '#EDE7D8',
        fillOpacity: 0.45,
      },
      interactive: false,
    }).addTo(map);
  } else {
    console.error('County fetch failed:', countyResult.reason);
  }

  // ---- Freeway corridors ----
  if (osmResult.status === 'fulfilled') {
    const byKey = overpassToFeatures(osmResult.value);

    // Draw lighter tier first so darker tiers sit on top
    const ordered = [...CORRIDORS].sort((a, b) => a.tier - b.tier);
    for (const c of ordered) {
      const segs = byKey[c.key] || [];
      if (!segs.length) {
        console.warn('No OSM ways found for', c.key);
        continue;
      }
      // Casing for legibility
      L.polyline(
        segs.map(s => s.map(p => [p[1], p[0]])),
        {
          color: '#FFFFFF',
          weight: TIER_WIDTH[c.tier] + 2.5,
          opacity: 0.85,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }
      ).addTo(map);
      // Color stroke
      L.polyline(
        segs.map(s => s.map(p => [p[1], p[0]])),
        {
          color: TIER_COLOR[c.tier],
          weight: TIER_WIDTH[c.tier],
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }
      ).addTo(map);

      // Shield + label
      const lp = pickLabelPoint(segs);
      if (lp) {
        L.marker(lp, {
          icon: L.divIcon({
            className: 'map-label',
            html: shieldIcon(c),
            iconSize: [180, 30],
            iconAnchor: [-6, 14],
          }),
          interactive: false,
          keyboard: false,
        }).addTo(map);
      }
    }
  } else {
    console.error('Overpass fetch failed:', osmResult.reason);
    showFallbackMessage();
  }

  // ---- City labels ----
  for (const city of CITIES) {
    L.marker([city.lat, city.lon], {
      icon: L.divIcon({
        className: 'map-label',
        html: '<div class="city-dot"></div>',
        iconSize: [10, 10],
        iconAnchor: [5, 5],
      }),
      interactive: false,
    }).addTo(map);
    L.marker([city.lat, city.lon], {
      icon: L.divIcon({
        className: 'map-label',
        html: `<div class="city-label-text">${city.name}</div>`,
        iconSize: [120, 14],
        iconAnchor: city.anchor,
      }),
      interactive: false,
    }).addTo(map);
  }

  // ---- Neighbor county labels ----
  for (const n of NEIGHBOR_LABELS) {
    L.marker([n.lat, n.lon], {
      icon: L.divIcon({
        className: 'map-label',
        html: `<div class="county-label-text">${n.name.toUpperCase()}</div>`,
        iconSize: [180, 14],
        iconAnchor: [90, 7],
      }),
      interactive: false,
    }).addTo(map);
  }

  // ---- Pacific Ocean label ----
  L.marker([33.65, -118.65], {
    icon: L.divIcon({
      className: 'map-label',
      html: '<div class="ocean-label-text">PACIFIC OCEAN</div>',
      iconSize: [200, 20],
      iconAnchor: [100, 10],
    }),
    interactive: false,
  }).addTo(map);

  // Refit framing in case GeoJSON shifted things
  map.fitBounds(LA_BOUNDS, { padding: [0, 0], animate: false });

  loader.classList.add('hidden');
}

function showFallbackMessage() {
  const loader = document.getElementById('loader');
  loader.innerHTML = '<div style="text-align:center;max-width:480px;padding:24px;">' +
    '<div style="font-weight:700;color:#B8312F;margin-bottom:8px;letter-spacing:0.06em;">CORRIDOR DATA UNAVAILABLE</div>' +
    '<div style="font-size:12px;line-height:1.5;color:#5b6273;">Could not reach OpenStreetMap Overpass API to fetch real freeway alignments. The basemap and county boundary are still rendered above. Refresh to retry, or let me know and I\'ll bake the geometry into the file.</div>' +
    '</div>';
  // Keep loader visible but allow map underneath to show through
  loader.style.background = 'rgba(246,243,236,0.85)';
}

render().catch(err => {
  console.error('Render failed:', err);
  showFallbackMessage();
});
