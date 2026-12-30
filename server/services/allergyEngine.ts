import crypto from "crypto";
import type { AllergyConflict, AllergyEntry, PrescriptionItem } from "../types.js";

// MOD-05 Pharmacological Drug-Class & Synonym Expansion Map
const DRUG_CLASS_MAP: Record<string, string[]> = {
  penicillin: [
    "penicillin",
    "amoxicillin",
    "ampicillin",
    "piperacillin",
    "tazobactam",
    "augmentin",
    "co-amoxiclav",
    "dicloxacillin",
    "nafcillin",
    "flucloxacillin",
    "amoxil",
  ],
  cephalosporin: [
    "cephalosporin",
    "cephalexin",
    "cefuroxime",
    "ceftriaxone",
    "cefixime",
    "cefadroxil",
    "cefpodoxime",
    "cefepime",
  ],
  sulfa: [
    "sulfa",
    "sulfonamide",
    "sulfamethoxazole",
    "bactrim",
    "septra",
    "co-trimoxazole",
    "trimethoprim-sulfamethoxazole",
    "sulfasalazine",
    "sulfadiazine",
  ],
  nsaid: [
    "nsaid",
    "ibuprofen",
    "aspirin",
    "naproxen",
    "diclofenac",
    "ketorolac",
    "meloxicam",
    "celecoxib",
    "mefenamic",
    "indomethacin",
    "advil",
    "motrin",
    "combiflam",
  ],
  fluoroquinolone: [
    "fluoroquinolone",
    "ciprofloxacin",
    "levofloxacin",
    "moxifloxacin",
    "ofloxacin",
    "norfloxacin",
  ],
  macrolide: [
    "macrolide",
    "azithromycin",
    "clarithromycin",
    "erythromycin",
    "roxithromycin",
  ],
  opioid: [
    "opioid",
    "morphine",
    "codeine",
    "tramadol",
    "oxycodone",
    "fentanyl",
    "hydrocodone",
  ],
  ace_inhibitor: [
    "ace inhibitor",
    "lisinopril",
    "enalapril",
    "ramipril",
    "captopril",
    "perindopril",
  ],
  statin: ["statin", "atorvastatin", "rosuvastatin", "simvastatin", "pravastatin"],
  contrast_dye: ["contrast", "iodinated contrast", "iohexol", "radiocontrast", "iodine"],
  latex: ["latex"],
  shellfish: ["shellfish", "iodine", "iodinated contrast"],
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9\s-]/g, "");
}

function expandClasses(term: string): Set<string> {
  const norm = normalizeToken(term);
  const tokens = new Set<string>([norm]);

  for (const [className, members] of Object.entries(DRUG_CLASS_MAP)) {
    const classMatched =
      norm.includes(className.replace("_", " ")) ||
      members.some((m) => norm.includes(m) || m.includes(norm));
    if (classMatched && norm.length >= 3) {
      tokens.add(`class:${className}`);
      for (const m of members) tokens.add(m);
    }
  }
  return tokens;
}

export function evaluateAllergyConflicts(
  allergies: AllergyEntry[],
  prescriptions: Pick<PrescriptionItem, "drugName">[]
): AllergyConflict[] {
  const conflicts: AllergyConflict[] = [];
  const seen = new Set<string>();

  for (const rx of prescriptions) {
    if (!rx.drugName?.trim()) continue;
    const drugNorm = normalizeToken(rx.drugName);
    const drugTokens = expandClasses(drugNorm);

    for (const allergy of allergies) {
      const allergenNorm = normalizeToken(allergy.substance);
      const allergenTokens = expandClasses(allergenNorm);

      let matchedClass = "";
      for (const tok of drugTokens) {
        if (allergenTokens.has(tok)) {
          matchedClass = tok.startsWith("class:")
            ? tok.slice(6).replace("_", " ")
            : allergy.substance;
          break;
        }
      }

      if (matchedClass) {
        const key = `${drugNorm}::${allergenNorm}`;
        if (seen.has(key)) continue;
        seen.add(key);

        conflicts.push({
          warningId: `w-${crypto.randomBytes(4).toString("hex")}`,
          drugName: rx.drugName.trim(),
          matchedAllergen: allergy.substance,
          matchedClass,
          severity: allergy.severity,
          guidance:
            allergy.severity === "LIFE_THREATENING" || allergy.severity === "SEVERE"
              ? `High-risk ${allergy.severity.toLowerCase().replace("_", "-")} hypersensitivity match. Substitute an alternative drug class unless emergency clinical override is documented.`
              : `Recorded ${allergy.severity.toLowerCase()} allergy match (${allergy.reaction || "hypersensitivity"}). Verify tolerance or document clinical override justification.`,
        });
      }
    }
  }

  return conflicts;
}
