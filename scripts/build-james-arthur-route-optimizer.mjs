import { readFileSync, writeFileSync } from "node:fs";

const data = JSON.parse(
  readFileSync("artifacts/james-arthur-2026-route.enriched.json", "utf8"),
);

function formatHours(seconds) {
  if (!Number.isFinite(seconds)) return "n/a";
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes}m`;
  if (!minutes) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "n/a";
  const kilometers = meters / 1000;
  return `${kilometers.toFixed(kilometers >= 100 ? 0 : 1)} km`;
}

function formatStop(stop) {
  return [stop.venueName || stop.city, stop.city, stop.state, stop.country]
    .filter(Boolean)
    .join(", ");
}

function buildGoogleDirectionsUrl(order, stops) {
  if (order.length < 2) return null;
  const orderedStops = order.map((index) => stops[index]);
  const origin = encodeURIComponent(orderedStops[0].query);
  const destination = encodeURIComponent(orderedStops.at(-1).query);
  const waypoints = orderedStops
    .slice(1, -1)
    .map((stop) => encodeURIComponent(stop.query))
    .join("|");

  const params = [
    "api=1",
    `origin=${origin}`,
    `destination=${destination}`,
    "travelmode=driving",
  ];

  if (waypoints) {
    params.push(`waypoints=${waypoints}`);
  }

  return `https://www.google.com/maps/dir/?${params.join("&")}`;
}

async function fetchRouteGeometry(from, to) {
  const coordinates = `${from.longitude},${from.latitude};${to.longitude},${to.latitude}`;
  const url = `https://router.project-osrm.org/route/v1/driving/${coordinates}?alternatives=false&annotations=false&continue_straight=true&geometries=geojson&overview=full&steps=false`;
  const response = await fetch(url, {
    headers: {
      "user-agent": "mastertour-route-optimizer/0.1",
    },
  });

  if (!response.ok) {
    throw new Error(`OSRM route ${response.status}`);
  }

  const payload = await response.json();
  const route = payload?.routes?.[0];
  if (!route) {
    throw new Error("Missing route in OSRM response");
  }

  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    geometry: route.geometry.coordinates.map(([longitude, latitude]) => [
      latitude,
      longitude,
    ]),
  };
}

async function fetchDurationMatrix(stops) {
  const coordinates = stops
    .map((stop) => `${stop.longitude},${stop.latitude}`)
    .join(";");
  const url = `https://router.project-osrm.org/table/v1/driving/${coordinates}?annotations=duration,distance`;
  const response = await fetch(url, {
    headers: {
      "user-agent": "mastertour-route-optimizer/0.1",
    },
  });

  if (!response.ok) {
    throw new Error(`OSRM table ${response.status}`);
  }

  const payload = await response.json();
  if (!Array.isArray(payload?.durations) || !Array.isArray(payload?.distances)) {
    throw new Error("Malformed OSRM table response");
  }

  return {
    durations: payload.durations,
    distances: payload.distances,
  };
}

function solveShortestPath(matrix, options = {}) {
  const n = matrix.length;
  const fullMask = (1 << n) - 1;
  const startIndex = options.startIndex ?? null;
  const endIndex = options.endIndex ?? null;
  const dp = Array.from({ length: 1 << n }, () => Array(n).fill(Number.POSITIVE_INFINITY));
  const prev = Array.from({ length: 1 << n }, () => Array(n).fill(-1));

  if (startIndex !== null) {
    dp[1 << startIndex][startIndex] = 0;
  } else {
    for (let i = 0; i < n; i += 1) {
      dp[1 << i][i] = 0;
    }
  }

  for (let mask = 1; mask <= fullMask; mask += 1) {
    for (let end = 0; end < n; end += 1) {
      const current = dp[mask][end];
      if (!Number.isFinite(current)) continue;
      if ((mask & (1 << end)) === 0) continue;

      for (let next = 0; next < n; next += 1) {
        if (mask & (1 << next)) continue;
        const cost = matrix[end][next];
        if (!Number.isFinite(cost)) continue;
        const nextMask = mask | (1 << next);
        const nextValue = current + cost;
        if (nextValue < dp[nextMask][next]) {
          dp[nextMask][next] = nextValue;
          prev[nextMask][next] = end;
        }
      }
    }
  }

  let bestEnd = -1;
  let bestCost = Number.POSITIVE_INFINITY;

  if (endIndex !== null) {
    bestEnd = endIndex;
    bestCost = dp[fullMask][endIndex];
  } else {
    for (let end = 0; end < n; end += 1) {
      if (dp[fullMask][end] < bestCost) {
        bestCost = dp[fullMask][end];
        bestEnd = end;
      }
    }
  }

  if (!Number.isFinite(bestCost) || bestEnd === -1) {
    throw new Error("No Hamiltonian path solution found");
  }

  const order = [];
  let mask = fullMask;
  let node = bestEnd;

  while (node !== -1) {
    order.push(node);
    const parent = prev[mask][node];
    mask ^= 1 << node;
    node = parent;
  }

  order.reverse();

  return {
    order,
    durationSeconds: bestCost,
  };
}

