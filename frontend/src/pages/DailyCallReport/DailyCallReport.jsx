import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageLayout from "../../components/layout/PageLayout";
import { listPromotionItemOptions } from "../PromotionItemMaster/PromotionItemMasterService";
import { listProductOptions } from "../ProductMaster/ProductMasterService";
import { findMatchingArea } from "./placeMatch";
import VisitEntryBlock from "./VisitEntryBlock";
import { todayISO, visitKey, visitsPayload } from "./dcrVisitUtils";
import {
  checkYesterdayRequirement,
  getMyDailyCallReports,
  listChemistsByArea,
  listDoctorsByArea,
  listReportAreaOptions,
  submitDailyCallReport,
  submitDailyCallReportsBatch,
} from "./DailyCallReportService";

export default function DailyCallReport() {
  const navigate = useNavigate();
  const [entryType, setEntryType] = useState("report");
  const [entryDate, setEntryDate] = useState(todayISO());
  const [areas, setAreas] = useState([]);
  const [selectedAreaIds, setSelectedAreaIds] = useState([]);
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [visitType, setVisitType] = useState("doctor");
  const [doctors, setDoctors] = useState([]);
  const [chemists, setChemists] = useState([]);
  const [doctorId, setDoctorId] = useState("");
  const [chemistId, setChemistId] = useState("");
  const [visits, setVisits] = useState([]);
  const [remarks, setRemarks] = useState("");

  const [promoItems, setPromoItems] = useState([]);
  const [products, setProducts] = useState([]);

  const [yesterdayOk, setYesterdayOk] = useState(true);
  const [yesterdayMsg, setYesterdayMsg] = useState("");
  const [checkingYesterday, setCheckingYesterday] = useState(false);
  const [existingStatus, setExistingStatus] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const isReport = entryType === "report";
  const reportBlocked = isReport && !yesterdayOk;
  const dateLocked = existingStatus === "draft" || existingStatus === "submitted";
  const selectedAreas = useMemo(
    () => areas.filter((area) => selectedAreaIds.includes(String(area.id))),
    [areas, selectedAreaIds]
  );

  useEffect(() => {
    listReportAreaOptions()
      .then((res) => setAreas(res.data.data || []))
      .catch((err) => setError(err.response?.data?.error || "Failed to load assigned areas"));
    listPromotionItemOptions().then((res) => setPromoItems(res.data.data || []));
    listProductOptions()
      .then((res) => setProducts(res.data.data || []))
      .catch(() => setProducts([]));
  }, []);

  const runYesterdayCheck = useCallback(async () => {
    if (!isReport) {
      setYesterdayOk(true);
      setYesterdayMsg("");
      return;
    }
    setCheckingYesterday(true);
    try {
      const res = await checkYesterdayRequirement(entryDate);
      setYesterdayOk(Boolean(res.data.allowed));
      setYesterdayMsg(res.data.message || "");
    } catch {
      setYesterdayOk(false);
      setYesterdayMsg("Could not verify yesterday requirement.");
    } finally {
      setCheckingYesterday(false);
    }
  }, [entryDate, isReport]);

  useEffect(() => {
    runYesterdayCheck();
  }, [runYesterdayCheck]);

  useEffect(() => {
    let active = true;
    getMyDailyCallReports(entryDate)
      .then((res) => {
        if (!active) return;
        setExistingStatus(res.data.count ? res.data.status || "" : "");
      })
      .catch(() => {
        if (active) setExistingStatus("");
      });
    return () => {
      active = false;
    };
  }, [entryDate]);

  useEffect(() => {
    setDoctorId("");
    setChemistId("");
    setDoctors([]);
    setChemists([]);
    if (!selectedAreaIds.length) return;
    const headQuarterIds = [
      ...new Set(selectedAreas.flatMap((area) => area.head_quarter_ids || [])),
    ];
    let active = true;
    setLoadingContacts(true);
    Promise.all([
      listDoctorsByArea(selectedAreaIds, headQuarterIds),
      listChemistsByArea(selectedAreaIds, headQuarterIds),
    ])
      .then(([doctorsRes, chemistsRes]) => {
        if (!active) return;
        setDoctors(doctorsRes.data.data || []);
        setChemists(chemistsRes.data.data || []);
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.error || "Failed to load area contacts");
      })
      .finally(() => {
        if (active) setLoadingContacts(false);
      });
    return () => {
      active = false;
    };
  }, [selectedAreaIds, selectedAreas]);

  const resetReportFields = () => {
    setSelectedAreaIds([]);
    setVisitType("doctor");
    setDoctorId("");
    setChemistId("");
    setVisits([]);
    setAreaMenuOpen(false);
  };

  const toggleArea = (areaId) => {
    const id = String(areaId);
    setSelectedAreaIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
    setDoctorId("");
    setChemistId("");
  };

  const resolveVisitArea = (place) => findMatchingArea(place, selectedAreas);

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
      const area = resolveVisitArea(doctor.city);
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
    const area = resolveVisitArea(chemist.search_place);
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

  const updateVisit = (key, nextVisit) => {
    setVisits((current) => current.map((visit) => (visit.key === key ? nextVisit : visit)));
  };

  const removeVisit = (key) => {
    setVisits((current) => current.filter((visit) => visit.key !== key));
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    setError("");
    setSuccess("");

    if (dateLocked) {
      setError(
        existingStatus === "submitted"
          ? "This date is already final submitted."
          : "A draft already exists for this date. Open Daily Report to edit and final submit."
      );
      return;
    }
    if (isReport && !yesterdayOk) {
      setError(yesterdayMsg || "Yesterday requirement not met.");
      return;
    }
    if (isReport && visits.length === 0) {
      setError("Add at least one doctor or chemist before save.");
      return;
    }

    setSubmitting(true);
    try {
      if (isReport) {
        await submitDailyCallReportsBatch({
          entry_type: "report",
          entry_date: entryDate,
          remarks,
          visits: visitsPayload(visits),
        });
      } else {
        await submitDailyCallReport({
          entry_type: entryType,
          entry_date: entryDate,
          remarks,
        });
      }
      setSuccess("Saved as draft. Review and final submit from Daily Report.");
      navigate(`/daily-report?date=${entryDate}`);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to save draft");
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
      title="Daily Call Report"
      subtitle="Add each doctor or chemist in its own block, then save a draft for review."
    >
      {error && <div className="alert alert-danger py-2 mb-2 hf-dcr-alert">{error}</div>}
      {success && <div className="alert alert-success py-2 mb-2 hf-dcr-alert">{success}</div>}
      {dateLocked && (
        <div className="alert alert-info py-2 mb-2 hf-dcr-alert">
          {existingStatus === "submitted"
            ? "This date is already final submitted."
            : "A draft already exists for this date."}{" "}
          <Link to={`/daily-report?date=${entryDate}`}>Open Daily Report</Link>
        </div>
      )}

      <form onSubmit={handleSubmit} id="dcr-form">
        <div className="card border-0 shadow-sm hf-dcr-card">
          <div className="card-body hf-dcr-card-body">
            <div className="row g-2">
              <div className="col-12 col-md-6">
                <label className="form-label">Type</label>
                <select
                  className="form-select"
                  value={entryType}
                  onChange={(e) => {
                    setEntryType(e.target.value);
                    if (e.target.value !== "report") resetReportFields();
                  }}
                  disabled={dateLocked}
                >
                  <option value="report">Report</option>
                  <option value="leave">Leave</option>
                  <option value="holiday">Holiday</option>
                </select>
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label">Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                />
              </div>

              {isReport && !dateLocked && (
                <>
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
                          <div className="d-flex justify-content-between gap-2 mb-2">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary"
                              onClick={() =>
                                setSelectedAreaIds(areas.map((area) => String(area.id)))
                              }
                            >
                              Select all
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary"
                              onClick={() => setSelectedAreaIds([])}
                            >
                              Clear
                            </button>
                          </div>
                          {areas.length === 0 ? (
                            <p className="form-text mb-0">No areas available.</p>
                          ) : (
                            areas.map((area) => (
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
                            ))
                          )}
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

                      {visitType === "doctor" && (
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
                          {!loadingContacts && doctors.length === 0 && (
                            <p className="form-text text-warning mb-0">
                              No doctors mapped to the selected area.
                            </p>
                          )}
                        </div>
                      )}

                      {visitType === "chemist" && (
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
                          {!loadingContacts && chemists.length === 0 && (
                            <p className="form-text text-warning mb-0">
                              No chemists mapped to the selected area.
                            </p>
                          )}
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
                </>
              )}

              <div className="col-12">
                <label className="form-label">Remarks</label>
                <textarea
                  className="form-control"
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional remarks"
                  disabled={dateLocked}
                />
              </div>
            </div>
          </div>
        </div>

        {isReport && visits.length > 0 && (
          <div className="hf-dcr-visit-list mt-2">
            {visits.map((visit) => (
              <VisitEntryBlock
                key={visit.key}
                visit={visit}
                promoItems={promoItems}
                products={products}
                onChange={(next) => updateVisit(visit.key, next)}
                onRemove={() => removeVisit(visit.key)}
              />
            ))}
          </div>
        )}

        <div className="hf-dcr-submit-desktop mt-2">
          {isReport && !checkingYesterday && !yesterdayOk && (
            <div className="alert alert-warning py-2 mb-2 hf-dcr-alert hf-dcr-yesterday-banner">
              {yesterdayMsg || "Report submit blocked until yesterday is filed."} Use Leave or
              Holiday for yesterday&apos;s date first.
            </div>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting || dateLocked || (isReport && reportBlocked)}
          >
            {submitting ? "Saving…" : "Save draft"}
          </button>
        </div>

        <div
          className={`hf-dcr-page__form-spacer d-lg-none${
            isReport && !checkingYesterday && !yesterdayOk ? " hf-dcr-page__form-spacer--warn" : ""
          }`}
          aria-hidden="true"
        />

        <div className="hf-dcr-bottom-panel d-lg-none">
          {isReport && !checkingYesterday && !yesterdayOk && (
            <div className="hf-dcr-yesterday-banner" role="alert">
              {yesterdayMsg ||
                "Report submit blocked until yesterday is filed."}{" "}
              Set Type to Leave/Holiday and date to yesterday, then Save draft.
            </div>
          )}
          <div className="hf-dcr-sticky-bar">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || dateLocked || (isReport && reportBlocked)}
              form="dcr-form"
            >
              {submitting ? "…" : "Save draft"}
            </button>
          </div>
        </div>
      </form>
    </PageLayout>
  );
}
