// Regenerates the mock data that used to live in the old Redis instance.
//
// For every DEMO_PATIENT in frontend/src/lib/patients.ts it writes, to match what
// the directory cards already claim (check-in count, last check-in date, flag):
//   - the patient profile
//   - `checkInCount` condition-appropriate check-ins ending at `lastCheckIn`
//   - tracked parameters
//   - the anomaly alert (computed by the real detectAnomalies, not hardcoded)
//
// Cached summaries are intentionally NOT written: the dashboard generates a real
// Interim with Claude the first time a patient is opened.
//
// Usage (from backend/):
//   npm run seed:demo              # write to Redis (idempotent, safe to re-run)
//   npm run seed:demo -- --dry     # no Redis; print what would be seeded
//   npm run seed:all               # Kelley Liang + Preston + everyone else
//
// Kelley Liang and Preston keep their hand-written seeds (seed.ts / seed-preston.ts).

import "../src/env.js";
import { randomUUID } from "crypto";
import { DEMO_PATIENTS, type DemoPatient } from "../../frontend/src/lib/patients.js";
import { detectAnomalies } from "../src/services/anomaly.js";
import {
  clearPatientCheckins,
  completeCheckin,
  connectRedis,
  redis,
  setAlert,
  setPatient,
  setTrackedParams,
} from "../src/services/redis.js";
import type { CheckIn, MetricKey } from "../../shared/types.js";

const DRY = process.argv.includes("--dry");
const HAND_SEEDED = new Set(["demo-sarah-chen-ra", "preston-tjandra-cp"]);
const DAY = 86_400_000;

// ── deterministic RNG so re-runs produce identical data ──────────────────────
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ── condition profiles ───────────────────────────────────────────────────────
interface Profile {
  pain: number;                 // typical 0-10
  swelling: boolean;            // mild/none swelling is normal for this condition
  stiffness: [number, number] | null; // morning stiffness minutes, or null = not tracked
  custom: Array<[string, string[]]>;  // doctor-assigned custom params + plausible values
  quotes: string[];             // {p} -> pain value
}

