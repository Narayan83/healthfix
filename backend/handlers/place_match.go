package handler

import (
	"regexp"
	"strings"
	"unicode"
)

var placeSplitPattern = regexp.MustCompile(`[/,\-]+`)

var placeAliases = map[string]string{
	"ABBIGERE":     "ABBIGERI",
	"ANTUR BENTUR": "ANNTUR BENTUR",
	"GAJEDRAGAD":   "GAJENDRAGADA",
	"GAJENDRAGAD":  "GAJENDRAGADA",
	"HANAGAL":      "HANGAL",
	"HANUMASAGAR":  "HANAMASAGAR",
	"HULKOTI":      "HULAKOTI",
	"KOPPALA":      "KOPPAL",
	"KUMATA":       "KUMTA",
	"MADGOAN":      "MADGAON",
	"MARGAO":       "MADGAON",
	"MULGUNDA":     "MULAGUND",
	"NAGANUR":      "NAGNUR",
	"RONA":         "RON",
	"SHIRHATTI":    "SHIRATTI",
	"SIRALI":       "SHIRALI",
}

func normalizePlace(value string) string {
	value = strings.ToUpper(strings.TrimSpace(value))
	value = strings.ReplaceAll(value, ".", " ")
	return strings.Join(strings.Fields(value), " ")
}

func compactPlace(value string) string {
	var b strings.Builder
	for _, r := range normalizePlace(value) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func canonicalPlace(value string) string {
	normalized := normalizePlace(value)
	if alias, ok := placeAliases[normalized]; ok {
		return alias
	}
	return normalized
}

func placeTokens(value string) []string {
	canonical := canonicalPlace(value)
	if canonical == "" {
		return nil
	}
	seen := map[string]struct{}{canonical: {}}
	tokens := []string{canonical}
	for _, part := range placeSplitPattern.Split(canonical, -1) {
		part = canonicalPlace(part)
		if part == "" {
			continue
		}
		if _, ok := seen[part]; ok {
			continue
		}
		seen[part] = struct{}{}
		tokens = append(tokens, part)
	}
	return tokens
}

func placeMatchesArea(place, areaName string) bool {
	if strings.TrimSpace(place) == "" || strings.TrimSpace(areaName) == "" {
		return false
	}
	area := canonicalPlace(areaName)
	areaCompact := compactPlace(area)
	if compactPlace(place) == areaCompact {
		return true
	}
	for _, token := range placeTokens(place) {
		if token == area || compactPlace(token) == areaCompact {
			return true
		}
	}
	for _, token := range placeTokens(areaName) {
		if token == canonicalPlace(place) || compactPlace(token) == compactPlace(place) {
			return true
		}
	}
	return false
}

func placeMatchesAnyArea(place string, areaNames []string) bool {
	for _, areaName := range areaNames {
		if placeMatchesArea(place, areaName) {
			return true
		}
	}
	return false
}

func doctorBelongsToAreas(city string, areaNames []string) bool {
	return placeMatchesAnyArea(city, areaNames)
}

func chemistBelongsToAreas(place string, selectedAreaNames []string) bool {
	return placeMatchesAnyArea(place, selectedAreaNames)
}
