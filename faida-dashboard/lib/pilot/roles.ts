/**
 * What each organisation role may do (docs/PILOT.md §6).
 * Safeguarding cases additionally need org_members.safeguarding = true.
 */
export type OrgRole = "org_admin" | "programme_manager" | "field_officer" | "me_viewer";

export const ROLE_LABELS: Record<OrgRole, string> = {
  org_admin: "Organisation admin",
  programme_manager: "Programme manager",
  field_officer: "Field officer",
  me_viewer: "M&E (view only)",
};

const CAN = {
  setup: ["org_admin", "programme_manager"],
  decide: ["org_admin", "programme_manager"],
  signUp: ["org_admin", "programme_manager", "field_officer"],
  attendance: ["org_admin", "programme_manager", "field_officer"],
  cases: ["org_admin", "programme_manager", "field_officer"],
  people: ["org_admin", "programme_manager", "field_officer"],
  report: ["org_admin", "programme_manager", "me_viewer"],
  engage: ["org_admin", "programme_manager"],
  members: ["org_admin"],
  profile: ["org_admin"],
} as const;

export type Permission = keyof typeof CAN;

export function can(role: string, permission: Permission): boolean {
  return (CAN[permission] as readonly string[]).includes(role);
}

export function isRole(value: string): value is OrgRole {
  return value in ROLE_LABELS;
}
