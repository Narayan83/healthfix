package models

import "time"

type RepresentativeMaster struct {
	ID             uint         `json:"id" gorm:"primaryKey"`
	Name           string       `json:"name" gorm:"type:varchar(255);not null"`
	Code           string       `json:"code" gorm:"type:varchar(64)"`
	Mobile         string       `json:"mobile" gorm:"type:varchar(32)"`
	Email          string       `json:"email" gorm:"type:varchar(255)"`
	Territory      string       `json:"territory" gorm:"type:varchar(255)"`
	Status         string       `json:"status" gorm:"type:varchar(32);default:active"`
	HeadQuarters   []AreaMaster `json:"head_quarters,omitempty" gorm:"many2many:representative_head_quarters;foreignKey:ID;joinForeignKey:RepresentativeID;references:ID;joinReferences:HeadQuarterID"`
	HeadQuarterIDs []uint       `json:"head_quarter_ids,omitempty" gorm:"-"`
	CreatedAt      time.Time    `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt      time.Time    `json:"updated_at" gorm:"autoUpdateTime"`
}
