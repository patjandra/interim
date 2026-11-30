// Conversation simulator: roleplays a patient (via Claude) doing a between-visit
// check-in against the running backend, driving follow-ups with the SAME shared
// logic the patient UI uses (followupStepsFor). It verifies that the staged
// follow-ups actually lead the patient to give the concrete value each tracked
// metric needs (e.g. pain -> a 0-10 rating), across many conditions / topic sets.
//
// Run (from backend/, so tsx + root .env resolve):
//   npm run sim              # default persona (Rheumatoid Arthritis)
//   npm run sim -- asthma    # pick a persona by name substring
//   npm run sim -- all       # run every persona
// The backend must be running (npm run dev). Override target with SIM_API_BASE.
//
// To avoid polluting real demo patients, every persona runs against ONE dedicated
// scratch patient whose tracked topics are reset to the persona's list per run.

import "../backend/src/env.js"; // load root .env so ANTHROPIC_API_KEY is set
import { anthropic } from "../backend/src/services/claude.js";
import { followupStepsFor } from "../shared/followups.js";

const API = process.env.SIM_API_BASE ?? "http://127.0.0.1:3001";

// Dedicated scratch patient — created once, reused for every persona run.
const SIM_PATIENT = {
  name: "Interim Sim",
  dob: "1990-06-15",
  diagnosis: "Simulation",
  lastAppointment: "2026-01-01",
  nextAppointment: "2026-12-01",
};

interface Persona {
  condition: string;
  topics: string[]; // the doctor's tracked updates for this condition
  // The patient's TRUE status per topic — what they reveal when pressed.
  truth: Record<string, string>;
  opening: string; // first utterance, intentionally partial/vague like a real person
}

