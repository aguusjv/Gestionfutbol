import { type EnrollmentStatus, enrollmentStatus } from "@/modules/sports/schema";
import { type MembershipStatus, membershipStatus } from "@/modules/members/schema";
import { Badge } from "./ui";

export function EnrollmentBadge({ status }: { status: EnrollmentStatus }) {
  const tone = status === "active" ? "ok" : status === "requested" || status === "waitlisted" || status === "suspended" ? "warn" : "neutral";
  return <Badge tone={tone}>{enrollmentStatus[status]}</Badge>;
}

export function MembershipBadge({ status }: { status: MembershipStatus }) {
  return <Badge tone={status === "active" ? "ok" : status === "ended" ? "neutral" : "warn"}>{membershipStatus[status]}</Badge>;
}

export function DocumentBadge({ status, expired }: { status: "pending" | "approved" | "rejected"; expired: boolean }) {
  if (status === "rejected") return <Badge tone="danger">Rechazada</Badge>;
  if (expired) return <Badge tone="danger">Vencida</Badge>;
  return status === "approved" ? <Badge tone="ok">Vigente</Badge> : <Badge tone="warn">A revisar</Badge>;
}