const PROFILES: Record<string, Profile> = {
  "Rheumatoid Arthritis": {
    pain: 5, swelling: true, stiffness: [20, 55],
    custom: [["Mobility", ["limited", "fair", "good"]], ["Flare-ups", ["none", "one this week", "two this week"]]],
    quotes: ["My hands are stiff first thing, pain around a {p} today.", "Joints felt puffy in the afternoon. Pain at {p}.", "Better after a warm shower, pain down to {p}.", "Struggled with buttons this morning. Pain about {p}."],
  },
  "Chronic Pain": {
    pain: 5, swelling: false, stiffness: null,
    custom: [["Sleep quality", ["poor", "fair", "good"]], ["Activity tolerance", ["low", "moderate", "good"]]],
    quotes: ["Pain sitting around a {p} today, manageable.", "Bad night of sleep, pain closer to {p}.", "A short walk helped. Pain about {p}.", "Work stress is making it worse, around a {p}."],
  },
  "Multiple Sclerosis": {
    pain: 4, swelling: false, stiffness: [10, 40],
    custom: [["Numbness or tingling", ["none", "mild", "moderate"]], ["Balance", ["steady", "unsteady at times", "unsteady"]]],
    quotes: ["Legs felt heavy this morning, pain about {p}.", "Some tingling in my left hand. Pain around {p}.", "Heat made everything worse today. Pain {p}.", "Good day, steady on my feet. Pain {p}."],
  },
  "Post Surgery Recovery": {
    pain: 5, swelling: true, stiffness: null,
    custom: [["Wound concerns", ["none", "none", "slight redness"]], ["Recovery exercise ability", ["limited", "improving", "good"]]],
    quotes: ["Incision is sore, pain around {p}.", "Did my recovery exercises, pain {p} afterwards.", "Some swelling at the end of the day, pain about {p}.", "Walking a bit farther each day. Pain {p}."],
  },
  "Migraine Tracking": {
    pain: 5, swelling: false, stiffness: null,
    custom: [["Headache frequency", ["1 this week", "2 this week", "3 this week"]], ["Light or sound sensitivity", ["none", "mild", "severe"]]],
    quotes: ["Headache behind my left eye, about a {p}.", "Light sensitivity again, pain {p}.", "Woke up with one, took my medication. Pain {p}.", "Clear day, only a faint {p}."],
  },
  "Generalized Anxiety": {
    pain: 2, swelling: false, stiffness: null,
    custom: [["Anxiety level", ["low", "moderate", "high"]], ["Sleep quality", ["poor", "fair", "good"]]],
    quotes: ["Chest felt tight before a meeting. Tension about {p}.", "Mind racing at night, didn't sleep well. Tension {p}.", "Breathing exercises helped today. Tension {p}.", "Calmer day overall, about a {p}."],
  },
  Fibromyalgia: {
    pain: 6, swelling: false, stiffness: [30, 70],
    custom: [["Sleep quality", ["poor", "fair", "good"]], ["Brain fog", ["none", "mild", "heavy"]]],
    quotes: ["Whole body aches today, around {p}.", "Brain fog was heavy and pain sits at {p}.", "Gentle stretching helped a little. Pain {p}.", "Slept badly, everything hurts. About a {p}."],
  },
  Lupus: {
    pain: 5, swelling: true, stiffness: [15, 45],
    custom: [["Rash", ["none", "mild", "significant"]], ["Sun sensitivity", ["none", "mild", "significant"]]],
    quotes: ["Joint aches and a bit of a rash, pain {p}.", "Tired after being outside, pain around {p}.", "Feeling steadier, pain {p}.", "Rash flared on my cheeks. Pain about {p}."],
  },
  "Psoriatic Arthritis": {
    pain: 5, swelling: true, stiffness: [20, 60],
    custom: [["Skin plaques", ["none", "mild", "moderate"]], ["Nail changes", ["none", "mild", "noticeable"]]],
    quotes: ["Fingers sore and a little swollen, pain {p}.", "Skin patches itchy, joints around {p}.", "Stiff for about an hour this morning. Pain {p}.", "Decent day, pain {p}."],
  },
  Osteoarthritis: {
    pain: 5, swelling: true, stiffness: [10, 35],
    custom: [["Mobility", ["limited", "fair", "good"]], ["Stairs", ["difficult", "manageable", "easy"]]],
    quotes: ["Knees ache on stairs, pain {p}.", "Cold weather makes it worse. Pain about {p}.", "Walked the dog, knee pain {p} after.", "Stiff getting out of bed, pain {p}."],
  },
  "Crohn's Disease": {
    pain: 4, swelling: false, stiffness: null,
    custom: [["Bowel movement frequency", ["2-3 per day", "4-5 per day", "6+ per day"]], ["Urgency", ["none", "occasional", "frequent"]]],
    quotes: ["Cramping after lunch, pain {p}.", "More trips to the bathroom than usual. Pain {p}.", "Avoided trigger foods, felt OK. Pain {p}.", "Fatigued and crampy, about a {p}."],
  },
  "IBS / GI Tracking": {
    pain: 4, swelling: false, stiffness: null,
    custom: [["Bloating", ["none", "mild", "significant"]], ["Food triggers", ["none noticed", "dairy", "onions or garlic"]]],
    quotes: ["Bloated after dinner, pain {p}.", "Dairy again, big mistake. Pain {p}.", "Quiet stomach today. Pain about {p}.", "Cramps on the commute, pain {p}."],
  },
  "Chronic Fatigue Syndrome": {
    pain: 4, swelling: false, stiffness: [10, 30],
    custom: [["Post-exertional crash", ["none", "mild", "severe"]], ["Sleep quality", ["unrefreshing", "fair", "good"]]],
    quotes: ["Crashed after a short errand. Aches around {p}.", "Slept ten hours and still exhausted. Pain {p}.", "Paced myself and it paid off. Pain {p}.", "Muscle aches and brain fog, about {p}."],
  },
  "Type 2 Diabetes Monitoring": {
    pain: 2, swelling: true, stiffness: null,
    custom: [["Blood sugar", ["in range", "a bit high", "high"]], ["Foot numbness", ["none", "mild", "moderate"]]],
    quotes: ["Sugars ran a bit high after dinner. Discomfort {p}.", "Fasting reading looked good. Aches {p}.", "Feet tingly at night, discomfort {p}.", "Walked after meals, felt good. About {p}."],
  },
  "Postpartum Recovery": {
    pain: 4, swelling: true, stiffness: null,
    custom: [["Bleeding", ["light", "light", "moderate"]], ["Mood", ["low", "okay", "good"]]],
    quotes: ["Sore but healing, pain {p}.", "Up all night with the baby, pain {p}.", "Short walk outside lifted my mood. Pain {p}.", "Back aches from feeding, about a {p}."],
  },
};
const FALLBACK: Profile = PROFILES["Chronic Pain"];

