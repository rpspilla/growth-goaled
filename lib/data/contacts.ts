import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export type CompanyContact = {
  key: string;
  name: string | null;
  title: string | null;
  email: string;
  /** owner / member of the company, or invited and not yet signed up */
  status: "owner" | "member" | "invited";
};

/**
 * The people on a company's account, for the advisor: members (owners first, then by when
 * they joined) and anyone invited who hasn't signed up yet. Invited emails already on the
 * account as members aren't repeated.
 */
export async function companyContacts(companyId: string): Promise<CompanyContact[]> {
  const [members, invites] = await Promise.all([
    db
      .select({ id: schema.users.id, name: schema.users.name, title: schema.users.title, email: schema.users.email, role: schema.companyMembers.memberRole })
      .from(schema.companyMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.companyMembers.userId))
      .where(eq(schema.companyMembers.companyId, companyId))
      .orderBy(asc(schema.companyMembers.createdAt)),
    db
      .select({ id: schema.invites.id, email: schema.invites.email })
      .from(schema.invites)
      .where(and(eq(schema.invites.companyId, companyId), isNull(schema.invites.acceptedAt)))
      .orderBy(asc(schema.invites.createdAt)),
  ]);
  const ranked = [...members].sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
  const seen = new Set(ranked.map((m) => m.email.toLowerCase()));
  const out: CompanyContact[] = ranked.map((m) => ({ key: m.id, name: m.name?.trim() || null, title: m.title?.trim() || null, email: m.email, status: m.role }));
  for (const i of invites) {
    if (seen.has(i.email.toLowerCase())) continue;
    seen.add(i.email.toLowerCase());
    out.push({ key: i.id, name: null, title: null, email: i.email, status: "invited" });
  }
  return out;
}
