import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const event = (id: string, start_at: string) => ({
  platform: "luma", id, user_id: "usr-1", created_by_api_key_id: null, calendar_id: "cal-1", start_at,
  duration_interval: "PT2H", end_at: start_at.replace("T18", "T20"), created_at: "2026-01-01T00:00:00.000Z",
  timezone: "Europe/Oslo", name: "Weekly meetup", coordinate: null, meeting_url: null,
  geo_address_json: {
    address: "Karl Johans gate 1", city: "Oslo", region: null, country: "Norway", city_state: "Oslo, Norway",
    full_address: "Karl Johans gate 1, Oslo, Norway", google_maps_place_id: null, apple_maps_place_id: null, description: null,
  },
  location_type: "offline", location_visibility: "public", cover_url: "https://images.lumacdn.com/cover.png",
  url: "https://luma.com/weekly", visibility: "public", waitlist_status: "disabled", registration_open: true,
  require_approval: true, max_capacity: 40, can_register_for_multiple_tickets: false, spots_remaining: 12,
  display_price: null, feedback_email: {}, name_requirement: "full-name", phone_number_requirement: null,
  reminders_disabled: false, show_guest_list: false, access: "manage", tags: [], submitted_by: null,
});
const guest = {
  id: "gst-1", user_id: "usr-2", user_email: "ada@example.com", user_name: "Ada", user_first_name: "Ada",
  user_last_name: null, approval_status: "pending_approval", check_in_qr_code: "qr", eth_address: null,
  invited_at: null, joined_at: null, phone_number: null, registered_at: "2026-03-01T10:00:00.000Z",
  registration_answers: null, solana_address: null, utm_source: null, attribution_params: null,
  event_tickets: [{
    id: "evtticket-1", amount: 0, amount_discount: 0, amount_tax: 0, currency: null, checked_in_at: null,
    event_ticket_type_id: "evtticktyp-1", is_captured: true, name: "Standard",
  }],
};

test("guests of an event chosen by name are of the next to start, without the statuses left out", async () => {
  const listed = await run("luma", {
    operation: "rows.list", view: "guests", parameters: { event: "Weekly meetup" },
    where: [{ key: "approval", test: "is", value: "declined", not: true }], next: null,
  }, { LUMA_API_KEY: "private-test-key" }, ({ url }) => url.pathname === "/v1/calendars/events/list"
    ? { entries: [event("evt-later", "2999-01-08T18:00:00.000Z"), event("evt-next", "2999-01-01T18:00:00.000Z"), event("evt-past", "2020-01-01T18:00:00.000Z")], has_more: false }
    : { entries: [guest, { ...guest, id: "gst-2", approval_status: "declined" }], has_more: true, next_cursor: "cursor-2" });
  const asked = listed.asked[1]?.url;
  expect(asked?.pathname).toBe("/v1/events/guests/list");
  expect(asked?.searchParams.get("event_id")).toBe("evt-next");
  expect(asked?.searchParams.get("approval_status")).toBeNull();
  expect(listed.asked[0]?.headers.get("x-luma-api-key")).toBe("private-test-key");
  expect(listed.result.rows.map((row: { id: string }) => row.id)).toEqual(["gst-1"]);
  expect(listed.result.rows[0].values).toMatchObject({ approval: "pending_approval", tickets: ["Standard"], checked_in: null });
  expect(listed.result.next).toBe("cursor-2");
});
