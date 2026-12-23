package seeds

import (
	"fmt"
	"log"
	"os"
	"strings"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"health-fix-api/initializers"
	"health-fix-api/models"
	"health-fix-api/rolemenu"
)

func menuSeedForce() bool {
	v := strings.TrimSpace(strings.ToLower(os.Getenv("ERP_FORCE_MENU_SEED")))
	return v == "1" || v == "true" || v == "yes"
}

func healthFixMenuSync() bool {
	v := strings.TrimSpace(strings.ToLower(os.Getenv("HF_SYNC_MENUS")))
	if v == "1" || v == "true" || v == "yes" {
		return true
	}
	// Default: always align DB catalog to HealthFix (deactivates ERP leftovers).
	return true
}

func SeedAll() {
	SeedRoles()
	SeedAdminUser()
	SeedRepresentativeUsers()
	SeedMenus()
}

func SeedMenus() {
	if err := DedupeRootMenusByURL(initializers.DB); err != nil {
		log.Printf("DedupeRootMenusByURL: %v", err)
	}
	if err := DedupeChildMenusByURL(initializers.DB); err != nil {
		log.Printf("DedupeChildMenusByURL: %v", err)
	}

	var menuCount int64
	if err := initializers.DB.Model(&models.Menu{}).Count(&menuCount).Error; err != nil {
		log.Printf("SeedMenus: count menus: %v", err)
	}

	if menuCount == 0 {
		roots, err := LoadMenusSeedFromJSONFile()
		if err != nil {
			log.Printf("SeedMenus: load menus_default.json: %v", err)
			roots = nil
		}
		if len(roots) > 0 {
			if err := SeedMenusFromJSONRoots(initializers.DB, roots); err != nil {
				log.Printf("SeedMenus: from JSON: %v — falling back to hardcoded defaults", err)
				seedHardcodedMenuRoots(initializers.DB)
			}
		} else {
			seedHardcodedMenuRoots(initializers.DB)
		}
	} else if menuSeedForce() {
		fmt.Println("SeedMenus: ERP_FORCE_MENU_SEED set — filling missing default roots from code.")
		seedHardcodedMenuRoots(initializers.DB)
	}

	if healthFixMenuSync() {
		if err := SyncHealthFixMenuCatalog(initializers.DB); err != nil {
			log.Printf("SyncHealthFixMenuCatalog: %v", err)
		} else {
			fmt.Println("SeedMenus: synced active menus to HealthFix catalog (ERP entries deactivated).")
		}
	}

	if err := rolemenu.SyncRemoveOrphanedPermissionKeys(initializers.DB); err != nil {
		log.Printf("SyncRemoveOrphanedPermissionKeys: %v", err)
	}
	if err := GrantDailyReportMenuFromDCR(initializers.DB); err != nil {
		log.Printf("GrantDailyReportMenuFromDCR: %v", err)
	}
	if err := rolemenu.ExportMenusJSONFile(initializers.DB, rolemenu.MenusExportPath()); err != nil {
		log.Printf("ExportMenusJSONFile: %v", err)
	}
	if err := SaveMenusSeedJSONFromDB(initializers.DB); err != nil {
		log.Printf("SaveMenusSeedJSONFromDB: %v", err)
	}
	TryCreateUniqueRootURLIndex(initializers.DB)
}

func seedHardcodedMenuRoots(db *gorm.DB) {
	for _, m := range menuSeedHardcodedDefaults() {
		var existing models.Menu
		q := db.Model(&models.Menu{}).Where("parent_id IS NULL")
		if m.URL != "" {
			q = q.Where("url = ?", m.URL)
		} else {
			q = q.Where("menu_name = ?", m.MenuName)
		}
		r := q.Limit(1).Find(&existing)
		if r.Error != nil {
			log.Printf("Failed to look up menu %s: %v", m.MenuName, r.Error)
			continue
		}
		if r.RowsAffected > 0 {
			_ = db.Model(&existing).Updates(map[string]interface{}{
				"menu_name":  m.MenuName,
				"icon":       m.Icon,
				"sort_order": m.SortOrder,
				"is_active":  true,
				"menu_type":  "main",
			}).Error
			continue
		}
		if err := db.Create(&m).Error; err != nil {
			log.Printf("Failed to seed menu %s: %v", m.MenuName, err)
		} else {
			fmt.Printf("Seeded Menu: %s\n", m.MenuName)
		}
	}
}

func SeedRoles() {
	roles := []models.Role{
		{RoleName: "Super Admin", Description: "Has full access to the system"},
		{RoleName: "Admin", Description: "Administrator"},
		{RoleName: "User", Description: "Standard User"},
	}

	for _, r := range roles {
		var count int64
		initializers.DB.Model(&models.Role{}).Where("role_name = ?", r.RoleName).Count(&count)
		if count == 0 {
			if err := initializers.DB.Create(&r).Error; err != nil {
				log.Printf("Failed to seed role %s: %v", r.RoleName, err)
			} else {
				fmt.Printf("Seeded Role: %s\n", r.RoleName)
			}
		}
	}
}

func SeedAdminUser() {
	hash, _ := bcrypt.GenerateFromPassword([]byte("admin123"), bcrypt.DefaultCost)

	admin := models.User{
		Firstname:     "System",
		Lastname:      "Admin",
		Email:         "admin@admin.com",
		Password:      string(hash),
		PlainPassword: "admin123",
		MobileNumber:  "0000000000",
		Active:        true,
		IsUser:        true,
		Usercode:      stringPtr("ADM001"),
	}

	var existingUser models.User
	ur := initializers.DB.Where("email = ?", admin.Email).Limit(1).Find(&existingUser)
	if ur.Error != nil {
		log.Printf("Failed to look up admin user: %v", ur.Error)
		return
	}
	if ur.RowsAffected > 0 {
		fmt.Printf("Admin user already exists, skipping seed.\n")
		return
	}

	if err := initializers.DB.Create(&admin).Error; err != nil {
		log.Printf("Failed to create admin user: %v", err)
		return
	}
	fmt.Printf("Seeded Super Admin User: admin@admin.com / admin123\n")

	var role models.Role
	rr := initializers.DB.Where("role_name = ?", "Super Admin").Limit(1).Find(&role)
	if rr.Error != nil {
		log.Printf("Failed to look up Super Admin role: %v", rr.Error)
		return
	}
	if rr.RowsAffected == 0 {
		log.Printf("Super Admin role not found; assign role manually to admin user\n")
		return
	}
	mapping := models.UserRoleMapping{
		UserID: admin.ID,
		RoleID: role.ID,
	}
	if err := initializers.DB.Create(&mapping).Error; err != nil {
		log.Printf("Failed to assign role to admin: %v", err)
	} else {
		fmt.Printf("Assigned Super Admin role to user\n")
	}
}

func stringPtr(s string) *string {
	return &s
}
