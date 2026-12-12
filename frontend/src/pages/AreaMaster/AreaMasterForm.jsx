import { useEffect, useState } from "react";
import FormCard, { RadioGroup } from "../../components/layout/FormCard";
import { createArea, getArea, updateArea } from "./AreaService";

const emptyForm = { name: "", pincode: "", status: "active" };

export default function AreaMasterForm({ selectedId, onSuccess, onCancel }) {
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    if (!selectedId) {
      setForm(emptyForm);
      return () => {
        active = false;
      };
    }
    getArea(selectedId)
      .then((res) => {
        if (active) setForm({ ...emptyForm, ...res.data, pincode: res.data.pincode || "" });
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.error || "Failed to load area");
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (selectedId) await updateArea(selectedId, form);
      else await createArea(form);
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to save area");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="hf-master-form-panel mb-4">
      <h5 className="hf-master-form-title mb-3">{selectedId ? "Edit Area" : "Add Area"}</h5>
      {error && <div className="alert alert-danger py-2">{error}</div>}
      <FormCard
        onSubmit={handleSubmit}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary px-4" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary px-4" disabled={saving}>
              {saving ? "Saving…" : selectedId ? "Update" : "Create"}
            </button>
          </>
        }
      >
        <div className="row g-2">
          <div className="col-12 col-md-6">
            <label className="form-label">Area Name *</label>
            <input
              className="form-control"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>
          <div className="col-12 col-md-6">
            <label className="form-label">Pincode (optional)</label>
            <input
              className="form-control"
              value={form.pincode}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            />
          </div>
          <div className="col-12 col-md-6">
            <RadioGroup
              name="area_status"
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
      </FormCard>
    </div>
  );
}
