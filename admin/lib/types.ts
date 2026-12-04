export const ROLES = ["member", "council", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  member: "Member",
  council: "Council",
  admin: "Admin",
};

export const COHORT_STATUSES = ["planned", "upcoming", "active", "completed"] as const;
export type CohortStatus = (typeof COHORT_STATUSES)[number];

export const COHORT_STATUS_LABEL: Record<CohortStatus, string> = {
  planned: "Planned",
  upcoming: "Upcoming",
  active: "In session",
  completed: "Complete",
};

export type AccessStatus = "not-invited" | "invited" | "joined" | "deactivated";

export const ACCESS_LABEL: Record<AccessStatus, string> = {
  "not-invited": "Not invited",
  invited: "Invited",
  joined: "Joined",
  deactivated: "Deactivated",
};

export type Cohort = {
  id: string;
  number: number;
  name: string;
  city: string | null;
  starts_on: string | null;
  ends_on: string | null;
  status: CohortStatus;
  /** One emoji shown beside the cohort in the app, or blank. */
  emoji: string;
};

/** Pick limits enforced by the database trigger (migration 0003). */
export const MAX_CHALLENGES = 2;
export const MAX_GOALS = 3;

/** A challenge shows in the member directory once this many share it. */
export const DIRECTORY_THRESHOLD = 3;

export const FEEDBACK_STATUSES = ["new", "seen", "done"] as const;

export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  new: "New",
  seen: "Seen",
  done: "Done",
};

export type AnnouncementStatus = "draft" | "scheduled" | "sent";

/** What the portal composer can publish. Labels match the app's. */
export const POST_TYPES = ["announcement", "prompt", "update", "resource", "milestone"] as const;
export type PostType = (typeof POST_TYPES)[number];
export const POST_TYPE_LABEL: Record<PostType, string> = {
  announcement: "Announcement",
  prompt: "Prompt",
  update: "Update",
  resource: "Resource",
  milestone: "Milestone",
};
