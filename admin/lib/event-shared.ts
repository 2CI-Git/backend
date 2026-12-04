/** Event constants shared by the portal's server and client code. */

export const EVENT_KINDS = ["cohort_session", "cohort_call", "open_circle", "dinner", "gathering", "other"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  cohort_session: "Cohort session",
  cohort_call: "Cohort call",
  open_circle: "Open Circle",
  dinner: "Dinner",
  gathering: "Gathering",
  other: "Event",
};

export const WEEKS = [
  { value: 1, label: "First" },
  { value: 2, label: "Second" },
  { value: 3, label: "Third" },
  { value: 4, label: "Fourth" },
  { value: -1, label: "Last" },
];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
