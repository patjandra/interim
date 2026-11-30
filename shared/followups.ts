// Staged, ailment-agnostic follow-up questions for any tracked topic.
//
// Each topic resolves to an ordered list of questions: stage 0 is a gentle
// presence check ("have you had any X?"), and the final stage is the precise
// question that yields the value the doctor actually needs (e.g. pain -> a 0-10
// rating). The caller escalates the stage on each re-ask of the same topic.
//
// Wording is deliberately generic — no "joint pain"/"joint swelling" — so it
// works across conditions. Unknown / doctor-defined topics are classified by
// type and still drive to a concrete value, defaulting to a 0-10 rating since
// most symptoms can be scored that way. This is shared by the patient UI and
// the conversation simulator so both ask identical questions.

export type MetricType = "rating" | "duration" | "adherence" | "level" | "presence";

export function normalizeTopic(topic: string): string {
  return topic.trim().toLowerCase();
}

// Classify a free-form topic into the kind of answer we want from the patient.
export function metricType(topic: string): MetricType {
  const t = normalizeTopic(topic);
  if (/\b(medication|adherence|dose|doses|meds|pill|pills|treatment|therapy)\b/.test(t)) return "adherence";
  if (/\b(stiff|stiffness|duration|how long|episode|episodes)\b/.test(t)) return "duration";
  if (/\b(fatigue|energy|tiredness)\b/.test(t)) return "level";
  if (/\b(swelling|swollen|rash|fever|bleeding|cough|numbness)\b/.test(t)) return "presence";
  // Most symptoms (pain, mood, sleep, nausea, anxiety, headache, ...) score 0-10.
  return "rating";
}

// Ordered follow-up questions for a topic. The last entry is always the one that
// extracts the concrete value.
export function followupStepsFor(topic: string): string[] {
  const t = normalizeTopic(topic);

  // Specific known metrics keep wording aligned with how the extractor scores
  // them (fatigue -> level, swelling -> none/mild/significant, etc.).
  switch (t) {
    case "pain":
      return [
        "Have you had any pain since your last check-in?",
        "On a scale of 0 to 10, what number best matches that pain?",
      ];
    case "fatigue":
      return [
        "How have your energy levels been: low, moderate, or high? Low means very fatigued.",
      ];
    case "swelling":
      return [
        "Have you noticed any swelling?",
        "Would you say that swelling is mild or significant?",
      ];
    case "morning stiffness":
    case "stiffness":
      return [
        "Did you wake up with any stiffness?",
        "About how many minutes did it last before it eased up?",
      ];
    case "medication adherence":
    case "medication":
      return [
        "Were you able to take your medication as prescribed?",
        "Did you take the full dose exactly as prescribed, yes or no?",
      ];
  }

  // Custom / doctor-defined topics: classify, then drive to a concrete value.
  const label = t;
  switch (metricType(topic)) {
    case "adherence":
      return [
        `Have you been keeping up with your ${label}?`,
        `Did you follow it exactly as prescribed, yes or no?`,
      ];
    case "duration":
      return [
        `Have you had any ${label}?`,
        `About how many minutes did it last?`,
      ];
    case "level":
      return [
        `How would you describe your ${label}: low, moderate, or high?`,
      ];
    case "presence":
      return [
        `Have you noticed any ${label}?`,
        `Would you say it has been mild or significant?`,
      ];
    case "rating":
    default:
      return [
        `Have you experienced any ${label} since your last check-in?`,
        `On a scale of 0 to 10, how would you rate your ${label}?`,
      ];
  }
}
