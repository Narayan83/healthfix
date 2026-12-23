package seeds

import (
	"encoding/json"
	"strconv"

	"gorm.io/gorm"
	"health-fix-api/models"
)

// GrantDailyReportMenuFromDCR copies Daily Call Report view/edit rights onto the
// Daily Report review menu so field users can open it without a manual role edit.
func GrantDailyReportMenuFromDCR(db *gorm.DB) error {
	var dcrMenu models.Menu
	if err := db.Where("url = ?", "/daily-call-report").First(&dcrMenu).Error; err != nil {
		return nil
	}
	var reviewMenu models.Menu
	if err := db.Where("url = ?", "/daily-report").First(&reviewMenu).Error; err != nil {
		return nil
	}

	dcrKey := strconv.FormatUint(uint64(dcrMenu.ID), 10)
	reviewKey := strconv.FormatUint(uint64(reviewMenu.ID), 10)

	var rows []models.RoleManagement
	if err := db.Find(&rows).Error; err != nil {
		return err
	}
	for _, rm := range rows {
		if len(rm.RoleManagementPermissions) == 0 {
			continue
		}
		var perms map[string]map[string]bool
		if err := json.Unmarshal(rm.RoleManagementPermissions, &perms); err != nil {
			continue
		}
		dcrPerms, ok := perms[dcrKey]
		if !ok || !dcrPerms["can_view"] {
			continue
		}
		if existing, exists := perms[reviewKey]; exists && existing["can_view"] {
			continue
		}
		copied := map[string]bool{}
		for action, allowed := range dcrPerms {
			copied[action] = allowed
		}
		copied["can_view"] = true
		copied["can_update"] = true
		perms[reviewKey] = copied
		b, err := json.Marshal(perms)
		if err != nil {
			return err
		}
		if err := db.Model(&models.RoleManagement{}).Where("id = ?", rm.ID).
			Update("role_management_permissions", b).Error; err != nil {
			return err
		}
	}
	return nil
}