const PERSONAS: Persona[] = [
  {
    condition: "Rheumatoid Arthritis",
    topics: ["Pain level", "Morning stiffness", "Joint swelling", "Fatigue", "Mobility", "Medication adherence", "Flare-ups", "Daily task ability"],
    truth: {
      "Pain level": "about a 7 out of 10, worst in the hands",
      "Morning stiffness": "around 45 minutes before it loosens up",
      "Joint swelling": "significant, my knuckles are puffy",
      "Fatigue": "high, my energy has been really low",
      "Mobility": "limited, maybe a 4 out of 10",
      "Medication adherence": "I missed two doses this week",
      "Flare-ups": "two flares this week, both in the evening",
      "Daily task ability": "struggling, about a 5 out of 10",
    },
    opening: "My hands have been really rough this week, especially first thing in the morning.",
  },
  {
    condition: "Asthma",
    topics: ["Shortness of breath", "Wheezing", "Coughing", "Nighttime symptoms", "Rescue inhaler use", "Exercise tolerance", "Trigger exposure", "Chest tightness"],
    truth: {
      "Shortness of breath": "moderate, about a 6 out of 10 on bad days",
      "Wheezing": "yes, mostly in the evenings",
      "Coughing": "frequent, especially at night",
      "Nighttime symptoms": "waking up about three nights this week",
      "Rescue inhaler use": "using it about four times a day",
      "Exercise tolerance": "low, I get winded on the stairs, maybe a 3 out of 10",
      "Trigger exposure": "lots of pollen and some cigarette smoke",
      "Chest tightness": "about a 5 out of 10",
    },
    opening: "My breathing hasn't been great lately, I've been reaching for my inhaler a lot.",
  },
  {
    condition: "Migraine",
    topics: ["Headache intensity", "Headache frequency", "Headache duration", "Nausea", "Light or sound sensitivity", "Aura", "Medication use", "Suspected triggers"],
    truth: {
      "Headache intensity": "about an 8 out of 10 at the peak",
      "Headache frequency": "four headaches this week",
      "Headache duration": "they last around 6 hours each",
      "Nausea": "yes, pretty bad during the worst ones, maybe a 7 out of 10",
      "Light or sound sensitivity": "very sensitive to light and noise",
      "Aura": "yes, I get flickering spots before they start",
      "Medication use": "I took my triptan as prescribed",
      "Suspected triggers": "skipped meals and not enough sleep",
    },
    opening: "I've had a string of really bad headaches this week and they've knocked me out.",
  },
  {
    condition: "Depression / Anxiety",
    topics: ["Mood", "Sleep quality", "Energy", "Appetite", "Anxiety level", "Motivation", "Social withdrawal", "Ability to work or study"],
    truth: {
      "Mood": "low, around a 4 out of 10",
      "Sleep quality": "poor, maybe a 3 out of 10, waking up a lot",
      "Energy": "low, I've been dragging all day",
      "Appetite": "down, I've been skipping meals",
      "Anxiety level": "high, about a 7 out of 10",
      "Motivation": "very low, hard to start anything",
      "Social withdrawal": "yes, I've been avoiding friends",
      "Ability to work or study": "struggling to focus, maybe a 4 out of 10",
    },
    opening: "Honestly I've just been feeling really down and on edge this past couple of weeks.",
  },
  {
    condition: "IBS / Digestive Issues",
    topics: ["Abdominal pain", "Bloating", "Bowel movement frequency", "Diarrhea or constipation", "Nausea", "Food triggers", "Urgency", "Appetite"],
    truth: {
      "Abdominal pain": "about a 6 out of 10, crampy after meals",
      "Bloating": "pretty bad most evenings, a 7 out of 10",
      "Bowel movement frequency": "more often than usual, maybe five times a day",
      "Diarrhea or constipation": "mostly diarrhea this week",
      "Nausea": "mild, a 3 out of 10",
      "Food triggers": "dairy and spicy food set it off",
      "Urgency": "yes, sudden and hard to hold",
      "Appetite": "reduced, I've been eating less",
    },
    opening: "My stomach has been a mess this week, lots of cramping after I eat.",
  },
  {
    condition: "Post-Surgery Recovery",
    topics: ["Pain level", "Swelling", "Wound concerns", "Mobility", "Sleep", "Medication use", "Fever or chills", "Recovery exercise ability"],
    truth: {
      "Pain level": "about a 5 out of 10, worse in the evening",
      "Swelling": "mild around the incision",
      "Wound concerns": "a little redness but no discharge",
      "Mobility": "improving slowly, maybe a 6 out of 10",
      "Sleep": "interrupted by discomfort, a 4 out of 10",
      "Medication use": "taking the pain meds as prescribed",
      "Fever or chills": "no fever, no chills",
      "Recovery exercise ability": "doing the exercises but it's hard, a 5 out of 10",
    },
    opening: "Recovery is going okay I think, but the incision area is still bothering me.",
  },
  {
    condition: "Heart Failure / Cardiac Monitoring",
    topics: ["Shortness of breath", "Fatigue", "Leg or ankle swelling", "Weight change", "Exercise tolerance", "Dizziness", "Sleep breathing", "Medication adherence"],
    truth: {
      "Shortness of breath": "worse this week, about a 6 out of 10 with activity",
      "Fatigue": "high, very low energy",
      "Leg or ankle swelling": "yes, my ankles are noticeably swollen",
      "Weight change": "up about four pounds in three days",
      "Exercise tolerance": "low, I get winded quickly, a 3 out of 10",
      "Dizziness": "a little when I stand up fast",
      "Sleep breathing": "I've been propping up on extra pillows to breathe",
      "Medication adherence": "took all my meds as prescribed",
    },
    opening: "I've been more winded than usual and my ankles look swollen.",
  },
  {
    condition: "Chronic Back Pain",
    topics: ["Pain level", "Stiffness", "Mobility", "Numbness or tingling", "Sleep disruption", "Activity tolerance", "Medication use", "Flare triggers"],
    truth: {
      "Pain level": "about a 7 out of 10 in the lower back",
      "Stiffness": "stiff for about 30 minutes in the morning",
      "Mobility": "limited bending, maybe a 4 out of 10",
      "Numbness or tingling": "yes, some tingling down my right leg",
      "Sleep disruption": "waking up two or three times from the pain",
      "Activity tolerance": "low, can't sit long, a 4 out of 10",
      "Medication use": "taking the anti-inflammatories as prescribed",
      "Flare triggers": "long sitting and lifting set it off",
    },
    opening: "My lower back has been flaring up and it's been hard to sit or sleep.",
  },
];