function sumDistances(order, matrix) {
  let total = 0;
  for (let i = 0; i < order.length - 1; i += 1) {
    total += matrix[order[i]][order[i + 1]] ?? 0;
  }
  return total;
}

async function buildVariant(name, label, order, durations, distances, stops) {
  const orderedStops = order.map((index) => stops[index]);
  const legs = [];

  for (let i = 0; i < order.length - 1; i += 1) {
    const fromIndex = order[i];
    const toIndex = order[i + 1];
    const from = stops[fromIndex];
    const to = stops[toIndex];
    const route = await fetchRouteGeometry(from, to);

    legs.push({
      index: i + 1,
      fromIndex,
      toIndex,
      from,
      to,
      durationSeconds: route.durationSeconds ?? durations[fromIndex][toIndex] ?? null,
      distanceMeters: route.distanceMeters ?? distances[fromIndex][toIndex] ?? null,
      durationLabel: formatHours(route.durationSeconds ?? durations[fromIndex][toIndex] ?? null),
      distanceLabel: formatDistance(
        route.distanceMeters ?? distances[fromIndex][toIndex] ?? null,
      ),
      geometry: route.geometry,
      googleMapsUrl: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
        from.query,
      )}&destination=${encodeURIComponent(to.query)}&travelmode=driving`,
    });
  }

  const totalDurationSeconds = legs.reduce(
    (sum, leg) => sum + (leg.durationSeconds ?? 0),
    0,
  );
  const totalDistanceMeters = legs.reduce(
    (sum, leg) => sum + (leg.distanceMeters ?? 0),
    0,
  );

  return {
    name,
    label,
    order,
    stops: orderedStops,
    googleMapsUrl: buildGoogleDirectionsUrl(order, stops),
    stopLabels: order.map((index, position) => ({
      position: position + 1,
      index,
      name: formatStop(stops[index]),
      date: stops[index].date,
    })),
    totalDurationSeconds,
    totalDistanceMeters,
    totalDurationLabel: formatHours(totalDurationSeconds),
    totalDistanceLabel: formatDistance(totalDistanceMeters),
    legs,
  };
}

const stops = data.stops;
const durations = Array.from({ length: stops.length }, () =>
  Array(stops.length).fill(Number.POSITIVE_INFINITY),
);
const distances = Array.from({ length: stops.length }, () =>
  Array(stops.length).fill(Number.POSITIVE_INFINITY),
);

for (let i = 0; i < stops.length; i += 1) {
  durations[i][i] = 0;
  distances[i][i] = 0;
}

for (const leg of data.analysis.legs) {
  const fromIndex = stops.findIndex((stop) => stop.dayId === leg.from.dayId);
  const toIndex = stops.findIndex((stop) => stop.dayId === leg.to.dayId);
  if (fromIndex >= 0 && toIndex >= 0) {
    durations[fromIndex][toIndex] = leg.durationSeconds;
    distances[fromIndex][toIndex] = leg.distanceMeters;
  }
}

const matrix = await fetchDurationMatrix(stops);
for (let i = 0; i < stops.length; i += 1) {
  for (let j = 0; j < stops.length; j += 1) {
    const duration = matrix.durations[i][j];
    const distance = matrix.distances[i][j];
    if (Number.isFinite(duration)) durations[i][j] = duration;
    if (Number.isFinite(distance)) distances[i][j] = distance;
  }
}

const chronologicalOrder = stops.map((_, index) => index);
const chronological = await buildVariant(
  "chronological",
  "Actual chronological route",
  chronologicalOrder,
  durations,
  distances,
  stops,
);

const fixedStartEndSolution = solveShortestPath(durations, {
  startIndex: 0,
  endIndex: stops.length - 1,
});
const fixedStartEnd = await buildVariant(
  "fixed_start_end",
  "Optimized route keeping Warsaw first and Southsea last",
  fixedStartEndSolution.order,
  durations,
  distances,
  stops,
);

const freeSolution = solveShortestPath(durations);
const freeRoute = await buildVariant(
  "free_route",
  "Optimized route with free start and finish",
  freeSolution.order,
  durations,
  distances,
  stops,
);

function getSavings(base, variant) {
  return {
    durationSeconds: base.totalDurationSeconds - variant.totalDurationSeconds,
    distanceMeters: base.totalDistanceMeters - variant.totalDistanceMeters,
    durationLabel: formatHours(base.totalDurationSeconds - variant.totalDurationSeconds),
    distanceLabel: formatDistance(base.totalDistanceMeters - variant.totalDistanceMeters),
  };
}

const output = {
  generatedAt: new Date().toISOString(),
  organization: data.organization,
  tour: data.tour,
  stopCount: stops.length,
  variants: {
    chronological,
    fixedStartEnd,
    freeRoute,
  },
  comparisons: {
    fixedStartEndSavings: getSavings(chronological, fixedStartEnd),
    freeRouteSavings: getSavings(chronological, freeRoute),
  },
};

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>James Arthur 2026 Route Optimizer</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="" />
    <style>
      :root {
        --bg: #10141f;
        --panel: rgba(13, 18, 31, 0.92);
        --line: rgba(255,255,255,.12);
        --text: #edf2fb;
        --muted: #95a2b8;
        --accent: #7df9ff;
        --accent2: #ffd166;
        --accent3: #ff6b6b;
        --shadow: 0 24px 70px rgba(0,0,0,.35);
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 20px;
        color: var(--text);
        font-family: "Space Grotesk", sans-serif;
        background:
          radial-gradient(circle at 0% 0%, rgba(125,249,255,.14), transparent 28%),
          radial-gradient(circle at 100% 0%, rgba(255,209,102,.10), transparent 25%),
          linear-gradient(180deg, #171d2a 0%, #0e131d 100%);
      }
      .shell {
        max-width: 1680px;
        margin: 0 auto;
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(420px, .9fr);
        gap: 18px;
      }
      .panel {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 24px;
        box-shadow: var(--shadow);
        backdrop-filter: blur(12px);
      }
      .hero {
        padding: 24px;
        display: grid;
        gap: 14px;
      }
      .eyebrow {
        font-size: 12px;
        letter-spacing: .18em;
        text-transform: uppercase;
        color: var(--accent2);
      }
      h1 {
        margin: 0;
        font-size: clamp(34px, 4vw, 64px);
        line-height: .94;
        max-width: 14ch;
      }
      .lede {
        color: var(--muted);
        max-width: 70ch;
        line-height: 1.6;
        font-size: 15px;
      }
      .compare {
        display: grid;
        grid-template-columns: repeat(3, minmax(0,1fr));
        gap: 12px;
      }
      .card {
        padding: 16px;
        border-radius: 18px;
        border: 1px solid var(--line);
        background: rgba(255,255,255,.035);
        display: grid;
        gap: 8px;
      }
      .card h3 {
        margin: 0;
        font-size: 16px;
      }
      .metric {
        font-size: 28px;
        font-weight: 700;
      }
      .small {
        color: var(--muted);
        font-size: 13px;
        line-height: 1.5;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 44px;
        padding: 0 18px;
        border-radius: 999px;
        text-decoration: none;
        color: var(--text);
        background: rgba(255,255,255,.05);
        border: 1px solid var(--line);
      }
      .button.primary {
        background: linear-gradient(135deg, var(--accent), #3ec7ff);
        color: #0f1a22;
        border-color: transparent;
      }
      #map {
        width: 100%;
        min-height: 780px;
      }
      .sidebar {
        padding: 20px;
        max-height: calc(100vh - 40px);
        overflow: auto;
        position: sticky;
        top: 20px;
        display: grid;
        gap: 14px;
      }
      .tabs {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
      }
      .tab {
        border: 1px solid var(--line);
        background: rgba(255,255,255,.04);
        color: var(--text);
        border-radius: 999px;
        padding: 10px 14px;
        cursor: pointer;
        font: inherit;
      }
      .tab.active {
        background: rgba(125,249,255,.14);
        border-color: rgba(125,249,255,.32);
      }
      .summary {
        padding: 14px 16px;
        border-radius: 18px;
        border: 1px solid var(--line);
        background: rgba(255,255,255,.03);
      }
      .summary strong {
        display: block;
        margin-bottom: 6px;
        font-size: 15px;
      }
      .list {
        display: grid;
        gap: 10px;
      }
      .stop {
        padding: 14px;
        border-radius: 16px;
        border: 1px solid var(--line);
        background: rgba(255,255,255,.03);
        display: grid;
        gap: 6px;
      }
      .stop-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ordinal {
        font-family: "IBM Plex Mono", monospace;
        font-size: 12px;
        color: var(--accent2);
      }
      .date {
        font-size: 12px;
        color: var(--muted);
      }
      .place {
        font-size: 14px;
        color: var(--muted);
      }
      .place strong {
        display: block;
        color: var(--text);
        font-size: 16px;
        line-height: 1.2;
      }
      .leg-meta {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        font-size: 12px;
        color: var(--muted);
      }
      @media (max-width: 1150px) {
        body { padding: 12px; }
        .shell { grid-template-columns: 1fr; }
        .sidebar { position: static; max-height: none; }
        .compare { grid-template-columns: 1fr; }
        #map { min-height: 520px; }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <section>
        <div class="panel hero">
          <div class="eyebrow">Route Optimization</div>
          <h1>James Arthur Summer 2026</h1>
          <div class="lede">
            This view ignores calendar reality and asks a narrower question: if you had the same 16 mapped venues, what order minimizes pure driving time? The page compares the actual chronological order against two optimized alternatives.
          </div>
          <div class="compare">
            <div class="card">
              <h3>Actual route</h3>
              <div class="metric">${chronological.totalDurationLabel}</div>
              <div class="small">${chronological.totalDistanceLabel} across ${chronological.legs.length} drive legs</div>
            </div>
            <div class="card">
              <h3>Best route, fixed ends</h3>
              <div class="metric">${fixedStartEnd.totalDurationLabel}</div>
              <div class="small">Saves ${output.comparisons.fixedStartEndSavings.durationLabel} and ${output.comparisons.fixedStartEndSavings.distanceLabel} while keeping Warsaw first and Southsea last</div>
            </div>
            <div class="card">
              <h3>Best route, free ends</h3>
              <div class="metric">${freeRoute.totalDurationLabel}</div>
              <div class="small">Saves ${output.comparisons.freeRouteSavings.durationLabel} and ${output.comparisons.freeRouteSavings.distanceLabel} with totally free start/finish</div>
            </div>
          </div>
          <div class="actions">
            <a class="button primary" id="primary-link" href="${fixedStartEnd.googleMapsUrl}" target="_blank" rel="noreferrer">Open Selected Route In Google Maps</a>
            <a class="button" href="james-arthur-2026-route-optimized.json" target="_blank" rel="noreferrer">Open Optimization JSON</a>
          </div>
        </div>
        <div class="panel" style="margin-top:18px;">
          <div id="map"></div>
        </div>
      </section>
      <aside class="panel sidebar">
        <div>
          <div class="eyebrow">Route Modes</div>
          <div class="tabs">
            <button class="tab" data-variant="chronological">Actual</button>
            <button class="tab active" data-variant="fixedStartEnd">Fixed Ends</button>
            <button class="tab" data-variant="freeRoute">Free Route</button>
          </div>
        </div>
        <div class="summary" id="summary"></div>
        <div class="list" id="stops"></div>
      </aside>
    </div>
    <script>
      window.__OPTIMIZER_DATA__ = ${JSON.stringify(output)};
    </script>
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
    <script>
      const data = window.__OPTIMIZER_DATA__;
      const variants = data.variants;
      const tabs = [...document.querySelectorAll(".tab")];
      const summary = document.getElementById("summary");
      const stopsRoot = document.getElementById("stops");
      const primaryLink = document.getElementById("primary-link");
      const map = L.map("map");
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap contributors"
      }).addTo(map);

      const colors = {
        chronological: "#ff6b6b",
        fixedStartEnd: "#7df9ff",
        freeRoute: "#ffd166"
      };

      const markerLayer = L.layerGroup().addTo(map);
      const routeLayer = L.layerGroup().addTo(map);

      function escapeHtml(value) {
        return String(value).replace(/[&<>"]/g, (char) => ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;"
        }[char]));
      }

      function renderVariant(name) {
        const variant = variants[name];
        tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.variant === name));
        primaryLink.href = variant.googleMapsUrl || "#";

        summary.innerHTML = [
          "<strong>" + variant.label + "</strong>",
          '<div class="small">Total drive: ' + variant.totalDurationLabel + " · " + variant.totalDistanceLabel + "</div>",
          name === "chronological"
            ? '<div class="small">This is the real tour order as pulled from Master Tour.</div>'
            : name === "fixedStartEnd"
              ? '<div class="small">This keeps the same first and last stop, but rearranges everything between them for minimum drive time.</div>'
              : '<div class="small">This is the mathematically shortest open route across all mapped venues, with start and finish both free.</div>'
        ].join("");

        stopsRoot.innerHTML = "";
        markerLayer.clearLayers();
        routeLayer.clearLayers();

        const bounds = [];
        variant.stops.forEach((currentStop, index) => {
          const stopLabel = variant.stopLabels[index];
          const row = document.createElement("article");
          row.className = "stop";
          row.innerHTML = [
            '<div class="stop-top"><div class="ordinal">STOP ' + String(index + 1).padStart(2, "0") + '</div><div class="date">' + escapeHtml(stopLabel.date.slice(0, 10)) + "</div></div>",
            '<div class="place"><strong>' + escapeHtml(currentStop.venueName || currentStop.city) + "</strong>" + escapeHtml([currentStop.city, currentStop.state, currentStop.country].filter(Boolean).join(", ")) + "</div>",
            index < variant.legs.length
              ? '<div class="leg-meta"><span>Next drive: ' + variant.legs[index].durationLabel + "</span><span>" + variant.legs[index].distanceLabel + "</span></div>"
              : '<div class="leg-meta"><span>Final stop</span></div>'
          ].join("");
          stopsRoot.appendChild(row);

          const marker = L.circleMarker([currentStop.latitude, currentStop.longitude], {
            radius: 8,
            weight: 2,
            color: "#0f172a",
            fillColor: colors[name],
            fillOpacity: 0.95
          }).addTo(markerLayer);
          marker.bindPopup('<strong>' + escapeHtml(currentStop.venueName || currentStop.city) + '</strong><br />' + escapeHtml([currentStop.city, currentStop.state, currentStop.country].filter(Boolean).join(", ")));
          bounds.push([currentStop.latitude, currentStop.longitude]);
        });

        variant.legs.forEach((leg) => {
          L.polyline(leg.geometry, {
            color: colors[name],
            weight: 4,
            opacity: 0.85
          }).addTo(routeLayer).bindTooltip(
            '<strong>' + escapeHtml(leg.from.city) + " -> " + escapeHtml(leg.to.city) + '</strong><br />' + escapeHtml(leg.durationLabel) + " / " + escapeHtml(leg.distanceLabel)
          );
        });

        if (bounds.length) {
          map.fitBounds(bounds, { padding: [40, 40] });
        }
      }

      tabs.forEach((tab) => tab.addEventListener("click", () => renderVariant(tab.dataset.variant)));
      renderVariant("fixedStartEnd");
    </script>
  </body>
</html>`;

writeFileSync(
  "artifacts/james-arthur-2026-route-optimized.json",
  `${JSON.stringify(output, null, 2)}\n`,
);
writeFileSync(
  "artifacts/james-arthur-2026-route-optimizer.html",
  html,
);

console.log(
  JSON.stringify(
    {
      wroteJson: "artifacts/james-arthur-2026-route-optimized.json",
      wroteHtml: "artifacts/james-arthur-2026-route-optimizer.html",
      chronological: chronological.totalDurationLabel,
      fixedStartEnd: fixedStartEnd.totalDurationLabel,
      freeRoute: freeRoute.totalDurationLabel,
      fixedEndSavings: output.comparisons.fixedStartEndSavings.durationLabel,
      freeSavings: output.comparisons.freeRouteSavings.durationLabel,
    },
    null,
    2,
  ),
);
