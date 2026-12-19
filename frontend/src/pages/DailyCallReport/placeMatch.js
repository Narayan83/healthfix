const PLACE_ALIASES = {
  ABBIGERE: "ABBIGERI",
  "ANTUR BENTUR": "ANNTUR BENTUR",
  GAJEDRAGAD: "GAJENDRAGADA",
  GAJENDRAGAD: "GAJENDRAGADA",
  HANAGAL: "HANGAL",
  HANUMASAGAR: "HANAMASAGAR",
  HULKOTI: "HULAKOTI",
  KOPPALA: "KOPPAL",
  KUMATA: "KUMTA",
  MADGOAN: "MADGAON",
  MARGAO: "MADGAON",
  MULGUNDA: "MULAGUND",
  NAGANUR: "NAGNUR",
  RONA: "RON",
  SHIRHATTI: "SHIRATTI",
  SIRALI: "SHIRALI",
};

export function normalizePlace(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/\./g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function compactPlace(value) {
  return normalizePlace(value).replace(/[^A-Z0-9]/g, "");
}

export function canonicalPlace(value) {
  const normalized = normalizePlace(value);
  return PLACE_ALIASES[normalized] || normalized;
}

export function placeTokens(value) {
  const canonical = canonicalPlace(value);
  if (!canonical) return [];
  const tokens = new Set([canonical]);
  canonical.split(/[/,\-]+/).forEach((part) => {
    const token = canonicalPlace(part);
    if (token) tokens.add(token);
  });
  return [...tokens];
}

export function placeMatchesArea(place, areaName) {
  if (!String(place || "").trim() || !String(areaName || "").trim()) return false;
  const area = canonicalPlace(areaName);
  const areaCompact = compactPlace(area);
  if (compactPlace(place) === areaCompact) return true;
  if (placeTokens(place).some((token) => token === area || compactPlace(token) === areaCompact)) {
    return true;
  }
  return placeTokens(areaName).some(
    (token) => token === canonicalPlace(place) || compactPlace(token) === compactPlace(place)
  );
}

export function findMatchingArea(place, areas) {
  return (areas || []).find((area) => placeMatchesArea(place, area.name)) || null;
}