async function patientReply(persona: Persona, question: string, history: string): Promise<string> {
  const system = `You are roleplaying a patient with ${persona.condition} doing a short between-visit voice check-in.
Your TRUE status:
${Object.entries(persona.truth).map(([k, v]) => `- ${k}: ${v}`).join("\n")}
Rules:
- Reply ONLY to the assistant's latest question, in one or two short, natural spoken sentences.
- To a general/opening question, be a little vague (like a real person).
- When asked something precise (a 0-10 rating, minutes, yes/no, low/moderate/high), give the
  specific answer that matches your true status above.
- Never list all your symptoms at once. Never break character or mention being an AI.`;

  const msg = await anthropic.messages.create({
    model: process.env.EXTRACTION_MODEL ?? "claude-haiku-4-5",
    max_tokens: 120,
    system,
    messages: [
      { role: "user", content: `Conversation so far:\n${history}\n\nAssistant just asked: "${question}"\n\nYour reply:` },
    ],
  });
  const block = msg.content.find((b) => b.type === "text");
  return block && block.type === "text" ? block.text.trim() : "";
}

async function req(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok && r.status !== 409) throw new Error(`${method} ${path} -> ${r.status} ${await r.text()}`);
  return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
}

// Create the scratch patient if needed, then return its id (login resolves an
// existing one). Tracked topics are set per persona just before each run.
async function ensureSimPatient(): Promise<string> {
  const created = await req("POST", "/api/patient", SIM_PATIENT);
  if (created.status === 201) return created.body.id;
  const found = await req("POST", "/api/patient/login", { name: SIM_PATIENT.name, dob: SIM_PATIENT.dob });
  return found.body.id;
}

async function run(persona: Persona, patientId: string) {
  await req("PUT", `/api/patient/${patientId}/parameters`, { parameters: persona.topics });

  const askCount: Record<string, number> = {};
  const lines: string[] = [];
  const log = (who: string, text: string) => {
    lines.push(`${who}: ${text}`);
    console.log(`${who.padEnd(9)} ${text}`);
  };

  console.log(`\n=== ${persona.condition} — ${persona.topics.length} tracked topics (${API}) ===\n`);

  log("Patient", persona.opening);
  let res = (await req("POST", "/api/checkin", { patientId, transcript: persona.opening })).body;
  const checkinId = res.checkinId;

  let turns = 0;
  const MAX = persona.topics.length * 2 + 2;
  while (res.missingTopics?.length && turns < MAX) {
    turns++;
    // Mirror the patient UI's target selection: prefer a touched-on (ambiguous)
    // topic over the next untouched gap, then escalate the staged question.
    const target: string =
      res.missingTopics.find((m: string) => res.ambiguousTopics?.includes(m)) ?? res.missingTopics[0];
    const key = target.toLowerCase();
    const steps = followupStepsFor(target);
    const stage = Math.min(askCount[key] ?? 0, steps.length - 1);
    askCount[key] = (askCount[key] ?? 0) + 1;
    const question = steps[stage];

    log("Assistant", `(${target}) ${question}`);
    const reply = await patientReply(persona, question, lines.join("\n"));
    log("Patient", reply);

    res = (await req("POST", `/api/checkin/${checkinId}/followup`, { transcript: reply, context: question })).body;
  }

  const done = !res.missingTopics?.length;
  // Non-destructive by default (in-progress key just expires). SIM_COMPLETE=1 saves.
  if (done && process.env.SIM_COMPLETE === "1") await req("POST", `/api/checkin/${checkinId}/complete`, {});

  const covered = (res.coveredTopics ?? []).length;
  console.log(`\nRESULT: ${covered}/${persona.topics.length} covered in ${turns} follow-up turns ` +
    `${done ? "✓ converged" : "✗ did not converge"}`);
  if (res.missingTopics?.length) console.log("missing:", res.missingTopics);
  return done;
}

async function main() {
  const arg = (process.argv[2] ?? "").trim().toLowerCase();
  let selected: Persona[];
  if (arg === "all") {
    selected = PERSONAS;
  } else if (arg) {
    selected = PERSONAS.filter((p) => p.condition.toLowerCase().includes(arg));
    if (selected.length === 0) {
      console.error(`No persona matches "${arg}". Options: ${PERSONAS.map((p) => p.condition).join(" | ")} | all`);
      process.exit(1);
    }
  } else {
    selected = [PERSONAS[0]];
  }

  const patientId = await ensureSimPatient();
  const results: { condition: string; ok: boolean }[] = [];
  for (const persona of selected) {
    const ok = await run(persona, patientId);
    results.push({ condition: persona.condition, ok });
  }

  if (results.length > 1) {
    console.log("\n=== SUMMARY ===");
    for (const r of results) console.log(`${r.ok ? "✓" : "✗"} ${r.condition}`);
  }
}

main().catch((e) => {
  console.error("simulation failed:", e);
  process.exit(1);
});
