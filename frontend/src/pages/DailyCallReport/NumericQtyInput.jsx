import { useEffect, useRef, useState } from "react";
import { parseQtyOrZero } from "./dcrVisitUtils";

const toDraft = (value) => {
  if (value === "" || value === null || value === undefined) return "";
  return String(value);
};

export default function NumericQtyInput({
  value,
  onChange,
  className = "form-control form-control-sm",
  disabled = false,
  placeholder = "0",
}) {
  const [draft, setDraft] = useState(() => toDraft(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(toDraft(value));
    }
  }, [value]);

  const commit = (raw) => {
    const next = parseQtyOrZero(raw);
    setDraft(String(next));
    onChange(next);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      className={className}
      placeholder={placeholder}
      disabled={disabled}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        e.target.select();
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (next !== "" && !/^\d*\.?\d*$/.test(next)) return;
        setDraft(next);
        onChange(next);
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        commit(e.currentTarget.value);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        }
      }}
    />
  );
}
