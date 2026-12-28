import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json, send } from "../../adapters/src/http.ts";

// Google writes its 64-bit counts as strings.
const Count = z.coerce.number();
const Day = z.object({ year: z.number().int(), month: z.number().int(), day: z.number().int() });
const Interval = z.object({
  startTime: z.string(),
  endTime: z.string(),
  civilEndTime: z.object({ date: Day }).optional(),
});
const Rolled = z.object({
  civilStartTime: z.object({ date: Day }),
  steps: z.object({ countSum: Count.optional() }).optional(),
  distance: z.object({ millimetersSum: Count.optional() }).optional(),
  totalCalories: z.object({ kcalSum: z.number().optional() }).optional(),
  activeZoneMinutes: z.object({
    sumInFatBurnHeartZone: Count.optional(),
    sumInCardioHeartZone: Count.optional(),
    sumInPeakHeartZone: Count.optional(),
  }).optional(),
  weight: z.object({ weightGramsAvg: z.number().optional() }).optional(),
});
const Daily = z.object({
  dailyRestingHeartRate: z.object({ date: Day, beatsPerMinute: Count }).optional(),
  dailyHeartRateVariability: z.object({ date: Day, averageHeartRateVariabilityMilliseconds: z.number().optional() }).optional(),
  dailyOxygenSaturation: z.object({ date: Day, averagePercentage: z.number().optional() }).optional(),
});
const Sleep = z.object({
  sleep: z.object({
    interval: Interval,
    metadata: z.object({ nap: z.boolean().optional() }).optional(),
    summary: z.object({
      minutesAsleep: Count.optional(),
      minutesAwake: Count.optional(),
      stagesSummary: z.array(z.object({ type: z.string(), minutes: Count.optional() })).optional(),
    }).optional(),
  }),
});
const Workout = z.object({
  exercise: z.object({
    interval: Interval,
    exerciseType: z.string(),
    displayName: z.string().optional(),
    activeDuration: z.string().optional(),
    metricsSummary: z.object({
      caloriesKcal: z.number().optional(),
      distanceMillimeters: z.number().optional(),
      averageHeartRateBeatsPerMinute: Count.optional(),
      activeZoneMinutes: Count.optional(),
    }).optional(),
  }),
});

const dayColumns: Column[] = [
  { key: "date", label: "Date", kind: "date" },
  { key: "steps", label: "Steps", kind: "number" },
  { key: "distance", label: "Distance (km)", kind: "number" },
  { key: "calories", label: "Calories", kind: "number" },
  { key: "zone", label: "Active zone minutes", kind: "number" },
  { key: "resting", label: "Resting heart rate", kind: "number" },
  { key: "variability", label: "Heart rate variability (ms)", kind: "number" },
  { key: "oxygen", label: "Blood oxygen (%)", kind: "number" },
  { key: "weight", label: "Weight (kg)", kind: "number" },
];
const sleepColumns: Column[] = [
  { key: "date", label: "Woke up on", kind: "date" },
  { key: "asleep", label: "Hours asleep", kind: "number" },
  { key: "deep", label: "Deep (min)", kind: "number" },
  { key: "rem", label: "REM (min)", kind: "number" },
  { key: "light", label: "Light (min)", kind: "number" },
  { key: "awake", label: "Awake (min)", kind: "number" },
  { key: "start", label: "Fell asleep", kind: "date" },
  { key: "end", label: "Woke up", kind: "date" },
  { key: "nap", label: "Nap", kind: "checkbox" },
];
const workoutColumns: Column[] = [
  { key: "start", label: "Started", kind: "date" },
  { key: "type", label: "Type", kind: "text" },
  { key: "duration", label: "Minutes", kind: "number" },
  { key: "distance", label: "Distance (km)", kind: "number" },
  { key: "calories", label: "Calories", kind: "number" },
  { key: "heart", label: "Average heart rate", kind: "number" },
  { key: "zone", label: "Active zone minutes", kind: "number" },
];

const access = () => credential("GOOGLE_HEALTH_ACCESS_TOKEN");
const points = (type: string, act: string) =>
  new URL(`https://health.googleapis.com/v4/users/me/dataTypes/${type}/dataPoints:${act}`);

async function reconciled<T extends z.ZodType>(type: string, item: T, asked: Record<string, string>) {
  const url = points(type, "reconcile");
  for (const [key, value] of Object.entries(asked)) url.searchParams.set(key, value);
  const read = await json(url, access(), z.object({
    dataPoints: z.array(item).default([]), nextPageToken: z.string().optional(),
  }));
  return { items: read.dataPoints, next: read.nextPageToken || null };
}

const DAY = 86400000;
// Google adds up at most 14 days of calories in one request, and 90 of the rest.
const CALORIES = 14;
const SPAN = 28;
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
const written = ({ year, month, day }: z.infer<typeof Day>) => iso(Date.UTC(year, month - 1, day));
const civil = (at: number) => {
  const date = new Date(at);
  return { date: { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() } };
};
const tomorrow = () => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + DAY;
};

async function rolled(type: string, start: number, end: number) {
  const read = await send(points(type, "dailyRollUp"), access(),
    { range: { start: civil(start), end: civil(end) }, windowSizeDays: 1 },
    z.object({ rollupDataPoints: z.array(Rolled).default([]) }));
  return read.rollupDataPoints;
}

