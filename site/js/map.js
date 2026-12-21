// Map view: Leaflet (bundled in vendor/leaflet, loaded on first use) with OpenStreetMap tiles.
import { MAP_CENTER, findVenue } from './venues.js';

let leafletLoading;
function loadLeaflet() {
  leafletLoading ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'vendor/leaflet/leaflet.css';
    const js = document.createElement('script');
    js.src = 'vendor/leaflet/leaflet.js';
    js.onload = () => resolve(window.L);
    js.onerror = () => { leafletLoading = null; reject(new Error('Leaflet failed to load')); };
    document.head.append(css, js);
  });
  return leafletLoading;
}

/** Group events by position; events with an unknown venue are returned separately. */
export function groupByVenue(events) {
  const groups = new Map();
  const unknown = [];
  for (const e of events) {
    const venue = findVenue(e);
    if (!venue) { unknown.push(e); continue; }
    const key = `${venue.lat},${venue.lng}`;
    if (!groups.has(key)) groups.set(key, { key, venue, events: [] });
    groups.get(key).events.push(e);
  }
  return { groups: [...groups.values()], unknown };
}

/** Create the map. `markerInfo(group)` returns { cls, label }; `onSelect(key | null)` is called on clicks. */
export async function createEventMap(container, { markerInfo, onSelect }) {
  const L = await loadLeaflet();
  if (!container.isConnected) return null;
  const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = L.map(container, {
    center: MAP_CENTER, zoom: 14, zoomControl: false, zoomAnimation: animate, fadeAnimation: animate, markerZoomAnimation: animate,
  });
  map.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Nagyítás', zoomOutTitle: 'Kicsinyítés' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> közreműködők',
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  map.on('click', () => onSelect(null));

  return {
    draw(groups, selected) {
      const focused = container.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      layer.clearLayers();
      for (const g of groups) {
        const { cls, label } = markerInfo(g);
        const on = g.key === selected;
        const count = g.events.length;
        const marker = L.marker([g.venue.lat, g.venue.lng], {
          icon: L.divIcon({
            className: `pin ${cls}${on ? ' on' : ''}`,
            iconSize: [48, 48],
            html: `<span class="pin-dot"></span>${count > 1 ? `<span class="pin-count">${count}</span>` : ''}`,
          }),
          zIndexOffset: on ? 1000 : 0,
        }).on('click', () => onSelect(g.key)).addTo(layer);
        const el = marker.getElement();
        el.dataset.key = g.key;
        el.setAttribute('aria-label', label);
        el.setAttribute('aria-pressed', String(on));
        if (focused === g.key) el.focus({ preventScroll: true });
      }
    },
    /** Bring the markers into view, but only if none of them is visible. */
    reveal(groups) {
      const points = groups.map((g) => [g.venue.lat, g.venue.lng]);
      if (points.length && !points.some((p) => map.getBounds().contains(p))) map.fitBounds(points, { padding: [70, 70], maxZoom: 15, animate });
    },
    /** Center the venue slightly above the middle, so the floating card does not cover it. */
    panTo: (g) => map.panTo(map.unproject(map.project([g.venue.lat, g.venue.lng]).add([0, 60])), { animate }),
    resize: () => map.invalidateSize({ animate: false }),
    destroy: () => map.remove(),
  };
}
