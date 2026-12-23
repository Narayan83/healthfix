package handler

import (
	"errors"
	"strconv"
	"strings"

	"health-fix-api/auditlog"
	"health-fix-api/models"

	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

var errInvalidAreaIDs = errors.New("One or more selected areas do not exist")

func validateAreaIDs(ids []uint) error {
	ids = uniqueIDs(ids)
	if len(ids) == 0 {
		return nil
	}
	var count int64
	if err := masterDB.Model(&models.Area{}).Where("id IN ?", ids).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(len(ids)) {
		return errInvalidAreaIDs
	}
	return nil
}

func replaceAreas(tx *gorm.DB, headQuarter *models.AreaMaster, ids []uint) error {
	var areas []models.Area
	if ids = uniqueIDs(ids); len(ids) > 0 {
		if err := tx.Where("id IN ?", ids).Find(&areas).Error; err != nil {
			return err
		}
	}
	return tx.Model(headQuarter).Association("Areas").Replace(&areas)
}

func normalizeAreaPincode(pincode string) string {
	return strings.TrimSpace(pincode)
}

func areaMasterNameTaken(name string, excludeID uint) (bool, error) {
	var count int64
	query := masterDB.Model(&models.Area{}).Where("LOWER(name) = LOWER(?)", strings.TrimSpace(name))
	if excludeID > 0 {
		query = query.Where("id <> ?", excludeID)
	}
	if err := query.Count(&count).Error; err != nil {
		return false, err
	}
	return count > 0, nil
}

func GetAreaOptions(c *fiber.Ctx) error {
	var items []models.Area
	if err := masterDB.Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": items})
}

func GetAreas(c *fiber.Ctx) error {
	var items []models.Area
	return listMaster(c, &items, "name ASC", "name", "pincode")
}

func GetAreaByID(c *fiber.Ctx) error {
	var item models.Area
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateArea(c *fiber.Ctx) error {
	var item models.Area
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	item.Name = normalizeAreaName(item.Name)
	item.Pincode = normalizeAreaPincode(item.Pincode)
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Area name is required"})
	}
	taken, err := areaMasterNameTaken(item.Name, 0)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if taken {
		return c.Status(409).JSON(fiber.Map{"error": "Area name already exists"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	if err := masterDB.Create(&item).Error; err != nil {
		if _, ok := productDuplicateError(err); ok {
			return c.Status(409).JSON(fiber.Map{"error": "Area name already exists"})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "area", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateArea(c *fiber.Ctx) error {
	var item models.Area
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.Area
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	update.Name = normalizeAreaName(update.Name)
	update.Pincode = normalizeAreaPincode(update.Pincode)
	if update.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Area name is required"})
	}
	taken, err := areaMasterNameTaken(update.Name, item.ID)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if taken {
		return c.Status(409).JSON(fiber.Map{"error": "Area name already exists"})
	}
	if err := masterDB.Model(&item).Updates(map[string]interface{}{
		"name": update.Name, "pincode": update.Pincode, "status": update.Status,
	}).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.First(&item, item.ID).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordUpdate(masterDB, c, "area", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteArea(c *fiber.Ctx) error {
	var item models.Area
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	var inUse int64
	if err := masterDB.Table("head_quarter_areas").Where("area_id = ?", item.ID).Count(&inUse).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Area is assigned to one or more head quarters"})
	}
	if err := masterDB.Model(&models.DailyCallReport{}).Where("assigned_area_id = ?", item.ID).Count(&inUse).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Area is used by one or more daily call reports"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "area", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

func areaIsActive(status string) bool {
	status = strings.TrimSpace(status)
	return status == "" || strings.EqualFold(status, "active")
}

func collectHeadQuarterAreas(headQuarters []models.AreaMaster) map[uint][]uint {
	result := make(map[uint][]uint)
	for _, hq := range headQuarters {
		if !areaIsActive(hq.Status) {
			continue
		}
		for _, area := range hq.Areas {
			if areaIsActive(area.Status) {
				result[area.ID] = append(result[area.ID], hq.ID)
			}
		}
	}
	for areaID, hqIDs := range result {
		result[areaID] = uniqueIDs(hqIDs)
	}
	return result
}

func allActiveAreaHeadQuarterIDs(db *gorm.DB) (map[uint][]uint, error) {
	var headQuarters []models.AreaMaster
	if err := db.Preload("Areas").Find(&headQuarters).Error; err != nil {
		return nil, err
	}
	return collectHeadQuarterAreas(headQuarters), nil
}

func assignedAreaHeadQuarterIDs(db *gorm.DB, userID uint) (map[uint][]uint, error) {
	var user models.User
	err := db.Preload("Representative.HeadQuarters.Areas").First(&user, userID).Error
	if err != nil {
		return nil, err
	}
	if user.Representative == nil {
		return allActiveAreaHeadQuarterIDs(db)
	}
	return collectHeadQuarterAreas(user.Representative.HeadQuarters), nil
}

func assignedAreaOptionsForUser(userID uint) ([]assignedAreaOption, error) {
	assigned, err := assignedAreaHeadQuarterIDs(transactionDB, userID)
	if err != nil {
		return nil, err
	}
	ids := make([]uint, 0, len(assigned))
	for id := range assigned {
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return []assignedAreaOption{}, nil
	}
	var items []models.Area
	if err := transactionDB.Where("id IN ?", ids).Order("name ASC").Find(&items).Error; err != nil {
		return nil, err
	}
	options := make([]assignedAreaOption, 0, len(items))
	for _, area := range items {
		options = append(options, assignedAreaOption{
			ID: area.ID, Name: area.Name, Pincode: area.Pincode,
			HeadQuarterIDs: assigned[area.ID],
		})
	}
	return options, nil
}

func GetAssignedAreaOptions(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}
	options, err := assignedAreaOptionsForUser(userID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": options})
}

func GetDailyCallUserAreas(c *fiber.Ctx) error {
	userID := uint(c.QueryInt("user_id", 0))
	if userID == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "user_id is required"})
	}
	options, err := assignedAreaOptionsForUser(userID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return c.Status(404).JSON(fiber.Map{"error": "User not found"})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": options})
}

type assignedAreaOption struct {
	ID             uint   `json:"id"`
	Name           string `json:"name"`
	Pincode        string `json:"pincode"`
	HeadQuarterIDs []uint `json:"head_quarter_ids"`
}
