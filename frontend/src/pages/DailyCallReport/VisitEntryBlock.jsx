import { useMemo, useState } from "react";
import { emptyPromotionDraft } from "./dcrVisitUtils";

export default function VisitEntryBlock({
  visit,
  promoItems,
  products,
  readOnly = false,
  onChange,
  onRemove,
}) {
  const [promoDraft, setPromoDraft] = useState(emptyPromotionDraft());
  const [orderOpen, setOrderOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (product) =>
        String(product.product_code || "")
          .toLowerCase()
          .includes(q) ||
        String(product.name || "")
          .toLowerCase()
          .includes(q)
    );
  }, [products, productSearch]);

  const addedProductIds = useMemo(
    () => new Set(visit.order_lines.map((line) => String(line.product_id))),
    [visit.order_lines]
  );

  const updateVisit = (updater) => {
    if (readOnly) return;
    onChange(updater(visit));
  };

  const addPromotionLine = () => {
    if (readOnly || !promoDraft.promotion_item_id) return;
    const item = promoItems.find((p) => String(p.id) === String(promoDraft.promotion_item_id));
    if (!item) return;
    if (visit.promotion_lines.some((line) => String(line.promotion_item_id) === String(item.id))) {
      return;
    }
    updateVisit((current) => ({
      ...current,
      promotion_lines: [
        ...current.promotion_lines,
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

  const updatePromotionLine = (itemId, field, value) => {
    updateVisit((current) => ({
      ...current,
      promotion_lines: current.promotion_lines.map((line) =>
        String(line.promotion_item_id) === String(itemId)
          ? { ...line, [field]: value === "" ? 0 : Number(value) }
          : line
      ),
    }));
  };

  const removePromotionLine = (itemId) => {
    updateVisit((current) => ({
      ...current,
      promotion_lines: current.promotion_lines.filter(
        (line) => String(line.promotion_item_id) !== String(itemId)
      ),
    }));
  };

  const addOrderProduct = (product) => {
    if (readOnly || addedProductIds.has(String(product.id))) return;
    updateVisit((current) => ({
      ...current,
      order_lines: [
        ...current.order_lines,
        {
          product_id: product.id,
          product_code: product.product_code,
          name: product.name,
          quantity: 1,
        },
      ],
    }));
  };

  const updateOrderQty = (productId, qty) => {
    updateVisit((current) => ({
      ...current,
      order_lines: current.order_lines.map((line) =>
        String(line.product_id) === String(productId)
          ? { ...line, quantity: qty === "" ? 1 : Number(qty) }
          : line
      ),
    }));
  };

  const removeOrderLine = (productId) => {
    updateVisit((current) => ({
      ...current,
      order_lines: current.order_lines.filter(
        (line) => String(line.product_id) !== String(productId)
      ),
    }));
  };

  return (
    <div className="hf-dcr-visit-block">
      <div className="hf-dcr-visit-block__header">
        <div>
          <div className="hf-dcr-visit-block__kicker text-capitalize">{visit.visit_type}</div>
          <div className="hf-dcr-visit-block__name">{visit.name}</div>
          <div className="small text-muted">{visit.area_name || "—"}</div>
        </div>
        {!readOnly && (
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>

      <div className="hf-dcr-visit-block__section">
        <h6 className="hf-dcr-section__title">Promotion product</h6>
        {!readOnly && (
          <div className="row g-1 g-sm-2 align-items-end">
            <div className="col-12 col-md-5">
              <label className="form-label small">Item</label>
              <select
                className="form-select"
                value={promoDraft.promotion_item_id}
                onChange={(e) => setPromoDraft({ ...promoDraft, promotion_item_id: e.target.value })}
              >
                <option value="">Select item</option>
                {promoItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.item_name}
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
                onChange={(e) => setPromoDraft({ ...promoDraft, quantity: e.target.value })}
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
                onChange={(e) => setPromoDraft({ ...promoDraft, value: e.target.value })}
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
        )}
        {visit.promotion_lines.length === 0 ? (
          <p className="form-text mb-0 mt-1">No promotion products added.</p>
        ) : (
          <div className="table-responsive mt-2">
            <table className="table table-sm hf-dcr-grid mb-0">
              <thead>
                <tr>
                  <th>Item</th>
                  <th style={{ width: 90 }}>Qty</th>
                  <th style={{ width: 90 }}>Value</th>
                  {!readOnly && <th />}
                </tr>
              </thead>
              <tbody>
                {visit.promotion_lines.map((line) => (
                  <tr key={line.promotion_item_id}>
                    <td>{line.item_name}</td>
                    <td>
                      {readOnly ? (
                        line.quantity
                      ) : (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control form-control-sm"
                          value={line.quantity}
                          onChange={(e) =>
                            updatePromotionLine(line.promotion_item_id, "quantity", e.target.value)
                          }
                        />
                      )}
                    </td>
                    <td>
                      {readOnly ? (
                        line.value
                      ) : (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="form-control form-control-sm"
                          value={line.value}
                          onChange={(e) =>
                            updatePromotionLine(line.promotion_item_id, "value", e.target.value)
                          }
                        />
                      )}
                    </td>
                    {!readOnly && (
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => removePromotionLine(line.promotion_item_id)}
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="hf-dcr-visit-block__section">
        <button
          type="button"
          className="hf-dcr-collapse-toggle"
          onClick={() => setOrderOpen((open) => !open)}
          aria-expanded={orderOpen}
        >
          <span>
            Order product
            <span className="text-muted fw-normal">
              {" "}
              ({visit.order_lines.length} added)
            </span>
          </span>
          <span>{orderOpen ? "Hide" : "Show products"}</span>
        </button>

        {visit.order_lines.length > 0 && (
          <div className="table-responsive mt-2">
            <table className="table table-sm hf-dcr-grid mb-0">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Product</th>
                  <th style={{ width: 90 }}>Qty</th>
                  {!readOnly && <th />}
                </tr>
              </thead>
              <tbody>
                {visit.order_lines.map((line) => (
                  <tr key={line.product_id}>
                    <td>{line.product_code}</td>
                    <td>{line.name}</td>
                    <td>
                      {readOnly ? (
                        line.quantity
                      ) : (
                        <input
                          type="number"
                          min="1"
                          step="1"
                          className="form-control form-control-sm"
                          value={line.quantity}
                          onChange={(e) => updateOrderQty(line.product_id, e.target.value)}
                        />
                      )}
                    </td>
                    {!readOnly && (
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger"
                          onClick={() => removeOrderLine(line.product_id)}
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {orderOpen && (
          <div className="hf-dcr-order-catalog mt-2">
            <input
              type="search"
              className="form-control mb-2"
              placeholder="Search all products..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
            {filteredProducts.length === 0 ? (
              <p className="form-text mb-0">No products found.</p>
            ) : (
              <div className="hf-dcr-order-catalog__list">
                {filteredProducts.map((product) => {
                  const added = addedProductIds.has(String(product.id));
                  return (
                    <div key={product.id} className="hf-dcr-order-catalog__row">
                      <div>
                        <div className="fw-semibold">{product.name}</div>
                        <div className="small text-muted">{product.product_code}</div>
                      </div>
                      {readOnly ? (
                        <span className="small text-muted">{added ? "Added" : ""}</span>
                      ) : (
                        <button
                          type="button"
                          className={`btn btn-sm ${added ? "btn-outline-secondary" : "btn-primary"}`}
                          disabled={added}
                          onClick={() => addOrderProduct(product)}
                        >
                          {added ? "Added" : "Add"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
