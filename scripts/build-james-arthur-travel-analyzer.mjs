import { readFileSync, writeFileSync } from "node:fs";

const routeData = JSON.parse(
  readFileSync("artifacts/james-arthur-2026-route.json", "utf8"),
);

function toDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = toDate(value);
  if (!date) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function getDaysBetween(from, to) {
  const fromDate = toDate(from);
  const toDateValue = toDate(to);
  if (!fromDate || !toDateValue) return null;
  const diffMs = toDateValue.getTime() - fromDate.getTime();
  return Math.round(diffMs / 86400000);
}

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

function formatPlace(stop) {
  return [stop.venueName, stop.city, stop.state, stop.country].filter(Boolean).join(", ");
}

function buildGoogleLegUrl(from, to) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
    from.query,
  )}&destination=${encodeURIComponent(to.query)}&travelmode=driving`;
}

async function fetchOsrmLeg(from, to) {
  const coordinates = `${from.longitude},${from.latitude};${to.longitude},${to.latitude}`;
  const url = `https://router.project-osrm.org/route/v1/driving/${coordinates}?alternatives=false&annotations=false&continue_straight=true&geometries=geojson&overview=full&steps=false`;

  const response = await fetch(url, {
    headers: {
      "user-agent": "mastertour-travel-analyzer/0.1",
    },
  });

  if (!response.ok) {
    throw new Error(`OSRM ${response.status}`);
  }

  const payload = await response.json();
  const route = payload?.routes?.[0];
  if (!route?.geometry?.coordinates?.length) {
    throw new Error("No route geometry returned");
  }

  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    geometry: route.geometry.coordinates.map(([longitude, latitude]) => [
      latitude,
      longitude,
    ]),
    provider: "OSRM",
  };
}

const stops = routeData.stops;
const legs = [];

for (let index = 0; index < stops.length - 1; index += 1) {
  const from = stops[index];
  const to = stops[index + 1];
  const daysBetween = getDaysBetween(from.date, to.date);

  let routing = null;
  let routingError = null;

  try {
    routing = await fetchOsrmLeg(from, to);
  } catch (error) {
    routingError = error instanceof Error ? error.message : String(error);
  }

  legs.push({
    id: `leg-${index + 1}`,
    index: index + 1,
    from,
    to,
    dateLabel: `${formatDate(from.date)} -> ${formatDate(to.date)}`,
    daysBetween,
    googleMapsUrl: buildGoogleLegUrl(from, to),
    routeStatus: routing ? "ok" : "unresolved",
    routeProvider: routing?.provider ?? null,
    distanceMeters: routing?.distanceMeters ?? null,
    durationSeconds: routing?.durationSeconds ?? null,
    durationLabel: formatHours(routing?.durationSeconds),
    distanceLabel: formatDistance(routing?.distanceMeters),
    geometry: routing?.geometry ?? [
      [from.latitude, from.longitude],
      [to.latitude, to.longitude],
    ],
    routingError,
    riskLevel:
      routing?.durationSeconds && daysBetween !== null
        ? routing.durationSeconds > 6 * 3600 && daysBetween <= 1
          ? "high"
          : routing.durationSeconds > 3.5 * 3600 && daysBetween <= 1
            ? "medium"
            : "low"
        : "unknown",
  });
}

const totalDistanceMeters = legs.reduce(
  (sum, leg) => sum + (leg.distanceMeters ?? 0),
  0,
);
const totalDurationSeconds = legs.reduce(
  (sum, leg) => sum + (leg.durationSeconds ?? 0),
  0,
);
const resolvedLegCount = legs.filter((leg) => leg.routeStatus === "ok").length;

