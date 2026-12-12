import { useEffect, useState } from "react";
import { createArea, getArea, updateArea } from "./AreaMasterService";
import { listAreaOptions } from "./AreaService";
import { RadioGroup } from "../../components/layout/FormCard";

export default function AreaForm({ selectedId, onSuccess, onCancel }) {
  const [form, setForm] = useState({ name: "", status: "active", area_ids: [] });
  const [areas, setAreas] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    listAreaOptions()
      .then((res) => {
        if (active) setAreas(res.data.data || []);
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.error || "Failed to load areas");
      });
    if (selectedId) {
      getArea(selectedId)
        .then((res) => {
          if (active) {
            setForm({
              ...res.data,
              area_ids: res.data.area_ids || res.data.areas?.map((area) => area.id) || [],
            });
          }
        })
        .catch((err) => {
          if (active) setError(err.response?.data?.error || "Failed to load head quarter");
        });
    } else {
      setForm({ name: "", status: "active", area_ids: [] });
    }
    return () => {
      active = false;
    };
  }, [selectedId]);

  const toggleArea = (id) => {
    const areaIds = form.area_ids || [];
    setForm({
      ...form,
      area_ids: areaIds.includes(id) ? areaIds.filter((areaId) => areaId !== id) : [...areaIds, id],
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      if (selectedId) await updateArea(selectedId, form);
      else await createArea(form);
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to save head quarter");
    }
  };

  return (
    <div className="mb-4 p-3 border rounded bg-light">
      <h5 className="mb-3">{selectedId ? "Edit Head Quarter" : "Add Head Quarter"}</h5>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="row g-2">
          <div className="col-12 col-md-6">
            <label className="form-label">Head Quarter Name</label>
            <input
              className="form-control"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>
          <div className="col-12 col-md-6">
            <RadioGroup
              name="status"
              label="Status"
              value={form.status}
              onChange={(v) => setForm({ ...form, status: v })}
              options={[
                { value: "active", label: "Active" },
                { value: "inactive", label: "Inactive" },
              ]}
            />
          </div>
        </div>
        <div className="mt-3">
          <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
            <label className="form-label mb-0">Assigned Areas</label>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => setForm({ ...form, area_ids: areas.map((area) => area.id) })}
                disabled={!areas.length}
              >
                Select all
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setForm({ ...form, area_ids: [] })}
                disabled={!form.area_ids?.length}
              >
                Clear
              </button>
            </div>
          </div>
          {areas.length ? (
            <div className="border rounded p-2 d-flex flex-wrap gap-3">
              {areas.map((area) => (
                <label key={area.id} className="form-check d-flex align-items-center gap-2 mb-0">
                  <input
                    className="form-check-input mt-0"
                    type="checkbox"
                    checked={(form.area_ids || []).includes(area.id)}
                    onChange={() => toggleArea(area.id)}
                  />
                  <span>{area.name}{area.pincode ? ` (${area.pincode})` : ""}</span>
                </label>
              ))}
            </div>
          ) : (
            <div className="text-muted small">Create areas first to assign them to this head quarter.</div>
          )}
        </div>
        <div className="mt-3">
          <button type="submit" className="btn btn-primary me-2">
            {selectedId ? "Update" : "Create"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
