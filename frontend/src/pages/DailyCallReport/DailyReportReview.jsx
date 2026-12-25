import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PageLayout from "../../components/layout/PageLayout";
import { listPromotionItemOptions } from "../PromotionItemMaster/PromotionItemMasterService";
import { listProductOptions } from "../ProductMaster/ProductMasterService";
import DateReportBlock from "./DateReportBlock";
import { todayISO } from "./dcrVisitUtils";
import {
  getMyDailyCallReportHistory,
  getMyDailyCallReportsRange,
  listReportAreaOptions,
} from "./DailyCallReportService";

export default function DailyReportReview() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDate = searchParams.get("date") || searchParams.get("from") || todayISO();
  const initialTo = searchParams.get("to") || initialDate;

  const [fromDate, setFromDate] = useState(initialDate);
  const [toDate, setToDate] = useState(initialTo);
  const [days, setDays] = useState([]);
  const [areas, setAreas] = useState([]);
  const [promoItems, setPromoItems] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const loadRange = useCallback(async (from, to) => {
    const start = from <= to ? from : to;
    const end = from <= to ? to : from;
    setLoading(true);
    setError("");
    try {
      const res = await getMyDailyCallReportsRange(start, end);
      setDays(res.data.days || []);
      setLoadedOnce(true);
      setSearchParams({ from: start, to: end }, { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load view report");
      setDays([]);
    } finally {
      setLoading(false);
    }
  }, [setSearchParams]);

  useEffect(() => {
    listReportAreaOptions()
      .then((res) => setAreas(res.data.data || []))
      .catch((err) => setError(err.response?.data?.error || "Failed to load assigned areas"));
    listPromotionItemOptions().then((res) => setPromoItems(res.data.data || []));
    listProductOptions()
      .then((res) => setProducts(res.data.data || []))
      .catch(() => setProducts([]));
    getMyDailyCallReportHistory()
      .then((res) => setHistory(res.data.data || []))
      .catch(() => setHistory([]));
  }, []);

  useEffect(() => {
    loadRange(fromDate, toDate);
    // Load the initial range once; later loads use the Load button or history click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLoad = () => {
    loadRange(fromDate, toDate);
  };

  const openHistoryDate = (entryDate) => {
    setFromDate(entryDate);
    setToDate(entryDate);
    loadRange(entryDate, entryDate);
  };

  const refreshAfterChange = async () => {
    await loadRange(fromDate, toDate);
    try {
      const historyRes = await getMyDailyCallReportHistory();
      setHistory(historyRes.data.data || []);
    } catch {
      setHistory([]);
    }
  };

  return (
    <PageLayout
      className="hf-dcr-page"
      title="View report"
      subtitle="Choose a date range, load saved reports, then review or final submit drafts."
    >
      {error && <div className="alert alert-danger py-2 mb-2 hf-dcr-alert">{error}</div>}

      {history.length > 0 && (
        <div className="card border-0 shadow-sm hf-dcr-card mb-2">
          <div className="card-body hf-dcr-card-body">
            <button
              type="button"
              className="hf-dcr-collapse-toggle"
              onClick={() => setHistoryOpen((open) => !open)}
              aria-expanded={historyOpen}
            >
              <span>
                Past submissions
                <span className="text-muted fw-normal"> ({history.length})</span>
              </span>
              <span>{historyOpen ? "Hide" : "Show"}</span>
            </button>
            {historyOpen && (
              <div className="list-group mt-2">
                {history.map((row) => (
                  <button
                    key={row.entry_date}
                    type="button"
                    className={`list-group-item list-group-item-action text-start${
                      row.entry_date === fromDate && fromDate === toDate ? " active" : ""
                    }`}
                    onClick={() => openHistoryDate(row.entry_date)}
                  >
                    <div className="d-flex justify-content-between gap-2">
                      <span>{row.entry_date}</span>
                      <span className="text-capitalize">
                        {row.status}
                        {row.entry_type ? ` · ${row.entry_type}` : ""}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card border-0 shadow-sm hf-dcr-card mb-2">
        <div className="card-body hf-dcr-card-body">
          <div className="row g-2 align-items-end">
            <div className="col-12 col-md-4">
              <label className="form-label">From date</label>
              <input
                type="date"
                className="form-control"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-4">
              <label className="form-label">To date</label>
              <input
                type="date"
                className="form-control"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-4">
              <button
                type="button"
                className="btn btn-primary w-100"
                onClick={handleLoad}
                disabled={loading || !fromDate || !toDate}
              >
                {loading ? "Loading…" : "Load report"}
              </button>
            </div>
            <div className="col-12">
              <div className="alert alert-warning py-2 mb-0 hf-dcr-alert">
                Caution: selecting a longer date range may take a long time to load.
              </div>
            </div>
          </div>
        </div>
      </div>

      {!loading && loadedOnce && days.length === 0 && (
        <div className="alert alert-light border">
          No report saved for the selected date range.{" "}
          <Link to="/daily-call-report">Create a Daily Call Report</Link>
        </div>
      )}

      {days.map((day) => (
        <DateReportBlock
          key={`${day.entry_date}-${day.status}-${day.count}`}
          day={day}
          areas={areas}
          promoItems={promoItems}
          products={products}
          onChanged={refreshAfterChange}
        />
      ))}
    </PageLayout>
  );
}