const pageData = {
  ...routeData,
  analysis: {
    legs,
    totalDistanceMeters,
    totalDurationSeconds,
    resolvedLegCount,
    unresolvedLegCount: legs.length - resolvedLegCount,
  },
};

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>James Arthur 2026 Travel Analyzer</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&family=IBM+Plex+Mono:wght@400;500&display=swap"
      rel="stylesheet"
    />
    <link
      rel="stylesheet"
      href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
      integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
      crossorigin=""
    />
    <style>
      :root {
        --bg: #0d1117;
        --panel: rgba(9, 16, 28, 0.84);
        --panel-strong: rgba(8, 15, 26, 0.95);
        --line: rgba(255, 255, 255, 0.12);
        --text: #eef2f7;
        --muted: #93a0b2;
        --accent: #ff8059;
        --accent-2: #ffd166;
        --danger: #ff6b6b;
        --ok: #6dd3a0;
        --shadow: 0 18px 60px rgba(0, 0, 0, 0.3);
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        min-height: 100%;
        background:
          radial-gradient(circle at top left, rgba(255, 128, 89, 0.2), transparent 28%),
          radial-gradient(circle at top right, rgba(255, 209, 102, 0.14), transparent 22%),
          linear-gradient(180deg, #151d2b 0%, #0d1117 100%);
        color: var(--text);
        font-family: "Space Grotesk", sans-serif;
      }

      body {
        padding: 24px;
      }

      .shell {
        max-width: 1600px;
        margin: 0 auto;
        display: grid;
        grid-template-columns: minmax(0, 1.55fr) minmax(360px, 0.9fr);
        gap: 20px;
      }

      .panel {
        background: var(--panel);
        border: 1px solid var(--line);
        border-radius: 24px;
        box-shadow: var(--shadow);
        backdrop-filter: blur(18px);
      }

      .hero {
        padding: 26px;
        display: grid;
        gap: 18px;
      }

      .eyebrow {
        color: var(--accent-2);
        font-size: 12px;
        letter-spacing: 0.18em;
        text-transform: uppercase;
      }

      h1 {
        margin: 0;
        font-size: clamp(34px, 4vw, 62px);
        line-height: 0.94;
        max-width: 12ch;
      }

      .lede {
        max-width: 72ch;
        color: var(--muted);
        font-size: 15px;
        line-height: 1.6;
      }

      .stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
      }

      .stat {
        padding: 16px;
        border-radius: 18px;
        border: 1px solid var(--line);
        background: rgba(255, 255, 255, 0.04);
      }

      .stat label {
        display: block;
        color: var(--muted);
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        margin-bottom: 8px;
      }

      .stat strong {
        font-size: 24px;
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }

      .button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 46px;
        padding: 0 18px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.05);
        color: var(--text);
        text-decoration: none;
        font-weight: 500;
      }

      .button.primary {
        background: linear-gradient(135deg, var(--accent), #ff5b2e);
        border-color: transparent;
        color: #161616;
      }

      .map-panel {
        overflow: hidden;
      }

      #map {
        width: 100%;
        min-height: 720px;
      }

      .sidebar {
        padding: 20px;
        display: grid;
        gap: 14px;
        align-content: start;
        max-height: calc(100vh - 48px);
        position: sticky;
        top: 24px;
        overflow: auto;
      }

      .sidebar h2 {
        margin: 0;
        font-size: 21px;
      }

      .meta {
        color: var(--muted);
        font-size: 13px;
        line-height: 1.5;
      }

      .leg {
        padding: 16px;
        border-radius: 18px;
        border: 1px solid var(--line);
        background: rgba(255, 255, 255, 0.04);
        display: grid;
        gap: 10px;
        cursor: pointer;
        transition: transform 180ms ease, border-color 180ms ease, background 180ms ease;
      }

      .leg:hover,
      .leg.active {
        transform: translateY(-1px);
        border-color: rgba(255, 255, 255, 0.24);
        background: rgba(255, 255, 255, 0.07);
      }

      .leg-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .leg-number {
        font-family: "IBM Plex Mono", monospace;
        color: var(--accent-2);
        font-size: 12px;
      }

      .risk {
        padding: 4px 9px;
        border-radius: 999px;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        border: 1px solid transparent;
      }

      .risk.high {
        background: rgba(255, 107, 107, 0.12);
        border-color: rgba(255, 107, 107, 0.28);
        color: #ff8e8e;
      }

      .risk.medium {
        background: rgba(255, 209, 102, 0.12);
        border-color: rgba(255, 209, 102, 0.28);
        color: #ffd166;
      }

      .risk.low {
        background: rgba(109, 211, 160, 0.12);
        border-color: rgba(109, 211, 160, 0.28);
        color: #8ee2ba;
      }

      .places {
        display: grid;
        gap: 6px;
      }

      .place {
        font-size: 14px;
      }

      .place strong {
        display: block;
        font-size: 16px;
        line-height: 1.2;
      }

      .leg-meta {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
        font-size: 12px;
      }

      .leg-meta span {
        display: block;
        color: var(--muted);
        margin-bottom: 4px;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .leg-links {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
      }

      .leg-links a {
        color: var(--accent-2);
        text-decoration: none;
        font-size: 13px;
      }

      .notes {
        padding: 14px 16px;
        border-radius: 18px;
        background: rgba(255, 255, 255, 0.035);
        border: 1px solid var(--line);
      }

      .notes h3 {
        margin: 0 0 10px;
        font-size: 13px;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--muted);
      }

      .notes p {
        margin: 0;
        color: var(--muted);
        font-size: 13px;
        line-height: 1.55;
      }

      @media (max-width: 1100px) {
        body {
          padding: 14px;
        }

        .shell {
          grid-template-columns: 1fr;
        }

        .sidebar {
          max-height: none;
          position: static;
        }

        #map {
          min-height: 520px;
        }

        .stats {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    </style>
  </head>
  <body>
    <div class="shell">
      <section>
        <div class="panel hero">
          <div class="eyebrow">Master Tour Travel Analyzer</div>
          <h1>James Arthur Summer 2026</h1>
          <div class="lede">
            Built from the private desktop Master Tour data for the James Arthur organization.
            This page maps the show days that actually have coordinates, replaces straight lines
            with routable driving legs, and highlights the roughest turnarounds in the run.
          </div>
          <div class="stats">
            <div class="stat">
              <label>Mapped Show Stops</label>
              <strong>${pageData.counts.mappedStops}</strong>
            </div>
            <div class="stat">
              <label>Resolved Drive Legs</label>
              <strong>${pageData.analysis.resolvedLegCount}/${pageData.analysis.legs.length}</strong>
            </div>
            <div class="stat">
              <label>Total Drive Time</label>
              <strong>${formatHours(pageData.analysis.totalDurationSeconds)}</strong>
            </div>
            <div class="stat">
              <label>Total Drive Distance</label>
              <strong>${formatDistance(pageData.analysis.totalDistanceMeters)}</strong>
            </div>
          </div>
          <div class="actions">
            <a class="button primary" href="${pageData.tour.googleMapsDirectionsUrl ?? "#"}" target="_blank" rel="noreferrer">Open Route In Google Maps</a>
            <a class="button" href="james-arthur-2026-route.json" target="_blank" rel="noreferrer">Open Raw Route JSON</a>
          </div>
        </div>
        <div class="panel map-panel" style="margin-top: 20px;">
          <div id="map"></div>
        </div>
      </section>
      <aside class="panel sidebar">
        <div>
          <div class="eyebrow">Leg Breakdown</div>
          <h2>Pressure points</h2>
          <div class="meta">
            Only 16 of the 123 day rows in this tour had usable venue/day coordinates. The other
            days are still in Master Tour, but they are off days, admin days, or otherwise unmapped
            in the source data. Click any leg below to zoom it on the map.
          </div>
        </div>
        <div class="notes">
          <h3>Why This Is Better</h3>
          <p>
            Master Tour’s default map joins stops with straight lines. This analyzer uses routable
            legs, shows real drive distance and duration where routing resolved, and keeps Google Maps
            links handy for live drill-down.
          </p>
        </div>
        <div id="legs"></div>
      </aside>
    </div>

    <script>
      window.__TRAVEL_ANALYZER_DATA__ = ${JSON.stringify(pageData)};
    </script>
    <script
      src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
      integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
      crossorigin=""
    ></script>
    <script>
      const data = window.__TRAVEL_ANALYZER_DATA__;
      const palette = [
        "#ff8059",
        "#ffd166",
        "#06d6a0",
        "#4cc9f0",
        "#ff6b6b",
        "#f4a261",
        "#e9c46a",
        "#90be6d"
      ];

      const map = L.map("map", {
        zoomControl: true,
        worldCopyJump: false,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap contributors",
      }).addTo(map);

      const routeLayers = new Map();
      const markerBounds = [];
      const legsRoot = document.getElementById("legs");

      const markerIcon = (label) =>
        L.divIcon({
          className: "tour-stop-marker",
          html: '<div style="width:32px;height:32px;border-radius:999px;background:#111827;border:2px solid #ffd166;color:#fff;display:flex;align-items:center;justify-content:center;font:600 13px Space Grotesk, sans-serif;box-shadow:0 8px 20px rgba(0,0,0,.35)">' + label + "</div>",
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });

      data.stops.forEach((stop, index) => {
        const marker = L.marker([stop.latitude, stop.longitude], {
          icon: markerIcon(index + 1),
          title: stop.venueName || stop.city,
        }).addTo(map);

        marker.bindPopup(
          '<strong>' + (stop.venueName || stop.city) + '</strong><br />' +
          stop.date.slice(0, 10) + '<br />' +
          [stop.city, stop.state, stop.country].filter(Boolean).join(", ") +
          (stop.generalNotes ? '<hr style="border:none;border-top:1px solid rgba(255,255,255,.14)" /><div style="max-width:280px;white-space:pre-wrap;font-size:12px;line-height:1.45">' + stop.generalNotes.replace(/[<>&]/g, (char) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[char])) + '</div>' : "")
        );

        markerBounds.push([stop.latitude, stop.longitude]);
      });

      data.analysis.legs.forEach((leg, index) => {
        const color = palette[index % palette.length];
        const layer = L.polyline(leg.geometry, {
          color,
          weight: 4,
          opacity: 0.88,
          dashArray: leg.routeStatus === "ok" ? null : "8 10",
        }).addTo(map);

        layer.bindTooltip(
          '<strong>Leg ' + leg.index + '</strong><br />' +
          leg.from.city + ' -> ' + leg.to.city + '<br />' +
          leg.durationLabel + ' / ' + leg.distanceLabel
        );

        routeLayers.set(leg.id, layer);

        const card = document.createElement("article");
        card.className = "leg";
        card.dataset.legId = leg.id;
        card.innerHTML = [
          '<div class="leg-top">',
          '<div class="leg-number">LEG ' + leg.index.toString().padStart(2, "0") + "</div>",
          '<div class="risk ' + leg.riskLevel + '">' + leg.riskLevel + " pressure</div>",
          "</div>",
          '<div class="places">',
          '<div class="place"><strong>' + (leg.from.venueName || leg.from.city) + "</strong>" + [leg.from.city, leg.from.state, leg.from.country].filter(Boolean).join(", ") + "</div>",
          '<div class="place"><strong>' + (leg.to.venueName || leg.to.city) + "</strong>" + [leg.to.city, leg.to.state, leg.to.country].filter(Boolean).join(", ") + "</div>",
          "</div>",
          '<div class="leg-meta">',
          '<div><span>Drive</span>' + leg.durationLabel + "</div>",
          '<div><span>Distance</span>' + leg.distanceLabel + "</div>",
          '<div><span>Gap</span>' + (leg.daysBetween === null ? "n/a" : leg.daysBetween + " day" + (leg.daysBetween === 1 ? "" : "s")) + "</div>",
          "</div>",
          '<div class="meta">' + leg.dateLabel + (leg.routeStatus !== "ok" && leg.routingError ? " · fallback geometry" : "") + "</div>",
          '<div class="leg-links"><a href="' + leg.googleMapsUrl + '" target="_blank" rel="noreferrer">Open leg in Google Maps</a></div>',
        ].join("");

        card.addEventListener("click", () => {
          document.querySelectorAll(".leg.active").forEach((node) => node.classList.remove("active"));
          card.classList.add("active");
          map.fitBounds(layer.getBounds(), { padding: [40, 40] });
          layer.openTooltip();
        });

        legsRoot.appendChild(card);
      });

      if (markerBounds.length) {
        map.fitBounds(markerBounds, { padding: [40, 40] });
      } else {
        map.setView([52.5, -1.5], 5);
      }
    </script>
  </body>
</html>
`;

writeFileSync(
  "artifacts/james-arthur-2026-travel-analyzer.html",
  html,
);

writeFileSync(
  "artifacts/james-arthur-2026-route.enriched.json",
  `${JSON.stringify(pageData, null, 2)}\n`,
);

console.log(
  JSON.stringify(
    {
      wroteHtml: "artifacts/james-arthur-2026-travel-analyzer.html",
      wroteJson: "artifacts/james-arthur-2026-route.enriched.json",
      resolvedLegs: resolvedLegCount,
      totalLegs: legs.length,
      totalDriveTime: formatHours(totalDurationSeconds),
      totalDriveDistance: formatDistance(totalDistanceMeters),
    },
    null,
    2,
  ),
);
