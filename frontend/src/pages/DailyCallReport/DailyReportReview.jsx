import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PageLayout from "../../components/layout/PageLayout";
import { listPromotionItemOptions } from "../PromotionItemMaster/PromotionItemMasterService";
import { listProductOptions } from "../ProductMaster/ProductMasterService";
import { findMatchingArea } from "./placeMatch";
import VisitEntryBlock from "./VisitEntryBlock";
import {
  todayISO,
  visitFromReport,
  visitKey,
  visitsPayload,
} from "./dcrVisitUtils";
import {
  checkYesterdayRequirement,
  finalSubmitMyDailyCallReports,
  getMyDailyCallReportHistory,
  getMyDailyCallReports,
  listChemistsByArea,
  listDoctorsByArea,
  listReportAreaOptions,
  replaceMyDailyCallDraft,
} from "./DailyCallReportService";

export default function DailyReportReview() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDate = searchParams.get("date") || todayISO();

  const [entryDate, setEntryDate] = useState(initialDate);
  const [entryType, setEntryType] = useState("report");
  const [status, setStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [visits, setVisits] = useState([]);
  const [areas, setAreas] = useState([]);
  const [selectedAreaIds, setSelectedAreaIds] = useState([]);
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [visitType, setVisitType] = useState("doctor");
  const [doctors, setDoctors] = useState([]);
  const [chemists, setChemists] = useState([]);
  const [doctorId, setDoctorId] = useState("");
  const [chemistId, setChemistId] = useState("");
  const [promoItems, setPromoItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [yesterdayOk, setYesterdayOk] = useState(true);
  const [yesterdayMsg, setYesterdayMsg] = useState("");
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);

  const readOnly = status === "submitted";
  const isReport = entryType === "report";
  const selectedAreas = useMemo(
    () => areas.filter((area) => selectedAreaIds.includes(String(area.id))),
    [areas, selectedAreaIds]
  );

  const loadReport = useCallback(async (date, keepSuccess = false) => {
    setLoading(true);
    setError("");
    if (!keepSuccess) setSuccess("");
    try {
      const res = await getMyDailyCallReports(date);
      const rows = res.data.data || [];
      setStatus(res.data.status || "");
      setEntryType(res.data.entry_type || "report");
      setRemarks(res.data.remarks || "");
      setVisits(
        rows
          .filter((row) => row.entry_type === "report")
          .map((row) => visitFromReport(row))
      );
      const areaIds = [
        ...new Set(rows.map((row) => row.area_id).filter(Boolean).map(String)),
      ];
      setSelectedAreaIds(areaIds);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load daily report");
      setStatus("");
      setVisits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    listReportAreaOptions()
      .then((res) => setAreas(res.data.data || []))
      .catch((err) => setError(err.response?.data?.error || "Failed to load assigned areas"));
    listPromotionItemOptions().then((res) => setPromoItems(res.data.data || []));
    listProductOptions()
      .then((res) => setProducts(res.data.data || []))
      .catch(() => setProducts([]));
    getMyDailyCallReportHistory()
      .then((res) => setHistory(res.data.data || []))
      .catch(() => setHistory([]));
  }, []);

  useEffect(() => {
    loadReport(entryDate);
    setSearchParams({ date: entryDate }, { replace: true });
  }, [entryDate, loadReport, setSearchParams]);

  useEffect(() => {
    if (entryType !== "report") {
      setYesterdayOk(true);
      setYesterdayMsg("");
      return;
    }
    checkYesterdayRequirement(entryDate)
      .then((res) => {
        setYesterdayOk(Boolean(res.data.allowed));
        setYesterdayMsg(res.data.message || "");
      })
      .catch(() => {
        setYesterdayOk(false);
        setYesterdayMsg("Could not verify yesterday requirement.");
      });
  }, [entryDate, entryType]);

  useEffect(() => {
    setDoctorId("");
    setChemistId("");
    setDoctors([]);
    setChemists([]);
    if (!selectedAreaIds.length || readOnly) return;
    const headQuarterIds = [
      ...new Set(selectedAreas.flatMap((area) => area.head_quarter_ids || [])),
    ];
    Promise.all([
      listDoctorsByArea(selectedAreaIds, headQuarterIds),
      listChemistsByArea(selectedAreaIds, headQuarterIds),
    ])
      .then(([doctorsRes, chemistsRes]) => {
        setDoctors(doctorsRes.data.data || []);
        setChemists(chemistsRes.data.data || []);
      })
      .catch((err) => setError(err.response?.data?.error || "Failed to load area contacts"));
  }, [selectedAreaIds, selectedAreas, readOnly]);

  const toggleArea = (areaId) => {
    const id = String(areaId);
    setSelectedAreaIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  const addVisit = () => {
    setError("");
    if (!selectedAreaIds.length) {
      setError("Select at least one area.");
      return;
    }
    if (visitType === "doctor") {
      const doctor = doctors.find((item) => String(item.id) === String(doctorId));
      if (!doctor) {
        setError("Select a doctor to add.");
        return;
      }
      const key = visitKey("doctor", doctor.id);
      if (visits.some((visit) => visit.key === key)) {
        setError("This doctor is already added.");
        return;
      }
      const area = findMatchingArea(doctor.city, selectedAreas);
      if (!area) {
        setError("Doctor does not belong to the selected area.");
        return;
      }
      setVisits((current) => [
        ...current,
        {
          key,
          visit_type: "doctor",
          doctor_id: doctor.id,
          chemist_id: null,
          name: doctor.full_name,
          area_id: area.id,
          area_name: area.name,
          promotion_lines: [],
          order_lines: [],
        },
      ]);
      setDoctorId("");
      return;
    }

    const chemist = chemists.find((item) => String(item.id) === String(chemistId));
    if (!chemist) {
      setError("Select a chemist to add.");
      return;
    }
    const key = visitKey("chemist", chemist.id);
    if (visits.some((visit) => visit.key === key)) {
      setError("This chemist is already added.");
      return;
    }
    const area = findMatchingArea(chemist.search_place, selectedAreas);
    if (!area) {
      setError("Chemist does not belong to the selected area.");
      return;
    }
    setVisits((current) => [
      ...current,
      {
        key,
        visit_type: "chemist",
        doctor_id: null,
        chemist_id: chemist.id,
        name: chemist.name,
        area_id: area.id,
        area_name: area.name,
        promotion_lines: [],
        order_lines: [],
      },
    ]);
    setChemistId("");
  };

  const saveDraft = async () => {
    setError("");
    setSuccess("");
    if (readOnly) return;
    if (isReport && visits.length === 0) {
      setError("Add at least one doctor or chemist before saving.");
      return;
    }
    setSaving(true);
    try {
      const res = await replaceMyDailyCallDraft({
        entry_type: entryType,
        entry_date: entryDate,
        remarks,
        visits: isReport ? visitsPayload(visits) : [],
      });
      setStatus(res.data.status || "draft");
      setSuccess("Draft saved.");
      await loadReport(entryDate, true);
      const historyRes = await getMyDailyCallReportHistory();
      setHistory(historyRes.data.data || []);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to save draft");
    } finally {
      setSaving(false);
    }
  };

  const finalSubmit = async () => {
    setError("");
    setSuccess("");
    if (readOnly) return;
    if (isReport && !yesterdayOk) {
      setError(yesterdayMsg || "Yesterday requirement not met.");
      return;
    }
    setSubmitting(true);
    try {
      await replaceMyDailyCallDraft({
        entry_type: entryType,
        entry_date: entryDate,
        remarks,
        visits: isReport ? visitsPayload(visits) : [],
      });
      await finalSubmitMyDailyCallReports(entryDate);
      setSuccess("Final submitted. This report is now visible in the admin panel.");
      await loadReport(entryDate, true);
      const historyRes = await getMyDailyCallReportHistory();
      setHistory(historyRes.data.data || []);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to final submit");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAreaLabel = selectedAreas.length
    ? selectedAreas.map((area) => area.name).join(", ")
    : "Select area";

  return (
    <PageLayout
      className="hf-dcr-page"
      title="Daily Report"
      subtitle="Review drafts, open old submissions, then final submit to the admin panel."
    >
      {error && <div className="alert alert-danger py-2 mb-2 hf-dcr-alert">{error}</div>}
      {success && <div className="alert alert-success py-2 mb-2 hf-dcr-alert">{success}</div>}

      {history.length > 0 && (
        <div className="card border-0 shadow-sm hf-dcr-card mb-2">
          <div className="card-body hf-dcr-card-body">
            <button
              type="button"
              className="hf-dcr-collapse-toggle"
              onClick={() => setHistoryOpen((open) => !open)}
              aria-expanded={historyOpen}
            >
              <span>
                Past submissions
                <span className="text-muted fw-normal"> ({history.length})</span>
              </span>
              <span>{historyOpen ? "Hide" : "Show"}</span>
            </button>
            {historyOpen && (
              <div className="list-group mt-2">
                {history.map((row) => (
                  <button
                    key={row.entry_date}
                    type="button"
                    className={`list-group-item list-group-item-action text-start${
                      row.entry_date === entryDate ? " active" : ""
                    }`}
                    onClick={() => setEntryDate(row.entry_date)}
                  >
                    <div className="d-flex justify-content-between gap-2">
                      <span>{row.entry_date}</span>
                      <span className="text-capitalize">
                        {row.status}
                        {row.entry_type ? ` · ${row.entry_type}` : ""}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {readOnly && (
        <div className="alert alert-info py-2 mb-2 hf-dcr-alert">
          This report is final submitted. You can view it, but you cannot edit, delete, or submit it again.
        </div>
      )}

      <div className="card border-0 shadow-sm hf-dcr-card mb-2">
        <div className="card-body hf-dcr-card-body">
          <div className="row g-2 align-items-end">
            <div className="col-12 col-md-4">
              <label className="form-label">Date</label>
              <input
                type="date"
                className="form-control"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label">Type</label>
              <select
                className="form-select"
                value={entryType}
                disabled={readOnly || !status}
                onChange={(e) => setEntryType(e.target.value)}
              >
                <option value="report">Report</option>
                <option value="leave">Leave</option>
                <option value="holiday">Holiday</option>
              </select>
            </div>
            <div className="col-12 col-md-4">
              <div className="small text-muted">Status</div>
              <div className="fw-semibold text-capitalize">
                {loading ? "Loading…" : status || "No draft for this date"}
              </div>
            </div>
            <div className="col-12">
              <label className="form-label">Remarks</label>
              <textarea
                className="form-control"
                rows={2}
                value={remarks}
                disabled={readOnly || !status}
                onChange={(e) => setRemarks(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      {!loading && !status && (
        <div className="alert alert-light border">
          No daily report saved for this date.{" "}
          <Link to="/daily-call-report">Create a Daily Call Report</Link>
        </div>
      )}

      {status && isReport && !readOnly && (
        <div className="card border-0 shadow-sm hf-dcr-card mb-2">
          <div className="card-body hf-dcr-card-body">
            <div className="row g-2">
              <div className="col-12">
                <label className="form-label">Area</label>
                <div className="hf-dcr-area-select">
                  <button
                    type="button"
                    className="form-select text-start hf-dcr-area-select__toggle"
                    onClick={() => setAreaMenuOpen((open) => !open)}
                  >
                    {selectedAreaLabel}
                  </button>
                  {areaMenuOpen && (
                    <div className="hf-dcr-area-select__menu">
                      {areas.map((area) => (
                        <label key={area.id} className="hf-dcr-area-select__option">
                          <input
                            type="checkbox"
                            checked={selectedAreaIds.includes(String(area.id))}
                            onChange={() => toggleArea(area.id)}
                          />
                          <span>
                            {area.name}
                            {area.pincode ? ` (${area.pincode})` : ""}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {selectedAreaIds.length > 0 && (
                <>
                  <div className="col-12 col-md-4">
                    <label className="form-label">Visit type</label>
                    <select
                      className="form-select"
                      value={visitType}
                      onChange={(e) => {
                        setVisitType(e.target.value);
                        setDoctorId("");
                        setChemistId("");
                      }}
                    >
                      <option value="doctor">Doctor</option>
                      <option value="chemist">Chemist</option>
                    </select>
                  </div>
                  {visitType === "doctor" ? (
                    <div className="col-12 col-md-6">
                      <label className="form-label">Doctor</label>
                      <select
                        className="form-select"
                        value={doctorId}
                        onChange={(e) => setDoctorId(e.target.value)}
                      >
                        <option value="">Select doctor</option>
                        {doctors.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.full_name}
                            {d.city ? ` (${d.city})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="col-12 col-md-6">
                      <label className="form-label">Chemist</label>
                      <select
                        className="form-select"
                        value={chemistId}
                        onChange={(e) => setChemistId(e.target.value)}
                      >
                        <option value="">Select chemist</option>
                        {chemists.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.search_place ? ` (${c.search_place})` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="col-12 col-md-2 d-flex align-items-end">
                    <button
                      type="button"
                      className="btn btn-outline-primary w-100"
                      onClick={addVisit}
                      disabled={visitType === "doctor" ? !doctorId : !chemistId}
                    >
                      Add
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {isReport && visits.length > 0 && (
        <div className="hf-dcr-visit-list">
          {visits.map((visit) => (
            <VisitEntryBlock
              key={visit.key}
              visit={visit}
              promoItems={promoItems}
              products={products}
              readOnly={readOnly}
              onChange={(next) =>
                setVisits((current) =>
                  current.map((item) => (item.key === visit.key ? next : item))
                )
              }
              onRemove={() =>
                setVisits((current) => current.filter((item) => item.key !== visit.key))
              }
            />
          ))}
        </div>
      )}

      {status && !readOnly && (
        <div className="d-flex flex-wrap gap-2 mt-3">
          <button
            type="button"
            className="btn btn-outline-primary"
            onClick={saveDraft}
            disabled={saving || submitting}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={finalSubmit}
            disabled={saving || submitting || (isReport && !yesterdayOk)}
          >
            {submitting ? "Submitting…" : "Final submit"}
          </button>
        </div>
      )}

      {isReport && status && !yesterdayOk && !readOnly && (
        <div className="alert alert-warning py-2 mt-2">{yesterdayMsg}</div>
      )}
    </PageLayout>
  );
}
