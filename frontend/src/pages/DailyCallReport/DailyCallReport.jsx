import { useCallback, useEffect, useMemo, useState } from "react";
import PageLayout from "../../components/layout/PageLayout";
import { listPromotionItemOptions } from "../PromotionItemMaster/PromotionItemMasterService";
import ProductPickerModal from "./ProductPickerModal";
import { findMatchingArea } from "./placeMatch";
import {
  checkYesterdayRequirement,
  listChemistsByArea,
  listDoctorsByArea,
  listReportAreaOptions,
  submitDailyCallReport,
  submitDailyCallReportsBatch,
} from "./DailyCallReportService";

const today = () => new Date().toISOString().slice(0, 10);

const emptyPromotionDraft = () => ({
  promotion_item_id: "",
  quantity: "",
  value: "",
});

const visitKey = (visitType, id) => `${visitType}-${id}`;

export default function DailyCallReport() {
  const [entryType, setEntryType] = useState("report");
  const [entryDate, setEntryDate] = useState(today());
  const [areas, setAreas] = useState([]);
  const [selectedAreaIds, setSelectedAreaIds] = useState([]);
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [visitType, setVisitType] = useState("doctor");
  const [doctors, setDoctors] = useState([]);
  const [chemists, setChemists] = useState([]);
  const [doctorId, setDoctorId] = useState("");
  const [chemistId, setChemistId] = useState("");
  const [visits, setVisits] = useState([]);
  const [selectedVisitKey, setSelectedVisitKey] = useState("");
  const [remarks, setRemarks] = useState("");

  const [promoItems, setPromoItems] = useState([]);
  const [promoDraft, setPromoDraft] = useState(emptyPromotionDraft());
  const [showProductModal, setShowProductModal] = useState(false);

  const [yesterdayOk, setYesterdayOk] = useState(true);
  const [yesterdayMsg, setYesterdayMsg] = useState("");
  const [checkingYesterday, setCheckingYesterday] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const isReport = entryType === "report";
  const reportBlocked = isReport && !yesterdayOk;
  const selectedAreas = useMemo(
    () => areas.filter((area) => selectedAreaIds.includes(String(area.id))),
    [areas, selectedAreaIds]
  );
  const selectedVisit = visits.find((visit) => visit.key === selectedVisitKey) || null;
  const visitSelected = Boolean(selectedVisit);

  useEffect(() => {
    listReportAreaOptions()
      .then((res) => setAreas(res.data.data || []))
      .catch((err) => setError(err.response?.data?.error || "Failed to load assigned areas"));
    listPromotionItemOptions().then((res) => setPromoItems(res.data.data || []));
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
    setSelectedVisitKey("");
    setPromoDraft(emptyPromotionDraft());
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
      const next = {
        key,
        visit_type: "doctor",
        doctor_id: doctor.id,
        chemist_id: null,
        name: doctor.full_name,
        area_id: area.id,
        area_name: area.name,
        promotion_lines: [],
        order_lines: [],
      };
      setVisits((current) => [...current, next]);
      setSelectedVisitKey(key);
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
    const next = {
      key,
      visit_type: "chemist",
      doctor_id: null,
      chemist_id: chemist.id,
      name: chemist.name,
      area_id: area.id,
      area_name: area.name,
      promotion_lines: [],
      order_lines: [],
    };
    setVisits((current) => [...current, next]);
    setSelectedVisitKey(key);
    setChemistId("");
  };

  const removeVisit = (key) => {
    setVisits((current) => current.filter((visit) => visit.key !== key));
    if (selectedVisitKey === key) {
      const remaining = visits.filter((visit) => visit.key !== key);
      setSelectedVisitKey(remaining[0]?.key || "");
    }
  };

  const updateSelectedVisit = (updater) => {
    if (!selectedVisitKey) return;
    setVisits((current) =>
      current.map((visit) => (visit.key === selectedVisitKey ? updater(visit) : visit))
    );
  };

  const addPromotionLine = () => {
    if (!selectedVisit || !promoDraft.promotion_item_id) return;
    const item = promoItems.find((p) => String(p.id) === String(promoDraft.promotion_item_id));
    if (!item) return;
    if (selectedVisit.promotion_lines.some((l) => String(l.promotion_item_id) === String(item.id))) {
      return;
    }
    updateSelectedVisit((visit) => ({
      ...visit,
      promotion_lines: [
        ...visit.promotion_lines,
        {
          promotion_item_id: item.id,
          item_name: item.item_name,
          quantity: promoDraft.quantity === "" ? 0 : Number(promoDraft.quantity),
          value: promoDraft.value === "" ? 0 : Number(promoDraft.value),
        },
      ],
    }));
    setPromoDraft(emptyPromotionDraft());
  };

  const removePromotionLine = (id) => {
    updateSelectedVisit((visit) => ({
      ...visit,
      promotion_lines: visit.promotion_lines.filter((l) => l.promotion_item_id !== id),
    }));
  };

  const handleProductSelect = (product) => {
    if (!selectedVisit) {
      setShowProductModal(false);
      return;
    }
    if (selectedVisit.order_lines.some((l) => l.product_id === product.id)) {
      setShowProductModal(false);
      return;
    }
    updateSelectedVisit((visit) => ({
      ...visit,
      order_lines: [
        ...visit.order_lines,
        {
          product_id: product.id,
          product_code: product.product_code,
          name: product.name,
          quantity: 1,
        },
      ],
    }));
    setShowProductModal(false);
  };

  const updateOrderQty = (productId, qty) => {
    updateSelectedVisit((visit) => ({
      ...visit,
      order_lines: visit.order_lines.map((l) =>
        l.product_id === productId ? { ...l, quantity: qty === "" ? 1 : Number(qty) } : l
      ),
    }));
  };

  const removeOrderLine = (productId) => {
    updateSelectedVisit((visit) => ({
      ...visit,
      order_lines: visit.order_lines.filter((l) => l.product_id !== productId),
    }));
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    setError("");
    setSuccess("");

    if (isReport && !yesterdayOk) {
      setError(yesterdayMsg || "Yesterday requirement not met.");
      return;
    }
    if (isReport && visits.length === 0) {
      setError("Add at least one doctor or chemist before submit.");
      return;
    }

    setSubmitting(true);
    try {
      if (isReport) {
        await submitDailyCallReportsBatch({
          entry_type: "report",
          entry_date: entryDate,
          remarks,
          visits: visits.map((visit) => ({
            area_id: Number(visit.area_id),
            visit_type: visit.visit_type,
            doctor_id: visit.doctor_id,
            chemist_id: visit.chemist_id,
            promotion_lines: visit.promotion_lines.map((l) => ({
              promotion_item_id: l.promotion_item_id,
              quantity: l.quantity ?? 0,
              value: l.value ?? 0,
            })),
            order_lines: visit.order_lines.map((l) => ({
              product_id: l.product_id,
              quantity: l.quantity > 0 ? l.quantity : 1,
            })),
          })),
        });
      } else {
        await submitDailyCallReport({
          entry_type: entryType,
          entry_date: entryDate,
          remarks,
        });
      }
      setSuccess("Submitted successfully.");
      setEntryType("report");
      setEntryDate(today());
      setRemarks("");
      resetReportFields();
      runYesterdayCheck();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err.response?.data?.error || "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAreaLabel = selectedAreas.length
    ? selectedAreas.map((area) => area.name).join(", ")
    : "Select area";

  const renderVisitGrid = () => (
    <div className="hf-dcr-section">
      <h6 className="hf-dcr-section__title">Added doctors / chemists</h6>
      {visits.length === 0 ? (
        <p className="form-text mb-0">Add a doctor or chemist to show them here.</p>
      ) : (
        <div className="table-responsive">
          <table className="table table-sm table-hover hf-dcr-grid mb-0">
            <thead>
              <tr>
                <th>Type</th>
                <th>Name</th>
                <th>Area</th>
                <th>Products</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visits.map((visit) => (
                <tr
                  key={visit.key}
                  className={visit.key === selectedVisitKey ? "table-primary" : ""}
                  onClick={() => setSelectedVisitKey(visit.key)}
                  role="button"
                >
                  <td className="text-capitalize">{visit.visit_type}</td>
                  <td>{visit.name}</td>
                  <td>{visit.area_name}</td>
                  <td>{visit.order_lines.length}</td>
                  <td className="text-end">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeVisit(visit.key);
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderProductGrid = () => (
    <div className="card border-0 shadow-sm h-100 hf-dcr-product-card">
      <div className="card-body d-flex flex-column">
        <h6 className="hf-dcr-section__title mb-2">
          {selectedVisit
            ? `Products given to ${selectedVisit.name}`
            : "Products given"}
        </h6>
        {!selectedVisit ? (
          <p className="form-text">Select a name in the grid to view or add products.</p>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-primary mb-2"
              onClick={() => setShowProductModal(true)}
            >
              Add product
            </button>
            {selectedVisit.order_lines.length === 0 ? (
              <p className="form-text mb-0">No products added for this visit.</p>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm hf-dcr-grid mb-0">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Product</th>
                      <th style={{ width: 90 }}>Qty</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {selectedVisit.order_lines.map((line) => (
                      <tr key={line.product_id}>
                        <td>{line.product_code}</td>
                        <td>{line.name}</td>
                        <td>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className="form-control form-control-sm"
                            value={line.quantity}
                            onChange={(e) => updateOrderQty(line.product_id, e.target.value)}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => removeOrderLine(line.product_id)}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <PageLayout
      className="hf-dcr-page"
      title="Daily Call Report"
      subtitle="Record field visits, leave, or holiday."
    >
      {error && <div className="alert alert-danger py-2 mb-2 hf-dcr-alert">{error}</div>}
      {success && <div className="alert alert-success py-2 mb-2 hf-dcr-alert">{success}</div>}

      <form onSubmit={handleSubmit} id="dcr-form">
        <div className="row g-2">
          <div className="col-12 col-lg-7">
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

                  {isReport && (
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

                      {renderVisitGrid()}

                      {visitSelected && (
                        <div className="col-12 hf-dcr-section">
                          <h6 className="hf-dcr-section__title">
                            Promotion item for {selectedVisit.name}
                          </h6>
                          <div className="row g-1 g-sm-2 align-items-end">
                            <div className="col-12 col-md-5">
                              <label className="form-label small">Item</label>
                              <select
                                className="form-select"
                                value={promoDraft.promotion_item_id}
                                onChange={(e) =>
                                  setPromoDraft({ ...promoDraft, promotion_item_id: e.target.value })
                                }
                              >
                                <option value="">Select item</option>
                                {promoItems.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.item_name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="col-6 col-md-3">
                              <label className="form-label small">Qty</label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="form-control"
                                placeholder="0"
                                value={promoDraft.quantity}
                                onChange={(e) =>
                                  setPromoDraft({ ...promoDraft, quantity: e.target.value })
                                }
                              />
                            </div>
                            <div className="col-6 col-md-3">
                              <label className="form-label small">Value</label>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className="form-control"
                                placeholder="0"
                                value={promoDraft.value}
                                onChange={(e) =>
                                  setPromoDraft({ ...promoDraft, value: e.target.value })
                                }
                              />
                            </div>
                            <div className="col-12 col-md-1">
                              <button
                                type="button"
                                className="btn btn-outline-primary w-100 hf-dcr-promo-add"
                                onClick={addPromotionLine}
                                disabled={!promoDraft.promotion_item_id}
                              >
                                Add
                              </button>
                            </div>
                          </div>
                          {selectedVisit.promotion_lines.length > 0 && (
                            <ul className="list-group list-group-flush mt-1 hf-dcr-line-list">
                              {selectedVisit.promotion_lines.map((l) => (
                                <li
                                  key={l.promotion_item_id}
                                  className="list-group-item d-flex justify-content-between align-items-center px-0 gap-2"
                                >
                                  <span className="small">
                                    {l.item_name} — Qty: {l.quantity}, Val: {l.value}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-danger flex-shrink-0"
                                    onClick={() => removePromotionLine(l.promotion_item_id)}
                                  >
                                    Remove
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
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
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {isReport && (
            <div className="col-12 col-lg-5">{renderProductGrid()}</div>
          )}
        </div>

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
            disabled={submitting || (isReport && reportBlocked)}
          >
            {submitting ? "Submitting…" : "Submit"}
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
              Set Type to Leave/Holiday and date to yesterday, then Submit.
            </div>
          )}
          <div className="hf-dcr-sticky-bar">
            {isReport && visitSelected && (
              <button
                type="button"
                className="btn btn-outline-primary"
                onClick={() => setShowProductModal(true)}
              >
                Add product
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || (isReport && reportBlocked)}
              form="dcr-form"
            >
              {submitting ? "…" : "Submit"}
            </button>
          </div>
        </div>
      </form>

      <ProductPickerModal
        show={showProductModal}
        onClose={() => setShowProductModal(false)}
        onSelect={handleProductSelect}
      />
    </PageLayout>
  );
}
