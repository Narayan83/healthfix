import { useEffect, useMemo, useState } from "react";
import AreaMultiSelect from "./AreaMultiSelect";
import { findMatchingArea } from "./placeMatch";
import VisitEntryBlock from "./VisitEntryBlock";
import { visitFromReport, visitKey, visitsPayload } from "./dcrVisitUtils";
import {
  checkYesterdayRequirement,
  finalSubmitMyDailyCallReports,
  listChemistsByArea,
  listDoctorsByArea,
  replaceMyDailyCallDraft,
} from "./DailyCallReportService";

const visitsFromDay = (day) =>
  (day.data || [])
    .filter((row) => row.entry_type === "report")
    .map((row) => visitFromReport(row));

const areaIdsFromDay = (day) => [
  ...new Set((day.data || []).map((row) => row.area_id).filter(Boolean).map(String)),
];

export default function DateReportBlock({
  day,
  areas,
  promoItems,
  products,
  onChanged,
}) {
  const [entryType, setEntryType] = useState(day.entry_type || "report");
  const [status, setStatus] = useState(day.status || "");
  const [remarks, setRemarks] = useState(day.remarks || "");
  const [visits, setVisits] = useState(() => visitsFromDay(day));
  const [selectedAreaIds, setSelectedAreaIds] = useState(() => areaIdsFromDay(day));
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [visitType, setVisitType] = useState("doctor");
  const [doctors, setDoctors] = useState([]);
  const [chemists, setChemists] = useState([]);
  const [doctorId, setDoctorId] = useState("");
  const [chemistId, setChemistId] = useState("");
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [yesterdayOk, setYesterdayOk] = useState(true);
  const [yesterdayMsg, setYesterdayMsg] = useState("");

  const readOnly = status === "submitted";
  const isReport = entryType === "report";
  const selectedAreas = useMemo(
    () => areas.filter((area) => selectedAreaIds.includes(String(area.id))),
    [areas, selectedAreaIds]
  );

  useEffect(() => {
    setEntryType(day.entry_type || "report");
    setStatus(day.status || "");
    setRemarks(day.remarks || "");
    setVisits(visitsFromDay(day));
    setSelectedAreaIds(areaIdsFromDay(day));
    setAreaMenuOpen(false);
    setDoctorId("");
    setChemistId("");
  }, [day]);

  useEffect(() => {
    if (entryType !== "report" || readOnly) {
      setYesterdayOk(true);
      setYesterdayMsg("");
      return;
    }
    checkYesterdayRequirement(day.entry_date)
      .then((res) => {
        setYesterdayOk(Boolean(res.data.allowed));
        setYesterdayMsg(res.data.message || "");
      })
      .catch(() => {
        setYesterdayOk(false);
        setYesterdayMsg("Could not verify yesterday requirement.");
      });
  }, [day.entry_date, entryType, readOnly]);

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
      await replaceMyDailyCallDraft({
        entry_type: entryType,
        entry_date: day.entry_date,
        remarks,
        visits: isReport ? visitsPayload(visits) : [],
      });
      setSuccess("Draft saved.");
      await onChanged?.();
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
        entry_date: day.entry_date,
        remarks,
        visits: isReport ? visitsPayload(visits) : [],
      });
      await finalSubmitMyDailyCallReports(day.entry_date);
      setSuccess("Final submitted. This report is now visible in the admin panel.");
      await onChanged?.();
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
    <div className="hf-dcr-date-block">
      <div className="hf-dcr-date-block__header">
        <div>
          <div className="hf-dcr-date-block__date">{day.entry_date}</div>
          <div className="small text-muted text-capitalize">
            {entryType || "report"}
            {status ? ` · ${status}` : ""}
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger py-2 mb-2 hf-dcr-alert">{error}</div>}
      {success && <div className="alert alert-success py-2 mb-2 hf-dcr-alert">{success}</div>}
      {readOnly && (
        <div className="alert alert-info py-2 mb-2 hf-dcr-alert">
          This report is final submitted. You can view it, but you cannot edit, delete, or submit it again.
        </div>
      )}

      <div className="row g-2 align-items-end mb-2">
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
        <div className="col-12 col-md-8">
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

      {status && isReport && !readOnly && (
        <div className="mb-2">
          <div className="row g-2">
            <div className="col-12">
              <label className="form-label">Area</label>
              <AreaMultiSelect
                areas={areas}
                selectedAreaIds={selectedAreaIds}
                selectedAreaLabel={selectedAreaLabel}
                open={areaMenuOpen}
                onToggleOpen={() => setAreaMenuOpen((open) => !open)}
                onToggleArea={toggleArea}
                onSelectAll={() => setSelectedAreaIds(areas.map((area) => String(area.id)))}
                onClear={() => setSelectedAreaIds([])}
                onConfirm={() => setAreaMenuOpen(false)}
              />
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
    </div>
  );
}
