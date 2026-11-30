// Lightweight, client-side doctor auth that mirrors the patient flow (the
// patient persists `interim.patient`; the doctor persists `interim.doctor`).
// There is no doctor data model on the backend, so for the demo a single known
// physician is accepted by credential — shown on the sign-in screen.

export interface Doctor {
  name: string;
  specialty: string;
  email: string;
}

const STORAGE_KEY = "interim.doctor";

// Demo credential for the hackathon — surfaced on the login page.
const DEMO_EMAIL = "miller@interim.health";
const DEMO_PASSWORD = "interim";
const DEMO_DOCTOR: Doctor = { name: "Dr. Miller", specialty: "Rheumatology", email: DEMO_EMAIL };

export function getDoctor(): Doctor | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Doctor) : null;
  } catch {
    return null;
  }
}

// Returns the signed-in doctor on success, or null if the credentials don't match.
export function loginDoctor(email: string, password: string): Doctor | null {
  if (email.trim().toLowerCase() === DEMO_EMAIL && password === DEMO_PASSWORD) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEMO_DOCTOR));
    return DEMO_DOCTOR;
  }
  return null;
}

export function logoutDoctor() {
  localStorage.removeItem(STORAGE_KEY);
}

// "Dr. Miller" -> "DM" (first letter of each name word, honorific included).
export function doctorInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z]/g, "").charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
