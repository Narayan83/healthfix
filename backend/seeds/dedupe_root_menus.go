package seeds

import (
	"fmt"
	"strings"

	"health-fix-api/models"
	"health-fix-api/rolemenu"
	"gorm.io/gorm"
)

func DedupeRootMenusByURL(db *gorm.DB) error {
	var roots []models.Menu
	if err := db.Where("parent_id IS NULL").Order("id ASC").Find(&roots).Error; err != nil {
		return err
	}
	groups := make(map[string][]models.Menu)
	for _, r := range roots {
		k := rootDedupeKey(r)
		groups[k] = append(groups[k], r)
	}

	return db.Transaction(func(tx *gorm.DB) error {
		for _, g := range groups {
			if len(g) < 2 {
				continue
			}
			keeper := g[0].ID
			dupIDs := make([]uint, 0, len(g)-1)
			for _, r := range g[1:] {
				dupIDs = append(dupIDs, r.ID)
			}
			if err := tx.Model(&models.Menu{}).Where("parent_id IN ?", dupIDs).Update("parent_id", keeper).Error; err != nil {
				return err
			}
			if err := rolemenu.RepointRoleManagementFKIfDeleting(tx, dupIDs); err != nil {
				return err
			}
			if err := rolemenu.PrunePermissionKeysForMenuIDs(tx, dupIDs); err != nil {
				return err
			}
			if err := tx.Where("id IN ?", dupIDs).Delete(&models.Menu{}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func rootDedupeKey(r models.Menu) string {
	u := strings.TrimSpace(strings.ToLower(r.URL))
	if u != "" {
		return "url:" + u
	}
	return fmt.Sprintf("id:%d", r.ID)
}

func DedupeChildMenusByURL(db *gorm.DB) error {
	var children []models.Menu
	if err := db.Where("parent_id IS NOT NULL AND url <> ''").Order("id ASC").Find(&children).Error; err != nil {
		return err
	}
	groups := make(map[string][]models.Menu)
	for _, child := range children {
		key := strings.TrimSpace(strings.ToLower(child.URL))
		groups[key] = append(groups[key], child)
	}

	return db.Transaction(func(tx *gorm.DB) error {
		for _, group := range groups {
			if len(group) < 2 {
				continue
			}
			dupIDs := make([]uint, 0, len(group)-1)
			for _, child := range group[1:] {
				dupIDs = append(dupIDs, child.ID)
			}
			if err := rolemenu.RepointRoleManagementFKIfDeleting(tx, dupIDs); err != nil {
				return err
			}
			if err := rolemenu.PrunePermissionKeysForMenuIDs(tx, dupIDs); err != nil {
				return err
			}
			if err := tx.Where("id IN ?", dupIDs).Delete(&models.Menu{}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}
