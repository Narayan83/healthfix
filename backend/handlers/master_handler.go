package handler

import (
	"errors"
	"math"
	"strconv"
	"strings"

	"health-fix-api/auditlog"
	"health-fix-api/models"

	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

var masterDB *gorm.DB
var errInvalidHeadQuarterIDs = errors.New("One or more selected head quarters do not exist")

func SetMasterDB(db *gorm.DB) {
	masterDB = db
}

func listMaster(c *fiber.Ctx, model interface{}, orderBy string, filterCols ...string) error {
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	if orderBy == "" {
		orderBy = "id ASC"
	}

	query := masterDB.Model(model)
	if filter != "" && len(filterCols) > 0 {
		clause := filterCols[0] + " ILIKE ?"
		args := []interface{}{"%" + filter + "%"}
		for i := 1; i < len(filterCols); i++ {
			clause += " OR " + filterCols[i] + " ILIKE ?"
			args = append(args, "%"+filter+"%")
		}
		query = query.Where(clause, args...)
	}

	query.Count(&total)
	if err := query.Limit(limit).Offset(offset).Order(orderBy).Find(model).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	return c.JSON(fiber.Map{
		"data":  model,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func normalizeProductCode(code string) string {
	return strings.TrimSpace(code)
}

func productCodeTaken(code string, excludeID uint) bool {
	code = normalizeProductCode(code)
	if code == "" {
		return false
	}
	var count int64
	q := masterDB.Model(&models.ProductMaster{}).Where("LOWER(product_code) = LOWER(?)", code)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	q.Count(&count)
	return count > 0
}

func productDuplicateError(err error) (string, bool) {
	if err == nil {
		return "", false
	}
	if errors.Is(err, gorm.ErrDuplicatedKey) {
		return "Product code already exists", true
	}
	msg := strings.ToLower(err.Error())
	if strings.Contains(msg, "duplicate") || strings.Contains(msg, "unique") {
		return "Product code already exists", true
	}
	return "", false
}

// Product Master
func GetProductMasterOptions(c *fiber.Ctx) error {
	var items []models.ProductMaster
	if err := masterDB.Where("status = ? OR status = '' OR status IS NULL", "active").
		Order("name ASC").
		Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": items})
}

func GetProductMasters(c *fiber.Ctx) error {
	var items []models.ProductMaster
	return listMaster(c, &items, "name ASC", "product_code", "name", "description", "category")
}

func GetProductMasterByID(c *fiber.Ctx) error {
	var item models.ProductMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateProductMaster(c *fiber.Ctx) error {
	var item models.ProductMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	item.ProductCode = normalizeProductCode(item.ProductCode)
	if item.ProductCode == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Product code is required"})
	}
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Product name is required"})
	}
	if productCodeTaken(item.ProductCode, 0) {
		return c.Status(409).JSON(fiber.Map{"error": "Product code already exists"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	if err := masterDB.Create(&item).Error; err != nil {
		if msg, ok := productDuplicateError(err); ok {
			return c.Status(409).JSON(fiber.Map{"error": msg})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "product_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateProductMaster(c *fiber.Ctx) error {
	var item models.ProductMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.ProductMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	update.ProductCode = normalizeProductCode(update.ProductCode)
	if update.ProductCode == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Product code is required"})
	}
	if productCodeTaken(update.ProductCode, item.ID) {
		return c.Status(409).JSON(fiber.Map{"error": "Product code already exists"})
	}
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		if msg, ok := productDuplicateError(err); ok {
			return c.Status(409).JSON(fiber.Map{"error": msg})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	auditlog.RecordUpdate(masterDB, c, "product_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteProductMaster(c *fiber.Ctx) error {
	var item models.ProductMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "product_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

func reloadDoctorWithArea(id uint) (models.DoctorMaster, error) {
	var item models.DoctorMaster
	err := masterDB.Preload("Area").First(&item, id).Error
	return item, err
}

func validateDoctorAreaID(areaID *uint) string {
	if areaID == nil || *areaID == 0 {
		return "Head Quarter is required"
	}
	var area models.AreaMaster
	if err := masterDB.First(&area, *areaID).Error; err != nil {
		return "Invalid head quarter selected"
	}
	return ""
}

func queryHeadQuarterIDs(c *fiber.Ctx) ([]uint, error) {
	ids := make([]uint, 0)
	if id := c.QueryInt("area_id", 0); id > 0 {
		ids = append(ids, uint(id))
	}
	for _, value := range strings.Split(c.Query("head_quarter_ids"), ",") {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		id, err := strconv.ParseUint(value, 10, 64)
		if err != nil || id == 0 {
			return nil, errors.New("Invalid head quarter filter")
		}
		ids = append(ids, uint(id))
	}
	return uniqueIDs(ids), nil
}

func queryAssignedAreaIDs(c *fiber.Ctx) ([]uint, error) {
	ids := make([]uint, 0)
	for _, value := range strings.Split(c.Query("area_ids"), ",") {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		id, err := strconv.ParseUint(value, 10, 64)
		if err != nil || id == 0 {
			return nil, errors.New("Invalid area filter")
		}
		ids = append(ids, uint(id))
	}
	return uniqueIDs(ids), nil
}

type areaMatchContext struct {
	Selected       []models.Area
	SelectedName   []string
	HeadQuarterIDs []uint
}

func loadAreaMatchContext(areaIDs []uint) (areaMatchContext, error) {
	ctx := areaMatchContext{}
	if len(areaIDs) == 0 {
		return ctx, nil
	}
	if err := masterDB.Where("id IN ?", areaIDs).Find(&ctx.Selected).Error; err != nil {
		return ctx, err
	}
	if len(ctx.Selected) != len(areaIDs) {
		return ctx, errors.New("Invalid area filter")
	}
	for _, area := range ctx.Selected {
		ctx.SelectedName = append(ctx.SelectedName, area.Name)
	}
	assigned, err := allActiveAreaHeadQuarterIDs(masterDB)
	if err != nil {
		return ctx, err
	}
	hqIDs := make([]uint, 0)
	for _, areaID := range areaIDs {
		hqIDs = append(hqIDs, assigned[areaID]...)
	}
	ctx.HeadQuarterIDs = uniqueIDs(hqIDs)
	return ctx, nil
}

func paginateSlice[T any](items []T, page, limit int) []T {
	if page < 1 {
		page = 1
	}
	if limit < 1 {
		limit = 10
	}
	start := (page - 1) * limit
	if start >= len(items) {
		return []T{}
	}
	end := start + limit
	if end > len(items) {
		end = len(items)
	}
	return items[start:end]
}

// Doctor Master
func GetDoctorMasters(c *fiber.Ctx) error {
	var items []models.DoctorMaster
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.DoctorMaster{}).Preload("Area")
	headQuarterIDs, err := queryHeadQuarterIDs(c)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	areaIDs, err := queryAssignedAreaIDs(c)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	areaCtx, err := loadAreaMatchContext(areaIDs)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	if len(headQuarterIDs) == 0 {
		headQuarterIDs = areaCtx.HeadQuarterIDs
	}
	if len(headQuarterIDs) > 0 {
		query = query.Where("doctor_masters.area_id IN ?", headQuarterIDs)
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		query = query.Where("doctor_masters.status = ?", status)
	} else if len(headQuarterIDs) == 0 && len(areaIDs) == 0 {
		query = query.Where("doctor_masters.status = ? OR doctor_masters.status = '' OR doctor_masters.status IS NULL", "active")
	}
	if filter != "" {
		like := "%" + filter + "%"
		query = query.Joins("LEFT JOIN area_masters ON area_masters.id = doctor_masters.area_id").
			Where(
				"doctor_masters.search_doctor ILIKE ? OR doctor_masters.full_name ILIKE ? OR doctor_masters.mobile ILIKE ? OR doctor_masters.hospital_number ILIKE ? OR doctor_masters.city ILIKE ? OR doctor_masters.state ILIKE ? OR doctor_masters.postal_code ILIKE ? OR doctor_masters.degree ILIKE ? OR doctor_masters.department ILIKE ? OR area_masters.name ILIKE ?",
				like, like, like, like, like, like, like, like, like, like,
			)
	}

	if len(areaIDs) > 0 {
		if err := query.Order("full_name ASC").Find(&items).Error; err != nil {
			return c.Status(500).JSON(fiber.Map{"error": err.Error()})
		}
		filtered := make([]models.DoctorMaster, 0, len(items))
		for _, item := range items {
			if doctorBelongsToAreas(item.City, areaCtx.SelectedName) {
				filtered = append(filtered, item)
			}
		}
		total = int64(len(filtered))
		items = paginateSlice(filtered, page, limit)
	} else {
		query.Count(&total)
		if err := query.Limit(limit).Offset(offset).Order("full_name ASC").Find(&items).Error; err != nil {
			return c.Status(500).JSON(fiber.Map{"error": err.Error()})
		}
	}

	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetDoctorMasterByID(c *fiber.Ctx) error {
	var item models.DoctorMaster
	if err := masterDB.Preload("Area").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateDoctorMaster(c *fiber.Ctx) error {
	var item models.DoctorMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if item.FullName == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Doctor name is required"})
	}
	if msg := validateDoctorAreaID(item.AreaID); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	normalizeDoctorFields(&item)
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "doctor_master", strconv.FormatUint(uint64(item.ID), 10), item)
	if loaded, err := reloadDoctorWithArea(item.ID); err == nil {
		return c.Status(201).JSON(loaded)
	}
	return c.Status(201).JSON(item)
}

func UpdateDoctorMaster(c *fiber.Ctx) error {
	var item models.DoctorMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.DoctorMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	areaID := update.AreaID
	if areaID == nil {
		areaID = item.AreaID
	}
	if msg := validateDoctorAreaID(areaID); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	normalizeDoctorFields(&update)
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	item, reloadErr := reloadDoctorWithArea(item.ID)
	if reloadErr != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	auditlog.RecordUpdate(masterDB, c, "doctor_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteDoctorMaster(c *fiber.Ctx) error {
	var item models.DoctorMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "doctor_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

// Chemist Master
func GetChemistMasters(c *fiber.Ctx) error {
	var items []models.ChemistMaster
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.ChemistMaster{}).Preload("Area")
	headQuarterIDs, err := queryHeadQuarterIDs(c)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	areaIDs, err := queryAssignedAreaIDs(c)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	areaCtx, err := loadAreaMatchContext(areaIDs)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	if len(headQuarterIDs) == 0 {
		headQuarterIDs = areaCtx.HeadQuarterIDs
	}
	if len(headQuarterIDs) > 0 {
		query = query.Where("chemist_masters.area_id IN ?", headQuarterIDs)
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		query = query.Where("chemist_masters.status = ?", status)
	} else if len(headQuarterIDs) == 0 && len(areaIDs) == 0 {
		query = query.Where("chemist_masters.status = ? OR chemist_masters.status = '' OR chemist_masters.status IS NULL", "active")
	}
	if filter != "" {
		like := "%" + filter + "%"
		query = query.Where(
			"chemist_masters.name ILIKE ? OR chemist_masters.owner_name ILIKE ? OR chemist_masters.search_place ILIKE ? OR chemist_masters.mobile ILIKE ?",
			like, like, like, like,
		)
	}
	if len(areaIDs) > 0 {
		if err := query.Order("name ASC").Find(&items).Error; err != nil {
			return c.Status(500).JSON(fiber.Map{"error": err.Error()})
		}
		filtered := make([]models.ChemistMaster, 0, len(items))
		for _, item := range items {
			if chemistBelongsToAreas(item.SearchPlace, areaCtx.SelectedName) {
				filtered = append(filtered, item)
			}
		}
		total = int64(len(filtered))
		items = paginateSlice(filtered, page, limit)
		return c.JSON(fiber.Map{
			"data":  items,
			"page":  page,
			"limit": limit,
			"total": total,
		})
	}
	query.Count(&total)
	if err := query.Limit(limit).Offset(offset).Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetChemistMasterByID(c *fiber.Ctx) error {
	var item models.ChemistMaster
	if err := masterDB.Preload("Area").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateChemistMaster(c *fiber.Ctx) error {
	var item models.ChemistMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Chemist name is required"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "chemist_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateChemistMaster(c *fiber.Ctx) error {
	var item models.ChemistMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.ChemistMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordUpdate(masterDB, c, "chemist_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteChemistMaster(c *fiber.Ctx) error {
	var item models.ChemistMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "chemist_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

// Designation Master
func GetDesignationMasters(c *fiber.Ctx) error {
	var items []models.DesignationMaster
	return listMaster(c, &items, "name ASC", "name", "code", "description")
}

func GetDesignationMasterByID(c *fiber.Ctx) error {
	var item models.DesignationMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateDesignationMaster(c *fiber.Ctx) error {
	var item models.DesignationMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Designation name is required"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "designation_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateDesignationMaster(c *fiber.Ctx) error {
	var item models.DesignationMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.DesignationMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordUpdate(masterDB, c, "designation_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteDesignationMaster(c *fiber.Ctx) error {
	var item models.DesignationMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "designation_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

// Representative Master
func GetRepresentativeMasterOptions(c *fiber.Ctx) error {
	var items []models.RepresentativeMaster
	if err := masterDB.Where("status = ?", "active").Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": items})
}

func GetRepresentativeMasters(c *fiber.Ctx) error {
	var items []models.RepresentativeMaster
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.RepresentativeMaster{})
	if filter != "" {
		like := "%" + filter + "%"
		query = query.Where(
			"name ILIKE ? OR code ILIKE ? OR mobile ILIKE ? OR email ILIKE ? OR territory ILIKE ?",
			like, like, like, like, like,
		)
	}
	query.Count(&total)
	if err := query.Preload("HeadQuarters").Limit(limit).Offset(offset).Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	for i := range items {
		items[i].HeadQuarterIDs = make([]uint, 0, len(items[i].HeadQuarters))
		for _, hq := range items[i].HeadQuarters {
			items[i].HeadQuarterIDs = append(items[i].HeadQuarterIDs, hq.ID)
		}
	}
	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetRepresentativeMasterByID(c *fiber.Ctx) error {
	var item models.RepresentativeMaster
	if err := masterDB.Preload("HeadQuarters").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	item.HeadQuarterIDs = make([]uint, 0, len(item.HeadQuarters))
	for _, hq := range item.HeadQuarters {
		item.HeadQuarterIDs = append(item.HeadQuarterIDs, hq.ID)
	}
	return c.JSON(item)
}

func CreateRepresentativeMaster(c *fiber.Ctx) error {
	var item models.RepresentativeMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Representative name is required"})
	}
	if err := validateHeadQuarterIDs(item.HeadQuarterIDs); err != nil {
		if errors.Is(err, errInvalidHeadQuarterIDs) {
			return c.Status(400).JSON(fiber.Map{"error": err.Error()})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	headQuarterIDs := item.HeadQuarterIDs
	item.HeadQuarterIDs = nil
	if err := masterDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&item).Error; err != nil {
			return err
		}
		return replaceHeadQuarters(tx, &item, headQuarterIDs)
	}); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Preload("HeadQuarters").First(&item, item.ID).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "representative_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateRepresentativeMaster(c *fiber.Ctx) error {
	var item models.RepresentativeMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.RepresentativeMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if update.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Representative name is required"})
	}
	if err := validateHeadQuarterIDs(update.HeadQuarterIDs); err != nil {
		if errors.Is(err, errInvalidHeadQuarterIDs) {
			return c.Status(400).JSON(fiber.Map{"error": err.Error()})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	headQuarterIDs := update.HeadQuarterIDs
	if err := masterDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&item).Updates(map[string]interface{}{
			"name": update.Name, "code": update.Code, "mobile": update.Mobile,
			"email": update.Email, "territory": update.Territory, "status": update.Status,
		}).Error; err != nil {
			return err
		}
		return replaceHeadQuarters(tx, &item, headQuarterIDs)
	}); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Preload("HeadQuarters").First(&item, item.ID).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordUpdate(masterDB, c, "representative_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteRepresentativeMaster(c *fiber.Ctx) error {
	var item models.RepresentativeMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	var inUse int64
	masterDB.Model(&models.User{}).Where("representative_id = ?", item.ID).Count(&inUse)
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Representative is assigned to one or more users"})
	}
	if err := masterDB.Model(&item).Association("HeadQuarters").Clear(); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "representative_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

func normalizeAreaName(name string) string {
	return strings.TrimSpace(name)
}

func areaNameTaken(name string, excludeID uint) bool {
	name = normalizeAreaName(name)
	if name == "" {
		return false
	}
	var count int64
	q := masterDB.Model(&models.AreaMaster{}).Where("LOWER(name) = LOWER(?)", name)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	q.Count(&count)
	return count > 0
}

func validateHeadQuarterIDs(ids []uint) error {
	if len(ids) == 0 {
		return nil
	}
	var count int64
	if err := masterDB.Model(&models.AreaMaster{}).Where("id IN ?", ids).Count(&count).Error; err != nil {
		return err
	}
	if count != int64(len(uniqueIDs(ids))) {
		return errInvalidHeadQuarterIDs
	}
	return nil
}

func uniqueIDs(ids []uint) []uint {
	unique := make([]uint, 0, len(ids))
	seen := make(map[uint]struct{}, len(ids))
	for _, id := range ids {
		if id == 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	return unique
}

func replaceHeadQuarters(tx *gorm.DB, representative *models.RepresentativeMaster, ids []uint) error {
	var headQuarters []models.AreaMaster
	if len(ids) > 0 {
		if err := tx.Where("id IN ?", uniqueIDs(ids)).Find(&headQuarters).Error; err != nil {
			return err
		}
	}
	return tx.Model(representative).Association("HeadQuarters").Replace(&headQuarters)
}

// Head Quarter Master (legacy table: area_masters)
func GetAreaMasterOptions(c *fiber.Ctx) error {
	var items []models.AreaMaster
	if err := masterDB.Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": items})
}

func GetAreaMasters(c *fiber.Ctx) error {
	var items []models.AreaMaster
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.AreaMaster{})
	if filter != "" {
		query = query.Where("name ILIKE ?", "%"+filter+"%")
	}
	query.Count(&total)
	if err := query.Preload("Areas").Limit(limit).Offset(offset).Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	for i := range items {
		items[i].AreaIDs = make([]uint, 0, len(items[i].Areas))
		for _, area := range items[i].Areas {
			items[i].AreaIDs = append(items[i].AreaIDs, area.ID)
		}
	}
	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetAreaMasterByID(c *fiber.Ctx) error {
	var item models.AreaMaster
	if err := masterDB.Preload("Areas").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	item.AreaIDs = make([]uint, 0, len(item.Areas))
	for _, area := range item.Areas {
		item.AreaIDs = append(item.AreaIDs, area.ID)
	}
	return c.JSON(item)
}

func CreateAreaMaster(c *fiber.Ctx) error {
	var item models.AreaMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	item.Name = normalizeAreaName(item.Name)
	if item.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Head Quarter name is required"})
	}
	if err := validateAreaIDs(item.AreaIDs); err != nil {
		if errors.Is(err, errInvalidAreaIDs) {
			return c.Status(400).JSON(fiber.Map{"error": err.Error()})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if areaNameTaken(item.Name, 0) {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter name already exists"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	areaIDs := item.AreaIDs
	item.AreaIDs = nil
	if err := masterDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&item).Error; err != nil {
			return err
		}
		return replaceAreas(tx, &item, areaIDs)
	}); err != nil {
		if _, ok := productDuplicateError(err); ok {
			return c.Status(409).JSON(fiber.Map{"error": "Head Quarter name already exists"})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Preload("Areas").First(&item, item.ID).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "area_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdateAreaMaster(c *fiber.Ctx) error {
	var item models.AreaMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.AreaMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	update.Name = normalizeAreaName(update.Name)
	if update.Name == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Head Quarter name is required"})
	}
	if err := validateAreaIDs(update.AreaIDs); err != nil {
		if errors.Is(err, errInvalidAreaIDs) {
			return c.Status(400).JSON(fiber.Map{"error": err.Error()})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if areaNameTaken(update.Name, item.ID) {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter name already exists"})
	}
	areaIDs := update.AreaIDs
	if err := masterDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&item).Updates(map[string]interface{}{
			"name": update.Name, "status": update.Status,
		}).Error; err != nil {
			return err
		}
		return replaceAreas(tx, &item, areaIDs)
	}); err != nil {
		if _, ok := productDuplicateError(err); ok {
			return c.Status(409).JSON(fiber.Map{"error": "Head Quarter name already exists"})
		}
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Preload("Areas").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	auditlog.RecordUpdate(masterDB, c, "area_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteAreaMaster(c *fiber.Ctx) error {
	var item models.AreaMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	var inUse int64
	if err := masterDB.Model(&models.RepresentativeMaster{}).
		Joins("JOIN representative_head_quarters ON representative_head_quarters.representative_id = representative_masters.id").
		Where("representative_head_quarters.head_quarter_id = ?", item.ID).Count(&inUse).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter is assigned to one or more representatives"})
	}
	masterDB.Model(&models.DoctorMaster{}).Where("area_id = ?", item.ID).Count(&inUse)
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter is assigned to one or more doctors"})
	}
	masterDB.Model(&models.ChemistMaster{}).Where("area_id = ?", item.ID).Count(&inUse)
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter is assigned to one or more chemists"})
	}
	masterDB.Model(&models.StockistMaster{}).Where("area_id = ?", item.ID).Count(&inUse)
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter is assigned to one or more stockists"})
	}
	if err := masterDB.Model(&models.DailyCallReport{}).Where("area_id = ?", item.ID).Count(&inUse).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if inUse > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Head Quarter is used by one or more daily call reports"})
	}
	if err := masterDB.Model(&item).Association("Areas").Clear(); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "area_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

func normalizeMobile10(mobile string) string {
	digits := make([]rune, 0, len(mobile))
	for _, r := range mobile {
		if r >= '0' && r <= '9' {
			digits = append(digits, r)
		}
	}
	if len(digits) > 10 {
		digits = digits[len(digits)-10:]
	}
	return string(digits)
}

func normalizeDoctorFields(item *models.DoctorMaster) {
	item.Mobile = normalizeMobile10(item.Mobile)
	if item.NumberOfVisits < 0 {
		item.NumberOfVisits = 0
	}
}

// Stockist Master
func GetStockistMasters(c *fiber.Ctx) error {
	var items []models.StockistMaster
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.StockistMaster{}).Preload("Area")
	areaFilter := c.QueryInt("area_id", 0)
	if areaFilter > 0 {
		query = query.Where("stockist_masters.area_id = ?", areaFilter)
	}
	if status := strings.TrimSpace(c.Query("status")); status != "" {
		query = query.Where("stockist_masters.status = ?", status)
	} else if areaFilter == 0 {
		query = query.Where("stockist_masters.status = ? OR stockist_masters.status = '' OR stockist_masters.status IS NULL", "active")
	}
	if filter != "" {
		like := "%" + filter + "%"
		query = query.Joins("LEFT JOIN area_masters ON area_masters.id = stockist_masters.area_id").
			Where(
				"stockist_masters.name ILIKE ? OR stockist_masters.place ILIKE ? OR stockist_masters.email ILIKE ? OR area_masters.name ILIKE ?",
				like, like, like, like,
			)
	}
	query.Count(&total)
	if err := query.Limit(limit).Offset(offset).Order("name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetStockistMasterByID(c *fiber.Ctx) error {
	var item models.StockistMaster
	if err := masterDB.Preload("Area").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreateStockistMaster(c *fiber.Ctx) error {
	var item models.StockistMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if strings.TrimSpace(item.Name) == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Stockist name is required"})
	}
	if msg := validateDoctorAreaID(item.AreaID); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	item.Email = strings.TrimSpace(item.Email)
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "stockist_master", strconv.FormatUint(uint64(item.ID), 10), item)
	_ = masterDB.Preload("Area").First(&item, item.ID)
	return c.Status(201).JSON(item)
}

func UpdateStockistMaster(c *fiber.Ctx) error {
	var item models.StockistMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.StockistMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	areaID := update.AreaID
	if areaID == nil {
		areaID = item.AreaID
	}
	if msg := validateDoctorAreaID(areaID); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	if strings.TrimSpace(update.Name) == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Stockist name is required"})
	}
	update.Email = strings.TrimSpace(update.Email)
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	_ = masterDB.Preload("Area").First(&item, item.ID)
	auditlog.RecordUpdate(masterDB, c, "stockist_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeleteStockistMaster(c *fiber.Ctx) error {
	var item models.StockistMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "stockist_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

func normalizePromotionItemName(name string) string {
	return strings.TrimSpace(name)
}

func promotionItemNameTaken(name string, excludeID uint) bool {
	name = normalizePromotionItemName(name)
	if name == "" {
		return false
	}
	var count int64
	q := masterDB.Model(&models.PromotionItemMaster{}).Where("LOWER(item_name) = LOWER(?)", name)
	if excludeID > 0 {
		q = q.Where("id <> ?", excludeID)
	}
	q.Count(&count)
	return count > 0
}

func promotionItemBalance(itemID uint, excludeEntryID uint) (qty float64, val float64, err error) {
	var entries []models.PromotionStockEntry
	q := masterDB.Where("promotion_item_id = ?", itemID)
	if excludeEntryID > 0 {
		q = q.Where("id <> ?", excludeEntryID)
	}
	if err = q.Find(&entries).Error; err != nil {
		return 0, 0, err
	}
	for _, e := range entries {
		sign := 1.0
		if e.EntryType == models.PromotionStockEntryDeduct {
			sign = -1.0
		}
		qty += sign * e.Quantity
		val += sign * e.Value
	}
	return qty, val, nil
}

func validatePromotionStockEntry(entry *models.PromotionStockEntry, excludeEntryID uint) string {
	if entry.PromotionItemID == 0 {
		return "Promotion item is required"
	}
	var item models.PromotionItemMaster
	if err := masterDB.First(&item, entry.PromotionItemID).Error; err != nil {
		return "Invalid promotion item selected"
	}
	entryType := strings.ToLower(strings.TrimSpace(entry.EntryType))
	if entryType != models.PromotionStockEntryAdd && entryType != models.PromotionStockEntryDeduct {
		return "Entry type must be add or deduct"
	}
	entry.EntryType = entryType
	if entry.Quantity <= 0 {
		return "Quantity must be greater than zero"
	}
	if entry.Value < 0 {
		return "Value cannot be negative"
	}
	if entry.EntryDate.IsZero() {
		return "Date is required"
	}
	if entryType == models.PromotionStockEntryDeduct {
		balQty, balVal, err := promotionItemBalance(entry.PromotionItemID, excludeEntryID)
		if err != nil {
			return "Failed to verify stock balance"
		}
		if entry.Quantity > balQty+1e-9 {
			return "Deduction quantity exceeds available stock"
		}
		if entry.Value > balVal+1e-9 {
			return "Deduction value exceeds available stock value"
		}
	}
	return ""
}

// Promotion Item Master
func GetPromotionItemOptions(c *fiber.Ctx) error {
	var items []models.PromotionItemMaster
	if err := masterDB.Where("status = ?", "active").Order("item_name ASC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{"data": items})
}

func GetPromotionItems(c *fiber.Ctx) error {
	var items []models.PromotionItemMaster
	return listMaster(c, &items, "item_name ASC", "item_name")
}

func GetPromotionItemByID(c *fiber.Ctx) error {
	var item models.PromotionItemMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreatePromotionItem(c *fiber.Ctx) error {
	var item models.PromotionItemMaster
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	item.ItemName = normalizePromotionItemName(item.ItemName)
	if item.ItemName == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Item name is required"})
	}
	if promotionItemNameTaken(item.ItemName, 0) {
		return c.Status(409).JSON(fiber.Map{"error": "Item name already exists"})
	}
	if item.Status == "" {
		item.Status = "active"
	}
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "promotion_item_master", strconv.FormatUint(uint64(item.ID), 10), item)
	return c.Status(201).JSON(item)
}

func UpdatePromotionItem(c *fiber.Ctx) error {
	var item models.PromotionItemMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.PromotionItemMaster
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	update.ItemName = normalizePromotionItemName(update.ItemName)
	if update.ItemName == "" {
		return c.Status(400).JSON(fiber.Map{"error": "Item name is required"})
	}
	if promotionItemNameTaken(update.ItemName, item.ID) {
		return c.Status(409).JSON(fiber.Map{"error": "Item name already exists"})
	}
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	auditlog.RecordUpdate(masterDB, c, "promotion_item_master", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeletePromotionItem(c *fiber.Ctx) error {
	var item models.PromotionItemMaster
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	var stockCount int64
	masterDB.Model(&models.PromotionStockEntry{}).Where("promotion_item_id = ?", item.ID).Count(&stockCount)
	if stockCount > 0 {
		return c.Status(409).JSON(fiber.Map{"error": "Cannot delete item with stock entries"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "promotion_item_master", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}

// Promotion Stock (summary list + entry CRUD)
func GetPromotionStockSummaries(c *fiber.Ctx) error {
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	offset := (page - 1) * limit

	query := masterDB.Model(&models.PromotionItemMaster{})
	if filter != "" {
		query = query.Where("item_name ILIKE ?", "%"+filter+"%")
	}
	query.Count(&total)

	var items []models.PromotionItemMaster
	if err := query.Order("item_name ASC").Limit(limit).Offset(offset).Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	summaries := make([]models.PromotionStockSummary, 0, len(items))
	for _, item := range items {
		qty, val, err := promotionItemBalance(item.ID, 0)
		if err != nil {
			return c.Status(500).JSON(fiber.Map{"error": err.Error()})
		}
		summaries = append(summaries, models.PromotionStockSummary{
			PromotionItemID: item.ID,
			ItemName:        item.ItemName,
			BalanceQuantity: math.Max(0, qty),
			BalanceValue:    math.Max(0, val),
		})
	}

	return c.JSON(fiber.Map{
		"data":  summaries,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetPromotionStockEntries(c *fiber.Ctx) error {
	var items []models.PromotionStockEntry
	var total int64
	page := c.QueryInt("page", 1)
	limit := c.QueryInt("limit", 10)
	filter := c.Query("filter")
	itemID := c.QueryInt("promotion_item_id", 0)
	offset := (page - 1) * limit

	query := masterDB.Model(&models.PromotionStockEntry{}).Preload("PromotionItem")
	if itemID > 0 {
		query = query.Where("promotion_item_id = ?", itemID)
	}
	if filter != "" {
		like := "%" + filter + "%"
		query = query.Joins("JOIN promotion_item_masters ON promotion_item_masters.id = promotion_stock_entries.promotion_item_id").
			Where("promotion_item_masters.item_name ILIKE ? OR promotion_stock_entries.entry_type ILIKE ? OR promotion_stock_entries.remarks ILIKE ?", like, like, like)
	}
	query.Count(&total)
	if err := query.Limit(limit).Offset(offset).Order("entry_date DESC, id DESC").Find(&items).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	return c.JSON(fiber.Map{
		"data":  items,
		"page":  page,
		"limit": limit,
		"total": total,
	})
}

func GetPromotionStockEntryByID(c *fiber.Ctx) error {
	var item models.PromotionStockEntry
	if err := masterDB.Preload("PromotionItem").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	return c.JSON(item)
}

func CreatePromotionStockEntry(c *fiber.Ctx) error {
	var item models.PromotionStockEntry
	if err := c.BodyParser(&item); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if msg := validatePromotionStockEntry(&item, 0); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	if err := masterDB.Create(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordCreate(masterDB, c, "promotion_stock_entry", strconv.FormatUint(uint64(item.ID), 10), item)
	if err := masterDB.Preload("PromotionItem").First(&item, item.ID).Error; err == nil {
		return c.Status(201).JSON(item)
	}
	return c.Status(201).JSON(item)
}

func UpdatePromotionStockEntry(c *fiber.Ctx) error {
	var item models.PromotionStockEntry
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	oldCopy := item
	var update models.PromotionStockEntry
	if err := c.BodyParser(&update); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	if update.PromotionItemID == 0 {
		update.PromotionItemID = item.PromotionItemID
	}
	if update.EntryDate.IsZero() {
		update.EntryDate = item.EntryDate
	}
	if msg := validatePromotionStockEntry(&update, item.ID); msg != "" {
		return c.Status(400).JSON(fiber.Map{"error": msg})
	}
	if err := masterDB.Model(&item).Updates(update).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if err := masterDB.Preload("PromotionItem").First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	auditlog.RecordUpdate(masterDB, c, "promotion_stock_entry", c.Params("id"), oldCopy, item)
	return c.JSON(item)
}

func DeletePromotionStockEntry(c *fiber.Ctx) error {
	var item models.PromotionStockEntry
	if err := masterDB.First(&item, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Not found"})
	}
	if err := masterDB.Delete(&item).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	auditlog.RecordDelete(masterDB, c, "promotion_stock_entry", c.Params("id"), item)
	return c.JSON(fiber.Map{"message": "Deleted"})
}
