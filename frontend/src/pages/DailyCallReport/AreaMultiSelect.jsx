export default function AreaMultiSelect({
  areas,
  selectedAreaIds,
  selectedAreaLabel,
  open,
  onToggleOpen,
  onToggleArea,
  onSelectAll,
  onClear,
  onConfirm,
  showBulkActions = true,
}) {
  return (
    <div className="hf-dcr-area-select">
      <button
        type="button"
        className="form-select text-start hf-dcr-area-select__toggle"
        onClick={onToggleOpen}
      >
        {selectedAreaLabel}
      </button>
      {open && (
        <div className="hf-dcr-area-select__menu">
          {showBulkActions && (
            <div className="d-flex justify-content-between gap-2 mb-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={onSelectAll}
              >
                Select all
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={onClear}
              >
                Clear
              </button>
            </div>
          )}
          <div className="d-flex justify-content-end mb-2">
            <button type="button" className="btn btn-sm btn-primary px-3" onClick={onConfirm}>
              OK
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
                  onChange={() => onToggleArea(area.id)}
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
  );
}
