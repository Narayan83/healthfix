export const todayISO = () => new Date().toISOString().slice(0, 10);

export const emptyPromotionDraft = () => ({
  promotion_item_id: "",
  quantity: "",
  value: "",
});

export const visitKey = (visitType, id) => `${visitType}-${id}`;

export const dateOnly = (value) => {
  if (!value) return "";
  return String(value).slice(0, 10);
};

export function visitFromReport(report) {
  const visitType = report.visit_type || (report.doctor_id ? "doctor" : "chemist");
  const contactId = visitType === "doctor" ? report.doctor_id : report.chemist_id;
  const name =
    visitType === "doctor"
      ? report.doctor?.full_name || "Doctor"
      : report.chemist?.name || "Chemist";
  return {
    key: visitKey(visitType, contactId || report.id),
    report_id: report.id,
    visit_type: visitType,
    doctor_id: report.doctor_id || null,
    chemist_id: report.chemist_id || null,
    name,
    area_id: report.area_id,
    area_name: report.area?.name || report.head_quarter?.name || "",
    promotion_lines:
      visitType === "chemist"
        ? []
        : (report.promotion_lines || []).map((line) => ({
            promotion_item_id: line.promotion_item_id,
            item_name: line.promotion_item?.item_name || "Item",
            quantity: line.quantity ?? 0,
            value: line.value ?? 0,
          })),
    order_lines: (report.order?.lines || []).map((line) => ({
      product_id: line.product_id,
      product_code: line.product?.product_code || "",
      name: line.product?.name || "Product",
      quantity: line.quantity ?? 0,
    })),
  };
}

export const parseQtyOrZero = (value) => {
  if (value === "" || value === null || value === undefined || value === ".") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function visitsPayload(visits) {
  return visits.map((visit) => ({
    area_id: Number(visit.area_id),
    visit_type: visit.visit_type,
    doctor_id: visit.doctor_id,
    chemist_id: visit.chemist_id,
    promotion_lines:
      visit.visit_type === "chemist"
        ? []
        : visit.promotion_lines.map((line) => ({
            promotion_item_id: line.promotion_item_id,
            quantity: parseQtyOrZero(line.quantity),
            value: parseQtyOrZero(line.value),
          })),
    order_lines: visit.order_lines.map((line) => ({
      product_id: line.product_id,
      quantity: parseQtyOrZero(line.quantity),
    })),
  }));
}
