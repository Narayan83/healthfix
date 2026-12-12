package models

import "time"

type Area struct {
	ID        uint      `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name" gorm:"type:varchar(255);not null;uniqueIndex"`
	Pincode   string    `json:"pincode" gorm:"type:varchar(16)"`
	Status    string    `json:"status" gorm:"type:varchar(32);default:active"`
	CreatedAt time.Time `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt time.Time `json:"updated_at" gorm:"autoUpdateTime"`
}

func (Area) TableName() string {
	return "areas"
}
