package models

import (
	"sync"
	"testing"

	"gorm.io/gorm/schema"
)

func TestAreaAssignmentsUseExpectedJoinColumns(t *testing.T) {
	tests := []struct {
		name       string
		model      interface{}
		relation   string
		table      string
		joinFields []string
	}{
		{
			name:       "head quarter areas",
			model:      &AreaMaster{},
			relation:   "Areas",
			table:      "head_quarter_areas",
			joinFields: []string{"head_quarter_id", "area_id"},
		},
		{
			name:       "representative head quarters",
			model:      &RepresentativeMaster{},
			relation:   "HeadQuarters",
			table:      "representative_head_quarters",
			joinFields: []string{"representative_id", "head_quarter_id"},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			parsed, err := schema.Parse(test.model, &sync.Map{}, schema.NamingStrategy{})
			if err != nil {
				t.Fatalf("parse model schema: %v", err)
			}
			relation := parsed.Relationships.Relations[test.relation]
			if relation == nil || relation.JoinTable == nil {
				t.Fatalf("missing many-to-many relation %q", test.relation)
			}
			if relation.JoinTable.Table != test.table {
				t.Fatalf("join table = %q, want %q", relation.JoinTable.Table, test.table)
			}
			for _, field := range test.joinFields {
				if relation.JoinTable.FieldsByDBName[field] == nil {
					t.Errorf("missing join field %q", field)
				}
			}
		})
	}
}

func TestDailyCallReportKeepsLegacyHeadQuarterColumn(t *testing.T) {
	parsed, err := schema.Parse(&DailyCallReport{}, &sync.Map{}, schema.NamingStrategy{})
	if err != nil {
		t.Fatalf("parse daily call report schema: %v", err)
	}
	if got := parsed.FieldsByName["AreaID"].DBName; got != "assigned_area_id" {
		t.Errorf("AreaID column = %q, want assigned_area_id", got)
	}
	if got := parsed.FieldsByName["HeadQuarterID"].DBName; got != "area_id" {
		t.Errorf("HeadQuarterID column = %q, want legacy area_id", got)
	}
}
