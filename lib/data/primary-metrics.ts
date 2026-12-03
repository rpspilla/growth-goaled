import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { Company, User } from "@/lib/db/schema";
import { track } from "@/lib/events";
import { isMetricKey, METRICS, type MetricKey } from "@/lib/metrics";
import { ALL_PRIMARY_METRICS, PRIMARY_KEYS, slotOf, summarizeSlot, type MetricValue, type PrimarySlot } from "@/lib/primary-metrics";
import type { Result } from "./projects";

/**
 * Revenue, Revenue Growth and Retention for one company, from its data points (advisor workspace,
 * Dec 3, 2026). Confirming, dismissing or entering a value is always an explicit advisor action;
 * nothing is deleted (a dismissed value is kept as rejected), so history and sources stay intact.
 */

export async function primaryValues(company: Pick<Company, "id">): Promise<MetricValue[]> {
  const [rows, profile] = await Promise.all([
    db
      .select({ p: schema.dataPoints, filename: schema.documents.filename })
      .from(schema.dataPoints)
      .leftJoin(schema.documents, eq(schema.documents.id, schema.dataPoints.documentId))
      .where(and(eq(schema.dataPoints.companyId, company.id), inArray(schema.dataPoints.metric, ALL_PRIMARY_METRICS))),
    db.select({ id: schema.intakeResponses.dataPointId }).from(schema.intakeResponses).where(eq(schema.intakeResponses.companyId, company.id)),
  ]);
  const fromProfile = new Set(profile.map((r) => r.id).filter(Boolean));
  return rows.flatMap(({ p, filename }) =>
    isMetricKey(p.metric)
      ? [
          {
            id: p.id,
            metric: p.metric,
            value: p.value,
            period: p.period,
            status: p.status,
            origin: p.origin,
            confidence: p.confidence,
            source: filename ?? (p.method?.startsWith("From ") ? p.method.replace(/^From /, "") : fromProfile.has(p.id) ? "Company profile" : p.origin === "calculated" ? "Calculated" : "Entered by hand"),
            rawText: p.rawText,
            method: p.method,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          },
        ]
      : [],
  );
}

export async function primarySlots(company: Pick<Company, "id">): Promise<PrimarySlot[]> {
  const values = await primaryValues(company);
  return PRIMARY_KEYS.map((k) => summarizeSlot(k, values));
}

async function point(company: Pick<Company, "id">, id: string) {
  const [p] = await db.select().from(schema.dataPoints).where(and(eq(schema.dataPoints.id, id), eq(schema.dataPoints.companyId, company.id))).limit(1);
  return p && slotOf(p.metric) ? p : null;
}

/** Confirms an unconfirmed value: it becomes the current value. The value it replaces stays in history. */
export async function confirmValue(user: Pick<User, "id">, company: Pick<Company, "id">, id: string): Promise<Result> {
  const p = await point(company, id);
  if (!p) return { ok: false, error: "That value wasn't found." };
  if (p.status !== "proposed") return { ok: false, error: "That value was already reviewed." };
  await db.update(schema.dataPoints).set({ status: "accepted", acceptedBy: user.id }).where(eq(schema.dataPoints.id, id));
  await track("metric_update_confirmed", { userId: user.id, companyId: company.id, props: { metric: p.metric, via: "review" } });
  return { ok: true };
}

/** Sets an unconfirmed value aside. It's kept (as rejected) with its source. */
export async function dismissValue(user: Pick<User, "id">, company: Pick<Company, "id">, id: string): Promise<Result> {
  const p = await point(company, id);
  if (!p) return { ok: false, error: "That value wasn't found." };
  if (p.status !== "proposed") return { ok: false, error: "That value was already reviewed." };
  await db.update(schema.dataPoints).set({ status: "rejected", acceptedBy: null }).where(eq(schema.dataPoints.id, id));
  await track("metric_update_dismissed", { userId: user.id, companyId: company.id, props: { metric: p.metric, via: "review" } });
  return { ok: true };
}

export type ValueInput = {
  metric: MetricKey;
  value: number;
  period: string | null;
  /** Where it comes from, in words ("Rally call: Q3 review at 4:12"). Stored as the method, shown as the source. */
  source: string;
  /** The words it was read from, if any. */
  quote?: string | null;
  basis?: "stated" | "inferred" | "entered";
  /** An unconfirmed value this replaces (an edit before confirming); it's kept as rejected. */
  replaces?: string | null;
};

/** Records a confirmed value the advisor entered or edited. Returns the new data point's id. */
export async function recordValue(user: Pick<User, "id">, company: Pick<Company, "id">, input: ValueInput): Promise<Result<{ id: string }>> {
  if (!slotOf(input.metric)) return { ok: false, error: "Only Revenue, Revenue Growth and Retention are recorded here." };
  if (!Number.isFinite(input.value)) return { ok: false, error: "Enter a number." };
  if (input.replaces) {
    const p = await point(company, input.replaces);
    if (!p || p.status !== "proposed") return { ok: false, error: "That value was already reviewed." };
    await db.update(schema.dataPoints).set({ status: "rejected", acceptedBy: null }).where(eq(schema.dataPoints.id, p.id));
  }
  const basis = input.basis ?? "entered";
  const [row] = await db
    .insert(schema.dataPoints)
    .values({
      companyId: company.id,
      metric: input.metric,
      value: input.value,
      unit: METRICS[input.metric].unit,
      period: input.period?.trim().slice(0, 40) || null,
      rawText: input.quote?.slice(0, 1000) ?? null,
      confidence: basis === "inferred" ? "low" : "high",
      status: "accepted",
      acceptedBy: user.id,
      origin: basis === "entered" ? "manual" : "extracted",
      method: `From ${input.source.slice(0, 300)}${basis === "inferred" ? " (inferred)" : basis === "stated" ? " (stated)" : ""}`,
    })
    .returning({ id: schema.dataPoints.id });
  await track("metric_update_confirmed", { userId: user.id, companyId: company.id, props: { metric: input.metric, via: input.replaces ? "edit" : basis } });
  return { ok: true, id: row!.id };
}
