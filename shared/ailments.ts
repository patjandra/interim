// Catalog of conditions a doctor can assign to a patient, each mapped to the
// symptoms/updates the patient is then tracked and prompted on. Selecting
// ailments (at patient creation or later) populates the patient's tracked
// parameters from the union of these symptoms — which is what the patient-side
// check-in shows as topics and asks follow-ups about.

export interface Ailment {
  name: string;
  symptoms: string[];
}

export const AILMENTS: Ailment[] = [
  {
    name: "Rheumatoid Arthritis",
    symptoms: ["Pain level", "Morning stiffness", "Joint swelling", "Fatigue", "Mobility", "Medication adherence", "Flare-ups", "Daily task ability"],
  },
  {
    name: "Asthma",
    symptoms: ["Shortness of breath", "Wheezing", "Coughing", "Nighttime symptoms", "Rescue inhaler use", "Exercise tolerance", "Trigger exposure", "Chest tightness"],
  },
  {
    name: "Migraine",
    symptoms: ["Headache intensity", "Headache frequency", "Headache duration", "Nausea", "Light or sound sensitivity", "Aura", "Medication use", "Suspected triggers"],
  },
  {
    name: "Depression / Anxiety",
    symptoms: ["Mood", "Sleep quality", "Energy", "Appetite", "Anxiety level", "Motivation", "Social withdrawal", "Ability to work or study"],
  },
  {
    name: "IBS / Digestive Issues",
    symptoms: ["Abdominal pain", "Bloating", "Bowel movement frequency", "Diarrhea or constipation", "Nausea", "Food triggers", "Urgency", "Appetite"],
  },
  {
    name: "Post-Surgery Recovery",
    symptoms: ["Pain level", "Swelling", "Wound concerns", "Mobility", "Sleep", "Medication use", "Fever or chills", "Recovery exercise ability"],
  },
  {
    name: "Heart Failure / Cardiac Monitoring",
    symptoms: ["Shortness of breath", "Fatigue", "Leg or ankle swelling", "Weight change", "Exercise tolerance", "Dizziness", "Sleep breathing", "Medication adherence"],
  },
  {
    name: "Chronic Back Pain",
    symptoms: ["Pain level", "Stiffness", "Mobility", "Numbness or tingling", "Sleep disruption", "Activity tolerance", "Medication use", "Flare triggers"],
  },
];

export const AILMENT_NAMES: string[] = AILMENTS.map((a) => a.name);

function findAilment(name: string): Ailment | undefined {
  return AILMENTS.find((a) => a.name === name);
}

// De-duplicated (case-insensitive) union of the symptoms for the given ailments,
// preserving first-seen order.
export function symptomsForAilments(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of names) {
    for (const symptom of findAilment(name)?.symptoms ?? []) {
      const key = symptom.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(symptom);
      }
    }
  }
  return out;
}

// An ailment is "active" when every one of its symptoms is currently tracked.
export function isAilmentActive(name: string, tracked: string[]): boolean {
  const set = new Set(tracked.map((t) => t.toLowerCase()));
  const symptoms = findAilment(name)?.symptoms ?? [];
  return symptoms.length > 0 && symptoms.every((s) => set.has(s.toLowerCase()));
}

// Toggle an ailment against a tracked-parameter list. Turning it on adds all its
// symptoms; turning it off removes its symptoms EXCEPT those still required by
// another ailment that stays active, so shared symptoms aren't lost. Custom
// (non-catalog) parameters are always preserved.
export function toggleAilment(name: string, tracked: string[]): string[] {
  if (isAilmentActive(name, tracked)) {
    const otherActive = AILMENT_NAMES.filter((n) => n !== name && isAilmentActive(n, tracked));
    const keep = new Set(symptomsForAilments(otherActive).map((s) => s.toLowerCase()));
    const removing = new Set((findAilment(name)?.symptoms ?? []).map((s) => s.toLowerCase()));
    return tracked.filter((t) => !removing.has(t.toLowerCase()) || keep.has(t.toLowerCase()));
  }
  // Add this ailment's symptoms (union, case-insensitive), preserving order.
  const have = new Set(tracked.map((t) => t.toLowerCase()));
  const additions = (findAilment(name)?.symptoms ?? []).filter((s) => !have.has(s.toLowerCase()));
  return [...tracked, ...additions];
}
