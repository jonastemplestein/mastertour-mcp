import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { MasterTourDesktopClient } from "../dist/index.js";

function loadEnvFile(filePath = ".env") {
  const envPath = resolve(filePath);
  const text = readFileSync(envPath, "utf8");

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const equalsIndex = line.indexOf("=");
    if (equalsIndex === -1) continue;

    const key = line.slice(0, equalsIndex).trim();
    let value = line.slice(equalsIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function normalizeText(value) {
  return String(value ?? "").trim();
}

function normalizeSlug(value) {
  return normalizeText(value).toLowerCase();
}

function getNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function getCoordinates(record) {
  const latitude =
    getNumber(record?.latitude) ??
    getNumber(record?.lat) ??
    getNumber(record?.latDecimal) ??
    null;
  const longitude =
    getNumber(record?.longitude) ??
    getNumber(record?.lng) ??
    getNumber(record?.lon) ??
    getNumber(record?.longDecimal) ??
    null;

  if (latitude !== null && longitude !== null) {
    return { latitude, longitude, source: "lat-lng-fields" };
  }

  const latLong = normalizeText(record?.latLong ?? record?.latlong);
  if (!latLong) return null;

  const parts = latLong
    .split(",")
    .map((part) => Number.parseFloat(part.trim()))
    .filter((part) => Number.isFinite(part));

  if (parts.length === 2) {
    return { latitude: parts[0], longitude: parts[1], source: "latLong" };
  }

  return null;
}

function buildAddress(record) {
  return [
    record?.address1,
    record?.address2,
    record?.city,
    record?.state,
    record?.zipcode,
    record?.country,
  ]
    .map((value) => normalizeText(value))
    .filter(Boolean)
    .join(", ");
}

function buildGoogleMapsUrl(stops) {
  if (stops.length < 2) return null;

  const origin = encodeURIComponent(stops[0].query);
  const destination = encodeURIComponent(stops.at(-1).query);
  const waypoints = stops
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

loadEnvFile();

const username = process.env.MASTERTOUR_USERNAME;
const password = process.env.MASTERTOUR_PASSWORD;

if (!username || !password) {
  throw new Error("MASTERTOUR_USERNAME and MASTERTOUR_PASSWORD must be set.");
}

const requestedTour = process.argv[2] ?? "Summer 2026";
const client = await MasterTourDesktopClient.fromCredentials({ username, password });

const orgs = await client.retrieveAll({
  maxPages: 10,
  selectedOrganizationId: 0,
  voType: "Organization",
});

const jamesArthur = orgs.items.find(
  (row) => normalizeSlug(row.name) === "james arthur",
);

if (!jamesArthur?.id) {
  throw new Error("James Arthur organization was not found for this account.");
}

client.setSelectedOrganizationId(jamesArthur.id);

const [tours, days, venues, dayEvents, travel, travelLegs, scheduleItems] =
  await Promise.all([
    client.retrieveAll({
      maxPages: 10,
      selectedOrganizationId: jamesArthur.id,
      voType: "Tour",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "Day",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "Venue",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "DayEvent",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "Travel",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "TravelLeg",
    }),
    client.retrieveAll({
      maxPages: 20,
      selectedOrganizationId: jamesArthur.id,
      voType: "ScheduleItem",
    }),
  ]);

const tour = tours.items.find(
  (row) =>
    normalizeSlug(row.legName) === normalizeSlug(requestedTour) ||
    normalizeSlug(row.name) === normalizeSlug(requestedTour),
);

if (!tour?.id) {
  throw new Error(`Could not find James Arthur tour "${requestedTour}".`);
}

const venueById = new Map(venues.items.map((row) => [String(row.id), row]));
const dayEventsByDayId = new Map();
for (const event of dayEvents.items) {
  const dayId = normalizeText(event.dayId);
  if (!dayId) continue;
  const list = dayEventsByDayId.get(dayId) ?? [];
  list.push(event);
  dayEventsByDayId.set(dayId, list);
}

const daysForTour = days.items
  .filter((row) => row.tourId === tour.id && normalizeText(row.dayDate))
  .sort((a, b) => normalizeText(a.dayDate).localeCompare(normalizeText(b.dayDate)));

const stops = daysForTour
  .map((day, index) => {
    const linkedEvents = dayEventsByDayId.get(String(day.id)) ?? [];
    const primaryEvent = linkedEvents[0] ?? null;
    const venue = primaryEvent?.venueId ? venueById.get(String(primaryEvent.venueId)) ?? null : null;
    const dayCoordinates = getCoordinates(day);
    const venueCoordinates = getCoordinates(venue);
    const coordinates = venueCoordinates ?? dayCoordinates;
    const city = normalizeText(venue?.city || day.city);
    const state = normalizeText(venue?.state || day.state);
    const country = normalizeText(venue?.country || day.country);
    const venueName = normalizeText(primaryEvent?.name || venue?.name);
    const address = buildAddress(venue ?? day);
    const query = [venueName, city, state, country].filter(Boolean).join(", ") || address;

    return {
      index: index + 1,
      dayId: day.id,
      date: normalizeText(day.dayDate),
      name: normalizeText(day.name),
      city,
      state,
      country,
      venueName,
      venueId: venue?.id ?? primaryEvent?.venueId ?? null,
      venueAddress: address,
      generalNotes: normalizeText(day.d_general_notes || day.generalNotes),
      travelNotes: normalizeText(day.d_travel_notes || day.travelNotes),
      hotelNotes: normalizeText(day.d_hotel_notes || day.hotelNotes),
      hasCoordinates: Boolean(coordinates),
      latitude: coordinates?.latitude ?? null,
      longitude: coordinates?.longitude ?? null,
      coordinateSource: coordinates?.source ?? null,
      query,
      googleMapsPlaceUrl: query
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
        : null,
      eventCount: linkedEvents.length,
    };
  })
  .filter((stop) => stop.hasCoordinates && stop.query);

const dayIds = new Set(daysForTour.map((row) => String(row.id)));
const travelForTour = travel.items.filter(
  (row) => dayIds.has(String(row.parentDayId)) || dayIds.has(String(row.dayId)),
);
const travelIds = new Set(travelForTour.map((row) => String(row.id)));
const travelLegsForTour = travelLegs.items.filter(
  (row) => travelIds.has(String(row.travelId)) || dayIds.has(String(row.parentDayId)),
);
const scheduleItemsForTour = scheduleItems.items.filter((row) => row.tourId === tour.id);

const output = {
  generatedAt: new Date().toISOString(),
  organization: {
    id: jamesArthur.id,
    name: jamesArthur.name,
  },
  tour: {
    id: tour.id,
    legName: tour.legName ?? null,
    name: tour.name ?? null,
    startDate: tour.startDate ?? null,
    endDate: tour.endDate ?? null,
    googleMapsDirectionsUrl: buildGoogleMapsUrl(stops),
  },
  counts: {
    allTourDays: daysForTour.length,
    mappedStops: stops.length,
    dayEvents: dayEvents.items.filter((row) => dayIds.has(String(row.dayId))).length,
    scheduleItems: scheduleItemsForTour.length,
    travel: travelForTour.length,
    travelLegs: travelLegsForTour.length,
  },
  stops,
  raw: {
    tour,
    sampleDay: daysForTour[0] ?? null,
    sampleDayEvent:
      dayEvents.items.find((row) => dayIds.has(String(row.dayId))) ?? null,
    sampleVenue:
      venues.items.find((row) => stops.some((stop) => stop.venueId === row.id)) ?? null,
    sampleTravel: travelForTour[0] ?? null,
    sampleTravelLeg: travelLegsForTour[0] ?? null,
    sampleScheduleItem: scheduleItemsForTour[0] ?? null,
  },
};

mkdirSync("artifacts", { recursive: true });
writeFileSync(
  "artifacts/james-arthur-2026-route.json",
  `${JSON.stringify(output, null, 2)}\n`,
);

console.log(
  JSON.stringify(
    {
      wrote: "artifacts/james-arthur-2026-route.json",
      organization: output.organization.name,
      tour: output.tour.legName ?? output.tour.name,
      mappedStops: output.counts.mappedStops,
      totalDays: output.counts.allTourDays,
    },
    null,
    2,
  ),
);
