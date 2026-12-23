import { useEffect, useMemo, useState } from "react";
import { listPromotionItemOptions } from "../PromotionItemMaster/PromotionItemMasterService";
import { listProductOptions } from "../ProductMaster/ProductMasterService";
import { findMatchingArea } from "../DailyCallReport/placeMatch";
import VisitEntryBlock from "../DailyCallReport/VisitEntryBlock";
import { visitFromReport, visitKey, visitsPayload } from "../DailyCallReport/dcrVisitUtils";
import { listChemistsByArea, listDoctorsByArea } from "../DailyCallReport/DailyCallReportService";
import { fetchDailyCallUserAreas, updateDailyCallSubmission } from "./ReportsService";

export default function DailyCallSubmissionEditor({
  date,
  userId,
  details,
  onCancel,
  onSaved,
}) {
  const reports = details?.data || [];
  const [entryType, setEntryType] = useState(reports[0]?.entry_type || "report");
  const [remarks, setRemarks] = useState(reports[0]?.remarks || "");
  const [visits, setVisits] = useState(
    reports.filter((row) => row.entry_type === "report").map((row) => visitFromReport(row))
  );
  const [areas, setAreas] = useState([]);
  const [selectedAreaIds, setSelectedAreaIds] = useState([
    ...new Set(reports.map((row) => row.area_id).filter(Boolean).map(String)),
  ]);
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [visitType, setVisitType] = useState("doctor");
  const [doctors, setDoctors] = useState([]);
  const [chemists, setChemists] = useState([]);
  const [doctorId, setDoctorId] = useState("");
  const [chemistId, setChemistId] = useState("");
  const [promoItems, setPromoItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const isReport = entryType === "report";
  const selectedAreas = useMemo(
    () => areas.filter((area) => selectedAreaIds.includes(String(area.id))),
    [areas, selectedAreaIds]
  );

  useEffect(() => {
    fetchDailyCallUserAreas(userId)
      .then((res) => setAreas(res.data.data || []))
      .catch((err) => setError(err.response?.data?.error || "Failed to load areas"));
    listPromotionItemOptions().then((res) => setPromoItems(res.data.data || []));
    listProductOptions()
      .then((res) => setProducts(res.data.data || []))
      .catch(() => setProducts([]));
  }, [userId]);

  useEffect(() => {
    setDoctorId("");
    setChemistId("");
    setDoctors([]);
    setChemists([]);
    if (!selectedAreaIds.length) return;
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
      .catch((err) => setError(err.response?.data?.error || "Failed to load contacts"));
  }, [selectedAreaIds, selectedAreas]);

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

  const save = async () => {
    setError("");
    if (isReport && visits.length === 0) {
      setError("Add at least one doctor or chemist before saving.");
      return;
    }
    setSaving(true);
    try {
      const res = await updateDailyCallSubmission({
        user_id: Number(userId),
        entry_date: date,
        entry_type: entryType,
        remarks,
        visits: isReport ? visitsPayload(visits) : [],
      });
      onSaved(res.data);
    } catch (err) {
      setError(err.response?.data?.error || err.message || "Failed to save changes");
    } finally {
      setSaving(false);
    }
  };

  const selectedAreaLabel = selectedAreas.length
    ? selectedAreas.map((area) => area.name).join(", ")
    : "Select area";

  return (
    <div className="hf-dcr-page">
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <div className="row g-2 mb-2">
        <div className="col-12 col-md-4">
          <label className="form-label">Type</label>
          <select
            className="form-select"
            value={entryType}
            onChange={(e) => setEntryType(e.target.value)}
          >
            <option value="report">Report</option>
            <option value="leave">Leave</option>
            <option value="holiday">Holiday</option>
          </select>
        </div>
        <div className="col-12">
          <label className="form-label">Remarks</label>
          <textarea
            className="form-control"
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div>
      </div>

      {isReport && (
        <div className="card border-0 shadow-sm mb-2">
          <div className="card-body">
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
        <div className="hf-dcr-visit-list mb-2">
          {visits.map((visit) => (
            <VisitEntryBlock
              key={visit.key}
              visit={visit}
              promoItems={promoItems}
              products={products}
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

      <div className="d-flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button type="button" className="btn btn-outline-secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </button>
      </div>
    </div>
  );
}
