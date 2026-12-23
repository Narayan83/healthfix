package handler

import (
	"errors"
	"strconv"
	"strings"
	"time"

	"health-fix-api/models"

	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

var transactionDB *gorm.DB

func SetTransactionDB(db *gorm.DB) {
	transactionDB = db
}

func getUserID(c *fiber.Ctx) (uint, bool) {
	v := c.Locals("user_id")
	if v == nil {
		return 0, false
	}
	switch id := v.(type) {
	case float64:
		return uint(id), true
	case int:
		return uint(id), true
	case uint:
		return id, true
	case string:
		n, err := strconv.ParseUint(id, 10, 64)
		if err != nil {
			return 0, false
		}
		return uint(n), true
	default:
		return 0, false
	}
}

func containsID(ids []uint, id uint) bool {
	for _, candidate := range ids {
		if candidate == id {
			return true
		}
	}
	return false
}

func parseDateOnly(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, errors.New("date is required")
	}
	if len(s) > 10 {
		s = s[:10]
	}
	return time.Parse("2006-01-02", s)
}

func dateOnly(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func yesterdayOf(entryDate time.Time) time.Time {
	return dateOnly(entryDate).AddDate(0, 0, -1)
}

func isSunday(d time.Time) bool {
	return d.Weekday() == time.Sunday
}

func submittedStatusScope(db *gorm.DB) *gorm.DB {
	return db.Where("status = ? OR status = '' OR status IS NULL", models.DCRStatusSubmitted)
}

func userHasDCRForDate(userID uint, d time.Time) bool {
	var count int64
	submittedStatusScope(transactionDB.Model(&models.DailyCallReport{})).
		Where("user_id = ? AND entry_date = ?", userID, dateOnly(d)).
		Count(&count)
	return count > 0
}

func userHasLeaveOrHolidayForDate(userID uint, d time.Time) bool {
	var count int64
	submittedStatusScope(transactionDB.Model(&models.DailyCallReport{})).
		Where("user_id = ? AND entry_date = ? AND entry_type IN ?", userID, dateOnly(d),
			[]string{models.DCREntryTypeLeave, models.DCREntryTypeHoliday}).
		Count(&count)
	return count > 0
}

func userHasSubmittedForDate(userID uint, d time.Time) bool {
	return userHasDCRForDate(userID, d)
}

func userHasDraftForDate(userID uint, d time.Time) bool {
	var count int64
	transactionDB.Model(&models.DailyCallReport{}).
		Where("user_id = ? AND entry_date = ? AND status = ?", userID, dateOnly(d), models.DCRStatusDraft).
		Count(&count)
	return count > 0
}

func checkYesterdayRequirement(userID uint, entryDate time.Time) (allowed bool, message string) {
	yesterday := yesterdayOf(entryDate)
	if userHasDCRForDate(userID, yesterday) {
		return true, ""
	}
	if isSunday(yesterday) {
		return true, ""
	}
	if userHasLeaveOrHolidayForDate(userID, yesterday) {
		return true, ""
	}
	return false, "Cannot submit: no daily call report, leave, or holiday for yesterday (" + yesterday.Format("2006-01-02") + "). Sundays are exempt."
}

type dcrPromotionLineInput struct {
	PromotionItemID uint    `json:"promotion_item_id"`
	Quantity        float64 `json:"quantity"`
	Value           float64 `json:"value"`
}

type dcrOrderLineInput struct {
	ProductID uint    `json:"product_id"`
	Quantity  float64 `json:"quantity"`
}

type createDCRRequest struct {
	EntryType      string                  `json:"entry_type"`
	EntryDate      string                  `json:"entry_date"`
	AreaID         *uint                   `json:"area_id"`
	VisitType      string                  `json:"visit_type"`
	DoctorID       *uint                   `json:"doctor_id"`
	ChemistID      *uint                   `json:"chemist_id"`
	Remarks        string                  `json:"remarks"`
	PromotionLines []dcrPromotionLineInput `json:"promotion_lines"`
	OrderLines     []dcrOrderLineInput     `json:"order_lines"`
}

type dcrVisitInput struct {
	AreaID         *uint                   `json:"area_id"`
	VisitType      string                  `json:"visit_type"`
	DoctorID       *uint                   `json:"doctor_id"`
	ChemistID      *uint                   `json:"chemist_id"`
	Remarks        string                  `json:"remarks"`
	PromotionLines []dcrPromotionLineInput `json:"promotion_lines"`
	OrderLines     []dcrOrderLineInput     `json:"order_lines"`
}

type createDCRBatchRequest struct {
	EntryType string          `json:"entry_type"`
	EntryDate string          `json:"entry_date"`
	Remarks   string          `json:"remarks"`
	Visits    []dcrVisitInput `json:"visits"`
}

type dcrHTTPError struct {
	Status  int
	Message string
}

func (e dcrHTTPError) Error() string {
	return e.Message
}

func dcrError(status int, message string) error {
	return dcrHTTPError{Status: status, Message: message}
}

func writeDCRError(c *fiber.Ctx, err error) error {
	var httpErr dcrHTTPError
	if errors.As(err, &httpErr) {
		return c.Status(httpErr.Status).JSON(fiber.Map{"error": httpErr.Message})
	}
	return c.Status(500).JSON(fiber.Map{"error": err.Error()})
}

func fillReportVisit(db *gorm.DB, userID uint, req createDCRRequest, report *models.DailyCallReport) error {
	visitType := strings.ToLower(strings.TrimSpace(req.VisitType))
	if visitType != models.DCRVisitTypeDoctor && visitType != models.DCRVisitTypeChemist {
		return dcrError(400, "visit_type must be doctor or chemist")
	}
	if req.AreaID == nil || *req.AreaID == 0 {
		return dcrError(400, "area is required for report")
	}
	assigned, err := assignedAreaHeadQuarterIDs(db, userID)
	if err != nil {
		return err
	}
	headQuarterIDs, assignedToUser := assigned[*req.AreaID]
	if !assignedToUser || len(headQuarterIDs) == 0 {
		return dcrError(403, "Area is not assigned to your representative")
	}
	var area models.Area
	if err := db.First(&area, *req.AreaID).Error; err != nil {
		return dcrError(400, "Invalid area")
	}
	report.AreaID = req.AreaID
	report.HeadQuarterID = &headQuarterIDs[0]
	report.VisitType = visitType

	if visitType == models.DCRVisitTypeDoctor {
		if req.DoctorID == nil || *req.DoctorID == 0 {
			return dcrError(400, "doctor is required")
		}
		var doc models.DoctorMaster
		if err := db.First(&doc, *req.DoctorID).Error; err != nil {
			return dcrError(400, "Invalid doctor")
		}
		if doc.AreaID == nil || !containsID(headQuarterIDs, *doc.AreaID) {
			return dcrError(400, "Doctor does not belong to a head quarter assigned for this area")
		}
		if !doctorBelongsToAreas(doc.City, []string{area.Name}) {
			return dcrError(400, "Doctor does not belong to the selected area")
		}
		report.DoctorID = req.DoctorID
		return nil
	}

	if req.ChemistID == nil || *req.ChemistID == 0 {
		return dcrError(400, "chemist is required")
	}
	var ch models.ChemistMaster
	if err := db.First(&ch, *req.ChemistID).Error; err != nil {
		return dcrError(400, "Invalid chemist")
	}
	if ch.AreaID != nil && !containsID(headQuarterIDs, *ch.AreaID) {
		return dcrError(400, "Chemist does not belong to a head quarter assigned for this area")
	}
	if !chemistBelongsToAreas(ch.SearchPlace, []string{area.Name}) {
		return dcrError(400, "Chemist does not belong to the selected area")
	}
	report.ChemistID = req.ChemistID
	return nil
}

func persistReportLines(tx *gorm.DB, userID uint, report models.DailyCallReport, entryDate time.Time, promotionLines []dcrPromotionLineInput, orderLines []dcrOrderLineInput, deductStock bool) error {
	for _, line := range promotionLines {
		if line.PromotionItemID == 0 {
			continue
		}
		promo := models.DailyCallReportPromotion{
			DailyCallReportID: report.ID,
			PromotionItemID:   line.PromotionItemID,
			Quantity:          line.Quantity,
			Value:             line.Value,
		}
		if err := tx.Create(&promo).Error; err != nil {
			return err
		}
		if !deductStock {
			continue
		}
		if err := deductPromotionStock(tx, report.ID, line, entryDate); err != nil {
			return err
		}
	}

	if len(orderLines) == 0 {
		return nil
	}
	order := models.Order{
		DailyCallReportID: report.ID,
		UserID:            userID,
		OrderDate:         entryDate,
		AreaID:            report.AreaID,
		DoctorID:          report.DoctorID,
		ChemistID:         report.ChemistID,
		Remarks:           report.Remarks,
	}
	if err := tx.Create(&order).Error; err != nil {
		return err
	}
	for _, ol := range orderLines {
		if ol.ProductID == 0 {
			continue
		}
		qty := ol.Quantity
		if qty <= 0 {
			qty = 1
		}
		line := models.OrderLine{
			OrderID:   order.ID,
			ProductID: ol.ProductID,
			Quantity:  qty,
		}
		if err := tx.Create(&line).Error; err != nil {
			return err
		}
	}
	return nil
}

func deductPromotionStock(tx *gorm.DB, reportID uint, line dcrPromotionLineInput, entryDate time.Time) error {
	deduct := models.PromotionStockEntry{
		PromotionItemID: line.PromotionItemID,
		EntryType:       models.PromotionStockEntryDeduct,
		Quantity:        line.Quantity,
		Value:           line.Value,
		EntryDate:       entryDate,
		Remarks:         "Daily call report #" + strconv.FormatUint(uint64(reportID), 10),
	}
	return tx.Create(&deduct).Error
}

func loadDailyCallReport(id uint) models.DailyCallReport {
	var loaded models.DailyCallReport
	transactionDB.
		Preload("Area").
		Preload("Doctor").
		Preload("Chemist").
		Preload("PromotionLines.PromotionItem").
		Preload("Order.Lines.Product").
		First(&loaded, id)
	return loaded
}

// CheckDCRYesterdayRequirement validates whether user can submit a report entry.
func CheckDCRYesterdayRequirement(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}
	entryDateStr := c.Query("entry_date")
	if entryDateStr == "" {
		entryDateStr = time.Now().UTC().Format("2006-01-02")
	}
	entryDate, err := parseDateOnly(entryDateStr)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	allowed, message := checkYesterdayRequirement(userID, entryDate)
	return c.JSON(fiber.Map{
		"allowed": allowed,
		"message": message,
	})
}

