package handler

import "testing"

func TestPlaceMatchesArea(t *testing.T) {
	tests := []struct {
		place string
		area  string
		want  bool
	}{
		{"CURCHOREM", "CURCHOREM", true},
		{"curchorem", "Curchorem", true},
		{"PONDA", "CURCHOREM", false},
		{"NAGANUR/MUDALGI", "MUDALGI", true},
		{"NAGANUR/MUDALGI", "NAGNUR", true},
		{"C.BAGEWADI/BAILHONGAL", "BAILHONGAL", true},
		{"C.BAGEWADI/BAILHONGAL", "C BAGEWADI", true},
		{"MARGAO", "MADGAON", true},
		{"KUMATA", "KUMTA", true},
		{"HANAGAL", "HANGAL", true},
		{"GAJEDRAGAD", "GAJENDRAGADA", true},
		{"KOPPALA", "KOPPAL", true},
		{"YELLAPUR", "SIRSI", false},
		{"", "SIRSI", false},
	}
	for _, test := range tests {
		if got := placeMatchesArea(test.place, test.area); got != test.want {
			t.Errorf("placeMatchesArea(%q, %q) = %v, want %v", test.place, test.area, got, test.want)
		}
	}
}

func TestChemistBelongsToAreas(t *testing.T) {
	selected := []string{"PONDA"}
	if !chemistBelongsToAreas("PONDA", selected) {
		t.Fatal("expected exact area chemist to match")
	}
	if chemistBelongsToAreas("CURCHOREM", selected) {
		t.Fatal("did not expect chemist from another mapped area")
	}
	if chemistBelongsToAreas("NAVELIM", selected) {
		t.Fatal("unmapped chemist place should not match a specific area name")
	}
}

func TestDoctorBelongsToAreas(t *testing.T) {
	if !doctorBelongsToAreas("DHARWAD", []string{"HUBLI", "DHARWAD"}) {
		t.Fatal("expected doctor city to match selected area")
	}
	if doctorBelongsToAreas("HUBLI", []string{"DHARWAD"}) {
		t.Fatal("did not expect doctor from another selected-out area")
	}
}
