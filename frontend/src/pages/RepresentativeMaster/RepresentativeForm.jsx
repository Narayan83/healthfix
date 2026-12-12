import { useEffect, useState } from "react";
import FormCard, { RadioGroup } from "../../components/layout/FormCard";
import {
  createRepresentative,
  getRepresentative,
  listHeadQuarterOptions,
  updateRepresentative,
} from "./RepresentativeMasterService";
import { defaultRepresentativeForm } from "./representativeFormDefaults";

export default function RepresentativeForm({ selectedId, onSuccess, onCancel }) {
  const [form, setForm] = useState(defaultRepresentativeForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [headQuarters, setHeadQuarters] = useState([]);

  useEffect(() => {
    let active = true;
    setError("");
    listHeadQuarterOptions()
      .then((res) => {
        if (active) setHeadQuarters(res.data.data || []);
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.error || "Failed to load head quarters");
      });
    if (selectedId) {
      getRepresentative(selectedId)
        .then((res) => {
          if (active) {
            setForm({
              ...defaultRepresentativeForm,
              ...res.data,
              head_quarter_ids:
                res.data.head_quarter_ids ||
                res.data.head_quarters?.map((headQuarter) => headQuarter.id) ||
                [],
            });
          }
        })
        .catch((err) => {
          if (active) setError(err.response?.data?.error || "Failed to load representative");
        });
    } else {
      setForm(defaultRepresentativeForm);
    }
    return () => {
      active = false;
    };
  }, [selectedId]);

  const toggleHeadQuarter = (id) => {
    const ids = form.head_quarter_ids || [];
    setForm({
      ...form,
      head_quarter_ids: ids.includes(id) ? ids.filter((hqId) => hqId !== id) : [...ids, id],
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (selectedId) await updateRepresentative(selectedId, form);
      else await createRepresentative(form);
      onSuccess();
    } catch (err) {
      setError(err.response?.data?.error || "Failed to save representative");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="hf-master-form-panel mb-4">
      <h5 className="hf-master-form-title mb-3">
        {selectedId ? "Edit Representative" : "Add Representative"}
      </h5>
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
            <label className="form-label">Representative Name *</label>
            <input
              className="form-control"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>
          <div className="col-12 col-md-6">
            <label className="form-label">Code</label>
            <input
              className="form-control"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
          </div>
          <div className="col-12 col-md-6">
            <label className="form-label">Mobile</label>
            <input
              className="form-control"
              value={form.mobile}
              onChange={(e) => setForm({ ...form, mobile: e.target.value })}
            />
          </div>
          <div className="col-12 col-md-6">
            <label className="form-label">Email</label>
            <input
              type="email"
              className="form-control"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>
          <div className="col-12">
            <label className="form-label">Territory / Area</label>
            <input
              className="form-control"
              value={form.territory}
              onChange={(e) => setForm({ ...form, territory: e.target.value })}
              placeholder="e.g. North Zone, Mumbai"
            />
          </div>
          <div className="col-12 col-md-6">
            <RadioGroup
              name="rep_status"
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
            <label className="form-label mb-0">Assigned Head Quarters</label>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() =>
                  setForm({ ...form, head_quarter_ids: headQuarters.map((hq) => hq.id) })
                }
                disabled={!headQuarters.length}
              >
                Select all
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setForm({ ...form, head_quarter_ids: [] })}
                disabled={!form.head_quarter_ids?.length}
              >
                Clear
              </button>
            </div>
          </div>
          {headQuarters.length ? (
            <div className="border rounded p-2 d-flex flex-wrap gap-3">
              {headQuarters.map((hq) => (
                <label key={hq.id} className="form-check d-flex align-items-center gap-2 mb-0">
                  <input
                    className="form-check-input mt-0"
                    type="checkbox"
                    checked={(form.head_quarter_ids || []).includes(hq.id)}
                    onChange={() => toggleHeadQuarter(hq.id)}
                  />
                  <span>{hq.name}</span>
                </label>
              ))}
            </div>
          ) : (
            <div className="text-muted small">Create head quarters first to assign them.</div>
          )}
        </div>
      </FormCard>
    </div>
  );
}
