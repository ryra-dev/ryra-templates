import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const environment = { GOOGLE_HEALTH_ACCESS_TOKEN: "private-test-token" };
const on = (day: number) => ({ year: 2026, month: 3, day });

test("a day is put together from every total and measurement Google keeps of it", async () => {
  const listed = await run("google-health", { operation: "rows.list", view: "days", parameters: {}, next: "2026-03-05" }, environment,
    ({ url, body }) => {
      const type = url.pathname.split("/")[5];
      const start = (body as any)?.range?.start.date.day;
      if (type === "steps") return { rollupDataPoints: [{ civilStartTime: { date: on(3) }, steps: { countSum: "3822" } }, { civilStartTime: { date: on(4) }, steps: { countSum: "9000" } }] };
      if (type === "total-calories" && start === 19) return { rollupDataPoints: [{ civilStartTime: { date: on(4) }, totalCalories: { kcalSum: 2210.6 } }] };
      if (type === "active-zone-minutes") return { rollupDataPoints: [{ civilStartTime: { date: on(4) }, activeZoneMinutes: { sumInFatBurnHeartZone: "12", sumInCardioHeartZone: "8" } }] };
      if (type === "daily-resting-heart-rate") return { dataPoints: [{ dailyRestingHeartRate: { date: on(4), beatsPerMinute: "54" } }] };
      return {};
    });
  const calories = listed.asked.filter(({ url }) => url.pathname.includes("total-calories")).map(({ body }) => (body as any).range);
  expect(calories).toContainEqual({ start: { date: { year: 2026, month: 2, day: 5 } }, end: { date: { year: 2026, month: 2, day: 19 } } });
  expect(calories).toContainEqual({ start: { date: { year: 2026, month: 2, day: 19 } }, end: { date: on(5) } });
  expect(listed.asked.find(({ url }) => url.pathname.includes("resting"))?.url.searchParams.get("filter"))
    .toBe('daily_resting_heart_rate.date >= "2026-02-05" AND daily_resting_heart_rate.date < "2026-03-05"');
  expect(listed.asked.every(({ headers }) => headers.get("authorization") === "Bearer private-test-token")).toBe(true);
  expect(listed.result.rows.map((row: any) => row.id)).toEqual(["2026-03-04", "2026-03-03"]);
  expect(listed.result.rows[0].values).toEqual({
    date: "2026-03-04", steps: 9000, distance: null, calories: 2211, zone: 20, resting: 54, variability: null, oxygen: null, weight: null,
  });
  expect(listed.result.next).toBe("2026-02-05");
});

test("a night is of the day it ended, and a workout's length is the time spent moving", async () => {
  const provider = ({ url }: { url: URL }) => url.pathname.includes("sleep")
    ? { nextPageToken: "more", dataPoints: [{ sleep: {
      interval: { startTime: "2026-03-03T22:10:00Z", endTime: "2026-03-04T05:54:00Z", civilEndTime: { date: on(4), time: { hours: 6, minutes: 54 } } },
      metadata: { nap: false }, summary: { minutesAsleep: "407", minutesAwake: "57", stagesSummary: [{ type: "DEEP", minutes: "80", count: "4" }] },
    } }] }
    : { dataPoints: [{ exercise: {
      interval: { startTime: "2026-03-04T16:00:00Z", endTime: "2026-03-04T17:00:00Z" }, exerciseType: "STRENGTH_TRAINING", activeDuration: "1800s",
      metricsSummary: { caloriesKcal: 380, distanceMillimeters: 5000000, averageHeartRateBeatsPerMinute: "148" },
    } }] };
  const ask = (view: string) => run("google-health", { operation: "rows.list", view, parameters: {}, next: null }, environment, provider);
  const nights = await ask("sleep");
  expect(nights.result.next).toBe("more");
  expect(nights.result.rows[0].values).toMatchObject({ date: "2026-03-04", asleep: 6.8, deep: 80, rem: null, awake: 57, nap: false });
  const workouts = await ask("workouts");
  expect(workouts.result.rows[0].title).toBe("Strength training");
  expect(workouts.result.rows[0].values).toMatchObject({ duration: 30, distance: 5, calories: 380, heart: 148, zone: null });
});
