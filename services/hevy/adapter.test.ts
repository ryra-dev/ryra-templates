import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const workout = {
  id: "b459cba5-cd6d-463c-abd6-54f8eafcadcb", title: "Morning Workout", routine_id: null,
  description: "Pushed myself to the limit today!", start_time: "2021-09-14T12:00:00Z",
  end_time: "2021-09-14T13:00:00Z", updated_at: "2021-09-14T13:00:00Z", created_at: "2021-09-14T13:00:00Z",
  media: [],
  exercises: [{
    index: 0, title: "Bench Press (Barbell)", notes: null, pinned_notes: [], exercise_template_id: "05293BCA",
    superset_id: null,
    sets: [
      { index: 0, type: "warmup", weight_kg: 60, reps: 10, distance_meters: null, duration_seconds: null, rpe: null, custom_metric: null },
      { index: 1, type: "normal", weight_kg: 100, reps: 10, distance_meters: null, duration_seconds: null, rpe: 9.5, custom_metric: null },
    ],
  }],
};

test("workouts are read ten of Hevy's pages at a time with the key in its own header", async () => {
  const listed = await run("hevy", { operation: "rows.list", view: "workouts", parameters: {}, next: null },
    { HEVY_API_KEY: "private-test-key" },
    ({ url }) => ({ page: Number(url.searchParams.get("page")), page_count: 12, workouts: [workout] }));
  expect(listed.asked.map(({ url }) => url.searchParams.get("page"))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  expect(listed.asked[0]?.url.pathname).toBe("/v1/workouts");
  expect(listed.asked[0]?.url.searchParams.get("pageSize")).toBe("10");
  expect(listed.asked[0]?.headers.get("api-key")).toBe("private-test-key");
  expect(listed.asked[0]?.headers.get("authorization")).toBeNull();
  expect(listed.result.next).toBe("11");
  expect(listed.result.rows[0].values).toEqual({
    start: "2021-09-14T12:00:00Z", duration: 60, exercises: ["Bench Press (Barbell)"], sets: 2, volume: 1600,
    description: "Pushed myself to the limit today!",
  });
});