// ── generation ───────────────────────────────────────────────────────────────
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));
const pick = <T,>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];

function checkinDates(p: DemoPatient, r: () => number): number[] {
  const last = Date.parse(p.lastCheckIn!);
  const n = p.checkInCount;
  const k = Math.min(p.newCheckInsSinceInterim ?? 0, n);
  const out: number[] = [];

  // "needs-review": the k newest check-ins land after the interim was generated.
  if (k > 0 && p.interimGeneratedAt) {
    const start = Date.parse(p.interimGeneratedAt);
    for (let i = 1; i <= k; i++) out.push(start + ((last - start) * i) / k);
  }
  // Everything else steps back 2-3 days from the earliest date so far.
  let t = out.length ? Math.min(...out) : last + 2.5 * DAY;
  if (!out.length) { out.push(last); t = last; }
  const anchor = k > 0 && p.interimGeneratedAt ? Date.parse(p.interimGeneratedAt) : t;
  t = anchor;
  while (out.length < n) {
    t -= (2 + Math.floor(r() * 2)) * DAY;
    out.push(t);
  }
  return out.sort((a, b) => a - b).slice(-n);
}

function build(p: DemoPatient, attempt: number): CheckIn[] {
  const prof = PROFILES[p.condition] ?? FALLBACK;
  const r = rng(hash(p.id) + attempt * 977);
  const dates = checkinDates(p, r);
  const n = dates.length;
  const reason = p.alertFlagged ? p.alertReason ?? "" : "";

  const wantSpike = /spiked|rising/i.test(reason);
  const wantNonAdherence = /non-adherence/i.test(reason);
  const wantNewSwelling = /swelling/i.test(reason) && /first time/i.test(reason);

  return dates.map((ts, i) => {
    const fromEnd = n - 1 - i;
    let pain = clamp(prof.pain + (r() - 0.5) * 3, 1, 7); // unflagged ceiling is 7
    if (wantSpike && reason.includes("rising")) pain = fromEnd === 0 ? 8 : fromEnd === 1 ? 6 : fromEnd === 2 ? 4 : pain;
    else if (wantSpike && fromEnd === 0) pain = 8;
    else if (wantSpike) pain = clamp(Math.min(pain, 5), 1, 5);

    const fatigue = pain >= 6 ? "high" : pain >= 4 ? "moderate" : "low";

    let swelling = "none";
    if (prof.swelling) swelling = i === 0 ? "mild" : pick(r, ["none", "mild", "mild"]);
    if (wantNewSwelling) swelling = fromEnd === 0 ? "significant" : "none";

    const stiffness = prof.stiffness
      ? clamp(prof.stiffness[0] + r() * (prof.stiffness[1] - prof.stiffness[0]) + (pain - prof.pain) * 4, 0, 120)
      : null;

    let adherence = "yes";
    if (wantNonAdherence) adherence = fromEnd === 0 || fromEnd === 2 ? "partial" : "yes";
    else if (i === 1 && n > 7) adherence = "partial"; // old miss, outside the last-5 window

    const quote = pick(r, prof.quotes).replace("{p}", String(pain));
    const covered: MetricKey[] = ["pain", "fatigue", "swelling", "medicationAdherence"];
    if (stiffness !== null) covered.push("morningStiffness");
    const missing = (["pain", "fatigue", "swelling", "morningStiffness", "medicationAdherence"] as MetricKey[])
      .filter((m) => !covered.includes(m));

    const findings = Object.fromEntries(prof.custom.map(([name, vals]) => [name, pick(r, vals)]));
    const tracked = ["Pain", "Fatigue", "Swelling", ...(stiffness !== null ? ["Morning stiffness"] : []), "Medication adherence", ...prof.custom.map(([name]) => name)];

    return {
      id: randomUUID(),
      patientId: p.id,
      date: new Date(ts).toISOString(),
      rawTranscript: quote,
      metrics: {
        pain: { value: pain, confidence: "high", raw: String(pain) },
        fatigue: { value: fatigue, confidence: "high", raw: fatigue },
        swelling: { value: swelling, confidence: "high", raw: swelling },
        morningStiffness: { value: stiffness, confidence: stiffness === null ? null : "high", raw: stiffness === null ? null : `${stiffness} min` },
        medicationAdherence: { value: adherence, confidence: "high", raw: adherence },
      },
      coveredMetrics: covered,
      missingMetrics: missing,
      followUpUsed: r() < 0.25,
      patientQuote: quote,
      trackedParameters: tracked,
      trackedFindings: findings,
    } satisfies CheckIn;
  });
}

