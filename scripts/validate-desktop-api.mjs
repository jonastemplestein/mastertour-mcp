import { readFileSync } from "node:fs";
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

loadEnvFile();

const username = process.env.MASTERTOUR_USERNAME;
const password = process.env.MASTERTOUR_PASSWORD;

if (!username || !password) {
  throw new Error("MASTERTOUR_USERNAME and MASTERTOUR_PASSWORD must be set.");
}

const client = await MasterTourDesktopClient.fromCredentials({ username, password });

const orgs = await client.retrieveAll({
  maxPages: 5,
  selectedOrganizationId: 0,
  voType: "Organization",
});

const alberta = orgs.items.find(
  (org) => String(org.name || "").toLowerCase() === "alberta cross 2025",
);

if (!alberta?.id) {
  throw new Error("Alberta Cross 2025 not found in desktop Organization rows.");
}

client.setSelectedOrganizationId(alberta.id);

const updatedTables = await client.getUpdatedTables({
  orgId: alberta.id,
  selectedOrganizationId: alberta.id,
});

const tours = await client.retrieveAll({
  maxPages: 10,
  selectedOrganizationId: alberta.id,
  voType: "Tour",
});
const days = await client.retrieveAll({
  maxPages: 10,
  selectedOrganizationId: alberta.id,
  voType: "Day",
});
const scheduleItems = await client.retrieveAll({
  maxPages: 10,
  selectedOrganizationId: alberta.id,
  voType: "ScheduleItem",
});

const demoTour = tours.items.find((tour) => tour.legName === "Alberta Cross 2025 UK Tour");
const demoDays = days.items
  .filter((day) => day.tourId === demoTour?.id)
  .sort((a, b) => String(a.dayDate).localeCompare(String(b.dayDate)));
const demoScheduleItems = scheduleItems.items
  .filter((item) => item.tourId === demoTour?.id)
  .sort((a, b) => String(a.startDatetime).localeCompare(String(b.startDatetime)));

console.log(
  JSON.stringify(
    {
      accountId: client.session.accountId,
      alberta: {
        id: alberta.id,
        name: alberta.name,
      },
      organizationCount: orgs.items.length,
      updatedTableCount: updatedTables.data.length,
      updatedTables: updatedTables.data,
      totals: {
        tours: tours.items.length,
        days: days.items.length,
        scheduleItems: scheduleItems.items.length,
      },
      demoTour: demoTour
        ? {
            id: demoTour.id,
            legName: demoTour.legName,
            notes: demoTour.notes,
          }
        : null,
      demoDays: demoDays.map((day) => ({
        id: day.id,
        city: day.city,
        date: day.dayDate,
        name: day.name,
      })),
      demoScheduleItems: demoScheduleItems.map((item) => ({
        id: item.id,
        parentDayId: item.parentDayId,
        startDatetime: item.startDatetime,
        title: item.title,
      })),
    },
    null,
    2,
  ),
);
