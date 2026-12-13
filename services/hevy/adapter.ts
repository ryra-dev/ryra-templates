import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

// Hevy answers ten at a time, the newest workout first, and counts its pages.
const Lift = z.object({
  weight_kg: z.number().nullable().optional(),
  reps: z.number().nullable().optional(),
});
const Exercise = z.object({ title: z.string(), sets: z.array(Lift) });
const Workout = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  start_time: z.string(),
  end_time: z.string(),
  exercises: z.array(Exercise),
});
const Routine = z.object({
  id: z.string(),
  title: z.string(),
  folder_id: z.number().nullable().optional(),
  updated_at: z.string(),
  exercises: z.array(Exercise),
});
const Folder = z.object({ id: z.number(), title: z.string() });
const Paged = z.object({ page_count: z.number().int() }).catchall(z.unknown());

const workoutColumns: Column[] = [
  { key: "start", label: "Started", kind: "date" },
  { key: "duration", label: "Minutes", kind: "number" },
  { key: "exercises", label: "Exercises", kind: "list" },
  { key: "sets", label: "Sets", kind: "number" },
  { key: "volume", label: "Volume (kg)", kind: "number" },
  { key: "description", label: "Description", kind: "text" },
];
const routineColumns: Column[] = [
  { key: "folder", label: "Folder", kind: "text" },
  { key: "exercises", label: "Exercises", kind: "list" },
  { key: "sets", label: "Sets", kind: "number" },
  { key: "updated", label: "Updated", kind: "date" },
];
const SIZE = 10;
// Ten of Hevy's pages to one of Ryra's, so a view of a few hundred workouts is a few reads.
const STRIDE = 10;
const LAST = 1000;

const access = () => ({ "api-key": credential("HEVY_API_KEY") });

// Each list is under its own path's name, beside how many pages there are.
async function pages<T extends z.ZodType>(path: string, item: T, next: string | null) {
  const first = next === null ? 1 : Number(next);
  if (!Number.isInteger(first) || first < 1 || first > LAST) throw new AdapterError("invalid_request");
  const items: z.output<T>[] = [];
  let page = first;
  let count = first;
  for (; page < first + STRIDE && page <= count; page++) {
    const url = new URL(`https://api.hevyapp.com/v1/${path}`);
    url.searchParams.set("page", String(page));
    url.searchParams.set("pageSize", String(SIZE));
    const answer = await json(url, access(), Paged);
    const listed = z.array(item).safeParse(answer[path]);
    if (!listed.success) throw new AdapterError("invalid_response");
    items.push(...listed.data);
    count = answer.page_count;
  }
  return { items, next: page <= count && page <= LAST ? String(page) : null };
}

type Exercise = z.infer<typeof Exercise>;
const sets = (exercises: Exercise[]) => exercises.reduce((sum, one) => sum + one.sets.length, 0);
// Weight times reps over every set that has both, as Hevy records it in kilograms.
const volume = (exercises: Exercise[]) => Math.round(exercises.reduce((sum, one) =>
  sum + one.sets.reduce((within, set) => within + (set.weight_kg ?? 0) * (set.reps ?? 0), 0), 0));

async function folders(): Promise<Map<number, string>> {
  const named = new Map<number, string>();
  let next: string | null = null;
  do {
    const read: { items: z.infer<typeof Folder>[]; next: string | null } = await pages("routine_folders", Folder, next);
    for (const folder of read.items) named.set(folder.id, folder.title);
    next = read.next;
  } while (next !== null);
  return named;
}

await serve({
  "rows.list": async ({ view, next }) => {
    if (view === "workouts") {
      const read = await pages("workouts", Workout, next);
      const rows = read.items.map((one): Row => ({
        id: one.id,
        title: one.title,
        link: null,
        values: {
          start: one.start_time,
          duration: Math.round((Date.parse(one.end_time) - Date.parse(one.start_time)) / 60000),
          exercises: one.exercises.map((exercise) => exercise.title),
          sets: sets(one.exercises),
          volume: volume(one.exercises),
          description: one.description ?? null,
        },
      }));
      return { operation: "rows.list", columns: workoutColumns, rows, next: read.next };
    }
    if (view === "routines") {
      const [read, named] = await Promise.all([pages("routines", Routine, next), folders()]);
      const rows = read.items.map((one): Row => ({
        id: one.id,
        title: one.title,
        link: null,
        values: {
          folder: one.folder_id == null ? null : named.get(one.folder_id) ?? null,
          exercises: one.exercises.map((exercise) => exercise.title),
          sets: sets(one.exercises),
          updated: one.updated_at,
        },
      }));
      return { operation: "rows.list", columns: routineColumns, rows, next: read.next };
    }
    throw new AdapterError("invalid_request");
  },
});