func CreateDailyCallReport(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}

	var req createDCRRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}

	entryType := strings.ToLower(strings.TrimSpace(req.EntryType))
	if entryType != models.DCREntryTypeReport &&
		entryType != models.DCREntryTypeLeave &&
		entryType != models.DCREntryTypeHoliday {
		return c.Status(400).JSON(fiber.Map{"error": "entry_type must be report, leave, or holiday"})
	}

	entryDate, err := parseDateOnly(req.EntryDate)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	entryDate = dateOnly(entryDate)

	if entryType == models.DCREntryTypeReport {
		allowed, message := checkYesterdayRequirement(userID, entryDate)
		if !allowed {
			return c.Status(422).JSON(fiber.Map{"error": message})
		}
	}

	if userHasSubmittedForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "This date is already final submitted. Open Daily Report to view it."})
	}
	if userHasDraftForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "A draft already exists for this date. Open Daily Report to edit and final submit."})
	}

	report := models.DailyCallReport{
		UserID:    userID,
		EntryType: entryType,
		EntryDate: entryDate,
		Remarks:   strings.TrimSpace(req.Remarks),
		Status:    models.DCRStatusDraft,
	}

	if entryType == models.DCREntryTypeReport {
		if err := fillReportVisit(transactionDB, userID, req, &report); err != nil {
			return writeDCRError(c, err)
		}
	}

	err = transactionDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&report).Error; err != nil {
			return err
		}
		if entryType != models.DCREntryTypeReport {
			return nil
		}
		return persistReportLines(tx, userID, report, entryDate, req.PromotionLines, req.OrderLines, false)
	})
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	return c.Status(201).JSON(loadDailyCallReport(report.ID))
}