// Retry with new seeds until the real anomaly detector agrees with the
// directory's flag, so the card and the dashboard banner never contradict.
function generate(p: DemoPatient): { checkins: CheckIn[]; alert: ReturnType<typeof detectAnomalies> } {
  let last: ReturnType<typeof detectAnomalies> | null = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const checkins = build(p, attempt);
    const alert = detectAnomalies(checkins);
    last = alert;
    if (alert.flagged === Boolean(p.alertFlagged)) return { checkins, alert };
  }
  throw new Error(`could not generate data for ${p.id} matching alertFlagged=${p.alertFlagged} (last: ${JSON.stringify(last)})`);
}

// ── main ─────────────────────────────────────────────────────────────────────
const targets = DEMO_PATIENTS.filter((p) => !HAND_SEEDED.has(p.id));
if (!DRY) await connectRedis();

let seeded = 0;
let profileOnly = 0;

for (const p of targets) {
  const prof = PROFILES[p.condition] ?? FALLBACK;
  if (!PROFILES[p.condition]) console.warn(`  ! no profile for "${p.condition}", using Chronic Pain`);

  if (p.checkInCount === 0 || !p.lastCheckIn) {
    // No check-ins: still create the patient, and keep the outreach alert if flagged.
    if (!DRY) {
      await setPatient({ id: p.id, name: p.name, dob: p.dob, diagnosis: p.condition, lastAppointment: "2026-01-01", nextAppointment: p.nextVisit });
      await clearPatientCheckins(p.id);
      if (p.alertFlagged) await setAlert(p.id, { flagged: true, reason: p.alertReason ?? null, checkedAt: new Date().toISOString() });
    }
    console.log(`${p.name.padEnd(22)} profile only${p.alertFlagged ? " (+outreach alert)" : ""}`);
    profileOnly += 1;
    continue;
  }

  const { checkins, alert } = generate(p);
  const firstMs = Date.parse(checkins[0].date);
  const lastAppointment = new Date(firstMs - DAY).toISOString().slice(0, 10);

  if (!DRY) {
    await setPatient({ id: p.id, name: p.name, dob: p.dob, diagnosis: p.condition, lastAppointment, nextAppointment: p.nextVisit });
    await clearPatientCheckins(p.id); // idempotent
    for (const c of checkins) await completeCheckin(c, Date.parse(c.date));
    await setTrackedParams(p.id, checkins[0].trackedParameters!, "Dr. Miller");
    await setAlert(p.id, alert);
  }
  console.log(`${p.name.padEnd(22)} ${String(checkins.length).padStart(2)} check-ins  ${alert.flagged ? "FLAG: " + alert.reason : "no flag"}`);
  seeded += 1;
}

console.log(`\n${DRY ? "[dry run] " : ""}${seeded} patients with check-ins, ${profileOnly} profile-only.`);
if (!DRY) await redis.quit();