const daily = async (type: string, start: number, end: number) => {
  const field = `${type.replaceAll("-", "_")}.date`;
  return (await reconciled(type, Daily, { filter: `${field} >= "${iso(start)}" AND ${field} < "${iso(end)}"` })).items;
};

const tenth = (value: number | undefined) => value === undefined ? null : Math.round(value * 10) / 10;
const whole = (value: number | undefined) => value === undefined ? null : Math.round(value);
const km = (millimeters: number | undefined) => millimeters === undefined ? null : Math.round(millimeters / 10000) / 100;

async function days(next: string | null) {
  const end = next === null ? tomorrow() : Date.parse(`${next}T00:00:00Z`);
  if (Number.isNaN(end)) throw new AdapterError("invalid_request");
  const start = end - SPAN * DAY;
  const middle = end - CALORIES * DAY;
  const [totals, measured] = await Promise.all([
    Promise.all([
      rolled("steps", start, end),
      rolled("distance", start, end),
      rolled("active-zone-minutes", start, end),
      rolled("weight", start, end),
      rolled("total-calories", start, middle),
      rolled("total-calories", middle, end),
    ]),
    Promise.all([
      daily("daily-resting-heart-rate", start, end),
      daily("daily-heart-rate-variability", start, end),
      daily("daily-oxygen-saturation", start, end),
    ]),
  ]);
  const held = new Map<string, Row["values"]>();
  const put = (date: z.infer<typeof Day>, key: string, value: number | null) => {
    if (value === null) return;
    const on = written(date);
    const values = held.get(on) ?? { date: on };
    values[key] = value;
    held.set(on, values);
  };
  for (const one of totals.flat()) {
    const on = one.civilStartTime.date;
    const zone = one.activeZoneMinutes;
    put(on, "steps", one.steps?.countSum ?? null);
    put(on, "distance", km(one.distance?.millimetersSum));
    put(on, "calories", whole(one.totalCalories?.kcalSum));
    put(on, "weight", one.weight?.weightGramsAvg === undefined ? null : tenth(one.weight.weightGramsAvg / 1000));
    if (zone) put(on, "zone", (zone.sumInFatBurnHeartZone ?? 0) + (zone.sumInCardioHeartZone ?? 0) + (zone.sumInPeakHeartZone ?? 0));
  }
  for (const { dailyRestingHeartRate: resting, dailyHeartRateVariability: variability, dailyOxygenSaturation: oxygen } of measured.flat()) {
    if (resting) put(resting.date, "resting", resting.beatsPerMinute);
    if (variability) put(variability.date, "variability", tenth(variability.averageHeartRateVariabilityMilliseconds));
    if (oxygen) put(oxygen.date, "oxygen", tenth(oxygen.averagePercentage));
  }
  const rows = [...held].sort(([a], [b]) => b.localeCompare(a)).map(([on, values]): Row => ({
    id: on,
    title: on,
    link: null,
    values: Object.fromEntries(dayColumns.map(({ key }) => [key, values[key] ?? null])),
  }));
  // Google does not say when an account's first day was, so four weeks of nothing end the list.
  return { rows, next: rows.length ? iso(start) : null };
}

const minutes = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 60000);
const titled = (type: string) => {
  const words = type.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const page = (next: string | null): Record<string, string> => next === null ? { pageSize: "25" } : { pageSize: "25", pageToken: next };

await serve({
  "rows.list": async ({ view, next }) => {
    if (view === "days") return { operation: "rows.list", columns: dayColumns, ...await days(next) };
    if (view === "sleep") {
      const read = await reconciled("sleep", Sleep, page(next));
      const rows = read.items.map(({ sleep: { interval, metadata, summary } }): Row => {
        const stage = (type: string) => summary?.stagesSummary?.find((one) => one.type === type)?.minutes ?? null;
        const nap = metadata?.nap ?? false;
        return {
          id: interval.startTime,
          title: nap ? "Nap" : "Night",
          link: null,
          values: {
            date: interval.civilEndTime ? written(interval.civilEndTime.date) : interval.endTime.slice(0, 10),
            asleep: summary?.minutesAsleep === undefined ? null : tenth(summary.minutesAsleep / 60),
            deep: stage("DEEP"),
            rem: stage("REM"),
            light: stage("LIGHT"),
            awake: summary?.minutesAwake ?? null,
            start: interval.startTime,
            end: interval.endTime,
            nap,
          },
        };
      });
      return { operation: "rows.list", columns: sleepColumns, rows, next: read.next };
    }
    if (view === "workouts") {
      const read = await reconciled("exercise", Workout, page(next));
      const rows = read.items.map(({ exercise: one }): Row => ({
        id: one.interval.startTime,
        title: one.displayName || titled(one.exerciseType),
        link: null,
        values: {
          start: one.interval.startTime,
          type: titled(one.exerciseType),
          duration: one.activeDuration ? Math.round(parseFloat(one.activeDuration) / 60) : minutes(one.interval.startTime, one.interval.endTime),
          distance: km(one.metricsSummary?.distanceMillimeters),
          calories: whole(one.metricsSummary?.caloriesKcal),
          heart: one.metricsSummary?.averageHeartRateBeatsPerMinute ?? null,
          zone: one.metricsSummary?.activeZoneMinutes ?? null,
        },
      }));
      return { operation: "rows.list", columns: workoutColumns, rows, next: read.next };
    }
    throw new AdapterError("invalid_request");
  },
});