func CreateDailyCallReportsBatch(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}

	var req createDCRBatchRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}

	entryType := strings.ToLower(strings.TrimSpace(req.EntryType))
	if entryType != models.DCREntryTypeReport {
		return c.Status(400).JSON(fiber.Map{"error": "batch submit is only for report entries"})
	}
	if len(req.Visits) == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Add at least one doctor or chemist"})
	}

	entryDate, err := parseDateOnly(req.EntryDate)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	entryDate = dateOnly(entryDate)

	allowed, message := checkYesterdayRequirement(userID, entryDate)
	if !allowed {
		return c.Status(422).JSON(fiber.Map{"error": message})
	}
	if userHasSubmittedForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "This date is already final submitted. Open Daily Report to view it."})
	}
	if userHasDraftForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "A draft already exists for this date. Open Daily Report to edit and final submit."})
	}

	reports := make([]models.DailyCallReport, 0, len(req.Visits))
	sharedRemarks := strings.TrimSpace(req.Remarks)
	for _, visit := range req.Visits {
		report := models.DailyCallReport{
			UserID:    userID,
			EntryType: entryType,
			EntryDate: entryDate,
			Remarks:   strings.TrimSpace(visit.Remarks),
			Status:    models.DCRStatusDraft,
		}
		if report.Remarks == "" {
			report.Remarks = sharedRemarks
		}
		single := createDCRRequest{
			AreaID:         visit.AreaID,
			VisitType:      visit.VisitType,
			DoctorID:       visit.DoctorID,
			ChemistID:      visit.ChemistID,
			PromotionLines: visit.PromotionLines,
			OrderLines:     visit.OrderLines,
		}
		if err := fillReportVisit(transactionDB, userID, single, &report); err != nil {
			return writeDCRError(c, err)
		}
		reports = append(reports, report)
	}

	err = transactionDB.Transaction(func(tx *gorm.DB) error {
		for i := range reports {
			if err := tx.Create(&reports[i]).Error; err != nil {
				return err
			}
			if err := persistReportLines(
				tx,
				userID,
				reports[i],
				entryDate,
				req.Visits[i].PromotionLines,
				req.Visits[i].OrderLines,
				false,
			); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	loaded := make([]models.DailyCallReport, 0, len(reports))
	for _, report := range reports {
		loaded = append(loaded, loadDailyCallReport(report.ID))
	}
	return c.Status(201).JSON(fiber.Map{"data": loaded, "count": len(loaded)})
}

func loadMyDailyCallReports(userID uint, entryDate time.Time) ([]models.DailyCallReport, error) {
	var reports []models.DailyCallReport
	err := transactionDB.
		Where("user_id = ? AND entry_date = ?", userID, dateOnly(entryDate)).
		Preload("Area").
		Preload("HeadQuarter").
		Preload("Doctor").
		Preload("Chemist").
		Preload("PromotionLines.PromotionItem").
		Preload("Order.Lines.Product").
		Order("id ASC").
		Find(&reports).Error
	return reports, err
}

func deleteDraftReports(tx *gorm.DB, reports []models.DailyCallReport) error {
	if len(reports) == 0 {
		return nil
	}
	ids := make([]uint, 0, len(reports))
	for _, report := range reports {
		ids = append(ids, report.ID)
	}
	if err := tx.Where("daily_call_report_id IN ?", ids).Delete(&models.DailyCallReportPromotion{}).Error; err != nil {
		return err
	}
	var orderIDs []uint
	if err := tx.Model(&models.Order{}).Where("daily_call_report_id IN ?", ids).Pluck("id", &orderIDs).Error; err != nil {
		return err
	}
	if len(orderIDs) > 0 {
		if err := tx.Where("order_id IN ?", orderIDs).Delete(&models.OrderLine{}).Error; err != nil {
			return err
		}
		if err := tx.Where("id IN ?", orderIDs).Delete(&models.Order{}).Error; err != nil {
			return err
		}
	}
	return tx.Where("id IN ?", ids).Delete(&models.DailyCallReport{}).Error
}

func GetMyDailyCallReports(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}
	entryDateStr := c.Query("entry_date")
	if entryDateStr == "" {
		entryDateStr = time.Now().UTC().Format("2006-01-02")
	}
	entryDate, err := parseDateOnly(entryDateStr)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	reports, err := loadMyDailyCallReports(userID, entryDate)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	status := ""
	entryType := ""
	remarks := ""
	if len(reports) > 0 {
		status = reports[0].Status
		if status == "" {
			status = models.DCRStatusSubmitted
		}
		entryType = reports[0].EntryType
		remarks = reports[0].Remarks
		for _, report := range reports {
			if report.Status == models.DCRStatusDraft {
				status = models.DCRStatusDraft
			}
			if remarks == "" {
				remarks = report.Remarks
			}
		}
	}
	return c.JSON(fiber.Map{
		"entry_date": dateOnly(entryDate).Format("2006-01-02"),
		"status":     status,
		"entry_type": entryType,
		"remarks":    remarks,
		"data":       reports,
		"count":      len(reports),
	})
}

func ReplaceMyDailyCallDraft(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}

	var req createDCRBatchRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}

	entryType := strings.ToLower(strings.TrimSpace(req.EntryType))
	if entryType != models.DCREntryTypeReport &&
		entryType != models.DCREntryTypeLeave &&
		entryType != models.DCREntryTypeHoliday {
		return c.Status(400).JSON(fiber.Map{"error": "entry_type must be report, leave, or holiday"})
	}

	entryDate, err := parseDateOnly(req.EntryDate)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	entryDate = dateOnly(entryDate)

	if userHasSubmittedForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "This date is already final submitted and cannot be edited."})
	}

	if entryType == models.DCREntryTypeReport {
		allowed, message := checkYesterdayRequirement(userID, entryDate)
		if !allowed {
			return c.Status(422).JSON(fiber.Map{"error": message})
		}
		if len(req.Visits) == 0 {
			return c.Status(400).JSON(fiber.Map{"error": "Add at least one doctor or chemist"})
		}
	}

	existing, err := loadMyDailyCallReports(userID, entryDate)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	sharedRemarks := strings.TrimSpace(req.Remarks)
	reports := make([]models.DailyCallReport, 0)
	if entryType != models.DCREntryTypeReport {
		reports = append(reports, models.DailyCallReport{
			UserID:    userID,
			EntryType: entryType,
			EntryDate: entryDate,
			Remarks:   sharedRemarks,
			Status:    models.DCRStatusDraft,
		})
	} else {
		for _, visit := range req.Visits {
			report := models.DailyCallReport{
				UserID:    userID,
				EntryType: entryType,
				EntryDate: entryDate,
				Remarks:   strings.TrimSpace(visit.Remarks),
				Status:    models.DCRStatusDraft,
			}
			if report.Remarks == "" {
				report.Remarks = sharedRemarks
			}
			single := createDCRRequest{
				AreaID:         visit.AreaID,
				VisitType:      visit.VisitType,
				DoctorID:       visit.DoctorID,
				ChemistID:      visit.ChemistID,
				PromotionLines: visit.PromotionLines,
				OrderLines:     visit.OrderLines,
			}
			if err := fillReportVisit(transactionDB, userID, single, &report); err != nil {
				return writeDCRError(c, err)
			}
			reports = append(reports, report)
		}
	}

	err = transactionDB.Transaction(func(tx *gorm.DB) error {
		if err := deleteDraftReports(tx, existing); err != nil {
			return err
		}
		for i := range reports {
			if err := tx.Create(&reports[i]).Error; err != nil {
				return err
			}
			if entryType != models.DCREntryTypeReport {
				continue
			}
			if err := persistReportLines(
				tx,
				userID,
				reports[i],
				entryDate,
				req.Visits[i].PromotionLines,
				req.Visits[i].OrderLines,
				false,
			); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	loaded, err := loadMyDailyCallReports(userID, entryDate)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{
		"entry_date": entryDate.Format("2006-01-02"),
		"status":     models.DCRStatusDraft,
		"entry_type": entryType,
		"remarks":    sharedRemarks,
		"data":       loaded,
		"count":      len(loaded),
	})
}

func FinalSubmitMyDailyCallReports(c *fiber.Ctx) error {
	userID, ok := getUserID(c)
	if !ok {
		return c.Status(401).JSON(fiber.Map{"error": "Unauthorized"})
	}

	var req struct {
		EntryDate string `json:"entry_date"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid input"})
	}
	entryDate, err := parseDateOnly(req.EntryDate)
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid entry_date"})
	}
	entryDate = dateOnly(entryDate)

	if userHasSubmittedForDate(userID, entryDate) {
		return c.Status(409).JSON(fiber.Map{"error": "This date is already final submitted."})
	}

	reports, err := loadMyDailyCallReports(userID, entryDate)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	if len(reports) == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "No draft daily report found for this date."})
	}

	hasReport := false
	for _, report := range reports {
		if report.Status != models.DCRStatusDraft && report.Status != "" {
			return c.Status(409).JSON(fiber.Map{"error": "This date is already final submitted."})
		}
		if report.EntryType == models.DCREntryTypeReport {
			hasReport = true
		}
	}
	if hasReport {
		allowed, message := checkYesterdayRequirement(userID, entryDate)
		if !allowed {
			return c.Status(422).JSON(fiber.Map{"error": message})
		}
	}

	err = transactionDB.Transaction(func(tx *gorm.DB) error {
		for _, report := range reports {
			if err := tx.Model(&models.DailyCallReport{}).
				Where("id = ?", report.ID).
				Update("status", models.DCRStatusSubmitted).Error; err != nil {
				return err
			}
			if report.EntryType != models.DCREntryTypeReport {
				continue
			}
			for _, line := range report.PromotionLines {
				if err := deductPromotionStock(tx, report.ID, dcrPromotionLineInput{
					PromotionItemID: line.PromotionItemID,
					Quantity:        line.Quantity,
					Value:           line.Value,
				}, entryDate); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}

	loaded, err := loadMyDailyCallReports(userID, entryDate)
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": err.Error()})
	}
	return c.JSON(fiber.Map{
		"entry_date": entryDate.Format("2006-01-02"),
		"status":     models.DCRStatusSubmitted,
		"data":       loaded,
		"count":      len(loaded),
	})
}
